import { useState, useEffect } from "react";
import { Mic, Bell, BellRing } from "lucide-react";
import { api } from "./api";
import type { Fan } from "./Predict";
type Speech = new () => {
  lang: string;
  start: () => void;
  onresult: (e: { results: { transcript: string }[][] }) => void;
  onerror: () => void;
  onend: () => void;
};
const browser = window as unknown as { SpeechRecognition?: Speech; webkitSpeechRecognition?: Speech };
const SpeechAPI = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
export function Voice({
  setQuestion,
  report,
}: {
  setQuestion: (v: string) => void;
  report: (v: string) => void;
}) {
  const [listening, setListening] = useState(false);
  if (!SpeechAPI) return null;
  function start() {
    if (!SpeechAPI) return;
    const mic = new SpeechAPI();
    mic.lang = "en-IN";
    mic.onresult = (e) => setQuestion(e.results[0][0].transcript);
    mic.onerror = () => report("Voice input unavailable. Type your question instead.");
    mic.onend = () => setListening(false);
    setListening(true);
    mic.start();
  }
  return (
    <button
      aria-label="Dictate question"
      className="mic"
      disabled={listening}
      type="button"
      onClick={start}
    >
      <Mic size={17} />
    </button>
  );
}
export function Alerts({ session, login }: Pick<Fan, "session" | "login">) {
  const [key, setKey] = useState(""),
    [enabled, setEnabled] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    if (!("PushManager" in window) || !import.meta.env.PROD) return;
    api<{ publicKey: string }>("push")
      .then((r) => setKey(r.publicKey))
      .catch(() => {});
    navigator.serviceWorker.ready
      .then((reg) => reg.pushManager.getSubscription())
      .then((s) => setEnabled(!!s));
  }, []);
  if (!key) return null;
  async function toggle() {
    if (!session) return login();
    try {
      const reg = await navigator.serviceWorker.ready;
      if (enabled) {
        await api("push", { remove: true }, session);
        await (await reg.pushManager.getSubscription())?.unsubscribe();
      } else {
        const sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: key,
        });
        await api("push", sub.toJSON(), session);
      }
      setError("");
      setEnabled(!enabled);
    } catch {
      setError("Check notification permissions");
    }
  }
  return (
    <>
      <button
        aria-label="Wicket notifications"
        title="Wicket notifications"
        type="button"
        aria-pressed={enabled}
        onClick={toggle}
        className="mr-4 ml-auto"
      >
        {enabled ? <BellRing size={20} /> : <Bell size={20} />}
      </button>
      {error && <span role="alert">{error}</span>}
    </>
  );
}
