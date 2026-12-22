import { z } from "zod";
import { eq, and, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { Ball } from "shared";
import { identity, limiter } from "./auth";
import type { Database } from "./db";
import { balls } from "./schema";
import type { LLMProvider } from "./provider";
import { answer } from "./questions";
export { answer };
export async function cycleBalls(db: Database, innings?: number, cycle?: number) {
  const rows = await db
    .select({ data: balls.data })
    .from(balls)
    .where(
      and(
        eq(balls.matchId, "demo"),
        eq(balls.cycle, cycle ?? sql`(select cycle from matches where id='demo')`),
        innings ? eq(balls.innings, innings) : undefined,
      ),
    )
    .orderBy(balls.seq);
  return rows.map((r) => r.data as Ball);
}
export function askRoutes(app: FastifyInstance, db: Database, ai: LLMProvider) {
  const limit = limiter(15, 60000);
  app.addHook("onClose", async () => limit.stop());
  app.post("/api/matches/:id/ask", async (req) => {
    const user = await identity(db, req);
    limit.check(user.id);
    const { question } = z.object({ question: z.string().trim().min(1).max(240) }).parse(req.body);
    return { answer: await answer(question, await cycleBalls(db), ai) };
  });
}
