import { setTimeout as sleep } from "node:timers/promises";
import { matches } from "./schema";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { WebSocketServer, WebSocket } from "ws";
import { z } from "zod";
import type { Ball } from "shared";
import { history } from "./live";
import type { Database } from "./db";

export type Frame = { seq?: number; text: string };
export async function replay(
  since: number,
  subscribe: (send: (frame: Frame) => void) => void,
  query: () => Promise<Ball[]> | AsyncIterable<Ball[]>,
  write: (text: string) => void,
) {
  let last = since;
  let pending: Frame[] | null = [];
  const forward = ({ seq, text }: Frame) => {
    if (seq !== undefined) {
      if (seq <= last) return;
      last = seq;
    }
    write(text);
  };
  subscribe((frame) => (pending ? pending.push(frame) : forward(frame)));
  const backlog = await query();
  for await (const page of Array.isArray(backlog) ? [backlog] : backlog) {
    for (const ball of page) forward({ seq: ball.seq, text: JSON.stringify(ball) });
  }
  for (const frame of pending) forward(frame);
  pending = null;
}
export type Publish = (event: { type: string; [key: string]: unknown } | Ball) => void;
async function* pages(db: Database, ws: WebSocket, cursor: number) {
  const [{ seq: end }] = await db
    .select({ seq: matches.seq })
    .from(matches)
    .where(eq(matches.id, "demo"));
  while (cursor < end && ws.readyState === WebSocket.OPEN) {
    const page = await history(db, cursor, false, end, 256);
    if (!page.length) break;
    yield page;
    cursor = page[page.length - 1].seq;
    const deadline = Date.now() + 5000;
    while (ws.bufferedAmount > 1024 * 1024 && ws.readyState === WebSocket.OPEN) {
      if (Date.now() > deadline) {
        ws.terminate();
        return;
      }
      await sleep(15);
    }
  }
}
export function hub(app: FastifyInstance, db: Database) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  const clients = new Map<WebSocket, (frame: Frame) => void>();
  const waiting = new Set<WebSocket>();
  const timer = setInterval(() => {
    for (const ws of clients.keys()) {
      if (waiting.has(ws)) {
        ws.terminate();
        continue;
      }
      waiting.add(ws);
      ws.ping();
    }
  }, 25000);
  app.server.on("upgrade", (req, socket, head) => {
    const url = URL.parse(req.url ?? "/", "http://localhost");
    if (!url) {
      socket.destroy();
      return;
    }
    const params = z
      .object({
        matchId: z.literal("demo"),
        since: z.coerce.number().int().nonnegative().max(2147483647).optional(),
      })
      .safeParse(Object.fromEntries(url.searchParams));
    if (url.pathname !== "/ws" || !params.success) {
      socket.end("HTTP/1.1 400 Bad Request\r\n\r\n");
      return;
    }
    const { since } = params.data;
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.on("error", () => ws.terminate());
      ws.on("pong", () => waiting.delete(ws));
      ws.on("close", () => {
        waiting.delete(ws);
        clients.delete(ws);
      });
      const write = (text: string) => {
        if (ws.readyState !== WebSocket.OPEN) return;
        if (ws.bufferedAmount > 4 * 1024 * 1024) ws.terminate();
        else ws.send(text);
      };
      if (since === undefined) clients.set(ws, (frame) => write(frame.text));
      else
        replay(
          since,
          (fn) => clients.set(ws, fn),
          () => pages(db, ws, since),
          write,
        ).catch(() => ws.terminate());
    });
  });
  app.addHook("preClose", async () => {
    clearInterval(timer);
    for (const ws of clients.keys()) ws.terminate();
    wss.close();
  });
  const publish: Publish = (event) => {
    const frame = {
      seq: event.type === "ball" ? Number(event.seq) : undefined,
      text: JSON.stringify({ emittedAt: Date.now(), ...event }),
    };
    for (const send of clients.values()) send(frame);
  };
  return publish;
}
