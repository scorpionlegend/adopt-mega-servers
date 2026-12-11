import { useEffect, useState, type ReactNode } from "react";
import {
  emojiImageUrl,
  fetchEmojis,
  fetchReactionMembers,
  type CustomEmoji,
  type ReactionMember,
  type ReactionSummary,
} from "../lib/api";

export const REGULAR_EMOJIS = [
  "\u{1F44D}", "\u{1F44E}", "\u{2764}\u{FE0F}", "\u{1F602}", "\u{1F62E}", "\u{1F622}",
  "\u{1F525}", "\u{1F389}", "\u{1F4AF}", "\u{1F440}", "\u{2705}", "\u{274C}",
  "\u{1F64F}", "\u{1F60D}", "\u{1F914}", "\u{1F4AA}", "\u{2B50}", "\u{1F680}",
];

// Searchable standard reactions, matching the website's picker.
export const STANDARD_REACTIONS: readonly (readonly [string, string])[] = [
  ["\u{1F600}", "grinning happy smile"], ["\u{1F603}", "smile happy"], ["\u{1F601}", "grin beam"], ["\u{1F602}", "joy laugh tears"], ["\u{1F923}", "rolling laugh"], ["\u{1F970}", "love hearts"], ["\u{1F60D}", "heart eyes"], ["\u{1F60E}", "cool sunglasses"],
  ["\u{1F973}", "party celebrate"], ["\u{1F60A}", "blush smile"], ["\u{1F642}", "slight smile"], ["\u{1F609}", "wink"], ["\u{1F605}", "sweat smile"], ["\u{1F606}", "laughing"], ["\u{1F62D}", "cry sob"], ["\u{1F979}", "holding tears"],
  ["\u{1F97A}", "pleading please"], ["\u{1F622}", "sad cry"], ["\u{1F62E}", "surprised wow"], ["\u{1F631}", "scream shocked"], ["\u{1F92F}", "mind blown"], ["\u{1F914}", "thinking"], ["\u{1F928}", "raised eyebrow"], ["\u{1F9D0}", "monocle"],
  ["\u{1F634}", "sleep"], ["\u{1F62C}", "grimace"], ["\u{1F643}", "upside down"], ["\u{1FAE0}", "melting"], ["\u{1F929}", "star eyes"], ["\u{1F917}", "hug"], ["\u{1FAE1}", "salute"], ["\u{1F92B}", "quiet shush"],
  ["\u{1F44B}", "wave hello"], ["\u{1F44D}", "thumbs up yes"], ["\u{1F44E}", "thumbs down no"], ["\u{1F44F}", "clap applause"], ["\u{1F64C}", "raised hands hooray"], ["\u{1F64F}", "thanks pray please"], ["\u{1F91D}", "handshake deal"], ["\u{1F4AA}", "strong muscle"],
  ["\u{2764}\u{FE0F}", "red heart love"], ["\u{1F9E1}", "orange heart"], ["\u{1F49B}", "yellow heart"], ["\u{1F49A}", "green heart"], ["\u{1F499}", "blue heart"], ["\u{1F49C}", "purple heart"], ["\u{1F495}", "two hearts"], ["\u{1F494}", "broken heart"],
  ["\u{1F525}", "fire lit"], ["\u{1F389}", "party celebration"], ["\u{2728}", "sparkles"], ["\u{2B50}", "star"], ["\u{1F4AF}", "hundred perfect"], ["\u{2705}", "check yes done"], ["\u{274C}", "cross no"], ["\u{2753}", "question"],
  ["\u{1F440}", "eyes look"], ["\u{1F480}", "skull"], ["\u{1F921}", "clown"], ["\u{1F48E}", "diamond gem"], ["\u{1F3C6}", "trophy win"], ["\u{1F3AE}", "game controller"], ["\u{1F381}", "gift present"], ["\u{1F382}", "birthday cake"],
  ["\u{1F436}", "dog puppy"], ["\u{1F431}", "cat kitten"], ["\u{1F409}", "dragon"], ["\u{1F984}", "unicorn"], ["\u{1F43E}", "paw pets"], ["\u{1F98A}", "fox"], ["\u{1F438}", "frog"], ["\u{1F427}", "penguin"],
  ["\u{1F422}", "turtle"], ["\u{1F98B}", "butterfly"], ["\u{1F41D}", "bee"], ["\u{1F987}", "bat"], ["\u{1F43C}", "panda"], ["\u{1F430}", "rabbit bunny"], ["\u{1F384}", "christmas tree"], ["\u{1F383}", "halloween pumpkin"],
];

