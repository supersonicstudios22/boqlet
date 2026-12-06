// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_PALETTE, type ViewerPalette } from "./palette";
import { useViewerPalette } from "./use-viewer-palette";

/**
 * QA BUG-100: the viewer read the page's colours while React rendered the theme switch, before the theme
 * provider had put the new theme's class on <html>: it was always one switch behind.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.documentElement.className = "";
  document.body.innerHTML = "";
});

const LIGHT = DEFAULT_PALETTE;
const DARK: ViewerPalette = { ...DEFAULT_PALETTE, clear: 0x111111 };
/** The page's colours as its stylesheet gives them: by the class on <html>. */
const read = () => (document.documentElement.classList.contains("dark") ? DARK : LIGHT);

function Probe({ seen }: { seen: ViewerPalette[] }) {
  seen.push(useViewerPalette(read));
  return null;
}

describe("the viewer's palette", () => {
  it("follows the theme class on <html> when it changes after the render, both ways", async () => {
    const seen: ViewerPalette[] = [];
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root!.render(<Probe seen={seen} />));
    expect(seen.at(-1)).toBe(LIGHT);

    // The theme provider's effect: the class changes with no render of the viewer.
    await act(async () => document.documentElement.classList.add("dark"));
    expect(seen.at(-1)).toBe(DARK);

    await act(async () => document.documentElement.classList.remove("dark"));
    expect(seen.at(-1)).toBe(LIGHT);
  });

  it("keeps the same palette object while the colours stay the same", async () => {
    const seen: ViewerPalette[] = [];
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root!.render(<Probe seen={seen} />));
    const renders = seen.length;
    await act(async () => document.documentElement.classList.add("something-else"));
    expect(seen).toHaveLength(renders);
  });
});
