# Design

How boqlet looks, moves and speaks: the identity, the tokens, the components and the UI text. Decided
by the owner (P41, P43, the interactive accent P55, the logo and splash P56, P58, P60, and the Technical
direction of the signed-in app P64) and confirmed by the owner in interactive specimens and in the
[Technical direction brief](../design/technical-direction.md) with its reference images. An agent that needs a
visual decision this page doesn't cover asks the owner instead of inventing a style. The tokens live in
`apps/app/app/globals.css`; the brand assets in [docs/brand/](../brand/); the rework's plan, decisions and
the screenshot script in [docs/design/rework/](../design/rework/plan.md).

## Two looks, one product

| Where | Look | Why |
|---|---|---|
| **The signed-in app** (every page under the shell: dashboard, projects, the BoQ workspace, Library, settings, account, help, the admin console, onboarding and the setup wizard) | **Technical** (P64): a calm, panel-based workspace in the spirit of CAD and BIM tools, neutral greys, Inter for the interface and JetBrains Mono for data, in a dark and a light theme | Quantity surveyors work in it all day: dense data, little noise, every number traceable |
| **The signed-out pages** (the landing page, sign-in, sign-up, password reset, invitations, the takeover question, the SSO return, the legal texts, the public share page) | **Marketing** (P66, [plan](../design/marketing/plan.md)): one fixed light look that never follows a theme; white and `#F6F6F7`, ink, Inter with mono labels, the running dimension in hairlines, one grey sheet band on the landing page, a fading drafting grid behind the hero drawing and the sign-in card (P68) | The same product as the app, seen before sign-in, identical for everyone |

The app's tokens are the defaults in `globals.css` (`:root` light, `.dark` dark), so every page without a marker,
the splash, onboarding, the setup wizard, `/app`, the 404 and the error pages included, looks like the app and
follows the theme (P67). The signed-out layouts mark the page `data-ui="marketing"`: their fixed tokens outrank
`.dark`, and `ThemeProvider` forces light on their routes (`lib/signed-out-routes.ts`) without changing the saved
theme, which applies again after sign-in. Paper and ink, Inter Tight and the `technical:` / `classic:` variants
were retired with P67.

## Identity

**The app (Technical):** a screen a quantity surveyor can work in all day. Panels side by side (outline,
content, model and inspector), fixed bars around one scrolling body, each fact once per screen, one primary
action per view. Depth comes from panel and background colours, never from shadows. Purple means act or you
are here; colour elsewhere is rare and always comes with its word.

**The brand (paper and ink),** written in the landing design review (2026-11-28) and approved by the owner: a
measuring instrument on drawing paper. Exact and plain, and a little proud of its arithmetic. It reads like a
good tender drawing: everything dimensioned, nothing decorative that doesn't also measure something, one colour
for "you are here" and "do this". Warm paper background, ink text, everything set in a monospace face, hairline
rules, almost-square corners; the poster colours (blue, orange, yellow, red) only where something needs
attention or carries meaning, and the poster language at moments of arrival.

## Principles

1. **Numbers first.** Tabular figures in mono, right-aligned quantities, units in their own column, never a
   truncated number.
2. **Status is always explicit.** Source (measured, derived, manual, to confirm, edited), version and BoQ
   state, job state: each has one look, used everywhere, and never colour alone.
3. **Each fact once per screen** (P64). A count or status in the outline or the status bar is not repeated in
   the header.
4. **One row per job** (P64). Navigation, page actions, view controls and content each get one row; nothing
   wraps into a second row at 1440 px. At most about seven visible controls in a toolbar; rarely used actions
   go into grouped menus.
5. **Secondary information moves to the sides:** outline and source counts on the left, the selected item's
   details in the inspector on the right.
6. **Plain language.** The tone of "Walls are measured by area, openings over 0.5 m² deducted". No jargon
   without a hint.
7. **Nothing hidden.** Flagged and unclassified lines are visible by default (BR-03); filters show what they
   hide; actions that move into menus stay reachable (and in the command palette).
8. **Keyboard friendly** (P23). Everything is reachable and usable from the keyboard. A few letter keys for what people do most (P71, `components/shell/shortcuts.tsx`): `[` folds the rail, Ctrl+K opens the palette, `g` then `d`/`p`/`l` goes to the dashboard, projects or library, the BoQ workspace adds `g s`/`q`/`v`/`e` for its tabs, and `?` (or Help › Keyboard shortcuts) lists them. Letters never act while typing or in a dialog or menu, and no key changes data (DEC-413).
9. **Purple means "you are here" or "do this".** The one primary action, the current tab, rail item and
   selected row, the selection sum, links, the logo's "boq", the state chip of the version you are in. Never
   decoration, headings, a second primary, or a status (derived is blue, not purple; P64).
10. **Quiet labels.** Sentence case everywhere; uppercase only for panel headings and chips.
11. **Measure, don't decorate.** The poster shapes and the dimension line stay at moments of arrival, never in
    the working screens.
12. **Motion draws, once.** Panels slide in 120–200 ms; the rail's width animates 150 ms; nothing animated
    that is being read; nothing at all with reduced motion.

**What to avoid:** gradients, glows, glass, shadows inside the app shell (only menus and popovers have one
soft shadow); rounded "cards with icons"; stock imagery, illustrations of people, screenshots as decoration;
emoji and ornamental icons; **green**; numbers that aren't real (every figure on a public page comes from the
repo, the Duplex sample or the test corpus, and is kept in sync,
[known limitations](../product/known-limitations.md)); anything that reads as a generic SaaS template; promises
the product can't keep, such as an access button that leads nowhere.

