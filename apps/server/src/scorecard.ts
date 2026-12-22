import { type Ball, teams } from "shared";
import { battingEnds, bowlerFor, squads } from "./engine";
export const formatNames = new Intl.ListFormat("en-IN");
export function leaders(rows: Map<string, number>) {
  const top = Math.max(...rows.values());
  const names = [...rows].filter(([, n]) => n === top).map(([name]) => name);
  return { top, names };
}
export function quantity(count: number, unit: string) {
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
}
export function bowlingFigures(list: Ball[], name: string) {
  const deliveries = list.filter((b) => b.bowler === name);
  const runs = deliveries.reduce(
    (n, b) => n + b.runs + (b.extra === "wide" || b.extra === "no-ball" ? b.extras : 0),
    0,
  );
  const legal = deliveries.filter((b) => b.legal).length;
  return { runs, legal };
}
export function wicketLeader(list: Ball[], bowl: Map<string, number>, scope: string) {
  const { top, names } = leaders(bowl);
  if (top === 0) return `No wickets have fallen in ${scope} yet.`;
  const count = quantity(top, "wicket");
  if (names.length > 1) {
    return `${formatNames.format(names)} are tied for the lead in ${scope} with ${count} each.`;
  }
  const { runs, legal } = bowlingFigures(list, names[0]);
  const overs = legal % 6 ? `${Math.floor(legal / 6)}.${legal % 6} overs` : quantity(legal / 6, "over");
  return `${names[0]} leads ${scope} with ${count} for ${quantity(runs, "run")} in ${overs}.`;
}
export function topScorer(bat: Map<string, number>) {
  const { top, names } = leaders(bat);
  if (!top) return "No batter has scored yet.";
  const runs = quantity(top, "run");
  if (names.length > 1) return `Joint top scorers: ${formatNames.format(names)} (${runs} each).`;
  return `Top scorer: ${names[0]} (${runs}).`;
}
export function figures(list: Ball[]) {
  const bat = new Map<string, number>(),
    bowl = new Map<string, number>();
  for (const b of list) {
    bat.set(b.batter, (bat.get(b.batter) ?? 0) + b.runs);
    bowl.set(b.bowler, (bowl.get(b.bowler) ?? 0) + Number(!!b.wicket));
  }
  return { bat, bowl };
}
export function highlights(list: Ball[]) {
  const { bat, bowl } = figures(list);
  const s = list[list.length - 1].score;
  return [
    `${teams[s.innings - 1]}: ${s.runs}/${s.wickets} in ${s.overs} overs.`,
    topScorer(bat),
    wicketLeader(list, bowl, "this innings"),
  ];
}

