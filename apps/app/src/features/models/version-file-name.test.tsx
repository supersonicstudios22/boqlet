// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { VersionFileName } from "./version-file-name";

/** BUG-060: a 255-character file name is cut to its column and keeps the full name on hover. */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
});

describe("BUG-060 VersionFileName", () => {
  it("truncates a long name inside a bounded width and gives the full name as its title", () => {
    const name = `${"long-name-".repeat(25)}.ifc`;
    const host = document.createElement("div");
    root = createRoot(host);
    act(() => root!.render(<VersionFileName name={name} testId="version-file-1" />));
    const el = host.querySelector('[data-testid="version-file-1"]')!;
    expect(el.textContent).toBe(name);
    expect(el.getAttribute("title")).toBe(name);
    const classes = el.className.split(" ");
    expect(classes).toContain("truncate");
    expect(classes).toContain("block");
    expect(classes.some((c) => c.startsWith("max-w-"))).toBe(true);
  });
});
