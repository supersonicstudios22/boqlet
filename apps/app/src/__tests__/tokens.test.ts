import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Spot-check of design.md's colour tables against the tokens actually shipped in app/globals.css: values and
 * WCAG 2.2 AA contrast for the app (light and dark, P64) and the signed-out pages' fixed look (P66).
 */
const css = readFileSync(path.resolve(__dirname, "../../app/globals.css"), "utf8");

function block(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  const body = css.slice(start, css.indexOf("\n}", start));
  const vars: Record<string, string> = {};
  for (const m of body.matchAll(/--([\w-]+):\s*([^;]+);/g)) vars[m[1]!] = m[2]!.trim();
  return vars;
}
const root = block(":root");
const dark = { ...root, ...block(".dark") };
const marketing = { ...root, ...block(':root:has([data-ui="marketing"])') };
const band = { ...marketing, ...block(':root:has([data-ui="marketing"]) .mk-dark') };

function resolve(vars: Record<string, string>, name: string): string {
  let value = vars[name];
  for (let i = 0; value?.startsWith("var(") && i < 5; i++) value = vars[value.slice(6, -1)];
  if (!value || !/^#[0-9a-f]{6}$/i.test(value)) throw new Error(`--${name} is not a hex colour: ${value}`);
  return value.toLowerCase();
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
function contrast(a: string, b: string): number {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1! + 0.05) / (l2! + 0.05);
}

describe("light theme tokens (P64)", () => {
  const bg = resolve(root, "background");
  it("uses the Technical palette", () => {
    expect(bg).toBe("#f6f6f7");
    expect(resolve(root, "panel")).toBe("#ffffff");
    expect(resolve(root, "foreground-strong")).toBe("#18181b");
    expect(resolve(root, "action")).toBe("#6d4aff");
    expect(resolve(root, "status-derived")).toBe("#2461e6");
    expect(resolve(root, "destructive")).toBe("#c62423");
    expect(root.radius).toBe("3px");
  });
  it.each([
    ["foreground", 12],
    ["muted-foreground", 4.5],
    ["link", 4.5],
    ["destructive", 4.5],
    ["status-error", 4.5],
    ["status-attention", 4.5],
    ["status-manual", 4.5],
  ])("%s is readable as text on the page (≥ %s)", (token, min) => {
    expect(contrast(resolve(root, token), bg)).toBeGreaterThanOrEqual(min);
    expect(contrast(resolve(root, token), resolve(root, "panel"))).toBeGreaterThanOrEqual(min);
  });
  it("input borders and focus reach 3:1 against the control and the page", () => {
    for (const ground of ["control", "background"]) {
      expect(contrast(resolve(root, "input"), resolve(root, ground))).toBeGreaterThanOrEqual(3);
      expect(contrast(resolve(root, "ring"), resolve(root, ground))).toBeGreaterThanOrEqual(3);
    }
  });
  it("TF-163: secondary text stays readable on the selected-row and muted fills", () => {
    expect(contrast(resolve(root, "muted-foreground"), resolve(root, "selection"))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(resolve(root, "muted-foreground"), resolve(root, "muted"))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(resolve(dark, "muted-foreground"), resolve(dark, "selection"))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(resolve(dark, "muted-foreground"), resolve(dark, "muted"))).toBeGreaterThanOrEqual(4.5);
  });
});

describe("P55: the brand purple is the interactive accent", () => {
  it.each([
    ["light", root],
    ["dark", dark],
    ["signed-out", marketing],
  ])("%s: the primary, the active tab or nav item and blue status text stay AA", (_theme, vars) => {
    const bg = resolve(vars, "background");
    expect(contrast(resolve(vars, "action-foreground"), resolve(vars, "action"))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(resolve(vars, "action-foreground"), resolve(vars, "action-hover"))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(resolve(vars, "link"), resolve(vars, "selection"))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(resolve(vars, "link"), resolve(vars, "muted"))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(resolve(vars, "status-derived"), bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(resolve(vars, "status-change"), bg)).toBeGreaterThanOrEqual(4.5);
  });
});

describe("dark theme tokens (P64)", () => {
  const bg = resolve(dark, "background");
  it("uses the Technical dark palette", () => {
    expect(bg).toBe("#18181a");
    expect(resolve(dark, "panel")).toBe("#1f1f22");
    expect(resolve(dark, "foreground")).toBe("#d4d4d8");
    expect(resolve(dark, "link")).toBe("#c7b8ff");
    expect(resolve(dark, "status-derived")).toBe("#7fb4ff");
  });
  it.each([
    ["foreground", 10],
    ["muted-foreground", 4.5],
    ["link", 4.5],
    ["destructive", 4.5],
    ["status-attention", 4.5],
    ["status-manual", 4.5],
  ])("%s is readable as text on the dark page and panel (≥ %s)", (token, min) => {
    expect(contrast(resolve(dark, token), bg)).toBeGreaterThanOrEqual(min);
    expect(contrast(resolve(dark, token), resolve(dark, "panel"))).toBeGreaterThanOrEqual(min);
  });
  it("input borders and focus reach 3:1", () => {
    expect(contrast(resolve(dark, "input"), resolve(dark, "control"))).toBeGreaterThanOrEqual(3);
    expect(contrast(resolve(dark, "ring"), bg)).toBeGreaterThanOrEqual(3);
  });
});

describe("P66: the signed-out pages' fixed look", () => {
  it("uses the brief's palette, with muted tuned to 4.5:1 on the grey", () => {
    expect(resolve(marketing, "background")).toBe("#ffffff");
    expect(resolve(marketing, "mk-bg-subtle")).toBe("#f6f6f7");
    expect(resolve(marketing, "border")).toBe("#e4e4e7");
    expect(resolve(marketing, "foreground")).toBe("#18181b");
    expect(resolve(marketing, "muted-foreground")).toBe("#6a6a73");
    expect(resolve(marketing, "action")).toBe("#6d4aff");
  });
  it.each(["foreground", "muted-foreground", "link", "destructive"])("%s is readable on white and on #F6F6F7", (token) => {
    expect(contrast(resolve(marketing, token), resolve(marketing, "mk-bg"))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(resolve(marketing, token), resolve(marketing, "mk-bg-subtle"))).toBeGreaterThanOrEqual(4.5);
  });
  it("the dark band's text is readable on its page and panel; its purple is a mark (3:1)", () => {
    for (const ground of ["background", "panel"]) {
      for (const token of ["foreground", "foreground-strong", "muted-foreground", "link", "status-derived", "warning"])
        expect(contrast(resolve(band, token), resolve(band, ground)), `${token} on ${ground}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(resolve(band, "selection-bar"), resolve(band, ground))).toBeGreaterThanOrEqual(3);
    }
    expect(contrast(resolve(band, "muted-foreground"), resolve(band, "selection"))).toBeGreaterThanOrEqual(4.5);
  });
});
