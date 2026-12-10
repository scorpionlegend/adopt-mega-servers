import type { ReactNode } from "react";

const URL_RE = /(https?:\/\/[^\s<>"']+)/gi;

// Renders text with clickable links, matching the original appendLinkified.
export function Linkified({ text }: { text: string }) {
  const nodes: ReactNode[] = [];
  let last = 0;
  let key = 0;
  const re = new RegExp(URL_RE);
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) nodes.push(text.slice(last, m.index));
    const url = m[1].replace(/[.,;:!?)\]]+$/, "");
    nodes.push(
      <a key={key++} href={url} target="_blank" rel="noopener noreferrer">
        {url}
      </a>,
    );
    last = m.index + url.length;
    re.lastIndex = last;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return <>{nodes}</>;
}