const CUSTOM_TOKEN_RE = /<:([a-z0-9_]{2,32}):([a-z0-9-]{1,64})>/g;
const LEGACY_TOKEN_RE = /:([a-z0-9_]{2,32}):/g;

export function customEmojiToken(emoji: Pick<CustomEmoji, "id" | "name">): string {
  return "<:" + emoji.name + ":" + emoji.id + ">";
}

/* One shared library fetch for every picker, chip and message body. */
let libraryCache: CustomEmoji[] | null = null;
let libraryRequest: Promise<CustomEmoji[]> | null = null;
const libraryListeners = new Set<(list: CustomEmoji[]) => void>();

function loadLibrary(token: string): Promise<CustomEmoji[]> {
  if (libraryCache) return Promise.resolve(libraryCache);
  if (!libraryRequest) {
    libraryRequest = fetchEmojis(token).then((list) => {
      libraryCache = list;
      libraryRequest = null;
      libraryListeners.forEach((fn) => fn(list));
      return list;
    });
  }
  return libraryRequest;
}

// Seeds the shared cache so a new or removed emoji shows up in every picker.
export function primeEmojiLibrary(list: CustomEmoji[]) {
  libraryCache = list;
  libraryListeners.forEach((fn) => fn(list));
}

export function useEmojiLibrary(token?: string | null): CustomEmoji[] {
  const [list, setList] = useState<CustomEmoji[]>(libraryCache || []);
  useEffect(() => {
    if (!token) return;
    let alive = true;
    libraryListeners.add(setList);
    void loadLibrary(token).then((next) => {
      if (alive) setList(next);
    });
    return () => {
      alive = false;
      libraryListeners.delete(setList);
    };
  }, [token]);
  return list;
}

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

