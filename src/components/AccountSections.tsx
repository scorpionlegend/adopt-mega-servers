import { useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "../state/AppContext";
import { Icon } from "./Icon";
import { apiBase, patchAccount, patchServer, fetchAccount, uploadAvatar, removeAvatar } from "../lib/api";
import { SERVER_BADGES, type Account, type ServerBadge } from "../lib/types";

function SaveRow({
  busy,
  disabled,
  error,
  saved,
  onClick,
  label = "Save Changes",
}: {
  busy: boolean;
  disabled?: boolean;
  error: string;
  saved: boolean;
  onClick: () => void;
  label?: string;
}) {
  return (
    <div className="save-row">
      <button
        className="btn btn-primary btn-sm"
        type="button"
        disabled={busy || disabled}
        onClick={onClick}
      >
        {busy ? "Saving…" : label}
      </button>
      {error ? <p className="save-err">{error}</p> : null}
      {!error && saved ? <p className="save-ok">Saved</p> : null}
    </div>
  );
}

export function AccountSection() {
  const { auth, toast } = useApp();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [open, setOpen] = useState(true);
  const [account, setAccount] = useState<Account | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!auth) {
      setAccount(null);
      return;
    }
    let alive = true;
    void fetchAccount(auth.token).then((a) => {
      if (!alive) return;
      if (a) {
        setAccount(a);
        setName(a.name || a.email.split("@")[0]);
        setEmail(a.email);
      } else {
        setName(auth.email.split("@")[0]);
        setEmail(auth.email);
      }
    });
    return () => {
      alive = false;
    };
  }, [auth]);

  const emailChanged =
    !!account && email.trim().toLowerCase() !== account.email.toLowerCase();
  const nameChanged = !!account && name.trim() !== account.name;
  const changingPassword = newPassword.length > 0 || confirm.length > 0;
  const needsPassword = emailChanged || changingPassword;
  const mismatch = confirm.length > 0 && confirm !== newPassword;
  const tooShort = newPassword.length > 0 && newPassword.length < 8;
  const dirty = nameChanged || emailChanged || changingPassword;

  async function pickFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files && e.target.files[0];
    if (!file || !auth) return;
    setError("");
    setSaved(false);
    setUploading(true);
    const res = await uploadAvatar(auth.token, file);
    setUploading(false);
    if (fileRef.current) fileRef.current.value = "";
    if (!res.ok) {
      setError(res.error || "Upload failed");
      return;
    }
    const next = await fetchAccount(auth.token);
    if (next) setAccount(next);
    toast("Picture updated");
  }

  async function dropPicture() {
    if (!auth) return;
    setError("");
    setSaved(false);
    setUploading(true);
    const res = await removeAvatar(auth.token);
    setUploading(false);
    if (!res.ok) {
      setError(res.error || "Remove failed");
      return;
    }
    const next = await fetchAccount(auth.token);
    setAccount(next);
    toast("Picture removed");
  }

  async function save() {
    if (!auth) return;
    setError("");
    setSaved(false);
    if (!dirty) {
      setError("No changes to save");
      return;
    }
    setBusy(true);
    const body: Record<string, unknown> = {};
    if (nameChanged) body.name = name.trim();
    if (emailChanged) body.email = email.trim();
    if (needsPassword) body.currentPassword = currentPassword;
    if (changingPassword) body.newPassword = newPassword;
    const res = await patchAccount(auth.token, body);
    setBusy(false);
    if (!res.ok) {
      setError(res.error || "Save failed");
      return;
    }
    setSaved(true);
    setCurrentPassword("");
    setNewPassword("");
    setConfirm("");
    if (res.data && res.data.name) {
      setAccount((prev) =>
        prev ? { ...prev, name: res.data.name, email: res.data.email || prev.email } : prev
      );
    }
    toast("Profile saved");
  }

  return (
    <div className="group">
      <button
        className="row row-btn"
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="row-ico">
          <Icon name="i-user" />
        </span>
        <div className="row-text">
          <strong>Profile</strong>
          <span>Your name, email and password</span>
        </div>
        <Icon name="i-chevron" className={"row-chev" + (open ? " is-open" : "")} />
      </button>
      {open ? (
      <div className="form-body">
        <div className="avatar-row">
          <div className="avatar avatar-lg">
            {account && account.avatarVersion ? (
              <img
                src={
                  apiBase() +
                  "/profile-pictures/" +
                  encodeURIComponent(account.id) +
                  "?v=" +
                  encodeURIComponent(account.avatarVersion) +
                  "&token=" +
                  encodeURIComponent(auth ? auth.token : "")
                }
                alt=""
              />
            ) : (
              <Icon name="i-user" />
            )}
          </div>
          <div className="avatar-actions">
            <button
              className="btn btn-ghost btn-sm"
              type="button"
              disabled={uploading || !auth}
              onClick={() => fileRef.current?.click()}
            >
              {uploading ? "Uploading…" : "Change picture"}
            </button>
            {account && account.avatarVersion ? (
              <button
                className="btn btn-ghost btn-sm"
                type="button"
                disabled={uploading}
                onClick={() => void dropPicture()}
              >
                Remove
              </button>
            ) : null}
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              hidden
              onChange={(e) => void pickFile(e)}
            />
          </div>
        </div>
        <label className="field">
          <span>Display name</span>
          <input
            value={name}
            maxLength={60}
            onChange={(e) => setName(e.target.value)}
            placeholder="Your name"
          />
        </label>
        <label className="field">
          <span>Email</span>
          <input
            value={email}
            type="email"
            maxLength={120}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
          />
        </label>
        <label className="field">
          <span>New password</span>
          <input
            value={newPassword}
            type="password"
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Leave blank to keep your password"
          />
        </label>
        <label className="field">
          <span>Confirm new password</span>
          <input
            value={confirm}
            type="password"
            onChange={(e) => setConfirm(e.target.value)}
            placeholder="Repeat the new password"
          />
        </label>
        <label className="field">
          <span>Current password</span>
          <input
            value={currentPassword}
            type="password"
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="Required to change email or password"
          />
        </label>
        {mismatch ? <p className="save-err">Passwords do not match</p> : null}
        {tooShort ? <p className="save-err">New password must be at least 8 characters</p> : null}
        <SaveRow
          busy={busy}
          disabled={
            !auth ||
            !name.trim() ||
            (needsPassword && !currentPassword) ||
            (changingPassword && (newPassword.length < 8 || confirm !== newPassword))
          }
          error={error}
          saved={saved}
          onClick={() => void save()}
        />
      </div>
      ) : null}
    </div>
  );
}

