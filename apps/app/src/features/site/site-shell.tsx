import type { ReactNode } from "react";
import { ChevronDown, Globe, Menu } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Wordmark } from "@/components/shell/logo";
import { buttonVariants } from "@/components/ui/button";
import { APP_NAME } from "@/config";
import { LANGUAGE_NAMES, SITE_LOCALES, type SiteLocale } from "@/i18n/config";
import { appUrl } from "@/lib/app-url";
import { cn } from "@/lib/utils";
import landing from "@/features/landing/landing.module.css";
import { readinessCheckEnabled } from "@/features/readiness/config";
import { LanguageLink } from "./language-link";
import styles from "./site.module.css";

export const SIGN_IN_HREF = "/sign-in";

export type SiteSection = "home" | "pricing" | "ifcCheck" | "blog" | "contact" | "legal";

/** Each language's URL of the current page (a language the page isn't written in still has one: it shows English). */
export type SwitchPaths = Record<SiteLocale, string>;

/** The same page in every language: `/{lang}{path}`. */
export const samePath = (path: string): SwitchPaths =>
  Object.fromEntries(SITE_LOCALES.map((l) => [l, `/${l}${path === "/" ? "" : path}`])) as SwitchPaths;

/**
 * The public site's frame (P66 marketing look): the header with the wordmark, the site's sections, Sign in and the
 * language switcher, the page, and the footer, a drawing's title block with the legal pages and the languages.
 * Server-rendered; the language links are the only client code (they remember the choice). Narrow screens fold the
 * sections into a disclosure (`<details>`), which works by keyboard and without JavaScript. The IFC readiness check is
 * linked only while it is switched on (`BOQLET_READINESS_CHECK`, read at run time).
 */
export async function SiteShell({ lang, section, switchPaths, children }: { lang: SiteLocale; section: SiteSection; switchPaths: SwitchPaths; children: ReactNode }) {
  const t = await getTranslations("site");
  const ifcCheck = readinessCheckEnabled();
  const links: { key: Exclude<SiteSection, "home" | "legal"> | "how"; href: string }[] = [
    { key: "how", href: `/${lang}#how` },
    { key: "pricing", href: `/${lang}/pricing` },
    ...(ifcCheck ? [{ key: "ifcCheck" as const, href: `/${lang}/ifc-check` }] : []),
    { key: "blog", href: `/${lang}/blog` },
    { key: "contact", href: `/${lang}/contact` },
  ];
  const current = (key: string) => (key === section ? "page" : undefined);
  const host = appUrl()?.host;
  return (
    <div className={cn(landing.page, styles.site)} data-site>
      <a href="#main" className={styles.skip}>
        {t("skip")}
      </a>
      <header className={cn(landing.edges, styles.header)}>
        <a href={`/${lang}`} aria-label={t("nav.home", { appName: APP_NAME })} className="block shrink-0">
          <Wordmark className="text-[22px] sm:text-[24px]" />
        </a>
        <nav aria-label={t("nav.label")} className={styles.nav}>
          <ul className={styles.navLinks}>
            {links.map((l) => (
              <li key={l.key}>
                <a href={l.href} aria-current={current(l.key)} className={styles.navLink}>
                  {t(`nav.${l.key}`)}
                </a>
              </li>
            ))}
          </ul>
          <details className={cn(styles.disclosure, styles.menu)}>
            <summary className={styles.summary}>
              <Menu aria-hidden className="size-4" />
              <span>{t("nav.menu")}</span>
            </summary>
            <ul className={styles.panel}>
              {links.map((l) => (
                <li key={l.key}>
                  <a href={l.href} aria-current={current(l.key)} className={styles.panelLink}>
                    {t(`nav.${l.key}`)}
                  </a>
                </li>
              ))}
            </ul>
          </details>
          <details className={styles.disclosure}>
            <summary className={styles.summary}>
              <Globe aria-hidden className="size-4" />
              <span className="sr-only">{t("nav.language")}</span>
              <span lang={lang}>{LANGUAGE_NAMES[lang]}</span>
              <ChevronDown aria-hidden className="size-3.5" />
            </summary>
            <ul className={styles.panel}>
              {SITE_LOCALES.map((l) => (
                <li key={l}>
                  <LanguageLink lang={l} href={switchPaths[l]} current={l === lang} className={styles.panelLink}>
                    {LANGUAGE_NAMES[l]}
                  </LanguageLink>
                </li>
              ))}
            </ul>
          </details>
          <a href={SIGN_IN_HREF} className={cn(buttonVariants({ variant: "outline" }), "px-4")} data-testid="landing-sign-in">
            {t("nav.signIn")}
          </a>
        </nav>
      </header>
      {children}
      <SiteFooter lang={lang} switchPaths={switchPaths} host={host} ifcCheck={ifcCheck} />
    </div>
  );
}

