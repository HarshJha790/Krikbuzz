import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { and, eq, lt, sql } from "drizzle-orm";
import { z } from "zod";
import type { Database } from "./db";
import { challenges as codes } from "./schema";

type Purpose = "signup" | "login" | "reset";
export type SendCode = (email: string, purpose: Purpose, code: string) => Promise<void>;
export const minutes = 10;
export const retryAfter = 60;
const actions = { signup: "create your account", login: "sign in", reset: "reset your password" };

export function emailSender(env: NodeJS.ProcessEnv, request = fetch): SendCode | undefined {
  const key = env.BREVO_API_KEY?.trim();
  const from = z.email().safeParse(env.MAIL_FROM?.trim());
  if (!key || !from.success) return;
  return async (email, purpose, code) => {
    const res = await request("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "content-type": "application/json", "api-key": key },
      body: JSON.stringify({
        sender: { name: "Krikbuzz Live", email: from.data },
        to: [{ email }],
        subject: `Your Krikbuzz code to ${actions[purpose]}`,
        textContent: `Use ${code} to ${actions[purpose]} on Krikbuzz Live. It expires in ${minutes} minutes. Never share your code. If you didn't request it, ignore this email.`,
      }),
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw Error("Email rejected");
  };
}

export function challenges(db: Database, secret: string, send: SendCode | undefined) {
  const digest = (email: string, purpose: Purpose, version: number, code: string) =>
    createHmac("sha256", secret)
      .update(JSON.stringify(["email-code", email, purpose, version, code]))
      .digest("hex");
  const key = (email: string, purpose: Purpose) =>
    and(eq(codes.email, email), eq(codes.purpose, purpose));
  const expired = lt(codes.sentAt, sql`now() - ${minutes} * interval '1 minute'`);

  async function issue(email: string, purpose: Purpose, version: number) {
    if (!send) return false;
    const code = randomInt(1000000).toString().padStart(6, "0");
    const hash = digest(email, purpose, version, code);
    await db.delete(codes).where(expired);
    // Reserve before sending so parallel requests cannot send competing codes.
    const created = await db
      .insert(codes)
      .values({ email, purpose, digest: hash })
      .onConflictDoUpdate({
        target: [codes.email, codes.purpose],
        set: { digest: hash, sentAt: sql`now()`, attempts: 0 },
        setWhere: lt(codes.sentAt, sql`now() - ${retryAfter} * interval '1 second'`),
      })
      .returning({ sent: codes.sentAt });
    if (!created.length) return true;
    try {
      await send(email, purpose, code);
      return true;
    } catch {
      await db.delete(codes).where(and(key(email, purpose), eq(codes.digest, hash)));
      console.warn("Unable to deliver a Krikbuzz verification email");
      return false;
    }
  }
  async function consume(email: string, purpose: Purpose, version: number, code: string) {
    const expected = Buffer.from(digest(email, purpose, version, code), "hex");
    return db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(codes)
        .where(and(key(email, purpose), lt(codes.attempts, 5), sql`not (${expired})`))
        .for("update");
      if (!row) return false;
      if (!timingSafeEqual(Buffer.from(row.digest, "hex"), expected)) {
        // Commit failed guesses, including the fifth. A rejected transaction would undo the limit.
        await tx
          .update(codes)
          .set({ attempts: row.attempts + 1 })
          .where(key(email, purpose));
        return false;
      }
      await tx.delete(codes).where(key(email, purpose));
      return true;
    });
  }
  return { issue, consume };
}
