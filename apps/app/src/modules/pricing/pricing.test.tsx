// @vitest-environment jsdom
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import common from "../../../messages/en/common.json";
import errors from "../../../messages/en/errors.json";
import pricing from "../../../messages/en/pricing.json";
import { extensions, resetExtensions } from "@/extensions/registry";
import type { Estimate } from "./api";
import { estimateTree, sectionPathOf } from "./estimate-tree";
import { PRICING, pricingOn, registerPricing } from "./register";
import { emptyDraft, toInput } from "./rate-list";
import { importBatch, itemInput } from "./pricebooks";
import { unitKey } from "./pick-price";

/** D-60 / F20: the pricing module's frontend, alone (the core's tests never import it, P36). */

vi.mock("next/dynamic", () => ({ default: () => () => null }));

const org = { id: "o1", name: "Acme", slug: "acme", planId: "pro", settings: {} };
const on = { org, modules: { pricing: { orgs: ["o1"] } } };
const off = { org, modules: {} };

const estimate: Estimate = {
  boqId: "b1",
  runId: "r1",
  grouping: "acme",
  currency: "EUR",
  canEdit: false,
  date: "2026-12-01",
  lines: [
    { lineKey: "a", positionNo: "2.1.1", itemCode: "2.1", sectionPath: [{ code: "2", title: "Walls" }, { code: "2.1", title: "Brick" }], description: "Brick wall", unit: "m2", quantity: 10, rate: "12.50", amount: "125.00", source: { kind: "rateList" }, priceDate: "2026-01-01" },
    { lineKey: "b", positionNo: "2.1", itemCode: "2", sectionPath: [{ code: "2", title: "Walls" }], description: "Lintel", unit: "m", quantity: 3, rate: null, amount: null },
    { lineKey: "c", positionNo: "1", sectionPath: [], description: "Unclassified line", unit: "pcs", quantity: null, rate: null, amount: null, otherCurrency: true },
  ],
  sections: [
    { path: "2", code: "2", title: "Walls", depth: 0, net: "125.00", unpricedLines: 1 },
    { path: "2/2.1", code: "2.1", title: "Brick", depth: 1, net: "125.00", unpricedLines: 0 },
    { path: "~", code: "~", title: "", depth: 0, net: "0.00", unpricedLines: 1 },
  ],
  totals: { net: "125.00", unpricedLines: 2, tax: null, gross: null },
};

describe("the estimate as a tree", () => {
  it("nests sections in the API's order with the lines directly in each; it adds nothing up", () => {
    const tree = estimateTree(estimate);
    expect(tree.map((n) => n.section.path)).toEqual(["2", "~"]);
    expect(tree[0]!.lines.map((l) => l.lineKey)).toEqual(["b"]);
    expect(tree[0]!.children.map((n) => [n.section.path, n.lines.map((l) => l.lineKey)])).toEqual([["2/2.1", ["a"]]]);
    expect(tree[1]!.lines.map((l) => l.lineKey)).toEqual(["c"]);
    expect(sectionPathOf(estimate.lines[2]!)).toBe("~");
  });
});

describe("registration", () => {
  beforeEach(() => resetExtensions());

  it("shows only for an org that GET /me lists under modules.pricing.orgs", () => {
    expect(pricingOn(on)).toBe(true);
    expect(pricingOn(off)).toBe(false);
    expect(pricingOn({ org, modules: { pricing: { orgs: ["other"] } } })).toBe(false);
    expect(pricingOn({ org })).toBe(false);
  });

  it("registers the Pricing tab, the settings section and the nav entry; the tab only for lead, estimator, approver", () => {
    registerPricing();
    const tab = extensions("boq.workspaceTabs").find((t) => t.id === PRICING.tab)!;
    const ctx = { ...on, role: "member" as const, can: () => true };
    expect(tab.visible!({ ...ctx, projectPermissions: { share: true } })).toBe(true);
    expect(tab.visible!({ ...ctx, projectPermissions: { seeAudit: true } })).toBe(true);
    expect(tab.visible!({ ...ctx, projectPermissions: { view: true } })).toBe(false);
    expect(tab.visible!({ ...ctx, ...off, projectPermissions: { share: true } })).toBe(false);
    const section = extensions("settings.orgSections").find((s) => s.path === PRICING.section)!;
    expect(section.visible!(ctx)).toBe(true);
    expect(section.visible!({ ...ctx, ...off })).toBe(false);
    expect(extensions("nav.orgItems").map((n) => n.href)).toEqual(["/settings/pricing"]);
  });
});

describe("the rate list's input", () => {
  it("sends the typed fields; blanks are left to the API's defaults (the org's currency, today)", () => {
    expect(toInput({ ...emptyDraft(), code: " 2.1 ", unit: "m2", rate: "12,5" })).toEqual({ code: "2.1", unit: "m2", rate: "12,5" });
    expect(toInput({ id: "x", code: "2.1", unit: "m2", rate: "1", description: "Brick", currency: "EUR", validFrom: "2026-01-01" }))
      .toEqual({ id: "x", code: "2.1", unit: "m2", rate: "1", description: "Brick", currency: "EUR", validFrom: "2026-01-01" });
  });
});

