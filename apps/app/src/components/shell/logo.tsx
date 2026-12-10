import type { CSSProperties } from "react";
import { APP_NAME } from "@/config";
import { cn } from "@/lib/utils";
import glyphs from "./logo-glyphs.json";
import styles from "./logo.module.css";

/*
 * The boqlet logo, "Turn" (docs/brand/logo/README.md): every letter of "boq" is one "o" plus a stem, and the
 * mark is that "o" with both stems. Drawn from the JetBrains Mono ExtraBold outlines in
 * docs/brand/logo/glyphs.json (copied as logo-glyphs.json; logo.test.ts keeps the copy the same), the motion
 * from logo-motion.css (in logo.module.css). "boq" and the mark are in `--brand`, "let" in the text colour
 * (`currentColor`); `mono` draws everything in `currentColor`.
 */

/** The fold's length (logo-motion.css). */
export const LOGO_FOLD_MS = 1200;

/**
 * `wordmark` and `mark` are still; `fold` plays wordmark → mark once, `unfold` mark → wordmark (the fold in
 * reverse). A change of state plays from the start.
 */
export type LogoState = "wordmark" | "mark" | "fold" | "unfold";

/** wordmark-light.svg's viewBox. */
const WORD_BOX = "25 -730 3510 910";
/** mark.svg's viewBox (-155 -730 910 910), moved with the "o" to where the fold leaves it (600 + 900 units). */
const MARK_BOX = "1345 -730 910 910";
/** The loading mark's viewBox (motion-reference.html): the mark's, with room for its corners as it turns. */
const SPIN_BOX = "-185 -760 970 970";

const { cells } = glyphs;
const brand: CSSProperties = { fill: "var(--brand)" };
const stem = (s: { x: number; y: number; w: number; h: number }) => ({ x: s.x, y: s.y, width: s.w, height: s.h });

/** The letters, grouped as motion-reference.html groups them: b and q move as units, "let" on its own. */
function Letters({ mono }: { mono?: boolean }) {
  return (
    <g className={styles.ca}>
      <g style={mono ? undefined : brand} fill={mono ? "currentColor" : undefined}>
        <g className={styles.cb}>
          <path d={glyphs.o} transform={`translate(${cells.b} 0)`} />
          <rect {...stem(glyphs.bStem)} transform={`translate(${cells.b} 0)`} />
        </g>
        <path d={glyphs.o} transform={`translate(${cells.o} 0)`} />
        <g className={styles.cq}>
          <g transform={`translate(${cells.q} 0)`}>
            <path d={glyphs.o} />
            <rect {...stem(glyphs.qStem)} />
          </g>
        </g>
      </g>
      <g className={styles.cl} fill="currentColor">
        <path d={glyphs.l} transform={`translate(${cells.l} 0)`} />
        <path d={glyphs.e} transform={`translate(${cells.e} 0)`} />
        <path d={glyphs.t} transform={`translate(${cells.t} 0)`} />
      </g>
    </g>
  );
}

type LogoProps = {
  state?: LogoState;
  /**
   * For `fold` and `unfold`: `word` keeps the wordmark's box (the mark ends centred in it: the splash, the landing
   * hero); `fit` narrows the box to what shows (the side rail).
   */
  frame?: "word" | "fit";
  /** Seconds before a fold or unfold starts. */
  delay?: number;
  mono?: boolean;
  /** The accessible name; the product name by default. */
  label?: string;
  /** Hidden from assistive tech, when the name is already on the page. */
  decorative?: boolean;
  /** Sizing: by the font size like text (`text-[22px]`), or by width (`w-full h-auto`). */
  className?: string;
};

/**
 * The logo in any of its states, still or moving. Sized by the font size, its letters at that size. With
 * `prefers-reduced-motion` a fold or unfold shows its end state at once (logo.module.css).
 */
export function Logo({ state = "wordmark", frame = "word", delay, mono, label = APP_NAME, decorative, className }: LogoProps) {
  const moving = state === "fold" || state === "unfold";
  const a11y = decorative ? { "aria-hidden": true as const } : { role: "img", "aria-label": label };
  const motion = moving ? cn(styles.play, state === "unfold" && styles.reverse) : state === "mark" && styles.folded;
  const style = delay ? ({ "--logo-delay": `${delay}s` } as CSSProperties) : undefined;
  if (moving && frame === "fit") {
    return (
      <span key={state} {...a11y} data-logo={state} style={style} className={cn(styles.fit, motion, "text-[22px]", className)}>
        <svg viewBox={WORD_BOX} aria-hidden focusable="false" className={cn(styles.art, "overflow-visible")}>
          <Letters mono={mono} />
        </svg>
      </span>
    );
  }
  return (
    <svg
      key={state}
      viewBox={state === "mark" ? MARK_BOX : WORD_BOX}
      {...a11y}
      data-logo={state}
      style={style}
      className={cn(styles.logo, motion, "h-[0.91em] w-auto text-[22px]", className)}
    >
      <Letters mono={mono} />
    </svg>
  );
}

/** The full logo, still. */
export function Wordmark(props: Omit<LogoProps, "state" | "frame">) {
  return <Logo {...props} state="wordmark" />;
}

/** The compact mark, still: the collapsed rail and small spaces. */
export function Mark(props: Omit<LogoProps, "state" | "frame">) {
  return <Logo {...props} state="mark" />;
}

/**
 * The loading state: the mark's looping half-turn. `label` is what screen readers hear ("Loading…"); pass
 * `decorative` only where the surrounding UI already says it is loading. With reduced motion it stays still.
 */
export function LoadingMark({ label, decorative, mono, className }: { label?: string; decorative?: boolean; mono?: boolean; className?: string }) {
  const a11y = decorative || !label ? { "aria-hidden": true as const } : { role: "img", "aria-label": label };
  return (
    <svg viewBox={SPIN_BOX} {...a11y} data-logo="loading" className={cn(styles.logo, "size-4", className)}>
      <g className={styles.sp}>
        <g style={mono ? undefined : brand} fill={mono ? "currentColor" : undefined}>
          <path d={glyphs.o} />
          <rect {...stem(glyphs.bStem)} />
          <rect {...stem(glyphs.qStem)} />
        </g>
      </g>
    </svg>
  );
}
