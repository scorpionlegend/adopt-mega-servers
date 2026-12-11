import { useEffect, useState } from "react";
import { emojiImageUrl, fetchEmojis, type CustomEmoji } from "../lib/api";

export const REGULAR_EMOJIS = [
  "\u{1F44D}", "\u{1F44E}", "\u{2764}\u{FE0F}", "\u{1F602}", "\u{1F62E}", "\u{1F622}",
  "\u{1F525}", "\u{1F389}", "\u{1F4AF}", "\u{1F440}", "\u{2705}", "\u{274C}",
  "\u{1F64F}", "\u{1F60D}", "\u{1F914}", "\u{1F4AA}", "\u{2B50}", "\u{1F680}",
];

export function CustomEmojiImg({
  id,
  name,
  token,
  size = 20,
}: {
  id: string;
  name: string;
  token: string;
  size?: number;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) return <span title={":" + name + ":"}>{":" + name + ":"}</span>;
  return (
    <img
      className="custom-emoji"
      src={emojiImageUrl(id, token)}
      alt={":" + name + ":"}
      title={":" + name + ":"}
      width={size}
      height={size}
      onError={() => setFailed(true)}
    />
  );
}

export function EmojiPicker({
  token,
  onPick,
  onClose,
}: {
  token: string;
  onPick: (emoji: string) => void;
  onClose: () => void;
}) {
  const [custom, setCustom] = useState<CustomEmoji[]>([]);
  const [query, setQuery] = useState("");

  useEffect(() => {
    let alive = true;
    void fetchEmojis(token).then((list) => {
      if (alive) setCustom(list);
    });
    return () => {
      alive = false;
    };
  }, [token]);

  const shown = custom.filter((e) => e.name.toLowerCase().includes(query.toLowerCase()));

  return (
    <div className="emoji-picker" role="dialog" aria-label="Pick an emoji">
      <div className="emoji-picker-head">
        <input
          type="search"
          placeholder="Search emojis"
          value={query}
          autoComplete="off"
          onChange={(e) => setQuery(e.target.value)}
        />
        <button className="icon-btn" type="button" aria-label="Close" onClick={onClose}>
          &times;
        </button>
      </div>
      <div className="emoji-grid">
        {REGULAR_EMOJIS.map((e) => (
          <button
            key={e}
            type="button"
            className="emoji-cell"
            aria-label={e}
            onClick={() => onPick(e)}
          >
            {e}
          </button>
        ))}
      </div>
      {shown.length > 0 && (
        <>
          <div className="emoji-picker-sub">Community emojis</div>
          <div className="emoji-grid">
            {shown.map((e) => (
              <button
                key={e.id}
                type="button"
                className="emoji-cell"
                aria-label={":" + e.name + ":"}
                onClick={() => onPick(":" + e.name + ":")}
              >
                <CustomEmojiImg id={e.id} name={e.name} token={token} size={22} />
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export function ReactionChips({
  reactions,
  onToggle,
}: {
  reactions: { emoji: string; count: number; mine: boolean }[];
  onToggle: (emoji: string) => void;
}) {
  if (!reactions.length) return null;
  return (
    <div className="reaction-row">
      {reactions.map((r) => (
        <button
          key={r.emoji}
          type="button"
          className={"reaction-chip" + (r.mine ? " is-mine" : "")}
          aria-pressed={r.mine}
          onClick={() => onToggle(r.emoji)}
        >
          <span className="reaction-emoji">{r.emoji}</span>
          <span className="reaction-count">{r.count}</span>
        </button>
      ))}
    </div>
  );
}
