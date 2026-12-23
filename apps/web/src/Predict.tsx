import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { History, LockKeyhole, Target, Trophy, Check } from "lucide-react";
import { buckets, nextOver, type Session, type Match, type Board, type Prediction } from "shared";
import { api, demo } from "./api";
export type Fan = { session: Session | null; login: () => void; match: Match };
function useBoard(session: Session | null) {
  return useQuery({
    queryKey: ["board", session?.user.id],
    queryFn: () => api<Board>(`${demo}leaderboard`, undefined, session),
  });
}
export function Predict({ session, match, login }: Fan) {
  const next = nextOver(match.score);
  const { data, isError, isLoading } = useBoard(session);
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
      await api(`${demo}predictions`, { ...next, bucket: selection }, session);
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
        <p>Predictions reopen next innings.</p>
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
export function BoardView({ session }: { session: Session | null }) {
  const { data, isError } = useBoard(session);
  if (!data) return <p className="empty">{isError ? "Unable to load rankings" : "Loading rankings…"}</p>;
  return (
    <section className="card board">
      <h2>
        <Trophy />
        Leaderboard
      </h2>
      {data.me && (
        <p>
          Your rank #{data.me.rank} · {data.me.points} points
        </p>
      )}
      {data.leaderboard.length === 0 ? (
        <p className="empty">No scores yet. Predict the next over to join.</p>
      ) : (
        data.leaderboard.map((r) => (
          <div key={r.id}>
            <b>#{r.rank}</b>
            {r.name}
            <strong>{r.points} pts</strong>
          </div>
        ))
      )}
    </section>
  );
}

export function RecentPicks({ session, login }: Pick<Fan, "login" | "session">) {
  const { data, isError } = useBoard(session);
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
