import type { FastifyInstance } from "fastify";
import { sql, eq, and, desc } from "drizzle-orm";
import { prediction, buckets, nextOver, type Score, type Rank } from "shared";
import { identity, fail } from "./auth";
import type { Database } from "./db";
import { matches, predictions as p, users } from "./schema";
import { opening } from "./engine";
export function points(runs: number) {
  const winner = runs < 6 ? 0 : runs <= 10 ? 1 : 2;
  return buckets.map((_, i) => [10, 3, 0][Math.abs(i - winner)]);
}
export function picks(app: FastifyInstance, db: Database) {
  app.post("/api/matches/:id/predictions", async (req) => {
    const user = await identity(db, req);
    const pick = prediction.parse(req.body);
    return db.transaction(async (tx) => {
      const [match] = await tx.select().from(matches).where(eq(matches.id, "demo")).for("update");
      const next = nextOver((match.state as { score: Score } | null)?.score ?? opening().score);
      if (next?.innings !== pick.innings || next.over !== pick.over)
        fail(409, "This prediction window has closed");
      const [row] = await tx
        .insert(p)
        .values({ ...pick, userId: user.id, matchId: "demo", cycle: match.cycle })
        .onConflictDoNothing()
        .returning();
      if (!row) fail(409, "Prediction already locked");
      return row;
    });
  });
  app.get("/api/matches/:id/leaderboard", async (req) => {
    const me = req.headers.authorization ? await identity(db, req) : null;
    const result = await db
      .select({ id: users.id, name: users.name, points: sql<number>`sum(${p.points})::int` })
      .from(p)
      .innerJoin(users, eq(p.userId, users.id))
      .where(and(eq(p.matchId, "demo"), sql`${p.points} is not null`))
      .groupBy(users.id)
      .orderBy(desc(sql`sum(${p.points})`), users.id);
    const ranked: Rank[] = result.map((row, i) => ({ ...row, rank: i + 1 }));
    const picks = me
      ? await db
          .select()
          .from(p)
          .where(and(eq(p.userId, me.id), eq(p.matchId, "demo")))
          .orderBy(desc(p.cycle), desc(p.innings), desc(p.over))
          .limit(3)
      : [];
    return { leaderboard: ranked.slice(0, 100), me: ranked.find((r) => r.id === me?.id) ?? null, picks };
  });
}
