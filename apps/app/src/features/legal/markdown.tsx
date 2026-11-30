import { Fragment, type ReactNode } from "react";

/**
 * A small Markdown renderer for texts the platform admin publishes (review D-10: the terms and the
 * privacy notice) and the in-app guide (D-11): headings (#–###), paragraphs, bullet and numbered
 * lists, **bold**, *italic*, `code` and [links](https://…). It builds React elements, so no HTML in
 * the text is ever rendered as HTML; a link that is not http(s), mailto or a path stays plain text.
 */
export function Markdown({ text, className }: { text: string; className?: string }) {
  return <div className={className}>{blocks(text).map((block, i) => render(block, i))}</div>;
}

type Block =
  | { kind: "heading"; level: 1 | 2 | 3; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "list"; ordered: boolean; items: string[] };

export function blocks(text: string): Block[] {
  const out: Block[] = [];
  let paragraph: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const flush = () => {
    if (paragraph.length) out.push({ kind: "paragraph", text: paragraph.join(" ") });
    if (list) out.push({ kind: "list", ...list });
    paragraph = [];
    list = null;
  };
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    const bullet = /^[-*]\s+(.*)$/.exec(line);
    const numbered = /^\d+[.)]\s+(.*)$/.exec(line);
    if (!line) flush();
    else if (heading) {
      flush();
      out.push({ kind: "heading", level: heading[1]!.length as 1 | 2 | 3, text: heading[2]! });
    } else if (bullet || numbered) {
      const ordered = !!numbered;
      if (paragraph.length || (list && list.ordered !== ordered)) flush();
      list ??= { ordered, items: [] };
      list.items.push((bullet ?? numbered)![1]!);
    } else if (list && /^\s{2,}/.test(raw)) {
      list.items[list.items.length - 1] += ` ${line}`;
    } else {
      if (list) flush();
      paragraph.push(line);
    }
  }
  flush();
  return out;
}

function render(block: Block, key: number) {
  if (block.kind === "heading") {
    const Tag = (["h2", "h3", "h4"] as const)[block.level - 1]!;
    const size = ["text-title", "text-ui font-semibold", "font-semibold"][block.level - 1];
    return <Tag key={key} className={`${size} mt-6 first:mt-0`}>{inline(block.text)}</Tag>;
  }
  if (block.kind === "list") {
    const Tag = block.ordered ? "ol" : "ul";
    return (
      <Tag key={key} className={`mt-3 flex flex-col gap-1 pl-6 ${block.ordered ? "list-decimal" : "list-disc"}`}>
        {block.items.map((item, i) => <li key={i}>{inline(item)}</li>)}
      </Tag>
    );
  }
  return <p key={key} className="mt-3 first:mt-0">{inline(block.text)}</p>;
}

/** Links, code, bold and italic, in that order of precedence; anything else is text. */
export function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  const pattern = /\[([^\]]+)\]\(([^)\s]+)\)|`([^`]+)`|\*\*([^*]+)\*\*|\*([^*]+)\*/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    const at = match.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    const [whole, label, href, code, bold, italic] = match;
    const key = `${at}`;
    if (label !== undefined && href !== undefined) {
      out.push(safeHref(href)
        ? <a key={key} href={href} className="text-link underline" {...(/^https?:/.test(href) ? { target: "_blank", rel: "noopener noreferrer" } : {})}>{label}</a>
        : <Fragment key={key}>{whole}</Fragment>);
    } else if (code !== undefined) out.push(<code key={key} className="font-mono">{code}</code>);
    else if (bold !== undefined) out.push(<strong key={key}>{bold}</strong>);
    else if (italic !== undefined) out.push(<em key={key}>{italic}</em>);
    last = at + whole.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export const safeHref = (href: string) => /^(https?:\/\/|mailto:|\/(?!\/))/i.test(href);
