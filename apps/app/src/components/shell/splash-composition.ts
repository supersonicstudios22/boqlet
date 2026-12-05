/**
 * The sign-in splash's composition (splash.tsx): the brand's shapes, laid out afresh for every sign-in around the
 * logo animation. Random, within rules that keep it calm and on-brand (design-guidelines.md "Sign-in splash"):
 *
 * - 4 to 6 shapes from the poster language: square, circle, quarter circle, triangle, ink bar; each kind once
 *   before any repeats, each data colour once before any repeats, the bar always ink.
 * - Snapped to the 24 px grid drawn behind them, one shape per quarter of the screen before any quarter gets a
 *   second, never over the logo or another shape, and allowed to run a third off the screen's edge.
 * - One entrance for all of them per sign-in (rise, pop, slide out from the logo, or wipe as if drawn), staggered
 *   while "b" and "q" split; a few pixels' drift left as the word slides; and, once "boqlet" has settled, a purple
 *   dimension line drawn over the largest shape that is fully on screen.
 *
 * Pure: `rand` (a `Math.random` stand-in) decides everything, so tests can pin it.
 */

export const SPLASH_CELL = 24;

export const SHAPE_KINDS = ["square", "circle", "quarter", "triangle", "bar"] as const;
export type ShapeKind = (typeof SHAPE_KINDS)[number];

export const SHAPE_COLORS = ["blue", "orange", "yellow", "red"] as const;
export type ShapeColor = (typeof SHAPE_COLORS)[number] | "ink";

export const ENTRANCES = ["rise", "pop", "slide", "wipe"] as const;
export type Entrance = (typeof ENTRANCES)[number];

export type Side = "left" | "right" | "top" | "bottom";

export type SplashShape = {
  kind: ShapeKind;
  color: ShapeColor;
  /** Top-left corner and size, in px, on the grid. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Quarter turns (the quarter circle's and the triangle's orientation). */
  turn: 0 | 90 | 180 | 270;
  /** Seconds after the splash opens. */
  delay: number;
  /** px the shape drifts left as the word slides. */
  drift: number;
  /** "slide": where it starts, relative to its place (toward the logo). */
  fromX: number;
  fromY: number;
  /** "wipe": the side it is drawn from. */
  wipeFrom: Side;
};

export type SplashComposition = {
  entrance: Entrance;
  shapes: SplashShape[];
  /** The shape the dimension line measures (its top edge), if one is fully on screen with room above it. */
  measured: number | null;
};

type Box = { x: number; y: number; w: number; h: number };

/** The logo's box (splash.module.css: `width: min(70vw, 640px)`, centred; the viewBox is 3559 × 940). */
export function logoBox(width: number, height: number): Box {
  const w = Math.min(width * 0.7, 640);
  const h = (w * 940) / 3559;
  return { x: (width - w) / 2, y: (height - h) / 2, w, h };
}

const overlaps = (a: Box, b: Box, gap: number) =>
  a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

function shuffle<T>(items: readonly T[], rand: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

const pick = <T>(items: readonly T[], rand: () => number): T => items[Math.floor(rand() * items.length)]!;

const snap = (v: number) => Math.round(v / SPLASH_CELL) * SPLASH_CELL || 0; // never -0

export function composeSplash(rand: () => number, width: number, height: number): SplashComposition {
  const cell = SPLASH_CELL;
  const logo = logoBox(width, height);
  // Two cells of air around the logo; the shapes keep out of it.
  const keepOut = { x: logo.x - 2 * cell, y: logo.y - 2 * cell, w: logo.w + 4 * cell, h: logo.h + 4 * cell };
  const centre = { x: width / 2, y: height / 2 };
  // Sizes in cells, smaller on a phone: 2–6 cells (48–144 px) on a desktop.
  const maxCells = Math.max(2, Math.min(6, Math.floor(Math.min(width, height) / 120)));
  const sizes = Array.from({ length: maxCells - 1 }, (_, i) => i + 2);

  const count = 4 + Math.floor(rand() * 3);
  const kinds = [...shuffle(SHAPE_KINDS, rand), ...shuffle(SHAPE_KINDS, rand)].slice(0, count);
  const colors = [...shuffle(SHAPE_COLORS, rand), ...shuffle(SHAPE_COLORS, rand)];
  const quarters = [...shuffle([0, 1, 2, 3], rand), ...shuffle([0, 1, 2, 3], rand)];
  const entrance = pick(ENTRANCES, rand);

  const shapes: SplashShape[] = [];
  let coloured = 0;
  kinds.forEach((kind, i) => {
    const cells = pick(sizes, rand);
    const w = (kind === "bar" ? Math.max(3, cells + 1) : cells) * cell;
    const h = kind === "bar" ? cell / 2 : cells * cell;
    const q = quarters[i]!;
    const area = { x: q % 2 === 0 ? 0 : width / 2, y: q < 2 ? 0 : height / 2, w: width / 2, h: height / 2 };
    for (let attempt = 0; attempt < 40; attempt++) {
      // Up to a third off the screen's outer edges, never across the middle into another quarter's half.
      const minX = q % 2 === 0 ? -w / 3 : area.x;
      const maxX = q % 2 === 0 ? area.x + area.w - w : width - (2 * w) / 3;
      const minY = q < 2 ? -h / 3 : area.y;
      const maxY = q < 2 ? area.y + area.h - h : height - (2 * h) / 3;
      if (maxX < minX || maxY < minY) break;
      const box = { x: snap(minX + rand() * (maxX - minX)), y: snap(minY + rand() * (maxY - minY)), w, h };
      if (overlaps(box, keepOut, 0) || shapes.some((s) => overlaps(box, s, cell))) continue;
      // Slide out from the logo, as "b" and "q" do from the "o": start a little toward the centre.
      const dx = centre.x - (box.x + w / 2);
      const dy = centre.y - (box.y + h / 2);
      const length = Math.hypot(dx, dy) || 1;
      const reach = Math.min(48, length / 4);
      shapes.push({
        kind,
        color: kind === "bar" ? "ink" : colors[coloured++]!,
        ...box,
        turn: kind === "quarter" || kind === "triangle" ? pick([0, 90, 180, 270] as const, rand) : 0,
        delay: 0,
        drift: 4 + Math.round(rand() * 8),
        fromX: Math.round((dx / length) * reach),
        fromY: Math.round((dy / length) * reach),
        wipeFrom: pick(["left", "right", "top", "bottom"] as const, rand),
      });
      break;
    }
  });

  // They arrive one after another, in a random order, while "b" and "q" split (0.6–1.45 s).
  shuffle(
    shapes.map((_, i) => i),
    rand,
  ).forEach((index, order) => {
    shapes[index]!.delay = Math.round((0.3 + order * 0.14 + rand() * 0.06) * 100) / 100;
  });

  const measurable = shapes
    .map((s, i) => ({ s, i }))
    .filter(({ s }) => s.kind !== "bar" && s.kind !== "triangle" && s.x >= cell && s.x + s.w <= width - cell && s.y >= 2 * cell && s.y + s.h <= height);
  // The largest of them, so the line reads (a random one of equals).
  const widest = Math.max(0, ...measurable.map(({ s }) => s.w));
  const largest = measurable.filter(({ s }) => s.w === widest);
  const measured = largest.length ? pick(largest, rand).i : null;

  return { entrance, shapes, measured };
}
