import type { Play, Score, Facts } from "shared";
export const squads = [
  [
    "Aarav Shah",
    "Nikhil Rao",
    "Karan Dev",
    "Rohan Patil",
    "Varun Mehta",
    "Amit Kale",
    "Adil Khan",
    "Jay Bora",
    "Ari Nair",
    "Raj Lal",
    "Neil Das",
  ],
  [
    "Kabir Sen",
    "Yash Malik",
    "Veer Sethi",
    "Dev Jain",
    "Rehan Ali",
    "Dhruv Paul",
    "Akash Gill",
    "Arun Dutt",
    "Sam Pal",
    "Ravi Bedi",
    "Om Roy",
  ],
];
export function opening(innings = 1, target?: number) {
  const score: Score = {
    innings,
    target,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    rate: 0,
    overs: "0.0",
    overRuns: 0,
    ended: false,
    finished: false,
  };
  return { score, striker: 0, partner: 1, seed: 41391 + innings, freeHit: false };
}
export type State = ReturnType<typeof opening>;
function roll(seed: number, freeHit: boolean): Play {
  const n = seed % 1000;
  if (n < 35) return { runs: 0, extra: "wide", extras: 1 };
  if (n < 53) return { runs: seed % 2, extra: "no-ball", extras: 1 };
  if (n < 80) return { runs: 0, extra: n < 67 ? "bye" : "leg-bye", extras: 1 };
  if (n < 124 && !freeHit) return { runs: 0, extras: 0, wicket: n % 2 ? "bowled" : "caught" };
  return { runs: n < 365 ? 0 : n < 700 ? 1 : n < 806 ? 2 : n < 940 ? 4 : 6, extras: 0 };
}
export function bowlerFor(innings: number, over: number) {
  return squads[2 - innings][10 - ((over - 1) % 5)];
}

// Both the simulator and scorecard need the pair facing the *next* delivery.
export function battingEnds(facts: Facts, wickets: number) {
  const bat = squads[facts.innings - 1];
  let striker = facts.wicket ? wickets + 1 : bat.indexOf(facts.batter);
  let partner = bat.indexOf(facts.nonStriker);
  const crossed = (facts.runs + facts.extras - Number(!facts.legal)) % 2 !== 0;
  if (crossed !== (facts.legal && facts.ball === 6)) [striker, partner] = [partner, striker];
  return { striker, partner };
}

export function deliver(prev: State, forced?: Play) {
  const { score: s, ...rest } = prev;
  const { striker, partner } = rest;
  const seed = (Math.imul(1664525, prev.seed) + 1013904223) >>> 0;
  const p = forced ?? roll(seed, prev.freeHit);
  const legal = p.extra !== "wide" && p.extra !== "no-ball";
  const over = Math.floor(s.legalBalls / 6) + 1;
  const bat = squads[s.innings - 1],
    batter = bat[striker];
  const facts: Facts = {
    ...p,
    legal,
    innings: s.innings,
    over,
    ball: (s.legalBalls % 6) + 1,
    batter,
    nonStriker: bat[partner],
    bowler: bowlerFor(s.innings, over),
    playerOut: p.wicket ? batter : undefined,
  };
  const legalBalls = s.legalBalls + Number(legal),
    runs = s.runs + p.runs + p.extras,
    wickets = s.wickets + Number(!!p.wicket);
  const complete = legal && legalBalls % 6 === 0;
  const ended = wickets === 10 || legalBalls === 120 || runs >= (s.target ?? Infinity);
  const score: Score = {
    ...s,
    deliveryOver: over,
    legalBalls,
    runs,
    wickets,
    overs: `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`,
    rate: legalBalls ? (runs * 6) / legalBalls : 0,
    required: s.target && !ended ? ((s.target - runs) * 6) / (120 - legalBalls) : undefined,
    ended,
    finished: ended && s.innings === 2,
    overRuns: s.overRuns + p.runs + p.extras,
  };
  const next = ended
    ? opening(score.finished ? 1 : 2, score.finished ? undefined : runs + 1)
    : {
        ...battingEnds(facts, wickets),
        seed,
        score: { ...score, overRuns: complete ? 0 : score.overRuns },
        freeHit: p.extra === "no-ball" || (!legal && prev.freeHit),
      };
  if (ended && !score.finished) next.score.first = { runs, wickets, overs: score.overs };
  return { facts, score, next, complete: complete || ended };
}
