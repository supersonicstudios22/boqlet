// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import admin from "../../../messages/en/admin.json";
import errors from "../../../messages/en/errors.json";
import library from "../../../messages/en/library.json";
import settings from "../../../messages/en/settings.json";

/** QA BUG-085: the admin console's org page names entitlements and settings in words, not raw keys and JSON. */

vi.mock("next-intl", async () => {
  const { createTranslator } = await import("use-intl/core");
  return {
    useTranslations: (namespace: string) => createTranslator({ locale: "en", messages: { admin, errors, library, settings } as never, namespace: namespace as never }),
    useFormatter: () => ({ number: (n: number) => n.toLocaleString("en") }),
  };
});
vi.mock("@/components/ui/table", () => {
  const as = (Tag: "table" | "thead" | "tbody" | "tr" | "th" | "td") =>
    function Part({ children, ...rest }: { children?: ReactNode; "data-testid"?: string }) {
      return <Tag data-testid={rest["data-testid"]}>{children}</Tag>;
    };
  return { Table: as("table"), TableHeader: as("thead"), TableBody: as("tbody"), TableRow: as("tr"), TableHead: as("th"), TableCell: as("td") };
});

const { EntitlementsTable, SettingsList } = await import("./org-facts");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
});
function render(node: ReactNode) {
  const host = document.createElement("div");
  root = createRoot(host);
  act(() => root!.render(node));
  return host;
}
const cells = (host: HTMLElement, testId: string) => [...host.querySelector(`[data-testid="${testId}"]`)!.children].map((c) => c.textContent);

describe("BUG-085 the org page's entitlements", () => {
  const catalogue = [
    { key: "seats", type: "number" as const },
    { key: "activeProjects", type: "number" as const },
    { key: "exportWatermark", type: "boolean" as const },
    { key: "approvalWorkflow", type: "boolean" as const },
  ];
  it("names each limit, says On or Off for a feature, and lists an unlimited one as No limit", () => {
    const host = render(<EntitlementsTable catalogue={catalogue} entitlements={{ seats: 2500, exportWatermark: true, approvalWorkflow: false }} overrides={{ seats: 2500 }} />);
    expect(cells(host, "admin-ent-seats")).toEqual(["Seats", "2,500Override"]);
    expect(cells(host, "admin-ent-activeProjects")).toEqual(["Active projects", "No limit"]);
    expect(cells(host, "admin-ent-exportWatermark")).toEqual(["Watermark on exports", "On"]);
    expect(cells(host, "admin-ent-approvalWorkflow")).toEqual(["Review and approval", "Off"]);
    expect(host.textContent).not.toMatch(/true|false|exportWatermark/);
  });
  it("without the catalogue lists the org's own keys, in words too", () => {
    const host = render(<EntitlementsTable catalogue={undefined} entitlements={{ seats: 3, shareLinks: true }} overrides={undefined} />);
    expect(cells(host, "admin-ent-seats")).toEqual(["Seats", "3"]);
    expect(cells(host, "admin-ent-shareLinks")).toEqual(["Share links", "On"]);
  });
});

describe("BUG-085 the org page's settings", () => {
  it("uses the settings page's labels and words for values", () => {
    const host = render(
      <SettingsList
        settings={{ fourEyes: false, shareOnlySavedVersions: true, projectCreation: "leads_and_admins", numberFormat: { decimal: ".", thousands: " " }, defaultCurrency: "EUR", defaultLanguage: "en", presetPolicy: { ruleSet: { allow: "firm" } } }}
      />,
    );
    expect(cells(host, "admin-setting-fourEyes")).toEqual([settings.general.fourEyes, "Off"]);
    expect(cells(host, "admin-setting-shareOnlySavedVersions")).toEqual(["Share only saved versions", "On"]);
    expect(cells(host, "admin-setting-projectCreation")).toEqual(["Who may create projects", "Owners, admins and project leads"]);
    expect(cells(host, "admin-setting-numberFormat.decimal")).toEqual(["Decimal mark", '"."']);
    expect(cells(host, "admin-setting-numberFormat.thousands")).toEqual(["Thousands separator", '" "']);
    expect(cells(host, "admin-setting-defaultCurrency")).toEqual(["Currency", "EUR"]);
    expect(cells(host, "admin-setting-defaultLanguage")).toEqual(["Default language", "en"]);
    expect(cells(host, "admin-setting-presetPolicy")).toEqual(["Presets BoQs may use", "Rule set: The firm's own presets only"]);
    expect(host.textContent).not.toMatch(/fourEyes|numberFormat|defaultLanguage|\{/);
  });
});
