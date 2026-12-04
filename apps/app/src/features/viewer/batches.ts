/**
 * The viewer at scale (review D-55, F07 §8): the pure part of drawing a large model as a few merged batches instead
 * of one mesh per GlobalId. No three.js, no DOM, so it is unit-tested and benchmarked in Node (`batches.test.ts`).
 *
 * - **Merged geometry with an id buffer.** Every element gets an index (0..n-1, across the models of the scene). The
 *   elements' triangles are merged, in world space, into batches of at most `MAX_BATCH_VERTICES` vertices, each vertex
 *   carrying its element's index (`ids`). A batch is drawn with one material, so a 200k-element model is tens of draw
 *   calls, not 200k.
 * - **One state texel per element.** What each element looks like (its colour, solid / ghosted / hidden) is one RGBA
 *   texel of a state texture the shaders read by the vertex's element index (`paintStates`): a repaint (colour mode,
 *   selection, filter, isolate, storey) writes this array and uploads it once: batched highlighting.
 * - **Picking by id.** The elements whose box the ray under the cursor crosses (`rayCandidates`) are copied out of their
 *   batches (`pickSubset`) and drawn into a 1x1 target under the cursor with each element's index as its colour
 *   (`encodeId` / `decodeId`): picking costs a box test per element and a draw of the few elements there (review
 *   G-006: drawing every batch for the pixel was 0.4-0.9 s at 200k elements without a GPU).
 */

/**
 * The most vertices in one batch (262,144): few draw calls (a 200k-element model of 20-60 million vertices is 80-240
 * batches, not 200k meshes), and each batch merged in one short task (about 100 ms on a busy machine) and culled and
 * uploaded in pieces.
 */
export const MAX_BATCH_VERTICES = 1 << 18;

/** The alpha of an element's state texel: drawn solid, drawn as a ghost (transparent), or not drawn. */
export const STATE = { hidden: 0, ghost: 128, solid: 255 } as const;

/** The state texture's width (WebGL 2 guarantees textures of at least 2048 texels a side). */
export const STATE_WIDTH = 2048;

/** Rows of the state texture for `count` elements, with room to grow (the next power of two rows). */
export function stateRows(count: number): number {
  const rows = Math.max(1, Math.ceil(count / STATE_WIDTH));
  return 2 ** Math.ceil(Math.log2(rows));
}

/** One element's geometry as the glTF gives it: positions (x, y, z), optional triangle indices, optional world matrix. */
export interface ElementGeometry {
  /** The element's index in the scene (several primitives of one element share it). */
  id: number;
  positions: ArrayLike<number>;
  index?: ArrayLike<number> | null;
  /** Column-major 4x4 (three.js `Matrix4.elements`); identity when absent. */
  matrix?: ArrayLike<number> | null;
}

/** Splits elements, in order, into batches of at most `max` vertices (an element larger than `max` gets a batch of its own). */
export function planBatches(vertexCounts: readonly number[], max = MAX_BATCH_VERTICES): number[][] {
  const out: number[][] = [];
  let current: number[] = [];
  let size = 0;
  vertexCounts.forEach((n, i) => {
    if (current.length && size + n > max) {
      out.push(current);
      current = [];
      size = 0;
    }
    current.push(i);
    size += n;
  });
  if (current.length) out.push(current);
  return out;
}

/** A merged batch, ready to become one BufferGeometry: world-space positions and normals, element ids, triangles. */
export interface MergedBatch {
  positions: Float32Array;
  normals: Float32Array;
  ids: Float32Array;
  index: Uint32Array;
  /**
   * Where each merged element sits in the batch (review G-006), `PART_FIELDS` numbers per element given: its id, first
   * vertex, vertex count, first index, index count (`pickSubset` copies the elements under the cursor out by them).
   */
  parts: Uint32Array;
}

/** The numbers per element in `MergedBatch.parts`. */
export const PART_FIELDS = 5;

/**
 * Merges elements' geometry into one batch: positions transformed to world space, smooth normals per element (as
 * `computeVertexNormals` gave each mesh before), each vertex tagged with its element's id. Grows `boxes` (6 floats per
 * element id: min x, y, z, max x, y, z, in world space; start them with `emptyBoxes`).
 */
