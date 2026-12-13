// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import models from "../../../messages/en/models.json";

/** Review C-41: the version page says first whether the model is usable, then names kinds of elements plainly. */

vi.mock("next-intl", async () => {
  const { createTranslator, createFormatter } = await import("use-intl/core");
  return {
    useTranslations: (namespace: string) => createTranslator({ locale: "en", messages: { models } as never, namespace: namespace as never }),
    useFormatter: () => createFormatter({ locale: "en" }),
  };
});

const { InputCheckReport } = await import("./input-check-report");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
});

const guids = (n: number, prefix: string) => Array.from({ length: n }, (_, i) => `${prefix}${i}`);
/** The Duplex's shape: overlaps in pairs, flipped faces (repaired), placeholders. */
const DUPLEX = {
  ifcSchema: "IFC2X3",
  elementCount: 286,
  byClass: { IfcWallStandardCase: 57, IfcFurnishingElement: 61, IfcSomethingNew: 2 },
  checks: { overlap: 38, inconsistent_winding: 57, placeholder_value: 787 },
  checkDetails: [
    ...Array.from({ length: 38 }, (_, i) => ({ id: `o${i}`, code: "overlap", severity: "warning", elementIds: [`a${i}`, `b${i}`], message: "m" })),
    ...guids(57, "w").map((g) => ({ id: g, code: "inconsistent_winding", severity: "info", elementIds: [g], message: "m" })),
  ],
};

function render(summary: unknown) {
  const host = document.createElement("div");
  root = createRoot(host);
  act(() => root!.render(<InputCheckReport summary={summary as never} />));
  return host;
}

describe("InputCheckReport (review C-41)", () => {
  it("opens with the outcome: ready to measure, or how many problems may affect quantities", () => {
    const host = render(DUPLEX);
    const first = host.querySelector("[data-testid=input-check-report]")!.firstElementChild!;
    expect(first.getAttribute("data-testid")).toBe("check-summary");
    expect(first.textContent).toContain("Ready to measure, with 1 problem that may affect quantities: look at it before you rely on the numbers.");
    expect(render({ ...DUPLEX, checks: { placeholder_value: 3 }, checkDetails: [] }).querySelector("[data-testid=check-summary]")!.textContent).toContain(
      "Ready to measure: nothing found that affects quantities.",
    );
  });

  it("names element kinds plainly with the IFC class beside them, and an unknown class by its IFC name", () => {
    const host = render(DUPLEX);
    expect(host.querySelector("[data-testid=class-IfcFurnishingElement]")!.textContent).toBe("Furniture and fittingsIfcFurnishingElement61");
    expect(host.querySelector("[data-testid=class-IfcSomethingNew]")!.textContent).toBe("IfcSomethingNew2");
  });

  it("labels counts: pairs and elements for overlaps, elements otherwise; checks are folded under Details", () => {
    const host = render(DUPLEX);
    expect(host.querySelector("[data-testid=check-overlap] [data-testid=check-count]")!.textContent).toBe("38 pairs · 76 elements");
    expect(host.querySelector("[data-testid=check-inconsistent_winding] [data-testid=check-count]")!.textContent).toBe("57 elements");
    const checks = host.querySelector("[data-testid=checks]")!;
    expect(checks.tagName).toBe("DETAILS");
    expect(checks.querySelector("summary")!.textContent).toBe("Details: technical checks");
    // Those that may affect quantities first.
    expect(checks.querySelector("li")!.getAttribute("data-testid")).toBe("check-overlap");
  });
});
