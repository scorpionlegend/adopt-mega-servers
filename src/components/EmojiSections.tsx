import { useCallback, useEffect, useRef, useState } from "react";
import { useApp } from "../state/AppContext";
import { Icon } from "./Icon";
import { CustomEmojiImg, primeEmojiLibrary } from "./Emoji";
import {
  deleteEmoji,
  fetchEmojiLibrary,
  saveEmojiPermissions,
  uploadEmoji,
  type EmojiLibrary,
} from "../lib/api";

const ROLES = [
  { id: "ADMIN", label: "Admin" },
  { id: "HOST", label: "Host" },
  { id: "USER", label: "User" },
];

const EMPTY: EmojiLibrary = { emojis: [], uploadRoles: [], canUpload: false, canManage: false };

// One read covers the library, the upload policy and the viewer's rights.
function useEmojiState() {
  const { auth } = useApp();
  const [state, setState] = useState<EmojiLibrary>(EMPTY);
  const [loading, setLoading] = useState(false);

  const reload = useCallback(async () => {
    if (!auth) {
      setState(EMPTY);
      return;
    }
    setLoading(true);
    const next = await fetchEmojiLibrary(auth.token);
    primeEmojiLibrary(next.emojis);
    setState(next);
    setLoading(false);
  }, [auth?.token]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { ...state, loading, reload };
}

export function CommunityEmojisSection() {
  const { auth, toast } = useApp();
  const { emojis, loading, reload } = useEmojiState();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  async function remove(id: string, name: string) {
    if (!auth) return;
    if (!window.confirm("Remove :" + name + ": for everyone?")) return;
    setError("");
    setBusy(id);
    const res = await deleteEmoji(auth.token, id);
    setBusy("");
    if (!res.ok) {
      setError(res.error || "Could not remove the emoji");
      return;
    }
    toast("Emoji removed");
    await reload();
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
          <Icon name="i-chat" />
        </span>
        <div className="row-text">
          <strong>Community emojis</strong>
          <span>
            {loading ? "Loading..." : emojis.length + (emojis.length === 1 ? " emoji" : " emojis")}
          </span>
        </div>
        <span className={"row-chev" + (open ? " is-open" : "")}>
          <Icon name="i-back" />
        </span>
      </button>
      {open ? (
        <div className="form-body">
          {emojis.length === 0 ? (
            <p className="save-ok">No custom emojis yet.</p>
          ) : (
            <div className="emoji-grid">
              {emojis.map((e) => (
                <div className="emoji-cell" key={e.id} title={":" + e.name + ":"}>
                  {auth ? (
                    <CustomEmojiImg id={e.id} name={e.name} token={auth.token} size={24} />
                  ) : null}
                  {e.canDelete ? (
                    <button
                      className="emoji-del"
                      type="button"
                      aria-label={"Remove :" + e.name + ":"}
                      disabled={busy === e.id}
                      onClick={() => void remove(e.id, e.name)}
                    >
                      &times;
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          )}
          {error ? <p className="save-err">{error}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

export function EmojiPermissionsSection() {
  const { auth, toast } = useApp();
  const { uploadRoles, canManage, reload } = useEmojiState();
  const [open, setOpen] = useState(false);
  const [roles, setRoles] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setRoles(uploadRoles);
  }, [uploadRoles.join(",")]);

  function toggle(id: string) {
    setSaved(false);
    setRoles((prev) => (prev.indexOf(id) > -1 ? prev.filter((r) => r !== id) : prev.concat(id)));
  }

  async function save() {
    if (!auth) return;
    setError("");
    setSaved(false);
    setBusy(true);
    const res = await saveEmojiPermissions(auth.token, roles);
    setBusy(false);
    if (!res.ok) {
      setError(res.error || "Could not save permissions");
      return;
    }
    setSaved(true);
    toast("Emoji permissions saved");
    await reload();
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
          <Icon name="i-shield" />
        </span>
        <div className="row-text">
          <strong>Emoji permissions</strong>
          <span>Who can add custom emojis</span>
        </div>
        <span className={"row-chev" + (open ? " is-open" : "")}>
          <Icon name="i-back" />
        </span>
      </button>
      {open ? (
        <div className="form-body">
          {!canManage ? (
            <p className="save-ok">Only admins can change this.</p>
          ) : (
            <>
              <div className="badge-row">
                {ROLES.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    className={"badge-chip" + (roles.indexOf(r.id) > -1 ? " is-on" : "")}
                    aria-pressed={roles.indexOf(r.id) > -1}
                    onClick={() => toggle(r.id)}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
              <div className="save-row">
                <button
                  className="btn btn-primary btn-sm"
                  type="button"
                  disabled={busy}
                  onClick={() => void save()}
                >
                  {busy ? "Saving..." : "Save Changes"}
                </button>
                {error ? <p className="save-err">{error}</p> : null}
                {!error && saved ? <p className="save-ok">Saved</p> : null}
              </div>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}

export function AddEmojiSection() {
  const { auth, toast } = useApp();
  const { canUpload, reload } = useEmojiState();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  async function save() {
    if (!auth || !file) return;
    setError("");
    setSaved(false);
    setBusy(true);
    const res = await uploadEmoji(auth.token, name.trim(), file);
    setBusy(false);
    if (!res.ok) {
      setError(res.error || "Could not add the emoji");
      return;
    }
    setSaved(true);
    setName("");
    setFile(null);
    if (fileRef.current) fileRef.current.value = "";
    toast("Custom emoji added");
    await reload();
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
          <Icon name="i-plus" />
        </span>
        <div className="row-text">
          <strong>Add an emoji</strong>
          <span>Upload a PNG, JPG, WebP or GIF up to 1 MB</span>
        </div>
        <span className={"row-chev" + (open ? " is-open" : "")}>
          <Icon name="i-back" />
        </span>
      </button>
      {open ? (
        <div className="form-body">
          {!canUpload ? (
            <p className="save-ok">Your role cannot add custom emojis.</p>
          ) : (
            <>
              <label className="field">
                <span>Name</span>
                <input
                  value={name}
                  maxLength={32}
                  placeholder="e.g. hypepaw"
                  onChange={(e) => setName(e.target.value.replace(/[^a-zA-Z0-9_]/g, ""))}
                />
              </label>
              <div className="avatar-actions">
                <button
                  className="btn btn-ghost btn-sm"
                  type="button"
                  onClick={() => fileRef.current?.click()}
                >
                  {file ? file.name : "Choose image"}
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  hidden
                  onChange={(e) => setFile((e.target.files && e.target.files[0]) || null)}
                />
              </div>
              <div className="save-row">
                <button
                  className="btn btn-primary btn-sm"
                  type="button"
                  disabled={busy || !name.trim() || !file}
                  onClick={() => void save()}
                >
                  {busy ? "Uploading..." : "Save Changes"}
                </button>
                {error ? <p className="save-err">{error}</p> : null}
                {!error && saved ? <p className="save-ok">Saved</p> : null}
              </div>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
