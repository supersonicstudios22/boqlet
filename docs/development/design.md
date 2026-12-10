# Design

How boqlet looks, moves and speaks: the identity, the tokens, the components and the UI text. Decided
by the owner (P41, P43, the interactive accent P55, the logo and splash P56, P58, P60) and confirmed by the
owner in interactive specimens of the common elements. An agent that needs a visual decision this page
doesn't cover asks the owner instead of inventing a style. The tokens live in `apps/app/app/globals.css`;
the brand assets in [docs/brand/](../brand/).

`docs/design/` (untracked) is the work in progress for the UI redesign; when it lands it supersedes parts
of this page.

## Identity

Written in the landing design review (2026-11-28) and approved by the owner.

**What boqlet should feel like:** a measuring instrument on drawing paper. Exact and plain, and a little
proud of its arithmetic. It reads like a good tender drawing: everything dimensioned, nothing decorative
that doesn't also measure something, one colour for "you are here" and "do this". Its users (quantity
surveyors, estimators, contractors, BIM coordinators) read drawings all day and spot a wrong dimension at
once: credibility comes from precision, not polish.

**The direction:** warm paper background, ink text, everything set in a monospace face, hairline rules,
almost-square corners. Colour is rare and means something: the brand purple marks what to do next and
where you are; the poster colours (blue, orange, yellow, red) appear only where something needs attention
or carries meaning. The working screens (the BoQ sheet, the Library, settings, the admin console) are calm
and dense. The moments of arrival (the landing page, sign-in, the setup wizard, onboarding, the dashboard,
a shared BoQ) may use the poster language: big geometric shapes, a heavy display face, the dimension line.
The proof of concept's ruled sheet (tag `poc-final`) is the visual reference for the sheet.

## Principles

1. **Numbers first.** Tabular figures, right-aligned quantities, units in their own column, never a
   truncated number.
2. **Status is always explicit.** Source (measured, derived, manual, flagged, overridden), version and BoQ
   state, job state: each has one tag style, used everywhere, and never colour alone.
3. **Density with breathing room.** Compact rows in tables, comfortable forms, whitespace around the work
   area.
4. **Plain language.** The tone of "Walls are measured by area, openings over 0.5 m² deducted". No jargon
   without a hint.
5. **Nothing hidden.** Flagged and unclassified lines are visible by default (BR-03); filters show what
   they hide.
6. **Keyboard friendly** (P23). Everything is reachable and usable from the keyboard.
7. **Measure, don't decorate.** Every line on a page is a dimension, a rule or a tick, and states what it
   measures. Don't draw ruler marks that don't match what is under them.
8. **The shapes are the poster, not the furniture.** At most one composition per screen, only at moments
   of arrival, on a grid. Never as icons, bullets, backgrounds or texture, never in the working screens.
9. **Purple means "you are here" or "do this".** The one primary action, the current tab or nav item, the
   selected line and its result, the logo's "boq". Never decoration, headings, a second primary, or status.
10. **Type does the hierarchy.** Inter Tight 800 carries one statement per section; JetBrains Mono carries
    everything that is data or explanation. The headline leads; the wordmark never stands in for it.
11. **Motion draws, once.** Lines draw and shapes settle once, on arrival, one focal point at a time. No
    loops, no parallax, nothing animated that is being read.

**What to avoid:** gradients, glows, glass, shadows on content, rounded "cards with icons"; stock imagery,
illustrations of people, screenshots as decoration; emoji and ornamental icons; green; numbers that aren't
real (every figure on a public page comes from the repo, the Duplex sample or the test corpus, and is
kept in sync, [known limitations](../product/known-limitations.md)); anything that reads as a generic SaaS
template (hero gradients, testimonial carousels, logo walls, "trusted by" bands); promises the product
can't keep, such as an access button that leads nowhere.

## Components

- The app was initialised from the shadcn preset **`b38miVKzY`** (`apps/app/components.json`: style
  `base-mira`, components on **Base UI**, Lucide icons, JetBrains Mono). The preset's colours and radius
  are replaced by the tokens below; components are restyled through tokens, not one by one, and no colour,
  size or font is hard-coded in a component.
- **Add a shadcn component only with `npm run ui:add -w @ifc-boq/app -- <name> [--overwrite]`, never
  `npx shadcn add`**: the script (`apps/app/scripts/ui-add.mjs`) writes the files with `cn` from
  `@/lib/utils` and prints the npm dependencies to pin.