## The app shell (P64)

The shell is a full-height side rail plus a column of fixed-height bars; only the page body scrolls. Every
signed-in page uses it (`components/shell/`).

| Region | Size | Holds |
|---|---|---|
| Side rail (`nav`) | 52 px collapsed, 232 px expanded | Logo (the "bq" mark collapsed, the wordmark expanded), org switcher, Dashboard, Projects, Library, Team, Settings, module items; at the bottom Help, the theme toggle, the account, the collapse toggle |
| Top bar | 40 px | Breadcrumb (org / project / section / object; the last segment is the page's `h1`, 13 px), the state chip, then the page's actions (at most one primary, the rest secondary or in a ⋯ menu), and at the right end search (Ctrl+K, 176–208 px, giving way to 96 px) and notifications, pinned there and set off from the actions by a hairline, so they never move as a page's actions come and go (P69) |
| Tab row | 32 px | The tabs of the object you are in (project tabs, or inside a BoQ the BoQ tabs instead), plus one short notice at the right end |
| Page body (`main`) | the rest, scrolls | Panels: outline, content, model and inspector |
| Status bar | 24 px | Counts and totals for the view and the selection, mono 11.5 px |

- **Rail:** collapsed by default; the choice is kept per browser (`localStorage`); `[` toggles it outside text
  fields; collapsed items show their label as a tooltip; expanding pushes the content; 150 ms width animation,
  none with reduced motion. Below 768 px the rail is a drawer opened from the top bar's menu button. Active
  item: accent tint and a 2 px accent bar on the left. Icons 16 px stroke in 34 px squares (44 px on touch).
- **Pages declare their chrome** (`usePageChrome`, `components/shell/page-chrome.tsx`): breadcrumb segments,
  title, chip, actions, tabs, tab-row notice, status bar. Layouts add their segments (org, project), pages the
  rest.
- **Notices** are one line: in the tab row's end (`TabNotice`), or a row under the tab row (`PageNotices`, the
  `notices` slot) or above the content; never a block. A notice with buttons or a list that opens is a
  `noticeRowClass` row: its first line is one line, the rest opens on demand.

## Components

- The app was initialised from the shadcn preset **`b38miVKzY`** (`apps/app/components.json`: style
  `base-mira`, components on **Base UI**, Lucide icons). Its colours and radius are replaced by the tokens
  below; components are restyled through tokens, not one by one, and no colour, size or font is hard-coded in a
  component.
- **Add a shadcn component only with `npm run ui:add -w @ifc-boq/app -- <name> [--overwrite]`, never
  `npx shadcn add`**: the script (`apps/app/scripts/ui-add.mjs`) writes the files with `cn` from
  `@/lib/utils` and prints the npm dependencies to pin.
- Components live in `apps/app/src/components`. There is no Storybook: a component is documented by its doc
  comment and seen in the screens that use it.
- **No page hand-rolls its own variant** of a shared component.

| Component | Where | Spec |
|---|---|---|
| Button, primary | `ui/button.tsx` `variant="default"` | Accent fill, white text, 26 px, 600. **One per view**, on the next step |
| Button, secondary | `variant="outline"` | `bg-control`, `border-strong`, text colour |
| Button, quiet | `variant="ghost"` | No border; hover tint. Toolbars, menus |
| Button, icon | `ui/icon-button.tsx` | 26 × 26, 16 px stroke icon; `label` is required and is both `aria-label` and tooltip |
| Input, search, select, textarea | `ui/input.tsx`, `native-select.tsx`, `ui/textarea.tsx` | `bg-control`, a 3:1 border (`--input`), 26 px; focus ring 2 px accent |
| Menu, popover | `ui/dropdown-menu.tsx`, `ui/popover.tsx` | `bg-panel`, border, 3 px, one soft shadow (`shadow-menu`), 28 px items |
| Tab | `nav-styles.ts` `tabClass` | 32 px row; active = page background, a 2 px accent line on top, strong text; count inside the label |
| Chip | `ui/status-tag.tsx` `StatusTag`, `StateChip` | Mono 11 px uppercase, 3 px. The state chip (A · Working) on the accent tint, only for the version you are in |
| Panel, panel heading | `ui/panel.tsx` `Panel`, `PanelHeading` (`.panel-heading`) | Flat on `bg-panel`, 1 px rules, no radius; heading 11 px uppercase muted, 0.06 em, 8 × 12 px, rule below |
| Key–value row | `ui/panel.tsx` `KeyValue` | Label muted left, value right, divider below; mono for codes and numbers |
| Table row | `ui/table.tsx`, the sheet | 30 px, divider below; hover tint; selected = accent tint + 2 px left accent bar; no zebra |
| Rail item | `nav-styles.ts` `railItemClass` | Icon 16 px in a 34 px square; label when expanded; active = accent tint + left bar |
| Status bar | `shell/shell-frame.tsx` (`StatusBar`), filled through `StatusStart` / `StatusEnd` | 24 px, `bg-panel`, mono 11.5 px, muted; the selection sum right-aligned |
| Notice | `ui/notice.tsx` (`Notice`, `noticeRowClass`) | One line; warning tone with a mark; a row has a 2 px bar in its tone |
| Empty state | `ui/panel.tsx` `EmptyState` | One line of muted text and one action, inside its panel |

