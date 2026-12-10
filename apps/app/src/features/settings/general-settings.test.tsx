// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import settings from "../../../messages/en/settings.json";
import errors from "../../../messages/en/errors.json";

/** TF-098 (F14, F09 §4): a feature the plan doesn't include can't be switched on in General settings. */

vi.mock("next-intl", async () => {
  const { createTranslator } = await import("use-intl/core");
  return { useTranslations: (namespace: string) => createTranslator({ locale: "en", messages: { settings, errors } as never, namespace: namespace as never }) };
});
const saved = vi.hoisted(() => ({ error: null as unknown }));
vi.mock("@tanstack/react-query", () => ({ useMutation: () => ({ mutate: vi.fn(), isPending: false, error: saved.error, isError: saved.error !== null }), useQueryClient: () => ({}) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: vi.fn() }));
vi.mock("@/api/client", () => ({ api: {} }));
vi.mock("@/components/errors/use-error-message", () => ({ useErrorMessage: () => () => "" }));
const plain = (tag: string) => {
  function Plain(props: Record<string, unknown>) {
    const { children, ...rest } = props as { children?: ReactNode };
    const clean = Object.fromEntries(Object.entries(rest).filter(([k]) => !["variant", "size", "render", "nativeButton", "label", "hint", "error"].includes(k)));
    return tag === "input" ? <input {...clean} /> : tag === "select" ? <select {...clean}>{children}</select> : <div {...clean}>{children}</div>;
  }
  return Plain;
};
vi.mock("@/components/field", () => ({
  Field: ({ id, error, children }: { id: string; error?: ReactNode; children?: ReactNode }) => (
    <div>
      {children}
      {error ? <p data-field-error={id}>{error}</p> : null}
    </div>
  ),
}));
vi.mock("@/components/native-select", () => ({ NativeSelect: plain("select") }));
vi.mock("@/components/ui/button", () => ({ Button: plain("div") }));
vi.mock("@/components/ui/input", () => ({ Input: plain("input") }));
// Review C-29: country and currency are pickers (their own test, code-pickers.test.tsx).
vi.mock("@/features/orgs/code-pickers", () => ({ CountryPicker: plain("input"), CurrencyPicker: plain("input") }));
vi.mock("@/components/ui/alert-dialog", () => {
  const D = plain("div");
  return { AlertDialog: D, AlertDialogAction: D, AlertDialogCancel: D, AlertDialogContent: D, AlertDialogDescription: D, AlertDialogFooter: D, AlertDialogHeader: D, AlertDialogTitle: D, AlertDialogTrigger: D };
});
const plan = vi.hoisted(() => ({
  limits: {} as Record<string, unknown>,
  approvalOn: false,
  bsddOn: false,
  platformAllows: undefined as { bsddLookup: boolean; aiNameSuggestions: boolean } | undefined,
  numberFormat: undefined as { decimal?: string; thousands?: string } | undefined,
}));
vi.mock("@/features/orgs/org-context", () => ({
  rememberOrg: vi.fn(),
  useOrg: () => ({
    org: { id: "o1", name: "Acme", slug: "acme", settings: { approvalRequired: plan.approvalOn, bsddLookup: plan.bsddOn, numberFormat: plan.numberFormat }, platformAllows: plan.platformAllows },
    can: () => true,
  }),
}));
// Review D-29: the preset policy reads the Library (its own query); not part of this test.
vi.mock("./preset-policy", () => ({ PresetPolicyFields: () => null }));
// Review D-48: the data export reads its own list; not part of this test.
vi.mock("./data-export", () => ({ DataExport: () => null }));
vi.mock("@/api/hooks/billing", () => ({ useEntitlements: () => ({ data: { planId: "x", limits: plan.limits, usage: {} } }) }));

const { GeneralSettings, withDecimal } = await import("./general-settings");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  saved.error = null;
  plan.numberFormat = undefined;
});
function approvalBox() {
  const host = document.createElement("div");
  root = createRoot(host);
  act(() => root!.render(<GeneralSettings />));
  return host.querySelector<HTMLInputElement>("#org-approval")!;
}

describe("TF-098 approval toggle and the plan", () => {
  it("can't be switched on when the plan has no review and approval", () => {
    plan.limits = { approvalWorkflow: false };
    plan.approvalOn = false;
    expect(approvalBox().disabled).toBe(true);
  });
  it("can be switched on when the plan has it", () => {
    plan.limits = { approvalWorkflow: true };
    plan.approvalOn = false;
    expect(approvalBox().disabled).toBe(false);
  });
  it("can still be switched off after a downgrade", () => {
    plan.limits = { approvalWorkflow: false };
    plan.approvalOn = true;
    expect(approvalBox().disabled).toBe(false);
  });
});

