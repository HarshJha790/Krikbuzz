import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, Link2, Star, Trophy, X } from "lucide-react";
import type { Board, FanProfile } from "shared";
import { api } from "./api";

const metals = ["Gold", "Silver", "Bronze"] as const;
function Medal({ rank, numbered = false }: { rank: number; numbered?: boolean }) {
  return (
    <span className="medal" data-rank={rank} aria-hidden="true">
      <span>{numbered ? rank : <Star size={18} fill="currentColor" />}</span>
    </span>
  );
}

export function Podium({ podium }: { podium: NonNullable<Board["podium"]> }) {
  return (
    <section className="card podium" aria-label="Prediction winners" aria-live="polite">
      <h2>
        <Trophy /> Prediction podium <small>Match {podium.cycle} · Final</small>
      </h2>
      <ol className="medal-row">
        {podium.winners.map((winner) => (
          <li key={winner.id} data-rank={winner.rank}>
            <a
              href={`#fan/${winner.id}`}
              aria-label={`${metals[winner.rank - 1]} · ${winner.name}, ${winner.points} points. View profile`}
            >
              <Medal rank={winner.rank} numbered />
              <strong>{winner.name}</strong>
              <span>{winner.points} pts</span>
            </a>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Profile({ id }: { id: string }) {
  const { data, isError } = useQuery({
    queryKey: ["profile", id],
    queryFn: () => api<FanProfile>(`users/${id}/profile`),
  });
  const [copied, setCopied] = useState<"copied" | "manual">();
  async function copy() {
    try {
      await navigator.clipboard.writeText(location.href);
      setCopied("copied");
    } catch {
      setCopied("manual");
    }
  }
  if (!data)
    return <p role="status">{isError ? "Unable to load this fan’s profile." : "Loading profile…"}</p>;
  return (
    <>
      <div className="profile-name">
        <span className="avatar" aria-hidden="true">
          {Array.from(data.name)[0]}
        </span>
        <h2>{data.name}</h2>
        <p>Lifetime medals</p>
      </div>
      <ul className="medal-row">
        {metals.map((metal, i) => (
          <li key={metal} data-rank={i + 1}>
            <Medal rank={i + 1} />
            <strong>{[data.medals.gold, data.medals.silver, data.medals.bronze][i]}</strong>
            <span>{metal}</span>
          </li>
        ))}
      </ul>
      {data.recent.length ? (
        <section className="medal-history">
          <h3>Recent medals</h3>
          {data.recent.map((award) => (
            <p key={award.cycle}>
              <b data-rank={award.rank}>{metals[award.rank - 1]}</b>
              Match {award.cycle}
              <strong>{award.points} pts</strong>
            </p>
          ))}
        </section>
      ) : (
        <p className="empty">Finish in the top three to earn a medal.</p>
      )}
      <button className="copy-profile" type="button" onClick={copy}>
        {copied === "copied" ? (
          <>
            <Check size={16} /> Link copied
          </>
        ) : (
          <>
            <Link2 size={16} /> Copy profile link
          </>
        )}
      </button>
      {copied === "manual" && (
        <input
          aria-label="Profile link"
          readOnly
          onFocus={(e) => e.target.select()}
          value={location.href}
        />
      )}
    </>
  );
}

function selectedFan() {
  return /^#fan\/([\da-f-]{36})$/i.exec(location.hash)?.[1];
}

export function ProfileDialog() {
  const [id, setId] = useState(selectedFan);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const update = () => setId(selectedFan());
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  useEffect(() => {
    if (id) ref.current?.showModal();
    else ref.current?.close();
  }, [id]);
  function close() {
    if (selectedFan()) history.replaceState(null, "", location.pathname + location.search);
    setId(undefined);
  }
  return (
    <dialog className="fan-profile" aria-label="Fan profile" ref={ref} onClose={close}>
      <button
        className="close"
        type="button"
        aria-label="Close profile"
        onClick={() => ref.current?.close()}
      >
        <X />
      </button>
      {id && <Profile key={id} id={id} />}
    </dialog>
  );
}
