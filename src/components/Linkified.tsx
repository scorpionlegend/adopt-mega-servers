import type { ReactNode } from "react";
import { EmojiText } from "./Emoji";

const URL_RE = /(https?:\/\/[^\s<>"']+)/gi;

// Renders text with clickable links and custom emoji tokens, matching the
// original appendLinkified plus the website's <:name:id> emoji rendering.
export function Linkified({ text, token }: { text: string; token?: string | null }) {
  const nodes: ReactNode[] = [];
  let last = 0;
  let key = 0;
  const re = new RegExp(URL_RE);
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) {
      nodes.push(<EmojiText key={key++} text={text.slice(last, m.index)} token={token} />);
    }
    const url = m[1].replace(/[.,;:!?)\]]+$/, "");
    nodes.push(
      <a key={key++} href={url} target="_blank" rel="noopener noreferrer">
        {url}
      </a>,
    );
    last = m.index + url.length;
    re.lastIndex = last;
  }
  if (last < text.length) {
    nodes.push(<EmojiText key={key++} text={text.slice(last)} token={token} />);
  }
  return <>{nodes}</>;
}
