import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { eq } from "drizzle-orm";
import { createApp } from "./app";
import { emailSender } from "./email";
import { challenges, users } from "./schema";
import type { Session } from "shared";

if (!process.env.DATABASE_URL) process.loadEnvFile();
const inbox = vi.fn(async (_email: string, _purpose: string, _code: string) => {});
let server: Awaited<ReturnType<typeof createApp>>;
beforeAll(async () => {
  server = await createApp(`test_${randomUUID().replaceAll("-", "")}`, inbox);
});
afterAll(async () => server?.app.close());
let clientNumber = 0;
beforeEach(() => {
  clientNumber++;
  inbox.mockClear();
});
function post(action: string, payload: object) {
  return server.app.inject({
    remoteAddress: `127.0.0.${clientNumber}`,
    method: "POST",
    url: `/api/auth/${action}`,
    payload,
  });
}
const fan = { email: "fan@example.test", name: "Asha", password: randomUUID() };
const latest = () => inbox.mock.calls[inbox.mock.calls.length - 1][2];
const invalid = (code: string) => (code === "123456" ? "654321" : "123456");

test("sign-up requires inbox access, binds codes to addresses and accepts a code only once", async () => {
  const another = { ...fan, email: "other@example.test" };
  const request = await post("signup", { ...fan, email: "  FAN@EXAMPLE.test " });
  expect(request.statusCode).toBe(202);
  expect(request.json()).toEqual({ requiresCode: true, retryAfter: 60 });
  const code = latest();
  expect(code).toMatch(/^\d{6}$/);
  expect(inbox).toHaveBeenCalledWith(fan.email, "signup", code);
  expect((await post("signup", fan)).statusCode).toBe(202);
  expect(inbox).toHaveBeenCalledTimes(1);
  expect((await post("signup", { ...another, code })).statusCode).toBe(400);
  expect((await post("signup", { ...fan, code: invalid(code) })).statusCode).toBe(400);
  expect(await server.db.select().from(users).where(eq(users.email, fan.email))).toHaveLength(0);
  const attempts = await Promise.all([1, 2].map(() => post("signup", { ...fan, code })));
  expect(attempts.filter((r) => r.statusCode === 200)).toHaveLength(1);
  expect(attempts.filter((r) => r.statusCode === 400 || r.statusCode === 409)).toHaveLength(1);
});

test("changing a password revokes outstanding credentials", async () => {
  const fan = { email: "reset@example.test", name: "Riya", password: randomUUID() };
  await post("signup", fan);
  const created = (await post("signup", { ...fan, code: latest() })).json<Session>();
  expect(created.user.email).toBe(fan.email);
  inbox.mockClear();
  expect((await post("login", { ...fan, password: randomUUID() })).statusCode).toBe(401);
  expect(inbox).not.toHaveBeenCalled();
  expect((await post("login", fan)).statusCode).toBe(202);
  const token = (await post("login", { ...fan, code: latest() })).json<Session>().token;
  expect(token).toBeTruthy();
  const access = (t: string) =>
    server.app.inject({
      url: "/api/matches/demo/leaderboard",
      headers: { authorization: `Bearer ${t}` },
    });
  expect((await access(token)).statusCode).toBe(200);
  const old = server.app.jwt.sign({ sub: created.user.id });
  expect((await access(old)).statusCode).toBe(401);
  expect((await post("login", fan)).statusCode).toBe(202);
  const loginCode = latest();
  const fake = await post("forgot-password", { email: "nobody@example.test" });
  const real = await post("forgot-password", { email: fan.email });
  expect(fake.statusCode).toBe(202);
  expect(fake.json()).toEqual(real.json());
  await vi.waitFor(() => expect(inbox).toHaveBeenCalledWith(fan.email, "reset", expect.any(String)));
  const code = latest();
  const password = randomUUID();
  const reset = { email: fan.email, password, code };
  expect((await post("reset-password", { ...reset, code: invalid(code) })).statusCode).toBe(400);
  expect((await post("reset-password", reset)).statusCode).toBe(200);
  expect((await post("reset-password", reset)).statusCode).toBe(400);
  expect((await access(token)).statusCode).toBe(401);
  expect((await access(created.token)).statusCode).toBe(401);
  expect((await post("login", fan)).statusCode).toBe(401);
  expect((await post("login", { ...fan, password, code: loginCode })).statusCode).toBe(400);
  expect((await post("login", { ...fan, password })).statusCode).toBe(202);
  expect(inbox.mock.calls.at(-1)?.[1]).toBe("login");
  expect((await post("login", { ...fan, password, code: latest() })).json().token).toBeTruthy();
}, 20000);

test("expiry and five wrong guesses both invalidate a code", async () => {
  const input = { ...fan, email: "timeout@example.test" };
  await post("signup", input);
  await server.db
    .update(challenges)
    .set({ sentAt: new Date(0) })
    .where(eq(challenges.email, input.email));
  expect((await post("signup", { ...input, code: latest() })).statusCode).toBe(400);
  await post("signup", input);
  const code = latest();
  for (let i = 0; i < 5; i++)
    expect((await post("signup", { ...input, code: invalid(code) })).statusCode).toBe(400);
  expect((await post("signup", { ...input, code })).statusCode).toBe(400);
});
test("email provider keeps credentials in headers, fails closed and never returns the code", async () => {
  expect(emailSender({})).toBeUndefined();
  const send = vi.fn(async () => Response.json({ messageId: "test" }, { status: 201 }));
  const sender = emailSender({ BREVO_API_KEY: "fixture", MAIL_FROM: "sender@example.test" }, send);
  await sender?.(fan.email, "reset", "001122");
  expect(send).toHaveBeenCalledWith(
    "https://api.brevo.com/v3/smtp/email",
    expect.objectContaining({
      headers: expect.objectContaining({ "api-key": "fixture" }),
      body: expect.stringContaining("001122"),
      method: "POST",
    }),
  );
  inbox.mockRejectedValueOnce(Error("provider details"));
  const reply = await post("signup", { ...fan, email: "provider@example.test" });
  expect(reply.statusCode).toBe(503);
  expect(reply.body).not.toContain("provider details");
});
