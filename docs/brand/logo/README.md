# boqlet logo: "Turn", in JetBrains Mono

This folder is the source of truth for the boqlet logo. All shapes are real JetBrains Mono ExtraBold outlines, so the logo matches the app's mono font.

## The idea

- Every letter of **boq** is one **o** plus a stem. **b** is the o with an ascender from its middle up; **q** is the o with a descender from its middle down. q is exactly b turned 180° around the o.
- The **mark** is b, o and q stacked: one o with both stems. It looks identical after a half turn, which drives the loading animation.
- **let** uses the plain JetBrains Mono ExtraBold glyphs.
- Colours: "boq" and the mark use the accent; "let" uses the text colour. Light: accent #6D4AFF, ink #18181B. Dark: accent #8F75FF, ink #F4F4F5. Use the app's accent and text tokens where they exist.

## Files

| File | Use |
| --- | --- |
| `wordmark-light.svg`, `wordmark-dark.svg` | Full logo on light and dark backgrounds |
| `wordmark-mono.svg`, `mark-mono.svg` | One colour, `currentColor` (inherits text colour) |
| `mark.svg` | Compact mark: collapsed side rail, small spaces |
| `favicon.svg` | Browser tab; switches to the lighter purple in dark mode |
| `app-icon-purple.svg`, `app-icon-white.svg` | 1024 px app / PWA icons; export PNGs (512, 192, 180, 32) from these |
| `glyphs.json` | Raw outlines and geometry, for building the animated component |
| `logo-motion.css` | Production keyframes for all three animations |
| `motion-reference.html` | Open in a browser to see the animations, with replay buttons |

## Geometry (font units, 1000 per em)

- Each letter sits in a 600-unit cell: b 0, o 600, q 1200, l 1800, e 2400, t 3000. Baseline y = 0, up is negative.
- b stem: rect x 60, y −730, 150 × 455. q stem: rect x 390, y −275, 150 × 455. Both start at the o's centre line (y −275), so the joins are square and the o's other corners stay round.
- o centre: (300, −275). The mark's square viewBox `-155 -730 910 910` is centred on it, so rotation needs no offset.
- Clear space: one o width (480 units) on every side. Minimum size: wordmark 72 px wide, mark 14 px.

## Motion

The logo has one movement, the fold, played forwards or backwards, plus the loading half-turn. There is no separate intro animation.


| Animation | Where | Timing |
| --- | --- | --- |
| Unfold | Landing page hero (once per load) and the side rail expanding | The fold played in reverse (`.play.reverse`): starts as the mark, b and q slide out of the o, then "let" slides in. 1.2 s |
| Fold | App splash and the side rail collapsing | 1.2 s. "let" fades, then b and q slide into the o and leave the mark |
| Loading | Any wait: runs, generating, page loads | Half-turn of the mark, 0.84 s ease-in-out, then 0.56 s rest, looping |

- Markup for the animated versions: each letter is a group, so b and q move as units and their stems scale from the o's centre line. See `motion-reference.html` for the exact structure and class names (`ca cb cq cl` for fold/unfold, `sp` for loading).
- Easing is `cubic-bezier(.6,0,.2,1)` for moves, ease-out for "let".
- With `prefers-reduced-motion: reduce`, every animation is off and the final state shows immediately; the loading mark stays still and the surrounding UI says it is loading.
- Don't use the half-turn decoratively. Loading, plus at most one half-turn to confirm a save, is the limit.
