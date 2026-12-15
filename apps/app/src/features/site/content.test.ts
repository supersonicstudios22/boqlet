import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { contentOf, parseFrontMatter, readContent } from "./content";

describe("front matter", () => {
  it("reads key: value lines, splitting at the first colon, with lists and quotes", () => {
    const { meta, body } = parseFrontMatter(
      "﻿---\r\ntitle: Archicad IFC translator settings: a checklist\r\ndate: 2026-12-15\r\ntags: [ifc, \"revit\", export]\r\nquoted: 'a: b'\r\n---\r\n\r\nBody text\r\n",
    );
    expect(meta).toEqual({ title: "Archicad IFC translator settings: a checklist", date: "2026-12-15", tags: ["ifc", "revit", "export"], quoted: "a: b" });
    expect(body).toBe("\nBody text\n");
  });
  it("without front matter the whole text is the body", () => {
    expect(parseFrontMatter("## Hi")).toEqual({ meta: {}, body: "## Hi" });
  });
});

describe("the content folder", () => {
  const root = mkdtempSync(path.join(tmpdir(), "boqlet-content-"));
  const file = (rel: string, text: string) => {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    writeFileSync(path.join(root, rel), text);
  };
  const post = (title: string, date: string, key: string, extra = "") => `---\ntitle: ${title}\ndescription: About ${title}\ndate: ${date}\nkey: ${key}\ntags: [ifc]\n${extra}---\nBy {{companyName}}.\n`;
  file("blog/en/old.md", post("Old", "2026-01-01", "old"));
  file("blog/en/new.md", post("New", "2026-06-01", "new", "updated: 2026-07-01\n"));
  file("blog/en/middle.md", post("Middle", "2026-03-01", "middle"));
  file("blog/de/neu.md", post("Neu", "2026-06-02", "new"));
  file("blog/de/Bad_Name.md", post("Bad", "2026-06-02", "bad"));
  file("blog/fr/no-date.md", "---\ntitle: No date\n---\nx");
  file("blog/xx/ignored.md", post("Ignored", "2026-01-01", "x"));
  file("legal/en/terms.md", "---\ntitle: Terms\ndate: 2026-12-15\n---\n## 1. Who\n{{companyName}}, {{companyTaxId}}\n");
  file("legal/de/terms.md", "---\ntitle: Bedingungen\n---\n## 1. Wer\n");
  file("legal/en/other.md", "---\ntitle: Not a legal doc\n---\n");

  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const store = readContent(root, { companyName: "Example Ltd" });
  const warnings = warn.mock.calls.length;
  const content = contentOf(() => store);
  afterAll(() => {
    warn.mockRestore();
    rmSync(root, { recursive: true, force: true });
  });

  it("lists a language's posts newest first, with placeholders filled; unusable files are skipped with a warning", () => {
    expect(content.posts("en").map((p) => p.slug)).toEqual(["new", "middle", "old"]);
    expect(content.post("en", "new")).toMatchObject({ key: "new", title: "New", date: "2026-06-01", updated: "2026-07-01", tags: ["ifc"], body: "By Example Ltd.\n" });
    expect(content.posts("de").map((p) => p.slug)).toEqual(["neu"]);
    expect(content.posts("fr")).toEqual([]);
    expect(warnings).toBe(2);
  });

  it("links a post's translations by key", () => {
    expect(Object.keys(content.translations("new")).sort()).toEqual(["de", "en"]);
    expect(content.translations("new").de?.slug).toBe("neu");
  });

  it("finds a post by its key or another language's slug: the language's own, else English's", () => {
    expect(content.find("de", "neu")).toMatchObject({ post: { slug: "neu" } });
    expect(content.find("de", "new")).toEqual({ redirect: "/de/blog/neu" });
    expect(content.find("en", "neu")).toEqual({ redirect: "/en/blog/new" });
    expect(content.find("de", "middle")).toEqual({ redirect: "/en/blog/middle" });
    expect(content.find("de", "nothing")).toBeNull();
    expect(content.blogPath("de", "new")).toBe("/de/blog/neu");
    expect(content.blogPath("en", "new")).toBe("/en/blog/new");
    expect(content.blogPath("de", "nothing")).toBeNull();
  });

  it("fills a language's blog with the English posts it lacks while it has fewer than three of its own", () => {
    expect(content.index("de").map((e) => [e.post.slug, e.english])).toEqual([
      ["neu", false],
      ["middle", true],
      ["old", true],
    ]);
    expect(content.index("en").every((e) => !e.english)).toBe(true);
  });

  it("gives a legal text in the page's language, else English's, with the marker for a missing value", () => {
    expect(content.legal("de", "terms")).toMatchObject({ lang: "de", title: "Bedingungen" });
    expect(content.legal("it", "terms")).toMatchObject({ lang: "en", title: "Terms", updated: "2026-12-15", body: "## 1. Who\nExample Ltd, [companyTaxId not set]\n" });
    expect(content.legal("en", "privacy")).toBeNull();
    expect(content.legalLanguages("terms")).toEqual(["en", "de"]);
  });
});

describe("the app's own content", () => {
  it("every file in apps/app/content reads: posts have a title, a date and a lowercase slug", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    readContent(path.resolve(__dirname, "../../../content"), {});
    expect(warn.mock.calls).toEqual([]);
    warn.mockRestore();
  });
});
