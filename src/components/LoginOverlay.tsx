import { useEffect, useRef, useState } from "react";
import { useApp } from "../state/AppContext";
import { Icon } from "./Icon";
import { registerRequest, requestPasswordReset } from "../lib/api";

type Mode = "signin" | "signup" | "reset";

export function LoginOverlay({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { login, toast } = useApp();
  const [mode, setMode] = useState<Mode>("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [pass, setPass] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const emailRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      setPass("");
      setError("");
      setNote("");
      setBusy(false);
      setMode("signin");
      return;
    }
    const id = window.setTimeout(() => emailRef.current?.focus(), 260);
    return () => window.clearTimeout(id);
  }, [open]);

  function switchTo(next: Mode) {
    setMode(next);
    setError("");
    setNote("");
    setPass("");
  }

  const title =
    mode === "signup" ? "Create account" : mode === "reset" ? "Reset password" : "Sign in";
  const sub =
    mode === "signup"
      ? "Join adoptmegaservers.fans"
      : mode === "reset"
        ? "We'll email you a reset link"
        : "Use your adoptmegaservers.fans account";

  return (
    <section className={"thread" + (open ? " is-open" : "")} id="login" aria-hidden={!open}>
      <header className="thread-head">
        <button className="icon-btn" id="loginClose" aria-label="Close" type="button" onClick={onClose}>
          <Icon name="i-back" />
        </button>
        <div className="thread-title">
          <strong>{title}</strong>
          <span>{sub}</span>
        </div>
      </header>

      <form
        className="thread-body login-body"
        id="loginForm"
        onSubmit={(e) => {
          e.preventDefault();
          if (busy) return;
          setError("");
          setNote("");
          setBusy(true);

          if (mode === "reset") {
            void requestPasswordReset(email.trim()).then((out) => {
              setBusy(false);
              if (!out.ok) {
                setError(out.error || "Could not send the reset link");
                return;
              }
              setNote("If an account exists for that email, a reset link has been sent.");
            });
            return;
          }

          if (mode === "signup") {
            void registerRequest(name.trim(), email.trim(), pass).then((out) => {
              setBusy(false);
              if (!out.ok) {
                setError(out.error || "Could not create the account");
                return;
              }
              setMode("signin");
              setPass("");
              setNote("Account created. Sign in to continue.");
            });
            return;
          }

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
        {mode === "signup" ? (
          <label className="field">
            <span>Display name</span>
            <input
              id="signupName"
              type="text"
              autoComplete="name"
              placeholder="Your name"
              required
              maxLength={60}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
        ) : null}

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

        {mode !== "reset" ? (
          <label className="field">
            <span>Password</span>
            <input
              id="loginPass"
              type="password"
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              placeholder={mode === "signup" ? "At least 8 characters" : "Your password"}
              required
              value={pass}
              onChange={(e) => setPass(e.target.value)}
            />
          </label>
        ) : null}

        <p className="login-err" role="alert">
          {error}
        </p>
        {!error && note ? <p className="login-note">{note}</p> : null}

        <div className="login-actions">
          <button className="btn btn-primary btn-sm login-submit" type="submit" id="loginSubmit" disabled={busy}>
            {busy
              ? mode === "signup"
                ? "Creating..."
                : mode === "reset"
                  ? "Sending..."
                  : "Signing in..."
              : mode === "signup"
                ? "Sign up"
                : mode === "reset"
                  ? "Send reset link"
                  : "Sign in"}
          </button>
          {mode === "signin" ? (
            <button
              className="btn btn-ghost btn-sm"
              type="button"
              id="signupBtn"
              onClick={() => switchTo("signup")}
            >
              Sign up
            </button>
          ) : (
            <button
              className="btn btn-ghost btn-sm"
              type="button"
              id="backToSignin"
              onClick={() => switchTo("signin")}
            >
              Back to sign in
            </button>
          )}
        </div>

        {mode === "signin" ? (
          <button
            className="link-btn"
            type="button"
            id="forgotBtn"
            onClick={() => switchTo("reset")}
          >
            Forgot password?
          </button>
        ) : null}
      </form>
    </section>
  );
}
