import { useEffect, useRef, useState } from "react";
import { useApp } from "../state/AppContext";
import { timeLabel } from "../lib/format";
import { Icon } from "./Icon";
import { Linkified } from "./Linkified";
import { ReactionChips, ReactionPicker } from "./Emoji";
import {
  fetchReactions,
  reactionTarget,
  setReaction,
  type ReactionMap,
  type ReactionSummary,
} from "../lib/api";

export function PostOverlay() {
  const { activePost, activeThread, auth, postDetail, closePost, sendReply } = useApp();
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [reactions, setReactions] = useState<ReactionMap>({});
  const [pickerFor, setPickerFor] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const open = !!activePost;

  const token = auth?.token || null;
  const thread = activeThread?.remoteId || null;
  const postId = postDetail.data?.id || null;
  const replyIds = (postDetail.data?.replies || []).map((r) => r.id);
  const targets = postId
    ? [reactionTarget("post", postId), ...replyIds.map((id) => reactionTarget("reply", id))]
    : [];
  const signature = targets.join(",");

  useEffect(() => {
    if (!open) {
      setDraft("");
      setBusy(false);
    }
  }, [open]);

  useEffect(() => {
    setReactions({});
    setPickerFor(null);
  }, [activePost]);

  useEffect(() => {
    if (!token || !thread || !signature) return;
    let alive = true;
    const ids = signature.split(",");
    const tick = () => {
      void fetchReactions(token, thread, ids).then((map) => {
        if (alive) setReactions(map);
      });
    };
    tick();
    const iv = window.setInterval(tick, 5000);
    return () => {
      alive = false;
      window.clearInterval(iv);
    };
  }, [token, thread, signature]);

  const change = (target: string, emoji: string, active: boolean) => {
    if (!token || !thread) return;
    setPickerFor(null);
    void setReaction(token, thread, target, emoji, active).then((map) => {
      if (map) setReactions((prev) => ({ ...prev, ...map }));
    });
  };

  const chips = (target: string) => (
    <ReactionChips
      token={token}
      thread={thread}
      target={target}
      reactions={reactions[target] || []}
      onToggle={(reaction: ReactionSummary) => change(target, reaction.emoji, !reaction.mine)}
    />
  );

  const picker = (target: string) =>
    pickerFor === target && token ? (
      <ReactionPicker
        token={token}
        onPick={(emoji) => change(target, emoji, true)}
        onClose={() => setPickerFor(null)}
      />
    ) : null;

  const reactButton = (target: string) => (
    <button
      className="react-btn"
      type="button"
      aria-label="Add reaction"
      aria-expanded={pickerFor === target}
      onClick={() => setPickerFor((cur) => (cur === target ? null : target))}
    >
      <Icon name="i-plus" />
    </button>
  );

  return (
    <section className={"thread" + (open ? " is-open" : "")} id="post" aria-hidden={!open}>
      <header className="thread-head">
        <button className="icon-btn" id="postBack" aria-label="Back" type="button" onClick={closePost}>
          <Icon name="i-back" />
        </button>
        <div className="thread-title">
          <strong id="postTitle">{postDetail.title}</strong>
          <span id="postSub">{postDetail.sub}</span>
        </div>
        <div className="avatar avatar-sm hash" id="postAvatar">
          <Icon name="i-forum" />
        </div>
      </header>

      <div className="thread-scroll" id="postScroll">
        <div className="thread-body" id="postBody">
          {postDetail.loading ? (
            <div className="empty">
              <strong>Loading</strong>Fetching this post.
            </div>
          ) : postDetail.error ? (
            <div className="empty">
              <strong>Could not load</strong>
              {postDetail.error}
            </div>
          ) : postDetail.data ? (
            <div className="post-detail">
              <div className="post-detail-title">{postDetail.data.title}</div>

              {postDetail.data.tags.length > 0 && (
                <div className="post-tags">
                  {postDetail.data.tags.map((t, i) => (
                    <span className="post-tag" key={i}>
                      {t}
                    </span>
                  ))}
                </div>
              )}

              <div className="post-meta">
                <strong>{postDetail.data.author}</strong>
                <time>{timeLabel(postDetail.data.ts)}</time>
                {reactButton(reactionTarget("post", postDetail.data.id))}
              </div>

              {postDetail.data.body && (
                <div className="post-detail-body">
                  <Linkified text={postDetail.data.body} token={token} />
                </div>
              )}

              {chips(reactionTarget("post", postDetail.data.id))}
              {picker(reactionTarget("post", postDetail.data.id))}

              {postDetail.data.replies.length > 0 && (
                <>
                  <div className="divider">
                    {postDetail.data.replies.length === 1
                      ? "1 reply"
                      : postDetail.data.replies.length + " replies"}
                  </div>
                  {postDetail.data.replies.map((r) => (
                    <div className="post-reply" key={r.id}>
                      <div className="post-reply-head">
                        <strong>{r.author}</strong>
                        <time>{timeLabel(r.ts)}</time>
                        {reactButton(reactionTarget("reply", r.id))}
                      </div>
                      <div className="post-reply-body">
                        <Linkified text={r.text} token={token} />
                      </div>
                      {chips(reactionTarget("reply", r.id))}
                      {picker(reactionTarget("reply", r.id))}
                    </div>
                  ))}
                </>
              )}
            </div>
          ) : null}
        </div>
      </div>

      <form
        className="composer"
        id="postComposer"
        onSubmit={(e) => {
          e.preventDefault();
          const text = draft.trim();
          if (!text || busy) return;
          setBusy(true);
          void sendReply(text).then(() => {
            setBusy(false);
            setDraft("");
            inputRef.current?.focus();
          });
        }}
      >
        <input
          ref={inputRef}
          id="postInput"
          type="text"
          placeholder="Reply to this post"
          autoComplete="off"
          enterKeyHint="send"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button className="send-btn" type="submit" aria-label="Send reply" disabled={busy}>
          <Icon name="i-send" />
        </button>
      </form>
    </section>
  );
}