export function ServerDashboardSection() {
  const { auth, servers, meId, loadServers, toast } = useApp();
  const mine = useMemo(
    () => servers.filter((s) => meId && s.host && s.host.id === meId),
    [servers, meId]
  );
  const [selected, setSelected] = useState("");
  const server = mine.filter((s) => s.id === selected)[0] || mine[0];

  const [link, setLink] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState<"ONLINE" | "OFFLINE">("OFFLINE");
  const [badges, setBadges] = useState<ServerBadge[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [open, setOpen] = useState(true);

  useEffect(() => {
    if (!server) return;
    setSelected(server.id);
    setLink(server.robloxLink || "");
    setDescription(server.description || "");
    setStatus(server.status === "ONLINE" ? "ONLINE" : "OFFLINE");
    setBadges((server.badges || []) as ServerBadge[]);
    setError("");
    setSaved(false);
  }, [server?.id, server?.robloxLink, server?.description, server?.status, server?.badges]);

  if (!mine.length) return null;

  function toggleBadge(id: ServerBadge) {
    setBadges((prev) => (prev.indexOf(id) > -1 ? prev.filter((b) => b !== id) : prev.concat(id)));
  }

  async function save() {
    if (!auth || !server) return;
    setError("");
    setSaved(false);
    setBusy(true);
    const res = await patchServer(auth.token, server.id, {
      robloxLink: link.trim(),
      description,
      status,
      badges,
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error || "Save failed");
      return;
    }
    setSaved(true);
    toast("Server saved");
    await loadServers();
  }

  return (
    <div className="group">
      <button
        className="row row-btn"
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="row-ico">
          <Icon name="i-server" />
        </span>
        <div className="row-text">
          <strong>Server dashboard</strong>
          <span>{mine.length === 1 ? "Your server" : mine.length + " servers"}</span>
        </div>
        <Icon name="i-chevron" className={"row-chev" + (open ? " is-open" : "")} />
      </button>
      {open ? (
      <div className="form-body">
        {mine.length > 1 ? (
          <label className="field">
            <span>Server</span>
            <select value={server ? server.id : ""} onChange={(e) => setSelected(e.target.value)}>
              {mine.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.serverNumber ? "Server " + s.serverNumber : s.id}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        <label className="field">
          <span>Server link</span>
          <input
            value={link}
            onChange={(e) => setLink(e.target.value)}
            placeholder="https://www.roblox.com/share?code=..."
          />
        </label>

        <label className="field">
          <span>Description</span>
          <textarea
            value={description}
            maxLength={280}
            rows={3}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Tell players what your server is about"
          />
          <em className="counter">
            {description.length}/280
          </em>
        </label>

        <div className="field">
          <span>Status</span>
          <div className="seg">
            <button
              type="button"
              className={"seg-btn" + (status === "ONLINE" ? " is-on" : "")}
              aria-pressed={status === "ONLINE"}
              onClick={() => setStatus("ONLINE")}
            >
              Online
            </button>
            <button
              type="button"
              className={"seg-btn" + (status === "OFFLINE" ? " is-on" : "")}
              aria-pressed={status === "OFFLINE"}
              onClick={() => setStatus("OFFLINE")}
            >
              Offline
            </button>
          </div>
        </div>

        <div className="field">
          <span>Badges</span>
          <div className="badge-row">
            {SERVER_BADGES.map((b) => (
              <button
                key={b.id}
                type="button"
                className={"badge-chip" + (badges.indexOf(b.id) > -1 ? " is-on" : "")}
                aria-pressed={badges.indexOf(b.id) > -1}
                title={b.description}
                onClick={() => toggleBadge(b.id)}
              >
                {b.label}
              </button>
            ))}
          </div>
        </div>

        <SaveRow
          busy={busy}
          disabled={!auth || (status === "ONLINE" && !link.trim())}
          error={error}
          saved={saved}
          onClick={() => void save()}
        />
        {status === "ONLINE" && !link.trim() ? (
          <p className="save-err">Add your server link before setting the server online</p>
        ) : null}
      </div>
      ) : null}
    </div>
  );
}
