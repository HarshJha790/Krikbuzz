import { notifications } from "./push";
import { withSummary } from "./summary";
import { bus } from "./bus";
import { askRoutes } from "./ask";
import { warm } from "./commentary";
import { chatRoutes } from "./chat";
import { provider } from "./provider";
import { picks } from "./picks";
import serve from "@fastify/static";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hub } from "./hub";
import Fastify from "fastify";
import helmet from "@fastify/helmet";
import jwt from "@fastify/jwt";
import { z } from "zod";
import { emailSender, type SendCode } from "./email";
import { auth, identity, fail } from "./auth";
import { connect } from "./db";
import { current, history, simulator } from "./live";

export async function createApp(schema = "public", sendCode?: SendCode) {
  const app = Fastify({
    bodyLimit: 8192,
    trustProxy: process.env.RENDER === "true" ? (_ip: string, hop: number) => hop === 0 : false,
  });
  const secret = z.string().min(32).parse(process.env.JWT_SECRET);
  const db = await connect(schema);
  app.addHook("onClose", async () => {
    if (schema !== "public") await db.$client.query(`DROP SCHEMA "${schema}" CASCADE`);
    await db.$client.end();
  });
  app.setErrorHandler((error, _req, reply) => {
    if (error instanceof z.ZodError) return reply.code(400).send({ error: error.issues[0].message });
    const status = (error as { statusCode?: number }).statusCode ?? 500;
    if (status >= 500) console.error(error);
    reply.code(status).send({ error: status >= 500 ? "Server error" : (error as Error).message });
  });
  await app.register(helmet);
  const root = fileURLToPath(new URL("../../web/dist/", import.meta.url));
  if (existsSync(root)) await app.register(serve, { root });
  await app.register(jwt, { secret });
  await auth(app, db, secret, schema === "public" ? emailSender(process.env) : sendCode);
  picks(app, db);
  app.get("/api/health", async () => ({ status: "ok" }));
  const { publish, limit } = await bus(
    app,
    db,
    hub(app, db),
    schema === "public" ? process.env.REDIS_URL : undefined,
  );
  const ai = provider(schema === "public" ? process.env : {});
  chatRoutes(app, db, publish, ai, limit);
  askRoutes(app, db, ai);
  const controller = new AbortController();
  app.addHook("onClose", async () => controller.abort());
  void warm(db, ai, publish, controller.signal).catch(console.error);
  const sim = simulator(
    db,
    notifications(app, db, withSummary(db, ai, publish), schema === "public" ? process.env : {}),
  );
  if (schema === "public") {
    const stop = sim.start();
    app.addHook("onClose", async () => stop());
  }
  app.get("/api/matches", async () => [await current(db)]);
  app.get("/api/matches/:id/balls", async (req) => {
    const { since } = z
      .object({ since: z.coerce.number().int().nonnegative().max(2147483647).default(0) })
      .parse(req.query);
    return { balls: await history(db, since) };
  });
  app.addHook("onRequest", async (req) => {
    if (
      req.url.startsWith("/api/matches/") &&
      z.object({ id: z.string() }).parse(req.params).id !== "demo"
    )
      fail(404, "Unknown match");
  });
  app.post("/api/matches/:id/simulate", async (req) => {
    await identity(db, req, true);
    const { balls } = z.object({ balls: z.int().min(1).max(30).default(1) }).parse(req.body ?? {});
    const result = [];
    for (let i = 0; i < balls; i++) {
      const ball = await sim.step(false);
      if (!ball) fail(409, "Simulator busy");
      result.push(ball);
    }
    return { balls: result };
  });
  return { app, db, sim };
}
