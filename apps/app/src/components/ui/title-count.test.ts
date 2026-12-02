import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Review C-52 (G-018): a hint is a `Tooltip` (on hover and focus, dismissed with Esc) or a `HintMark`, a disabled
 * action's reason visible text; a native `title` stays only for a truncated value's full text and the few ids the
 * one-Tab-stop sheet shows on hover. Their number stays under 20 (the C-52 bar; 41 before G-018).
 */
const PASS_THROUGH = new Set(["Tag", "TableCell", "TableHead", "Link", "NavLink", "Badge", "StatusTag"]);

/** Every `title=` on a DOM element (or a component that passes it to one) in `src`'s components. */
function nativeTitles(): string[] {
  const src = join(process.cwd(), "src");
  const found: string[] = [];
  for (const file of readdirSync(src, { recursive: true }) as string[]) {
    if (!file.endsWith(".tsx") || file.endsWith(".test.tsx")) continue;
    const text = readFileSync(join(src, file), "utf8");
    for (const m of text.matchAll(/\btitle=/g)) {
      const tags = [...text.slice(0, m.index).matchAll(/<([A-Za-z][\w.]*)/g)];
      const tag = tags.at(-1)?.[1] ?? "";
      if (/^[a-z]/.test(tag) || PASS_THROUGH.has(tag)) found.push(`${file.replaceAll("\\", "/")}:${text.slice(0, m.index).split("\n").length} <${tag}>`);
    }
  }
  return found;
}

describe("native title attributes (review C-52, G-018)", () => {
  it("fewer than 20 remain, none on a hint tag", () => {
    const titles = nativeTitles();
    expect(titles.length, titles.join("\n")).toBeLessThan(20);
    expect(titles.filter((t) => t.endsWith("<Tag>"))).toEqual([]);
  });
});
