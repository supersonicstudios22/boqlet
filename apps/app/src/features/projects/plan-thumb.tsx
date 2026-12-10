import { useId } from "react";
import { cn } from "@/lib/utils";

/*
 * A project card's drawing (P68, replacing P43's poster composition): a small floor plate in hairlines on a fading
 * drafting grid, like the landing page's hero drawing. The shape, its hand and the bay spacing come from the
 * project id, so a project keeps its drawing and projects stay recognisable at a glance. Decorative.
 */

/** Plate outlines on a 10-unit grid inside x 20..100, y 8..48 (the viewBox leaves room for the dimension line). */
const SHAPES = [
  "M20 8 H100 V48 H20 Z", // a rectangle
  "M20 8 H100 V28 H60 V48 H20 Z", // an L
  "M20 8 H100 V48 H80 V28 H40 V48 H20 Z", // a U
  "M20 8 H100 V28 H70 V48 H50 V28 H20 Z", // a T
  "M20 8 H70 V28 H100 V48 H20 Z", // a step
  "M40 8 H100 V48 H20 V28 H40 Z", // a notched corner
] as const;

export function PlanThumb({ seed, className }: { seed: number; className?: string }) {
  const clip = useId();
  // Different bits for the shape, the hand and the bays, so close ids still differ.
  const shape = SHAPES[(seed ^ (seed >>> 16)) % SHAPES.length]!;
  const mirror = ((seed >>> 7) & 1) === 1;
  const bay = [16, 20, 10][(seed >>> 11) % 3]!;
  const bays: number[] = [];
  for (let x = 20 + bay; x < 100; x += bay) bays.push(x);
  return (
    <div aria-hidden className={cn("drafting-grid overflow-hidden rounded-[var(--radius)] border border-border bg-panel", className)}>
      <svg viewBox="0 0 120 60" className="h-full w-full" preserveAspectRatio="xMidYMid meet">
        <g transform={mirror ? "translate(120 0) scale(-1 1)" : undefined}>
          <clipPath id={clip}>
            <path d={shape} />
          </clipPath>
          <path d={shape} className="fill-muted" />
          <g clipPath={`url(#${clip})`} className="stroke-border-strong">
            {bays.map((x) => (
              <line key={x} x1={x} y1={8} x2={x} y2={48} vectorEffect="non-scaling-stroke" />
            ))}
            <line x1={20} y1={28} x2={100} y2={28} vectorEffect="non-scaling-stroke" />
          </g>
          <path d={shape} fill="none" className="stroke-foreground" strokeWidth={1.25} vectorEffect="non-scaling-stroke" />
        </g>
        {/* The overall dimension under the plate, with the slashed end ticks of the running dimension. */}
        <g className="stroke-muted-foreground" vectorEffect="non-scaling-stroke">
          <line x1={20} y1={54} x2={100} y2={54} vectorEffect="non-scaling-stroke" />
          <line x1={17.5} y1={56.5} x2={22.5} y2={51.5} vectorEffect="non-scaling-stroke" />
          <line x1={97.5} y1={56.5} x2={102.5} y2={51.5} vectorEffect="non-scaling-stroke" />
        </g>
      </svg>
    </div>
  );
}
