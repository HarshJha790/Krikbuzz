import { useState, useRef, useEffect, type FormEvent } from "react";
import { ArrowLeft, KeyRound, MailCheck, X } from "lucide-react";
import type { CodeRequest, Session } from "shared";
import { api } from "./api";

type Mode = "login" | "signup" | "forgot-password";
const titles = {
  login: "Welcome back",
  signup: "Create account",
  "forgot-password": "Forgot password?",
};
const buttons = { login: "Sign in", signup: "Sign up", "forgot-password": "Send reset code" };

export function Login({ close, save }: { close: () => void; save: (session: Session) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [verify, setVerify] = useState(false);
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const reset = mode === "forgot-password";
  const signup = mode === "signup";
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  useEffect(() => {
    if (verify) codeInput.current?.focus();
  }, [verify]);
  useEffect(() => {
    if (wait <= 0) return;
    const timer = window.setTimeout(() => setWait(wait - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [wait]);
  function go(next: Mode) {
    setMode(next);
    setVerify(false);
    setCode("");
    setPassword("");
    setError("");
    setNotice("");
    setWait(0);
  }
  async function submit(e?: FormEvent<HTMLFormElement>) {
    e?.preventDefault();
    if (busy) return;
    const confirming = verify && !!e;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (reset && confirming) {
        const confirm = new FormData(e.currentTarget).get("confirm");
        if (password !== confirm) throw Error("The two passwords don’t match.");
        await api("auth/reset-password", { email, password, code });
        go("login");
        setNotice("Password changed. Sign in with your new password.");
        return;
      }
      const reply = await api<Session | CodeRequest>(`auth/${mode}`, {
        email,
        ...(!reset && { password }),
        ...(signup && { name }),
        ...(confirming && { code }),
      });
      if ("requiresCode" in reply) {
        setVerify(true);
        setCode("");
        setWait(reply.retryAfter);
        if (!e) {
          setNotice("Check your inbox for the latest code.");
          codeInput.current?.focus();
        }
      } else save(reply);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const detail = reset
    ? "Enter your account email to request a password reset code."
    : signup
      ? "Verify your email to save predictions and join the chat."
      : "Enter your password, then confirm the code we email you.";
  return (
    <dialog ref={dialog} className="auth" onClose={close} aria-labelledby="auth-title">
      <button type="button" className="close" aria-label="Close" onClick={close}>
        <X />
      </button>
      {(reset || verify) &&
        (verify ? <MailCheck className="auth-icon" /> : <KeyRound className="auth-icon" />)}
      <h2 id="auth-title">
        {verify ? (reset ? "Reset your password" : "Check your email") : titles[mode]}
      </h2>
      <p>
        {verify ? (
          <>
            {reset
              ? "If a fan account exists, a code will arrive at "
              : "Enter the six-digit code sent to "}
            <strong>{email}</strong>. It expires in 10 minutes.
          </>
        ) : (
          detail
        )}
      </p>
      <form onSubmit={submit} key={mode + (verify ? "-code" : "")}>
        {!verify && (
          <>
            {signup && (
              <label>
                Name
                <input
                  name="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  autoComplete="name"
                  required
                  maxLength={32}
                />
              </label>
            )}
            <label>
              Email
              <input
                type="email"
                autoComplete="email"
                required
                name="email"
                maxLength={254}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
          </>
        )}
        {verify && (
          <label>
            Verification code
            <input
              ref={codeInput}
              className="auth-code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              name="code"
              pattern="[0-9]{6}"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              required
            />
          </label>
        )}
        {((!verify && !reset) || (verify && reset)) && (
          <label>
            {reset ? "New password" : "Password"}
            <input
              required
              minLength={8}
              name="password"
              type="password"
              autoComplete={signup || reset ? "new-password" : "current-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
        )}
        {reset && verify && (
          <label>
            Confirm new password
            <input required type="password" name="confirm" minLength={8} autoComplete="new-password" />
          </label>
        )}
        {!verify && mode === "login" && (
          <button type="button" className="forgot" onClick={() => go("forgot-password")} disabled={busy}>
            Forgot password?
          </button>
        )}
        {notice && <p role="status">{notice}</p>}
        {error && <p role="alert">{error}</p>}
        <button type="submit" className="primary" disabled={busy}>
          {busy
            ? "Please wait…"
            : verify
              ? reset
                ? "Reset password"
                : signup
                  ? "Verify and create account"
                  : "Verify and sign in"
              : buttons[mode]}
        </button>
      </form>
      {verify && (
        <button type="button" disabled={busy || wait > 0} className="switch" onClick={() => submit()}>
          {wait ? `Resend code in ${wait}s` : "Resend code"}
        </button>
      )}
      <button
        className="switch"
        type="button"
        onClick={() => go(verify ? mode : mode === "login" ? "signup" : "login")}
        disabled={busy}
      >
        {verify ? (
          <>
            <ArrowLeft size={15} /> Change email
          </>
        ) : reset ? (
          "Back to sign in"
        ) : signup ? (
          "Already registered? Sign in"
        ) : (
          "New here? Create account"
        )}
      </button>
    </dialog>
  );
}
