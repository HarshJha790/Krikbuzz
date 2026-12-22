import bcrypt from "bcryptjs";
import { and, eq, sql } from "drizzle-orm";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { credentials, signup, type User } from "shared";
import type { Database } from "./db";
import { challenges as emailCodes, subscriptions, users } from "./schema";
import { challenges, retryAfter, type SendCode } from "./email";
import { z } from "zod";

export function fail(statusCode: number, message: string): never {
  throw Object.assign(Error(message), { statusCode });
}
export function limiter(limit: number, window: number) {
  const hits = new Map<string, number[]>();
  const clean = setInterval(() => {
    for (const [k, list] of hits) if (list[list.length - 1] <= Date.now() - window) hits.delete(k);
  }, window);
  clean.unref();
  return {
    stop: () => clearInterval(clean),
    check(key: string) {
      const now = Date.now(),
        list = (hits.get(key) ?? []).filter((v) => v > now - window);
      if (list.length >= limit) fail(429, "Too many requests. Try again shortly.");
      hits.set(key, [...list, now]);
    },
  };
}
const fields = { id: users.id, name: users.name, role: users.role, email: users.email };
export async function identity(db: Database, req: FastifyRequest, admin = false): Promise<User> {
  let claims: { sub: string; version: number };
  try {
    claims = await req.jwtVerify<typeof claims>();
  } catch {
    fail(401, "Sign in again");
  }
  if (!Number.isInteger(claims.version)) fail(401, "Sign in again");
  const [user] = await db
    .select(fields)
    .from(users)
    .where(and(eq(users.id, claims.sub), eq(users.sessionVersion, claims.version)));
  if (!user) fail(401, "Sign in again");
  if (admin && user.role !== "admin") fail(403, "Admin only");
  return user;
}
export async function auth(app: FastifyInstance, db: Database, secret: string, send?: SendCode) {
  const { ADMIN_EMAIL: email, ADMIN_PASSWORD: password } = process.env;
  if (email || password) {
    const admin = credentials.parse({ email, password });
    const hash = await bcrypt.hash(admin.password, 12);
    const [existing] = await db.select().from(users).where(eq(users.email, admin.email));
    if (existing?.role === "fan") throw Error("Admin email belongs to a fan");
    await db
      .insert(users)
      .values({ email: admin.email, name: "Admin", hash, role: "admin" })
      .onConflictDoUpdate({ target: users.email, set: { hash }, setWhere: eq(users.role, "admin") });
  }
  const throttle = limiter(30, 60000);
  const mailLimit = limiter(6, 15 * 60000);
  const otp = challenges(db, secret, send);
  const code = z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Enter the six-digit code.");
  const invalid = "That code is invalid or expired. Check your latest email or request a new code.";
  const unavailable = "Email verification is unavailable. Please try again later.";
  const challenge = { requiresCode: true, retryAfter } as const;
  const versioned = { ...fields, version: users.sessionVersion };
  const session = ({ version, ...user }: User & { version: number }) => ({
    user,
    token: app.jwt.sign({ sub: user.id, version }, { expiresIn: "1d" }),
  });
  const dummy = await bcrypt.hash("no matching account", 12);
  app.addHook("onClose", async () => {
    throttle.stop();
    mailLimit.stop();
  });

  app.post("/api/auth/signup", async (req, reply) => {
    throttle.check(req.ip);
    const data = signup.extend({ code: code.optional() }).parse(req.body);
    const { name, email, password } = data;
    const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
    if (existing) fail(409, "Email is already registered. Sign in or reset your password.");
    if (!data.code) {
      mailLimit.check(email);
      if (!(await otp.issue(email, "signup", 0))) fail(503, unavailable);
      return reply.code(202).send(challenge);
    }
    if (!(await otp.consume(email, "signup", 0, data.code))) fail(400, invalid);
    const [user] = await db
      .insert(users)
      .values({ name, email, hash: await bcrypt.hash(password, 12) })
      .onConflictDoNothing()
      .returning(versioned);
    if (!user) fail(409, "Email is already registered");
    return session(user);
  });
  app.post("/api/auth/login", async (req, reply) => {
    throttle.check(req.ip);
    const data = credentials.extend({ code: code.optional() }).parse(req.body);
    const { email, password } = data;
    const [user] = await db
      .select({ ...versioned, hash: users.hash })
      .from(users)
      .where(eq(users.email, email));
    const correct = await bcrypt.compare(password, user?.hash ?? dummy);
    if (!user || !correct) fail(401, "Incorrect email or password.");
    const { hash, ...profile } = user;
    if (!data.code) {
      mailLimit.check(email);
      if (!(await otp.issue(email, "login", user.version))) fail(503, unavailable);
      return reply.code(202).send(challenge);
    }
    if (!(await otp.consume(email, "login", user.version, data.code))) fail(400, invalid);
    return session(profile);
  });

  app.post("/api/auth/forgot-password", async (req, reply) => {
    throttle.check(req.ip);
    const { email } = credentials.pick({ email: true }).parse(req.body);
    if (!send) fail(503, unavailable);
    mailLimit.check(email);
    // Return the same response before delivery for registered and unknown addresses.
    const [user] = await db
      .select({ role: users.role, version: users.sessionVersion })
      .from(users)
      .where(eq(users.email, email));
    if (user?.role === "fan")
      void otp
        .issue(email, "reset", user.version)
        .catch(() => console.warn("Password recovery temporarily unavailable"));
    return reply.code(202).send(challenge);
  });
  app.post("/api/auth/reset-password", async (req) => {
    throttle.check(req.ip);
    const data = credentials.extend({ code }).parse(req.body);
    const [user] = await db.select(versioned).from(users).where(eq(users.email, data.email));
    if (user?.role !== "fan" || !(await otp.consume(data.email, "reset", user.version, data.code)))
      fail(400, invalid);
    const hash = await bcrypt.hash(data.password, 12);
    await db.transaction(async (tx) => {
      const updated = await tx
        .update(users)
        .set({ hash, sessionVersion: sql`${users.sessionVersion} + 1` })
        .where(and(eq(users.id, user.id), eq(users.role, "fan"), eq(users.sessionVersion, user.version)))
        .returning({ id: users.id });
      if (!updated.length) fail(400, invalid);
      await tx.delete(emailCodes).where(eq(emailCodes.email, data.email));
      await tx.delete(subscriptions).where(eq(subscriptions.userId, user.id));
    });
    return { ok: true };
  });
}
