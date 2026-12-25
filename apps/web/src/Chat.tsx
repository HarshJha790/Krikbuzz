import { type FormEvent, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Send, MessageCircle } from "lucide-react";
import type { Match, Message } from "shared";
import type { Fan } from "./Predict";
import { api, demo } from "./api";

export function chatRoom(match: Match) {
  return `${match.id}:${match.cycle}`;
}

export function Chat({ session, login, match }: Fan) {
  const client = useQueryClient();
  const queryKey = ["chat", chatRoom(match)];
  const { data, isError } = useQuery({
    queryKey,
    queryFn: async () => {
      const before = client.getQueryData<Message[]>(queryKey) ?? [];
      const { messages } = await api<{ messages: Message[] }>(`${demo}chat`);
      const history = messages.filter((m) => m.matchId === match.id && m.cycle === match.cycle);
      // The first live messages can arrive while the new room's history is loading.
      const seen = new Set([...before, ...history].map((m) => m.id));
      const live = client.getQueryData<Message[]>(queryKey) ?? [];
      return [...history, ...live.filter((m) => !seen.has(m.id))].slice(-50);
    },
  });
  const [text, setText] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (data && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [data]);
  async function send(e: FormEvent) {
    e.preventDefault();
    if (!session) return login();
    setBusy(true);
    setError("");
    try {
      await api(`${demo}chat`, { text, cycle: match.cycle }, session);
      setText("");
      client.invalidateQueries({ queryKey });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="card chat">
      <h2>
        <MessageCircle />
        Fan chat
      </h2>
      <div ref={box} className="messages">
        {!data ? (
          <p>{isError ? "Could not load chat" : "Loading chat…"}</p>
        ) : data.length ? (
          data.map((m) => (
            <article key={m.id}>
              <strong>
                <a className="fan-link" href={`#fan/${m.userId}`}>
                  {m.name}
                </a>
              </strong>{" "}
              <time>
                {new Date(m.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
              </time>
              <p>{m.text}</p>
            </article>
          ))
        ) : (
          <p className="empty">No messages yet. Start the conversation!</p>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      <form onSubmit={send} className="entry">
        <input
          aria-label="Chat message"
          maxLength={280}
          required
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Message the fans…"
        />
        <button type="submit" disabled={busy} aria-label="Send">
          <Send size={17} />
        </button>
      </form>
    </section>
  );
}