**States** every interactive component has: rest, hover, focus-visible (2 px accent ring), active or selected,
disabled (50 % opacity, no hover; its reason as below), and loading where it fetches (`Button`'s `loading`: the
logo's loading mark, `aria-busy`). A screen's or panel's data loading shows grey skeleton lines led by the turning
loading mark (`LoadingLines`); a whole project page waiting for its project shows the mark centred (P69). A wait told in words ("Loading lines…", "Reading names…") shows the mark before the text (`LoadingText`); a page loading after a click in the nav shows it in the page’s place (route `loading.tsx`); no wait is a blank page (P71). Only the button that started a request shows the mark (DEC-412).
A table row's actions are icon buttons (`IconButton`, named in the tooltip) for the frequent ones and a ⋯ menu for
the rest, never a wrapping stack of text buttons. A form that sits in a column of varying width (the Library
editors beside their outline and preview) splits into columns by its own width (`@container`, `@xl:`), not the
window's (P69).

- Other primitives: Alert dialog, Breadcrumb, Dialog, Hint mark, Label, Separator, Skeleton, Toasts (Sonner),
  Tooltip. Selects are native; checkboxes and radios are native, in the text colour (`accent-color`).
- **Product components:** the shell (rail, top bar, tab row, status bar, page chrome), the BoQ sheet
  (virtualised, sticky header and group rows, group subtotals, column chooser, keyboard grid) with its outline
  panel and its model and inspector panel, "How it is calculated", the confirm dialog, the limit dialog, error
  and not-found views, presence avatars, the term and code pickers, the file drop, readable formulas, diff
  cells, inline edit with its marker and restore, the shared sheet and 3D filter, the setup wizard's step
  frame, the session takeover screen, the command palette, the project card's plan drawing
  (`features/projects/plan-thumb.tsx`), the drafting grid (`.drafting-grid`) and the dimension rule
  (`components/dimension-rule.tsx`).
- **Status tags:** one `StatusTag` with one look per meaning: blocking (warning fill), working (outline),
  confirmed (filled), attention (warning outline), error (error outline), quiet (muted outline).
- Placeholders read as examples ("For example: Tender BoQ"), never as a filled value.

## Colour

### Technical tokens (the signed-in app, P64)

Every colour comes from a token; components never use raw hex values. Spec values from the brief, a few tuned
so every text and background pair reaches 4.5:1 (marked *; the brief asks for 4.5:1 and the plan's section 3
has the measurements).

| Token (CSS variable) | Spec name | Dark | Light | Used for |
|---|---|---|---|---|
| `--background` | bg-app | `#18181A` | `#F6F6F7` | Page background, the active tab |
| `--panel` (`--card`, `--popover`, `--sidebar`) | bg-panel | `#1F1F22` | `#FFFFFF` | Rail, top bar, side panels, group rows, menus |
| `--tabbar` | bg-tabbar | `#1F1F22` | `#F4F4F5` | Tab row |
| `--control` | bg-control | `#2A2A2D` | `#FFFFFF` | Buttons, inputs |
| `--viewport` | bg-viewport | `#141416` | `#FAFAFA` | The 3D model's background |
| `--grid-line` | grid-line | `#232328` | `#ECECEF` | The viewport's 24 px grid |
| `--border` | border | `#2E2E32` | `#E4E4E7` | Panel and bar dividers |
| `--border-strong` | border-strong | `#3A3A3E` | `#D4D4D8` | Secondary button borders |
| `--input` | — | `#77777E` | `#8E8E96` | Input, select and checkbox borders: 3:1 against control and panel (amends P55) |
| `--divider` | divider | `#26262A` | `#EFEFF1` | Table row lines |
| `--foreground` | text | `#D4D4D8` | `#27272A` | Body text |
| `--foreground-strong` | text-strong | `#FFFFFF` | `#18181B` | Titles, quantities, the active tab |
| `--muted-foreground` | text-muted | `#95959C`* | `#6A6A73`* | Labels, codes, secondary text |
| `--faint` | text-faint | `#77777E`* | `#86868E`* | Icons at rest only (3:1); **never text**: placeholders are muted |
| `--action` (`--ring`, `--selection-bar`) | accent | `#7A5CF0` | `#6D4AFF` | Primary button, active marks, focus, the model highlight |
| `--action-hover` | — | `#8B70F3` | `#5B3FD6` | The primary's hover |
| `--action-foreground` | — | `#FFFFFF` | `#FFFFFF` | Text on the accent (4.55 / 5.15:1) |
| `--selection` (`--accent-tint`) | accent-tint | `#2F2A45` | `#EFEAFF` | Selected row, active rail item, state chip |
| `--link` (`--accent-text`) | accent-text | `#C7B8FF` | `#5B3FD6` | Links, accent text on the tint, the selection sum |
| `--warning` (`--status-attention`) | warning | `#F0A85A` | `#AD5009`* | To confirm, outdated presets, blocking counts |
| `--source-measured` | source-measured | text | text | Source cell: measured (quiet: most lines) |
| `--status-derived` (`--status-change`) | — | `#7FB4FF` | `#2461E6`* | Source cell: derived; edited cells; added or changed in a comparison |
| `--status-manual` | source-manual | `#95959C` | `#6A6A73` | Source cell: manual |
| `--status-error`, `--destructive` | — | `#F07070` | `#C62423` | Errors and destructive actions only |
| `--hover` | — | `#26262A` | `#F0F0F2` | Hover tint of rows, quiet buttons, menu items |
| `--highlight` | — | the accent | the accent | 3D selection (35 % fill and an accent outline), search hits |

**P64 against the brief:** the brief gives derived lines the accent purple and measured lines blue. Purple
stays for act and you are here, so **derived is blue and measured is plain text**; manual is muted. The Source
cell always carries its word (`meas`, `deri`, `man`, `⚠ conf`), so colour is never the only signal.

### Marketing (the signed-out pages, P66)

Fixed, never themed: `:root:has([data-ui="marketing"])` in `globals.css`, `--mk-*` values mapped onto the shared
names, so the app's own buttons, inputs and menus render right at marketing sizes (40 px controls, 14 px text).

| Token | Value | Use |
|---|---|---|
| `--mk-bg` / `--mk-bg-subtle` | `#FFFFFF` / `#F6F6F7` | Page and card; the sign-in backdrop, the footer's title block |
| `--mk-border` / `--mk-input` | `#E4E4E7` / `#8E8E96` | Cards, hairlines, rules / input boundaries (3:1) |
| `--mk-text` / `--mk-muted` | `#18181B` / `#6A6A73` | Text and ink lines / secondary text and labels (4.96:1 on `#F6F6F7`) |
| `--mk-accent` | `#6D4AFF` (`#5B3FD6` hover and links) | Actions and "you are here" only |
| `--mk-accent-tint` | `#EFEAFF` | The selected row; the soft glow under the drafting grid (P68), never behind body text |

The landing page's sheet band is `#F6F6F7` with the sheet in white (P68; it was a dark band, `.mk-dark`, which
stood out from the page). `.drafting-grid` draws the 24 px grid in `--grid-color` fading out to its box's edges,
with an optional `--grid-glow` under it: behind the hero drawing, behind the sign-in card and in the project
cards.

