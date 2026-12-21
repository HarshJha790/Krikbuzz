import Fastify from "fastify";
import helmet from "@fastify/helmet";
import jwt from "@fastify/jwt";
import { z } from "zod";
import { auth, identity, fail } from "./auth";
import { connect } from "./db";
import { matches } from "./schema";

export async function createApp(schema = "public") {
  const app = Fastify({ bodyLimit: 8192 });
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
  await app.register(jwt, { secret });
  await auth(app, db);
  app.get("/api/health", async () => ({ status: "ok" }));
  app.get("/api/matches", async () => db.select().from(matches));
  app.addHook("onRequest", async (req) => {
    if (
      req.url.startsWith("/api/matches/") &&
      z.object({ id: z.string() }).parse(req.params).id !== "demo"
    )
      fail(404, "Unknown match");
  });
  app.post("/api/matches/:id/simulate", async (req) => {
    await identity(db, req, true);
    return { ok: true };
  });
  return { app, db };
}
