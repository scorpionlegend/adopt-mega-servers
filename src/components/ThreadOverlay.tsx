import { useEffect, useRef, useState } from "react";
import { useApp } from "../state/AppContext";
import { channelIcon, dayLabel, initials, roleLabel, timeLabel } from "../lib/format";
import { Icon } from "./Icon";
import { Avatar } from "./Avatar";
import { Linkified } from "./Linkified";
import { PullIndicator, usePullToRefresh } from "./PullToRefresh";
import { ReactionChips, ReactionPicker } from "./Emoji";
import {
  fetchReactions,
  reactionTarget,
  setReaction,
  type ReactionMap,
  type ReactionSummary,
} from "../lib/api";
import type { Message, Role, Thread } from "../lib/types";

function commandEmoji(command: string): string {
  if (command === "open") return "\u{1F49A}";
  if (command === "close") return "\u{2764}\u{FE0F}";
  return "\u{1F504}";
}

function PostCard({
  post,
  token,
  thread,
  reactions,
  onReact,
  onOpen,
}: {
  post: Message;
  token?: string | null;
  thread?: string | null;
  reactions: ReactionSummary[];
  onReact: (reaction: ReactionSummary) => void;
  onOpen: () => void;
}) {
  return (
    <div
      className="post-card"
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen();
        }
      }}
    >
      <div className="post-title">{post.title || post.text || "(untitled post)"}</div>
      {post.tags && post.tags.length > 0 && (
        <div className="post-tags">
          {post.tags.map((t, i) => (
            <span className="post-tag" key={i}>
              {t}
            </span>
          ))}
        </div>
      )}
      <div className="post-meta">
        <strong>{post.mine ? "You" : post.author}</strong>
        <time>{timeLabel(post.ts)}</time>
        <span className="post-replies">
          {post.replies || 0} {(post.replies || 0) === 1 ? "reply" : "replies"}
        </span>
      </div>
      {reactions.length > 0 && (
        <div onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
          <ReactionChips
            token={token}
            thread={thread}
            target={reactionTarget("post", post.id)}
            reactions={reactions}
            onToggle={onReact}
          />
        </div>
      )}
    </div>
  );
}

function MessageRow({
  msg,
  token,
  thread,
  onLongPress,
  reactions,
  onToggleReaction,
  onAddReaction,
  pickerOpen,
  onTogglePicker,
}: {
  msg: Message;
  token?: string | null;
  thread?: string | null;
  onLongPress: (id: string) => void;
  reactions?: ReactionSummary[];
  onToggleReaction: (id: string, reaction: ReactionSummary) => void;
  onAddReaction: (id: string, emoji: string) => void;
  pickerOpen: boolean;
  onTogglePicker: () => void;
}) {
  const pressable = msg.mine && !msg.announcement;
  const timer = useRef<number | null>(null);
  const [pressing, setPressing] = useState(false);

  const cancel = () => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
    setPressing(false);
  };

  useEffect(() => cancel, []);

  const role = String(msg.role || "USER").toUpperCase();

  return (
    <div
      className={
        "msg" + (msg.mine && !msg.announcement ? " mine" : "") + (pressing ? " is-pressing" : "")
      }
      data-msg-id={pressable ? msg.id : undefined}
      onTouchStart={(e) => {
        if (!pressable || e.touches.length !== 1) return;
        setPressing(true);
        timer.current = window.setTimeout(() => {
          cancel();
          onLongPress(msg.id);
        }, 480);
      }}
      onTouchEnd={cancel}
      onTouchCancel={cancel}
      onTouchMove={cancel}
      onContextMenu={(e) => {
        if (!pressable) return;
        e.preventDefault();
        onLongPress(msg.id);
      }}
    >
      {msg.announcement ? (
        <div className="avatar announce">
          <img src="icons/logo-heart-paw.png" alt="" />
        </div>
      ) : (
        <Avatar
          userId={msg.userId}
          avatarVersion={msg.avatarVersion}
          name={msg.author}
          role={role as Role}
          token={token}
        />
      )}

      <div className="msg-main">
        <div className="msg-author">
          <strong className={msg.announcement ? "is-announce" : undefined}>
            {msg.announcement ? "Adopt Me Mega Servers" : msg.mine ? "You" : msg.author}
          </strong>
          {msg.announcement ? (
            <span className="role-badge app" title={"Command by " + msg.author}>
              APP
            </span>
          ) : (
            <span className={"role-badge " + role.toLowerCase()}>{roleLabel(role)}</span>
          )}
          <time>{timeLabel(msg.ts)}</time>
          <button
            className="react-btn"
            type="button"
            aria-label="Add reaction"
            aria-expanded={pickerOpen}
            onClick={onTogglePicker}
          >
            <Icon name="i-plus" />
          </button>
        </div>
        <div className="bubble">
          {msg.announcement && (
            <span className="cmd-emoji" aria-hidden="true">
              {commandEmoji(msg.command || "")}
            </span>
          )}
          <Linkified text={msg.text} token={token} />
        </div>
        <ReactionChips
          token={token}
          thread={thread}
          target={reactionTarget("message", msg.id)}
          reactions={reactions || []}
          onToggle={(reaction) => onToggleReaction(msg.id, reaction)}
        />
        {pickerOpen && token ? (
          <ReactionPicker
            token={token}
            onPick={(emoji) => onAddReaction(msg.id, emoji)}
            onClose={onTogglePicker}
          />
        ) : null}
      </div>
    </div>
  );
}

