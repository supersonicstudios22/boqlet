import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { DEFAULT_SITE_LOCALE, SITE_LOCALES, type SiteLocale } from "@/i18n/config";
import { fillPlaceholders, placeholderValues } from "./placeholders";

/**
 * The site's texts from `apps/app/content/` (the blog and the legal texts), read on the server at run time:
 *
 *     content/blog/{lang}/{slug}.md     a post; `key` in its front matter links its translations
 *     content/legal/{lang}/{doc}.md     doc ∈ LEGAL_DOCS
 *
 * Each file starts with front matter (`key: value` lines between `---`; a list as `[a, b]`), then a Markdown body
 * (site/markdown.tsx). Placeholders (`{{companyName}}`, site/placeholders.ts) are filled when a text is read. The
 * folder ships in the standalone build (`outputFileTracingIncludes` in next.config.ts); a production server reads
 * it once, a development server on every request, so an edited file shows on reload.
 */

export const LEGAL_DOCS = ["terms", "privacy", "dpa", "subprocessors", "trust", "imprint"] as const;
export type LegalDoc = (typeof LEGAL_DOCS)[number];
export const isLegalDoc = (value: string | undefined): value is LegalDoc => !!value && (LEGAL_DOCS as readonly string[]).includes(value);

export type FrontMatter = Record<string, string | string[]>;

/** A file's front matter and body. Without front matter the whole text is the body. */
export function parseFrontMatter(text: string): { meta: FrontMatter; body: string } {
  const source = text.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  const match = /^---\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(source);
  if (!match) return { meta: {}, body: source };
  const meta: FrontMatter = {};
  for (const line of match[1]!.split("\n")) {
    const pair = /^([A-Za-z][\w-]*)\s*:\s*(.*)$/.exec(line.trim());
    if (!pair) continue;
    const raw = pair[2]!.trim();
    const list = /^\[(.*)\]$/.exec(raw);
    meta[pair[1]!] = list
      ? list[1]!
          .split(",")
          .map((item) => unquote(item.trim()))
          .filter(Boolean)
      : unquote(raw);
  }
  return { meta, body: source.slice(match[0].length) };
}

const unquote = (value: string) => (/^(["']).*\1$/.test(value) ? value.slice(1, -1) : value);
const text = (meta: FrontMatter, key: string): string | undefined => {
  const value = meta[key];
  return typeof value === "string" && value ? value : undefined;
};
/** A `YYYY-MM-DD` date, or undefined. */
const day = (value: string | undefined) => (value && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) ? value : undefined);

/** A post's or a legal text's file name: lowercase ASCII words joined by hyphens. */
export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export type Post = {
  lang: SiteLocale;
  slug: string;
  /** The same in every language: links a post's translations (hreflang). */
  key: string;
  title: string;
  description: string;
  /** Published, `YYYY-MM-DD`. */
  date: string;
  /** Last changed, `YYYY-MM-DD` (front matter `updated`), else the published date. */
  updated: string;
  tags: string[];
  body: string;
};

export type LegalText = {
  doc: LegalDoc;
  /** The language the text is in: the page's, or English when the page's has none. */
  lang: SiteLocale;
  title: string;
  description?: string;
  updated?: string;
  body: string;
};

type Store = { posts: Post[]; legal: Map<string, LegalText> };

function markdownFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((name) => name.endsWith(".md") && statSync(path.join(dir, name)).isFile());
}

/** Reads the whole content folder: a few dozen small files. A file that can't be used is skipped with a warning. */
export function readContent(root: string, values: Record<string, string> = placeholderValues()): Store {
  const posts: Post[] = [];
  const legal = new Map<string, LegalText>();
  const fill = (s: string) => fillPlaceholders(s, values);
  for (const lang of SITE_LOCALES) {
    for (const file of markdownFiles(path.join(root, "blog", lang))) {
      const slug = file.slice(0, -3);
      const { meta, body } = parseFrontMatter(readFileSync(path.join(root, "blog", lang, file), "utf8"));
      const title = text(meta, "title");
      const date = day(text(meta, "date"));
      if (!SLUG.test(slug) || !title || !date) {
        console.warn(`[content] skipped blog/${lang}/${file}: needs a lowercase slug, a title and a date (YYYY-MM-DD)`);
        continue;
      }
      const tags = meta.tags;
      posts.push({
        lang,
        slug,
        key: text(meta, "key") ?? slug,
        title: fill(title),
        description: fill(text(meta, "description") ?? ""),
        date,
        updated: day(text(meta, "updated")) ?? date,
        tags: Array.isArray(tags) ? tags : tags ? [tags] : [],
        body: fill(body),
      });
    }
    for (const file of markdownFiles(path.join(root, "legal", lang))) {
      const doc = file.slice(0, -3);
      if (!isLegalDoc(doc)) continue;
      const { meta, body } = parseFrontMatter(readFileSync(path.join(root, "legal", lang, file), "utf8"));
      const description = text(meta, "description");
      const updated = day(text(meta, "updated") ?? text(meta, "date"));
      legal.set(`${lang}/${doc}`, {
        doc,
        lang,
        title: fill(text(meta, "title") ?? doc),
        ...(description ? { description: fill(description) } : {}),
        ...(updated ? { updated } : {}),
        body: fill(body),
      });
    }
  }
  // Newest first; the same day by title, so the order never depends on the file system.
  posts.sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title));
  return { posts, legal };
}