### Data colours of the old palette

Blue, orange, yellow and red stay only as **data colours** (`--data-*`: charts, the 3D colour modes, code groups,
the project cards' small compositions); paper and ink are gone (P67).

There is **no green** in either look. Success is the text colour with a check mark and plain words.

### Status

Quiet by default; colour only where attention is needed or the origin matters. Never colour alone.

| Status | In the app (Technical) |
|---|---|
| Measured | Source cell `meas` in the text colour |
| Derived | `deri` in blue |
| Manual | `man` in muted grey |
| To confirm (flagged) | `⚠ conf` in the warning colour; quantity "—" |
| Edited | A small blue dot in the cell; the engine's value on hover |
| Excluded | Struck through, muted |
| Error, failed job | Red text with a mark; destructive buttons red |
| Warning | Warning colour with ⚠ and its words |
| Success, saved, complete | Text colour with a check mark and the word |
| Working / Saved / Confirmed; In review / Approved | `StatusTag`s (outline; Confirmed filled). The version you are in shows as the `StateChip` in the top bar |

### Actions and place (P55, P64)

| Level | Looks like | Use |
|---|---|---|
| Primary | Accent fill, white text, 600 | The next step. **One per view or dialog**. In the BoQ top bar it follows the flow (Generate or Retry → Answer N questions when questions block → Save version, or Submit / Save approved with approval on → Confirm BoQ → Share); `nextStep` in `features/boqs/run-state.ts` picks it |
| Secondary (`outline`) | `bg-control`, `border-strong` | Every other action beside it, Cancel in a dialog |
| Quiet (`ghost`), icon | No border; hover tint | Toolbars, the ⋯ menu |
| Destructive | Red fill | Delete, archive, suspend |
| Disabled (any level) | 50 % opacity, no hover (the public pages: a dashed outline) | See [Disabled actions](#disabled-actions) |

- **Where you are:** the active tab has the page background, a 2 px accent line on top and strong text; the
  active rail item the accent tint and a 2 px accent bar on the left; the selected row the tint and a 2 px left
  bar. One set of classes (`components/nav-styles.ts`).
- **Toggles** (`aria-pressed`, small tab groups, on/off chips) are *selected* when on: the tint, an accent
  border and accent text. A toggle is never primary.
- **Counts** sit inside the tab label (Questions 2): in the warning colour when some block the BoQ, muted when
  all are optional.

### Data colours (charts, 3D colour modes, code groups)

The poster hues, three strengths each, stay the data colours in both looks. Order: blue, orange, yellow, red,
ink (full), then the mids, then the pales; beyond 15 categories, repeat with a diagonal hatch.

| Hue | Full | Mid | Pale |
|---|---|---|---|
| Blue | `#1E4FB8` | `#6F8FD8` | `#BFCDEE` |
| Orange | `#E8590C` | `#F09A63` | `#F8D2B8` |
| Yellow | `#F2B705` | `#F6D05C` | `#FAE7AE` |
| Red | `#C62423` | `#DA6F6E` | `#EDBEBD` |
| Ink | `#151515` | `#6B6966` | `#B9B5AE` |

**3D viewer (F07, P64):** the viewport on `--viewport` with a 24 px grid; the elements of the selected line in
the accent at about 35 % fill with an accent outline, everything else ghosted; coverage: measured grey,
excluded pale, unmatched orange, covered by its parent blue-pale; changes: added blue, changed orange, removed
a red ghost; edited blue; code groups in the data order; models one full hue per discipline.

## Typography

| Use | Face | Size / weight |
|---|---|---|
| App interface text: labels, buttons, menus, tabs, descriptions | **Inter** | 12 px base; 13 px for the top bar's title; weights 400, 500, 600 |
| Data: codes (A.01.1), quantities, units, chips, the status bar | **JetBrains Mono** | 11.5 px in tables and the status bar (`.data`), 11 px in chips; tabular figures |
| Panel headings | Inter, UPPERCASE, 0.06 em | 11 px, 500, muted (`.panel-heading`) |
| Prose: explanations, help, wizard questions | Inter (mono on public pages) | 14 px, line height 1.6, at most about 72 characters per line (`.prose-text`) |
| Signed-out pages (P66) | **Inter** for titles (600–700, −0.025 em) and text; **JetBrains Mono** for labels (12 px UPPERCASE 0.06 em), codes, numbers and the dimension line's measurements | 15–17 px text; titles 24 px (sign-in card) to 64 px (landing h1) |
| Display (`.display`): titles of arrival (sign-in, onboarding, the wizard, the share page) | **Inter** | 700, −0.025 em; 24–36 px (P67: Inter Tight retired) |

- Sentence case for everything in the app except panel headings and chips (`.label-caps` is a quiet
  sentence-case label inside the app and the uppercase label on the public pages).
- Numbers are tabular and right-aligned in tables; units in their own column, with superscripts (m², m³).
- All faces are self-hosted from `@fontsource-variable/*` (Latin Extended and Cyrillic); nothing is loaded from
  Google at runtime.

## Shape, space, density

- **Corners:** 3 px on controls and chips in the app (the signed-out pages too, P66); panels have none. 3 px
  (`--radius-shape`) on the expressive shapes; circles only where deliberate (avatars, compositions).
- **Rules, not boxes:** 1 px borders and dividers; **no shadows inside the app shell**, depth from the panel
  and background colours; menus and popovers have one soft shadow.
- **Grids:** a 4 px spacing grid; panel padding 12 px horizontal; the 24 px grid in the 3D viewport and on the
  expressive public pages.
- **Sizes:** controls 26 px (`h-control`), top bar 40, tab row 32, table rows 30 (`h-row`; the sheet's density
  switch: compact 26, comfortable 36), status bar 24, outline panel 240, model panel 360.

### Responsiveness

| Width | Layout |
|---|---|
| ≥ 1280 px | Rail, outline, content, model panel |
| 1024–1279 px | The outline collapses to a toggle; the model panel stays |
| 768–1023 px | The model panel is a toggled overlay on the right; the table full width |
| < 768 px | The rail is a drawer; toolbars fold into a menu; tables scroll sideways in their own box |

## The poster language (retired)

The poster shapes (squares, circles, quarter circles and triangles in the poster colours) are gone: P66 and P67
took them off the pages, and P68 replaced the last ones, on the project cards, with plan drawings. What each place
shows now:

| Place | What appears |
|---|---|
| Setup wizard and onboarding | **No shapes** since P67: a mono step label ("NO. 02 — HOW YOU MEASURE"), the title in display type, the progress as a dimension line; onboarding is one centred column |
| Sign-in, sign-up, password reset, invitations, the takeover question | **No poster** since P66: one card under the wordmark on `#F6F6F7` (`AuthCard`) |
| The public landing page (`/`, P58, P66) | **No poster shapes** since P66. "The running dimension" stays, in hairlines: one 1 px rail down the left; each section is a station with a slashed tick and its mono number, **the section in view has the purple tick**, and at the foot of the last section the rail turns into the purple line under the action. The hero has an ink line drawing of a floor plate measured by two dimension lines; section 03 is a grey band with a static rebuild of the BoQ sheet and its inspector; the footer is a drawing's title block in hairlines |
| Public share page (F18) | **No colour block** since P66: the wordmark, the firm and project, the BoQ name in display type; below it the calm sheet |
| Dashboard and project cards | The empty dashboard has **no poster** since P67 (a title, one line, the first actions). Each project card has a **plan drawing** (P68, redrawn in P69): a small rectangular floor plan with cut (solid) outer walls, a corridor, rooms with door swings, a stair and one room in the accent tint, and an overall dimension, on a fading drafting grid; the plate's width, the corridor, the rooms, the stair and the picked room come from the project id, so a project keeps its drawing |

**Not** in the working screens: the BoQ sheet, line detail, viewer, Library editors, settings and the admin
console stay plain. Their empty states use a short line of text and, where useful, a dimension line, but no
shapes. The expressive compositions are decorative (`aria-hidden`) and never carry information.

## The dimension line

A line with end ticks and a measurement above it, as on the posters:

```text
          267.16 m²
|──────────────────────────|
```

2 px ink rule, 10 px end ticks, the measurement in tabular mono (`components/dimension-rule.tsx`). Purple
(`--link`) when it shows progress or the selected line's result ("you are here"); ink otherwise. Its ticks
match what is under them, or it isn't drawn. Used for the setup wizard's progress, a run's progress (it
draws as the stages complete), the result line of "How it is calculated", section dividers on the share
page and the landing page's rail. On the landing page (P66) the rail, its ticks, the hero drawing's dimension lines
and the steps' chain dimension are 1 px hairlines with mono measurements; purple only on the section in view's tick,
the result line and the closing line under the action.

## Brand

- The product name is **boqlet**, always lowercase (also in label rows). It comes from one config value
  (`APP_NAME`, `apps/app/src/config.ts`), which is also the logo's accessible name.
- **The logo** is "Turn" ([spec](../brand/logo/README.md), P65), drawn from JetBrains Mono ExtraBold outlines:
  every letter of "boq" is one "o" plus a stem, and the **mark** is that "o" with both stems. "boq" and the
  mark in `--brand`, "let" in the text colour (`currentColor`); the spec's hex values are not used, the
  tokens are. One component draws every form, from a copy of the spec's `glyphs.json` and its keyframes
  (`components/shell/logo.tsx`; `logo.test.tsx` keeps both the same as `docs/brand/logo/`):
  `Wordmark` and `Mark` (still), `Logo state="fold" | "unfold"` (moving) and `LoadingMark`. Sized by the font
  size like text. The wordmark is in the expanded rail, the landing header and footer, sign-in, onboarding,
  the share page and `/app`; the mark in the collapsed rail; emails name the product in text. At most one
  display-size logo per screen, its letters no bigger than the screen's headline; the small header wordmark
  is navigation and doesn't count. Never redraw the paths or set the name in live text instead.
- **Motion** is one movement, the **fold** (wordmark to mark, 1.2 s: "let" fades, "b" and "q" slide into
  the "o"), played forwards or in reverse (**unfold**), plus the mark's **half-turn** for loading (0.84 s
  turn, 0.56 s rest, looping). The splash folds; the landing hero unfolds once per load; the rail unfolds when
  the person expands it (`frame="fit"` narrows the logo's box with the fold) and shows the mark at once when they
  collapse it (P69: the fold holds the wordmark for 300 ms, wider than the 52 px rail); a page load (the auth gate, a project), a screen's data loading (beside its skeleton lines), a button's own request, a run's progress, "Generating…" and
  a loading toast show the half-turn. Not decoratively: loading, and at most one half-turn to confirm a save.
  A moving logo has an accessible name (the product, or "Loading…" where nothing beside it says so).
- **The favicon** is the mark (`apps/app/app/icon.svg`, the spec's `favicon.svg` as it is: the lighter
  purple when the system is dark). The app icons are the mark on purple (`app-icon-purple.svg`) as PNGs:
  `icon1.png` 32 px, `icon2.png` 192 px and `icon3.png` 512 px (the PWA icons in `app/manifest.ts`) and
  `apple-icon.png` 180 px, rendered by `node apps/app/scripts/logo-icons.mjs`. A change to the artwork
  reruns it.
- Poster-style section labels ("NO. 03 — MEASURE", "IFC → BOQ") may be used in the expressive places.

### Sign-in splash

After each sign-in the app opens with the wordmark over the app while it loads, on the app's own background; after
0.5 s it folds into the mark, holds, and fades into the app (2.6 s in all). Nothing else moves: the poster shapes,
their grid and the purple dimension line of P60 were retired with P67. Once per sign-in, never on a reload; a click
or any key skips it.

## Icons

**Lucide**, 16 px stroke: the rail's items, icon buttons in toolbars and the viewport corner, file types and
status marks. Always with text, or with the name as `aria-label` and tooltip (`IconButton`). Never ornamental.

## Hints

A hint is the `Tooltip` (`components/ui/tooltip.tsx`: on hover and on keyboard focus, Esc dismisses it,
hoverable, WCAG 1.4.13) on a focusable trigger, for a control's name or a full text, never for what one
must read to act. A mark that isn't a control (a "Starred" tag) is a `HintMark`
(`components/ui/hint-mark.tsx`), which makes it focusable and gives it the hint as its description. A
native `title` is only for a truncated value's full text (`components/ui/title-count.test.ts` keeps them
few).

