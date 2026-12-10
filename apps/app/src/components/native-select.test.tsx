import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * BUG-094: WebKit draws no box-shadow on a native `<select>`, so a ring made of one (the `ring-2` utilities)
 * is invisible there. The stylesheet gives every focused select an outline instead, in a rule outside the
 * cascade layers so that it wins over `outline-none` and the ring utilities a select may carry.
 */
describe("BUG-094 a select's focus ring", () => {
  const css = readFileSync(resolve(__dirname, "../../app/globals.css"), "utf8").replace(/\r\n/g, "\n");

  it("is an outline, not a box-shadow", () => {
    const rule = /^select:focus-visible \{\n([^}]*)\}/m.exec(css)?.[1] ?? "";
    expect(rule).toMatch(/outline: 2px solid var\(--ring\);/);
    expect(rule).toMatch(/box-shadow: none;/);
  });

  it("is outside every @layer, so the utilities can't remove it", () => {
    const before = css.slice(0, css.search(/^select:focus-visible \{/m)).replace(/\/\*[\s\S]*?\*\//g, "");
    expect(before.length).toBeGreaterThan(0);
    // Every block opened before the rule is closed again: the rule is at the top level.
    expect(before.split("{").length).toBe(before.split("}").length);
  });
});