- Components live in `apps/app/src/components`. There is no Storybook: a component is documented by its doc
  comment and seen in the screens that use it.
- **Primitives** (`components/ui`): Alert dialog, Badge, Breadcrumb, Button (with `reason`, below),
  Dialog, Dropdown menu, Hint mark, Input (32 px, the page background), Label, Popover, Separator,
  Skeleton, Status tag, Table, Textarea, Toasts (Sonner), Tooltip. Selects are native
  (`components/native-select.tsx`); checkboxes and radios are native and ink (`accent-color` in
  `globals.css`). No shared Combobox, Sheet, Tabs (each screen has its URL-bound tab bar), Progress,
  Switch or resizable panels.
- **Product components:** the app shell (top bar with org switcher, notifications, theme switch, user
  menu; left nav; project sub-nav), the BoQ sheet (virtualised, sticky header, group subtotals, column
  chooser, keyboard grid), the line detail panel, "How it is calculated", the confirm dialog
  (`components/confirm-dialog.tsx`), the limit dialog, error and not-found views, presence avatars, the
  term and code pickers, the file drop, readable formulas, diff cells, inline edit with its marker and
  restore, the shared sheet and 3D filter, the setup wizard's step frame, the session takeover screen,
  the command palette, the poster (`components/poster.tsx`) and the dimension rule
  (`components/dimension-rule.tsx`).
- **Status tags:** one `StatusTag` (`components/ui/status-tag.tsx`) with one look per meaning: blocking
  (attention fill, ink text), working (ink outline), confirmed (filled ink), attention (attention
  outline), error (error outline), quiet (muted outline). The sheet gutter's letters keep their own marks.
- Placeholders read as examples ("For example: Tender BoQ"), never as a filled value.

## Colour

### Palette

| Name | Hex | Role |
|---|---|---|
| Paper | `#F2EDE3` | Page background (light); text and surfaces on dark |
| Ink | `#151515` | Text, rules, filled tags (Confirmed); background (dark) |
| Purple (the brand, "boq" in the logo) | `#6D3CE0` | **Interactive accent** (P55): the primary button, links, focus, selection, the active tab and nav item |
| Blue | `#1E4FB8` | Status: derived, edited cells, added or changed in a comparison; the first data colour |
| Orange | `#E8590C` | Attention: to confirm, warnings, things to act on |
| Yellow | `#F2B705` | Marking: manual lines, highlights, the selected element in 3D |
| Red | `#C62423` | Errors and destructive actions only |

There is **no green**. Success is ink with a check mark and plain words.

### What may be text, and what only fill (WCAG 2.2 AA)

| On paper `#F2EDE3` | Contrast | Use |
|---|---|---|
| Ink | 15.7 | All text |
| Muted `#625E59` | 5.5 | Secondary text; 4.9 on the selected-row fill `#E6DEF5`, 5.0 on `--muted` `#E8E2D6` |
| Purple `#6D3CE0` | 5.3 | Text, links, icons, the active tab; 4.8 on the selection fill; paper text on a purple fill 5.3 |
| Blue `#1E4FB8` | 6.3 | Status text and marks |
| Red `#C62423` | 4.9 | Error text |
| Orange `#E8590C` | 3.1 | **Fills, markers, large text only**; small text on it in ink (5.1) |
| Yellow `#F2B705` | 1.6 | **Fills only**, with ink text (10.0) |

On ink (dark theme) purple, blue and red get lighter variants for text (`#A88BF0` 6.6, also with ink
text on it; `#7D9BE6` 6.7; `#E06A69` 5.6); orange (5.1) and yellow (10.0) work as text and fills. The
logo's purple on ink is `--brand` `#8F6AF0` (3:1, a graphic, not text).

### Tokens

shadcn variable names plus the product's semantic tokens. Light is the default; dark follows the OS and
can be switched by the user.

