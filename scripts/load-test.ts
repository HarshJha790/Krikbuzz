import WebSocket from "ws";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
const urls = process.argv.slice(2);
if (!urls.length) urls.push("http://localhost:3000");
const snapshot = async () => (await (await fetch(urls[0] + "/api/matches")).json())[0].seq as number;
const start = await snapshot();
const last = Array<number>(50).fill(start);
let missing = 0,
  duplicates = 0,
  replayed = 0,
  failures = 0;
const latency: number[] = [];
function open(i: number, catchUp = false) {
  const ws = new WebSocket(
    urls[i % urls.length].replace(/^http/, "ws") + "/ws?matchId=demo&since=" + last[i],
  );
  ws.on("error", () => failures++);
  ws.on("message", (raw) => {
    const { type, seq, emittedAt } = JSON.parse(raw.toString());
    if (type !== "ball") return;
    if (seq <= last[i]) duplicates++;
    else missing += seq - last[i] - 1;
    last[i] = seq;
    if (emittedAt) latency.push(Date.now() - emittedAt);
    else if (catchUp) replayed++;
  });
  return ws;
}
const sockets = last.map((_, i) => open(i));
await sleep(4200);
sockets[0].close();
await sleep(4300);
sockets[0] = open(0, true);
await sleep(4900);
const end = await snapshot();
await sleep(300);
for (const ws of sockets) ws.close();
missing += last.reduce((sum, n) => sum + Math.max(0, end - n), 0);
const maxMs = Math.max(...latency);
console.log({
  start,
  end,
  clients: last.length,
  missing,
  duplicates,
  replayed,
  failures,
  liveSamples: latency.length,
  maxMs,
});
assert(
  end - start >= 4 &&
    missing === 0 &&
    duplicates === 0 &&
    failures === 0 &&
    replayed > 0 &&
    latency.length >= 150 &&
    maxMs < 1000,
);
