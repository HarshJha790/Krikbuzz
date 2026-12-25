import { useEffect, useRef, useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Check, Globe, Link2, Star, X } from "lucide-react";
import type { FanProfile, GlobalBoard } from "shared";
import { api } from "./api";

const metals = ["Gold", "Silver", "Bronze"] as const;
function Medal({ rank }: { rank: number }) {
  return (
    <span className="medal" data-rank={rank} aria-hidden="true">
      <span>
        <Star size={18} fill="currentColor" />
      </span>
    </span>
  );
}

export function GlobalLeaderboard({ userId }: { userId?: string }) {
  const { data, isError, isFetching, isFetchingNextPage, hasNextPage, fetchNextPage, refetch } =
    useInfiniteQuery({
      queryKey: ["board", "global"],
      initialPageParam: 0,
      queryFn: ({ pageParam }) => api<GlobalBoard>(`leaderboard/global?offset=${pageParam}`),
      getNextPageParam: (page) => page.nextOffset,
    });
  const rows = data?.pages.flatMap((page) => page.leaderboard);
  return (
    <section className="card global-board" aria-labelledby="global-title">
      <h2 id="global-title">
        <Globe /> Global leaderboard
      </h2>
      <p>Lifetime medals across all matches</p>
      {isError && (
        <p role="alert">
          Unable to refresh rankings.{" "}
          <button type="button" onClick={() => refetch()}>
            Retry
          </button>
        </p>
      )}
      {!rows ? (
        !isError && (
          <p role="status" className="empty">
            Loading rankings…
          </p>
        )
      ) : !rows.length ? (
        <p className="empty">No ranked fans yet. Make a prediction to join after the over.</p>
      ) : (
        <div className="standings">
          <table aria-label="Lifetime medal standings">
            <thead>
              <tr>
                <th scope="col" aria-label="Rank">
                  #
                </th>
                <th scope="col">Fan</th>
                {metals.map((metal, i) => (
                  <th scope="col" key={metal}>
                    <Medal rank={i + 1} />
                    {metal}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ id, name, rank, medals }) => (
                <tr key={id} aria-current={userId === id ? "true" : undefined}>
                  <td>{rank}</td>
                  <th scope="row">
                    <a href={`#fan/${id}`}>
                      <span className="avatar" aria-hidden="true">
                        {Array.from(name)[0]}
                      </span>
                      <span className="fan-link">{name}</span>
                    </a>
                  </th>
                  <td>{medals.gold}</td>
                  <td>{medals.silver}</td>
                  <td>{medals.bronze}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {hasNextPage && (
            <button
              className="load-more"
              type="button"
              disabled={isFetching}
              onClick={() => fetchNextPage()}
            >
              {isFetchingNextPage ? "Loading…" : "Show more"}
            </button>
          )}
        </div>
      )}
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
