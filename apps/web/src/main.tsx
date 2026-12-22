/// <reference types="vite/client" />
import { Alerts, Voice } from "./Extras";
import { Chat } from "./Chat";
import type { Message } from "shared";
import { Predict, BoardView, type Fan } from "./Predict";
import { useState, useRef, useEffect, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import {
  Radio,
  Trophy,
  MessageCircle,
  Sparkles,
  Target,
  LogIn,
  X,
  Activity,
  ArrowUp,
} from "lucide-react";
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
function useLive() {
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
        if (b.type === "chat")
          client.setQueryData(["chat"], (old?: { messages: Message[] }) =>
            old && !old.messages.some((m) => m.id === b.id)
              ? { messages: [...old.messages.slice(-49), b] }
              : old,
          );
        if (b.type === "prediction_result") client.invalidateQueries({ queryKey: ["board"] });
        if (b.type === "ball") {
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
function Login({ close, save }: { close: () => void; save: (s: Session) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [signup, setSignup] = useState(false),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    try {
      save(
        await api<Session>(
          signup ? "auth/signup" : "auth/login",
          Object.fromEntries(new FormData(e.currentTarget)),
        ),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog ref={dialog} onClose={close}>
      <button type="button" className="close" aria-label="Close" onClick={close}>
        <X />
      </button>
      <h2>{signup ? "Create account" : "Welcome back"}</h2>
      <p>Join the chat, predict overs and ask the match.</p>
      <form onSubmit={submit}>
        {signup && (
          <label>
            Name
            <input required name="name" maxLength={32} />
          </label>
        )}
        <label>
          Email
          <input required name="email" type="email" autoComplete="email" />
        </label>
        <label>
          Password
          <input
            required
            minLength={8}
            name="password"
            type="password"
            autoComplete={signup ? "new-password" : "current-password"}
          />
        </label>
        <p role="alert">{error}</p>
        <button type="submit" disabled={busy} className="primary">
          {signup ? "Sign up" : "Sign in"}
        </button>
      </form>
      <button
        type="button"
        className="switch"
        onClick={() => {
          setSignup(!signup);
          setError("");
        }}
      >
        {signup ? "Already registered? Sign in" : "New here? Create account"}
      </button>
    </dialog>
  );
}
const tabs = [
  ["Feed", Activity],
  ["Predict", Target],
  ["Leaderboard", Trophy],
  ["Chat", MessageCircle],
  ["Ask", Sparkles],
] as const;
type Tab = (typeof tabs)[number][0];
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
    <section className="ask" aria-label="Ask the match">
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
          placeholder="Ask about a player, over or score…"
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
  const { data: match, isError, online, refetch } = useLive();
  const [tab, setTab] = useState<Tab>("Feed");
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
    const desktop = window.matchMedia("(min-width:761px)");
    const reset = () => {
      if (desktop.matches) setTab((t) => (t === "Predict" ? "Feed" : t));
    };
    desktop.addEventListener("change", reset);
    return () => desktop.removeEventListener("change", reset);
  }, []);
  const login = () => setModal(true);
  const fan = { session, login };
  return (
    <>
      <header>
        <div className="wrap flex items-center justify-between">
          <a href="/" className="brand flex items-center">
            <img src="/mark.svg" alt="" />
            Krikbuzz<span>LIVE</span>
          </a>
          <span className="centre">
            <Radio size={18} />
            Match centre
          </span>
          <Alerts {...fan} />{" "}
          <button className="signin" type="button" onClick={() => (session ? save(null) : login())}>
            <LogIn size={16} />
            {session ? "Sign out" : "Sign in"}
          </button>
        </div>
      </header>
      <main className="wrap">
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
            <div className="layout" data-tab={tab}>
              <div className="card left">
                <nav aria-label="Match views">
                  {tabs.map(([name, Icon]) => (
                    <button
                      key={name}
                      className="tab"
                      type="button"
                      aria-pressed={name === tab}
                      onClick={() => setTab(name)}
                    >
                      <Icon size={18} />
                      {name}
                      {name === "Ask" && <span className="ask-label">the match</span>}
                    </button>
                  ))}
                </nav>
                {tab === "Leaderboard" && <BoardView session={session} />}
                {tab === "Chat" && <Chat {...fan} match={match} />}
                {tab === "Feed" && <Feed match={match} />}
                <div hidden={tab !== "Ask"}>
                  <Ask {...fan} match={match} />
                </div>
              </div>
              <aside>
                <Predict
                  key={JSON.stringify([session?.user.id, match.cycle, nextOver(match.score)])}
                  {...fan}
                  match={match}
                />
              </aside>
            </div>
          </>
        )}
      </main>
      {modal && <Login save={save} close={() => setModal(false)} />}
    </>
  );
}
const root = document.getElementById("root");
if (root)
  createRoot(root).render(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>,
  );
