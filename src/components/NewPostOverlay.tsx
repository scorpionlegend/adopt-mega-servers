import { useEffect, useRef, useState } from "react";
import { useApp } from "../state/AppContext";
import { Icon } from "./Icon";

export function NewPostOverlay() {
  const { newPostOpen, closeNewPost, submitNewPost, activeThread } = useApp();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [tags, setTags] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const titleRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!newPostOpen) {
      setTitle("");
      setBody("");
      setTags("");
      setError(null);
      setBusy(false);
      return;
    }
    const id = window.setTimeout(() => titleRef.current?.focus(), 280);
    return () => window.clearTimeout(id);
  }, [newPostOpen]);

  return (
    <section
      className={"thread" + (newPostOpen ? " is-open" : "")}
      id="newpost"
      aria-hidden={!newPostOpen}
    >
      <header className="thread-head">
        <button className="icon-btn" id="newPostBack" aria-label="Back" type="button" onClick={closeNewPost}>
          <Icon name="i-back" />
        </button>
        <div className="thread-title">
          <strong id="newPostTitle">New post</strong>
          <span id="newPostSub">{activeThread ? activeThread.name : "Forum"}</span>
        </div>
        <div className="avatar avatar-sm hash">
          <Icon name="i-forum" />
        </div>
      </header>

      <div className="thread-scroll" id="newPostScroll">
        <form
          className="post-form"
          id="newPostForm"
          onSubmit={(e) => {
            e.preventDefault();
            if (busy) return;
            setBusy(true);
            setError(null);
            void submitNewPost({ title, body, tags }).then((err) => {
              setBusy(false);
              if (err) setError(err);
            });
          }}
        >
          <label className="post-field">
            <span>Title</span>
            <input
              ref={titleRef}
              id="newPostTitleInput"
              type="text"
              maxLength={120}
              placeholder="What is your post about?"
              autoComplete="off"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>

          <label className="post-field">
            <span>Body</span>
            <textarea
              id="newPostBodyInput"
              rows={6}
              maxLength={2000}
              placeholder="Add the details"
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          </label>

          <label className="post-field">
            <span>Tags</span>
            <input
              id="newPostTagsInput"
              type="text"
              placeholder="ui, bug (comma separated)"
              autoComplete="off"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
            />
          </label>

          {error && <p className="post-error">{error}</p>}

          <button className="post-submit" type="submit" id="newPostSubmit" disabled={busy}>
            Publish post
          </button>
        </form>
      </div>
    </section>
  );
}
