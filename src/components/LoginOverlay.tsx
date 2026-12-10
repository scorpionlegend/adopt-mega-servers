import { useEffect, useRef, useState } from "react";
import { useApp } from "../state/AppContext";
import { Icon } from "./Icon";

export function LoginOverlay({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { login, toast } = useApp();
  const [email, setEmail] = useState("");
  const [pass, setPass] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const emailRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      setPass("");
      setError("");
      setBusy(false);
      return;
    }
    const id = window.setTimeout(() => emailRef.current?.focus(), 260);
    return () => window.clearTimeout(id);
  }, [open]);

  return (
    <section className={"thread" + (open ? " is-open" : "")} id="login" aria-hidden={!open}>
      <header className="thread-head">
        <button className="icon-btn" id="loginClose" aria-label="Close" type="button" onClick={onClose}>
          <Icon name="i-back" />
        </button>
        <div className="thread-title">
          <strong>Sign in</strong>
          <span>Use your adoptmegaservers.fans account</span>
        </div>
      </header>

      <form
        className="thread-body login-body"
        id="loginForm"
        onSubmit={(e) => {
          e.preventDefault();
          if (busy) return;
          setError("");
          setBusy(true);
          void login(email.trim(), pass).then((out) => {
            setBusy(false);
            if (!out.ok) {
              setError(out.error || "Sign in failed");
              return;
            }
            setPass("");
            onClose();
            toast("Signed in as " + email.trim());
          });
        }}
      >
        <label className="field">
          <span>Email</span>
          <input
            ref={emailRef}
            id="loginEmail"
            type="email"
            autoComplete="username"
            placeholder="your@email.com"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>

        <label className="field">
          <span>Password</span>
          <input
            id="loginPass"
            type="password"
            autoComplete="current-password"
            placeholder="Your password"
            required
            value={pass}
            onChange={(e) => setPass(e.target.value)}
          />
        </label>

        <p className="login-err" role="alert">
          {error}
        </p>

        <button className="btn btn-primary btn-sm login-submit" type="submit" id="loginSubmit" disabled={busy}>
          {busy ? "Signing in..." : "Sign in"}
        </button>
      </form>
    </section>
  );
}
