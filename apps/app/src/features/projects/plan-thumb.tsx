import { cn } from "@/lib/utils";

/*
 * A project card's drawing (P68, redrawn in P69): a small floor plan as on a tender drawing, on a fading drafting
 * grid like the landing page's hero. A rectangular plate with solid (poché) outer walls, a corridor through it,
 * rooms either side with their doors swinging in, a stair in one room and one room picked out in the accent, as
 * the elements behind a BoQ line are. The plate's width, the corridor's place, the rooms, the stair and the
 * picked room come from the project id, so a project keeps its drawing and projects stay recognisable at a glance.
 * Decorative.
 */

/** A small deterministic generator (mulberry32) from the seed: the same id always draws the same plan. */
function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T,>(r: () => number, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;

/** The view: 120 × 60 units; the plate is centred, 40 units deep. */
const VIEW_W = 120;
const TOP = 8;
const BOTTOM = 52;
/** The outer wall's thickness, the corridor's width, a door's width. */
const WALL = 2.5;
const CORRIDOR = 7;
const DOOR = 5;

interface Room {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  /** The corridor wall the door is in, and the door's hinge x. */
  doorY: number;
  hinge: number;
  /** Whether the room is above the corridor (its door swings up into it). */
  above: boolean;
}

/** Room widths along one side, from x0 to x1, none narrower than 14 units. */
function splits(r: () => number, x0: number, x1: number): number[] {
  const walls: number[] = [];
  let x = x0;
  for (;;) {
    x += pick(r, [16, 20, 24, 28]);
    if (x > x1 - 14) break;
    walls.push(x);
  }
  return walls;
}

/** The plan for a seed: plate, corridor, rooms, the stair's room and the picked room. */
export function planFor(seed: number) {
  const r = random(seed);
  const width = pick(r, [84, 92, 100]);
  const left = (VIEW_W - width) / 2;
  const right = left + width;
  const inner = { x0: left + WALL, x1: right - WALL, y0: TOP + WALL, y1: BOTTOM - WALL };
  // The corridor sits a little above or below the middle.
  const mid = (inner.y0 + inner.y1) / 2 + pick(r, [-5, -2, 2, 5]);
  const cTop = mid - CORRIDOR / 2;
  const cBottom = mid + CORRIDOR / 2;
  const rooms: Room[] = [];
  for (const above of [true, false]) {
    const walls = [inner.x0, ...splits(r, inner.x0, inner.x1), inner.x1];
    for (let i = 0; i + 1 < walls.length; i++) {
      const [x0, x1] = [walls[i]!, walls[i + 1]!];
      // The door near one end of the room, the end chosen per room.
      const hinge = r() < 0.5 ? x0 + 3 : x1 - 3 - DOOR;
      rooms.push({ x0, x1, y0: above ? inner.y0 : cBottom, y1: above ? cTop : inner.y1, doorY: above ? cTop : cBottom, hinge, above });
    }
  }
  const picked = Math.floor(r() * rooms.length);
  let stair = Math.floor(r() * rooms.length);
  if (stair === picked) stair = (stair + 1) % rooms.length;
  return { left, right, inner, cTop, cBottom, rooms, picked, stair };
}

export function PlanThumb({ seed, className }: { seed: number; className?: string }) {
  const { left, right, inner, cTop, cBottom, rooms, picked, stair } = planFor(seed);
  const outer = `M${left} ${TOP} H${right} V${BOTTOM} H${left} Z`;
  const hole = `M${inner.x0} ${inner.y0} V${inner.y1} H${inner.x1} V${inner.y0} Z`;
  // The corridor's two walls, broken at each room's door.
  const corridorWall = (y: number) => {
    const gaps = rooms.filter((room) => room.doorY === y).map((room) => room.hinge).sort((a, b) => a - b);
    const parts: string[] = [];
    let x = inner.x0;
    for (const g of gaps) {
      parts.push(`M${x} ${y} H${g}`);
      x = g + DOOR;
    }
    parts.push(`M${x} ${y} H${inner.x1}`);
    return parts.join(" ");
  };
  const s = rooms[stair]!;
  const treads: number[] = [];
  for (let x = s.x0 + 3; x <= s.x1 - 3; x += 2.5) treads.push(x);
  const p = rooms[picked]!;
  return (
    <div aria-hidden className={cn("drafting-grid overflow-hidden rounded-[var(--radius)] border border-border bg-panel", className)}>
      <svg viewBox={`0 0 ${VIEW_W} 60`} className="h-full w-full" preserveAspectRatio="xMidYMid meet" data-testid="plan-thumb">
        <path d={outer} className="fill-muted" />
        {/* The picked room, as the elements behind a selected BoQ line. */}
        <rect x={p.x0} y={p.y0} width={p.x1 - p.x0} height={p.y1 - p.y0} className="fill-[var(--selection)]" />
        {/* The stair: treads across the room, with the flight's middle line. */}
        <g className="stroke-border-strong">
          {treads.map((x) => (
            <line key={x} x1={x} y1={s.y0 + 2} x2={x} y2={s.y1 - 2} vectorEffect="non-scaling-stroke" />
          ))}
          <line x1={s.x0 + 3} y1={(s.y0 + s.y1) / 2} x2={s.x1 - 3} y2={(s.y0 + s.y1) / 2} vectorEffect="non-scaling-stroke" />
        </g>
        {/* Partitions between rooms, the corridor's walls with their door openings, and the doors' swings. */}
        <g className="stroke-foreground" fill="none" strokeWidth={0.9} strokeLinecap="square">
          {rooms.slice(1).map((room) =>
            room.x0 === inner.x0 ? null : <line key={`${room.above}-${room.x0}`} x1={room.x0} y1={room.y0} x2={room.x0} y2={room.y1} />,
          )}
          <path d={corridorWall(cTop)} />
          <path d={corridorWall(cBottom)} />
        </g>
        <g className="stroke-muted-foreground" fill="none">
          {rooms.map((room) => {
            const leaf = room.above ? room.doorY - DOOR : room.doorY + DOOR;
            const sweep = room.above ? 1 : 0;
            return (
              <path
                key={`${room.above}-${room.hinge}`}
                d={`M${room.hinge} ${room.doorY} V${leaf} A${DOOR} ${DOOR} 0 0 ${sweep} ${room.hinge + DOOR} ${room.doorY}`}
                vectorEffect="non-scaling-stroke"
              />
            );
          })}
        </g>
        <rect x={p.x0} y={p.y0} width={p.x1 - p.x0} height={p.y1 - p.y0} fill="none" className="stroke-[var(--brand)]" vectorEffect="non-scaling-stroke" />
        {/* The outer walls, cut: solid between the outer and inner faces. */}
        <path d={`${outer} ${hole}`} fillRule="evenodd" className="fill-foreground" />
        {/* The overall dimension under the plate, with slashed end ticks. */}
        <g className="stroke-muted-foreground">
          <line x1={left} y1={56} x2={right} y2={56} vectorEffect="non-scaling-stroke" />
          <line x1={left - 2} y1={58} x2={left + 2} y2={54} vectorEffect="non-scaling-stroke" />
          <line x1={right - 2} y1={58} x2={right + 2} y2={54} vectorEffect="non-scaling-stroke" />
        </g>
      </svg>
    </div>
  );
}