export function mergeBatch(items: readonly ElementGeometry[], boxes: Float32Array): MergedBatch {
  let vertices = 0;
  let indices = 0;
  for (const it of items) {
    const n = it.positions.length / 3;
    vertices += n;
    indices += it.index ? it.index.length : n - (n % 3);
  }
  const positions = new Float32Array(vertices * 3);
  const normals = new Float32Array(vertices * 3);
  const ids = new Float32Array(vertices);
  const index = new Uint32Array(indices);
  const parts = new Uint32Array(items.length * PART_FIELDS);
  let v = 0;
  let k = 0;
  for (const [j, it] of items.entries()) {
    const n = it.positions.length / 3;
    const m = it.matrix;
    const p = it.positions;
    const b = it.id * 6;
    for (let i = 0; i < n; i++) {
      const x = p[i * 3]!;
      const y = p[i * 3 + 1]!;
      const z = p[i * 3 + 2]!;
      let wx = x;
      let wy = y;
      let wz = z;
      if (m) {
        wx = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!;
        wy = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!;
        wz = m[2]! * x + m[6]! * y + m[10]! * z + m[14]!;
      }
      const o = (v + i) * 3;
      positions[o] = wx;
      positions[o + 1] = wy;
      positions[o + 2] = wz;
      ids[v + i] = it.id;
      if (wx < boxes[b]!) boxes[b] = wx;
      if (wy < boxes[b + 1]!) boxes[b + 1] = wy;
      if (wz < boxes[b + 2]!) boxes[b + 2] = wz;
      if (wx > boxes[b + 3]!) boxes[b + 3] = wx;
      if (wy > boxes[b + 4]!) boxes[b + 4] = wy;
      if (wz > boxes[b + 5]!) boxes[b + 5] = wz;
    }
    const first = k;
    if (it.index) for (let i = 0; i < it.index.length; i++) index[k++] = it.index[i]! + v;
    else for (let i = 0; i < n - (n % 3); i++) index[k++] = v + i;
    accumulateNormals(positions, index, first, k, normals);
    normalize(normals, v, v + n);
    parts.set([it.id, v, n, first, k - first], j * PART_FIELDS);
    v += n;
  }
  return { positions, normals, ids, index, parts };
}

/** Area-weighted face normals added to their vertices (the triangles `index[from..to)`). */
function accumulateNormals(p: Float32Array, index: Uint32Array, from: number, to: number, out: Float32Array) {
  for (let t = from; t + 2 < to; t += 3) {
    const a = index[t]! * 3;
    const b = index[t + 1]! * 3;
    const c = index[t + 2]! * 3;
    const e1x = p[b]! - p[a]!;
    const e1y = p[b + 1]! - p[a + 1]!;
    const e1z = p[b + 2]! - p[a + 2]!;
    const e2x = p[c]! - p[a]!;
    const e2y = p[c + 1]! - p[a + 1]!;
    const e2z = p[c + 2]! - p[a + 2]!;
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    out[a] = out[a]! + nx;
    out[a + 1] = out[a + 1]! + ny;
    out[a + 2] = out[a + 2]! + nz;
    out[b] = out[b]! + nx;
    out[b + 1] = out[b + 1]! + ny;
    out[b + 2] = out[b + 2]! + nz;
    out[c] = out[c]! + nx;
    out[c + 1] = out[c + 1]! + ny;
    out[c + 2] = out[c + 2]! + nz;
  }
}

function normalize(n: Float32Array, from: number, to: number) {
  for (let i = from; i < to; i++) {
    const o = i * 3;
    const l = Math.hypot(n[o]!, n[o + 1]!, n[o + 2]!) || 1;
    n[o] = n[o]! / l;
    n[o + 1] = n[o + 1]! / l;
    n[o + 2] = n[o + 2]! / l;
  }
}

/** Element boxes, all empty (min +Infinity, max -Infinity), for `count` elements. */
export function emptyBoxes(count: number, from?: Float32Array): Float32Array<ArrayBuffer> {
  const out = new Float32Array(count * 6);
  if (from) out.set(from.subarray(0, Math.min(from.length, out.length)));
  for (let i = from ? from.length / 6 : 0; i < count; i++) out.set([Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity], i * 6);
  return out;
}

