import type { CSSProperties, ReactNode } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { DimensionRule } from "@/components/dimension-rule";
import { AnimatedWordmark } from "@/components/shell/animated-wordmark";
import { Wordmark } from "@/components/shell/wordmark";
import { buttonVariants } from "@/components/ui/button";
import { APP_NAME } from "@/config";
import { cn } from "@/lib/utils";
import { AccessAction } from "./access-action";
import { LandingMotion } from "./landing-motion";
import styles from "./landing.module.css";

export const SIGN_IN_HREF = "/sign-in";

/** A stagger step for the draw-in (landing.module.css reads `--delay`). */
const delay = (seconds: number) => ({ "--delay": `${seconds}s` }) as CSSProperties;

/**
 * The public landing page at `/` (P58): what boqlet is, then how it works, for people who have never seen
 * the app. Design "A · Running dimension" (the owner's canvas), rebuilt on the app's tokens and parts, and
 * refined by the design review (docs/review/landing-design-review.md, docs/brand/identity.md).
 * Server-rendered; `LandingMotion` and `AccessAction` are the only client code.
 */
export function LandingPage() {
  const t = useTranslations("shell");
  return (
    <div className={styles.page} data-landing>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:top-1 focus:left-2 focus:z-50 focus:inline-flex focus:min-h-10 focus:items-center focus:border focus:border-border focus:bg-background focus:px-3 focus:shadow-sm"
      >
        {t("skipToContent")}
      </a>
      <LandingMotion />
      <Header />
      <main id="main" className={styles.frame}>
        <div className={styles.rail} aria-hidden />
        <div className={styles.railStart} aria-hidden />
        <Hero />
        <WhatItIs />
        <HowItWorks />
        <HowItIsCalculated />
        <GeneralNotes />
        <Access />
      </main>
      <Footer year={new Date().getFullYear()} />
    </div>
  );
}

/** The header: the wordmark on the rail's line, two anchors, and "Sign in". The page's one primary action is in the hero. */
function Header() {
  const t = useTranslations("landing.nav");
  return (
    <header className={cn(styles.edges, "mx-auto flex max-w-[1200px] items-center justify-between gap-4 py-5")}>
      <Link href="/" aria-label={t("home", { appName: APP_NAME })} className="block">
        <Wordmark className="text-[24px] sm:text-[28px]" />
      </Link>
      <nav aria-label={t("label")} className="flex items-center gap-x-6">
        <a href="#what" className="hidden text-foreground hover:text-link min-[721px]:inline">
          {t("what")}
        </a>
        <a href="#how" className="hidden text-foreground hover:text-link min-[721px]:inline">
          {t("how")}
        </a>
        <Link href={SIGN_IN_HREF} className={cn(buttonVariants({ variant: "outline" }), "h-10 px-4")} data-testid="landing-sign-in">
          {t("signIn")}
        </Link>
      </nav>
    </header>
  );
}

/** A section's tick and station number on the rail. The hero has no tick (the rail starts there) and no draw-in. */
function RailMarks({ label, hero = false }: { label: string; hero?: boolean }) {
  return (
    <>
      {!hero && <div className={styles.tick} aria-hidden />}
      <div className={cn(styles.railLabel, !hero && styles.rise, "label-caps")} aria-hidden>
        {label}
      </div>
    </>
  );
}

function SectionHead({ label, title, titleClass, children }: { label: string; title: string; titleClass: string | undefined; children?: ReactNode }) {
  return (
    <div className="flex max-w-[760px] flex-col gap-4">
      <p className="label-caps text-muted-foreground">{label}</p>
      <h2 className={cn(styles.display, titleClass)}>{title}</h2>
      {children}
    </div>
  );
}

function Hero() {
  const t = useTranslations("landing");
  return (
    <section className={cn(styles.section, styles.hero)} aria-labelledby="landing-title">
      <RailMarks label={t("rail.s0")} hero />
      <div className={styles.heroGrid}>
        <div className="flex min-w-0 flex-col gap-7">
          <p className="label-caps text-[12px] text-foreground">{t("hero.label")}</p>
          {/* The signature, not the headline: its letters stay no bigger than the h1's (design-guidelines.md "Brand"). */}
          <AnimatedWordmark className={styles.heroLogo} />
          <h1 id="landing-title" className={cn(styles.display, styles.h1)}>
            {t("hero.title")}
          </h1>
          <p className={cn(styles.lead, "max-w-[54ch]")}>{t("hero.lead")}</p>
          <div className="flex flex-wrap gap-3">
            <a href="#how" className={cn(buttonVariants(), "h-12 px-[22px] text-[14px]")}>
              {t("hero.seeHow")}
            </a>
            <a href="#access" className={cn(buttonVariants({ variant: "outline" }), "h-12 px-[22px] text-[14px]")} data-testid="landing-to-access">
              {t("hero.toAccess")}
            </a>
          </div>
        </div>
        <HeroPoster area={t("hero.area")} elements={t("hero.elements")} />
      </div>
    </section>
  );
}

