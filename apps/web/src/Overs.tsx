import { ArrowUpRight, ChartNoAxesColumn } from "lucide-react";
import type { Ball, Match } from "shared";
import { Chip } from "./Score";

// Even the oldest visible over may start outside the 30-ball replay window.
// Its final snapshot still includes every run, including extras.
function recentOvers(match: Match) {
  const groups = new Map<number, Ball[]>();
  for (const b of match.recent) {
    if (b.cycle !== match.cycle || b.innings !== match.score.innings) continue;
    const group = groups.get(b.over) ?? [];
    group.push(b);
    groups.set(b.over, group);
  }
  return [...groups.values()].slice(-5).map((balls) => {
    const last = balls[balls.length - 1];
    return {
      last,
      balls,
      runs: last.score.overRuns,
      live: !last.score.ended && !(last.legal && last.ball === 6),
    };
  });
}

export function Overs({ match, expand }: { match: Match; expand?: () => void }) {
  const overs = recentOvers(match);
  const max = Math.max(6, ...overs.map((o) => o.runs));
  return (
    <section className="card analysis">
      <div className="panel-head">
        <h2>
          <ChartNoAxesColumn />
          {expand ? "Runs per over" : "Over analysis"}
        </h2>
        {expand && (
          <button
            className="expand"
            type="button"
            aria-label="View over analysis"
            title="View over analysis"
            onClick={expand}
          >
            <ArrowUpRight size={19} />
          </button>
        )}
      </div>
      {overs.length === 0 ? (
        <p className="empty">Waiting for the first ball…</p>
      ) : (
        <ol className="chart" aria-label="Runs in recent overs">
          {overs.map(({ last, runs, live }) => (
            <li key={last.over} data-live={live}>
              <div className="bar" style={{ height: `${Math.max(3, (72 * runs) / max)}%` }}>
                <strong>
                  {runs}
                  <span className="sr-only"> runs</span>
                </strong>
              </div>
              <span>
                Ov {last.over}
                {live && <span className="sr-only"> in progress</span>}
              </span>
            </li>
          ))}
        </ol>
      )}
      {!expand &&
        overs.reverse().map(({ last, balls, runs, live }) => (
          <article className="over-row" key={last.over}>
            <h3>
              Over {last.over}
              {live && <small>In progress</small>}
              <strong>
                {runs} {runs === 1 ? "run" : "runs"}
              </strong>
            </h3>
            <p>
              {last.bowler} <span>·</span> {last.score.runs}/{last.score.wickets} after{" "}
              {last.score.overs} ov
            </p>
            <div className="over-chips">
              {balls[0] === match.recent[0] &&
                (balls[0].ball > 1 || balls[0].score.overRuns > balls[0].runs + balls[0].extras) && (
                  <span title="Earlier deliveries outside the feed">
                    …<span className="sr-only">Earlier deliveries outside the feed</span>
                  </span>
                )}
              {balls.map((b) => (
                <Chip key={b.seq} b={b} />
              ))}
            </div>
          </article>
        ))}
    </section>
  );
}
