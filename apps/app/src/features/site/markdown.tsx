import { Fragment, type ReactNode } from "react";
import { isSiteLocale, type SiteLocale } from "@/i18n/config";

/**
 * The site's Markdown (the blog and the legal texts in `apps/app/content`), rendered on the server into React
 * elements, so no HTML in a text is ever rendered as HTML. The subset the content uses: `##`–`####` headings (each
 * with an anchor id), paragraphs, `-` and `1.` lists nested by two spaces, `**bold**`, `*italic*`, `` `code` ``,
 * fenced code blocks, `> ` quotes, `[links](…)`, pipe tables and `---` rules. A `#` heading is read as `##` (the page
 * draws the title). The admin's texts and the in-app guide keep their smaller renderer (features/legal/markdown.tsx).
 *
 * Links: a site path (`/pricing`, `/blog/…`, `/terms`) gets the page's language in front (`/de/pricing`); other
 * paths (`/sign-up`) and `#anchors` stay; `https://` links get `rel="noopener noreferrer"`; anything else is text.
 */

export type Inline = string;
export type ListItem = { text: Inline; children: ListBlock[] };
export type ListBlock = { kind: "list"; ordered: boolean; start: number; items: ListItem[] };
export type Block =
  | { kind: "heading"; level: 2 | 3 | 4; text: Inline; id: string }
  | { kind: "paragraph"; text: Inline }
  | ListBlock
  | { kind: "code"; lang: string; text: string }
  | { kind: "quote"; blocks: Block[] }
  | { kind: "table"; align: ("left" | "right" | "center" | null)[]; head: Inline[]; rows: Inline[][] }
  | { kind: "rule" };