/** The hero's poster: the shapes arrive while the logo plays; the two dimension lines measure the square as "boqlet" settles. */
function HeroPoster({ area, elements }: { area: string; elements: string }) {
  return (
    <div className={styles.heroPoster} aria-hidden>
      <div className={styles.poster}>
        <DimensionRule
          label={area}
          labelClassName={cn("font-semibold", styles.heroMeasure)}
          lineClassName={styles.heroDrawX}
          className={cn(styles.heroDim, "absolute top-[-36px] left-0 w-[62%]")}
        />
        <div className={cn(styles.heroDim, "absolute top-0 left-[-32px] h-[62%]")}>
          <DimensionRule vertical label={elements} labelClassName={cn("label-caps", styles.heroMeasure)} lineClassName={styles.heroDrawY} />
        </div>
        <div className={cn(styles.shape, styles.heroShape, styles.measured, "rounded-[var(--radius-shape)]", "top-0 left-0 h-[62%] w-[62%] bg-[var(--data-blue)]")} style={delay(0.2)} />
        <div className={cn(styles.shape, styles.heroShape, "rounded-[var(--radius-shape)]", "top-0 right-0 h-[30%] w-[30%] rounded-tl-full bg-[var(--data-yellow)]")} style={delay(0.35)} />
        <div className={cn(styles.shape, styles.heroShape, styles.blend, "rounded-[var(--radius-shape)]", "top-[42%] left-[40%] h-[54%] w-[54%] rounded-full bg-[var(--data-red)]")} style={delay(0.5)} />
        <div className={cn(styles.shape, styles.heroShape, "rounded-[var(--radius-shape)]", "bottom-0 left-0 h-[9%] w-[34%] bg-foreground")} style={delay(0.65)} />
        <div className={cn(styles.shape, styles.heroShape, "rounded-[var(--radius-shape)]", "right-0 bottom-0 h-[22%] w-[22%] bg-[var(--data-orange)]")} style={delay(0.8)} />
      </div>
    </div>
  );
}

const WHAT_ITEMS = ["traceable", "asks", "rules", "revisions"] as const;

