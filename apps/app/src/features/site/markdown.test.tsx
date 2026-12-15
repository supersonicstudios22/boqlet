import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { headingsOf, linkTarget, parseMarkdown, SiteMarkdown, slugify } from "./markdown";

const html = (text: string, lang: "en" | "de" = "de") => renderToStaticMarkup(<SiteMarkdown text={text} lang={lang} />);

describe("the site's Markdown", () => {
  it("gives headings unique anchor ids in plain ASCII; # reads as ##", () => {
    expect(slugify("Données & sécurité")).toBe("donnees-securite");
    expect(slugify("Größe, Đurđevac")).toBe("grosse-durdevac");
    expect(slugify("**1.** Who [we](/x) are")).toBe("1-who-we-are");
    expect(html("# Title\n## Scope\n### Scope\n#### Deep")).toBe('<div><h2 id="title">Title</h2><h2 id="scope">Scope</h2><h3 id="scope-2">Scope</h3><h4 id="deep">Deep</h4></div>');
    expect(headingsOf("## A\n### B\n## C")).toEqual([
      { id: "a", text: "A" },
      { id: "c", text: "C" },
    ]);
  });

  it("joins a paragraph's lines and renders bold, italic, code and links inside", () => {
    expect(html("One **bold and *italic* text** line\nand `a|b` [more](https://example.com/x).")).toBe(
      '<div><p>One <strong>bold and <em>italic</em> text</strong> line and <code>a|b</code> <a href="https://example.com/x" rel="noopener noreferrer">more</a>.</p></div>',
    );
  });

  it("prefixes the site's paths with the page's language and leaves the app's paths and anchors", () => {
    expect(linkTarget("/pricing", "de")).toEqual({ href: "/de/pricing", external: false });
    expect(linkTarget("/blog/x#y", "hr")).toEqual({ href: "/hr/blog/x#y", external: false });
    expect(linkTarget("/", "fr")).toEqual({ href: "/fr", external: false });
    expect(linkTarget("/#how", "fr")).toEqual({ href: "/fr#how", external: false });
    expect(linkTarget("/en/terms", "de")).toEqual({ href: "/en/terms", external: false });
    expect(linkTarget("/sign-up", "de")).toEqual({ href: "/sign-up", external: false });
    expect(linkTarget("#scope", "de")).toEqual({ href: "#scope", external: false });
    expect(linkTarget("mailto:a@b.c", "de")).toEqual({ href: "mailto:a@b.c", external: false });
    expect(linkTarget("javascript:alert(1)", "de")).toBeNull();
    expect(linkTarget("//evil.example", "de")).toBeNull();
    expect(html("[x](javascript:alert(1))")).toBe("<div><p>[x](javascript:alert(1))</p></div>");
  });

  it("links a post by its key straight to the page language's slug", () => {
    const blog = (lang: string, slug: string) => (slug === "revit-ifc" ? (lang === "de" ? "/de/blog/revit-ifc-export" : "/en/blog/revit-ifc") : null);
    expect(linkTarget("/blog/revit-ifc#settings", "de", blog)).toEqual({ href: "/de/blog/revit-ifc-export#settings", external: false });
    expect(linkTarget("/blog/unknown", "de", blog)).toEqual({ href: "/de/blog/unknown", external: false });
    expect(renderToStaticMarkup(<SiteMarkdown text="[Revit](/blog/revit-ifc)" lang="hr" blog={blog} />)).toBe('<div><p><a href="/en/blog/revit-ifc">Revit</a></p></div>');
  });

  it("nests lists by two spaces, keeps an ordered list's start and an item's continuation", () => {
    expect(html("- a\n  - a1\n  - a2\n- b\n  continued\n\n3. three\n4. four")).toBe(
      "<div><ul><li>a<ul><li>a1</li><li>a2</li></ul></li><li>b continued</li></ul><ol start=\"3\"><li>three</li><li>four</li></ol></div>",
    );
    const [list] = parseMarkdown("1. one\n\n2. two");
    expect(list).toMatchObject({ kind: "list", ordered: true, items: [{ text: "one" }, { text: "two" }] });
  });

  it("renders fenced code as written, quotes, rules and pipe tables", () => {
    expect(html("```text\n**not bold** <b>\n```")).toBe('<div><pre><code class="language-text">**not bold** &lt;b&gt;</code></pre></div>');
    expect(html("> quoted **text**\n> more")).toBe("<div><blockquote><p>quoted <strong>text</strong> more</p></blockquote></div>");
    expect(html("---")).toBe("<div><hr/></div>");
    expect(html("| Name | Qty |\n|:--|--:|\n| Wall \\| brick | 12 |\n| Slab |")).toBe(
      '<div><div><table><thead><tr><th scope="col" style="text-align:left">Name</th><th scope="col" style="text-align:right">Qty</th></tr></thead><tbody><tr><td style="text-align:left">Wall | brick</td><td style="text-align:right">12</td></tr><tr><td style="text-align:left">Slab</td><td style="text-align:right"></td></tr></tbody></table></div></div>',
    );
  });

  it("never renders HTML in the text as HTML", () => {
    expect(html("<script>alert(1)</script> <b>x</b>")).toBe("<div><p>&lt;script&gt;alert(1)&lt;/script&gt; &lt;b&gt;x&lt;/b&gt;</p></div>");
  });
});
