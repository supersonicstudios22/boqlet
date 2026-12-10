// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import library from "../../../messages/en/library.json";
import type { PresetInputInfo } from "./newer-presets";

/** Review E-36 (N-42): in the BoQ header, three newer library versions take one line with a "Review" disclosure. */
vi.mock("next-intl", async () => {
  const { createTranslator } = await import("use-intl/core");
  return { useTranslations: (namespace: string) => createTranslator({ locale: "en", messages: { library } as never, namespace: namespace as never }) };
});
vi.mock("@/components/ui/button", () => ({
  Button: (props: Record<string, unknown>) => <button {...Object.fromEntries(Object.entries(props).filter(([k]) => k !== "variant" && k !== "size"))} />,
}));
const { NewerPresets } = await import("./newer-presets");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});
const info = (kind: PresetInputInfo["kind"], versionId: string): PresetInputInfo => ({ versionId, presetId: `p-${versionId}`, kind, layer: "org", name: `Firm ${kind}`, archived: false, number: 1, newerVersionAvailable: 2, latestVersionId: `${versionId}-2` });
const three = [info("rule_set", "r"), info("classification", "c"), info("dictionary", "d")];
const mount = (list: PresetInputInfo[], compact: boolean) => {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(<NewerPresets list={list} ids={{}} editable onUse={() => {}} testId="newer" compact={compact} />));
  return host;
};

describe("NewerPresets compact", () => {
  it("three notices: one summary line with the count; the rows inside the disclosure", () => {
    const host = mount(three, true);
    const box = host.querySelector<HTMLDetailsElement>("[data-testid=newer]")!;
    expect(box.tagName).toBe("DETAILS");
    expect(box.open).toBe(false);
    expect(host.querySelector("[data-testid=newer-summary]")!.textContent).toBe("3 library presets have a newer version or are archived Review");
    expect(box.querySelectorAll("[data-testid=newer-row]")).toHaveLength(3);
  });

  it("one notice stays its own line; without compact every notice is a row (Library, project settings)", () => {
    expect(mount([three[0]!], true).querySelector("[data-testid=newer]")!.tagName).toBe("DIV");
    act(() => root?.unmount());
    const host = mount(three, false);
    expect(host.querySelector("[data-testid=newer]")!.tagName).toBe("DIV");
    expect(host.querySelectorAll("[data-testid=newer-row]")).toHaveLength(3);
  });

  // QA BUG-125: `<ul role="status">` is no list any more, so its items had no list (axe `listitem`, serious).
  it("every list item is in a list that keeps its role: the status role is on a wrapper", () => {
    for (const compact of [false, true]) {
      const host = mount(three, compact);
      const rows = [...host.querySelectorAll("li")];
      expect(rows).toHaveLength(3);
      expect(rows.every((li) => li.parentElement!.tagName === "UL" && !li.parentElement!.hasAttribute("role"))).toBe(true);
      expect(host.querySelector("[data-testid=newer]")!.getAttribute("role")).toBe("status");
      act(() => root?.unmount());
    }
  });
});
