import webpush from "web-push";
import type { FastifyInstance } from "fastify";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { identity, fail } from "./auth";
import type { Database } from "./db";
import type { Publish } from "./hub";
import { subscriptions as sub } from "./schema";
import type { Ball } from "shared";

const allowed = new Set([
  "fcm.googleapis.com",
  "updates.push.services.mozilla.com",
  "web.push.apple.com",
]);
export const subscription = z.object({
  endpoint: z
    .url()
    .max(2000)
    .refine((value) => {
      const url = new URL(value);
      return (
        url.protocol === "https:" &&
        !url.username &&
        !url.password &&
        !url.port &&
        allowed.has(url.hostname)
      );
    }),
  keys: z.object({ p256dh: z.base64url().length(87), auth: z.base64url().length(22) }),
});
export function notifications(
  app: FastifyInstance,
  db: Database,
  publish: Publish,
  env: NodeJS.ProcessEnv,
): Publish {
  const { VAPID_PRIVATE_KEY: privateKey, VAPID_PUBLIC_KEY: publicKey, VAPID_SUBJECT: subject } = env;
  const enabled = !!(privateKey && publicKey && subject);
  app.get("/api/push", async () => ({ publicKey: enabled ? publicKey : null }));
  if (!enabled) return publish;
  webpush.setVapidDetails(subject, publicKey, privateKey);
  app.post("/api/push", async (req) => {
    const { id: userId } = await identity(db, req);
    const { remove, ...body } = z
      .object({ remove: z.boolean().optional() })
      .passthrough()
      .parse(req.body);
    if (remove) await db.delete(sub).where(eq(sub.userId, userId));
    else {
      const { keys, endpoint } = subscription.parse(body);
      if (Buffer.from(keys.p256dh, "base64url")[0] !== 4) fail(400, "Invalid subscription");
      await db
        .insert(sub)
        .values({ userId, endpoint, ...keys })
        .onConflictDoUpdate({ target: sub.userId, set: { endpoint, ...keys } });
    }
    return { ok: true };
  });
  async function send(ball: Ball) {
    const rows = await db
      .update(sub)
      .set({ lastSent: new Date() })
      .where(sql`last_sent is null or last_sent < now()-interval '5 minutes'`)
      .returning();
    for (const { endpoint, userId, auth, p256dh } of rows) {
      try {
        await webpush.sendNotification(
          { endpoint, keys: { auth, p256dh } },
          JSON.stringify({ text: ball.commentary }),
          { TTL: 60, timeout: 4000 },
        );
      } catch (e) {
        if ([404, 410].includes((e as { statusCode: number }).statusCode))
          await db.delete(sub).where(and(eq(sub.userId, userId), eq(sub.endpoint, endpoint)));
      }
    }
  }
  return (event) => {
    publish(event);
    if (event.type === "ball" && event.wicket)
      void send(event as Ball).catch(() => console.warn("Wicket alert unavailable"));
  };
}
