// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import glyphs from "./logo-glyphs.json";
import { LoadingMark, Logo, Mark, Wordmark } from "./logo";

/** The logo is the brand's artwork, unchanged (docs/brand/logo/README.md): the outlines and the keyframes. */
const brand = join(__dirname, "..", "..", "..", "..", "..", "docs", "brand", "logo");
const read = (path: string) => readFileSync(path, "utf8");
const squash = (css: string) => css.replace(/\s+/g, "");

const html = (node: React.ReactElement) => {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(node);
  return host.firstElementChild!;
};

describe("logo", () => {
  it("draws from the brand's outlines and keyframes, as they are", () => {
    expect(glyphs).toEqual(JSON.parse(read(join(brand, "glyphs.json"))));
    expect(squash(read(join(__dirname, "logo.module.css")))).toContain(squash(read(join(brand, "logo-motion.css"))));
    // The app's icon is the favicon as it is.
    expect(read(join(__dirname, "..", "..", "..", "app", "icon.svg"))).toBe(read(join(brand, "favicon.svg")));
  });

  it("is the wordmark's paths, letter by letter: b, o, q in the brand colour and 'let' in the text colour", () => {
    const svg = html(<Wordmark />);
    expect(svg.getAttribute("viewBox")).toBe("25 -730 3510 910");
    expect(svg.getAttribute("role")).toBe("img");
    expect(svg.getAttribute("aria-label")).toBe("boqlet");
    const paths = [...svg.querySelectorAll("path")].map((p) => p.getAttribute("d"));
    expect(paths).toEqual([glyphs.o, glyphs.o, glyphs.o, glyphs.l, glyphs.e, glyphs.t]);
    expect(svg.querySelectorAll("rect")).toHaveLength(2);
    const [boq, let_] = [...svg.querySelectorAll("g[fill], g[style]")];
    expect(boq!.getAttribute("style")).toContain("var(--brand)");
    expect(let_!.getAttribute("fill")).toBe("currentColor");
  });

  it("the mark is the fold's end state, framed by mark.svg's square", () => {
    const svg = html(<Mark />);
    expect(svg.getAttribute("viewBox")).toBe("1345 -730 910 910");
    expect(svg.getAttribute("data-logo")).toBe("mark");
  });

  it("fold and unfold play the same keyframes, unfold in reverse; the fit frame wraps the art in a window", () => {
    expect(html(<Logo state="fold" />).getAttribute("class")).toMatch(/play/);
    expect(html(<Logo state="fold" />).getAttribute("class")).not.toMatch(/reverse/);
    expect(html(<Logo state="unfold" />).getAttribute("class")).toMatch(/play.*reverse/);
    const fit = html(<Logo state="fold" frame="fit" />);
    expect(fit.tagName).toBe("SPAN");
    expect(fit.getAttribute("aria-label")).toBe("boqlet");
    expect(fit.querySelector("svg")!.getAttribute("aria-hidden")).toBe("true");
    expect(html(<Logo state="fold" decorative />).getAttribute("aria-hidden")).toBe("true");
  });

  it("the loading mark turns, and says what it is unless the page already does", () => {
    const named = html(<LoadingMark label="Loading…" />);
    expect(named.getAttribute("role")).toBe("img");
    expect(named.getAttribute("aria-label")).toBe("Loading…");
    expect(named.querySelector("g")!.getAttribute("class")).toMatch(/sp/);
    expect(html(<LoadingMark decorative />).getAttribute("aria-hidden")).toBe("true");
  });
});
