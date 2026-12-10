import { useMemo } from "react";
import { useApp } from "../state/AppContext";
import { channelIcon, initials, roleLabel } from "../lib/format";
import { Icon } from "./Icon";
import { Avatar } from "./Avatar";
import { PullIndicator, usePullToRefresh } from "./PullToRefresh";
import type { Thread } from "../lib/types";

function ThreadRow({ thread, token, onOpen }: { thread: Thread; token?: string | null; onOpen: () => void }) {
  const isChannel = thread.kind === "channel";
  const last = thread.messages[thread.messages.length - 1];
  const role = String(thread.role || "USER").toUpperCase();

  return (
    <button
      className={"thread-row" + (thread.unread ? " is-unread" : "")}
      type="button"
      onClick={onOpen}
    >
      {isChannel ? (
        <div className="avatar hash">
          <Icon name={channelIcon(thread.chanKind)} />
        </div>
      ) : (
        <Avatar
          userId={thread.userId}
          avatarVersion={thread.avatarVersion}
          name={thread.name}
          role={role as Thread["role"]}
          token={token}
        />
      )}

      <div className="thread-info">
        <div className="thread-name-row">
          <strong>{(isChannel ? "#" : "") + thread.name}</strong>
          {!isChannel && (
            <span className={"role-badge " + role.toLowerCase()}>{roleLabel(role)}</span>
          )}
        </div>
        <span>{last ? last.author + ": " + last.text.replace(/\n/g, " ") : "No messages yet"}</span>
      </div>

      {thread.unread > 0 && <span className="unread">{thread.unread}</span>}
    </button>
  );
}

export function MessagesView({ onSignIn }: { onSignIn: () => void }) {
  const {
    threads,
    categories,
    msgQuery,
    setMsgQuery,
    auth,
    openThread,
    refreshView,
  } = useApp();

  const pull = usePullToRefresh<HTMLElement>(() => refreshView("messages"));

  const groups = useMemo(() => {
    const q = msgQuery.trim().toLowerCase();
    const matches = (t: Thread) => {
      if (!q) return true;
      if (t.name.toLowerCase().indexOf(q) !== -1) return true;
      return t.messages.some((m) => m.text.toLowerCase().indexOf(q) !== -1);
    };

    const channels = threads.filter((t) => t.kind === "channel" && matches(t));
    const dms = threads.filter((t) => t.kind === "dm" && matches(t));

    const out: { label: string; items: Thread[] }[] = [];
    const used: Record<string, boolean> = {};
    categories.forEach((c) => {
      const items = channels.filter((t) => t.categoryId === c.id);
      if (!items.length) return;
      used[c.id] = true;
      out.push({ label: c.name, items });
    });
    const loose = channels.filter((t) => !t.categoryId || !used[t.categoryId]);
    if (loose.length) {
      out.push({ label: categories.length ? "Other channels" : "Channels", items: loose });
    }
    if (dms.length) out.push({ label: "Direct messages", items: dms });
    return out;
  }, [threads, categories, msgQuery]);

  const empty = groups.length === 0;

  return (
    <section
      className="view is-active"
      data-view="messages"
      aria-label="Messages"
      ref={pull.ref as React.RefObject<HTMLElement>}
    >
      <PullIndicator dist={pull.dist} busy={pull.busy} label={pull.label} />

      <header className="app-head">
        <div className="brand">
          <div className="brand-text">
            <h1>Messages</h1>
            <p>Team chat and direct messages</p>
          </div>
        </div>
        <button
          className="icon-btn"
          aria-label="New message"
          onClick={() => {
            const list = document.querySelector("#threadList");
            if (list) list.scrollIntoView({ behavior: "smooth", block: "start" });
          }}
        >
          <Icon name="i-plus" />
        </button>
      </header>

      <p className="notice">
        {auth
          ? "Showing your messages from adoptmegaservers.fans."
          : "Sign in to see your website messages."}
      </p>

      <div className="search">
        <Icon name="i-search" />
        <input
          type="search"
          placeholder="Search messages"
          autoComplete="off"
          value={msgQuery}
          onChange={(e) => setMsgQuery(e.target.value)}
        />
      </div>

      <div className="list" id="threadList">
        {!auth ? (
          <button className="row row-btn" type="button" onClick={onSignIn}>
            <div className="row-text">
              <strong>Sign in to see your messages</strong>
              <span>Use your adoptmegaservers.fans account</span>
            </div>
          </button>
        ) : empty ? (
          <div className="empty">
            <strong>No messages found</strong>Try a different search.
          </div>
        ) : (
          groups.map((g) => (
            <div key={g.label}>
              <div className="section-label">{g.label}</div>
              {g.items.map((t) => (
                <ThreadRow key={t.id} thread={t} token={auth?.token} onOpen={() => openThread(t.id)} />
              ))}
            </div>
          ))
        )}
      </div>
    </section>
  );
}
