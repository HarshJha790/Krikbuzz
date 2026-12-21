import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { credentials, signup, type User } from "shared";
import type { Database } from "./db";
import { users } from "./schema";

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
  let id: string;
  try {
    id = (await req.jwtVerify<{ sub: string }>()).sub;
  } catch {
    fail(401, "Sign in again");
  }
  const [user] = await db.select(fields).from(users).where(eq(users.id, id));
  if (!user) fail(401, "Sign in again");
  if (admin && user.role !== "admin") fail(403, "Admin only");
  return user;
}
export async function auth(app: FastifyInstance, db: Database) {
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
  const throttle = limiter(20, 60000);
  app.addHook("onClose", async () => throttle.stop());
  const session = (user: User) => ({ user, token: app.jwt.sign({ sub: user.id }, { expiresIn: "1d" }) });
  app.post("/api/auth/signup", async (req) => {
    throttle.check(req.ip);
    const { name, email, password } = signup.parse(req.body);
    const [user] = await db
      .insert(users)
      .values({ name, email, hash: await bcrypt.hash(password, 12) })
      .onConflictDoNothing()
      .returning(fields);
    if (!user) fail(409, "Email is already registered");
    return session(user);
  });
  app.post("/api/auth/login", async (req) => {
    throttle.check(req.ip);
    const { email, password } = credentials.parse(req.body);
    const [user] = await db
      .select({ ...fields, hash: users.hash })
      .from(users)
      .where(eq(users.email, email));
    if (!user || !(await bcrypt.compare(password, user.hash))) fail(401, "Invalid credentials");
    const { hash, ...profile } = user;
    return session(profile);
  });
}