/** The content folder: `apps/app/content`, the server's working directory in development and in the standalone build. */
export const CONTENT_ROOT = path.join(process.cwd(), "content");

let cached: Store | null = null;

function store(): Store {
  if (process.env.NODE_ENV !== "production") return readContent(CONTENT_ROOT);
  cached ??= readContent(CONTENT_ROOT);
  return cached;
}

/** A content store's questions, for one folder (the app's, or a test's). */
export function contentOf(read: () => Store) {
  return {
    /** A language's posts, newest first. */
    posts(lang: SiteLocale): Post[] {
      return read().posts.filter((p) => p.lang === lang);
    },
    allPosts(): Post[] {
      return read().posts;
    },
    post(lang: SiteLocale, slug: string): Post | undefined {
      return read().posts.find((p) => p.lang === lang && p.slug === slug);
    },
    /**
     * Where `/{lang}/blog/{slug}` goes. The post itself when the language has that slug; otherwise `slug` may be a
     * post's key or another language's slug (translations and emails link by the English slug): the post in this
     * language when it is written in it, else in English. Null when no post answers to the slug.
     */
    find(lang: SiteLocale, slug: string): { post: Post } | { redirect: string } | null {
      const own = this.post(lang, slug);
      if (own) return { post: own };
      const key = read().posts.find((p) => p.key === slug)?.key ?? read().posts.find((p) => p.slug === slug)?.key;
      if (!key) return null;
      const versions = this.translations(key);
      const target = versions[lang] ?? versions[DEFAULT_SITE_LOCALE];
      return target ? { redirect: `/${target.lang}/blog/${target.slug}` } : null;
    },
    /** The path of the post a content link `/blog/{slug-or-key}` means, for a page in `lang` (null: no such post). */
    blogPath(lang: SiteLocale, slug: string): string | null {
      const found = this.find(lang, slug);
      return !found ? null : "post" in found ? `/${lang}/blog/${found.post.slug}` : found.redirect;
    },
    /** The post with this key in each language it is written in. */
    translations(key: string): Partial<Record<SiteLocale, Post>> {
      return Object.fromEntries(read().posts.filter((p) => p.key === key).map((p) => [p.lang, p]));
    },
    /**
     * The blog index of a language: its own posts, and while it has fewer than `ENGLISH_FILL_BELOW`, the English posts
     * it has no translation of (marked as English on the page), so a new language's blog isn't empty. Newest first.
     */
    index(lang: SiteLocale): { post: Post; english: boolean }[] {
      const own = this.posts(lang);
      if (lang === DEFAULT_SITE_LOCALE || own.length >= ENGLISH_FILL_BELOW) return own.map((post) => ({ post, english: false }));
      const keys = new Set(own.map((p) => p.key));
      const english = this.posts(DEFAULT_SITE_LOCALE).filter((p) => !keys.has(p.key));
      return [...own.map((post) => ({ post, english: false })), ...english.map((post) => ({ post, english: true }))].sort(
        (a, b) => b.post.date.localeCompare(a.post.date) || a.post.title.localeCompare(b.post.title),
      );
    },
    /** A legal text in the page's language, or English's when that language has none (null when neither exists). */
    legal(lang: SiteLocale, doc: LegalDoc): LegalText | null {
      const legal = read().legal;
      return legal.get(`${lang}/${doc}`) ?? legal.get(`${DEFAULT_SITE_LOCALE}/${doc}`) ?? null;
    },
    /** The languages a legal text is written in. */
    legalLanguages(doc: LegalDoc): SiteLocale[] {
      const legal = read().legal;
      return SITE_LOCALES.filter((lang) => legal.has(`${lang}/${doc}`));
    },
  };
}

/** Below this many posts of its own, a language's blog index lists the English posts too. */
export const ENGLISH_FILL_BELOW = 3;

/** The app's content (apps/app/content). */
export const content = contentOf(store);
