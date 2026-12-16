import { getFormatter, getTranslations } from "next-intl/server";
import { buttonVariants } from "@/components/ui/button";
import type { SiteLocale } from "@/i18n/config";
import { cn } from "@/lib/utils";
import { isRecommended, planKind, planPrices, type PlanKind, type SitePlan } from "./plans";
import styles from "./site.module.css";

type Format = Awaited<ReturnType<typeof getFormatter>>;

const money = (format: Format, amount: number, currency: string) =>
  format.number(amount, { style: "currency", currency, minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 2 });

/**
 * `/{lang}/pricing`: the plans from `GET /plans` as cards (Studio, or the plan the API marks, highlighted), annual
 * prices first with a monthly switch, Enterprise as a conversation and the Project Pass as a one-off, then the
 * questions people ask before they buy. The period switch is two radios and CSS, no script.
 *
 * `signUpOpen`: whether anyone can make an account now (P57); while it isn't, every card leads to the contact page.
 * `query`: the visit's `utm_*` parameters, carried on to sign-up.
 */
export async function PricingPage({ lang, plans, signUpOpen, query }: { lang: SiteLocale; plans: SitePlan[] | null; signUpOpen: boolean; query: string }) {
  const t = await getTranslations("site.pricing");
  const format = await getFormatter();
  const contact = `/${lang}/contact?topic=pricing`;
  const hasAnnual = !!plans?.some((p) => planPrices(p).year && planPrices(p).month);

  const action = (kind: PlanKind) => {
    if (kind === "contact") return { label: t("contact"), href: contact };
    if (!signUpOpen) return { label: t("requestAccess"), href: `/${lang}/contact?topic=pilot` };
    const label = kind === "free" ? t("startFree") : kind === "pass" ? t("buyPass") : t("start");
    return { label, href: `/sign-up${query}` };
  };

  return (
    <main id="main" className={cn(styles.main, styles.pricing)}>
      <div className={styles.head}>
        <p className="label-caps text-muted-foreground">{t("label")}</p>
        <h1 className={styles.title}>{t("title")}</h1>
        <p className={styles.lead}>{t("lead")}</p>
      </div>
      {!plans?.length ? (
        <p className={cn(styles.note, "flex flex-wrap gap-x-1")} data-testid="pricing-unavailable">
          <span>{t("unavailable")}</span>
          <a className={styles.link} href={contact}>
            {t("contact")}
          </a>
        </p>
      ) : (
        <>
          {hasAnnual && (
            <fieldset className={cn(styles.period, "relative self-start")}>
              <legend className="sr-only">{t("billing")}</legend>
              <input type="radio" id="period-year" name="period" value="year" defaultChecked />
              <label htmlFor="period-year">{t("annual")}</label>
              <input type="radio" id="period-month" name="period" value="month" />
              <label htmlFor="period-month">{t("monthly")}</label>
            </fieldset>
          )}
          <ul className={styles.plans} data-testid="pricing-plans">
            {plans.map((plan) => {
              const kind = planKind(plan);
              const recommended = isRecommended(plan, plans);
              const go = action(kind);
              return (
                <li key={plan.id} className={cn(styles.plan, recommended && styles.planRecommended)} data-testid={`pricing-plan-${plan.id}`}>
                  {recommended && (
                    <span className={styles.badge} data-testid="pricing-recommended">
                      {t("recommended")}
                    </span>
                  )}
                  <h2 className={styles.planName}>{plan.name}</h2>
                  <PlanPrice plan={plan} kind={kind} format={format} t={t} />
                  {plan.description && <p className="text-muted-foreground">{plan.description}</p>}
                  <ul className={styles.features}>
                    {features(plan, t).map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                  <a href={go.href} className={cn(buttonVariants({ variant: recommended ? "default" : "outline" }), "justify-center")}>
                    {go.label}
                  </a>
                </li>
              );
            })}
          </ul>
          <p className="text-muted-foreground">{t("trialNote")}</p>
          {/* DEC-437: one price list for everyone; the regional discount is given after a check, so it is asked for. */}
          <p className="text-muted-foreground" data-testid="pricing-regional">
            {t.rich("regional", {
              link: (chunks) => (
                <a className={styles.link} href={contact}>
                  {chunks}
                </a>
              ),
            })}
          </p>
        </>
      )}
      <section aria-labelledby="pricing-faq" className="flex flex-col gap-4">
        <h2 id="pricing-faq" className="text-[24px] font-[650]">
          {t("faq.title")}
        </h2>
        <dl className={styles.faq}>
          {(["viewers", "trial", "cancel", "vat", "invoice"] as const).map((key) => (
            <div key={key}>
              <dt>{t(`faq.${key}Q`)}</dt>
              <dd>{t(`faq.${key}A`)}</dd>
            </div>
          ))}
        </dl>
      </section>
    </main>
  );
}

type T = Awaited<ReturnType<typeof getTranslations<"site.pricing">>>;

function PlanPrice({ plan, kind, format, t }: { plan: SitePlan; kind: PlanKind; format: Format; t: T }) {
  if (kind === "contact") return <p className={styles.amount}>{t("contactPrice")}</p>;
  if (kind === "free") return <p className={styles.amount}>{t("free")}</p>;
  if (kind === "pass" && plan.price)
    return (
      <p className={styles.price}>
        <span className={styles.amount}>{money(format, plan.price.amount, plan.price.currency)}</span>
        <span className="text-muted-foreground">{plan.passDays ? t("oneOff", { days: plan.passDays }) : t("oneOffPlain")}</span>
      </p>
    );
  const { month, year } = planPrices(plan);
  const both = month && year;
  return (
    <div>
      {year && (
        <p className={cn(styles.price, both && styles.annualOnly)} data-testid="pricing-price-year">
          <span className={styles.amount}>{money(format, year.amount, year.currency)}</span>
          <span className="text-muted-foreground">{t("perYear")}</span>
        </p>
      )}
      {month && (
        <p className={cn(styles.price, both && styles.monthlyOnly)} data-testid="pricing-price-month">
          <span className={styles.amount}>{money(format, month.amount, month.currency)}</span>
          <span className="text-muted-foreground">{t("perMonth")}</span>
        </p>
      )}
    </div>
  );
}

/** The card's lines: what the plan allows, in words. A limit the plan doesn't set is "as you need". */
function features(plan: SitePlan, t: T): string[] {
  const e = plan.entitlements;
  const n = (key: string) => (typeof e[key] === "number" ? (e[key] as number) : null);
  const lines: string[] = [];
  const seats = n("seats");
  lines.push(seats === null ? t("limits.seatsUnlimited") : t("limits.seats", { count: seats }));
  const projects = n("activeProjects");
  lines.push(projects === null ? t("limits.activeProjectsUnlimited") : t("limits.activeProjects", { count: projects }));
  const mb = n("maxModelVersionMb");
  if (mb !== null) lines.push(t("limits.maxModelVersionMb", { count: mb }));
  const models = n("maxModelsPerBoq");
  if (models !== null) lines.push(t("limits.maxModelsPerBoq", { count: models }));
  const minutes = n("processingMinutesPerMonth");
  if (minutes !== null) lines.push(t("limits.processingMinutesPerMonth", { count: minutes }));
  if (e.viewerSeatsFree) lines.push(t("limits.viewersFree"));
  if (e.approverSeatsFree) lines.push(t("limits.approversFree"));
  if (e.approvalWorkflow) lines.push(t("limits.approvalWorkflow"));
  if (e.exportWatermark) lines.push(t("limits.exportWatermark"));
  return lines;
}
