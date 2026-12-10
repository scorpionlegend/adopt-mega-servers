import { useMemo } from "react";
import { useApp } from "../state/AppContext";
import { Icon } from "./Icon";
import { PullIndicator, usePullToRefresh } from "./PullToRefresh";
import type { Server } from "../lib/types";

function copyText(text: string, okMsg: string, toast: (m: string) => void) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(
      () => toast(okMsg),
      () => toast("Copy failed"),
    );
    return;
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand("copy");
    toast(okMsg);
  } catch {
    toast("Copy failed");
  }
  document.body.removeChild(ta);
}

function ServerCard({ server }: { server: Server }) {
  const { toast } = useApp();
  const online = server.status === "ONLINE";
  const hasLink = !!server.robloxLink && server.robloxLink !== "#";

  return (
    <article className={"server-card" + (online ? " is-online" : "")}>
      <div className="card-top">
        <div className="num">#{server.serverNumber}</div>
        <span className={"status " + (online ? "online" : "offline")}>
          <span className={"dot " + (online ? "dot-online" : "dot-offline")} />
          {online ? "Online" : "Offline"}
        </span>
      </div>

      <div className="host">
        <Icon name="i-user" />
        <span>Host&nbsp;</span>
        <strong>{server.host && server.host.name ? server.host.name : "Unassigned"}</strong>
      </div>

      <p className={"desc" + (server.description ? "" : " is-empty")}>
        {server.description || "No description yet."}
      </p>

      <div className="card-actions">
        {online && hasLink ? (
          <button
            className="btn btn-primary"
            onClick={() => window.open(server.robloxLink as string, "_blank", "noopener")}
          >
            Join Server
          </button>
        ) : (
          <button className="btn btn-primary" disabled>
            {online && !hasLink ? "Link Coming Soon" : "Server Offline"}
          </button>
        )}
        <button
          className="btn btn-ghost"
          aria-label="Copy server link"
          onClick={() => {
            if (!hasLink) {
              toast("No link yet");
              return;
            }
            copyText(server.robloxLink as string, "Server link copied", toast);
          }}
        >
          <Icon name="i-copy" />
        </button>
      </div>
    </article>
  );
}

export function ServersView() {
  const {
    servers,
    serversSummary,
    snapshotNote,
    serversOffline,
    serversBusy,
    filter,
    setFilter,
    query,
    setQuery,
    loadServers,
    refreshView,
    toast,
  } = useApp();

  const pull = usePullToRefresh<HTMLElement>(() => refreshView("servers"));

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    return servers.filter((s) => {
      const online = s.status === "ONLINE";
      if (filter === "online" && !online) return false;
      if (filter === "offline" && online) return false;
      if (!q) return true;
      return (
        String(s.serverNumber).indexOf(q) !== -1 ||
        (s.host && s.host.name ? s.host.name.toLowerCase() : "").indexOf(q) !== -1 ||
        (s.description || "").toLowerCase().indexOf(q) !== -1
      );
    });
  }, [servers, filter, query]);

  const chips: { key: "all" | "online" | "offline"; label: string; dot?: string }[] = [
    { key: "all", label: "All" },
    { key: "online", label: "Online", dot: "dot-online" },
    { key: "offline", label: "Offline", dot: "dot-offline" },
  ];

  return (
    <section
      className="view is-active"
      data-view="servers"
      aria-label="Servers"
      ref={pull.ref as React.RefObject<HTMLElement>}
    >
      <PullIndicator dist={pull.dist} busy={pull.busy} label={pull.label} />

      <header className="app-head">
        <div className="brand">
          <img src="assets/icon.png" alt="" className="brand-mark" />
          <div className="brand-text">
            <h1>Adopt Me Mega Servers</h1>
            <p>{serversSummary}</p>
          </div>
        </div>
        <button
          className={"icon-btn" + (serversBusy ? " is-busy" : "")}
          aria-label="Refresh servers"
          onClick={() => {
            void loadServers().then(() => toast("Servers refreshed"));
          }}
        >
          <Icon name="i-refresh" />
        </button>
      </header>

      <div className="search">
        <Icon name="i-search" />
        <input
          type="search"
          placeholder="Search server or host"
          autoComplete="off"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      <div className="chips" role="tablist" aria-label="Filter servers">
        {chips.map((c) => {
          const on = filter === c.key;
          return (
            <button
              key={c.key}
              className={"chip" + (on ? " is-on" : "")}
              data-filter={c.key}
              role="tab"
              aria-selected={on}
              onClick={() => setFilter(c.key)}
            >
              {c.dot && <span className={"dot " + c.dot} />}
              {c.label}
            </button>
          );
        })}
      </div>

      <div className="list">
        {serversOffline ? (
          <div className="empty">
            <strong>Could not load servers</strong>Check your connection and pull to refresh.
          </div>
        ) : items.length === 0 ? (
          <div className="empty">
            <strong>No servers found</strong>Try a different search or filter.
          </div>
        ) : (
          items.map((s) => <ServerCard key={s.id} server={s} />)
        )}
      </div>

      <p className="snapshot">{snapshotNote}</p>
    </section>
  );
}
