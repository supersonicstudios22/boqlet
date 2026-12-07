// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { pageTitleFor } from "./page-title";

/** TF-167 (WCAG 2.4.2): each page has its own title, the deepest level shown wins. */
describe("page titles", () => {
  it("names the page, then what it is in, then the product", () => {
    expect(pageTitleFor([{ depth: 1, parts: ["Acme"] }, { depth: 2, parts: ["Models", "Duplex", "Acme"] }, { depth: 3, parts: ["Duplex BoQ", "Sheet", "Duplex", "Acme"] }])).toBe("Duplex BoQ · Sheet · Duplex · Acme · boqlet");
    expect(pageTitleFor([{ depth: 1, parts: ["Acme"] }])).toBe("Acme · boqlet");
    expect(pageTitleFor([])).toBe("boqlet");
  });

  it("BUG-103: a page's title is put back when something else rewrites the <title> (React's metadata after hydration)", async () => {
    document.head.innerHTML = "<title>boqlet</title>";
    expect(pageTitleFor([{ depth: 1, parts: ["Sign in"] }])).toBe("Sign in · boqlet");
    document.querySelector("title")!.textContent = "boqlet";
    await new Promise((done) => setTimeout(done, 0));
    expect(document.title).toBe("Sign in · boqlet");
    // No page names itself: the title is left to whoever sets it.
    expect(pageTitleFor([])).toBe("boqlet");
    document.querySelector("title")!.textContent = "Landing";
    await new Promise((done) => setTimeout(done, 0));
    expect(document.title).toBe("Landing");
  });
});
