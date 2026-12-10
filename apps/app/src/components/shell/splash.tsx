"use client";

import { useEffect, useState, useSyncExternalStore, type CSSProperties } from "react";
import { DimensionRule } from "@/components/dimension-rule";
import { cn } from "@/lib/utils";
import { LOGO_FOLD_MS, Logo } from "./logo";
import { composeSplash, type SplashComposition, type SplashShape } from "./splash-composition";
import styles from "./splash.module.css";

const KEY = "boqlet-splash";
/** The wordmark holds this long before it folds (splash.module.css times the shapes to it). */
const HOLD_S = 0.5;
/** The hold, the fold into the mark (1.2 s, logo-motion.css), and 0.9 s on the mark; then the fade. */
const PLAY_MS = HOLD_S * 1000 + LOGO_FOLD_MS + 900;
/** With reduced motion: the finished logo, this long in all, with no fade (review C-33, DEC-52). */
const STILL_MS = 300;
const FADE_MS = 300;

/** Called by a sign-in just before it loads the app: the next page opens with the splash. */
export function requestSplash() {
  try {
    sessionStorage.setItem(KEY, "1");
  } catch {
    // No storage (private mode limits): no splash.
  }
}

// Read once per page load and cleared at once, so a reload or a later visit doesn't play it again.
let pending: boolean | null = null;
const listeners = new Set<() => void>();

function take(): boolean {
  if (pending === null) {
    try {
      pending = sessionStorage.getItem(KEY) === "1";
      sessionStorage.removeItem(KEY);
    } catch {
      pending = false;
    }
  }
  return pending;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function finish() {
  pending = false;
  for (const listener of listeners) listener();
}

/**
 * The splash after a sign-in: the logo's fold (the wordmark folding into the mark, as the collapsed rail shows it)
 * over the app while it loads underneath, with the brand's shapes laid out afresh around it each time
 * (splash-composition.ts), then a fade into the app. A click or any key skips it. Shown once per sign-in
 * (`requestSplash`), never on a reload. The sign-in pages show the logo still.
 */
export function Splash() {
  const show = useSyncExternalStore(subscribe, take, () => false);
  return show ? <SplashScreen /> : null;
}

function SplashScreen() {
  const [leaving, setLeaving] = useState(false);
  // Mounted only in the browser (the server snapshot is "no splash"), so the window's size is there.
  const [composition] = useState(() => composeSplash(Math.random, window.innerWidth, window.innerHeight));

  useEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Reduced motion: the still logo, then the app at once (a fade is motion too).
    const timer = setTimeout(still ? finish : () => setLeaving(true), still ? STILL_MS : PLAY_MS);
    const skip = () => (still ? finish() : setLeaving(true));
    window.addEventListener("keydown", skip);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("keydown", skip);
    };
  }, []);

  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(finish, FADE_MS);
    return () => clearTimeout(timer);
  }, [leaving]);

  return (
    <div
      aria-hidden
      data-testid="splash"
      className={cn(styles.screen, leaving && styles.leaving)}
      onClick={() => setLeaving(true)}
    >
      <Shapes composition={composition} />
      <Logo state="fold" delay={HOLD_S} decorative className={cn(styles.logo, "h-auto")} />
    </div>
  );
}

const COLOR: Record<SplashShape["color"], string> = {
  blue: "var(--data-blue)",
  orange: "var(--data-orange)",
  yellow: "var(--data-yellow)",
  red: "var(--data-red)",
  ink: "var(--foreground)",
};

const WIPE: Record<SplashShape["wipeFrom"], string> = {
  left: "inset(0 100% 0 0)",
  right: "inset(0 0 0 100%)",
  top: "inset(0 0 100% 0)",
  bottom: "inset(100% 0 0 0)",
};

function Shapes({ composition }: { composition: SplashComposition }) {
  const { entrance, shapes, measured } = composition;
  return (
    <div className={styles.shapes} data-testid="splash-shapes" data-entrance={entrance}>
      {shapes.map((shape, i) => (
        <div
          key={i}
          className={styles.piece}
          data-kind={shape.kind}
          style={{ left: shape.x, top: shape.y, width: shape.w, height: shape.h, "--drift": `${-shape.drift}px` } as CSSProperties}
        >
          <div
            className={cn(styles.enter, styles[entrance])}
            style={
              {
                "--delay": `${shape.delay}s`,
                "--from-x": `${shape.fromX}px`,
                "--from-y": `${shape.fromY}px`,
                "--clip": WIPE[shape.wipeFrom],
              } as CSSProperties
            }
          >
            <ShapeBody shape={shape} />
          </div>
          {i === measured && (
            <DimensionRule tone="link" className={styles.measure} lineClassName={styles.measureLine} />
          )}
        </div>
      ))}
    </div>
  );
}

/** One of the poster language's shapes (the landing hero's and the sign-in poster's), in its colour and turn. */
function ShapeBody({ shape }: { shape: SplashShape }) {
  const color = COLOR[shape.color];
  const turn = shape.turn ? { transform: `rotate(${shape.turn}deg)` } : undefined;
  if (shape.kind === "triangle")
    return (
      <svg viewBox="0 0 100 100" className="block size-full" style={{ color, ...turn }}>
        <polygon points="6,94 50,8 94,94" fill="currentColor" stroke="currentColor" strokeWidth="6" strokeLinejoin="round" />
      </svg>
    );
  const shapeClass = {
    square: "rounded-[var(--radius-shape)]",
    circle: "rounded-full",
    quarter: "rounded-[var(--radius-shape)] rounded-tl-full",
    bar: "rounded-[var(--radius-shape)]",
  }[shape.kind];
  return <div className={cn("size-full", shapeClass)} style={{ background: color, ...turn }} />;
}
