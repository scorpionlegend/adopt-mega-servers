import { useApp, type TabName } from "../state/AppContext";
import { Icon } from "./Icon";

const TABS: { name: TabName; icon: string; label: string }[] = [
  { name: "servers", icon: "i-server", label: "Servers" },
  { name: "messages", icon: "i-chat", label: "Messages" },
  { name: "account", icon: "i-user", label: "Account" },
];

export function TabBar() {
  const { tab, setTab, unreadTotal } = useApp();
  return (
    <nav className="tabbar" role="tablist" aria-label="Main">
      {TABS.map((t) => {
        const on = tab === t.name;
        return (
          <button
            key={t.name}
            className={"tab" + (on ? " is-active" : "")}
            data-tab={t.name}
            role="tab"
            aria-selected={on}
            onClick={() => setTab(t.name)}
          >
            <Icon name={t.icon} />
            <span>{t.label}</span>
            {t.name === "messages" && unreadTotal > 0 && (
              <em className="tab-badge">{unreadTotal > 9 ? "9+" : String(unreadTotal)}</em>
            )}
          </button>
        );
      })}
    </nav>
  );
}
