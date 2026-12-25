import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { type Board, type FanProfile, buckets } from "shared";
import { createApp } from "./app";
import { connect } from "./db";
import { deliver, opening } from "./engine";
import { simulator } from "./live";
import { points } from "./picks";
import { cycles, matches, medals, predictions, users } from "./schema";

if (!process.env.DATABASE_URL) process.loadEnvFile();

test("last over decides the podium, fresh rankings and permanent public medals survive restart", async () => {
  const schema = `test_${randomUUID().replaceAll("-", "")}`;
  const db = await connect(schema);
  const first = simulator(db, () => {});
  const players = await db
    .insert(users)
    .values(
      ["Ali", "Riya", "Meera", "Ben"].map((name) => ({
        name,
        email: `${name}@example.test`,
        hash: "unused",
      })),
    )
    .returning();
  const [a, b, c, d] = players.sort((x, y) => x.id.localeCompare(y.id));
  const matchId = "demo";
  const next = opening(2, 250);
  next.score.legalBalls = 119;
  const final = deliver(next);
  const winningBucket = buckets[points(final.score.overRuns).indexOf(10)];
  try {
    await first.step(false);
    await db.insert(predictions).values(
      [a, b, c, d].map((fan, i) => ({
        matchId,
        cycle: 1,
        userId: fan.id,
        innings: 1,
        over: 2,
        bucket: "0-5" as const,
        points: [3, 10, 3, 0][i],
      })),
    );
    await db.insert(predictions).values({
      matchId,
      cycle: 1,
      userId: a.id,
      innings: 2,
      over: 20,
      bucket: winningBucket,
    });
    expect(await db.select().from(medals)).toHaveLength(0);
    await db.update(matches).set({ state: { next, score: next.score, time: 0 } });
    expect((await first.step(false))?.score.finished).toBe(true);
    expect(
      (await db.select().from(medals).orderBy(medals.rank)).map((m) => [m.userId, m.rank, m.points]),
    ).toEqual([
      [a.id, 1, 13],
      [b.id, 2, 10],
      [c.id, 3, 3],
    ]);
  } finally {
    await db.$client.end();
  }

  const { app, sim, db: resumed } = await createApp(schema);
  const token = app.jwt.sign({ sub: a.id, version: a.sessionVersion });
  const headers = { authorization: `Bearer ${token}` };
  const board = async () =>
    (await app.inject({ url: "/api/matches/demo/leaderboard", headers })).json<Board>();
  const profile = async (id: string) =>
    (await app.inject(`/api/users/${id}/profile`)).json<FanProfile>();
  try {
    const finished = await board();
    expect(finished.podium?.winners).toEqual(finished.leaderboard.slice(0, 3));
    expect(finished.me).toMatchObject({ rank: 1, points: 13 });
    expect((await profile(b.id)).medals).toEqual({ gold: 0, silver: 1, bronze: 0 });
    expect((await profile(c.id)).medals.bronze).toBe(1);
    expect(await profile(d.id)).toEqual({
      id: d.id,
      name: d.name,
      medals: { gold: 0, silver: 0, bronze: 0 },
      recent: [],
    });
    expect((await app.inject(`/api/users/${randomUUID()}/profile`)).statusCode).toBe(404);

    await sim.step(false);
    expect(await board()).toEqual({
      cycle: 2,
      leaderboard: [],
      me: null,
      picks: [],
      podium: finished.podium,
    });
    const stale = await app.inject({
      method: "POST",
      url: "/api/matches/demo/predictions",
      headers,
      payload: { cycle: 1, innings: 1, over: 2, bucket: "0-5" },
    });
    expect(stale.statusCode).toBe(409);
    await resumed.insert(predictions).values(
      [d, a].map((fan) => ({
        matchId,
        cycle: 2,
        userId: fan.id,
        innings: 1,
        over: 2,
        bucket: "6-10" as const,
        points: 10,
      })),
    );
    expect((await board()).leaderboard.map((r) => r.id)).toEqual([a.id, d.id]);
    await resumed.update(matches).set({ state: { next, score: next.score, time: 0 } });
    await sim.step(false);
    await resumed.update(cycles).set({ endedAt: new Date() }).where(eq(cycles.cycle, 2));
    expect((await board()).podium?.winners).toHaveLength(2);
    expect((await profile(a.id)).medals).toEqual({ gold: 2, silver: 0, bronze: 0 });
    expect((await profile(d.id)).medals.silver).toBe(1);
    await sim.step(false);
    await resumed.update(matches).set({ state: { next, score: next.score, time: 0 } });
    await sim.step(false);
    expect((await board()).podium).toBeNull();
    expect(await resumed.select().from(medals)).toHaveLength(5);
  } finally {
    await app.close();
  }
}, 15000);
