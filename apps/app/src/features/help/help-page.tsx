"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { Markdown } from "@/features/legal/markdown";
import { usePageTitle } from "@/lib/page-title";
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
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-6 py-10" data-testid={`help-${page}`}>
      <header className="flex flex-col gap-2">
        <h1 className="text-title">{t(`${page}Title`)}</h1>
        <p className="prose-text text-muted-foreground">{t(`${page}Intro`)}</p>
      </header>
      {PAGES[page].map((section) => (
        <section key={section} id={section} className="flex scroll-mt-20 flex-col gap-2" data-testid={`help-section-${section}`}>
          <h2 className="font-semibold">{t(`sections.${section}.title`)}</h2>
          <Markdown className="prose-text" text={String(t.raw(`sections.${section}.body`))} />
        </section>
      ))}
      <footer className="flex flex-col gap-2 border-t pt-6">
        <Link className="text-link hover:underline" href={other === "guide" ? "/help" : "/help/measuring"}>{t(other === "guide" ? "guideTitle" : "measuringTitle")}</Link>
        <SupportLine className="text-muted-foreground" />
      </footer>
    </main>
  );
}