const HEADING = /^(#{1,4})\s+(.*?)\s*#*\s*$/;
const FENCE = /^(```+|~~~+)\s*([\w+-]*)\s*$/;
const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
const RULE = /^\s*(?:-\s*){3,}$|^\s*(?:\*\s*){3,}$/;
const TABLE_SEPARATOR = /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/;

/** A heading's anchor id: its words in lowercase ASCII, joined by hyphens (`Données & sécurité` -> `donnees-securite`). */
export function slugify(value: string): string {
  return (
    plain(value)
      .replace(/ß/g, "ss")
      .replace(/[đĐ]/g, "d")
      .replace(/[łŁ]/g, "l")
      .replace(/[øØ]/g, "o")
      .replace(/[æÆ]/g, "ae")
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "section"
  );
}

/** A line's text without its Markdown marks: what a heading's id and a page's excerpt are made of. */
export function plain(value: string): string {
  return value
    .replace(/\[([^\]]+)\]\([^)\s]+\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .trim();
}

const splitRow = (line: string) =>
  line
    .trim()
    .replace(/^\|/, "")
    .replace(/(?<!\\)\|$/, "")
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim().replace(/\\\|/g, "|"));

/** The blocks of a Markdown text. Heading ids are unique within the text (`-2`, `-3` after the first). */
export function parseMarkdown(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const ids = new Map<string, number>();
  const uniqueId = (text: string) => {
    const base = slugify(text);
    const n = (ids.get(base) ?? 0) + 1;
    ids.set(base, n);
    return n === 1 ? base : `${base}-${n}`;
  };
  return parseLines(lines, uniqueId);
}

function parseLines(lines: string[], uniqueId: (text: string) => string): Block[] {
  const out: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) {
      i++;
      continue;
    }
    const fence = FENCE.exec(line.trim());
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i]!.trim().startsWith(fence[1]!)) body.push(lines[i++]!);
      i++;
      out.push({ kind: "code", lang: fence[2] ?? "", text: body.join("\n") });
      continue;
    }
    const heading = HEADING.exec(line.trim());
    if (heading) {
      const level = Math.max(2, heading[1]!.length) as 2 | 3 | 4;
      out.push({ kind: "heading", level, text: heading[2]!, id: uniqueId(heading[2]!) });
      i++;
      continue;
    }
    if (RULE.test(line)) {
      out.push({ kind: "rule" });
      i++;
      continue;
    }
    if (/^\s*>/.test(line)) {
      const inner: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i]!)) inner.push(lines[i++]!.replace(/^\s*>\s?/, ""));
      out.push({ kind: "quote", blocks: parseLines(inner, uniqueId) });
      continue;
    }
    if (line.trim().startsWith("|") && i + 1 < lines.length && TABLE_SEPARATOR.test(lines[i + 1]!) && lines[i + 1]!.includes("-")) {
      const head = splitRow(line);
      const align = splitRow(lines[i + 1]!).map((cell) =>
        cell.startsWith(":") && cell.endsWith(":") ? "center" : cell.endsWith(":") ? "right" : cell.startsWith(":") ? "left" : null,
      );
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i]!.trim().startsWith("|")) {
        const cells = splitRow(lines[i++]!);
        rows.push(head.map((_, c) => cells[c] ?? ""));
      }
      out.push({ kind: "table", align: head.map((_, c) => align[c] ?? null), head, rows });
      continue;
    }
    if (ITEM.test(line)) {
      const [list, next] = parseList(lines, i);
      out.push(list);
      i = next;
      continue;
    }
    // A paragraph: until a blank line or the start of another block.
    const text: string[] = [];
    while (i < lines.length) {
      const l = lines[i]!;
      if (!l.trim() || HEADING.test(l.trim()) || FENCE.test(l.trim()) || /^\s*>/.test(l) || ITEM.test(l) || (RULE.test(l) && text.length === 0)) break;
      if (l.trim().startsWith("|") && i + 1 < lines.length && TABLE_SEPARATOR.test(lines[i + 1]!)) break;
      text.push(l.trim());
      i++;
    }
    out.push({ kind: "paragraph", text: text.join(" ") });
  }
  return out;
}

const indentOf = (line: string) => (/^(\s*)/.exec(line)?.[1] ?? "").replace(/\t/g, "  ").length;

/**
 * A list from line `start`: its items at the first item's indent, deeper items (two spaces more) as nested lists,
 * indented lines without a marker as the item's continuation. A blank line ends the list unless the list goes on.
 */
function parseList(lines: string[], start: number): [ListBlock, number] {
  const first = ITEM.exec(lines[start]!)!;
  const indent = indentOf(lines[start]!);
  const ordered = /\d/.test(first[2]!);
  const list: ListBlock = { kind: "list", ordered, start: ordered ? Number.parseInt(first[2]!, 10) : 1, items: [] };
  let i = start;
  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) {
      // A blank line: the list goes on only if the next text is one of its items or nested deeper.
      let j = i + 1;
      while (j < lines.length && !lines[j]!.trim()) j++;
      const next = lines[j];
      if (next !== undefined && (indentOf(next) > indent || (ITEM.exec(next) && indentOf(next) === indent && /\d/.test(ITEM.exec(next)![2]!) === ordered))) {
        i = j;
        continue;
      }
      break;
    }
    const item = ITEM.exec(line);
    const at = indentOf(line);
    if (item && at === indent) {
      if (/\d/.test(item[2]!) !== ordered) break;
      list.items.push({ text: item[3]!.trim(), children: [] });
      i++;
    } else if (item && at > indent && list.items.length) {
      const [nested, next] = parseList(lines, i);
      list.items[list.items.length - 1]!.children.push(nested);
      i = next;
    } else if (at > indent && list.items.length) {
      const last = list.items[list.items.length - 1]!;
      last.text += ` ${line.trim()}`;
      i++;
    } else break;
  }
  return [list, i];
}

/** Finds the path of the post a content link `/blog/{slug-or-key}` means in the page's language (content.ts `blogPath`). */
export type BlogResolver = (lang: SiteLocale, slug: string) => string | null;

/**
 * Where a link goes: a site path with the page's language in front, other safe targets as written, or nowhere. A
 * link to a post (`/blog/{slug}`, written with the English slug or the key) goes straight to the post's slug in the
 * page's language, or to the English post where it has no translation, when `blog` can tell.
 */
export function linkTarget(href: string, lang: SiteLocale, blog?: BlogResolver): { href: string; external: boolean } | null {
  if (/^https?:\/\//i.test(href)) return { href, external: true };
  if (/^mailto:/i.test(href) || href.startsWith("#")) return { href, external: false };
  if (!/^\/(?!\/)/.test(href) || href.includes("\\")) return null;
  const first = href.split(/[/?#]/)[1] ?? "";
  if (isSiteLocale(first)) return { href, external: false };
  const post = /^\/blog\/([a-z0-9-]+)\/?([?#].*)?$/.exec(href);
  if (post && blog) {
    const path = blog(lang, post[1]!);
    if (path) return { href: `${path}${post[2] ?? ""}`, external: false };
  }
  // `/` and `/#how` are the landing page: `/de`, `/de#how`.
  if (SITE_PATHS.has(first)) return { href: first === "" ? `/${lang}${href.slice(1)}` : `/${lang}${href}`, external: false };
  return { href, external: false };
}

/** The first segments of the site's pages: a link to one is language-relative in the content. */
const SITE_PATHS = new Set(["", "pricing", "contact", "blog", "terms", "privacy", "dpa", "subprocessors", "trust", "imprint"]);

/** The elements' classes, and how links to posts are found. */
export type MarkdownOptions = Partial<Record<"link" | "code" | "pre" | "table" | "tableWrap" | "quote", string>> & { blog?: BlogResolver };

/** Links, code, bold and italic, in that order of precedence; the text of a link and of bold or italic may hold more. */
export function renderInline(text: string, lang: SiteLocale, classes: MarkdownOptions = {}): ReactNode[] {
  const out: ReactNode[] = [];
  const pattern = /\[([^\]]+)\]\(([^)\s]+)\)|`([^`]+)`|\*\*(.+?)\*\*|\*([^*\s][^*]*?)\*/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    const at = match.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    const [whole, label, href, code, bold, italic] = match;
    const key = `${at}`;
    if (label !== undefined && href !== undefined) {
      const target = linkTarget(href, lang, classes.blog);
      out.push(
        target ? (
          <a key={key} href={target.href} className={classes.link} {...(target.external ? { rel: "noopener noreferrer" } : {})}>
            {renderInline(label, lang, classes)}
          </a>
        ) : (
          <Fragment key={key}>{whole}</Fragment>
        ),
      );
    } else if (code !== undefined)
      out.push(
        <code key={key} className={classes.code}>
          {code}
        </code>,
      );
    else if (bold !== undefined) out.push(<strong key={key}>{renderInline(bold, lang, classes)}</strong>);
    else if (italic !== undefined) out.push(<em key={key}>{renderInline(italic, lang, classes)}</em>);
    last = at + whole.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function renderBlock(block: Block, key: number, lang: SiteLocale, classes: MarkdownOptions): ReactNode {
  switch (block.kind) {
    case "heading": {
      const Tag = (`h${block.level}` as "h2" | "h3" | "h4");
      return (
        <Tag key={key} id={block.id}>
          {renderInline(block.text, lang, classes)}
        </Tag>
      );
    }
    case "paragraph":
      return <p key={key}>{renderInline(block.text, lang, classes)}</p>;
    case "list":
      return renderList(block, key, lang, classes);
    case "code":
      return (
        <pre key={key} className={classes.pre}>
          <code className={block.lang ? `language-${block.lang}` : undefined}>{block.text}</code>
        </pre>
      );
    case "quote":
      return (
        <blockquote key={key} className={classes.quote}>
          {block.blocks.map((b, i) => renderBlock(b, i, lang, classes))}
        </blockquote>
      );
    case "table":
      return (
        <div key={key} className={classes.tableWrap}>
          <table className={classes.table}>
            <thead>
              <tr>
                {block.head.map((cell, c) => (
                  <th key={c} scope="col" style={block.align[c] ? { textAlign: block.align[c]! } : undefined}>
                    {renderInline(cell, lang, classes)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, r) => (
                <tr key={r}>
                  {row.map((cell, c) => (
                    <td key={c} style={block.align[c] ? { textAlign: block.align[c]! } : undefined}>
                      {renderInline(cell, lang, classes)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "rule":
      return <hr key={key} />;
  }
}

function renderList(list: ListBlock, key: number, lang: SiteLocale, classes: MarkdownOptions): ReactNode {
  const items = list.items.map((item, i) => (
    <li key={i}>
      {renderInline(item.text, lang, classes)}
      {item.children.map((child, c) => renderList(child, c, lang, classes))}
    </li>
  ));
  return list.ordered ? (
    <ol key={key} {...(list.start !== 1 ? { start: list.start } : {})}>
      {items}
    </ol>
  ) : (
    <ul key={key}>{items}</ul>
  );
}

/** A Markdown text as React elements, for a page in `lang`. */
export function SiteMarkdown({ text, lang, className, classes = {}, blog }: { text: string; lang: SiteLocale; className?: string; classes?: MarkdownOptions; blog?: BlogResolver }) {
  const options = blog ? { ...classes, blog } : classes;
  return <div className={className}>{parseMarkdown(text).map((block, i) => renderBlock(block, i, lang, options))}</div>;
}

/** The headings of a text (level 2), for a table of contents. */
export function headingsOf(text: string): { id: string; text: string }[] {
  return parseMarkdown(text)
    .filter((b): b is Extract<Block, { kind: "heading" }> => b.kind === "heading" && b.level === 2)
    .map((b) => ({ id: b.id, text: plain(b.text) }));
}
