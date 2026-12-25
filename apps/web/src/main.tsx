/// <reference types="vite/client" />
import { Voice } from "./Extras";
import { Login } from "./Login";
import { Chat, chatRoom } from "./Chat";
import type { Message } from "shared";
import { Predict, BoardView, RecentPicks, MatchPodium, type Fan } from "./Predict";
import { ProfileDialog } from "./Medals";
import { useState, useEffect, useEffectEvent } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { Sparkles, ArrowUp } from "lucide-react";
import { Sidebar } from "./components/ui/sidebar";
import { Header, Navigation, type View } from "./Navigation";
import { Overs } from "./Overs";
import { type Match, type Session, nextOver } from "shared";
import { api, demo } from "./api";
import { Score, Feed } from "./Score";
import "@fontsource-variable/inter/index.css";
import "@fontsource/barlow-condensed/700-italic.css";
import "./style.css";

if (import.meta.env.PROD && "serviceWorker" in navigator)
  navigator.serviceWorker.register("/sw.js").catch(() => console.warn("Offline cache unavailable"));
const client = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
});
function useLive(onChat: (room: string) => void) {
  const notifyChat = useEffectEvent(onChat);
  const query = useQuery({
    queryKey: ["match"],
    networkMode: "always",
    queryFn: async () => {
      try {
        return (await api<Match[]>("matches"))[0];
      } catch (error) {
        const saved = localStorage.getItem("lastMatch");
        if (saved) return JSON.parse(saved) as Match;
        throw error;
      }
    },
    staleTime: Infinity,
  });
  const [online, setOnline] = useState(false);
  useEffect(() => {
    if (query.data)
      try {
        localStorage.setItem("lastMatch", JSON.stringify(query.data));
      } catch {}
  }, [query.data]);
  const ready = query.isSuccess;
  useEffect(() => {
    if (!ready) return;
    let dead = false,
      retries = 0,
      socket: WebSocket,
      timer: number;
    function connect() {
      if (!navigator.onLine) {
        timer = window.setTimeout(connect, 1000);
        return;
      }
      const seq = client.getQueryData<Match>(["match"])?.seq;
      socket = new WebSocket(
        `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws?matchId=demo&since=${seq}`,
      );
      socket.onopen = () => {
        setOnline(true);
        client.invalidateQueries({ queryKey: ["chat"] });
        client.invalidateQueries({ queryKey: ["board"] });
        client.invalidateQueries({ queryKey: ["profile"] });
        retries = 0;
      };
      socket.onmessage = ({ data }) => {
        const b = JSON.parse(data);
        if (b.type === "summary")
          client.setQueryData(["match"], (m: Match) =>
            m.cycle === b.cycle ? { ...m, summary: b.lines } : m,
          );
        if (b.type === "commentary")
          client.setQueryData(["match"], (m: Match) => ({
            ...m,
            recent: m.recent.map((ball) =>
              ball.key === b.key ? { ...ball, commentary: b.line, source: "llm" } : ball,
            ),
          }));
        if (b.type === "chat") {
          const match = client.getQueryData<Match>(["match"]);
          if (!match || b.matchId !== match.id || b.cycle !== match.cycle) return;
          const room = chatRoom(match);
          notifyChat(room);
          client.setQueryData<Message[]>(["chat", room], (old = []) =>
            old.some((m) => m.id === b.id) ? old : [...old.slice(-49), b],
          );
        }
        if (b.type === "prediction_result") client.invalidateQueries({ queryKey: ["board"] });
        if (b.type === "ball") {
          if (b.score.finished) client.invalidateQueries({ queryKey: ["profile"] });
          client.setQueryData(["match"], (prev: Match) =>
            prev.seq >= b.seq
              ? prev
              : {
                  id: "demo",
                  summary: prev.cycle === b.cycle ? prev.summary : undefined,
                  seq: b.seq,
                  cycle: b.cycle,
                  score: b.score,
                  recent: [...prev.recent.slice(-29), b],
                },
          );
        }
      };
      socket.onclose = () => {
        if (dead) return;
        setOnline(false);
        timer = window.setTimeout(connect, Math.min(10000, 400 * 2 ** retries++) + Math.random() * 300);
      };
    }
    const offline = () => socket?.close();
    window.addEventListener("offline", offline);
    connect();
    return () => {
      window.removeEventListener("offline", offline);
      dead = true;
      window.clearTimeout(timer);
      socket?.close();
    };
  }, [ready]);
  return { ...query, online };
}
function Ask({ login, session, match }: Fan) {
  const [question, setQuestion] = useState(""),
    [answer, setAnswer] = useState(""),
    [busy, setBusy] = useState(false);
  async function ask(value: string) {
    if (busy || !value.trim()) return;
    setQuestion(value);
    if (!session) return login();
    setBusy(true);
    try {
      setAnswer((await api<{ answer: string }>(`${demo}ask`, { question: value }, session)).answer);
    } catch (e) {
      setAnswer((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="card ask" aria-label="Ask the match">
      <h2>
        <Sparkles />
        Ask the match
      </h2>
      <form
        className="entry"
        onSubmit={(e) => {
          e.preventDefault();
          ask(question);
        }}
      >
        <input
          aria-label="Question"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          required
          maxLength={240}
          placeholder="Ask about the match…"
        />
        <Voice setQuestion={setQuestion} report={setAnswer} />{" "}
        <button type="submit" aria-label="Submit question" disabled={busy}>
          <ArrowUp />
        </button>
      </form>
      <p className="answer" aria-live="polite">
        {busy ? "Checking the scorecard…" : answer}
      </p>
      <div className="prompts">
        {[
          "Who’s on strike?",
          "Who is the top scorer?",
          match.score.innings === 1 ? "How is Om bowling?" : "How many runs do Delhi need?",
          "Last over",
          "Batting card",
        ].map((prompt) => (
          <button
            key={prompt}
            className="prompt"
            disabled={busy}
            type="button"
            onClick={() => ask(prompt)}
          >
            {prompt}
          </button>
        ))}
      </div>
    </section>
  );
}
function App() {
  const [view, setView] = useState<View>("Feed");
  const [unreadRoom, setUnreadRoom] = useState<string | null>(null);
  const {
    data: match,
    isError,
    online,
    refetch,
  } = useLive((room) => {
    if (view !== "Chat") setUnreadRoom(room);
  });
  function select(next: View) {
    if (next === "Chat") setUnreadRoom(null);
    setView(next);
    window.scrollTo(0, 0);
  }
  const [session, setSession] = useState<Session | null>(() =>
    JSON.parse(localStorage.getItem("fan") ?? "null"),
  );
  const [modal, setModal] = useState(false);
  const save = (value: Session | null) => {
    setSession(value);
    localStorage.setItem("fan", JSON.stringify(value));
    setModal(false);
  };
  useEffect(() => {
    function expired(e: Event) {
      if (session && (e as CustomEvent<string>).detail === session.token) {
        setSession(null);
        localStorage.removeItem("fan");
      }
    }
    window.addEventListener("krikbuzz-expired", expired);
    return () => window.removeEventListener("krikbuzz-expired", expired);
  }, [session]);
  const login = () => setModal(true);
  const fan = { session, login };
  return (
    <Sidebar>
      <Navigation view={view} select={select} newChat={!!match && unreadRoom === chatRoom(match)} />
      <main>
        <Header view={view} {...fan} logout={() => save(null)} />
        {!match ? (
          <div role="status" className="card empty">
            {isError ? (
              <button onClick={() => refetch()} type="button">
                Couldn’t load match. Retry
              </button>
            ) : (
              "Loading match…"
            )}
          </div>
        ) : (
          <>
            <Score match={match} online={online} />
            <div aria-live="polite">
              {!online && (
                <p className="notice">Offline · Showing the last saved score. Reconnecting…</p>
              )}
            </div>
            <div className="layout" data-view={view}>
              <div className="panels">
                {(view === "Leaderboard" ||
                  ((view === "Feed" || view === "Predict") &&
                    (match.score.finished ||
                      (match.score.innings === 1 && match.score.legalBalls < 6)))) && (
                  <MatchPodium session={session} match={match} />
                )}
                {view === "Leaderboard" && <BoardView session={session} match={match} />}
                {view === "Chat" && <Chat key={chatRoom(match)} {...fan} match={match} />}
                {view === "Feed" && <Feed match={match} />}
                {view === "Overs" && <Overs match={match} />}
                {view === "Predict" && <RecentPicks {...fan} match={match} />}
                <div hidden={view !== "Ask"}>
                  <Ask {...fan} match={match} />
                </div>
              </div>
              <aside className="companion">
                <Predict
                  key={JSON.stringify([session?.user.id, match.cycle, nextOver(match.score)])}
                  {...fan}
                  match={match}
                />
                {view !== "Overs" && <Overs match={match} expand={() => select("Overs")} />}
              </aside>
            </div>
          </>
        )}
      </main>
      {modal && <Login save={save} close={() => setModal(false)} />}
      <ProfileDialog />
    </Sidebar>
  );
}
const root = document.getElementById("root");
if (root)
  createRoot(root).render(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>,
  );
