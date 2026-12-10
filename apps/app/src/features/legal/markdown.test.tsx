// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { blocks, Markdown, safeHref } from "./markdown";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("Markdown (review D-10)", () => {
  it("splits headings, paragraphs and lists", () => {
    expect(blocks("# Terms\n\nFirst line\nsame paragraph.\n\n- one\n- two\n  continued\n\n1. first\n2. second")).toEqual([
      { kind: "heading", level: 1, text: "Terms" },
      { kind: "paragraph", text: "First line same paragraph." },
      { kind: "list", ordered: false, items: ["one", "two continued"] },
      { kind: "list", ordered: true, items: ["first", "second"] },
    ]);
  });

  it("renders bold, italic, code and safe links; HTML stays text", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    act(() => root.render(<Markdown text={"**Bold** and *italic*, `code`, [mail](mailto:help@example.com), [js](javascript:alert(1)) <b>x</b>"} />));
    expect(host.querySelector("strong")?.textContent).toBe("Bold");
    expect(host.querySelector("em")?.textContent).toBe("italic");
    expect(host.querySelector("code")?.textContent).toBe("code");
    const links = [...host.querySelectorAll("a")];
    expect(links.map((a) => [a.textContent, a.getAttribute("href")])).toEqual([["mail", "mailto:help@example.com"]]);
    expect(host.querySelector("b")).toBeNull();
    expect(host.textContent).toContain("[js](javascript:alert(1)) <b>x</b>");
    act(() => root.unmount());
    host.remove();
  });

  it("allows http(s), mailto and paths, not protocol-relative or script links", () => {
    expect(["https://a.example", "http://a.example", "mailto:x@y.z", "/help"].every(safeHref)).toBe(true);
    expect(["//evil.example", "javascript:x", "data:text/html,x", "vbscript:x"].some(safeHref)).toBe(false);
  });
});