| Token | Light | Dark |
|---|---|---|
| `--background` | `#F2EDE3` | `#151515` |
| `--foreground` | `#151515` | `#F2EDE3` |
| `--card` | `#F7F4EE` | `#1E1E1E` |
| `--popover` | `#FBF9F5` | `#232323` |
| `--primary` (filled ink: tags, the avatar) | `#151515` | `#F2EDE3` |
| `--primary-foreground` | `#F2EDE3` | `#151515` |
| `--brand` (the logo's "boq") | `#6D3CE0` | `#8F6AF0` |
| `--action` (the primary button) | `#6D3CE0` | `#A88BF0` |
| `--action-hover` | `#5B2FC4` | `#B9A2F4` |
| `--action-foreground` | `#F2EDE3` | `#151515` |
| `--hover` (secondary and quiet buttons, menus, nav, toggles) | `#DDD5C6` | `#36342F` |
| `--secondary`, `--accent`, `--muted` (quiet fills) | `#E8E2D6` | `#2A2926` |
| `--muted-foreground` | `#625E59` | `#A39E95` |
| `--border` (rules, dividers) | `#D6D0C4` | `#3A3833` |
| `--input` (control borders, 3:1) | `#8A857D` | `#7A766F` |
| `--ring` (focus) | `#6D3CE0` | `#A88BF0` |
| `--destructive` | `#C62423` | `#E06A69` |
| `--link` (links, the active tab and nav item, a toggle that is on) | `#6D3CE0` | `#A88BF0` |
| `--selection` (selected row, active nav item, a toggle that is on) | `#E6DEF5` + 3 px `--link` bar on the left | `#2A2240` + bar |
| `--status-derived`, `--status-change` | `#1E4FB8` | `#7D9BE6` |
| `--status-manual`, `--highlight` (3D selection, search hits) | `#F2B705` | `#F2B705` |
| `--status-attention` | `#E8590C` | `#E8590C` |
| `--status-error` | `#C62423` | `#E06A69` |

### Status colours

Quiet by default; colour only where attention is needed or the origin matters. Never colour alone:
every coloured status also has its word or mark.

| Status | Shown as |
|---|---|
| Measured (most lines) | Nothing extra: ink text |
| Derived | `DERIVED` label with a blue outline |
| Manual | Yellow fill tag `MANUAL`, ink text |
| To confirm (flagged) | Orange fill tag `TO CONFIRM`, ink text; quantity shown as "—" |
| Edited | A small blue dot in the cell; the engine's value on hover |
| Excluded | Struck through, muted, no colour |
| Error, failed job | Red text and a red rule; destructive buttons red |
| Warning | Orange marker and ink text |
| Success, saved, complete | Ink with a check mark and the word |
| Working / Saved / Confirmed; In review / Approved | Ink outline tags; Confirmed a filled ink tag. A status never borrows the accent |

### Actions and place (P55)

Purple means **act** or **you are here**; nothing else is purple except the logo.

| Level | Looks like | Use |
|---|---|---|
| Primary | Purple fill, paper text, semibold | The next step. **One per screen or dialog**. In the BoQ header it follows the flow (Generate or Retry → Answer N questions when questions block → Save version, or Submit / Save approved with approval on → Confirm BoQ → Share); `nextStep` in `features/boqs/run-state.ts` picks it |
| Secondary (`outline`) | 1 px `--input` border, ink text; ink border and `--hover` fill on hover | Every other action beside it, Cancel in a dialog |
| Quiet (`ghost`) | No border; `--hover` fill on hover | Toolbars, icon buttons, the ··· menu |
| Destructive | Red fill | Delete, archive, suspend |
| Disabled (any level) | Dashed `--input` border, muted text, no fill | See [Disabled actions](#disabled-actions) |

- **Where you are:** the active tab has bold purple text and a 3 px purple underline; the active nav item a
  3 px purple bar, the selection fill and semibold purple text. Inactive items are muted with `--hover` on
  hover. Every tab row and nav uses one set of classes (`components/nav-styles.ts`).
- **Toggles** (a button with `aria-pressed`, a small tab group, an on/off chip) are *selected* when on:
  the selection fill, a purple border and purple text. A toggle is never primary.
- **Counts** sit on the tab: the Questions tab shows its unanswered questions in an orange fill when some
  block the BoQ, as a muted outline when all are optional.
- The empty dashboard's "Create your first project" is its only primary; every plan's "Choose" and
  "Export Excel" are secondary.

### Data colours (charts, 3D, code groups)

Only the poster hues, three strengths each. Order: blue, orange, yellow, red, ink (full), then the mids,
then the pales; beyond 15 categories, repeat with a diagonal hatch.

| Hue | Full | Mid | Pale |
|---|---|---|---|
| Blue | `#1E4FB8` | `#6F8FD8` | `#BFCDEE` |
| Orange | `#E8590C` | `#F09A63` | `#F8D2B8` |
| Yellow | `#F2B705` | `#F6D05C` | `#FAE7AE` |
| Red | `#C62423` | `#DA6F6E` | `#EDBEBD` |
| Ink | `#151515` | `#6B6966` | `#B9B5AE` |

**3D viewer modes (F07):** selected elements yellow, everything else ghosted paper-grey at about 15 %;
coverage: measured ink-grey, excluded pale, unmatched orange, covered by its parent blue-pale; changes:
added blue, changed orange, removed a red ghost; edited blue; code groups in the data order; models one
full hue per discipline (architecture ink, structure blue, services orange).

## Typography

| Use | Face | Size / weight |
|---|---|---|
| All UI, tables, numbers, body text | **JetBrains Mono** | 13 px in tables and controls |
| Prose: explanations, item texts, wizard questions, help | JetBrains Mono | 14 px, line height 1.6, at most about 72 characters per line |
| Labels: column headers, section labels, tabs, badges, small meta | JetBrains Mono, UPPERCASE, letter-spacing 0.08em | 11–12 px, medium |
| Display: wizard and onboarding titles, sign-in, landing, empty-dashboard and share-page headers | **Inter Tight** | 800, 32–64 px, letter-spacing −0.02em |
| Page and card titles in the working screens | JetBrains Mono | 16–20 px, semibold, sentence case |

- Buttons, menus, questions and content are sentence case; only labels are caps.
- Numbers are tabular (`font-variant-numeric: tabular-nums`) and right-aligned in tables; units in their
  own column, with superscripts (m², m³).
- Both faces are self-hosted from `@fontsource-variable/*` (Latin Extended and Cyrillic); nothing is
  loaded from Google at runtime.

## Shape, space, density

- **Corners:** no sharp corners. 2 px on buttons, inputs, cards, panels, dialogs, menus and tags; 3 px
  (`--radius-shape`) on the expressive shapes and the data swatches; triangles get rounded tips of the
  same size (SVG with a round line join). Circles only where deliberate (avatars, compositions).
- **Rules, not boxes:** 1 px borders in `--border` and whitespace around the work area. Shadows only on
  popovers, menus and dialogs.
- **Grids:** a 4 px spacing grid everywhere; a 24 px drafting grid at 5 % ink where the page is
  expressive (landing, sign-in poster); one left edge per page.
- **Density:** controls and table rows 32 px; a density switch on the sheet (compact 28 px, comfortable
  36 px); long text stays in the 14 px prose style.

## The poster language

Squares, circles, quarter circles and triangles in solid poster colours and ink, from tokens, composed on
a grid (`components/poster.tsx`).

| Place | What appears |
|---|---|
| Setup wizard and onboarding | A shape and colour per step; large display titles with a poster label ("NO. 02 — HOW YOU MEASURE"); the progress is a dimension line |
| Sign-in, sign-up, password reset, invitations, the takeover question | The form on paper; beside it from `lg` an ink panel with the still logo, the tagline, a dimension line and the shapes; below `lg` four small shapes beside the wordmark (`AuthSplit`, P58) |
| The public landing page (`/`, P58) | "The running dimension": one rail down the left of the page; each section is a station with a slashed tick and its number (the same as the section's label), and at the foot of the last section it turns, in one corner, into the purple line under the action. Header and footer share its left edge; the footer is a drawing's title block (ink-ruled cells on a grid that holds when it wraps). The hero poster, the step shapes, a sample sheet on a card in the theme's card colour (P60) |
| Public share page (F18) | Header with the wordmark and a colour block, the project and BoQ name in display type; below it the calm sheet |
| Dashboard and project cards | A small composition per project, derived from the project id (deterministic), so projects are recognisable at a glance |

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
page and the landing page's rail.

## Brand

- The product name is **boqlet**, always lowercase (also in label rows). It comes from one config value
  (`APP_NAME`, `apps/app/src/config.ts`), which is also the logo's accessible name.
- **The logo** is the owner's ([boqlet.svg](../brand/boqlet.svg)): "boq" in `--brand`, "let" in the text
  colour. The app draws it from one module (`components/shell/logo.ts`) as the `Wordmark` component, sized
  by the font size. It appears in the top bar, sign-in and the share page footer ("Made with boqlet" on the
  free plan, F18); emails name the product in text. At most one display-size logo per screen, its letters
  no bigger than the screen's headline; the small header wordmark is navigation and doesn't count.
- **The favicon** is the logo's "b" (P56): `apps/app/app/icon.svg`, brand purple on paper with
  almost-square corners and the lighter purple on ink when the system is dark (`prefers-color-scheme`
  inside the SVG); `apps/app/app/apple-icon.png` (180 × 180) is the same mark full-bleed on paper. A
  change to the logo redraws both.
- **The logo animation** (`AnimatedWordmark`, `components/shell/animated-wordmark.tsx`), 3.8 s with its
  hold: one "o" pops in; "b" and "q" slide out from behind it in one movement, their stems growing; the
  word slides left as "boq" turns purple and "let" fades in; "boqlet" holds. It plays once at a moment of
  arrival: the sign-in splash and the landing hero (P60). The sign-in poster and everywhere else show the
  still logo. The owner's [boqlet.mp4](../brand/boqlet.mp4) and [boqlet.gif](../brand/boqlet.gif) show the
  earlier steps ("o", "ooo", "boq") and are kept as the originals.
- Poster-style section labels ("NO. 03 — MEASURE", "IFC → BOQ") may be used in the expressive places.

### Sign-in splash

After each sign-in the app opens with the logo animation over the app while it loads, then fades into it.
Around the logo, on a faint 24 px grid, the poster shapes are laid out afresh each time
(`components/shell/splash-composition.ts`, P60): 4–6 of square, circle, quarter circle, triangle and an ink
bar, each kind and data colour once before any repeats, snapped to the grid, one per quarter of the screen,
clear of the logo and of each other. One entrance for all of them per sign-in (rise, pop, slide out from
the logo, or wipe in as if drawn) while "b" and "q" split, a few pixels' drift as the word slides, and a
purple dimension line over the largest whole shape once "boqlet" has settled. Once per sign-in, never on a
reload; a click or any key skips it.

## Icons

**Lucide**, sparingly: only where an icon carries meaning (viewer tools, file types, status marks), always
with text or a tooltip.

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
| **Busy** (the button's own request runs) | No reason: the label or a spinner says it | `reason={false}`, so the button stays the same element |

Say what to do, not what is wrong: "Select elements to isolate them.", "No changes to save.". A form is not
sent by Enter while its submit is off.

## Numbers and units

- Default for new orgs (changeable per org and project, P35, F15): thousands separated by a **narrow
  no-break space** (U+202F, "12 450"), the decimal mark from the locale ("12 450.75" in English, "12 450,75"
  in Serbian or German).
- Units with superscripts (m², m³); quantities keep the rule set's rounding.

## Motion

- Working screens: 120–200 ms fades and slides for panels, dialogs and toasts, nothing decorative.
- Wizard and onboarding: shapes move between steps and the dimension line draws as you progress, both
  at most 400 ms.
- Longer only for the logo animation (3.8 s) and the landing page's draws. Draw easing
  `cubic-bezier(0.65, 0, 0.35, 1)`; rises of 10 px over 0.7 s.
- `prefers-reduced-motion: reduce` turns every movement off; the splash shows the finished logo for
  300 ms and then the app, with no fade. A visit without JavaScript shows the finished drawing.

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
- **Locales** (F15): `en` (the source), `sr` (Serbian, Latin script, review D-08) and `en-XA`, a
  pseudo-locale generated from `en` before dev and build (`apps/app/scripts/pseudo-locale.mjs`; accented,
  about 30 % longer, git-ignored), offered only outside production, for layout tests.
- **Check a translation:** `node apps/app/scripts/check-locale.mjs sr [namespace...]` compares it with
  English: the same keys, ICU arguments, rich-text tags and `select` options; a `plural` keeps `other` and
  may add its language's categories. The unit test `src/__tests__/locale-catalogues.test.ts` runs it too.
- Examples and defaults stay international (CLAUDE.md, rule 10).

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
| classification | klasifikacija |
| rule set | skup pravila |
| rule | pravilo |
| dictionary | rečnik |
| term (dictionary term) | termin |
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

- Optionally, the poster artwork as SVG for sign-in and onboarding; until then the frontend composes the
  shapes in code from the palette.
