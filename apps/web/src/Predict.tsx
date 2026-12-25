import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { History, LockKeyhole, Target, Trophy, Check } from "lucide-react";
import { buckets, nextOver, type Session, type Match, type Board, type Prediction } from "shared";
import { api, demo } from "./api";
import { Podium } from "./Medals";
export type Fan = { session: Session | null; login: () => void; match: Match };
function useBoard(session: Session | null, match: Match) {
  return useQuery({
    queryKey: ["board", match.id, match.cycle, match.score.finished, session?.user.id],
    queryFn: () => api<Board>(`${demo}leaderboard`, undefined, session),
    select: (board) => (board.cycle === match.cycle ? board : undefined),
  });
}
export function MatchPodium({ session, match }: Pick<Fan, "session" | "match">) {
  const { data } = useBoard(session, match);
  return data?.podium ? <Podium podium={data.podium} /> : null;
}
export function Predict({ session, match, login }: Fan) {
  const next = nextOver(match.score);
  const { data, isError, isLoading } = useBoard(session, match);
  const [selection, select] = useState<Prediction["bucket"]>();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const client = useQueryClient();
  const locked = data?.picks.find(
    (p) => p.cycle === match.cycle && p.innings === next?.innings && p.over === next.over,
  );
  const result = data?.picks.find((p) => p.points !== null && p.cycle === match.cycle);
  async function lock() {
    if (!session) return login();
    if (!selection) return setError("Choose a runs bucket first.");
    setBusy(true);
    try {
      await api(`${demo}predictions`, { ...next, cycle: match.cycle, bucket: selection }, session);
      await client.invalidateQueries({ queryKey: ["board"] });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="card predict">
      <h2>
        <Target />
        Predict the over
      </h2>
      {next ? (
        <>
          <p>How many runs in over {next.over}?</p>
          <div className="buckets">
            {buckets.map((v) => (
              <button
                type="button"
                disabled={!!locked || busy}
                key={v}
                className="choice"
                aria-pressed={(locked?.bucket ?? selection) === v}
                onClick={() => {
                  select(v);
                  setError("");
                }}
              >
                {v}
                <small>runs</small>
              </button>
            ))}
          </div>
          <button
            type="button"
            disabled={!!locked || busy || isLoading}
            className="primary"
            onClick={lock}
          >
            {locked ? <Check size={17} /> : <LockKeyhole size={16} />}
            {locked ? "Prediction locked" : busy || isLoading ? "Please wait…" : "Lock prediction"}
          </button>
        </>
      ) : (
        <p>Predictions reopen next match.</p>
      )}
      {(error || isError) && <p role="alert">{error || "Unable to load predictions"}</p>}
      {result && (
        <p aria-live="polite">
          Over {result.over} · +{result.points} points
        </p>
      )}
    </section>
  );
}
export function BoardView({ session, match }: Pick<Fan, "session" | "match">) {
  const { data, isError } = useBoard(session, match);
  if (!data) return <p className="empty">{isError ? "Unable to load rankings" : "Loading rankings…"}</p>;
  return (
    <section className="card board">
      <h2>
        <Trophy />
        Leaderboard
        <small>
          Match {data.cycle} · {match.score.finished ? "Final" : "Live"}
        </small>
      </h2>
      {data.me && (
        <p>
          Your rank #{data.me.rank} · {data.me.points} points
        </p>
      )}
      {data.leaderboard.length === 0 ? (
        <p className="empty">
          {match.score.finished
            ? "No predictions scored this match."
            : "No scores yet. Predict the next over to join."}
        </p>
      ) : (
        data.leaderboard.map((r) => (
          <div key={r.id}>
            <b>#{r.rank}</b>
            <a className="fan-link" href={`#fan/${r.id}`}>
              {r.name}
            </a>
            <strong>{r.points} pts</strong>
          </div>
        ))
      )}
    </section>
  );
}

export function RecentPicks({ session, login, match }: Fan) {
  const { data, isError } = useBoard(session, match);
  return (
    <section className="card picks">
      <h2>
        <History />
        Recent predictions
      </h2>
      {!session ? (
        <p className="empty">
          <button type="button" onClick={login}>
            Sign in to see your predictions
          </button>
        </p>
      ) : !data ? (
        <p className="empty">{isError ? "Unable to load picks" : "Loading picks…"}</p>
      ) : !data.picks.length ? (
        <p className="empty">Lock your first prediction to see it here.</p>
      ) : (
        data.picks.map((p) => (
          <article key={`${p.cycle}-${p.innings}-${p.over}`}>
            <div>
              <h3>
                Over {p.over} · {p.bucket} runs
              </h3>
              <p>
                Match {p.cycle} · Innings {p.innings}
              </p>
            </div>
            <strong>{p.points === null ? "Pending" : `+${p.points} pts`}</strong>
          </article>
        ))
      )}
      <p className="rules">
        Earn 10 points for the right range or 3 for a neighbouring range. Your last three picks appear
        here.
      </p>
    </section>
  );
}
