import type { CSSProperties, ReactNode } from "react";
import { TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { DimensionRule } from "@/components/dimension-rule";
import { Logo, Wordmark } from "@/components/shell/logo";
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
 * the app. The running dimension (P59) in the new brand (P66, docs/design/marketing/plan.md): one fixed light
 * look, Inter with mono labels, ink hairlines, purple only for actions and the section you are in, and one grey
 * band that shows the BoQ sheet as the app draws it (P68; dark until then). Server-rendered; `LandingMotion` and `AccessAction` are the
 * only client code.
 */
export function LandingPage() {
  const t = useTranslations("shell");
  return (
    <div className={styles.page} data-landing>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:top-1 focus:left-2 focus:z-50 focus:inline-flex focus:min-h-10 focus:items-center focus:border focus:border-border focus:bg-background focus:px-3"
      >
        {t("skipToContent")}
      </a>
      <LandingMotion />
      <Header />
      <main id="main" className={styles.frame}>
        <div className={styles.rail} aria-hidden />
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
        <Wordmark className="text-[22px] sm:text-[24px]" />
      </Link>
      <nav aria-label={t("label")} className="flex items-center gap-x-7">
        <a href="#what" className="hidden text-muted-foreground hover:text-foreground min-[721px]:inline">
          {t("what")}
        </a>
        <a href="#how" className="hidden text-muted-foreground hover:text-foreground min-[721px]:inline">
          {t("how")}
        </a>
        <Link href={SIGN_IN_HREF} className={cn(buttonVariants({ variant: "outline" }), "px-4")} data-testid="landing-sign-in">
          {t("signIn")}
        </Link>
      </nav>
    </header>
  );
}

/**
 * A section's station on the rail: its slashed tick and its number. The hero's tick is the rail's start (a
 * straight end tick). The section in view gets the purple tick (`data-active`, set by `LandingMotion`).
 */
function RailMarks({ label, hero = false }: { label: string; hero?: boolean }) {
  return (
    <>
      <div className={hero ? styles.railStart : styles.tick} aria-hidden />
      <div className={cn(styles.railLabel, !hero && styles.rise)} aria-hidden>
        {label}
      </div>
    </>
  );
}

function Eyebrow({ children, className }: { children: string; className?: string }) {
  return <p className={cn("label-caps text-muted-foreground", className)}>{children}</p>;
}

function Hero() {
  const t = useTranslations("landing");
  return (
    <section className={cn(styles.section, styles.hero)} aria-labelledby="landing-title" data-station>
      <RailMarks label={t("rail.s0")} hero />
      <div className={styles.heroGrid}>
        <div className="flex min-w-0 flex-col gap-7">
          <Eyebrow className="text-foreground">{t("hero.label")}</Eyebrow>
          {/* The signature, not the headline: its letters stay no bigger than the h1's (design.md "Brand"). */}
          <Logo state="unfold" className={cn(styles.heroLogo, "h-auto")} />
          <h1 id="landing-title" className={cn(styles.display, styles.h1)}>
            {t("hero.title")}
          </h1>
          <p className={cn(styles.lead, "max-w-[54ch]")}>{t("hero.lead")}</p>
          <div className="flex flex-wrap gap-3">
            <a href="#how" className={cn(buttonVariants(), "px-5")}>
              {t("hero.seeHow")}
            </a>
            <a href="#access" className={cn(buttonVariants({ variant: "outline" }), "px-5")} data-testid="landing-to-access">
              {t("hero.toAccess")}
            </a>
          </div>
        </div>
        <HeroDrawing area={t("hero.area")} elements={t("hero.elements")} />
      </div>
    </section>
  );
}

/** The plate's outline: an L on an 80-unit structural grid (four bays across the top band, two down the leg). */
const PLATE = "M40 40 H360 V200 H200 V360 H40 Z";
/** The outer walls, cut: the band between the plate's outline and its inner face, 6 units in. */
const WALLS = `${PLATE} M46 46 V354 H194 V194 H354 V46 Z`;
/** The structural grid's axes: columns 1–5 across, rows A–E down. */
const AXES = [40, 120, 200, 280, 360];
/** The partitions, broken where a door opens. */
const PARTITIONS = "M120 46 V160 M120 180 V194 M200 46 V120 M120 120 H140 M160 120 H280 M280 46 V140 M280 160 V194 M46 200 H150 M170 200 H194 M46 280 H90 M110 280 H194";
/** Each door: its leaf, open, and its swing, into the room. */
const DOORS = [
  "M120 160 H100 A20 20 0 0 0 120 180",
  "M140 120 V100 A20 20 0 0 1 160 120",
  "M280 140 H300 A20 20 0 0 1 280 160",
  "M150 200 V220 A20 20 0 0 0 170 200",
  "M90 280 V300 A20 20 0 0 0 110 280",
  "M220 194 V170 A24 24 0 0 1 244 194",
];
/** Windows in the outer walls: [x, y, width, height] of the wall's opening. */
const WINDOWS: [number, number, number, number][] = [
  [60, 40, 40, 6], [300, 40, 40, 6], [40, 60, 6, 40], [40, 220, 6, 40], [40, 300, 6, 40],
  [354, 80, 6, 80], [80, 354, 80, 6], [296, 194, 40, 6], [194, 290, 6, 40],
];
/** Columns where the grid meets the partitions inside the plate. */
const COLUMNS = [[120, 120], [200, 120], [280, 120], [120, 200], [120, 280]];
/** The stair's treads, in the core between axes 3 and 4. */
const TREADS = Array.from({ length: 9 }, (_, i) => 208 + i * 8);

/**
 * The hero's drawing (P66, layered in P69): a floor plan in ink, as on a tender drawing. The structural grid with
 * its bubbles under everything; the plate with its cut outer walls, windows and entrance; partitions, doors and their
 * swings, a stair and the columns; one room picked out in the accent, as the elements behind a BoQ line are; and the
 * plate measured by two dimension lines (its area across the top, its elements down the side) over a running chain
 * of the bays. The outline draws itself once the logo has unfolded and the layers arrive after it; with reduced
 * motion it is simply there. Decorative: the measurements are in the copy beside it.
 */
function HeroDrawing({ area, elements }: { area: string; elements: string }) {
  return (
    <div className={cn(styles.heroDrawing, "drafting-grid")} aria-hidden>
      <svg viewBox="0 0 400 400" className={styles.plate}>
        <g className={styles.heroAxes}>
          {AXES.map((v, i) => (
            <g key={v}>
              <path d={`M${v} 32 V378 M32 ${v} H378`} className={styles.axis} />
              <circle cx={v} cy={388} r={9} className={styles.bubble} />
              <text x={v} y={388} className={styles.bubbleText}>
                {i + 1}
              </text>
              <circle cx={388} cy={v} r={9} className={styles.bubble} />
              <text x={388} y={v} className={styles.bubbleText}>
                {String.fromCharCode(65 + i)}
              </text>
            </g>
          ))}
        </g>
        <path d={PLATE} className={cn(styles.plateFill, styles.heroFade)} />
        <rect x={283} y={49} width={68} height={142} className={cn(styles.pick, styles.heroPick)} />
        <g className={styles.heroFade}>
          {TREADS.map((x) => (
            <path key={x} d={`M${x} 52 V114`} className={styles.bay} />
          ))}
          <path d="M206 83 H268 M260 77 L268 83 L260 89" className={styles.bay} />
          {DOORS.map((d) => (
            <path key={d} d={d} className={styles.swing} />
          ))}
          <path d={PARTITIONS} className={styles.partition} />
          {COLUMNS.map(([x, y]) => (
            <rect key={`${x}-${y}`} x={x! - 4} y={y! - 4} width={8} height={8} className={styles.column} />
          ))}
        </g>
        <g className={styles.heroWalls}>
          <path d={WALLS} fillRule="evenodd" className={styles.wall} />
          {/* The entrance, an opening in the wall onto the corridor. */}
          <rect x={220} y={193} width={24} height={8} className={styles.plateFill} />
          {WINDOWS.map(([x, y, w, h]) => (
            <g key={`${x}-${y}`}>
              <rect x={x} y={y} width={w} height={h} className={styles.glass} />
              <path d={w > h ? `M${x} ${y + h / 2} H${x + w}` : `M${x + w / 2} ${y} V${y + h}`} className={styles.bay} />
            </g>
          ))}
        </g>
        <path d={PLATE} pathLength={1} className={cn(styles.outline, styles.heroDraw)} />
        {/* The dimension lines: extension ticks at both ends, the line between; the bays' chain inside them. */}
        <g className={cn(styles.dim, styles.heroDim)}>
          <path d="M40 4 V20 M360 4 V20 M40 12 H360" />
          <path d="M4 40 H20 M4 360 H20 M12 40 V360" />
        </g>
        <g className={cn(styles.chain, styles.heroDim)}>
          <path d={`M40 27 H360 ${AXES.map((v) => `M${v - 3} 30 L${v + 3} 24`).join(" ")}`} />
          <path d={`M27 40 V360 ${AXES.map((v) => `M24 ${v + 3} L30 ${v - 3}`).join(" ")}`} />
        </g>
      </svg>
      <span className={cn(styles.measure, styles.measureX, styles.heroMeasure)}>{area}</span>
      <span className={cn(styles.measure, styles.measureY, styles.heroMeasure)}>{elements}</span>
    </div>
  );
}

const WHAT_ITEMS = ["traceable", "asks", "rules", "revisions"] as const;

/** Four qualities, not a sequence: no numbers (the steps below are the sequence). */
function WhatItIs() {
  const t = useTranslations("landing");
  return (
    <section id="what" className={cn(styles.section, "flex flex-col gap-10")} data-draw data-station>
      <RailMarks label={t("rail.s1")} />
      <SectionHead label={t("what.label")} title={t("what.title")}>
        <p className={styles.lead}>{t("what.lead", { appName: APP_NAME })}</p>
      </SectionHead>
      <ul className={styles.fourUp}>
        {WHAT_ITEMS.map((key, i) => (
          <li key={key} className={styles.item}>
            <span className={cn(styles.itemRule, styles.drawX)} style={delay(i * 0.15)} aria-hidden />
            <h3 className={styles.h3}>{t(`what.items.${key}.title`)}</h3>
            <p className="text-muted-foreground">{t(`what.items.${key}.body`)}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function SectionHead({ label, title, children }: { label: string; title: string; children?: ReactNode }) {
  return (
    <div className="flex max-w-[760px] flex-col gap-4">
      <Eyebrow>{label}</Eyebrow>
      <h2 className={cn(styles.display, styles.h2)}>{title}</h2>
      {children}
    </div>
  );
}

const STEPS = ["upload", "measure", "answer", "export"] as const;

function HowItWorks() {
  const t = useTranslations("landing");
  return (
    <section id="how" className={cn(styles.section, "flex flex-col gap-10")} data-draw data-station>
      <RailMarks label={t("rail.s2")} />
      <SectionHead label={t("how.label")} title={t("how.title")} />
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

/** The Source cell as the app writes it (P64): the word, in the source's colour; "to confirm" with its mark. */
function Source({ kind }: { kind: "derived" | "toConfirm" }) {
  const t = useTranslations("landing.calc");
  return kind === "derived" ? (
    <span className="text-derived">{t("derived")}</span>
  ) : (
    <span className="inline-flex items-center gap-1 whitespace-nowrap text-warning">
      <TriangleAlert aria-hidden className="size-3.5 shrink-0" />
      {t("toConfirm")}
    </span>
  );
}

/**
 * Section 03, the sheet band (P66, light since P68): the product as people use it, on a grey band. A faithful
 * static rebuild of the BoQ sheet, not a screenshot (plan §6): the table with its Source words and the selected
 * line, and beside it the inspector with how that line was calculated.
 */
function HowItIsCalculated() {
  const t = useTranslations("landing.calc");
  const tr = useTranslations("landing.rail");
  return (
    <section className={cn(styles.section, styles.band, "flex flex-col gap-10")} data-draw data-station>
      <div className={styles.bandRail} aria-hidden />
      <RailMarks label={tr("s3")} />
      <div className="flex max-w-[760px] flex-col gap-4">
        <Eyebrow>{t("label")}</Eyebrow>
        <h2 className={cn(styles.display, styles.h2, "text-foreground-strong")}>{t("title")}</h2>
      </div>
      <div className={styles.appFrame}>
        {/* Scrolls sideways on narrow screens: a named, focusable region, so the keyboard can scroll it too. */}
        <div className={styles.tablePanel} role="region" aria-label={t("caption")} tabIndex={0}>
          <table className={styles.sheet}>
            <caption className="sr-only">{t("caption")}</caption>
            <thead>
              <tr>
                <th scope="col" className={styles.code}>{t("columns.code")}</th>
                <th scope="col">{t("columns.description")}</th>
                <th scope="col" className={styles.num}>{t("columns.qty")}</th>
                <th scope="col">{t("columns.unit")}</th>
                <th scope="col">{t("columns.source")}</th>
              </tr>
            </thead>
            <tbody>
              {SHEET.map((row, i) => (
                <tr key={row.key} className={i === 0 ? styles.selected : undefined}>
                  <td className={cn("data text-muted-foreground", styles.code)}>{row.code}</td>
                  <td>{t(`rows.${row.key}`)}</td>
                  <td className={cn("data text-foreground-strong", styles.num, i === 0 && "font-semibold")}>{row.qty}</td>
                  <td className="data">{t(`units.${row.unit}`)}</td>
                  <td className="data">{row.tag && <Source kind={row.tag} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className={styles.inspector}>
          <p className="panel-heading">{t("heading")}</p>
          <div className="flex flex-col gap-4 px-4 pt-3 pb-5">
            <p className="font-semibold text-foreground-strong">{t("rows.wall")}</p>
            <dl className="flex flex-col">
              {(
                [
                  ["gross", "340.575"],
                  ["openings", "−73.413"],
                  ["rounded", "−0.002"],
                ] as const
              ).map(([key, value]) => (
                <div key={key} className="flex justify-between gap-3 border-b border-divider py-2">
                  <dt className="text-muted-foreground">{t(key)}</dt>
                  <dd className="data text-[13px] whitespace-nowrap text-foreground-strong">{t("amount", { value })}</dd>
                </div>
              ))}
            </dl>
            {/* Purple: the selected line's result ("you are here", design.md "The dimension line"). */}
            <DimensionRule
              tone="link"
              label={t("result")}
              labelClassName={cn(styles.result, "font-mono")}
              lineClassName={cn(styles.resultLine, styles.drawX)}
              className={cn(styles.resultRule, "mt-1")}
            />
            <p className="data text-[12px] text-muted-foreground">{t("formula")}</p>
          </div>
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
    <section className={cn(styles.section, styles.notesSection, "flex flex-wrap gap-10")} data-draw data-station>
      <RailMarks label={t("rail.s4")} />
      <div className="flex flex-[1_1_300px] flex-col gap-4">
        <Eyebrow>{t("notes.label")}</Eyebrow>
        <h2 className={cn(styles.display, styles.h2Notes)}>{t("notes.title")}</h2>
      </div>
      <ol className="flex flex-[2_1_460px] flex-col border-t border-foreground">
        {NOTES.map((key, i) => (
          <li key={key} className="flex gap-5 border-b border-border py-4">
            <span className="font-mono text-[13px] leading-[1.6] text-muted-foreground" aria-hidden>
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
 * the running dimension, which turns at the rail's foot into the purple line under the action.
 */
function Access() {
  const t = useTranslations("landing");
  return (
    <section id="access" className={cn(styles.section, styles.accessSection, "flex flex-col items-start gap-6")} data-draw data-station>
      <RailMarks label={t("rail.s5")} />
      <Eyebrow>{t("access.label")}</Eyebrow>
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
    <footer className={cn(styles.edges, "mx-auto max-w-[1200px] pt-14 pb-10")}>
      <div className={styles.titleBlock}>
        <div className={cn(styles.titleCell, styles.titleWide)}>
          <Wordmark className="self-start text-[24px]" />
        </div>
        {cells.map(([label, value]) => (
          <div key={label} className={styles.titleCell}>
            <span className="label-caps text-muted-foreground">{t(label)}</span>
            <span className="font-mono text-[13px]">{t(value)}</span>
          </div>
        ))}
        <div className={styles.titleCell}>
          <span className="label-caps text-muted-foreground">{t("copyright")}</span>
          {/* The product name keeps its lowercase (design.md "Brand"). */}
          <span className="font-mono text-[13px]">{t("copyrightValue", { year: String(year), appName: APP_NAME })}</span>
        </div>
        <div className={cn(styles.titleCell, styles.titleWide)}>
          <span className="label-caps text-muted-foreground">{t("account")}</span>
          <Link href={SIGN_IN_HREF} className="self-start text-link underline-offset-4 hover:underline">
            {t("signIn")}
          </Link>
        </div>
      </div>
    </footer>
  );
}
