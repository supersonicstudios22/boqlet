# Design guidelines

**Status: decided by the owner (Nov 2026, P41, P43; the interactive accent P55).** This document overrides
`design-system.md` wherever they differ. It was written from the owner's answers, the shadcn
preset `b38miVKzY` and three reference posters for the product **boqlet**, then confirmed by the
owner in an interactive specimen of the common elements (the "boqlet look lab" artifact, setting
"Guidelines v1", https://claude.ai/artifact/RpVBRtB5PUQaMCcKiMpoaF, private to the owner). An
agent that needs a visual decision this document doesn't cover asks the owner rather than
inventing a style. The accent rules (P55) were confirmed in a second specimen, the "boqlet
Accent Lab" (https://claude.ai/artifact/RBPAZ36U51ztqLby67VZxN, private to the owner), shown there
in blue and then set to the brand purple.

## The direction in one paragraph

A precise instrument on paper. Warm paper background, ink text, everything set in a monospace
face, hairline rules, almost-square corners. Colour is rare and means something: the brand
purple marks what to do next and where you are, and a few poster colours (blue, orange, yellow,
red) pop out only where something needs attention or carries meaning. The working screens (the BoQ sheet, the Library, settings) are calm and dense. The
moments of arrival (sign-in, the setup wizard, onboarding, the dashboard, a shared BoQ) may be
expressive in the poster language: big geometric shapes, a heavy display face, the dimension
line.

## Starting point

- Initialise the app with the shadcn preset **`b38miVKzY`**
  (`npx shadcn@latest init --preset b38miVKzY`): style `base-mira`, components on **Base UI**
  (Radix would also be acceptable; keep Base UI since the preset uses it), Lucide icons,
  JetBrains Mono, compact components.
- Then replace the preset's colour tokens (its neutral greys and indigo primary) and radius
  with the tokens below. Components are restyled through tokens, not one by one.

## Colour

### Palette (from the posters)

| Name | Hex | Role |
|---|---|---|
| Paper | `#F2EDE3` | Page background (light theme); text and surfaces on dark |
| Ink | `#151515` | Text, rules, filled tags (Confirmed); background (dark) |
| Purple (the brand, "boq" in the logo) | `#6D3CE0` | **Interactive accent** (P55): the primary button, links, focus, selection, the active tab and nav item |
| Blue | `#1E4FB8` | Status: "derived", edited cells, added or changed in a comparison; the first data colour |
| Orange | `#E8590C` | Attention: "to confirm", warnings, things to act on |
| Yellow | `#F2B705` | Marking: manual lines, highlights, the selected element in 3D |
| Red | `#C62423` | Errors and destructive actions only |

There is **no green**. Success is shown in ink with a check mark and plain words.

### What may be text, and what only fill (contrast, WCAG 2.2 AA)

| On paper `#F2EDE3` | Contrast | Use |
|---|---|---|
| Ink | 15.7 | All text |
| Muted `#625E59` | 5.5 | Secondary text (4.5 needed); 4.9 on the selected-row fill `#E6DEF5`, 5.0 on `--muted` `#E8E2D6` (TF-163) |
| Purple `#6D3CE0` | 5.3 | Text, links, icons, the active tab; 4.8 on the selection fill; paper text on a purple fill 5.3 |
| Blue `#1E4FB8` | 6.3 | Status text and marks (derived, edited, added) |
| Red `#C62423` | 4.9 | Error text |
| Orange `#E8590C` | 3.1 | **Fills, markers, large text only**; small text on it in ink (5.1) |
| Yellow `#F2B705` | 1.6 | **Fills only**, with ink text (10.0) |

On ink (dark theme) purple, blue and red get lighter variants for text (`#A88BF0` 6.6, also
with ink text on it; `#7D9BE6` 6.7; `#E06A69` 5.6); orange (5.1) and yellow (10.0) work as text
and fills. The logo's own purple on ink is `--brand` `#8F6AF0` (3:1, a graphic, not text).

### Tokens

shadcn variable names, plus the product's own semantic tokens. Light is the default; dark
follows the OS setting and can be switched by the user.

| Token | Light | Dark |
|---|---|---|
| `--background` | `#F2EDE3` paper | `#151515` ink |
| `--foreground` | `#151515` | `#F2EDE3` |
| `--card` | `#F7F4EE` | `#1E1E1E` |
| `--popover` | `#FBF9F5` | `#232323` |
| `--primary` (filled ink: tags, the avatar) | `#151515` | `#F2EDE3` |
| `--primary-foreground` | `#F2EDE3` | `#151515` |
| `--brand` (the logo's "boq") | `#6D3CE0` | `#8F6AF0` |
| `--action` (the primary button) | `#6D3CE0` | `#A88BF0` |
| `--action-hover` | `#5B2FC4` | `#B9A2F4` |
| `--action-foreground` | `#F2EDE3` | `#151515` |
| `--hover` (hover fill: secondary and quiet buttons, menus, nav, toggles) | `#DDD5C6` | `#36342F` |
| `--secondary`, `--accent` (quiet fills) | `#E8E2D6` | `#2A2926` |
| `--muted` | `#E8E2D6` | `#2A2926` |
| `--muted-foreground` | `#625E59` | `#A39E95` |
| `--border` (rules, dividers) | `#D6D0C4` | `#3A3833` |
| `--input` (control borders, 3:1) | `#8A857D` | `#7A766F` |
| `--ring` (focus) | `#6D3CE0` | `#A88BF0` |
| `--destructive` | `#C62423` | `#E06A69` |
| `--link` (links, the active tab and nav item, a toggle that is on) | `#6D3CE0` | `#A88BF0` |
| `--selection` (selected row, active nav item, a toggle that is on) | `#E6DEF5` + 3 px `--link` bar on the left | `#2A2240` + bar |
| `--status-derived` | `#1E4FB8` | `#7D9BE6` |
| `--status-change` (edited cells; added or changed in a comparison) | `#1E4FB8` | `#7D9BE6` |
| `--status-manual` | `#F2B705` | `#F2B705` |
| `--status-attention` | `#E8590C` | `#E8590C` |
| `--status-error` | `#C62423` | `#E06A69` |
| `--highlight` (3D selection, search hits) | `#F2B705` | `#F2B705` |

### Status colours (quiet by default, colour for exceptions)

Most lines are plain; colour only where attention is needed or the origin matters.

| Status | Shown as |
|---|---|
| Measured (most lines) | Nothing extra: ink text, no badge colour |
| Derived | `DERIVED` label with a blue outline |
| Manual | Yellow fill tag `MANUAL`, ink text |
| To confirm (flagged) | Orange fill tag `TO CONFIRM`, ink text; quantity shown as "—" |
| Edited | A small blue dot in the edited cell; the engine's value on hover |
| Excluded | Struck through, muted text, no colour |
| Error, failed job | Red text and a red rule; destructive buttons red |
| Warning | Orange marker and ink text |
| Success, done, saved, complete | Ink with a check mark and the word ("Saved", "Complete") |
| Working / Saved / Confirmed (BoQ state) | Ink outline tags; Confirmed has a filled ink tag |
| In review / Approved (approval on) | Ink outline tags, like the BoQ state (a status never borrows the accent) |

Never use colour alone: every coloured status also has its word or mark.

### Actions and place (P55)

Purple means **act**, or **you are here**; nothing else is purple except the logo.

| Level | Looks like | Use |
|---|---|---|
| Primary | Purple fill, paper text, semibold | The next step. **One per screen or dialog**: in the BoQ header it follows the flow (Generate or Retry → Answer N questions, when questions block the BoQ → Save version, or Submit / Save approved with approval on → Confirm BoQ → Share); `nextStep` in `features/boqs/run-state.ts` picks it |
| Secondary (`outline`) | 1 px `--input` border (3:1), ink text; on hover an ink border and `--hover` fill | Every other action next to it, Cancel in a dialog |
| Quiet (`ghost`) | No border; `--hover` fill on hover | Toolbars, icon buttons, the ··· menu |
| Destructive | Red fill | Delete, archive, suspend |
| Disabled (any level) | Dashed `--input` border, muted text, no fill | The reason is beside a primary, in the tooltip of any other level ([Disabled actions](#disabled-actions)) |

- **Where you are:** the active tab has purple text, bold, and a 3 px purple underline; the active
  nav item a 3 px purple bar, the selection fill and purple semibold text. Inactive items are
  muted and get `--hover` on hover. One set of classes (`components/nav-styles.ts`) is used by
  every tab row and nav.
- **Toggles** (a button with `aria-pressed`, a small tab group, an on/off chip) are *selected*
  when on: the selection fill, a purple border and purple text. A toggle is never primary.
- **Counts** sit on the tab: the Questions tab shows its unanswered questions, in an orange fill
  with ink text when some block the BoQ and as a muted outline when all are optional.

### Data colours (charts, 3D, code groups)

Built only from the poster hues, in three strengths each, used in this order; beyond 15
categories, repeat with a diagonal hatch.

| Hue | Full | Mid | Pale |
|---|---|---|---|
| Blue | `#1E4FB8` | `#6F8FD8` | `#BFCDEE` |
| Orange | `#E8590C` | `#F09A63` | `#F8D2B8` |
| Yellow | `#F2B705` | `#F6D05C` | `#FAE7AE` |
| Red | `#C62423` | `#DA6F6E` | `#EDBEBD` |
| Ink | `#151515` | `#6B6966` | `#B9B5AE` |

Order: blue, orange, yellow, red, ink (full), then the mids, then the pales.

**3D viewer modes (F07):**
- Selected elements: yellow `#F2B705`. Everything else: ghosted paper-grey at about 15%.
- Coverage: measured in ink-grey, excluded pale, unmatched orange, covered by its parent blue-pale.
- Changes: added blue, changed orange, removed as a red ghost.
- Edited: blue.
- Code groups: the data palette in its order.
- Models: one full hue per discipline (architecture ink, structure blue, services orange).

## Typography

| Use | Face | Size / weight |
|---|---|---|
| All UI, tables, numbers, body text | **JetBrains Mono** (variable, self-hosted, Latin Extended + Cyrillic) | 13 px in tables and controls |
| Prose: explanations, item texts, wizard questions, help | JetBrains Mono | 14 px, line height 1.6, at most about 72 characters per line |
| Labels: column headers, section labels, tabs, badges, small meta | JetBrains Mono, UPPERCASE, letter-spacing 0.08em | 11–12 px, medium |
| Display: wizard and onboarding titles, sign-in, empty-dashboard and share-page headers | **Inter Tight** (OFL, self-hosted, Latin Extended + Cyrillic) | 800, 32–64 px, tight letter-spacing (−0.02em) |
| Page and card titles in the working screens | JetBrains Mono | 16–20 px, semibold, sentence case |

- Buttons, menus, questions and all content are in sentence case. Only labels are in caps.
- Numbers are always tabular and right-aligned in tables. Units sit in their own column, with
  superscripts (m², m³).
- No fonts are loaded from Google at runtime: both come from `@fontsource-variable/*` packages.

## Shape, space, density

- **Corners:** no sharp corners anywhere.
  - 2 px on buttons, inputs, cards, panels, dialogs, menus and tags.
  - 3 px on the expressive shapes (squares, the square corners of quarter circles) and the data
    swatches. Triangles get rounded tips of the same size (drawn as SVG with a round line join).
  - Circles only where they are deliberate (avatars, the expressive compositions).
- **Rules, not boxes:** hairline (1 px) borders in `--border` and plenty of whitespace around
  the work area. Shadows only on popovers, menus and dialogs.
- **Spacing:** 4 px grid.
- **Density:**
  - controls and table rows 32 px;
  - a density switch on the sheet: compact 28 px, comfortable 36 px;
  - long text stays in the 14 px prose style.

## The poster language: where it is allowed

Shapes are squares, circles, quarter circles and triangles, in solid poster colours, composed
on a grid.

| Place | What appears |
|---|---|
| Setup wizard and onboarding | Each step has its own composition (a shape and colour per step); large display titles ("NO. 02 — HOW YOU MEASURE" label and an Inter Tight title); the progress is a dimension line |
| Sign-in and sign-up (and password reset, invitations, the takeover question) | The form on paper; beside it, from `lg`, an ink panel with the still logo, the tagline, a dimension line and the shapes; below `lg`, four small shapes beside the wordmark (`AuthSplit`, P58) |
| The public landing page (`/`, P58) | "The running dimension": a dimension line down the page with a tick per section, the hero poster, the step shapes, a sample sheet on a card (the theme's card colour, P60); its draws may run longer than 400 ms, like the splash |
| Public share page (F18) | Header with the wordmark and a colour block, the project and BoQ name in display type; below it the calm sheet |
| Dashboard and project cards | Each project card has a small generated composition: shapes and colours derived from the project id (deterministic), so projects are recognisable at a glance |

**Not** in the working screens: the BoQ sheet, line detail, viewer, Library editors, settings
and the admin console stay plain. Empty states there use a short line of text and, where useful,
a dimension line, but no shapes.

## The dimension line (recurring device)

A line with end ticks and a measurement above it, as on the posters:

```text
          267.16 m²
|──────────────────────────|
```

Used for:
- the setup wizard's progress;
- the progress of a run (the line draws as the stages complete);
- the result line of "How it is calculated" (the final quantity sits on a dimension line);
- section dividers on the share page.

Drawn with 2 px ink rules and 10 px ticks; the measurement is in mono, tabular. Purple
(`--link`) when it represents progress, or the result of the selected line ("you are here", as in
"How it is calculated"); ink otherwise. A dimension line states what it measures: its ticks match
what is under them, or it isn't drawn. The brand identity behind these rules: [docs/brand/identity.md](../brand/identity.md).

## Brand

- The product name is **boqlet**, always lowercase.
- The logo is the owner's: [docs/brand/](../brand/) holds the SVG (`boqlet.svg`) and the
  animation (`boqlet.mp4`, `boqlet.gif`). "boq" is the brand purple (`--brand`, #6D3CE0; lighter on
  ink so it keeps 3:1), "let" the text colour. The app draws it from one module
  (`apps/app/src/components/shell/logo.ts`) as the `Wordmark` component, sized by the font size.
- The name comes from one config value (`APP_NAME`), not literals spread through the code; the
  logo's accessible name is `APP_NAME`.
- The logo appears in the top bar, sign-in and the share page footer ("Made with boqlet" on the
  free plan, F18); emails name the product in text.
- **The favicon** is the logo's "b", drawn from the owner's SVG (P56, review E-39, DEC-254):
  `apps/app/app/icon.svg`, the brand purple on paper with almost-square corners, and the lighter
  purple on ink when the system is dark (`prefers-color-scheme` inside the SVG);
  `apps/app/app/apple-icon.png` (180 × 180) is the same mark on paper, full-bleed, as iOS rounds it.
  Next.js links both from their file names. A change to the logo redraws both.
- **The logo animation** (`AnimatedWordmark`, one component for the splash and the landing hero; the
  sign-in poster shows the still logo, P60): 3.8 s with its hold. One "o" pops in; "b" and "q" slide out from behind it in one
  movement, their stems growing as they go; the word slides left as "boq" turns purple and "let"
  fades in; "boqlet" holds. This replaced the "o", "ooo", "boq" steps of `boqlet.mp4` on the owner's
  request (2026-11-28), so the video and `boqlet.gif` no longer match the app. At most one
  display-size logo per screen, its letters no bigger than the screen's headline, so the headline
  leads; the small wordmark in a header is navigation and doesn't count.
- **Sign-in splash**: after each sign-in the app opens with the logo animation over the app while it
  loads, then fades into it. Around the logo, on a faint 24 px grid, the poster shapes are laid out
  afresh each time (`splash-composition.ts`, P60): 4–6 of square, circle, quarter circle, triangle and
  an ink bar, each kind and data colour once before any repeats, snapped to the grid, one per quarter
  of the screen, clear of the logo and of each other. One entrance for all of them per sign-in (rise,
  pop, slide out from the logo, or wipe in as if drawn) while "b" and "q" split, a few pixels' drift
  as the word slides, and a purple dimension line drawn over the largest whole shape once "boqlet"
  has settled. Once per sign-in, never on a reload; a click or any key skips it. Under
  `prefers-reduced-motion: reduce` it is the finished logo for 300 ms and then the app, with no fade
  (review C-33).
- Poster-style section labels ("NO. 03 — MEASURE", "IFC → BOQ") may be used in the expressive
  places above.

## Icons

**Lucide**, sparingly. An icon only where it carries meaning (viewer tools, file types,
status marks), always with text or a tooltip. No decorative icons.

## Hints

A hint is the `Tooltip` (`components/ui/tooltip.tsx`: on hover and on keyboard focus, Esc dismisses it) on a focusable
trigger; a mark that isn't a control (a "Starred" tag) is a `HintMark`, which makes it one and gives it the hint as its
description. A native `title` is only for a truncated value's full text (review C-52, G-018; `title-count.test.ts`
keeps them under 20).

## Disabled actions

An action that waits for the person says why, through the shared `Button`'s `reason` (`components/ui/button.tsx`,
D318, QA BUG-126); the reason is always the button's accessible description (`aria-describedby`). One rule per kind:

| Kind | Where the reason is | How |
|---|---|---|
| **Primary** (a form's or dialog's next step: Create, Send, Save settings) | Visible text beside the button: what is still missing ("Give the project a name to create it.") | `reason`; or `aria-describedby` to a reason the screen already shows (a quota line, a field's error) |
| **Secondary, quiet and icon buttons** (toolbars, rows, a field's Add or Apply) | The button's tooltip, on hover and on keyboard focus. The button keeps the focus (`aria-disabled`, not the native `disabled`) and does nothing when pressed; in a toolbar the arrows reach it, Tab doesn't enter on it | `reason` (an icon button's name tooltip gets `off` while the reason shows) |
| **A state, not an action** ("Current plan") | It is a label (`StatusTag`), not a disabled button | |
| **Busy** (the button's own request runs) | No reason: the label or a spinner says it | `reason={false}`, so the button stays the same element |

Say what to do, not what is wrong: "Select elements to isolate them.", "No changes to save.", "Already first.".
A form is not sent by Enter while its submit is off, whichever way it is off.

## Numbers and units

- Default for new orgs (changeable per org and project, P35, F15): thousands separated by a
  **narrow no-break space** (U+202F, "3 800", "12 450"), and the decimal mark from the locale
  ("12 450.75" in English, "12 450,75" in Serbian or German).
- Units are shown with superscripts (m², m³); quantities keep the rule set's rounding.

## Motion

- Working screens: 120–200 ms fades and slides for panels, dialogs and toasts, nothing
  decorative.
- Wizard and onboarding: the shapes move between steps and the dimension line draws as you
  progress, both short (≤ 400 ms).
- The logo animation (Brand, 3.8 s) is the one longer animation: on the sign-in splash once per
  sign-in and skippable, and once on load in the landing hero.
- `prefers-reduced-motion` turns every movement off (the splash shows the finished logo for 300 ms, no fade).

## Accessibility

WCAG 2.2 AA (nfr.md). The colour rules above are chosen to pass:
- text contrast ≥ 4.5:1 (large text 3:1);
- control boundaries ≥ 3:1 (`--input`);
- focus is always visible (2 px `--ring`).

Every status has a word or mark besides its colour. The expressive compositions are
decorative (`aria-hidden`) and never carry information.

## Still to supply (owner)

- Optionally, the poster artwork as SVG for sign-in and onboarding; until then the frontend
  composes the shapes in code from the palette.
