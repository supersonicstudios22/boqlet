"use client";

import { useEffect, useId, useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { useGuide } from "./use-guide";

/*
 * One-time tips of the first-run guide (DEC-419): a short note beside one control the first time a person opens a
 * screen. Never blocking, never moving focus; "Got it" or Esc (with focus in the note) marks it read, "Don't show tips"
 * turns them all off (Help › Getting started turns them on again). One tip at a time: the first unread one whose
 * control is on the screen, found by a CSS selector (the screens' own test ids), so one host in the app frame serves
 * every screen (`GUIDE_TIPS`).
 */

export type Tip = { id: TipId; anchor: string };

export const TIP_IDS = [
  "projectUpload",
  "boqNextStep",
  "questionsFirst",
  "questionsApply",
  "sheetLine",
  "sheetEdit",
  "lineOrigin",
  "libraryStandard",
  "rulesAnswer",
  "itemsImport",
  "namesMeaning",
] as const;
export type TipId = (typeof TIP_IDS)[number];

type Box = { top: number; left: number; width: number; height: number };

/**
 * Browser specs drive the app as a new person would, so tips would cover the controls they click: an automated
 * browser sees none unless a spec asks for them (`localStorage["boqlet.guideTips"] = "on"`).
 */
function automated(): boolean {
  if (typeof navigator === "undefined" || !navigator.webdriver) return false;
  try {
    return window.localStorage.getItem("boqlet.guideTips") !== "on";
  } catch {
    return true;
  }
}

function boxOf(anchor: string): Box | null {
  const el = document.querySelector<HTMLElement>(anchor);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return null;
  if (r.bottom < 0 || r.top > window.innerHeight) return null;
  return { top: r.top, left: r.left, width: r.width, height: r.height };
}

/** Where the note goes: below the control when there is room, else above; kept inside the window. */
export function placeNote(box: Box, note: { width: number; height: number }, view: { width: number; height: number }) {
  const gap = 8;
  const below = box.top + box.height + gap;
  const top = below + note.height <= view.height ? below : Math.max(gap, box.top - gap - note.height);
  const left = Math.min(Math.max(gap, box.left), Math.max(gap, view.width - note.width - gap));
  return { top, left };
}

/** Every tip, in the order a person meets them; the anchors are the screens' test ids. */
export const GUIDE_TIPS: readonly Tip[] = [
  { id: "projectUpload", anchor: '[data-testid="overview-upload"], [data-testid="model-drop-zone"]' },
  { id: "boqNextStep", anchor: '[data-testid="boq-header"] [data-slot="button"].bg-action' },
  { id: "questionsFirst", anchor: '[data-testid="question-row"][data-answered="false"]' },
  { id: "questionsApply", anchor: '[data-testid="questions-regenerate"]' },
  { id: "sheetLine", anchor: '[data-testid="sheet-line"]' },
  { id: "lineOrigin", anchor: '[data-testid="where-from"]' },
  { id: "sheetEdit", anchor: '[data-testid="sheet-line"] [data-column="description"]' },
  { id: "libraryStandard", anchor: '[data-testid="firm-standard"]' },
  { id: "rulesAnswer", anchor: '[data-testid="question"]' },
  { id: "itemsImport", anchor: '[data-testid="code-import"]' },
  { id: "namesMeaning", anchor: '[data-testid="names-table"] tbody tr' },
];

/** The tips' one host, in the app frame of every signed-in page. */
export function GuideHost() {
  return <GuideTips tips={GUIDE_TIPS} />;
}

export function GuideTips({ tips }: { tips: readonly Tip[] }) {
  const t = useTranslations("guide");
  const guide = useGuide();
  const titleId = useId();
  const [box, setBox] = useState<Box | null>(null);
  const [current, setCurrent] = useState<Tip | null>(null);
  const candidates = guide.ready && !guide.tipsOff && !automated() ? tips.filter((tip) => !guide.seen(tip.id)) : [];
  const key = candidates.map((c) => c.id).join(",");

  useEffect(() => {
    if (!key) return;
    const pending = tips.filter((tip) => key.split(",").includes(tip.id));
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        for (const tip of pending) {
          const b = boxOf(tip.anchor);
          if (b) {
            setCurrent((c) => (c?.id === tip.id ? c : tip));
            setBox(b);
            return;
          }
        }
        setCurrent(null);
        setBox(null);
      });
    };
    measure();
    // Controls appear as data loads; a light poll finds them without watching the whole page.
    const poll = window.setInterval(measure, 800);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      cancelAnimationFrame(frame);
      window.clearInterval(poll);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [key, tips]);

  // The state may still hold a tip just read or turned off: show only one that is still to read.
  if (!current || !box || !candidates.some((c) => c.id === current.id)) return null;
  const width = 300;
  const place = placeNote(box, { width, height: 150 }, { width: window.innerWidth, height: window.innerHeight });
  const done = () => guide.markSeen(current.id);
  return (
    <>
      <div
        aria-hidden
        className="pointer-events-none fixed z-40 ring-2 ring-ring"
        style={{ top: box.top, left: box.left, width: box.width, height: box.height }}
      />
      <div
        role="dialog"
        aria-modal="false"
        aria-labelledby={titleId}
        className="fixed z-50 flex flex-col gap-2 border border-border bg-popover p-3 text-popover-foreground shadow-md"
        style={{ top: place.top, left: place.left, width }}
        data-testid="guide-tip"
        data-tip={current.id}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            done();
          }
        }}
      >
        <p className="label-caps text-muted-foreground">{t("tipLabel")}</p>
        <p id={titleId} className="font-semibold text-foreground-strong">
          {t(`tips.${current.id}.title`)}
        </p>
        <p className="text-muted-foreground">{t(`tips.${current.id}.body`)}</p>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button size="sm" onClick={done} data-testid="guide-tip-done">
            {t("gotIt")}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => guide.setTipsOff(true)} data-testid="guide-tips-off">
            {t("tipsOff")}
          </Button>
        </div>
      </div>
    </>
  );
}
