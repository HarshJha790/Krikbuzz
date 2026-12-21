import { test, expect } from "vitest";
import { opening, deliver } from "./engine";
const dot = { runs: 0, extras: 0 };
test("illegal balls, free hit, extras and strike", () => {
  const wide = deliver(opening(), { ...dot, extra: "wide", extras: 1 });
  expect(wide.score).toMatchObject({ runs: 1, legalBalls: 0, overs: "0.0" });
  const nb = deliver(wide.next, { extra: "no-ball", extras: 1, runs: 1 });
  expect(nb.next).toMatchObject({ freeHit: true, striker: 1 });
  for (const extra of ["bye", "leg-bye"] as const) {
    const b = deliver(nb.next, { runs: 0, extra, extras: 1 });
    expect(b.score).toMatchObject({ runs: 4, rate: 24, overs: "0.1" });
    expect(b.facts.runs).toBe(0);
    expect(b.next.striker).toBe(0);
  }
});
test("six legal balls change ends, five bowlers rotate through twenty overs", () => {
  let state = opening();
  const counts = new Map<string, number>();
  for (let i = 1; i <= 120; i++) {
    const b = deliver(state, dot);
    counts.set(b.facts.bowler, (counts.get(b.facts.bowler) ?? 0) + 1);
    if (i === 6) expect(b.next.striker).toBe(1);
    state = b.next;
  }
  expect([...counts.values()]).toEqual([24, 24, 24, 24, 24]);
  expect(state.score.target).toBe(1);
  expect(deliver(state, { ...dot, runs: 1 }).score.finished).toBe(true);
});
test("all out and repeatable loop", () => {
  let state = opening();
  for (let i = 0; i < 10; i++) state = deliver(state, { ...dot, wicket: "caught" }).next;
  expect(state.score.innings).toBe(2);
  expect(deliver(state, { ...dot, extra: "wide", extras: 1 }).next).toEqual(opening());
});
