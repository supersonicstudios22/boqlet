import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import { Coins } from "lucide-react";
import { register, type OrgContextInfo } from "@/extensions/registry";
import { LoadingLines } from "@/components/loading";

/**
 * The pricing module's registration (P36): the Pricing and Offers tabs of the BoQ workspace (`boq.workspaceTabs`),
 * "Request offers" on the sheet's ticked lines (`sheet.selectionActions`), the Pricing section of org settings with the
 * rate list, pricebooks and vendors (`settings.orgSections`) and its entry in the org's navigation (`nav.orgItems`),
 * the vendor area `/vendor` (`area.routes`) and the vendor account kind's home (`account.kinds`), its notification
 * kinds (`notifications.kinds`) and the admin console's Vendors section (`admin.sections`). Everything it shows loads
 * on demand (`next/dynamic`): the workspace page's bundle carries only this file (FE-045 budget).
 */
export const PRICING = { tab: "pricing", offersTab: "offers", section: "pricing", area: "vendor" } as const;

/** The module is on for this org: `GET /me` lists it under `modules.pricing.orgs` (platform flag and plan, D-60). */
export function pricingOn(ctx: Pick<OrgContextInfo, "org" | "modules">): boolean {
  const mine = ctx.modules?.pricing as { orgs?: unknown } | undefined;
  return Array.isArray(mine?.orgs) && mine.orgs.includes(ctx.org.id);
}

/**
 * F20 "Permissions": lead, estimator and approver see the Pricing tab; a viewer doesn't. The project's permission
 * keys that only those roles have: `share` (lead, estimator, approver) and `seeAudit` (lead, approver, also on an
 * archived project); the API checks the role itself. The Offers tab (F11) is for the same roles.
 */
const SEES_ESTIMATE = ["share", "seeAudit"] as const;

/** The module's notification kinds (F13), their text in `pricing.notifications`. */
const NOTIFICATION_KINDS = ["offer_requested", "offer_updated", "offer_reminder", "offer_closed", "offer_submitted", "offer_declined"] as const;

function TabLabel() {
  const t = useTranslations("pricing");
  return <>{t("tab")}</>;
}

function OffersLabel() {
  const t = useTranslations("pricing");
  return <>{t("offersTab")}</>;
}

function SectionLabel() {
  const t = useTranslations("pricing");
  return <>{t("section")}</>;
}

function AdminLabel() {
  const t = useTranslations("pricing.admin");
  return <>{t("nav")}</>;
}

const loading = () => <LoadingLines />;

export function registerPricing() {
  const EstimateTab = dynamic(() => import("./estimate-tab").then((m) => m.EstimateTab), { loading });
  const OffersTab = dynamic(() => import("./offers-tab").then((m) => m.OffersTab), { loading });
  const PricingSettings = dynamic(() => import("./pricing-settings").then((m) => m.PricingSettings), { loading });
  const RequestOffers = dynamic(() => import("./request-offers").then((m) => m.RequestOffersAction));
  const VendorArea = dynamic(() => import("./vendor-area").then((m) => m.VendorArea), { loading });
  const AdminVendors = dynamic(() => import("./admin-vendors").then((m) => m.AdminVendors), { loading });
  const seesEstimate = (ctx: OrgContextInfo & { projectPermissions: Record<string, boolean> }) =>
    pricingOn(ctx) && SEES_ESTIMATE.some((action) => ctx.projectPermissions[action]);
  register("boq.workspaceTabs", { id: PRICING.tab, Label: TabLabel, Panel: EstimateTab, visible: seesEstimate });
  register("boq.workspaceTabs", { id: PRICING.offersTab, Label: OffersLabel, Panel: OffersTab, visible: seesEstimate });
  register("sheet.selectionActions", { id: "pricing-request-offers", Action: RequestOffers });
  register("settings.orgSections", { path: PRICING.section, Label: SectionLabel, Section: PricingSettings, visible: pricingOn });
  register("nav.orgItems", { id: "pricing", href: `/settings/${PRICING.section}`, Label: SectionLabel, Icon: Coins, visible: pricingOn });
  register("area.routes", { path: PRICING.area, Area: VendorArea });
  register("account.kinds", { kind: "vendor", home: `/${PRICING.area}` });
  register("admin.sections", { path: "vendors", Label: AdminLabel, Section: AdminVendors });
  for (const kind of NOTIFICATION_KINDS) register("notifications.kinds", { kind: `pricing.${kind}`, messageKey: `pricing.notifications.${kind}` });
}