export function total(list: Ball[]) {
  return list.reduce((n, b) => n + b.runs + b.extras, 0);
}
export function overs(legal: number) {
  return `${Math.floor(legal / 6)}.${legal % 6}`;
}
export function onField(last: Ball) {
  if (last.score.ended) return null;
  const ends = battingEnds(last, last.score.wickets);
  const bat = squads[last.innings - 1];
  const over = Math.floor(last.score.legalBalls / 6) + 1;
  return {
    striker: bat[ends.striker],
    partner: bat[ends.partner],
    bowler: bowlerFor(last.innings, over),
  };
}
export function batting(list: Ball[], name: string) {
  const faced = list.filter((b) => b.batter === name && b.extra !== "wide");
  const runs = faced.reduce((n, b) => n + b.runs, 0);
  const out = list.find((b) => b.playerOut === name);
  const sr = faced.length ? ((100 * runs) / faced.length).toFixed(2) : "—";
  const fours = faced.filter((b) => b.runs === 4).length;
  const sixes = faced.filter((b) => b.runs === 6).length;
  return { runs, balls: faced.length, out, sr, fours, sixes };
}
export function batterLine(list: Ball[], name: string) {
  const { runs, balls, out, sr, fours, sixes } = batting(list, name);
  const last = list.at(-1);
  const field = last && onField(last);
  const active = field && (field.striker === name || field.partner === name);
  const appeared = active || list.some((b) => b.batter === name || b.nonStriker === name);
  if (!appeared) return last?.score.ended ? `${name} did not bat.` : `${name} hasn't batted yet.`;
  const status = out ? `${out.wicket} off ${out.bowler} at ${out.over - 1}.${out.ball}` : "not out";
  return `${name}: ${quantity(runs, "run")} from ${quantity(balls, "ball")}, ${status}. Fours: ${fours} · Sixes: ${sixes} · Strike rate: ${sr}.`;
}
export function bowlerLine(list: Ball[], name: string) {
  const deliveries = list.filter((b) => b.bowler === name);
  if (!deliveries.length)
    return list.at(-1)?.score.ended ? `${name} did not bowl.` : `${name} hasn't bowled yet.`;
  const { runs, legal } = bowlingFigures(deliveries, name);
  const econ = legal ? ((runs * 6) / legal).toFixed(2) : "—";
  const outs = deliveries.flatMap((b) => (b.playerOut ? [b.playerOut] : []));
  const dots = deliveries.filter((b) => b.legal && !b.runs && !b.extras).length;
  const maidens = [...new Set(deliveries.map((b) => b.over))].filter((over) => {
    const spell = bowlingFigures(
      deliveries.filter((b) => b.over === over),
      name,
    );
    return spell.legal === 6 && !spell.runs;
  }).length;
  return `${name}: ${quantity(outs.length, "wicket")} for ${quantity(runs, "run")} in ${overs(legal)} overs. Economy: ${econ} · Dots: ${dots} · Maidens: ${maidens}.${outs.length ? ` Dismissed ${formatNames.format(outs)}.` : ""}`;
}
export function chase(last: Ball, team?: number) {
  const s = last.score;
  const [first, second] = teams;
  if (s.innings === 1 && !s.ended) {
    return `${first} are batting first at ${s.runs}/${s.wickets} with ${quantity(120 - s.legalBalls, "ball")} left. No target yet. ${second} will chase after this innings.`;
  }
  const target = s.innings === 1 ? s.runs + 1 : s.target;
  if (!target) return "The target is not available.";
  const need = target - (s.innings === 1 ? 0 : s.runs);
  const left = s.innings === 1 ? 120 : 120 - s.legalBalls;
  if (s.finished) {
    if (need <= 0)
      return `${second} won by ${quantity(10 - s.wickets, "wicket")} with ${quantity(left, "ball")} to spare. Target: ${target}.`;
    if (need === 1) return `Match tied at ${s.runs} runs each.`;
    return `${first} won by ${quantity(need - 1, "run")}. ${second} finished on ${s.runs}/${s.wickets}.`;
  }
  const defense =
    team === 0
      ? `${first} are defending ${target - 1}. They can concede ${quantity(need - 2, "more run")} at most to win. `
      : "";
  const situation =
    need === 1 && team === 0 ? `The scores are level. ${first} can only tie now. ` : defense;
  return `${situation}${second} need ${quantity(need, "run")} from ${quantity(left, "ball")} to win. Target: ${target}. Required rate: ${((need * 6) / left).toFixed(2)} per over.`;
}
export function spell(list: Ball[], title: string) {
  if (!list.length) return `${title} hasn't started yet.`;
  const runs = total(list);
  const wickets = list.filter((b) => b.wicket).length;
  const legal = list.filter((b) => b.legal).length;
  return `${title}: ${quantity(runs, "run")}, ${quantity(wickets, "wicket")} in ${quantity(legal, "legal ball")}.`;
}
export function sequence(list: Ball[]) {
  return list
    .map((b) => (b.wicket ? "W" : b.runs + b.extras + (b.extra ? ` ${b.extra}` : "")))
    .join(", ");
}
export function partnership(list: Ball[], highest: boolean) {
  const stands: { runs: number; balls: number; pair: string }[] = [];
  let prior = 0;
  let pair = "";
  let legal = 0;
  for (const b of list) {
    if (!pair) pair = `${b.batter} and ${b.nonStriker}`;
    if (b.wicket || b === list.at(-1)) {
      stands.push({ runs: b.score.runs - prior, balls: b.score.legalBalls - legal, pair });
      prior = b.score.runs;
      legal = b.score.legalBalls;
      pair = "";
    }
  }
  const last = list[list.length - 1];
  if (last.wicket && !last.score.ended) {
    const field = onField(last);
    if (field) stands.push({ runs: 0, balls: 0, pair: `${field.striker} and ${field.partner}` });
  }
  const stand = highest
    ? stands.reduce((x, y) => (x.runs >= y.runs ? x : y))
    : stands[stands.length - 1];
  return `${highest ? "Highest" : last.score.ended ? "Last" : "Current"} partnership: ${quantity(stand.runs, "run")} from ${quantity(stand.balls, "ball")} by ${stand.pair}.`;
}

export function milestones(list: Ball[], q: string) {
  const milestone = /\b(?:century|hundred|centuries|100)\b/.test(q) && !q.includes("half") ? 100 : 50;
  const progress = new Map<string, { runs: number; balls: number }>();
  const reached: { player: string; balls: number; at: string }[] = [];
  for (const b of list) {
    const current = progress.get(b.batter) ?? { runs: 0, balls: 0 };
    current.balls += Number(b.extra !== "wide");
    if (current.runs < milestone && current.runs + b.runs >= milestone)
      reached.push({ player: b.batter, balls: current.balls, at: `${b.over - 1}.${b.ball}` });
    current.runs += b.runs;
    progress.set(b.batter, current);
  }
  if (!reached.length) return `Nobody has reached ${milestone} in these deliveries.`;
  if (q.includes("fastest")) reached.sort((a, b) => a.balls - b.balls);
  return reached
    .filter((r) => !q.includes("fastest") || r.balls === reached[0].balls)
    .map((r) => `${r.player} reached ${milestone} in ${quantity(r.balls, "ball")} at ${r.at}.`)
    .join("\n");
}

export function rateLeaders(list: Ball[], q: string) {
  const bowling = /econom|figures/.test(q);
  const names = new Set(list.map((b) => (bowling ? b.bowler : b.batter)));
  const rates = [...names].flatMap((name) => {
    const { runs, legal } = bowlingFigures(list, name);
    const bat = batting(list, name);
    if (bowling ? !legal : !bat.balls) return [];
    return [{ name, rate: bowling ? (6 * runs) / legal : (100 * bat.runs) / bat.balls }];
  });
  const ascending = /lowest|slowest/.test(q) || (bowling && !/worst|highest/.test(q));
  rates.sort((a, b) => (ascending ? a.rate - b.rate : b.rate - a.rate));
  if (!rates.length) return "No rate is available yet.";
  const ranking = /who|best|highest|lowest|most|worst|slowest|fastest/.test(q);
  const selected = rates.filter((x) => !ranking || x.rate === rates[0].rate);
  return selected.map((x) => (bowling ? bowlerLine(list, x.name) : batterLine(list, x.name))).join("\n");
}
