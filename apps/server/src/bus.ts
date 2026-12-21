import { createClient } from "redis";
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import type { Database } from "./db";
import type { Publish } from "./hub";
import { history } from "./live";
import { matches } from "./schema";
import { fail } from "./auth";

const windowScript = `
local now = redis.call('TIME')
local ms = now[1]*1000 + math.floor(now[2]/1000)
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', ms-10000)
if redis.call('ZCARD', KEYS[1]) >= 5 then return 0 end
redis.call('ZADD', KEYS[1], ms, ARGV[1])
redis.call('PEXPIRE', KEYS[1], 10000)
return 1`;
export interface Bus {
  publish: Publish;
  limit?: (user: string) => Promise<void>;
}
export async function bus(
  app: FastifyInstance,
  db: Database,
  send: Publish,
  url?: string,
): Promise<Bus> {
  const highWater = async () =>
    (await db.select({ seq: matches.seq }).from(matches).where(eq(matches.id, "demo")))[0].seq;
  let last = await highWater();
  let serial = Promise.resolve();
  const receive: Publish = (event) => {
    if (event.type !== "ball") {
      send(event);
      return;
    }
    const seq = Number(event.seq);
    serial = serial
      .then(async () => {
        if (seq <= last) return;
        if (seq > last + 1) {
          for (const row of await history(db, last, false, seq - 1)) {
            send(row);
            last = row.seq;
          }
        }
        send(event);
        last = seq;
      })
      .catch(console.error);
  };
  if (!url) return { publish: receive };
  const pub = createClient({ url, disableOfflineQueue: true }),
    sub = pub.duplicate();
  for (const c of [pub, sub]) {
    c.on("error", () => console.warn("Redis unavailable"));
    await c.connect();
  }
  const channel = "krikbuzz:demo";
  await sub.subscribe(channel, (text) => receive(JSON.parse(text)));
  // Recover even if the last publish was lost and no subsequent event arrives.
  const poll = setInterval(async () => {
    try {
      const end = await highWater();
      if (end > last) for (const b of await history(db, last, false, end)) receive(b);
    } catch (e) {
      console.error(e);
    }
  }, 600);
  app.addHook("onClose", async () => {
    clearInterval(poll);
    sub.destroy();
    pub.destroy();
    await serial;
  });
  return {
    publish(event) {
      const stamped = { ...event, emittedAt: Date.now() };
      void pub.publish(channel, JSON.stringify(stamped)).catch(() => receive(stamped));
    },
    async limit(user) {
      const accepted = await pub.eval(windowScript, {
        keys: [`${channel}:limit:${user}`],
        arguments: [randomUUID()],
      });
      if (!accepted) fail(429, "Too many messages. Try again shortly.");
    },
  };
}
