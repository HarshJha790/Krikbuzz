import { expect, test, vi } from "vitest";
import type { Ball, Play } from "shared";
import { answer } from "./ask";
import { onField } from "./scorecard";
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

test("strike follows crossings, illegal deliveries, wickets and the end of an over", async () => {
  const rows = innings([
    { ...dot, runs: 1 },
    { ...dot, extra: "wide", extras: 1 },
    { ...dot, extra: "no-ball", extras: 1 },
    dot,
    dot,
    dot,
    dot,
    wicket,
  ]);
  for (const sample of [rows.slice(0, 1), rows.slice(0, 2), rows.slice(0, 3)]) {
    expect(await answer("who's on the strike?", sample, offline)).toContain(
      `Nikhil Rao (0 off ${sample.length === 3 ? 1 : 0}) is on strike`,
    );
  }
  expect(await answer("free hit?", rows.slice(0, 3), offline)).toContain("next delivery is a free hit");
  const result = await answer("whos on strike", rows, offline);
  expect(result).toContain("Aarav Shah (1 off 1) is on strike");
  expect(result).toContain("Karan Dev (0 off 0)");
  expect(result).toContain("Ravi Bedi is bowling");
  expect(await answer("who is bowling now", rows, offline)).toContain("Ravi Bedi");
  expect(await answer("who was the last wicket?", rows, offline)).toContain("Nikhil Rao");
});

test("a name can be short, mixed case or a surname and can refer to either innings", async () => {
  const both = [...first, ...second];
  for (const q of [
    "how much OM scored",
    "how many runs did Roy score?",
    "Om Roy's batting",
    "om ne kitne run banaye?",
  ])
    expect(await answer(q, both, offline), q).toContain("Om Roy hasn't batted yet");
  expect(await answer("how many wickets has Om taken?", both, offline)).toContain(
    "Om Roy: 1 wicket for 7 runs",
  );
  expect(await answer("Om economy", both, offline)).toContain("Economy: 7.00");
  expect(await answer("how much Aarav scored?", both, offline)).toContain("Aarav Shah: 5 runs");
  expect(await answer("Dev stats", both, offline)).toContain("Karan Dev or Dev Jain");
  expect(await answer("Aarav vs Om", both, offline)).toContain("Aarav Shah scored 5 runs");
  expect(await answer("How much did Rohit score?", both, offline)).toContain("only answer");
  const lower = innings([...Array(9).fill(wicket), { ...dot, runs: 6 }], 2);
  expect(await answer("how much OM scored", lower, offline)).toContain(
    "Om Roy: 6 runs from 1 ball, not out",
  );
});

test("equations distinguish the defending side, chasers, innings breaks and the final result", async () => {
  expect(await answer("how much mumai tigers needs to win", first, offline)).toContain("batting first");
  expect(await answer("how much mumai tigers needs to win", second, offline)).toContain(
    "Mumbai Tigers are defending 99",
  );
  expect(await answer("How much do Delhi need to win?", second, offline)).toContain(
    "100 runs from 117 balls",
  );
  const finish = innings(Array(10).fill(wicket));
  expect(await answer("What's Delhi's target?", finish, offline)).toContain("1 run from 120 balls");
  const tie = innings(
    [...Array(16).fill({ ...dot, runs: 6 }), { ...dot, runs: 3 }, ...Array(10).fill(wicket)],
    2,
  );
  expect(await answer("who won?", tie, offline)).toContain("Match tied at 99");
  const win = innings(Array(17).fill({ ...dot, runs: 6 }), 2);
  expect(await answer("Who won the match?", win, offline)).toContain("Delhi Falcons won by 10 wickets");
  expect(await answer("What is the result?", innings(Array(10).fill(wicket), 2), offline)).toContain(
    "Mumbai Tigers won by 99 runs",
  );
});

test("scorecard, over details and phases stay inside the requested innings", async () => {
  const both = [...first, ...second];
  for (const [q, expected] of Object.entries({
    "What is Mumbai's score?": "Mumbai Tigers: 10/2",
    "How many balls left?": "117 balls",
    "Show both teams' scores": "Delhi Falcons: 0/2",
    "Who is the top scorer for Mumbai?": "Aarav Shah",
    "What happened at 0.2?": "Neil Das",
    "How many runs were scored in over 1 in the first innings?": "Over 1: 10 runs",
    "score after 1 over in first innings": "After 1 over: 10/1",
    "Delhi powerplay": "Overs 1–6: 0 runs",
    "Delhi playing XI": "Om Roy",
    "Extras in the first innings": "Wides: 1",
    "Who opened for Mumbai?": "Aarav Shah and Nikhil Rao",
    "which team is batting": "Delhi Falcons",
    "how many wickets in hand": "8 wickets",
    "who took the most wickets for Delhi": "Om Roy and Ravi Bedi",
    "first innings bowling card": "Om Roy: 1 wicket",
    "Mumbai batting card": "Aarav Shah: 5 runs",
  }))
    expect(await answer(q, both, offline), q).toContain(expected);
});

test("follow-up wording, milestones and rates use the right statistic", async () => {
  const sample = innings([...Array(9).fill({ ...dot, runs: 6 }), ...Array(6).fill(dot)]);
  // Even runs keep the same batter until the over changes.
  const fifty = innings(Array(15).fill({ ...dot, runs: 6 }));
  for (const [q, expected] of Object.entries({
    "Who hit the last six?": "Nikhil Rao hit a six off Ravi Bedi",
    "who is to bat next?": "Karan Dev",
    "how many wickets did Om pick up?": "Om Roy: 0 wickets",
    "how many runs did Om give away?": "Om Roy: 0 wickets for 36 runs",
    "highest strike rate": "Aarav Shah: 36 runs",
    "how many runs scored by each batsman": "Nikhil Rao: 18 runs",
    "how much Rohit": "only answer",
    "how many overs played?": "15 legal balls",
    "who hit a century?": "Nobody has reached 100",
    "what is the best economy": "Sam Pal: 0 wickets for 0 runs",
    "Is Om playing?": "Om Roy plays for Delhi Falcons",
  }))
    expect(await answer(q, sample, offline), q).toContain(expected);
  expect(await answer("Who scored the fastest 50?", fifty, offline)).toContain(
    "Aarav Shah reached 50 in 9 balls",
  );
});

test("the simulated strike and bowler remain correct throughout a full match", async () => {
  let state = opening();
  for (let i = 0; i < 300; i++) {
    const { facts, score, next } = deliver(state);
    const ball = { ...facts, score } as Ball;
    const field = onField(ball);
    if (score.ended) expect(field).toBeNull();
    else {
      const expected = deliver(next).facts;
      expect(field).toEqual({
        striker: expected.batter,
        partner: expected.nonStriker,
        bowler: expected.bowler,
      });
    }
    if (score.finished) return;
    state = next;
  }
  throw Error("Demo did not finish");
});
