import { useState } from "react";
import { AppProvider } from "./state/AppContext";
import { ServersView } from "./components/ServersView";
import { MessagesView } from "./components/MessagesView";
import { AccountView } from "./components/AccountView";
import { TabBar } from "./components/TabBar";
import { ThreadOverlay } from "./components/ThreadOverlay";
import { PostOverlay } from "./components/PostOverlay";
import { NewPostOverlay } from "./components/NewPostOverlay";
import { LoginOverlay } from "./components/LoginOverlay";
import { MessageSheet } from "./components/MessageSheet";
import { Toast } from "./components/Toast";
import { useApp } from "./state/AppContext";

function Shell() {
  const { tab, closeThread } = useApp();
  const [loginOpen, setLoginOpen] = useState(false);
  const [sheetMsgId, setSheetMsgId] = useState<string | null>(null);

  return (
    <div className="phone" data-tab={tab}>
      <main className="views" id="views">
        {tab === "servers" && <ServersView />}
        {tab === "messages" && <MessagesView onSignIn={() => setLoginOpen(true)} />}
        {tab === "account" && <AccountView onSignIn={() => setLoginOpen(true)} />}
      </main>

      <TabBar />

      <ThreadOverlay onLongPress={(id) => setSheetMsgId(id)} />
      <PostOverlay />
      <NewPostOverlay />
      <LoginOverlay
        open={loginOpen}
        onClose={() => {
          setLoginOpen(false);
          closeThread();
        }}
      />

      <Toast />

      <MessageSheet msgId={sheetMsgId} onClose={() => setSheetMsgId(null)} />
    </div>
  );
}

export default function App() {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  );
}