export function ThreadOverlay({ onLongPress }: { onLongPress: (id: string) => void }) {
  const {
    activeThread,
    auth,
    closeThread,
    refreshThread,
    threadUpdatedAt,
    openPost,
    openNewPost,
    sendMessage,
    typing,
    notifyTyping,
  } = useApp();
  const [draft, setDraft] = useState("");
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const pull = usePullToRefresh<HTMLDivElement>(() => refreshThread(false));

  const [reactions, setReactions] = useState<ReactionMap>({});
  const [reactFor, setReactFor] = useState<string | null>(null);

  const threadRemoteId = activeThread?.remoteId || null;
  const messageIds = (activeThread?.messages || [])
    .filter((m) => !m.announcement)
    .map((m) => reactionTarget("message", m.id))
    .join(",");

  useEffect(() => {
    setReactions({});
    setReactFor(null);
  }, [threadRemoteId]);

  useEffect(() => {
    const token = auth?.token;
    if (!token || !threadRemoteId || !messageIds) return;
    let alive = true;
    const ids = messageIds.split(",");
    const tick = () => {
      void fetchReactions(token, threadRemoteId, ids).then((map) => {
        if (alive) setReactions(map);
      });
    };
    tick();
    const iv = window.setInterval(tick, 5000);
    return () => {
      alive = false;
      window.clearInterval(iv);
    };
  }, [auth?.token, threadRemoteId, messageIds]);

  const react = (target: string, emoji: string, active: boolean) => {
    const token = auth?.token;
    if (!token || !threadRemoteId) return;
    setReactFor(null);
    void setReaction(token, threadRemoteId, target, emoji, active).then((map) => {
      if (map) setReactions((prev) => ({ ...prev, ...map }));
    });
  };

  const toggleReaction = (id: string, reaction: ReactionSummary) => {
    react(reactionTarget("message", id), reaction.emoji, !reaction.mine);
  };

  const open = !!activeThread;
  const isForum = activeThread?.chanKind === "FORUM";

  useEffect(() => {
    if (!open) {
      setDraft("");
      return;
    }
    const id = window.setTimeout(() => {
      if (!isForum) inputRef.current?.focus();
    }, 280);
    return () => window.clearTimeout(id);
  }, [open, isForum, activeThread?.id]);

  useEffect(() => {
    const el = bodyRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [activeThread?.messages.length, activeThread?.id]);

  if (!activeThread) {
    return (
      <section className="thread" id="thread" aria-hidden="true">
        <header className="thread-head">
          <button className="icon-btn" aria-label="Back">
            <Icon name="i-back" />
          </button>
        </header>
        <div className="thread-empty">
          <div className="thread-empty-inner">
            <Icon name="i-forum" />
            <strong>Select a conversation</strong>
            <span>Choose a channel, Team Chat or direct message to get started.</span>
          </div>
        </div>
      </section>
    );
  }

  const t: Thread = activeThread;
  const isChannel = t.kind === "channel";

  return (
    <section
      className={"thread" + (open ? " is-open" : "")}
      id="thread"
      aria-hidden={!open}
    >
      <header className="thread-head">
        <button className="icon-btn" id="threadBack" aria-label="Back" onClick={closeThread}>
          <Icon name="i-back" />
        </button>
        <div className="thread-title">
          <strong id="threadName">{(isChannel ? "#" : "") + t.name}</strong>
          <span id="threadSub">{t.sub}</span>
        </div>
        <div className={"avatar avatar-sm" + (isChannel ? " hash" : "")}>
          {isChannel ? <Icon name={channelIcon(t.chanKind)} /> : initials(t.name)}
        </div>
        {isForum && (
          <button className="icon-btn" id="newPostBtn" aria-label="New post" type="button" onClick={openNewPost}>
            <Icon name="i-plus" />
          </button>
        )}
      </header>

      {threadUpdatedAt != null && (
        <span className="thread-updated">Updated {timeLabel(threadUpdatedAt)}</span>
      )}

      <div className="thread-scroll">
        <div className="thread-body" id="threadBody" ref={(el) => {
          bodyRef.current = el;
          (pull.ref as React.MutableRefObject<HTMLDivElement | null>).current = el;
        }}>
          <PullIndicator dist={pull.dist} busy={pull.busy} label={pull.label} />

          {t.messages.length === 0 ? (
            <div className="empty">
              {isForum ? (
                <>
                  <strong>No posts yet</strong>Start the first post in this forum.
                </>
              ) : (
                <>
                  <strong>No messages yet</strong>Say hello to start the conversation.
                </>
              )}
            </div>
          ) : isForum ? (
            t.messages.map((p) => (
              <PostCard
                key={p.id}
                post={p}
                token={auth?.token}
                thread={threadRemoteId}
                reactions={reactions[reactionTarget("post", p.id)] || []}
                onReact={(reaction) =>
                  react(reactionTarget("post", p.id), reaction.emoji, !reaction.mine)
                }
                onOpen={() => openPost(p.id)}
              />
            ))
          ) : (
            t.messages.map((m, i) => {
              const day = dayLabel(m.ts);
              const prev = i > 0 ? dayLabel(t.messages[i - 1].ts) : null;
              return (
                <div key={m.id} style={{ display: "contents" }}>
                  {day !== prev && <div className="divider">{day}</div>}
                  <MessageRow
                    msg={m}
                    token={auth?.token}
                    thread={threadRemoteId}
                    onLongPress={onLongPress}
                    reactions={reactions[reactionTarget("message", m.id)]}
                    onToggleReaction={toggleReaction}
                    onAddReaction={(id, emoji) =>
                      react(reactionTarget("message", id), emoji, true)
                    }
                    pickerOpen={reactFor === m.id}
                    onTogglePicker={() => setReactFor((cur) => (cur === m.id ? null : m.id))}
                  />
                </div>
              );
            })
          )}
        </div>
      </div>

      {!isForum && (
        <>
          {typing.length > 0 ? (
            <p className="typing-line" id="typingLine">
              {typing.length === 1
                ? typing[0] + " is typing…"
                : typing.slice(0, 2).join(", ") +
                  (typing.length > 2 ? " and others are typing…" : " are typing…")}
            </p>
          ) : null}
          <form
            className="composer"
            id="composer"
            onSubmit={(e) => {
              e.preventDefault();
              const text = draft.trim();
              if (!text) return;
              setDraft("");
              void sendMessage(text);
            }}
          >
            <input
              ref={inputRef}
              type="text"
              placeholder="Message"
              autoComplete="off"
              enterKeyHint="send"
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                if (e.target.value) notifyTyping();
              }}
            />
            <button className="send-btn" type="submit" aria-label="Send">
              <Icon name="i-send" />
            </button>
          </form>
        </>
      )}
    </section>
  );
}
