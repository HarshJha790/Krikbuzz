import { expect, test, vi } from "vitest";
import type { Ball, Play } from "shared";
import { answer } from "./ask";
import { deliver, opening } from "./engine";

function innings(plays: Play[], number = 1) {
  let state = opening(number, number === 2 ? 100 : undefined);
  return plays.map((play) => {
    const { facts, score, next } = deliver(state, play);
    state = next;
    return { ...facts, score } as Ball;
  });
}

const dot = { runs: 0, extras: 0 };
const wicket = { ...dot, wicket: "caught" } as const;
const first = innings([
  { runs: 0, extra: "wide", extras: 1 },
  { runs: 1, extra: "no-ball", extras: 1 },
  { runs: 0, extra: "bye", extras: 2 },
  { runs: 0, extra: "leg-bye", extras: 1 },
  { runs: 4, extras: 0 },
  dot,
  dot,
  wicket,
  wicket,
]);
const second = innings([dot, wicket, wicket], 2);
const offline = { enabled: false, json: async () => null };

test("wicket leader questions use stored figures, even when model quota is unavailable", async () => {
  const ai = { enabled: true, json: vi.fn(async () => null) };
  for (const q of [
    "who took the most wicket",
    "Who has taken the most wickets?",
    "Which player has picked up the highest number of wickets?",
    "Who is the leading wicket-taker?",
    "Top wicket taker so far?",
    "Most wkts?",
    "Which bowler took the maximum wickets?",
  ]) {
    const reply = await answer(q, first.slice(0, -1), ai);
    expect(reply, q).toContain("Om Roy leads this innings with 1 wicket for 7 runs in 1 over.");
    expect(reply, q).toContain("Innings 1, 1.0 overs");
  }
  expect(ai.json).not.toHaveBeenCalled();
});

test("no leader until a wicket falls, and all tied leaders are named", async () => {
  expect(await answer("most wickets", first.slice(0, 6), offline)).toMatch(/^No wickets have fallen/);
  expect(await answer("who took the most wicket", first, offline)).toContain(
    "Om Roy and Ravi Bedi are tied for the lead in this innings with 1 wicket each",
  );
});

test("the match, the current innings and a requested innings can have different leaders", async () => {
  const justStarted = [...first, second[0]];
  expect(await answer("most wickets", justStarted, offline)).toContain("No wickets");
  expect(await answer("most wickets in this match", justStarted, offline)).toContain(
    "Om Roy and Ravi Bedi",
  );
  const both = [...first, ...second];
  expect(await answer("best bowler in the 1st innings", both, offline)).toContain(
    "Om Roy and Ravi Bedi",
  );
  expect(await answer("most wickets in second innings", both, offline)).toContain(
    "Neil Das leads this innings with 2 wickets",
  );
  expect(await answer("most wickets across both innings", both, offline)).toContain(
    "Neil Das leads the match with 2 wickets",
  );
  expect(await answer("most wickets in innings 2", first, offline)).toContain("No balls yet");
});

test("everyday scoring questions work without mistaking outside records for demo statistics", async () => {
  expect(await answer("Who scored the most runs?", first, offline)).toContain(
    "Top scorer: Aarav Shah (5 runs)",
  );
  for (const q of [
    "Who took the most wickets in the IPL?",
    "Who will take the most wickets?",
    "Has Rohit Sharma scored the most runs?",
    "Which bowler took the most wickets for Australia?",
  ]) {
    expect(await answer(q, first, offline), q).toContain("I can only answer");
  }
});
