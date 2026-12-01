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

// ───────────────────────────── WP-D16: vendors (F17) and offer requests (F11) ─────────────────────────────

vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, replace: () => {} }), usePathname: () => "/vendor/requests", useSearchParams: () => new URLSearchParams() }));

describe("registration of vendors and offers (D-62, D-63)", () => {
  beforeEach(() => resetExtensions());

  it("adds the Offers tab for the estimate's roles, Request offers on ticked lines, the vendor area and its account kind, the admin section and the notification kinds", () => {
    registerPricing();
    const offers = extensions("boq.workspaceTabs").find((t) => t.id === PRICING.offersTab)!;
    const ctx = { ...on, role: "member" as const, can: () => true };
    expect(offers.visible!({ ...ctx, projectPermissions: { share: true } })).toBe(true);
    expect(offers.visible!({ ...ctx, projectPermissions: { view: true } })).toBe(false);
    expect(offers.visible!({ ...ctx, ...off, projectPermissions: { share: true } })).toBe(false);
    expect(extensions("sheet.selectionActions").map((a) => a.id)).toEqual(["pricing-request-offers"]);
    expect(extensions("area.routes").map((a) => a.path)).toEqual(["vendor"]);
    expect(extensions("account.kinds")).toEqual([{ kind: "vendor", home: "/vendor" }]);
    expect(extensions("admin.sections").map((s) => s.path)).toEqual(["vendors"]);
    const kinds = extensions("notifications.kinds");
    expect(kinds.map((k) => k.kind)).toContain("pricing.offer_submitted");
    for (const k of kinds) expect(pricing.notifications).toHaveProperty(k.messageKey.replace("pricing.notifications.", ""));
  });

  it("trades are typed as a comma-separated list", async () => {
    const { tradesOf } = await import("./vendors");
    expect(tradesOf(" Concrete, drywall ,, Tiles ")).toEqual(["Concrete", "drywall", "Tiles"]);
  });
});

// react-query resolves the workspace root's React in unit tests (as name-proposals.test.tsx says): queries read what a
// test put in `mockQueries` by key; writes do nothing.
const mockQueries = vi.hoisted(() => new Map<string, unknown>());
// Base UI too resolves the root's React here: plain elements stand in (styling props dropped).
const mockPlain = vi.hoisted(() => (props: Record<string, unknown>) => Object.fromEntries(Object.entries(props).filter(([k]) => !["variant", "size", "render"].includes(k))));
vi.mock("@/components/ui/button", () => ({ Button: (props: Record<string, unknown>) => <button {...mockPlain(props)} /> }));
vi.mock("@/components/ui/badge", () => ({ Badge: (props: Record<string, unknown>) => <span {...mockPlain(props)} /> }));
vi.mock("@/components/ui/input", () => ({ Input: (props: Record<string, unknown>) => <input {...mockPlain(props)} /> }));
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DialogContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DialogHeader: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DialogFooter: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children: ReactNode }) => <h2>{children}</h2>,
  DialogDescription: ({ children }: { children: ReactNode }) => <p>{children}</p>,
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: ({ queryKey }: { queryKey: readonly unknown[] }) => ({ data: mockQueries.get(JSON.stringify(queryKey)), isError: false, error: null, refetch: () => {} }),
  useMutation: () => ({ mutate: () => {}, isPending: false, isError: false, isSuccess: false, error: null }),
  useQueryClient: () => ({ invalidateQueries: () => {}, setQueryData: () => {} }),
}));

async function withQueries(fill: (set: (key: readonly unknown[], data: unknown) => void) => void, ui: ReactNode) {
  mockQueries.clear();
  fill((key, data) => mockQueries.set(JSON.stringify(key), data));
  return render(ui);
}