/** The box around these elements (null when none has geometry). */
export function unionBox(boxes: Float32Array, ids: Iterable<number>): { min: [number, number, number]; max: [number, number, number] } | null {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const id of ids) {
    const b = id * 6;
    if (!(boxes[b]! <= boxes[b + 3]!)) continue;
    for (let j = 0; j < 3; j++) {
      if (boxes[b + j]! < min[j]!) min[j] = boxes[b + j]!;
      if (boxes[b + 3 + j]! > max[j]!) max[j] = boxes[b + 3 + j]!;
    }
  }
  return min[0] <= max[0] ? { min, max } : null;
}

/* ------------------------------------------------------------------------------------------------ state */

/** What one repaint shows (the same as before D-55's `SceneView.paint`), by element GlobalId. */
export interface PaintSets {
  colors?: ReadonlyMap<string, number>;
  focus?: ReadonlySet<string>;
  picked?: ReadonlySet<string>;
  scope?: ReadonlySet<string> | null;
}

export interface PaintColors {
  picked: number;
  focus: number;
  ghost: number;
}

/** A paint's sets by element index (`PaintIndex`): typed arrays the repaint reads without a string lookup. */
export interface IndexedPaint {
  /** Each element's colour, -1 for its base colour. */
  colors: Int32Array | null;
  focus: Uint8Array | null;
  picked: Uint8Array | null;
  scope: Uint8Array | null;
  anyFocus: boolean;
  anyPicked: boolean;
  /** A focus set was given, even empty (then picking alone ghosts nothing, as before D-55). */
  focusGiven: boolean;
}

/** 1 for each element of `set` (by GlobalId) that the scene has. */
export function indexFlags(set: ReadonlySet<string>, idOf: ReadonlyMap<string, number>, count: number): Uint8Array {
  const out = new Uint8Array(count);
  for (const g of set) {
    const id = idOf.get(g);
    if (id !== undefined && id < count) out[id] = 1;
  }
  return out;
}

/** Each element's colour from `map` (by GlobalId), -1 where it has none. */
export function indexColors(map: ReadonlyMap<string, number>, idOf: ReadonlyMap<string, number>, count: number): Int32Array {
  const out = new Int32Array(count).fill(-1);
  for (const [g, c] of map) {
    const id = idOf.get(g);
    if (id !== undefined && id < count) out[id] = c;
  }
  return out;
}

/**
 * Turns paints into index arrays, remembering each set and map it has seen (by identity, for as many elements): the
 * viewer memoises them, so a new selection converts only the selection, not the colour mode or the filter's scope.
 */
export class PaintIndex {
  private flags = new WeakMap<ReadonlySet<string>, Uint8Array>();
  private colors = new WeakMap<ReadonlyMap<string, number>, Int32Array>();
  constructor(private idOf: ReadonlyMap<string, number>) {}

  private flagsOf(set: ReadonlySet<string> | null | undefined, count: number): Uint8Array | null {
    if (!set) return null;
    let hit = this.flags.get(set);
    if (!hit || hit.length !== count) this.flags.set(set, (hit = indexFlags(set, this.idOf, count)));
    return hit;
  }

  of(sets: PaintSets, count: number): IndexedPaint {
    let colors: Int32Array | null = null;
    if (sets.colors?.size) {
      colors = this.colors.get(sets.colors) ?? null;
      if (!colors || colors.length !== count) this.colors.set(sets.colors, (colors = indexColors(sets.colors, this.idOf, count)));
    }
    return {
      colors,
      focus: this.flagsOf(sets.focus, count),
      picked: this.flagsOf(sets.picked, count),
      scope: this.flagsOf(sets.scope, count),
      anyFocus: !!sets.focus && sets.focus.size > 0,
      anyPicked: !!sets.picked && sets.picked.size > 0,
      focusGiven: !!sets.focus,
    };
  }
}

/**
 * Writes every element's state texel (RGB colour, alpha `STATE`) in one pass over typed arrays: picked and focused
 * elements strong, the rest ghosted while something is focused or picked or out of the shared filter's scope, else
 * in its colour (`colors`, then its `base` colour); elements not `visible` (model off, another storey, hidden, not
 * isolated, spaces, openings) hidden. Returns how many are drawn, and how many solid and ghosted (to skip a pass that
 * draws nothing).
 */
