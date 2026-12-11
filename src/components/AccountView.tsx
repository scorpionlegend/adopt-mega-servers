import { useMemo, useState } from "react";
import { useApp } from "../state/AppContext";
import { Icon } from "./Icon";
import { apiBase } from "../lib/api";
import { PullIndicator, usePullToRefresh } from "./PullToRefresh";
import { AccountSection, ServerDashboardSection } from "./AccountSections";
import { AddEmojiSection, CommunityEmojisSection, EmojiPermissionsSection } from "./EmojiSections";
import type { PrefKey } from "../lib/types";

function Switch({
  checked,
  disabled,
  label,
  onClick,
}: {
  checked: boolean;
  disabled?: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      className="switch"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      <span />
    </button>
  );
}

export function AccountView({ onSignIn }: { onSignIn: () => void }) {
  const {
    servers,
    auth,
    account,
    logout,
    alerts,
    toggleAlerts,
    prefs,
    togglePref,
    testNotification,
    canInstall,
    installApp,
    refreshView,
    toast,
  } = useApp();

  const pull = usePullToRefresh<HTMLElement>(() => refreshView("account"));
  const [settingsOpen, setSettingsOpen] = useState(false);

  const stats = useMemo(() => {
    const online = servers.filter((s) => s.status === "ONLINE").length;
    const hosts: Record<string, 1> = {};
    servers.forEach((s) => {
      if (s.host && s.host.name) hosts[s.host.name] = 1;
    });
    return { online, total: servers.length, hosts: Object.keys(hosts).length };
  }, [servers]);

  const prefRows: { key: PrefKey; title: string; sub: string }[] = [
    { key: "open", title: "Server opens", sub: "When a host opens a server" },
    { key: "close", title: "Server closes", sub: "When a host closes a server" },
    { key: "refresh", title: "Server refreshed", sub: "When a host posts a new link" },
    { key: "dm", title: "Direct messages", sub: "When someone messages you" },
  ];

  return (
    <section
      className="view is-active"
      data-view="account"
      aria-label="Account"
      ref={pull.ref as React.RefObject<HTMLElement>}
    >
      <PullIndicator dist={pull.dist} busy={pull.busy} label={pull.label} />

      <header className="app-head">
        <div className="brand">
          <div className="brand-text">
            <h1>Account</h1>
            <p>Profile and app settings</p>
          </div>
        </div>
        <button
          className="icon-btn"
          id="settingsBtn"
          type="button"
          aria-label="Settings"
          aria-expanded={settingsOpen}
          onClick={() => setSettingsOpen(true)}
        >
          <Icon name="i-cog" />
        </button>
      </header>

      <div className="profile-card">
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
        <div className="profile-text">
          <strong>{account ? account.name : auth ? auth.email.split("@")[0] : "Guest"}</strong>
          <span>{account ? account.email : auth ? auth.email : "Not signed in"}</span>
        </div>
        <button
          className="btn btn-primary btn-sm"
          id="profileBtn"
          type="button"
          onClick={() => {
            if (auth) {
              void logout().then(() => toast("Signed out"));
            } else {
              onSignIn();
            }
          }}
        >
          {auth ? "Sign out" : "Sign in"}
        </button>
      </div>

      <div className="stat-row">
        <div className="stat">
          <strong>{stats.online}</strong>
          <span>Online now</span>
        </div>
        <div className="stat">
          <strong>{stats.total}</strong>
          <span>Servers</span>
        </div>
        <div className="stat">
          <strong>{stats.hosts}</strong>
          <span>Hosts</span>
        </div>
      </div>

      <AccountSection />
      <ServerDashboardSection />

      <section
        className={"thread" + (settingsOpen ? " is-open" : "")}
        id="settings"
        aria-hidden={!settingsOpen}
      >
        <header className="thread-head">
          <button
            className="icon-btn"
            id="settingsClose"
            type="button"
            aria-label="Close"
            onClick={() => setSettingsOpen(false)}
          >
            <Icon name="i-close" />
          </button>
          <div className="thread-title">
            <strong>Settings</strong>
            <span>Alerts, emojis and app preferences</span>
          </div>
        </header>
        <div className="thread-scroll">
          <div className="thread-body">
      <div className="group">
        <div className="row">
          <span className="row-ico">
            <Icon name="i-bell" />
          </span>
          <div className="row-text">
            <strong>Server alerts</strong>
            <span>Notify me when a server opens</span>
          </div>
          <Switch checked={alerts} label="Server alerts" onClick={() => void toggleAlerts()} />
        </div>

        {prefRows.map((r) => (
          <div className="row row-sub" key={r.key}>
            <div className="row-text">
              <strong>{r.title}</strong>
              <span>{r.sub}</span>
            </div>
            <Switch
              checked={prefs[r.key]}
              disabled={!alerts}
              label={r.title}
              onClick={() => togglePref(r.key)}
            />
          </div>
        ))}

        <button className="row row-btn" type="button" onClick={() => void testNotification()}>
          <span className="row-ico">
            <Icon name="i-bell" />
          </span>
          <div className="row-text">
            <strong>Send test notification</strong>
            <span>Check alerts reach this device</span>
          </div>
          <Icon name="i-chevron" className="row-chev" />
        </button>

        <a className="row" href="https://adoptmegaservers.fans" target="_blank" rel="noopener">
          <span className="row-ico">
            <Icon name="i-globe" />
          </span>
          <div className="row-text">
            <strong>Website</strong>
            <span>adoptmegaservers.fans</span>
          </div>
          <Icon name="i-chevron" className="row-chev" />
        </a>

        <a className="row" href="https://discord.gg/zR2vMp2ryf" target="_blank" rel="noopener">
          <span className="row-ico">
            <Icon name="i-discord" />
          </span>
          <div className="row-text">
            <strong>Discord</strong>
            <span>Join the community</span>
          </div>
          <Icon name="i-chevron" className="row-chev" />
        </a>

        <a
          className="row"
          href="https://adoptmegaservers.fans/privacy"
          target="_blank"
          rel="noopener"
        >
          <span className="row-ico">
            <Icon name="i-shield" />
          </span>
          <div className="row-text">
            <strong>Privacy Policy</strong>
            <span>How your data is handled</span>
          </div>
          <Icon name="i-chevron" className="row-chev" />
        </a>

        <a
          className="row"
          href="https://adoptmegaservers.fans/support"
          target="_blank"
          rel="noopener"
        >
          <span className="row-ico">
            <Icon name="i-external" />
          </span>
          <div className="row-text">
            <strong>Support &amp; FAQ</strong>
            <span>Get help with servers</span>
          </div>
          <Icon name="i-chevron" className="row-chev" />
        </a>
      </div>

      {auth ? (
        <>
          <div className="settings-head">Custom emojis</div>
          <CommunityEmojisSection />
          <EmojiPermissionsSection />
          <AddEmojiSection />
        </>
      ) : null}
          </div>
        </div>
      </section>

      {canInstall && (
        <div className="group">
          <button className="row row-btn" type="button" onClick={installApp}>
            <span className="row-ico">
              <Icon name="i-plus" />
            </span>
            <div className="row-text">
              <strong>Add to Home Screen</strong>
              <span>Install the app on this device</span>
            </div>
            <Icon name="i-chevron" className="row-chev" />
          </button>
        </div>
      )}

      <p className="about">
        Adopt Me Mega Servers · APP
        <br />
        Version 1.0.0
      </p>
    </section>
  );
}