## Disabled actions

An action that waits for the person says why, through the shared `Button`'s `reason`
(`components/ui/button.tsx`, D318); the reason is always the button's accessible description
(`aria-describedby`).

| Kind | Where the reason is | How |
|---|---|---|
| **Primary** (a form's or dialog's next step: Create, Send, Save settings) | Visible text beside the button: what is still missing ("Give the project a name to create it.") | `reason`; or `aria-describedby` to a reason the screen already shows (a quota line, a field's error) |
| **Secondary, quiet and icon buttons** | The button's tooltip, on hover and keyboard focus. The button keeps the focus (`aria-disabled`, not native `disabled`) and does nothing when pressed; in a toolbar the arrows reach it, Tab doesn't stop on it | `reason` (an icon button's name tooltip is off while the reason shows) |
| **A state, not an action** ("Current plan") | A label (`StatusTag`), not a disabled button | |
| **Busy** (the button's own request runs) | No reason: the label or the loading mark says it | `reason={false}`, so the button stays the same element |

Say what to do, not what is wrong: "Select elements to isolate them.", "No changes to save.". A form is not
sent by Enter while its submit is off.

## Numbers and units

- Default for new orgs (changeable per org and project, P35, F15): thousands separated by a **narrow
  no-break space** (U+202F, "12 450"), the decimal mark from the locale ("12 450.75" in English, "12 450,75"
  in Serbian or German).
- Units with superscripts (m², m³); quantities keep the rule set's rounding.

## Motion

- Working screens: 120–200 ms fades and slides for panels, dialogs and toasts; the rail's width 150 ms;
  nothing decorative.
- Wizard and onboarding: the dimension line draws as you progress, at most 400 ms.
- Longer only for the logo's fold (1.2 s) and the landing page's draws. Draw easing
  `cubic-bezier(0.65, 0, 0.35, 1)`; rises of 10 px over 0.7 s.
- `prefers-reduced-motion: reduce` turns every movement off: a fold or unfold shows its end state at once,
  the loading mark stands still (the text beside it, or its name, says it is loading), and the splash shows
  the mark for 300 ms and then the app, with no fade. A visit without JavaScript shows the finished drawing.

## Accessibility

WCAG 2.2 AA ([quality targets](../architecture/overview.md#quality-targets)). The colours above are
chosen to pass: text contrast at least 4.5:1 (large text 3:1), control boundaries at least 3:1
(`--input`), focus always visible (2 px `--ring`). Every interactive element is reachable by keyboard;
data tables use grid semantics with arrow keys; dialogs trap focus; every status has a word or mark
besides its colour; the 3D viewer has a non-3D alternative list.

## UI text and translation

- **No literal UI strings.** Every string goes through next-intl; the lint rule `react/jsx-no-literals`
  forbids text in JSX. Catalogues are `apps/app/messages/{locale}/{namespace}.json`, one file per
  namespace, the same keys in every locale. A new namespace is added to `NAMESPACES` in
  `apps/app/src/i18n/config.ts` and as `messages/en/<name>.json`.
- **Locales** (F15): the app's (`LOCALES`) are `en` (the source), `sr` (Serbian, Latin script, review D-08),
  `de`, `hr` (Croatian) and `en-XA`, a pseudo-locale generated from `en` before dev and build
  (`apps/app/scripts/pseudo-locale.mjs`; accented, about 30 % longer, git-ignored), offered only outside
  production, for layout tests. The public site's (`SITE_LOCALES`) add `it`, `es` and `fr`, which have only the
  site's namespaces (`landing`, `site`, `legal`). A namespace a locale has no file for, and a key a file lacks, read
  in English. Language names are written in their own language (`LANGUAGE_NAMES`), the same in every UI language.
- **Check a translation:** `node apps/app/scripts/check-locale.mjs sr [namespace...]` compares it with
  English: the same keys, ICU arguments, rich-text tags and `select` options; a `plural` keeps `other` and
  may add its language's categories. The unit test `src/__tests__/locale-catalogues.test.ts` runs it too.
- Examples and defaults stay international (CLAUDE.md, rule 10).
- **One vocabulary** (DEC-414, [ease-of-use plan §4](../product/ease-of-use-plan.md#4-one-vocabulary)): on screen,
  *Measuring rules* (rule set), *Item list* (classification), *Names* (dictionary), *Meaning* (term), *Name rule*
  (entry), *Question / your answer* (slot), *Owner: built in / your firm / this project* (layer), *Built on* (patch),
  *Reference* (free-text `basedOn`), *Update to version n* (rebase), *BoQ version* (revision). The technical word at
  most once in brackets, and in Advanced. Outside Advanced no term id, `{expr: …}`, `p.` name, regex or JSON on screen
  (DEC-417).

### Serbian (sr)

Latin script, **ekavian**, formal address (**Vi** forms in verbs: "Izaberite", "Sačuvajte"; the pronoun
"vi" lower-case inside sentences). The owner or a native reviewer reviews the wording; this section is the
reference for that review.

- Keep **everything inside `{…}`**: argument names, `plural`/`select` keywords and a `select`'s option
  keys; translate only the text inside the options; keep `#` in plural options. Plurals use Serbian's
  categories `one`, `few`, `other`, and keep any `=0`/`=1` English has.
- Keep **rich-text tags** (`<link>…</link>`, `<b>…</b>`, `<terms>…</terms>`) with the same names;
  translate the text between them.
- Keep product and technical names: **boqlet** (lower-case), IFC and IFC class names, GlobalId, bSDD,
  Excel, CSV, JSON, PDF, URL, API, SSO, MFA, ISO codes, unit symbols (m², m³, kg, t), keyboard keys
  (Ctrl+K, ⌘K, Esc, Enter), code ids in backticks, file names, email addresses, example values that are
  data ("D.01", "Wall-Ext").
- Sentence case as in English. "…" for ellipsis, en dash where English has one, quotation marks „…“
  (U+201E … U+201C) in running text; straight quotes only inside formula syntax and literal values
  (`UNDER(material, "concrete")`).
- When a text names another UI element, quote that element's own Serbian label exactly (find it by its
  key: search the English label in `messages/en`). Paths use " › ": „Podešavanja › Članovi“, „Napredno ›
  Podešavanje pitanja“, the BoQ tabs „Podešavanje“, „Promene“, „Pitanja“, „Dnevnik“.
- Numbers, dates and units are formatted by the app, not in the text.
- As short as English where space is tight (buttons, column heads, tags). Buttons are imperatives
  ("Sačuvaj" is acceptable shorthand in a button; prefer "Sačuvajte" in sentences).
- Help texts read raw (`help.json` section bodies) are Markdown: keep `**`, `*`, `-` lists, `#` headings
  and links exactly.

**Glossary**

| English | Serbian |
|---|---|
| Bill of Quantities, BoQ | predmer (pl. predmeri); "BoQ" in a label → "Predmer" |
| line (of a BoQ) | stavka |
| item (a rule's item, a code-list item) | stavka (rule item: "stavka pravila"); item text → "opis stavke" |
| quantity | količina |
| unit | jedinica mere |
| subtotal / total | međuzbir / ukupno |
| group (by) | grupa / grupiši po |
| code, code list | šifra, šifarnik |
| classification | klasifikacija; on screen *Item list* → „Lista stavki“ |
| rule set | skup pravila; on screen *Measuring rules* → „Pravila merenja“ (DEC-414) |
| rule | pravilo |
| dictionary | rečnik; on screen *Names* → „Nazivi“ |
| term (dictionary term) | termin; on screen *Meaning* → „Značenje“ |
| name (unknown name) | naziv (nepoznat naziv) |
| preset (a Library document) | šablon |
| Library | Biblioteka |
| draft / publish / version | nacrt / objavi / verzija |
| As modelled | Kako je modelovano |
| question / answer / decision | pitanje / odgovor / odluka |
| blocking question | blokirajuće pitanje |
| contradiction | neslaganje |
| unmatched (element) | nepokriveno (element koje nijedno pravilo ne meri) |
| model, model version | model, verzija modela |
| upload | otpremi / otpremanje |
| parse (a model) | obrada (modela) |
| run (of the engine) | obračun (pl. obračuni) |
| generate (a BoQ) | obračunaj / obračunajte (predmer); "Generate again" → „Obračunaj ponovo“; "generated" → „obračunat(o)“ |
| create (a BoQ, a project) | napravi / napravite: "Create BoQ" → „Napravi predmer“ (never used for generate) |
| the engine (in prose) | obračun where the calculation or its result is meant („vrednost iz obračuna“, „obračun meri“); mehanizam obračuna where the program itself acts (checks, reads, evaluates): „Mehanizam obračuna je proverava“. Never „sistem“ |
| suggester (AI name proposals) | sistem za predloge |
| preview (of a draft, of the setup) | pretpregled (button and title „Pretpregled“) |
| measure, measured as | meri, mereno kao |
| formwork / reinforcement / concrete | oplata / armatura / beton |
| wall, slab, column, beam, roof, opening | zid, ploča, stub, greda, krov, otvor |
| finish (surface) | obloga / završna obrada |
| storey | sprat (etaža) |
| element | element |
| trace, "How it is calculated" | „Kako je izračunato“ |
| edit (a line), manual line | izmena (stavke), ručno dodata stavka |
| export | izvoz / izvezi |
| share link | link za deljenje |
| review, approve, reviewer, approver | pregled, odobri, recenzent, odobravalac |
| saved version, working version | sačuvana verzija, radna verzija |
| issue / "to send" (export profile) / working | za slanje / radni |
| file | datoteka (never „fajl“) |
| workbook (Excel) | radna sveska; "Working workbook" → „Radna sveska (svi listovi)“, "the workbook to send" → „sveska za slanje“ |
| template (Excel template of a preset) | predložak („Preuzmi prazan predložak“); „šablon“ is only a preset, „obrazac“ only a form or a pattern (regular expression) |
| sheet (of a workbook) / sheet (the BoQ table) | list / tabela |
| watermark | vodeni žig |
| project, project lead, estimator | projekat, rukovodilac projekta, procenitelj |
| organisation, owner, admin, member, library editor | organizacija, vlasnik, administrator, član, urednik biblioteke |
| invitation, invite | pozivnica, pozovi |
| seat (plan) | mesto (korisničko mesto) |
| plan, limit, billing | plan, ograničenje, naplata |
| processing minutes | minuti obrade |
| sign in / sign out / sign up | prijavi se / odjavi se / napravi nalog |
| password, account, session | lozinka, nalog, sesija |
| settings | podešavanja |
| notification | obaveštenje |
| audit log | dnevnik promena (revizija) |
| log (engine) | dnevnik obračuna |
| warning | upozorenje |
| viewer (3D) | 3D prikaz |
| dashboard | početna strana |
| setup (wizard) | početno podešavanje |
| sample project | primer projekta |
| federation (of models) | spajanje modela (federacija) |
| platform admin | administrator platforme |
| terms of use / privacy notice | uslovi korišćenja / obaveštenje o privatnosti |
| support | podrška |
| discipline (of a model) | disciplina (never „struka“; „struka“ stays for trades) |
| scope (of a model, in a BoQ) | obuhvat |
| claim (a rule item's claim, double-count check) | prisvajanje / prisvaja („Prisvajanja“); never „obuhvat“, which is scope |
| double count | dvostruko merenje / dvostruko računanje |
| measurement family (count, length, area, volume, mass) | vrsta merenja |
| family (Revit family) | familija |
| tag, tags | oznaka, oznake (never „tag“) |
| company, firm, office | firma („rečnik firme“, „šabloni firme“); a dictionary or preset layer: globalni / firma / projekat, written „sloj: …“; „biro“ only for a design office in general prose |
| job (background work) | posao (pl. poslovi): „Posao nije uspeo“ |
| email | e-pošta (address: adresa e-pošte); one message: e-poruka |
| trial | probni period |
| plan entitlement / override | pravo (iz plana) / izuzetak |
| suspend, suspended | suspenduj, suspendovana (organizacija) |
| subscription | pretplata |
| archive / restore | arhiviraj / vrati (iz arhive); restore an edit → vrati |
| preliminaries / site setup | pripremni radovi / organizacija gradilišta |
| provisional sum | rezervisani iznos |
| lump sum | paušalni iznos |
| daywork | režijski rad (pl. režijski radovi) |
| line / rule item / code-list item | stavka (predmera) / stavka pravila / stavka šifarnika (šifra); "item list" → šifarnik; "item number" → šifra |
| section (of a classification, of Settings questions) | odeljak |
| face / side / edge (of an element) | lice (pl. lica) / strana / ivica: „oba lica“, „strana A“ |
| reveals | špalete |
| soffit | podgled |
| skirting | sokla |
| girth (developed width) | razvijena širina |
| void / recess | šupljina / niša |
| gross / net | bruto / neto |
| density | gustina |
| rounding, round to | zaokruživanje, zaokruži na |
| plate (IfcPlate) | pločasti elementi i paneli (not „ploče“, which is slab, nor „limovi“) |
| fitting (duct, cable carrier) / pipe fitting | fazonski komad / cevni fiting |

## Still to supply (owner)