describe("pricebooks (F20 section 1)", () => {
  it("an item's price date is sent only when typed: the API sets it when the rate changes", () => {
    const draft = { ref: " R-1 ", description: "Brick wall", unit: "m2", rate: "12,50", trade: "", priceDate: "", notes: "" };
    expect(itemInput(draft)).toEqual({ ref: "R-1", description: "Brick wall", unit: "m2", rate: "12,50", trade: "", notes: "" });
    expect(itemInput({ ...draft, id: "i1", priceDate: "2026-03-31" })).toMatchObject({ id: "i1", priceDate: "2026-03-31" });
  });

  it("an import applies its new and changed items; the items the file lacks only when asked", () => {
    const result = { upsert: [{ description: "A", unit: "m2", rate: "1.00" }], delete: ["x", "y"], problems: [], summary: { added: 1, changed: 0, removed: 2 } };
    expect(importBatch(result, false)).toEqual({ upsert: result.upsert, delete: [] });
    expect(importBatch(result, true).delete).toEqual(["x", "y"]);
  });

  it("units match as the API matches them: case, spaces and m² = m2 don't matter", () => {
    expect(unitKey(" M² ")).toBe("m2");
    expect(unitKey("m^3")).toBe(unitKey("m³"));
    expect(unitKey("m2")).not.toBe(unitKey("m3"));
  });
});

describe("error texts", () => {
  it("every code the module's Java answers has a text, in the module's catalogue or the core's", () => {
    const dir = path.resolve(__dirname, "../../../../../services/api/src/main/java/com/boqlet/pricing");
    const codes = new Set<string>();
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".java"))) {
      const s = readFileSync(path.join(dir, f), "utf8");
      for (const m of s.matchAll(/HttpStatus\.[A-Z_]+,\s*"([a-z][a-z_]*)"/g)) codes.add(m[1]!);
      for (const m of s.matchAll(/invalid\(\s*"([a-z][a-z_]*)"/g)) codes.add(m[1]!);
    }
    expect(codes.size).toBeGreaterThan(3);
    const missing = [...codes].filter((c) => !(c in pricing.errors) && !(c in errors.codes)).sort();
    expect(missing).toEqual([]);
  });
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let mounted: { root: Root; el: HTMLElement } | null = null;
function render(ui: ReactNode) {
  const el = document.createElement("div");
  document.body.appendChild(el);
  const root = createRoot(el);
  act(() =>
    root.render(
      <NextIntlClientProvider locale="en" messages={{ common, errors, pricing }} timeZone="UTC">
        {ui}
      </NextIntlClientProvider>,
    ),
  );
  mounted = { root, el };
  return el;
}
afterEach(() => {
  if (!mounted) return;
  const { root, el } = mounted;
  act(() => root.unmount());
  el.remove();
  mounted = null;
});

describe("the Pricing tab's table", () => {
  it("shows the API's amounts, a subtotal per section and the total; unpriced lines say why", async () => {
    const { EstimateTable, EstimateHeader } = await import("./estimate-tab");
    const el = render(
      <>
        <EstimateHeader estimate={estimate} />
        <EstimateTable estimate={estimate} />
      </>,
    );
    const text = (id: string) => el.querySelector(`[data-testid="${id}"]`)?.textContent ?? "";
    expect(text("pricing-amount-a")).toBe("125.00");
    expect(text("pricing-subtotal-2")).toContain("Subtotal Walls");
    expect(text("pricing-subtotal-2")).toContain("125.00");
    expect(text("pricing-subtotal-~")).toContain("Subtotal Unclassified");
    expect(text("pricing-total")).toBe("125.00");
    expect(text("pricing-unpriced")).toBe("2 lines without a price");
    expect(text("pricing-line-b")).toContain("Without a price");
    expect(text("pricing-line-c")).toContain("Rate list entry in another currency");
    expect(text("pricing-line-c")).toContain("to confirm");
    expect(text("pricing-line-a")).toContain("Rate list");
  });
});

// ───────────────────────────── WP-D16: vendors (F17) ─────────────────────────────

vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, replace: () => {} }), usePathname: () => "/vendor/requests", useSearchParams: () => new URLSearchParams() }));

describe("registration of vendors (D-62)", () => {
  beforeEach(() => resetExtensions());

  it("adds the vendor area and its account kind, and the admin console's Vendors section", () => {
    registerPricing();
    expect(extensions("area.routes").map((a) => a.path)).toEqual(["vendor"]);
    expect(extensions("account.kinds")).toEqual([{ kind: "vendor", home: "/vendor" }]);
    expect(extensions("admin.sections").map((s) => s.path)).toEqual(["vendors"]);
  });

  it("trades are typed as a comma-separated list", async () => {
    const { tradesOf } = await import("./vendors");
    expect(tradesOf(" Concrete, drywall ,, Tiles ")).toEqual(["Concrete", "drywall", "Tiles"]);
  });
});