/** Four qualities, not a sequence: no numbers (the steps below are the sequence). */
function WhatItIs() {
  const t = useTranslations("landing");
  return (
    <section id="what" className={cn(styles.section, "flex flex-col gap-10")} data-draw>
      <RailMarks label={t("rail.s1")} />
      <SectionHead label={t("what.label")} title={t("what.title")} titleClass={styles.h2}>
        <p className={styles.lead}>{t("what.lead", { appName: APP_NAME })}</p>
      </SectionHead>
      <ul className={styles.fourUp}>
        {WHAT_ITEMS.map((key, i) => (
          <li key={key} className="flex flex-col gap-3">
            <span className={cn(styles.drawX, "mb-1 block h-0.5 bg-foreground")} style={delay(i * 0.15)} aria-hidden />
            <h3 className={styles.h3}>{t(`what.items.${key}.title`)}</h3>
            <p className="text-muted-foreground">{t(`what.items.${key}.body`)}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

const STEPS = ["upload", "measure", "answer", "export"] as const;

function StepShape({ index }: { index: number }) {
  if (index === 3)
    return (
      <svg viewBox="0 0 40 40" className="block size-10 text-[var(--data-red)]" aria-hidden>
        <polygon points="3,37 20,4 37,37" fill="currentColor" stroke="currentColor" strokeWidth="4" strokeLinejoin="round" />
      </svg>
    );
  const shape = ["bg-[var(--data-blue)]", "rounded-full bg-[var(--data-orange)]", "rounded-tl-full bg-[var(--data-yellow)]"][index];
  return <div className={cn("size-10 rounded-[var(--radius-shape)]", shape)} aria-hidden />;
}

function HowItWorks() {
  const t = useTranslations("landing");
  return (
    <section id="how" className={cn(styles.section, "flex flex-col gap-10")} data-draw>
      <RailMarks label={t("rail.s2")} />
      <SectionHead label={t("how.label")} title={t("how.title")} titleClass={styles.h2} />
      {/* A chain dimension over the four steps: a tick where each step starts, on the steps' own grid. Shown only
          while the steps sit in one row, so it never measures something that isn't under it. */}
      <div className={styles.ruler} aria-hidden>
        <span className={cn(styles.drawX, styles.rulerLine)} />
        {STEPS.map((key) => (
          <span key={key} className={styles.rulerTick} />
        ))}
        <span className={styles.rulerEnd} />
      </div>
      <ol className={styles.fourUp}>
        {STEPS.map((key, i) => (
          <li key={key} className={cn(styles.rise, "flex flex-col gap-3")} style={delay(0.2 * (i + 1))}>
            <StepShape index={i} />
            <span className="label-caps text-muted-foreground">{t("how.step", { n: String(i + 1).padStart(2, "0") })}</span>
            <h3 className={styles.h3}>{t(`how.steps.${key}.title`)}</h3>
            <p className="text-muted-foreground">{t(`how.steps.${key}.body`)}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

type SheetRow = { code: string; key: "wall" | "footing" | "slab" | "formwork" | "site"; qty: string; unit: "m2" | "m3" | "item"; tag?: "derived" | "toConfirm" };
const SHEET: SheetRow[] = [
  { code: "D.01", key: "wall", qty: "267.16", unit: "m2" },
  { code: "B.01", key: "footing", qty: "16.53", unit: "m3" },
  { code: "B.02", key: "slab", qty: "129.69", unit: "m2" },
  { code: "—", key: "formwork", qty: "153.80", unit: "m2", tag: "derived" },
  { code: "A.01", key: "site", qty: "—", unit: "item", tag: "toConfirm" },
];

function Tag({ kind }: { kind: "derived" | "toConfirm" }) {
  const t = useTranslations("landing.calc");
  return kind === "derived" ? (
    <span className="label-caps inline-flex h-[18px] whitespace-nowrap items-center rounded-[var(--radius)] border border-[var(--status-derived)] px-1 text-[var(--status-derived)]">
      {t("derived")}
    </span>
  ) : (
    <span className="label-caps inline-flex h-[18px] whitespace-nowrap items-center rounded-[var(--radius)] bg-[var(--status-attention)] px-1 text-[var(--on-fill)]">
      {t("toConfirm")}
    </span>
  );
}

function HowItIsCalculated() {
  const t = useTranslations("landing.calc");
  const tr = useTranslations("landing.rail");
  return (
    <section className={cn(styles.section, styles.calcSection, "flex flex-col gap-8")} data-draw>
      <RailMarks label={tr("s3")} />
      <SectionHead label={t("label")} title={t("title")} titleClass={styles.h2} />
      {/* A card on the page in either theme: a sheet of the app, not a dark slab on the paper. */}
      <div className={cn(styles.sheetPanel, "flex flex-wrap gap-9 p-[clamp(20px,3vw,36px)]")}>
        {/* Scrolls sideways on narrow screens: a named, focusable region, so the keyboard can scroll it too. */}
        <div
          className="min-w-0 flex-[7_1_520px] overflow-x-auto rounded-[var(--radius)] outline-none focus-visible:ring-2 focus-visible:ring-ring"
          role="region"
          aria-label={t("caption")}
          tabIndex={0}
        >
          <table className={styles.sheet}>
            <caption className="sr-only">{t("caption")}</caption>
            <thead>
              <tr>
                <th scope="col" className={cn("label-caps", styles.code)}>{t("columns.code")}</th>
                <th scope="col" className="label-caps">{t("columns.description")}</th>
                <th scope="col" className={cn("label-caps", styles.num)}>{t("columns.qty")}</th>
                <th scope="col" className="label-caps">{t("columns.unit")}</th>
                <th scope="col" className="label-caps">{t("columns.source")}</th>
              </tr>
            </thead>
            <tbody>
              {SHEET.map((row, i) => (
                <tr key={row.key} className={i === 0 ? styles.selected : undefined}>
                  <td className={cn("text-muted-foreground", styles.code)}>{row.code}</td>
                  <td>{t(`rows.${row.key}`)}</td>
                  <td className={cn(styles.num, i === 0 && "font-semibold")}>{row.qty}</td>
                  <td>{t(`units.${row.unit}`)}</td>
                  <td>{row.tag && <Tag kind={row.tag} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex min-w-0 flex-[4_1_300px] flex-col gap-3.5">
          <p className="label-caps text-muted-foreground">{t("heading")}</p>
          <p className="font-semibold">{t("rows.wall")}</p>
          <dl className="flex flex-col gap-3.5 text-ui">
            {(
              [
                ["gross", "340.575"],
                ["openings", "−73.413"],
                ["rounded", "−0.002"],
              ] as const
            ).map(([key, value]) => (
              <div key={key} className="flex justify-between gap-3">
                <dt>{t(key)}</dt>
                <dd className="tabular-nums">{t("amount", { value })}</dd>
              </div>
            ))}
          </dl>
          {/* Purple: the selected line's result ("you are here", design-guidelines.md "The dimension line"). */}
          <DimensionRule
            tone="link"
            label={t("result")}
            labelClassName="display text-[32px] leading-none"
            lineClassName={styles.drawX}
            className="mt-2"
          />
          <p className="text-[12px] text-muted-foreground">{t("formula")}</p>
        </div>
      </div>
      <p className="max-w-[72ch] text-muted-foreground">{t("footnote")}</p>
    </section>
  );
}

const NOTES = ["modelled", "standards", "formats", "draft"] as const;

function GeneralNotes() {
  const t = useTranslations("landing");
  return (
    <section className={cn(styles.section, styles.notesSection, "flex flex-wrap gap-10")} data-draw>
      <RailMarks label={t("rail.s4")} />
      <div className="flex flex-[1_1_300px] flex-col gap-4">
        <p className="label-caps text-muted-foreground">{t("notes.label")}</p>
        <h2 className={cn(styles.display, styles.h2Notes)}>{t("notes.title")}</h2>
      </div>
      <ol className="flex flex-[2_1_460px] flex-col border-t border-foreground">
        {NOTES.map((key, i) => (
          <li key={key} className="flex gap-5 border-b border-border py-3.5">
            <span className="text-muted-foreground" aria-hidden>
              {t("notes.number", { n: i + 1 })}
            </span>
            <span>{t(`notes.items.${key}`)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/**
 * The close: how to get an account, worded for whether public sign-up is open (`AccessAction`), and the end of
 * the running dimension, which turns at the rail's foot into the purple line.
 */
function Access() {
  const t = useTranslations("landing");
  return (
    <section id="access" className={cn(styles.section, styles.accessSection, "flex flex-col items-start gap-6")} data-draw>
      <RailMarks label={t("rail.s5")} />
      <p className="label-caps text-muted-foreground">{t("access.label")}</p>
      <h2 className={cn(styles.display, styles.h2Final)}>{t("access.title", { appName: APP_NAME })}</h2>
      <AccessAction />
      <div className={styles.finalLine} aria-hidden>
        <span className={cn(styles.finalLabel, styles.rise)} style={delay(0.9)}>
          {t("access.lines")}
        </span>
        <span className={cn(styles.finalRule, styles.drawX)} style={delay(0.3)} />
        <span className={styles.finalTick} />
      </div>
    </section>
  );
}

/** A drawing's title block, on the same left edge as the rail. */
function Footer({ year }: { year: number }) {
  const t = useTranslations("landing.footer");
  const cells = [
    ["drawing", "drawingValue"],
    ["sheet", "sheetValue"],
    ["scale", "scaleValue"],
  ] as const;
  return (
    <footer className={cn(styles.edges, "mx-auto max-w-[1200px] pt-12 pb-10")}>
      <div className={cn(styles.titleBlock, "label-caps")}>
        <div className={cn(styles.titleCell, styles.titleWide)}>
          <Wordmark className="self-start text-[26px]" />
        </div>
        {cells.map(([label, value]) => (
          <div key={label} className={styles.titleCell}>
            <span className="text-muted-foreground">{t(label)}</span>
            <span>{t(value)}</span>
          </div>
        ))}
        <div className={styles.titleCell}>
          <span className="text-muted-foreground">{t("copyright")}</span>
          {/* The product name keeps its lowercase in a label row (design-guidelines.md "Brand"). */}
          <span className="normal-case">{t("copyrightValue", { year: String(year), appName: APP_NAME })}</span>
        </div>
        <div className={cn(styles.titleCell, styles.titleWide)}>
          <span className="text-muted-foreground">{t("account")}</span>
          <Link href={SIGN_IN_HREF} className="self-start text-link underline-offset-4 hover:underline">
            {t("signIn")}
          </Link>
        </div>
      </div>
    </footer>
  );
}
