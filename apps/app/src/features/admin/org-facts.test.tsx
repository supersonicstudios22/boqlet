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

const { EntitlementsTable, LimitEventsTable, SettingsList, UsageTable } = await import("./org-facts");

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
    expect(cells(host, "admin-setting-presetPolicy")).toEqual(["Presets BoQs may use", "Measuring rules: The firm's own presets only"]);
    expect(host.textContent).not.toMatch(/fourEyes|numberFormat|defaultLanguage|\{/);
  });
});

describe("BUG-138 the org page's limit events and usage", () => {
  it("names the limit as the entitlements do and the refused action in words", () => {
    const host = render(
      <LimitEventsTable
        date={() => "1 Dec 2026"}
        events={[
          { limit: "activeProjects", current: 1, max: 1, action: "createProject", at: "2026-12-01T10:00:00Z" },
          { limit: "seats", current: 3, max: 3, action: "inviteMember", at: "2026-12-01T10:00:00Z" },
          { limit: "seats", current: 3, max: 3, action: "someLaterOperation", at: "2026-12-01T10:00:00Z" },
        ]}
      />,
    );
    expect(cells(host, "admin-limit-event-0")).toEqual(["1 Dec 2026", "Active projects", "1 / 1", "Create a project"]);
    expect(cells(host, "admin-limit-event-1")).toEqual(["1 Dec 2026", "Seats", "3 / 3", "Invite a member"]);
    // An operation without a name yet keeps its id rather than showing nothing.
    expect(cells(host, "admin-limit-event-2")[3]).toBe("someLaterOperation");
    expect(host.textContent).not.toMatch(/activeProjects|createProject|inviteMember/);
  });
  it("names the usage kinds as the usage settings page does", () => {
    const host = render(<UsageTable usage={[{ month: "2026-12", kind: "parse", minutes: 1.5 }, { month: "2026-12", kind: "run", minutes: 0.25 }]} />);
    expect(cells(host, "admin-usage-2026-12-parse")).toEqual(["2026-12", "Reading models", "1.5"]);
    expect(cells(host, "admin-usage-2026-12-run")).toEqual(["2026-12", "Generating BoQs", "0.25"]);
  });
});