/** A drawing's title block, on the same left edge as the rail: the wordmark, the site's pages, the languages. */
async function SiteFooter({ lang, switchPaths, host, ifcCheck }: { lang: SiteLocale; switchPaths: SwitchPaths; host: string | undefined; ifcCheck: boolean }) {
  const t = await getTranslations("site.footer");
  const columns = [
    {
      title: t("product"),
      links: [
        { label: t("how"), href: `/${lang}#how` },
        { label: t("pricing"), href: `/${lang}/pricing` },
        ...(ifcCheck ? [{ label: t("ifcCheck"), href: `/${lang}/ifc-check` }] : []),
        { label: t("blog"), href: `/${lang}/blog` },
        { label: t("signIn"), href: SIGN_IN_HREF },
      ],
    },
    {
      title: t("company"),
      links: [
        { label: t("contact"), href: `/${lang}/contact` },
        { label: t("trust"), href: `/${lang}/trust` },
        { label: t("imprint"), href: `/${lang}/imprint` },
      ],
    },
    {
      title: t("legal"),
      links: [
        { label: t("terms"), href: `/${lang}/terms` },
        { label: t("privacy"), href: `/${lang}/privacy` },
        { label: t("dpa"), href: `/${lang}/dpa` },
        { label: t("subprocessors"), href: `/${lang}/subprocessors` },
      ],
    },
  ];
  return (
    <footer className={cn(landing.edges, "mx-auto w-full max-w-[1200px] pt-14 pb-10")}>
      <nav aria-label={t("label")} className={styles.titleBlock}>
        <div className={cn(styles.cell, styles.cellBrand)}>
          <Wordmark className="self-start text-[24px]" />
          <span className="font-mono text-[13px] text-muted-foreground">{t("copyright", { year: String(new Date().getFullYear()), appName: APP_NAME })}</span>
        </div>
        {columns.map((column) => (
          <div key={column.title} className={styles.cell}>
            <span className="label-caps text-muted-foreground">{column.title}</span>
            <ul className="flex flex-col gap-1">
              {column.links.map((link) => (
                <li key={link.href}>
                  <a href={link.href} className={styles.footerLink}>
                    {link.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ))}
        <div className={cn(styles.cell, styles.cellWide)}>
          <span className="label-caps text-muted-foreground">{t("languages")}</span>
          <ul className="flex flex-wrap gap-x-4 gap-y-1">
            {SITE_LOCALES.map((l) => (
              <li key={l}>
                <LanguageLink lang={l} href={switchPaths[l]} current={l === lang} className={styles.footerLink}>
                  {LANGUAGE_NAMES[l]}
                </LanguageLink>
              </li>
            ))}
          </ul>
        </div>
        {host && (
          <div className={cn(styles.cell, styles.cellWide)}>
            <span className="font-mono text-[13px]">{t("site", { appName: APP_NAME, host })}</span>
          </div>
        )}
      </nav>
    </footer>
  );
}