export function paintStates(count: number, visible: Uint8Array, base: Uint32Array, p: IndexedPaint, colors: PaintColors, out: Uint8Array) {
  const { focus, picked, scope, anyFocus, anyPicked } = p;
  const pickGhosts = anyPicked && !p.focusGiven;
  const fill = p.colors;
  let shown = 0;
  let solid = 0;
  let ghosted = 0;
  for (let i = 0; i < count; i++) {
    const o = i * 4;
    if (!visible[i]) {
      out[o + 3] = STATE.hidden;
      continue;
    }
    shown++;
    const isPicked = anyPicked && picked![i] === 1;
    const isFocus = anyFocus && focus![i] === 1;
    const ghost = !isPicked && !isFocus && (anyFocus || pickGhosts || (!!scope && scope[i] !== 1));
    const own = fill ? fill[i]! : -1;
    const c = isPicked ? colors.picked : isFocus ? colors.focus : ghost ? colors.ghost : own >= 0 ? own : base[i]!;
    out[o] = (c >> 16) & 255;
    out[o + 1] = (c >> 8) & 255;
    out[o + 2] = c & 255;
    out[o + 3] = ghost ? STATE.ghost : STATE.solid;
    if (ghost) ghosted++;
    else solid++;
  }
  return { shown, solid, ghosted };
}

/** What hides an element (applied in this order, as before D-55's `applyVisibility`). */
export interface Visibility {
  /** Never drawn: spaces and openings. */
  never: Uint8Array;
  /** Each element's model index, and the models switched off. */
  model: Uint16Array;
  hiddenModels: ReadonlySet<number>;
  /** Each element's storey ("" none), and the one storey shown (null: all). */
  storey: readonly string[];
  shownStorey: string | null;
  /** Hidden by "Hide" (by element index). */
  hidden: Uint8Array;
  /** Only these (by element index), or everything (null). */
  isolated: ReadonlySet<number> | null;
}

/** Writes 1 for each element drawn now, 0 for the others; returns how many are drawn. */
export function visibleMask(v: Visibility, count: number, out: Uint8Array): number {
  let n = 0;
  for (let i = 0; i < count; i++) {
    const on = !v.never[i] && !v.hiddenModels.has(v.model[i]!) && (!v.shownStorey || v.storey[i] === v.shownStorey) && !v.hidden[i] && (!v.isolated || v.isolated.has(i));
    out[i] = on ? 1 : 0;
    if (on) n++;
  }
  return n;
}

/* ------------------------------------------------------------------------------------------------ picking */