// Renders <:name:id> tokens (and legacy :name: tokens) as the uploaded images.
export function EmojiText({
  text,
  token,
  size = 20,
}: {
  text: string;
  token?: string | null;
  size?: number;
}) {
  const library = useEmojiLibrary(token);
  if (!token || !text) return <>{text}</>;
  const nodes: ReactNode[] = [];
  const re = new RegExp(CUSTOM_TOKEN_RE.source + "|" + LEGACY_TOKEN_RE.source, "g");
  let last = 0;
  let key = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    const name = match[1] || match[3];
    const id = match[2];
    const emoji = library.find((item) => (id ? item.id === id : item.name === name));
    nodes.push(
      emoji ? (
        <CustomEmojiImg key={key++} id={emoji.id} name={emoji.name} token={token} size={size} />
      ) : (
        <span key={key++} title="Custom emoji unavailable">
          :{name}:
        </span>
      ),
    );
    last = match.index + match[0].length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return <>{nodes}</>;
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
  const custom = useEmojiLibrary(token);
  const [query, setQuery] = useState("");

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
                onClick={() => onPick(customEmojiToken(e))}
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

function nativeEmoji(query: string): string | null {
  const value = query.trim();
  if (!value || /\s/.test(value) || value.length > 16) return null;
  return /^\p{Extended_Pictographic}(\uFE0F|\u200D\p{Extended_Pictographic}|[\u{1F3FB}-\u{1F3FF}])*$/u.test(
    value,
  )
    ? value
    : null;
}

export function ReactionPicker({
  token,
  onPick,
  onClose,
}: {
  token: string;
  onPick: (emoji: string) => void;
  onClose: () => void;
}) {
  const custom = useEmojiLibrary(token);
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const filtered = STANDARD_REACTIONS.filter(
    ([emoji, name]) => emoji.includes(query.trim()) || name.includes(needle),
  );
  const pasted = needle ? nativeEmoji(query) : null;
  const shown = custom.filter((e) => e.name.includes(needle));

  return (
    <div className="emoji-picker reaction-picker" role="dialog" aria-label="Add a reaction">
      <div className="emoji-picker-head">
        <input
          type="search"
          placeholder="Search or paste an emoji"
          value={query}
          autoComplete="off"
          autoFocus
          onChange={(e) => setQuery(e.target.value)}
        />
        <button className="icon-btn" type="button" aria-label="Close" onClick={onClose}>
          &times;
        </button>
      </div>
      {pasted && (
        <button
          type="button"
          className="reaction-paste"
          onClick={() => {
            onClose();
            onPick(pasted);
          }}
        >
          <span className="reaction-paste-emoji">{pasted}</span>
          React with this emoji
        </button>
      )}
      <div className="emoji-grid reaction-grid">
        {filtered.map(([emoji, name]) => (
          <button
            key={emoji}
            type="button"
            className="emoji-cell"
            title={name}
            aria-label={"React with " + name}
            onClick={() => {
              onClose();
              onPick(emoji);
            }}
          >
            {emoji}
          </button>
        ))}
      </div>
      {!filtered.length && !pasted && (
        <p className="emoji-empty">No matching standard emojis.</p>
      )}
      {shown.length > 0 && (
        <>
          <div className="emoji-picker-sub">Community emojis</div>
          <div className="emoji-grid">
            {shown.map((e) => (
              <button
                key={e.id}
                type="button"
                className="emoji-cell"
                aria-label={"React with :" + e.name + ":"}
                onClick={() => {
                  onClose();
                  onPick(customEmojiToken(e));
                }}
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

function ReactorDialog({
  token,
  thread,
  target,
  reactions,
  onClose,
}: {
  token: string;
  thread: string;
  target: string;
  reactions: ReactionSummary[];
  onClose: () => void;
}) {
  const [selected, setSelected] = useState(reactions[0]?.id || null);
  const [members, setMembers] = useState<ReactionMember[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const load = (reactionId: string, after: string | null) => {
    setLoading(true);
    setError("");
    void fetchReactionMembers(token, thread, target, reactionId, after).then((page) => {
      setLoading(false);
      if (!page) {
        setError("Could not load the people who reacted.");
        return;
      }
      setMembers((prev) => (after ? [...prev, ...page.members] : page.members));
      setNext(page.next);
    });
  };

  useEffect(() => {
    if (selected) load(selected, null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, target]);

  return (
    <div className="reactor-backdrop" role="presentation" onClick={onClose}>
      <div
        className="reactor-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Reactions"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="reactor-head">
          <strong>Reactions</strong>
          <button className="icon-btn" type="button" aria-label="Close" onClick={onClose}>
            &times;
          </button>
        </div>
        <div className="reactor-tabs">
          {reactions.map((r) => (
            <button
              key={r.id}
              type="button"
              className={"reactor-tab" + (selected === r.id ? " is-active" : "")}
              aria-pressed={selected === r.id}
              onClick={() => setSelected(r.id)}
            >
              <EmojiText text={r.emoji} token={token} size={18} />
              <span>{r.count}</span>
            </button>
          ))}
        </div>
        {error ? (
          <p className="reactor-error" role="alert">
            {error}{" "}
            <button type="button" onClick={() => selected && load(selected, null)}>
              Retry
            </button>
          </p>
        ) : (
          <>
            <ul className="reactor-list">
              {members.map((m) => (
                <li key={m.id}>
                  {m.name}
                  {m.isYou && <span className="reactor-you">you</span>}
                </li>
              ))}
            </ul>
            {!members.length && !loading && <p className="emoji-empty">No reactions remaining.</p>}
            {next && (
              <button
                type="button"
                className="reactor-more"
                disabled={loading}
                onClick={() => selected && load(selected, next)}
              >
                {loading ? "Loading..." : "Load more people"}
              </button>
            )}
            {loading && !members.length && <p className="emoji-empty">Loading people...</p>}
          </>
        )}
      </div>
    </div>
  );
}

export function ReactionChips({
  token,
  thread,
  target,
  reactions,
  onToggle,
}: {
  token?: string | null;
  thread?: string | null;
  target: string;
  reactions: ReactionSummary[];
  onToggle: (reaction: ReactionSummary) => void;
}) {
  const [open, setOpen] = useState(false);
  if (!reactions.length) return null;
  return (
    <div className="reaction-row" aria-label="Emoji reactions">
      {reactions.map((r) => (
        <button
          key={r.id}
          type="button"
          className={"reaction-chip" + (r.mine ? " is-mine" : "")}
          aria-pressed={r.mine}
          aria-label={
            (r.mine ? "Remove your " : "Add ") +
            r.emoji +
            " reaction, " +
            r.count +
            (r.count === 1 ? " person" : " people")
          }
          title={r.mine ? "Click to remove your reaction" : "Click to react"}
          onClick={() => onToggle(r)}
        >
          <span className="reaction-emoji">
            <EmojiText text={r.emoji} token={token} size={16} />
          </span>
          <span className="reaction-count">{r.count}</span>
        </button>
      ))}
      {token && thread && (
        <button
          type="button"
          className="reaction-people"
          aria-label="See who reacted"
          title="See who reacted"
          onClick={() => setOpen(true)}
        >
          <IconPeople />
        </button>
      )}
      {open && token && thread && (
        <ReactorDialog
          token={token}
          thread={thread}
          target={target}
          reactions={reactions}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}

function IconPeople() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  );
}
