import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Review C-45 (DEC-56), then D-09: every place that offers imperial says what imperial does (the key is still
 * `metricOnly`; since D-09 its text says quantities are shown and exported in imperial units, rules and edits keep theirs).
 */
const app = path.resolve(__dirname, "../..");
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const file = path.join(dir, name);
    if (statSync(file).isDirectory()) return name === "node_modules" || name.startsWith(".") ? [] : sources(file);
    return /\.tsx$/.test(name) && !/\.test\.tsx$/.test(name) ? [file] : [];
  });
}

describe("the unit-system choice (C-45, D-09)", () => {
  it("carries the note on what imperial does wherever imperial is offered", () => {
    const offering = [...sources(path.join(app, "app")), ...sources(path.join(app, "src"))].filter((f) => /["'`]imperial["'`]/.test(readFileSync(f, "utf8")) && /(option|options)/.test(readFileSync(f, "utf8")));
    const choices = offering.filter((f) => /<option value="imperial"|options=\{\["metric", "imperial"\]/.test(readFileSync(f, "utf8")));
    expect(choices.length).toBeGreaterThanOrEqual(5);
    for (const f of choices) expect(readFileSync(f, "utf8"), path.relative(app, f)).toContain('useTranslations("common")("metricOnly")');
  });
});
