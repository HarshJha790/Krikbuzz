import { randomUUID } from "node:crypto";
import { test, expect } from "vitest";
import { WebSocket } from "ws";
import { connect } from "./db";
import { simulator, history } from "./live";
import { createApp } from "./app";
import { deliver, opening } from "./engine";
import { nextOver, type Ball } from "shared";
if (!process.env.DATABASE_URL) process.loadEnvFile();
test("restart, loop rollover, paged replay and broadcast remain contiguous", async () => {
  const schema = `test_${randomUUID().replaceAll("-", "")}`;
  const db = await connect(schema);
  const first = await simulator(db, () => {}).step(false);
  await db.$client.end();
  const { app, sim, db: resumed } = await createApp(schema);
  const addr = await app.listen({ host: "127.0.0.1", port: 0 });
  try {
    let state = deliver(opening()).next;
    let end = 0;
    for (let seq = 2; seq <= 270; seq++) {
      const expected = deliver(state);
      const actual = await sim.step(false);
      expect(actual?.seq).toBe(seq);
      expect(actual?.score).toEqual(expected.score);
      if (actual?.score.finished) end = seq;
      if (end && seq === end + 1) {
        expect(actual?.key).toBe(first?.key);
        expect(actual?.cycle).toBe(2);
      }
      state = expected.next;
    }
    expect(end).toBeGreaterThan(0);
    expect(await history(resumed, 0)).toHaveLength(270);
    const socket = new WebSocket(`${addr.replace("http", "ws")}/ws?matchId=demo&since=0`);
    const seen: number[] = [];
    const completed = new Promise<void>((resolve, reject) => {
      socket.on("error", reject);
      socket.on("message", (raw) => {
        const event = JSON.parse(raw.toString()) as Ball;
        if (event.type === "ball") seen.push(event.seq);
        if (seen.length === 1) sim.step(false).catch(reject);
        if (event.seq === 271) resolve();
      });
    });
    await completed;
    socket.close();
    expect(seen).toEqual(Array.from({ length: 271 }, (_, i) => i + 1));
  } finally {
    await app.close();
  }
}, 30000);
test("wide starts the over, sixth legal ball leaves the next pick open", () => {
  let state = opening();
  expect(nextOver(state.score)?.over).toBe(1);
  const wide = deliver(state, { extra: "wide", runs: 0, extras: 1 });
  expect(nextOver(wide.score)?.over).toBe(2);
  state = wide.next;
  for (let i = 0; i < 6; i++) state = deliver(state, { runs: 0, extras: 0 }).next;
  expect(nextOver(state.score)?.over).toBe(2);
  expect(nextOver(deliver(state, { extra: "no-ball", runs: 1, extras: 1 }).score)?.over).toBe(3);
});