/** An element index as the colour the pick pass draws it in (0, 0, 0 is "nothing"): 24 bits, 16.7 million elements. */
export function encodeId(id: number): [number, number, number] {
  const v = id + 1;
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

/** The element index under the cursor from the pick pass's pixel, or null for the background. */
export function decodeId(r: number, g: number, b: number): number | null {
  const v = (r << 16) | (g << 8) | b;
  return v === 0 ? null : v - 1;
}

/**
 * The shown elements whose box the ray `origin + t * dir` (t >= 0) crosses (review G-006): the only ones the pick pass
 * needs to draw. Each box is grown by a little of its size, so float rounding never leaves out an element the GPU would
 * draw under the cursor (the pass decides what is in front, clipped by the section box, solid or ghosted).
 */
export function rayCandidates(boxes: Float32Array, shown: Uint8Array, count: number, origin: readonly [number, number, number], dir: readonly [number, number, number]): number[] {
  const out: number[] = [];
  const [ox, oy, oz] = origin;
  // A zero component gives an infinite inverse: the ray stays inside or outside that slab throughout (0 * Infinity,
  // the origin on a slab's plane, is NaN, which no comparison below lets through as a miss).
  const [ix, iy, iz] = [1 / dir[0], 1 / dir[1], 1 / dir[2]];
  const pad = (lo: number, hi: number) => (hi - lo) * 1e-4 + (Math.abs(lo) + Math.abs(hi)) * 1e-6 + 1e-6;
  for (let i = 0; i < count; i++) {
    if (!shown[i]) continue;
    const b = i * 6;
    const x0 = boxes[b]!, y0 = boxes[b + 1]!, z0 = boxes[b + 2]!, x1 = boxes[b + 3]!, y1 = boxes[b + 4]!, z1 = boxes[b + 5]!;
    if (!(x0 <= x1)) continue;
    let p = pad(x0, x1);
    let a = (x0 - p - ox) * ix;
    let c = (x1 + p - ox) * ix;
    let near = Math.max(0, Math.min(a, c));
    let far = Math.max(a, c);
    if (!(near <= far)) continue;
    p = pad(y0, y1);
    a = (y0 - p - oy) * iy;
    c = (y1 + p - oy) * iy;
    near = Math.max(near, Math.min(a, c));
    far = Math.min(far, Math.max(a, c));
    if (!(near <= far)) continue;
    p = pad(z0, z1);
    a = (z0 - p - oz) * iz;
    c = (z1 + p - oz) * iz;
    near = Math.max(near, Math.min(a, c));
    far = Math.min(far, Math.max(a, c));
    if (near <= far) out.push(i);
  }
  return out;
}

/**
 * The geometry of the `wanted` elements (1 by element id), copied out of their merged batches: world-space positions,
 * each vertex's element id, triangles (review G-006). Null when none of them has geometry.
 */
export function pickSubset(batches: readonly Pick<MergedBatch, "positions" | "index" | "parts">[], wanted: Uint8Array): { positions: Float32Array; ids: Float32Array; index: Uint32Array } | null {
  let vertices = 0;
  let indices = 0;
  for (const m of batches)
    for (let p = 0; p < m.parts.length; p += PART_FIELDS)
      if (wanted[m.parts[p]!]) {
        vertices += m.parts[p + 2]!;
        indices += m.parts[p + 4]!;
      }
  if (!indices) return null;
  const positions = new Float32Array(vertices * 3);
  const ids = new Float32Array(vertices);
  const index = new Uint32Array(indices);
  let v = 0;
  let k = 0;
  for (const m of batches)
    for (let p = 0; p < m.parts.length; p += PART_FIELDS) {
      const id = m.parts[p]!;
      if (!wanted[id]) continue;
      const [first, n, firstIndex, count] = [m.parts[p + 1]!, m.parts[p + 2]!, m.parts[p + 3]!, m.parts[p + 4]!];
      positions.set(m.positions.subarray(first * 3, (first + n) * 3), v * 3);
      ids.fill(id, v, v + n);
      for (let i = 0; i < count; i++) index[k + i] = m.index[firstIndex + i]! - first + v;
      v += n;
      k += count;
    }
  return { positions, ids, index };
}

/**
 * Box selection (F07 §9): the visible elements whose box centre projects inside the screen rectangle. `project` maps a
 * world point to screen pixels, or null behind the camera. One pass over the boxes, no per-mesh object.
 */
export function inScreenBox(
  boxes: Float32Array,
  shown: Uint8Array,
  pickable: Uint8Array,
  count: number,
  project: (x: number, y: number, z: number) => [number, number] | null,
  rect: { x0: number; y0: number; x1: number; y1: number },
): number[] {
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    if (!shown[i] || !pickable[i]) continue;
    const b = i * 6;
    if (!(boxes[b]! <= boxes[b + 3]!)) continue;
    const p = project((boxes[b]! + boxes[b + 3]!) / 2, (boxes[b + 1]! + boxes[b + 4]!) / 2, (boxes[b + 2]! + boxes[b + 5]!) / 2);
    if (p && p[0] >= rect.x0 && p[0] <= rect.x1 && p[1] >= rect.y0 && p[1] <= rect.y1) out.push(i);
  }
  return out;
}

/* ------------------------------------------------------------------------------------------------ large selections */

/** A signature of a list (its length and ends) that changes when the list does, without joining 100k GlobalIds. */
export function listSignature(list: readonly string[] | null | undefined): string {
  if (!list?.length) return "";
  return `${list.length}:${list[0]}:${list[list.length >> 1]}:${list[list.length - 1]}`;
}
