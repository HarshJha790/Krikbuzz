import { Radio } from "lucide-react";
import { type Ball, type Match, teams } from "shared";
export function Chip({ b }: { b: Ball }) {
  const label = b.wicket
    ? "W"
    : b.extra
      ? { bye: "B", "leg-bye": "Lb", wide: "Wd", "no-ball": "Nb" }[b.extra]
      : b.runs;
  return <span className={`chip c${label}`}>{label}</span>;
}
export function Score({ match, online }: { match: Match; online: boolean }) {
  const { score: s, recent, cycle } = match;
  const chase = s.innings === 2;
  const left = 120 - s.legalBalls;
  const needed = (s.target ?? 0) - s.runs;
  const last = recent.filter((b) => b.cycle === cycle && b.innings === s.innings).slice(-6);
  return (
    <section className="hero" aria-label="Live scoreboard">
      <div className="sky">
        <div className="meta flex items-center gap-3">
          <span className="live">
            <Radio size={15} />
            {online ? "LIVE" : "SYNCING"}
          </span>{" "}
          Krikbuzz Premier League <i /> T20
        </div>
        {[s.innings - 1, 2 - s.innings].map((team, i) => (
          <div key={teams[team]} className={`team flex items-center ${i ? "other" : "bat"}`}>
            <img alt="" src={team ? "/falcon.svg" : "/tiger.svg"} />
            <h2>{teams[team]}</h2>
            {i === 0 ? (
              <>
                <strong>
                  {s.runs}/{s.wickets}
                </strong>
                <span>({s.overs} ov)</span>
              </>
            ) : chase ? (
              <>
                <strong>
                  {(s.target ?? 1) - 1}
                  {s.first && `/${s.first.wickets}`}
                </strong>
                {s.first && <span>({s.first.overs} ov)</span>}
              </>
            ) : (
              <span>Yet to bat</span>
            )}
          </div>
        ))}
        <div className="status">
          {s.finished
            ? needed <= 0
              ? "Delhi Falcons win"
              : needed === 1
                ? "Match tied"
                : "Mumbai Tigers win"
            : chase
              ? `Delhi need ${needed} from ${left} balls · Target ${s.target}`
              : s.ended
                ? `Delhi need ${s.runs + 1} to win`
                : "Mumbai Tigers are batting first"}
        </div>
      </div>
      <div className="strip flex items-center">
        <div>
          CRR <b>{s.rate.toFixed(2)}</b>
        </div>
        {chase ? (
          <div>
            RRR <b>{s.required?.toFixed(2) ?? "—"}</b>
          </div>
        ) : (
          <div className="wide">
            Overs <b>{s.overs} / 20</b>
          </div>
        )}
        <div className="six flex items-center">
          <span>Last 6</span>
          {last.map((b) => (
            <Chip b={b} key={b.seq} />
          ))}
        </div>
      </div>
    </section>
  );
}
export function Feed({ match }: { match: Match }) {
  const list = match.recent.filter((b) => b.cycle === match.cycle).reverse();
  return (
    <div className="feed">
      {match.summary && (
        <details>
          <summary>Innings highlights</summary>
          {match.summary.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </details>
      )}
      {list.length === 0 && <p>Waiting for the first delivery…</p>}
      {list.map((b) => (
        <article key={b.seq} className="delivery flex items-center">
          <time>
            {b.over - 1}.{b.ball}
          </time>
          <Chip b={b} />
          <div>
            <h3>
              {b.bowler} <span>to</span> {b.batter}
            </h3>
            <p>{b.commentary}</p>
          </div>
        </article>
      ))}
    </div>
  );
}
