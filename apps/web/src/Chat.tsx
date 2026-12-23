import { type FormEvent, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Send, MessageCircle } from "lucide-react";
import type { Message } from "shared";
import type { Fan } from "./Predict";
import { api, demo } from "./api";
export function Chat({ session, login }: Fan) {
  const client = useQueryClient();
  const { data, isError } = useQuery({
    queryKey: ["chat"],
    queryFn: () => api<{ messages: Message[] }>(`${demo}chat`),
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
      await api(`${demo}chat`, { text }, session);
      setText("");
      client.invalidateQueries({ queryKey: ["chat"] });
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
        ) : data.messages.length ? (
          data.messages.map((m) => (
            <article key={m.id}>
              <strong>{m.name}</strong>{" "}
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