describe("the vendor's request page (F11 vendor side)", () => {
  const detail = {
    invitationId: "i1", firmName: "Acme", requestName: "Shell", deadline: null, requestStatus: "open" as const, status: "viewed" as const,
    message: "Please price by Friday", currency: "EUR", allowPartial: true, currentUpdate: 1, updateSummary: { added: 1, changed: 2, removed: 0 }, canEdit: true,
  };
  const lines = [
    { lineKey: "a", positionNo: "1.1", code: "B.01", description: "Wall", unit: "m2", quantity: 10, changedInUpdate: "changed" as const },
    { lineKey: "b", positionNo: "1.2", description: "Allowance", unit: "item", quantity: null },
  ];
  const offer = { id: "o1", update: 1, status: "draft" as const, lines: [{ lineKey: "a", rate: "12.50", amount: "125.00", remembered: true, carried: true, pricebookItemId: "p1" }], total: "125.00", missingRates: 0 };

  it("shows the firm's message, the update, the lines with their rates, and the actions while the request takes offers", async () => {
    const { VendorRequest } = await import("./vendor-requests");
    const { offerKeys } = await import("./api");
    const el = await withQueries((set) => {
      set(offerKeys.myRequest("i1"), detail);
      set(offerKeys.myLines("i1"), lines);
      set(offerKeys.myOffer("i1"), offer);
    }, <VendorRequest invitationId="i1" />);
    expect(el.textContent).toContain("Please price by Friday");
    expect(el.querySelector('[data-testid="vendor-request-update"]')?.textContent).toContain("1 added, 2 changed, 0 removed");
    expect((el.querySelector('[data-testid="vendor-line-1.1"] input') as HTMLInputElement).value).toBe("12.50");
    expect(el.querySelector('[data-testid="vendor-line-1.1"]')?.textContent).toContain("Remembered");
    expect(el.querySelector('[data-testid="vendor-line-1.2"]')?.textContent).toContain("To be confirmed");
    expect(el.querySelector('[data-testid="vendor-offer-fill"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="vendor-offer-submit"]')).not.toBeNull();
  });

  it("is read-only once the request no longer takes offers", async () => {
    const { VendorRequest } = await import("./vendor-requests");
    const { offerKeys } = await import("./api");
    const el = await withQueries((set) => {
      set(offerKeys.myRequest("i2"), { ...detail, invitationId: "i2", requestStatus: "closed", canEdit: false });
      set(offerKeys.myLines("i2"), lines);
      set(offerKeys.myOffer("i2"), offer);
    }, <VendorRequest invitationId="i2" />);
    expect(el.querySelector('[data-testid="vendor-request-readonly"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="vendor-offer-submit"]')).toBeNull();
    expect(el.querySelector('[data-testid="vendor-line-1.1"] input')).toBeNull();
  });
});

describe("the comparison (F11 section 3)", () => {
  it("shows every vendor's rates and totals, lowest, median and our estimate; Use these rates only for lines still in the run with the same unit", async () => {
    const { ComparisonView } = await import("./offers-tab");
    const { offerKeys, pricingKeys } = await import("./api");
    const request = { id: "r1", projectId: "p1", boqId: "b1", name: "Shell", status: "open" as const, currentUpdate: 0, currency: "EUR" };
    const comparison = {
      requestId: "r1", update: 0, currency: "EUR", estimateTotal: "110.00",
      vendors: [
        { invitationId: "i1", companyName: "Alpha", offerId: "f1", total: "100.00", rank: 1, complete: true },
        { invitationId: "i2", companyName: "Beta", offerId: "f2", total: "120.00", rank: 2, complete: false },
      ],
      lines: [
        { line: { lineKey: "a", positionNo: "1", description: "Wall", unit: "m2", quantity: 10 }, lowest: "10.00", median: "11.00", estimate: "11.00",
          rates: [{ invitationId: "i1", rate: "10.00", amount: "100.00", flags: ["lowest"] }, { invitationId: "i2", rate: "12.00", amount: "120.00", flags: [] }] },
        { line: { lineKey: "gone", positionNo: "2", description: "Removed since", unit: "m", quantity: 1 }, lowest: "5.00", median: "5.00", estimate: null,
          rates: [{ invitationId: "i1", rate: "5.00", amount: "5.00", flags: [] }, { invitationId: "i2", rate: null, amount: null, flags: ["missing"] }] },
      ],
    };
    const el = await withQueries((set) => {
      set(offerKeys.comparison("r1", false), comparison);
      set([...pricingKeys.estimate("b1", undefined), "run1"], { ...estimate, boqId: "b1", canEdit: true, lines: [{ ...estimate.lines[0]!, lineKey: "a", unit: "m²" }] });
    }, <ComparisonView request={request} boqId="b1" runId="run1" />);
    const line = el.querySelector('[data-testid="pricing-comparison-line-1"]')!.textContent!;
    expect(line).toContain("10.00");
    expect(line).toContain("12.00");
    expect(line).toContain("11.00");
    expect(el.querySelector('[data-testid="pricing-comparison-line-2"]')!.textContent).toContain("Missing");
    expect(el.querySelector('[data-testid="pricing-comparison-totals"]')!.textContent).toContain("Rank 1");
    expect(el.querySelector('[data-testid="pricing-comparison-totals"]')!.textContent).toContain("Incomplete");
    // Line "gone" is no longer in the run: only line "a" (m² = m2) can take Alpha's rate.
    expect(el.querySelector('[data-testid="pricing-use-rates-Alpha"]')!.textContent).toContain("(1)");
  });
});
