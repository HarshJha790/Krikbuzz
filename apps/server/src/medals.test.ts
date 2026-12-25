import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { type Board, type FanProfile, type GlobalBoard, buckets } from "shared";
import { createApp } from "./app";
import { connect } from "./db";
import { deliver, opening } from "./engine";
import { simulator } from "./live";
import { points } from "./picks";
import { cycles, matches, medals, predictions, users } from "./schema";

if (!process.env.DATABASE_URL) process.loadEnvFile();

test("last over decides medals, match rankings reset and global rankings survive restart", async () => {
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
  const globalBoard = async () => (await app.inject("/api/leaderboard/global")).json<GlobalBoard>();
  try {
    const finished = await board();
    expect(finished.leaderboard.map((r) => r.id)).toEqual([a.id, b.id, c.id, d.id]);
    const original = await globalBoard();
    expect(original.leaderboard).toEqual([
      { rank: 1, id: a.id, name: a.name, medals: { gold: 1, silver: 0, bronze: 0 } },
      { rank: 2, id: b.id, name: b.name, medals: { gold: 0, silver: 1, bronze: 0 } },
      { rank: 3, id: c.id, name: c.name, medals: { gold: 0, silver: 0, bronze: 1 } },
      { rank: 4, id: d.id, name: d.name, medals: { gold: 0, silver: 0, bronze: 0 } },
    ]);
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
    });
    expect(await globalBoard()).toEqual(original);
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
    const latest = await globalBoard();
    expect(latest.leaderboard.map((r) => r.id)).toEqual([a.id, b.id, d.id, c.id]);
    expect(latest.leaderboard[0].medals.gold).toBe(2);
    expect((await profile(a.id)).medals).toEqual({ gold: 2, silver: 0, bronze: 0 });
    expect((await profile(d.id)).medals.silver).toBe(1);
    await sim.step(false);
    await resumed.update(matches).set({ state: { next, score: next.score, time: 0 } });
    await sim.step(false);
    expect(await globalBoard()).toEqual(latest);
    expect(await resumed.select().from(medals)).toHaveLength(5);
  } finally {
    await app.close();
  }
}, 15000);

test("global rankings page through all competitors and exclude unscored accounts", async () => {
  const { app, db, sim } = await createApp(`test_${randomUUID().replaceAll("-", "")}`);
  try {
    await sim.step(false);
    const fans = await db
      .insert(users)
      .values(
        Array.from({ length: 53 }, (_, i) => ({
          name: "Fan",
          email: `fan${i}@example.test`,
          hash: "unused",
        })),
      )
      .returning();
    const page = async (offset: number) =>
      (await app.inject(`/api/leaderboard/global?offset=${offset}`)).json<GlobalBoard>();
    expect(await page(0)).toEqual({ leaderboard: [], nextOffset: null });
    await db.insert(predictions).values(
      fans.slice(0, 52).map((user, i) => ({
        userId: user.id,
        matchId: "demo",
        cycle: 1,
        innings: 1,
        over: 2,
        bucket: "6-10" as const,
        points: i === 51 ? null : 0,
      })),
    );
    const pages = await Promise.all([0, 25, 50].map(page));
    expect(pages.map((p) => p.nextOffset)).toEqual([25, 50, null]);
    const all = pages.flatMap((p) => p.leaderboard);
    expect(all.map((f) => f.id)).toEqual(
      fans
        .slice(0, 51)
        .map((f) => f.id)
        .sort(),
    );
    expect(all.map((f) => f.rank)).toEqual(Array.from({ length: 51 }, (_, i) => i + 1));
    expect((await app.inject("/api/leaderboard/global?offset=-1")).statusCode).toBe(400);
  } finally {
    await app.close();
  }
});
