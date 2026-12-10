import { useEffect, useState } from "react";
import { useApp } from "../state/AppContext";
import { Icon } from "./Icon";

function copyToClipboard(text: string): Promise<void> {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    return navigator.clipboard.writeText(text);
  }
  return new Promise((resolve, reject) => {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    document.body.removeChild(ta);
    ok ? resolve() : reject(new Error("copy failed"));
  });
}

export function MessageSheet({
  msgId,
  onClose,
}: {
  msgId: string | null;
  onClose: () => void;
}) {
  const { activeThread, deleteMessage, editMessage, toast } = useApp();
  const [editId, setEditId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");

  const msg = msgId ? activeThread?.messages.find((m) => m.id === msgId) ?? null : null;
  const editing = editId != null;

  useEffect(() => {
    if (!msgId) {
      setEditId(null);
      setEditText("");
    }
  }, [msgId]);

  return (
    <>
      <div
        className="sheet-scrim"
        hidden={!msgId}
        onClick={() => {
          if (editing) {
            setEditId(null);
            return;
          }
          onClose();
        }}
      />

      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="msgSheetTitle"
        hidden={!msgId || editing}
      >
        <div className="sheet-grab" aria-hidden="true" />
        <p className="sheet-title" id="msgSheetTitle">
          {msg ? msg.text.slice(0, 60) || "Message" : "Message"}
        </p>

        <button
          className="sheet-item"
          type="button"
          onClick={() => {
            if (!msg) return;
            setEditId(msg.id);
            setEditText(msg.text);
          }}
        >
          <Icon name="i-edit" />
          <span>Edit message</span>
        </button>

        <button
          className="sheet-item"
          type="button"
          onClick={() => {
            if (!msg) return;
            onClose();
            copyToClipboard(msg.text)
              .then(() => toast("Copied to clipboard"))
              .catch(() => toast("Could not copy"));
          }}
        >
          <Icon name="i-copy" />
          <span>Copy text</span>
        </button>

        <button
          className="sheet-item is-danger"
          type="button"
          onClick={() => {
            if (!msg) return;
            onClose();
            if (window.confirm("Delete this message for everyone? This cannot be undone.")) {
              void deleteMessage(msg.id);
            }
          }}
        >
          <Icon name="i-trash" />
          <span>Delete message</span>
        </button>

        <button className="sheet-item is-cancel" type="button" onClick={onClose}>
          Cancel
        </button>
      </div>

      <form
        className="sheet sheet-edit"
        aria-labelledby="editTitle"
        hidden={!editing}
        onSubmit={(e) => {
          e.preventDefault();
          const next = editText.trim();
          const id = editId;
          if (!id || !next) return;
          setEditId(null);
          onClose();
          void editMessage(id, next);
        }}
      >
        <p className="sheet-title" id="editTitle">
          Edit message
        </p>
        <textarea
          className="sheet-input"
          id="editInput"
          rows={3}
          maxLength={2000}
          value={editText}
          onChange={(e) => setEditText(e.target.value)}
        />
        <div className="sheet-actions">
          <button
            className="sheet-btn"
            type="button"
            onClick={() => {
              setEditId(null);
              onClose();
            }}
          >
            Cancel
          </button>
          <button className="sheet-btn is-primary" type="submit">
            Save
          </button>
        </div>
      </form>
    </>
  );
}
