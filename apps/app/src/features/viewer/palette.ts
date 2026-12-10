/**
 * The viewer's colours from the design tokens (review C-55, design.md): read from the page's CSS custom
 * properties at runtime, so the 3D view follows the theme (light and dark) and the guidelines' palette, never a
 * colour of its own. `DEFAULT_PALETTE` is the light theme's values, for tests and before the page has styles.
 */
export interface ViewerPalette {
  coverage: { measured: number; excluded: number; unmatched: number; coveredByParent: number };
  source: { measured: number; derived: number; edited: number; none: number };
  edited: { edited: number; unedited: number };
  change: { added: number; changed: number; removed: number };
  /** Code groups: the guidelines' 15 steps (five hues, strong, mid, pale). */
  codes: number[];
  noCode: number;
  focus: number;
  picked: number;
  ghost: number;
  clear: number;
  /** Elements before any colouring, by IFC class: the guidelines' neutral greys with the openings' blues and timbers. */
  classes: Record<string, number>;
  base: number;
  edges: number;
}

const LIGHT: Record<string, string> = {
  "--data-blue": "#1e4fb8", "--data-orange": "#e8590c", "--data-yellow": "#f2b705", "--data-red": "#c62423", "--data-ink": "#151515",
  "--data-blue-mid": "#6f8fd8", "--data-orange-mid": "#f09a63", "--data-yellow-mid": "#f6d05c", "--data-red-mid": "#da6f6e", "--data-ink-mid": "#6b6966",
  "--data-blue-pale": "#bfcdee", "--data-orange-pale": "#f8d2b8", "--data-yellow-pale": "#fae7ae", "--data-red-pale": "#edbebd", "--data-ink-pale": "#b9b5ae",
  "--status-attention": "#e8590c", "--highlight": "#f2b705", "--viewport": "#f7f4ee", "--border": "#d9d4cc",
};

const HUES = ["blue", "orange", "yellow", "red", "ink"] as const;

/** `#rrggbb` (or `#rgb`) to a number; anything else falls back. */
export function hexToNumber(value: string | undefined, fallback: number): number {
  const v = (value ?? "").trim();
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(v);
  if (!m) return fallback;
  const hex = m[1]!.length === 3 ? m[1]!.split("").map((c) => c + c).join("") : m[1]!;
  return parseInt(hex, 16);
}

export function paletteFrom(read: (token: string) => string | undefined): ViewerPalette {
  const c = (token: string) => hexToNumber(read(token), hexToNumber(LIGHT[token], 0xcccccc));
  return {
    coverage: { measured: c("--data-ink-mid"), excluded: c("--data-blue-pale"), unmatched: c("--status-attention"), coveredByParent: c("--data-ink-pale") },
    source: { measured: c("--data-ink-mid"), derived: c("--data-blue-mid"), edited: c("--data-yellow"), none: c("--data-ink-pale") },
    edited: { edited: c("--data-yellow"), unedited: c("--data-ink-pale") },
    change: { added: c("--data-blue"), changed: c("--data-orange"), removed: c("--data-red") },
    codes: (["", "-mid", "-pale"] as const).flatMap((step) => HUES.map((hue) => c(`--data-${hue}${step}`))),
    noCode: c("--border"),
    // P64: the selected line's elements in the accent (the `--highlight` token), a picked element in blue.
    focus: c("--highlight"),
    picked: c("--data-blue"),
    ghost: c("--data-ink-pale"),
    clear: c("--viewport"),
    classes: {
      IfcWall: c("--border"), IfcSlab: c("--data-ink-pale"), IfcRoof: c("--data-ink-mid"), IfcFooting: c("--data-ink-pale"),
      IfcBeam: c("--data-ink-mid"), IfcColumn: c("--data-ink-mid"), IfcRailing: c("--data-ink-mid"),
      IfcWindow: c("--data-blue-pale"), IfcDoor: c("--data-orange-pale"), IfcMember: c("--data-orange-pale"),
    },
    base: c("--border"),
    edges: c("--data-ink-mid"),
  };
}

export const DEFAULT_PALETTE: ViewerPalette = paletteFrom((t) => LIGHT[t]);

/** The palette of the page as it is styled now (call again after a theme change). */
export function viewerPalette(): ViewerPalette {
  if (typeof document === "undefined") return DEFAULT_PALETTE;
  const style = getComputedStyle(document.documentElement);
  return paletteFrom((t) => style.getPropertyValue(t) || undefined);
}
