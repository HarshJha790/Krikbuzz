import { useEffect, useRef, useState } from "react";
import {
  Activity,
  ChartNoAxesColumn,
  Check,
  CircleHelp,
  Globe,
  LogIn,
  LogOut,
  MessageCircle,
  Moon,
  Share2,
  Sparkles,
  Sun,
  Target,
  Trophy,
  X,
} from "lucide-react";
import type { Session } from "shared";
import { Alerts } from "./Extras";
import { SidebarBody, SidebarLink, SidebarTrigger } from "./components/ui/sidebar";

const icons = {
  Feed: Activity,
  Predict: Target,
  Leaderboard: Trophy,
  Global: Globe,
  Chat: MessageCircle,
  Ask: Sparkles,
  Overs: ChartNoAxesColumn,
};
export type View = keyof typeof icons;
const titles = {
  Feed: "Match centre",
  Predict: "Predictions",
  Leaderboard: "Leaderboard",
  Global: "Global leaderboard",
  Chat: "Fan chat",
  Ask: "Ask the match",
  Overs: "Over analysis",
};
const shortcuts: View[] = ["Feed", "Predict", "Leaderboard", "Chat", "Ask"];
type NavigationProps = { view: View; select: (view: View) => void; newChat: boolean };

function Brand() {
  return (
    <a className="brand" href="/" aria-label="Krikbuzz live match">
      <img src="/mark.svg" alt="" />
      <span>Krikbuzz</span>
    </a>
  );
}

export function Navigation({ view, select, newChat }: NavigationProps) {
  const guide = useRef<HTMLDialogElement>(null);
  const [light, setLight] = useState(() => localStorage.getItem("theme") === "light");
  useEffect(() => {
    document.documentElement.dataset.theme = light ? "light" : "dark";
    localStorage.setItem("theme", light ? "light" : "dark");
  }, [light]);
  const item = (name: View) => (
    <SidebarLink
      label={name === "Feed" ? "Feed" : titles[name]}
      icon={icons[name]}
      active={view === name}
      notification={name === "Chat" && newChat ? "New messages" : undefined}
      onClick={() => select(name)}
    >
      {name === "Ask" && (
        <span className="ai-badge" aria-hidden="true">
          AI
        </span>
      )}
    </SidebarLink>
  );
  return (
    <>
      <SidebarBody>
        <Brand />
        <nav aria-label="Match views">
          <h2>Match</h2>
          {item("Feed")}
          {item("Overs")}
          {item("Ask")}
          <h2>Fan zone</h2>
          {item("Predict")}
          {item("Leaderboard")}
          {item("Global")}
          {item("Chat")}
        </nav>
        <div className="tools">
          <SidebarLink
            label="How to play"
            icon={CircleHelp}
            onClick={() => guide.current?.showModal()}
          />
          <SidebarLink
            label={light ? "Dark mode" : "Light mode"}
            icon={light ? Moon : Sun}
            onClick={() => setLight(!light)}
          />
        </div>
      </SidebarBody>
      <nav className="quick-nav" aria-label="Match shortcuts">
        {shortcuts.map((name) => {
          const Icon = icons[name];
          return (
            <button
              key={name}
              type="button"
              aria-description={name === "Chat" && newChat ? "New messages" : undefined}
              aria-pressed={view === name || (name === "Leaderboard" && view === "Global")}
              onClick={() => select(name)}
            >
              <Icon size={20} />
              {name}
            </button>
          );
        })}
      </nav>
      <dialog className="guide" ref={guide} aria-labelledby="guide-title">
        <button
          type="button"
          className="close"
          aria-label="Close guide"
          onClick={() => guide.current?.close()}
        >
          <X />
        </button>
        <h2 id="guide-title">How to play</h2>
        <h3>Follow the match</h3>
        <p>
          Watch Mumbai and Delhi play a simulated T20. Each over has six legal balls. Wides and no-balls
          add runs and an extra delivery.
        </p>
        <h3>Predict the next over</h3>
        <p>
          Sign in and pick a run range before the first ball of the next over. All extras count. You get
          10 points for an exact pick, 3 for a neighbouring range, and 0 otherwise.
        </p>
        <h3>Climb the leaderboard</h3>
        <p>
          Points count across both innings and reset for every match. Ties use a fixed order by fan ID.
          The top three earn gold, silver and bronze. Tap a name to see their lifetime medals.
        </p>
        <h3>Global leaderboard</h3>
        <p>
          Your first scored prediction puts you on the list. Gold medals count first, then silver, then
          bronze. Medals stay on your profile across matches.
        </p>
      </dialog>
    </>
  );
}

export function BoardSwitch({ view, select }: Pick<NavigationProps, "view" | "select">) {
  return (
    <nav className="board-switch" aria-label="Leaderboards">
      <button type="button" aria-pressed={view === "Leaderboard"} onClick={() => select("Leaderboard")}>
        <Trophy size={16} /> This match
      </button>
      <button type="button" aria-pressed={view === "Global"} onClick={() => select("Global")}>
        <Globe size={16} /> Global
      </button>
    </nav>
  );
}

function Share() {
  const [status, setStatus] = useState("");
  useEffect(() => {
    if (!status) return;
    const timer = setTimeout(() => setStatus(""), 3000);
    return () => clearTimeout(timer);
  }, [status]);
  async function share() {
    const url = location.origin;
    try {
      if (navigator.share) return await navigator.share({ url, title: "Krikbuzz Live" });
      await navigator.clipboard.writeText(url);
      setStatus("Link copied");
    } catch (error) {
      if ((error as Error).name !== "AbortError") setStatus("Copy the link from your address bar");
    }
  }
  return (
    <div className="share">
      <button
        type="button"
        className="icon-button"
        aria-label="Share match"
        title="Share match"
        onClick={share}
      >
        {status === "Link copied" ? <Check size={18} /> : <Share2 size={18} />}
      </button>
      <span role="status">{status}</span>
    </div>
  );
}

export function Header({
  view,
  session,
  login,
  logout,
}: {
  view: View;
  session: Session | null;
  login: () => void;
  logout: () => void;
}) {
  return (
    <header>
      <SidebarTrigger />
      <h1>{titles[view]}</h1>
      <Brand />
      <div className="actions">
        <Alerts session={session} login={login} />
        <Share />
        {session && (
          <a
            className="my-profile"
            href={`#fan/${session.user.id}`}
            aria-label="My profile"
            title="My profile"
          >
            <span className="avatar" aria-hidden="true">
              {Array.from(session.user.name)[0]}
            </span>
            <span className="fan-name">{session.user.name}</span>
          </a>
        )}
        <button className="signin" type="button" onClick={session ? logout : login}>
          {session ? <LogOut size={17} /> : <LogIn size={17} />}
          {session ? "Sign out" : "Sign in"}
        </button>
      </div>
    </header>
  );
}
