import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Review C-55 (G-021, DEC-178): the viewer takes every colour from the design tokens, read at run time
 * (`palette.ts`, whose hex values are only the light theme's fallback) or as CSS variables. No other file of
 * `features/viewer` names a colour of its own.
 */
describe("viewer colours", () => {
  const dir = __dirname;
  const files = readdirSync(dir).filter((f) => /\.tsx?$/.test(f) && !f.endsWith(".test.ts") && !f.endsWith(".test.tsx") && f !== "palette.ts");

  it("finds the viewer's files", () => expect(files).toContain("scene-view.ts"));

  it("no hard-coded hex or rgba colour outside palette.ts", () => {
    const found = files.flatMap((f) =>
      readFileSync(path.join(dir, f), "utf8")
        .split("\n")
        .flatMap((line, i) => (/#[0-9a-fA-F]{6}\b|rgba?\(/.test(line) ? [`${f}:${i + 1}: ${line.trim()}`] : [])),
    );
    expect(found).toEqual([]);
  });
});
