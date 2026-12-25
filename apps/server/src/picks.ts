import type { FastifyInstance } from "fastify";
import { sql, eq, and, desc, lte, or, inArray, isNotNull } from "drizzle-orm";
import { z } from "zod";
import {
  prediction,
  buckets,
  nextOver,
  type Score,
  type Board,
  type FanProfile,
  type GlobalBoard,
} from "shared";
import { identity, fail } from "./auth";
import type { Database } from "./db";
import { matches, predictions as p, users, medals, standings } from "./schema";
import { opening } from "./engine";

const fan = { id: users.id, name: users.name };
const counts = {
  gold: sql<number>`count(*) filter (where ${medals.rank}=1)::int`,
  silver: sql<number>`count(*) filter (where ${medals.rank}=2)::int`,
  bronze: sql<number>`count(*) filter (where ${medals.rank}=3)::int`,
};

export function points(runs: number) {
  const winner = runs < 6 ? 0 : runs <= 10 ? 1 : 2;
  return buckets.map((_, i) => [10, 3, 0][Math.abs(i - winner)]);
}
export function picks(app: FastifyInstance, db: Database) {
  app.post("/api/matches/:id/predictions", async (req) => {
    const user = await identity(db, req);
    const pick = prediction.extend({ cycle: z.int().positive().optional() }).parse(req.body);
    return db.transaction(async (tx) => {
      const [match] = await tx.select().from(matches).where(eq(matches.id, "demo")).for("update");
      if (pick.cycle !== undefined && pick.cycle !== match.cycle)
        fail(409, "A new match has started. Choose a new prediction.");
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
    const [{ id, cycle }] = await db
      .select({ id: matches.id, cycle: matches.cycle })
      .from(matches)
      .where(eq(matches.id, "demo"));
    const [ranked, picks] = await Promise.all([
      db
        .select({ ...fan, points: standings.points, rank: standings.rank })
        .from(standings)
        .innerJoin(users, eq(standings.userId, users.id))
        .where(
          and(
            eq(standings.matchId, id),
            eq(standings.cycle, cycle),
            or(lte(standings.rank, 100), me ? eq(standings.userId, me.id) : undefined),
          ),
        )
        .orderBy(standings.rank),
      me
        ? db
            .select()
            .from(p)
            .where(and(eq(p.userId, me.id), eq(p.matchId, id), eq(p.cycle, cycle)))
            .orderBy(desc(p.innings), desc(p.over))
            .limit(3)
        : [],
    ]);
    return {
      cycle,
      leaderboard: ranked.slice(0, 100),
      me: ranked.find((r) => r.id === me?.id) ?? null,
      picks,
    } satisfies Board;
  });
  app.get("/api/leaderboard/global", async (req) => {
    const { offset } = z
      .object({ offset: z.coerce.number().int().min(0).max(2147483647).default(0) })
      .parse(req.query);
    const limit = 25;
    // Joining predictions here would multiply medal counts by the number of picks.
    const played = db.select({ userId: p.userId }).from(p).where(isNotNull(p.points));
    const rows = await db
      .select({ ...fan, ...counts })
      .from(users)
      .leftJoin(medals, eq(users.id, medals.userId))
      .where(or(isNotNull(medals.userId), inArray(users.id, played)))
      .groupBy(users.id)
      .orderBy(desc(counts.gold), desc(counts.silver), desc(counts.bronze), users.id)
      .offset(offset)
      .limit(limit + 1);
    return {
      leaderboard: rows.slice(0, limit).map(({ id, name, gold, silver, bronze }, i) => ({
        rank: offset + i + 1,
        id,
        name,
        medals: { gold, silver, bronze },
      })),
      nextOffset: rows.length > limit ? offset + limit : null,
    } satisfies GlobalBoard;
  });
  app.get("/api/users/:id/profile", async (req) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const [profile] = await db
      .select({ ...fan, ...counts })
      .from(users)
      .leftJoin(medals, eq(users.id, medals.userId))
      .where(eq(users.id, id))
      .groupBy(users.id);
    if (!profile) fail(404, "Fan not found");
    const recent = await db
      .select({ cycle: medals.cycle, rank: medals.rank, points: medals.points })
      .from(medals)
      .where(eq(medals.userId, id))
      .orderBy(desc(medals.cycle))
      .limit(3);
    const { name, gold, silver, bronze } = profile;
    return { id, name, medals: { gold, silver, bronze }, recent } satisfies FanProfile;
  });
}
