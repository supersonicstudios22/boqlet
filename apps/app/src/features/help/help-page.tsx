"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { Markdown } from "@/features/legal/markdown";
import { usePageTitle } from "@/lib/page-title";
import { PageTitle } from "@/components/shell/page-chrome";
import { PanelHeading } from "@/components/ui/panel";
import { navItemClass } from "@/components/nav-styles";
import { useContactHref } from "./help-menu";
import { SupportLine } from "./support";

const PAGES = {
  guide: ["start", "questions", "boq", "versions", "billing", "support"],
  measuring: ["sources", "rules", "nothing", "codes", "limits"],
} as const;

/**
 * The in-app guide and "How boqlet measures" (review D-11): sections in `messages/<locale>/help.json`,
 * Markdown read raw (no ICU formatting), each with an id the contextual help links point at.
 */
export function HelpPage({ page }: { page: keyof typeof PAGES }) {
  const t = useTranslations("help");
  usePageTitle(2, t(`${page}Title`));
  const other = page === "guide" ? "measuring" : "guide";
  const contact = useContactHref();
  // P64: the title in the top bar; an outline of the sections on the left (from 1024 px), the prose in the middle at
  // its 14 px reading size. Inside the shell's own `main`, so no landmark of its own.
  return (
    <div className="flex w-full gap-8" data-testid={`help-${page}`}>
      <PageTitle>{t(`${page}Title`)}</PageTitle>
      <nav aria-label={t("outline")} className="sticky top-0 hidden w-52 shrink-0 flex-col self-start border border-border bg-panel lg:flex" data-testid="help-outline">
        <PanelHeading as="div">{t("outline")}</PanelHeading>
        <div className="flex flex-col py-1">
          {PAGES[page].map((section) => (
            <a key={section} href={`#${section}`} className={navItemClass(false)}>
              {t(`sections.${section}.title`)}
            </a>
          ))}
        </div>
        <div className="flex flex-col border-t border-divider py-1">
          <Link href={other === "guide" ? "/help" : "/help/measuring"} className={navItemClass(false)}>
            {t(other === "guide" ? "guideTitle" : "measuringTitle")}
          </Link>
          <Link href={contact} className={navItemClass(false)}>
            {t("contact")}
          </Link>
        </div>
      </nav>
      <article className="flex max-w-3xl min-w-0 flex-1 flex-col gap-8">
        <p className="prose-text max-w-prose text-muted-foreground">{t(`${page}Intro`)}</p>
        {PAGES[page].map((section) => (
          <section key={section} id={section} className="flex scroll-mt-4 flex-col gap-2" data-testid={`help-section-${section}`}>
            <h2 className="text-[14px] font-semibold text-foreground-strong">{t(`sections.${section}.title`)}</h2>
            <Markdown className="prose-text" text={String(t.raw(`sections.${section}.body`))} />
          </section>
        ))}
        <footer className="flex flex-col gap-2 border-t border-border pt-6">
          <Link className="text-link hover:underline" href={other === "guide" ? "/help" : "/help/measuring"}>{t(other === "guide" ? "guideTitle" : "measuringTitle")}</Link>
          <SupportLine className="text-muted-foreground" />
        </footer>
      </article>
    </div>
  );
}
