import { beforeAll, afterAll, test, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { createApp } from "./app";
import type { Session } from "shared";
if (!process.env.DATABASE_URL) process.loadEnvFile();
let server: Awaited<ReturnType<typeof createApp>>;
let token: string;
let code = "";
beforeAll(async () => {
  server = await createApp(
    `test_${randomUUID().replaceAll("-", "")}`,
    async (_email, _purpose, value) => {
      code = value;
    },
  );
});
afterAll(async () => server?.app.close());
function post(path: string, payload: object, auth = "") {
  return server.app.inject({
    method: "POST",
    url: `/api/${path}`,
    payload,
    headers: auth ? { authorization: `Bearer ${auth}` } : {},
  });
}
test("health, fan-only signup, duplicate, login and server roles", async () => {
  expect((await server.app.inject("/api/health")).json()).toEqual({ status: "ok" });
  const data = { name: "Jay", email: "jay@example.com", password: "abcde12345", role: "admin" };
  expect((await post("auth/signup", {})).statusCode).toBe(400);
  const pending = await post("auth/signup", data);
  expect(pending.statusCode).toBe(202);
  expect(pending.json()).not.toHaveProperty("token");
  const signed = (await post("auth/signup", { ...data, code })).json<Session>();
  expect(signed.user.role).toBe("fan");
  expect(signed.user).not.toHaveProperty("hash");
  expect((await post("auth/signup", data)).statusCode).toBe(409);
  expect((await post("auth/login", { ...data, password: "badpass123" })).statusCode).toBe(401);
  const login = await post("auth/login", data);
  expect(login.statusCode).toBe(202);
  expect(login.json()).not.toHaveProperty("token");
  token = (await post("auth/login", { ...data, code })).json<Session>().token;
  expect(token).toBeTruthy();
  expect((await post("matches/demo/simulate", {})).statusCode).toBe(401);
  expect((await post("matches/demo/simulate", {}, token)).statusCode).toBe(403);
});
test("committed score and strictly exclusive history", async () => {
  await server.sim.step(false);
  const second = await server.sim.step(false);
  expect((await server.app.inject("/api/matches/demo/balls?since=1")).json().balls).toEqual([second]);
  expect((await server.app.inject("/api/matches")).json()[0].score).toEqual(second?.score);
  expect((await server.app.inject("/api/matches/x/balls")).statusCode).toBe(404);
});
import { points } from "./picks";
test("one pick under contention, no late entry and correct award", async () => {
  const path = "matches/demo/predictions",
    pick = { innings: 1, over: 2, bucket: "6-10" };
  expect((await post(path, { ...pick, over: 1 }, token)).statusCode).toBe(409);
  expect(
    (await Promise.all([post(path, pick, token), post(path, pick, token)]))
      .map((r) => r.statusCode)
      .sort(),
  ).toEqual([200, 409]);
  let last = await server.sim.step(false);
  while (last && last.score.legalBalls < 12) last = await server.sim.step(false);
  expect((await post(path, pick, token)).statusCode).toBe(409);
  expect((await server.app.inject("/api/matches/demo/leaderboard")).json().leaderboard[0]).toMatchObject(
    { rank: 1, points: points(last?.score.overRuns ?? 0)[1] },
  );
  expect(points(5)).toEqual([10, 3, 0]);
  expect(points(6)).toEqual([3, 10, 3]);
  expect(points(11)).toEqual([0, 3, 10]);
});
test("chat moderation, storage and sliding limit", async () => {
  const send = (text: string) => post("matches/demo/chat", { text }, token);
  expect((await send("f.u.c.k you")).statusCode).toBe(422);
  expect((await send("chutiya")).statusCode).toBe(422);
  for (let i = 0; i < 3; i++) expect((await send("Great shot!")).statusCode).toBe(200);
  expect((await send("One more")).statusCode).toBe(429);
  expect((await server.app.inject("/api/matches/demo/chat")).json().messages).toHaveLength(3);
});
test("ask from committed balls", async () => {
  const r = await post("matches/demo/ask", { question: "who is the top scorer?" }, token);
  expect(r.json().answer).toContain("Top scorer:");
});
import { users } from "./schema";
import { subscription } from "./push";
test("promotions are checked in the database and admin advances are capped", async () => {
  await server.db.update(users).set({ role: "admin" });
  const path = "matches/demo/simulate";
  expect((await post(path, { balls: 31 }, token)).statusCode).toBe(400);
  const result = await post(path, { balls: 2 }, token);
  expect(result.json().balls).toHaveLength(2);
  expect(result.json().balls[1].seq).toBe(result.json().balls[0].seq + 1);
});
test("push subscriptions require a trusted HTTPS push service", () => {
  const keys = { auth: "a".repeat(22), p256dh: "b".repeat(87) };
  expect(
    subscription.safeParse({ endpoint: "https://fcm.googleapis.com/push/test", keys }).success,
  ).toBe(true);
  expect(subscription.safeParse({ endpoint: "https://localhost:3000/", keys }).success).toBe(false);
});
