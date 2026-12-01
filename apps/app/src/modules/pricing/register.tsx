import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import { register, type OrgContextInfo } from "@/extensions/registry";
import { LoadingLines } from "@/components/loading";

/**
 * The pricing module's registration (P36): the Pricing tab of the BoQ workspace (`boq.workspaceTabs`), the
 * Pricing section of org settings with the rate list and pricebooks (`settings.orgSections`) and its entry in the
 * org's navigation (`nav.orgItems`). Everything it shows loads on demand (`next/dynamic`): the workspace page's
 * bundle carries only this file (FE-045 budget).
 */
export const PRICING = { tab: "pricing", section: "pricing" } as const;

/** The module is on for this org: `GET /me` lists it under `modules.pricing.orgs` (platform flag and plan, D-60). */
export function pricingOn(ctx: Pick<OrgContextInfo, "org" | "modules">): boolean {
  const mine = ctx.modules?.pricing as { orgs?: unknown } | undefined;
  return Array.isArray(mine?.orgs) && mine.orgs.includes(ctx.org.id);
}

/**
 * F20 "Permissions": lead, estimator and approver see the Pricing tab; a viewer doesn't. The project's permission
 * keys that only those roles have: `share` (lead, estimator, approver) and `seeAudit` (lead, approver, also on an
 * archived project); the API checks the role itself.
 */
const SEES_ESTIMATE = ["share", "seeAudit"] as const;

function TabLabel() {
  const t = useTranslations("pricing");
  return <>{t("tab")}</>;
}

function SectionLabel() {
  const t = useTranslations("pricing");
  return <>{t("section")}</>;
}

const loading = () => <LoadingLines />;

export function registerPricing() {
  const EstimateTab = dynamic(() => import("./estimate-tab").then((m) => m.EstimateTab), { loading });
  const PricingSettings = dynamic(() => import("./pricing-settings").then((m) => m.PricingSettings), { loading });
  register("boq.workspaceTabs", {
    id: PRICING.tab,
    Label: TabLabel,
    Panel: EstimateTab,
    visible: (ctx) => pricingOn(ctx) && SEES_ESTIMATE.some((action) => ctx.projectPermissions[action]),
  });
  register("settings.orgSections", { path: PRICING.section, Label: SectionLabel, Section: PricingSettings, visible: pricingOn });
  register("nav.orgItems", { id: "pricing", href: `/settings/${PRICING.section}`, Label: SectionLabel, visible: pricingOn });
}