/** Review E-29 (D210): a name source the platform admin hasn't allowed is shown off and can't be switched on. */
describe("review E-29 name lookups behind the platform switch", () => {
  function render() {
    const host = document.createElement("div");
    root = createRoot(host);
    act(() => root!.render(<GeneralSettings />));
    return host;
  }
  it("disables both toggles with a note while the platform doesn't allow them, even one the org had on", () => {
    plan.platformAllows = { bsddLookup: false, aiNameSuggestions: false };
    plan.bsddOn = true;
    const host = render();
    const bsdd = host.querySelector<HTMLInputElement>("#org-bsdd-lookup")!;
    const ai = host.querySelector<HTMLInputElement>("#org-ai-names")!;
    expect([bsdd.disabled, bsdd.checked, ai.disabled, ai.checked]).toEqual([true, false, true, false]);
    expect(host.querySelector("#org-bsdd-lookup-hint")!.textContent).toBe(settings.general.notAllowedByPlatform);
  });
  it("enables the source the platform allows, as before", () => {
    plan.platformAllows = { bsddLookup: true, aiNameSuggestions: false };
    plan.bsddOn = true;
    const host = render();
    const bsdd = host.querySelector<HTMLInputElement>("#org-bsdd-lookup")!;
    expect([bsdd.disabled, bsdd.checked]).toEqual([false, true]);
    expect(host.querySelector("#org-bsdd-lookup-hint")!.textContent).toBe(settings.general.bsddLookupHint);
    expect(host.querySelector<HTMLInputElement>("#org-ai-names")!.disabled).toBe(true);
  });
});

/** QA BUG-017: the decimal mark is not offered as the thousands separator, so the two can't be the same. */
describe("QA BUG-017 decimal and thousands marks differ", () => {
  function render() {
    const host = document.createElement("div");
    root = createRoot(host);
    act(() => root!.render(<GeneralSettings />));
    const decimal = host.querySelector<HTMLSelectElement>("#org-decimal")!;
    const thousands = host.querySelector<HTMLSelectElement>("#org-thousands")!;
    const offered = () => [...thousands.options].map((o) => o.value);
    const choose = (select: HTMLSelectElement, value: string) =>
      act(() => {
        select.value = value;
        select.dispatchEvent(new Event("change", { bubbles: true }));
      });
    return { host, decimal, thousands, offered, choose };
  }
  it("the Thousands list leaves out the chosen decimal mark", () => {
    plan.numberFormat = { decimal: ".", thousands: "," };
    const { decimal, offered, choose } = render();
    expect(offered()).toEqual(["\u202F", " ", ",", "'", ""]);
    choose(decimal, ",");
    expect(offered()).not.toContain(",");
    expect(offered()).toContain(".");
  });
  it("switching Decimal onto the thousands mark moves Thousands to the mark Decimal left", () => {
    plan.numberFormat = { decimal: ".", thousands: "," };
    const { decimal, thousands, choose } = render();
    choose(decimal, ",");
    expect([decimal.value, thousands.value]).toEqual([",", "."]);
    choose(decimal, ".");
    expect([decimal.value, thousands.value]).toEqual([".", ","]);
  });
  it("another thousands mark stays when Decimal changes", () => {
    plan.numberFormat = { decimal: ".", thousands: "'" };
    const { decimal, thousands, choose } = render();
    choose(decimal, ",");
    expect(thousands.value).toBe("'");
  });
  it("the pure helper does the same", () => {
    expect(withDecimal({ decimal: ".", thousands: "," }, ",")).toEqual({ decimal: ",", thousands: "." });
    expect(withDecimal({ thousands: " " }, ",")).toEqual({ decimal: ",", thousands: " " });
    expect(withDecimal(undefined, ",")).toEqual({ decimal: "," });
  });
  it("the API's refusal of equal marks is said at the Thousands field", async () => {
    const { ApiError } = await import("@/api/errors");
    saved.error = new ApiError(400, "invalid_body", "", { field: "settings.numberFormat" });
    const { host } = render();
    expect(host.querySelector('[data-field-error="org-thousands"]')!.textContent).toBe(settings.general.sameMarks);
  });
});

/**
 * QA BUG-143: in Serbian at 390 px every section of the form ran 39 px past the window. The form's fieldset took the
 * min-content width of its widest control (a fieldset's default `min-inline-size: min-content`): the "Who can create
 * projects" select, as wide as its longest option. The fieldset may shrink below that (`min-w-0`), and the "Defaults
 * for new projects" rows are one column at phone width, three from `sm` up.
 */
describe("QA BUG-143 the defaults rows at phone width", () => {
  it("the form may be narrower than its widest control, and the rows stack in one column below sm", () => {
    const host = document.createElement("div");
    root = createRoot(host);
    act(() => root!.render(<GeneralSettings />));
    expect(host.querySelector("fieldset")!.className.split(/\s+/)).toContain("min-w-0");
    const rows = ["#org-units", "#org-decimal"].map((field) => host.querySelector(field)!.closest(".grid")!.className.split(/\s+/));
    for (const classes of rows) {
      expect(classes).toContain("grid-cols-1");
      expect(classes).toContain("sm:grid-cols-3");
      expect(classes).not.toContain("grid-cols-3");
    }
  });
});
