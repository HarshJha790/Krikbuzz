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
  LockKeyhole,
} from "lucide-react";
import { type Match, type Session, nextOver, buckets } from "shared";
import { api } from "./api";
import { Score, Feed } from "./Score";
import "@fontsource-variable/inter/index.css";
import "@fontsource/barlow-condensed/700-italic.css";
import "./style.css";

const client = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
});
function useLive() {
  const query = useQuery({
    queryKey: ["match"],
    queryFn: async () => (await api<Match[]>("matches"))[0],
    staleTime: Infinity,
  });
  const [online, setOnline] = useState(false);
  const ready = query.isSuccess;
  useEffect(() => {
    if (!ready) return;
    let dead = false,
      retries = 0,
      socket: WebSocket,
      timer: number;
    function connect() {
      const seq = client.getQueryData<Match>(["match"])?.seq;
      socket = new WebSocket(
        `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws?matchId=demo&since=${seq}`,
      );
      socket.onopen = () => {
        setOnline(true);
        retries = 0;
      };
      socket.onmessage = ({ data }) => {
        const b = JSON.parse(data);
        if (b.type === "ball") {
          client.setQueryData(["match"], (prev: Match) =>
            prev.seq >= b.seq
              ? prev
              : {
                  id: "demo",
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
    connect();
    return () => {
      dead = true;
      window.clearTimeout(timer);
      socket.close();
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
type Fan = { session: Session | null; login: () => void; match: Match };
function Predict({ match, login }: Fan) {
  const next = nextOver(match.score);
  return (
    <section className="card predict">
      <h2>
        <Target />
        Predict the over
      </h2>
      <p>How many runs in over {next?.over}?</p>
      <div className="buckets">
        {buckets.map((v) => (
          <button type="button" key={v} onClick={login}>
            {v}
            <small>runs</small>
          </button>
        ))}
      </div>
      <button type="button" className="primary" onClick={login}>
        <LockKeyhole size={16} />
        Lock prediction
      </button>
    </section>
  );
}
function Ask({ login }: Fan) {
  return (
    <section className="card ask">
      <h2>
        <Sparkles />
        Ask the match
      </h2>
      <button className="prompt" type="button" onClick={login}>
        Who is the top scorer?
      </button>
      <div className="entry">
        <input aria-label="Question" placeholder="Ask a question…" />
        <button type="button" aria-label="Ask" onClick={login}>
          <ArrowUp />
        </button>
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
              {!online && <p className="notice">Reconnecting to the live feed…</p>}
            </div>
            <div className="layout" data-tab={tab}>
              <div className="card left">
                <nav aria-label="Match views">
                  {tabs.map(([name, Icon]) => (
                    <button
                      key={name}
                      type="button"
                      aria-pressed={name === tab}
                      onClick={() => setTab(name)}
                    >
                      <Icon size={18} />
                      {name}
                    </button>
                  ))}
                </nav>
                {tab === "Feed" && <Feed match={match} />}
              </div>
              <aside>
                <Predict
                  key={
                    match.cycle +
                    "-" +
                    match.score.innings +
                    "-" +
                    Math.floor(match.score.legalBalls / 6)
                  }
                  {...fan}
                  match={match}
                />
                <Ask {...fan} match={match} />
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
