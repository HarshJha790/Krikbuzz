import { cycleBalls } from "./ask";
import { highlights } from "./scorecard";
import { factKey } from "./commentary";
import type { Publish } from "./hub";
import { points } from "./picks";
import { and, eq, gt, desc, sql } from "drizzle-orm";
import type { Ball, Facts, Match, Score } from "shared";
import type { Database } from "./db";
import { deliver, opening, type State } from "./engine";
import { balls, matches, cycles, commentary } from "./schema";

export function template(f: Facts) {
  if (f.wicket) return `OUT! ${f.batter} is ${f.wicket} off ${f.bowler}.`;
  if (f.extra) return `${f.extra.toUpperCase()}! ${f.runs + f.extras} added to the total.`;
  return f.runs === 6
    ? `SIX! ${f.batter} sends it over the rope.`
    : f.runs === 4
      ? `FOUR! ${f.batter} finds the boundary.`
      : f.runs
        ? `${f.batter} takes ${f.runs === 1 ? "a single" : `${f.runs} runs`}.`
        : `${f.bowler} keeps ${f.batter} quiet. No run.`;
}
type Snapshot = { next: State; score: Score; time: number };
export async function history(
  db: Database,
  since: number,
  recent = false,
  until = 2147483647,
  limit = 2147483647,
): Promise<Ball[]> {
  const query = db
    .select({ data: balls.data, line: commentary.line, source: commentary.source })
    .from(balls)
    .leftJoin(commentary, eq(commentary.key, sql`${balls.data}->>'key'`))
    .where(and(eq(balls.matchId, "demo"), gt(balls.seq, since), sql`${balls.seq}<=${until}`));
  const rows = recent
    ? (await query.orderBy(desc(balls.seq)).limit(30)).reverse()
    : await query.orderBy(balls.seq).limit(limit);
  return rows.map(({ data, line, source }) => ({
    ...(data as Ball),
    ...(line ? { commentary: line, source: source as Ball["source"] } : {}),
  }));
}
export async function current(db: Database): Promise<Match> {
  const recent = await history(db, 0, true);
  const last = recent.at(-1);
  const completed = last?.score.ended ? last.innings : last?.innings === 2 ? 1 : 0;
  const prior = completed ? await cycleBalls(db, completed, last?.cycle) : [];
  return {
    id: "demo",
    summary: prior.length ? highlights(prior) : undefined,
    seq: last?.seq ?? 0,
    cycle: last?.cycle ?? 1,
    score: last?.score ?? opening().score,
    recent,
  };
}
export function simulator(db: Database, publish: Publish) {
  async function step(auto: boolean) {
    const ball = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(7022)`);
      const [match] = await tx.select().from(matches).where(eq(matches.id, "demo")).for("update");
      const prev = match.state as Snapshot | null;
      const {
        rows: [clock],
      } = await tx.execute(sql`select floor(extract(epoch from clock_timestamp())*1000) as ms`);
      const timestamp = Number(clock.ms);
      if (auto && prev && timestamp - prev.time < 2000) return;
      const seq = match.seq + 1,
        cycle = match.cycle + Number(!!prev?.score.finished);
      if (!prev || prev.score.finished) {
        await tx.insert(cycles).values({ matchId: "demo", cycle });
        await tx.execute(
          sql`delete from balls using match_cycles c where balls.match_id=c.match_id and balls.cycle=c.cycle and c.ended_at < now()-interval '24 hours'`,
        );
      }
      const { facts, score, next, complete } = deliver(prev?.next ?? opening());
      const key = factKey(facts);
      await tx
        .insert(commentary)
        .values({ key, line: template(facts), source: "template" })
        .onConflictDoNothing();
      const [line] = await tx.select().from(commentary).where(eq(commentary.key, key));
      const data: Ball = {
        type: "ball",
        matchId: "demo",
        cycle,
        seq,
        ...facts,
        score,
        timestamp,
        key,
        commentary: line.line,
        source: line.source as Ball["source"],
      };
      await tx.insert(balls).values({
        matchId: "demo",
        cycle,
        seq,
        innings: facts.innings,
        over: facts.over,
        legal: facts.legal,
        data,
      });
      await tx
        .update(matches)
        .set({ seq, cycle, state: { next, score, time: timestamp } })
        .where(eq(matches.id, "demo"));
      if (complete) {
        const [low, mid, high] = points(score.overRuns);
        await tx.execute(sql`update predictions set points=case bucket when '0-5' then ${low}::int when '6-10' then ${mid}::int else ${high}::int end
       where match_id='demo' and cycle=${cycle} and innings=${facts.innings} and "over"=${facts.over} and points is null`);
      }
      if (score.finished)
        await tx
          .update(cycles)
          .set({ endedAt: new Date() })
          .where(and(eq(cycles.matchId, "demo"), eq(cycles.cycle, cycle)));
      return data;
    });
    if (ball) {
      publish(ball);
      if (ball.score.ended || (ball.legal && ball.ball === 6))
        publish({
          type: "prediction_result",
          cycle: ball.cycle,
          over: ball.over,
          innings: ball.innings,
          runs: ball.score.overRuns,
        });
    }
    return ball;
  }
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      await step(true);
    } catch (e) {
      console.error(e);
    } finally {
      busy = false;
    }
  };
  return {
    step,
    start() {
      void tick();
      const timer = setInterval(tick, 250);
      return () => clearInterval(timer);
    },
  };
}
