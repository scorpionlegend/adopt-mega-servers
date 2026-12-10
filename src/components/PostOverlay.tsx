import { useEffect, useRef, useState } from "react";
import { useApp } from "../state/AppContext";
import { timeLabel } from "../lib/format";
import { Icon } from "./Icon";
import { Linkified } from "./Linkified";

export function PostOverlay() {
  const { activePost, postDetail, closePost, sendReply } = useApp();
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const open = !!activePost;

  useEffect(() => {
    if (!open) {
      setDraft("");
      setBusy(false);
    }
  }, [open]);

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
              </div>

              {postDetail.data.body && (
                <div className="post-detail-body">
                  <Linkified text={postDetail.data.body} />
                </div>
              )}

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
                      </div>
                      <div className="post-reply-body">
                        <Linkified text={r.text} />
                      </div>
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
