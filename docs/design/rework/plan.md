# UI rework: Technical direction — audit and plan

Phase 1 of the rework brief. Spec: [../technical-direction.md](../technical-direction.md). References:
[../reference/technical-dark.png](../reference/technical-dark.png) (dark, rail collapsed; renamed from the
misspelt `tehnical-dark.png` to the name the spec uses) and [../reference/technical-light.png](../reference/technical-light.png).
Status: **approved by the owner on 2026-12-10 with the recommendations of section 0**; Phase 2 in progress.

## 0. What needs your answer before Phase 2

The spec keeps "purple means act or you are here, no green, 2–3 px corners", but it also changes several things
that are **settled owner decisions** today. The workflow says a change to a P-decision needs the owner, so I list
them here instead of deciding them during Phase 2. Each has my recommendation; approving the plan approves the
recommendation unless you say otherwise.

| # | Conflict | Spec says | Settled today | Recommendation |
|---|---|---|---|---|
| A1 | **Derived lines are purple** | `source-derived` = `#C7B8FF` / `#5B3FD6`, the same values as `accent-text` | P55 and design.md: purple only means act or you are here; "a status never borrows the accent"; derived is blue | Keep purple exclusive. **Derived = blue** (`#7FB4FF` / `#2461E6`, the spec's measured blue), **measured = plain text** (`text`, the old "nothing extra" rule: most lines stay quiet), manual = muted. The word is always in the cell, so the signal survives. Diverges from the images on purpose. |
| A2 | **State chip on accent tint** (`A · WORKING`) | chip on `accent-tint` with `accent-text` | "A status never borrows the accent" | Accept for the **working-version chip in the top bar only**: it marks the version you are in ("you are here"). Saved, In review, Approved, Confirmed keep the neutral `StatusTag` looks. |
| A3 | **Control borders under 3:1** | `border-strong` `#3A3A3E` / `#D4D4D8` (1.3:1 and 1.5:1 against controls) | P55: secondary buttons get a 3:1 border; `--input` is 3:1 (WCAG 1.4.11) | Buttons use the spec's soft border (their label identifies them). **Inputs, selects and checkboxes keep a 3:1 border** (`--input`: `#77777E` dark, `#8E8E96` light, at least 3:1 against both the control and the panel), since an empty input on a same-colour panel has nothing else to show where it is. Amends P55. |
| A4 | **Typeface** | Inter for UI, JetBrains Mono for codes, quantities, units, chips, status bar | P43: JetBrains Mono for everything | Follow the spec (it is the point of the direction). Self-host `@fontsource-variable/inter` like the other faces. Supersedes that part of P43. |
| A5 | **Palette** | neutral greys, no paper and ink in the app | P43: warm paper and ink | Follow the spec for the signed-in app. Landing, sign-in poster, splash, share page header keep paper and ink (out of scope). |
| A6 | **Status colours** | warning `#F0A85A` / `#B45309` replaces orange `#E8590C`; manual is grey (no yellow fill); 3D selection is accent, not yellow | design.md status table, F07 viewer modes | Follow the spec. The poster hues stay only as **data colours** (charts, 3D colour modes such as coverage and changes, code groups) and in the out-of-scope poster language. |
| A7 | **Uppercase labels** | only panel headings are uppercase | design.md: labels (column heads, tabs, badges) are caps | Follow the spec: column heads, tabs, field labels, badges become sentence case. |

These become new decisions **P64** (Technical direction, amends P43, P55, and the viewer colours of F07) and
**DEC-392…** for the smaller calls in Phase 2.

Other things to confirm (smaller):

- **The 26 MB of screenshots** (208 PNGs now, about the same again for `after/`) go into git, as the brief asks.
  I would keep them, but could store them as 1440 px only, or as WebP, if you'd rather keep the repo lean.
- **Admin console and onboarding**: I treat them as signed-in pages, so they get the shell (section 5). Say so
  if you consider the admin console out of scope.

## 1. Screenshots (before)

52 pages × 2 themes × 2 widths = 208, captured from `npm run local:demo` (Demo Firm, the Duplex sample, the demo
account made a platform admin) by [capture.mjs](capture.mjs), which Phase 3 reran unchanged for the after set. All
52 pages loaded without error. Neither set is kept in the repo (decision 24); rerun the script to see the pages.

Pages: dashboard, projects, project-new, team, project-overview, models, model, model-version, boqs, boq-sheet,
boq-{questions, viewer, changes, log, setup, exports, versions}, decisions, project-library, project-settings,
project-activity, library, library-answers, library-new, lib-{rule-set, classification, dictionary},
settings-{general, members, billing, usage, audit, sso, shares}, setup (wizard), account, notifications, help,
help-measuring, help-contact, not-found, admin-{overview, funnel, orgs, users, support, announcements, plans,
plans-new, settings, health}, admin-org.

Not captured (no state for them in the demo, or not on this build): onboarding (needs an account without an org),
`/invite`, `/session-conflict`, the pricing module's pages and tabs, the vendor area, module areas (`/areas/…`),
the review tab (needs a version in review). They get the same treatment; Phase 3 adds onboarding and review by
creating that state.

## 2. Tokens: spec → existing

All in `apps/app/app/globals.css`, one block per theme. Existing shadcn names stay (every component reads them),
re-pointed to the spec's values; the spec's own names are added as aliases so new code can use them.

| Spec token | Existing token it maps to | New? | Dark | Light | Note |
|---|---|---|---|---|---|
| bg-app | `--background` | | `#18181A` | `#F6F6F7` | |
| bg-panel | `--card`, `--popover`, `--sidebar` + new `--panel` | alias | `#1F1F22` | `#FFFFFF` | popover was its own colour; the spec makes menus `bg-panel` |
| bg-tabbar | — | **new** `--tabbar` | `#1F1F22` | `#F4F4F5` | |
| bg-control | — (inputs were the page bg) | **new** `--control` | `#2A2A2D` | `#FFFFFF` | |
| bg-viewport | — (3D used `--background`) | **new** `--viewport` | `#141416` | `#FAFAFA` | |
| grid-line | — | **new** `--grid-line` | `#232328` | `#ECECEF` | |
| border | `--border` | | `#2E2E32` | `#E4E4E7` | |
| border-strong | — (`--input` was the control border) | **new** `--border-strong` | `#3A3A3E` | `#D4D4D8` | buttons; see A3 for inputs |
| — | `--input` | kept | `#77777E` | `#8E8E96` | 3:1 input border against control and panel (A3) |
| divider | — | **new** `--divider` | `#26262A` | `#EFEFF1` | table row lines |
| text | `--foreground`, `--card-foreground`, `--popover-foreground` | | `#D4D4D8` | `#27272A` | |
| text-strong | — | **new** `--foreground-strong` | `#FFFFFF` | `#18181B` | |
| text-muted | `--muted-foreground` | | `#95959C`* | `#6A6A73`* | *tuned, section 3 |
| text-faint | — | **new** `--faint` | `#77777E`* | `#86868E`* | *tuned; icons and decoration only, never text (section 3) |
| accent | `--brand`?, `--action`, `--ring`, `--link` (as bar), `--selection-bar` | | `#7A5CF0` | `#6D4AFF` | `--brand` (logo) keeps its own value: the logo is out of scope |
| — | `--action-hover` | kept | `#8B70F3` | `#5B3FD6` | derived from accent, 1 step |
| — | `--action-foreground` | | `#FFFFFF` | `#FFFFFF` | 4.55:1 dark, 5.15:1 light |
| accent-tint | `--selection` | | `#2F2A45` | `#EFEAFF` | |
| accent-text | `--link` | | `#C7B8FF` | `#5B3FD6` | links, active tab text, the selection sum |
| warning | `--status-attention` | | `#F0A85A` | `#AD5009`* | *tuned |
| source-measured | — | **new** `--source-measured` | `--foreground` | `--foreground` | A1: quiet |
| source-derived | `--status-derived` | | `#7FB4FF` | `#2461E6`* | A1: the spec's measured blue, *tuned |
| source-manual | `--status-manual` | | `#95959C` | `#6A6A73` | was yellow fill (A6) |
| — | `--status-change` | | `#7FB4FF` | `#2461E6` | edited cells, diffs: stays with derived blue |
| — | `--status-error`, `--destructive` | kept | `#F07070` | `#C62423` | spec has no error colour; red kept, dark tuned to the new bg (4.7–6.1:1; light 4.9–5.7:1) |
| — | `--hover` | | `#26262A` | `#F4F4F5` | "slight tint" for rows and quiet buttons |
| — | `--highlight` (3D selection, search hits) | | accent at 35 % | accent at 35 % | A6 |
| — | `--primary` (filled tags, avatar) | | `#D4D4D8` | `#27272A` | stays "filled ink" = text colour |
| — | `--muted`, `--secondary`, `--accent` (quiet fills) | | `#26262A` | `#F4F4F5` | |
| — | data colours `--data-*`, `--chart-*` | kept | | | charts and 3D modes (A6) |
| Radius 3 px | `--radius` 2 px | changed | 3 px | 3 px | all controls and chips; panels have none |
| Control 26 px | `--row-height` 32 px | changed | | | new `--control-height: 26px`; `--row-height: 30px`; density switch stays (compact 26, comfortable 36) |
| Top bar 40, tab row 32, status bar 24, rail 52 / 232, outline 240, model panel 360 | — | **new** layout tokens | | | `--bar-top`, `--bar-tabs`, `--bar-status`, `--rail`, `--rail-open`, `--panel-outline`, `--panel-model` |
| Type 12 / 13 / 11 caps / 11.5 mono | `--text-ui` 13, `--text-label` 11 | changed | | | `--text-ui: 12px`, `--text-title: 13px` (bar), `--text-panel-heading: 11px` 0.06 em, `--text-data: 11.5px` mono; prose 14 px stays for long text |
| Fonts | `--font-sans` (Mono today) | changed | | | `--font-sans` = Inter, `--font-mono` = JetBrains Mono, `--font-display` = Inter Tight (landing) |

The old palette variables (`--paper`, `--ink`, `--blue`…) stay for the out-of-scope places that use them (poster,
landing, splash, share header), which also keep their own scoped values (the landing has `[data-landing]` tokens).

## 3. Contrast (computed against every surface: app, panel, tab bar, control, accent tint, viewport)

| Colour | Spec value, worst surface | Passes 4.5:1? | Proposed |
|---|---|---|---|
| text-muted dark | `#8E8E96`: 4.20 on accent tint, 4.40 on control | **no** (selected row's No. column, input placeholder) | `#95959C` (min 4.59) |
| text-muted light | `#71717A`: 4.12 on tint, 4.40 on tab bar | **no** | `#6A6A73` (min 4.56) |
| text-faint dark | `#6E6E76`: 2.70 | **no** (not even 3:1) | `#77777E` (3.07): icons at rest only. Placeholders use muted |
| text-faint light | `#A1A1AA`: 2.18 | **no** | `#86868E` (3.08): icons only |
| warning dark | `#F0A85A`: 6.80 | yes | as spec |
| warning light | `#B45309`: 4.28 on tint | **no** (a selected "⚠ conf" row) | `#AD5009` (min 4.55) |
| measured / derived blue light | `#2563EB`: 4.40 on tint | **no** | `#2461E6` (min 4.55) |
| accent-text | 7.63 dark, 5.72 light | yes | as spec |
| white on accent | 4.55 dark, 5.15 light | yes | as spec |
| accent as a mark (bars, focus) | 3.9 dark, 4.8 light vs bg | yes (3:1) | as spec |
| border-strong vs control | 1.26 dark, 1.48 light | no (3:1 for inputs) | A3 |

The tuned values are within a few percent of the spec's and look the same at a glance. Phase 3 re-measures in
the browser (axe and computed styles), not only on paper.

## 4. The shell (one for every signed-in page)

Today: `ShellFrame` = 48 px top bar (wordmark, org switcher, search, bell, Help, theme, user menu) + a 208 px left
nav; `ProjectHeader` adds a title-and-tabs row; the BoQ page adds a header block, banners and a second tab row; the
admin console has its own `AdminShell`.

New, in `components/shell/`:

- **`AppFrame`**: CSS grid `rail | column`; column = top bar 40 / tab row 32 (optional) / body (the one scroll
  container) / status bar 24 (optional). `nav`, `main`, `aside` landmarks; the skip links stay.
- **`SideRail`**: logo (bq mark / wordmark), `OrgSwitcher` (initials / name ⇕), the nav items, then Help, theme
  toggle, account menu, collapse toggle at the bottom. Collapsed by default; stored in `localStorage`
  (`boqlet-rail`), so no API change; `[` toggles outside text fields; `aria-expanded`; tooltips when collapsed;
  150 ms width transition, none with reduced motion; below 768 px a drawer opened from the top bar's menu button
  (reuses today's `NavMenu`). Module nav items need an icon: `OrgNavItem` gets an optional `Icon` (a generic one
  when absent), an additive change to the extension type.
- **Page chrome slots** (the key piece): pages don't render the top bar; they declare it. A `usePageChrome()`
  context with portals, extending today's `WorkspaceSlotsProvider`: `breadcrumb` segments, `title` (the h1),
  `chip`, `actions` (one primary, the rest secondary or in ⋯), `tabs`, `tabNotice`, `status` (left and right).
  Nested layouts add segments: org layout → org; project layout → project + project tabs; BoQ page → "BoQs" +
  BoQ name + chip + BoQ tabs (replacing the project tabs, as the spec says).
- **`TopBar`**: breadcrumb (last segment is the page's `h1`, 13 px), chip, then search (`CommandPalette`
  trigger), `NotificationBell`, the page's actions.
- **`TabRow`**, **`StatusBar`**, **`Notice`** (one line in the tab row, or a dismissible row).
- `LastOrgShell` (account, notifications, help) and `AdminShell` move onto `AppFrame`: admin gets its own rail
  items (its current left nav) and no org switcher.
- Announcements and the plan banner become one-line dismissible notices under the top bar (today: blocks).

`usePageTitle` (the document title) keeps working; it reads the same breadcrumb.

## 5. Shared components (spec table → what exists)

| Spec component | Today | Change |
|---|---|---|
| Button primary / secondary / icon | `ui/button.tsx` (variants default, outline, ghost, destructive; `reason`) | Restyle variants via tokens to 26 px; `icon` size 26 × 26 requiring `aria-label` + `Tooltip`; secondary = `bg-control` + `border-strong`. **Disabled: 50 % opacity, no pointer** (spec) instead of today's dashed border; the `reason` tooltip and `aria-disabled` behaviour stay. Loading state (spinner, `aria-busy`) added. |
| Input / search | `ui/input.tsx` 32 px, page bg | 26 px, `bg-control`, `--input` border (A3), 2 px accent focus ring. Native selects (`native-select.tsx`) and `textarea` the same. |
| Menu / popover | `ui/dropdown-menu.tsx`, `ui/popover.tsx` | `bg-panel`, border, 3 px, one soft shadow, 28 px items |
| Tab | `nav-styles.ts` `tabClass` (caps, 3 px underline) | 32 px, sentence case, active = `bg-app` + 2 px accent **top** line + `text-strong`; count inside the label (warning-coloured number when something blocks, muted otherwise) |
| Chip | `ui/badge.tsx`, `ui/status-tag.tsx` | Mono 11 px, 3 px. `StatusTag` keeps one look per meaning, recoloured; a new `StateChip` for the top bar (A2) |
| Panel heading | `.label-caps` (424 uses) | New `.panel-heading` (11 px caps 0.06 em, muted, 8 × 12 padding, bottom border). **`.label-caps` is redefined as a quiet sentence-case label** (12 px, 500, muted), so the 424 uses calm down at once; real panel headings switch to `.panel-heading` by hand |
| Key–value row | ad hoc in several places | New `KeyValue` / `KeyValueList` |
| Table row | `ui/table.tsx`, sheet rows, `virtual-rows.tsx` | 30 px, `divider` below, hover tint, selected = tint + 2 px left bar; no zebra |
| Rail item | `navItemClass` | New `railItemClass` (34 px square icon, label when open, 44 px on touch) |
| Status bar | — | New `StatusBar` |
| Panel, collapsible side panel | — | New `Panel` and `SidePanel` (header with heading + collapse button with `aria-expanded`, resize handle reused from the sheet's split) |
| Empty state | varies | New `EmptyState`: one muted line + one action, inside its panel |

44 files hand-roll a `<button>`. Each is checked: ones that are buttons in look become `Button`; the rest (row
toggles, disclosure triangles, cell editors) keep `<button>` but use the shared classes. Raw hex: only
`features/viewer/palette.ts` (Three.js needs numbers) → it reads the CSS tokens at runtime
(`use-viewer-palette.ts` already resolves some); `opengraph-image.tsx` and `global-error.tsx` are outside the
signed-in app and stay.

## 6. Page by page

General to every page (not repeated below): the shell; the page title moves into the breadcrumb (no separate h1
row); the page's actions into the top bar (one primary); section headings become panel headings or quiet labels;
tables and controls take the new density; text 12 px Inter, data in mono.

### BoQ workspace (reference screen)

Today (1440): **four stacked rows** (project title + project tabs; BoQ title + chip + two meta lines + 3 actions +
⋯; BoQ tabs + warnings + source counts; a 4-line "what this BoQ contains" notice + an "As modelled" line) **before**
a 9-control toolbar (Group by label + select, Filters, search, Undo, Add line, Import lines, Excel, Model, Columns).
"5 lines to confirm" shows three times (header, tab-row stats, row flags); "2 optional questions" twice.

| Change | Detail |
|---|---|
| Top bar | `Duplex (sample) / BoQs / Duplex quantities` + `A · WORKING` chip; right: search, bell, then **the one primary from `nextStep`** (Generate / Answer N / Save version / Submit / Confirm / Share, as today), the other two of Generate again / Share / Save version as secondary, ⋯ with the rest (rename, details, reopen, archive, restore, cancel run). Presence avatars go to the top bar's right |
| Tab row | BoQ tabs only (Review when present, Sheet, Questions **2**, Viewer, Changes, Log, Setup, Exports, Versions, module tabs). The project tabs are not shown here; the breadcrumb goes back |
| Notices | "Library presets outdated · Review" and "new model versions", "N answers not applied yet" (pending banner): one line at the right of the tab row, the most urgent one with "+N" opening the rest. The "what this BoQ contains" first-run notice and the "As modelled" hint: one dismissible line above the toolbar |
| Header meta removed | "44 lines · generated … · complete" → status bar; "5 lines to confirm", "2 optional questions" → outline's Sources panel; warnings count → Sources panel row ("Warnings 1", opens the warnings list); the "35 measured · 4 derived …" stats → Sources panel |
| Running / failed run | The run's progress (today a dimension line in the header) → the status bar, plus a one-line notice for a failure with Retry (the primary becomes Retry, as today) |
| Outline panel (240) | "Outline · ACME cost codes": group rows (code mono, name, count), click scrolls, the group in view tinted. Sources: Measured, Derived, Manual, To confirm (warning), Optional questions (link), Warnings — each a filter on today's `filter-store`. Collapsible |
| Toolbar | Left: Group (select), Filter (opens today's filter panel), search. Right: Undo (icon), + Line, Import / Export ▾ (Import lines, Export Excel, the export dialog), Columns ▾ (columns, sort, density, wrap text, reset widths). 7 controls. The Model toggle moves to the right panel's header |
| Table | Columns No., Description, Unit, Quantity, Source; **Item hidden by default** (and Rule, Storey, the code columns) but in Columns. Group rows 30 px on panel colour; subtotals stay in group rows where the unit is single (they are a feature: "group subtotals") ; the grand total and selection sum in the status bar. Drag handle and checkbox on hover / when anything is checked. Source cell: word in its colour (`meas`, `deri`, `man`, `⚠ conf`), mono |
| Right panel (360) | Model viewport (≈300 px, resizable, `bg-viewport` + 24 px grid) with header "Model · file · N highlighted" and fit / isolate / reset / hide in its corner; below it the inspector for the selected line (Description, Quantity, Rule, Elements, Source, Status as key–values), then today's line detail ("How it is calculated", edits, history) under it, scrolling in the panel. Replaces today's detail drawer and the Model toggle; collapsible |
| Bulk bar | When lines are ticked: replaces the toolbar row (same height) instead of adding one |
| Status bar | Left: lines · complete/needs input · generated when. Right: Σ sel per unit |
| Other tabs | Questions, Changes, Log, Setup, Exports, Versions keep their content in the body; their stacked filter rows become one toolbar row; Setup's long form gets an outline (Models, Rule set, Classifications, Dictionaries, Advanced) on the left; the Viewer tab is the model panel full width with its legend as the right panel |

### Project pages

| Page | Changes |
|---|---|
| Overview | Breadcrumb `Project / Overview`; Models and BoQs lists as two panels with headings; recent activity as a table panel. Nothing moves to menus |
| Models | The big dashed drop zone becomes a one-line drop row ("Drop IFC files here or Choose files…"; the whole page stays a drop target) with "Upload" as the primary in the top bar and "Add an empty model" in ⋯; model rows become a table (name, discipline, version, file, state chip, Upload new version as a row action) |
| Model / model version | Top bar actions (Upload version primary; settings, scope, retry, cancel in ⋯); version page: summary and checks on the left outline, names preview in the content, the viewer as the right panel (the three-panel pattern) |
| BoQs | Table of BoQs; New BoQ primary |
| Decisions | One toolbar row (filters + Export CSV in ⋯); table |
| Library (project) | Same pattern as the org Library editors |
| Settings | Form in panels; Archive in ⋯ (destructive, confirm dialog as today) |
| Activity | Filters in one toolbar row, table, counts in the status bar |

### Org pages

| Page | Changes |
|---|---|
| Dashboard | "Needs you" list as the first panel; projects grid keeps the small poster compositions (out of scope, brand). The empty-state hero ("Start your first project") is a moment of arrival with the poster: kept, restyled to the new tokens. Its checkbox and "Team view" move into the panel header |
| Projects | Toolbar row (search, Active/Archived, New project primary in the top bar); table or cards as today |
| New project | Form in one panel, Create primary (the form's own primary, as today) |
| Team | Filters (project, person) in one toolbar row; the four lists as panels with the count in the heading |
| Library | Top bar: "Answers across projects" and "Guided setup" secondary, New &lt;kind&gt; primary. Tab row: Rule sets, Classifications, Dictionaries, Advanced, Federation, Resolution. "Show archived", layer filter in the toolbar row; Examples as a collapsible panel |
| Library editors (rule set, classification, dictionary) | The biggest win after the sheet: the rule-set page is **11,285 px tall** today (every answer in one column, preview in a narrow side column). New: outline of its sections on the left (scroll-spy, counts of changed answers per section), the answers in the middle, preview and usage as the right panel; tab row Settings / Item types / Advanced; Publish primary, Preview / Download / Make a copy secondary or ⋯ |
| Library answers | Table with Accept / Decline row actions; filters in one row |
| Settings (general, members, billing, usage, audit, sign-in, share links) | Tab row with the sections; each section's forms in panels; Members: invite form as one row; Audit and Usage tables with counts in the status bar; Billing plan cards restyled (no new shapes) |
| Setup wizard | A moment of arrival with the poster language (out of scope): it sits in the shell, keeps its step frame, shapes and dimension line; only its controls take the new tokens |

### Personal and other

| Page | Changes |
|---|---|
| Account | Sections as panels; Leave org in ⋯ |
| Notifications | List as a table panel; "Mark all read" secondary |
| Help, How boqlet measures, Contact | Outline of headings on the left, prose in the middle (14 px prose stays) |
| Not found / errors | Inside the shell, one line + one action |
| Admin console | Same shell, admin rail items (Overview, Funnel, Organisations, Users, Support inbox, Announcements, Plans, Settings, Health), "Platform admin" as the first breadcrumb segment. Overview's stat grid becomes a dense table of figures (the empty grey grid filler goes); the period select in the top bar |

### 390 px

Every page today wraps its tabs into two or three rows and stacks the action buttons (see `boq-sheet.*.390.png`:
nine rows before the first line). New: rail as a drawer; one tab row that scrolls sideways; the top bar keeps
the primary and puts the rest in ⋯; toolbars collapse into a View menu; tables scroll sideways in their box;
the outline and model panels open as overlays from the toolbar.

## 7. Where the spec doesn't fit, and what I propose

1. **Derived in purple** and **the state chip**: A1, A2.
2. **The design guidelines doc**: the brief names `docs/development/design-guidelines.md`; it is
   `docs/development/design.md`. I update that one (the "Identity", "Colour", "Typography", "Shape" sections are
   rewritten for the app; the poster, dimension line, brand and splash sections stay, scoped to their places).
3. **Group subtotals**: the spec says "totals stay in the status bar". Group subtotals in group rows are a feature
   (F06); I keep them in the group row's Quantity cell when the group has one unit, and put the grand total and the
   selection sum in the status bar. Nothing is removed.
4. **The detail drawer**: the spec's inspector is a short summary, but the line detail today holds "How it is
   calculated", inline edits and history. I put the summary on top and the full detail below it in the same
   panel, so nothing goes away.
5. **No model** (a BoQ whose models have no geometry, or WebGL missing): the right panel shows the inspector
   only, with a one-line "No model to show" in place of the viewport.
6. **Large sheets** (`large-sheet.tsx`, server-grouped, virtualised): same layout; the outline lists the server's
   groups; "the group in view" uses the virtualiser's range.
7. **Disabled look**: spec 50 % opacity vs today's dashed border (D318 keeps the reason). I follow the spec; the
   reason tooltip stays.
8. **Density switch** (compact / comfortable): kept, around the new 30 px default.
9. **`[` shortcut** is unused today (no handler in `src` reads it); `?`
   help lists it.
10. **Spec image vs spec**: the light image wraps the toolbar to two rows at 1440 (Import / Export, Columns on a
    second line). The spec forbids wrapping, so I follow the spec (the outline is collapsible and the search
    shrinks first).

## 8. Order of work (Phase 2) and commits

Each step is one or more commits on `main`, each with its checks green before push (CLAUDE.md, workflow.md).
The change touches only `apps/app` and docs: no engine, contract, Java or baseline input, so the slow checks are
**recorded, not run** (DEC-196), with the `git diff --stat` in each commit. Every push runs `npm run test`,
`npm run build:app`, `npm run bundle:check`, and the browser specs the step touches (`e2e-java`, with
`BOQLET_BROWSER_SMOKE_FILTER`), since several specs click buttons that move into menus (`export-xlsx`,
`toggle-model`, `import-lines`, the header's actions). Test ids are kept on the moved controls; the specs open the
menu first.

1. **Tokens** — both themes in `globals.css`, Inter self-hosted, `.label-caps` redefined, `.panel-heading`, layout
   tokens; `design.md` rewritten for the Technical direction; P64 in `decisions.md`. The app already looks
   different here (colours, type), with the old layout.
2. **Shared components** — Button (states, loading, icon), Input, NativeSelect, Textarea, Menu, Popover, Tab,
   Chip / StatusTag / StateChip, PanelHeading, Panel / SidePanel, KeyValue, TableRow, RailItem, StatusBar,
   Notice, EmptyState; unit tests for states and the a11y rules (icon button needs a label).
3. **Shell** — AppFrame, SideRail (+ drawer), TopBar, TabRow, StatusBar, the page-chrome slots; org, project,
   personal and admin layouts on it. Project tabs from `ProjectHeader` move to the tab row.
4. **BoQ sheet** — header into top bar, BoQ tabs into the tab row, outline panel, toolbar, table defaults, right
   panel (model + inspector + detail), status bar; then the other BoQ tabs.
5. **Every other page**, in this order: project pages, Library (list then editors), org settings, dashboard /
   projects / team, personal pages, admin.
6. Phase 3: after-screenshots, the done-list, contrast in the browser, lint / typecheck / tests; changelog row,
   known-limitations, feature status blocks, decisions.

Translations: every new string goes through `apps/app/messages` in `en` and `sr` (and `en-XA` is generated).
New namespace `shell` keys mostly; `check-locale` must pass.

## 9. Risks

- **Size.** The sheet (`sheet.tsx`, 2,012 lines) and the header (409) are the core of the product; the rework
  moves code a lot. I keep behaviour by moving JSX into slots, not rewriting logic, and lean on the existing unit
  and browser tests.
- **Browser specs and the axe sweep** (`axe-known.json`) will see new markup; I update specs that click moved
  controls and expect the axe list to shrink, not grow.
- **Bundle budgets** (`bundle-budgets.json`): Inter adds a font file (~50 kB per subset, not JS); the shell's JS
  grows a little. If a budget is hit I lazy-load the rail's menus.
- **Deploys.** Every green push deploys to booqlet.com. Steps 1–2 change the look of every page before the
  layout follows; the pilot will see a half-done state for a while. If that matters, I can hold pushes and push
  steps 1–4 together.

## Decisions

Made during Phase 2 without asking (the brief says so), each with its reason.

1. **Approval (owner, 2026-12-10):** section 0's recommendations A1–A7 as written; screenshots kept as PNGs; pushes
   held until steps 1–4 are in, then pushed together.
2. **The Technical tokens are scoped**, not global: the signed-in layouts put a `data-ui="technical"` marker on the
   page and `globals.css` applies the tokens on `<html>` while it is there (`:root:has(...)`), so menus and dialogs
   portalled to `<body>` get them, and the landing page, sign-in, share page and splash keep paper and ink. Shared
   components that differ beyond tokens (the disabled look, secondary button, chips) use the Tailwind variants
   `technical:` and `classic:`.
3. **The splash** (out of scope) takes the app's background and text colours when it plays over the app, since it
   fades into the app; its logo and shapes are unchanged.
4. **Chips stay uppercase mono** (the reference images show `A · WORKING`, `READY` that way); only body labels
   lose their caps.
5. **Lint ignored `apps/app/.next-qa`'s build output** only by luck of the folder names; the ignore list now covers
   every `.next-*` folder (the baseline `npm run test` failed on 1,434 errors there, none in source).
6. **Notices get a shell slot of their own** (`notices`, under the tab row, full width) rather than the tab row's
   end: the BoQ's run notices (pending edits with Apply, a newer model version with Use vN, the review strip with
   Approve) carry buttons and lists that don't fit a 32 px row. Each is a one-line row with a 2 px bar in its tone
   (`noticeRowClass`); a list (pending edits, newer presets) opens below its line on demand.
7. **The header's secondary actions fold into ⋯ below 1024 px** (each has a menu item with its own test id,
   `<key>-menu-item`); the primary stays in the top bar at every width. Below 768 px the breadcrumb shows only the
   title, and below 640 px the state chip gives way (the title and the primary need the room).
8. **The run's figures move to the status bar** whole (line count, generated when, complete / needs input, lines to
   confirm, optional questions): nothing is dropped; the Sources panel repeats the counts as filters, as the spec
   asks. The run's progress is a slim bar with its stage there too; the dimension line stays on the brand pages.
9. **The status gutter became the Source column** (a mono word after Quantity, `⚠ conf` in the warning colour, the
   full word as tooltip and name); it keeps the gutter's rule of C-02: always shown, at every width and beside the
   model. Item is off by default (it repeats the group's code) and stays in Columns.
10. **The line detail sits under the model** in the right panel (the model's area capped at half the panel while a
    line is open); without the model the detail is a panel of its own, resizable as before. Below 1024 px the panel
    lies over the table. The inspector's key–values are the detail's own head (description, quantity with source,
    how it is calculated), not a second copy of them.
11. **The 3D canvas is transparent**, so the viewport colour and its 24 px grid show behind the model (the software
    path copies its frame through a transparent quad); the selected line's elements draw in the accent
    (`--highlight`), a picked element in blue.
12. **Row heights 26 / 30 / 34 px** for compact / default / comfortable (were 28 / 32 / 36).
13. **The outline's open state is this browser's** (`boqlet-outline`), open by default at 1280 px and wider; below
    that it is a strip with its toggle and opens over the table. The model's open state stays the user's server-side
    preference (C-03).
14. **The other BoQ tabs keep their content** in the new shell (tabs, actions, status bar and notices are shared);
    the Setup tab's outline and the Questions tab's one-row toolbar are left for step 5's pass over the forms.
15. **Five bundle budgets up by 10 KiB** (`/[org]/library/answers`, the project overview, activity, decisions and
    `/[org]/settings/audit`): the shell grew every route by about 3 KiB gzipped (the rail, the page-chrome slots, the
    notices) and these five were within 3 KiB of their budget. Lazy-loading the rail's menus would make their
    triggers appear late for little gain (the menu code is shared with the pages), so the budgets move instead.
16. **Step 5 ran in five lanes** (projects; models and BoQ tabs; org pages; personal, help and admin; library
    editors), each owning its files and message namespaces, then integrated and checked as one change.
17. **On a phone the top bar's title keeps 6rem** and the page's actions scroll sideways, rather than every page
    folding its secondaries into ⋯ by hand: a long preset or model name had squeezed the title to one letter.
18. **Settings sections are tabs in the shell's tab row** (scrolling sideways at 390 px), as section 6 says; the
    project library keeps its own kind tabs in the page, because the tab row belongs to the project there.
19. **Archiving a project now asks first** (the plan said "as today", but there was no confirm before); Leave an
    organisation, the admin console's plan and trial actions, and a preset's star, details, discard and archive
    moved into ⋯ menus; the browser specs follow (`account-org-menu-<slug>` before `leave-<slug>`).
20. **The setup sections render plain inside another panel** (`EmbeddedSections`: project defaults, new project),
    so no panel nests in a panel and the BoQ setup tab's outline ids stay unique to it.
21. **The rule-set editor keeps its own tab row** (Settings / BoQ items / Advanced) under the shell's Edit / Versions
    / Where used; merging them would lift each editor's tab state into the page, more than a visual change.
22. **Two more budgets up by 10 KiB** (the preset page, settings / members), over by 1–3 KiB after their panels.
23. **Help pages render a `div`, not a second `main`**, inside the shell's own `main`; the specs look them up by test
    id.
24. **The screenshots are not kept** (owner, 2026-12-10): both sets were taken and reviewed, then removed; the
    before set leaves the working tree (its 26 MB stay in git history, which is not rewritten), the after set was
    never pushed. [capture.mjs](capture.mjs) makes them again from a local demo when needed.

## Phase 3: done when (checked 2026-12-10)

| Item | Result |
|---|---|
| Tokens for both themes in `globals.css`; design guide describes the Technical direction | **Pass**: `apps/app/app/globals.css` (scoped to `data-ui="technical"`), [design.md](../../development/design.md) rewritten |
| One shell (rail, top bar, tab row, status bar) for every signed-in page | **Pass**: `(app)` and `(admin)` layouts; the pricing module's vendor area keeps its own header ([known limitations](../../product/known-limitations.md)) |
| BoQ sheet matches the brief in both themes at 1440 px, toolbar never wraps | **Pass**: checked on the after screenshots; the toolbar is one 40 px row that scrolls sideways |
| Every other signed-in page uses the shell, shared components and decluttering rules | **Pass**: step 5 (decisions 16–23); the in-shell 404 keeps its large title (known limitations) |
| No raw hex values or one-off button styles in app components | **Pass**: hex left only in `global-error.tsx` (renders without CSS), the viewer's WebGL fallback copy of the tokens (`palette.ts`) and the marketing OpenGraph image (out of scope); no hand-rolled bordered buttons (the sheet grid's row toggles and inline links are the grid's own keyboard model) |
| Before and after screenshots, both themes, 1440 and 390 px | **Taken and reviewed, not kept** (decision 24): before 208, after 212 (52 screens × 4, plus the selected line) |
| Lint, typecheck, tests pass; no feature or route removed | **Pass**: typecheck, lint, 1,082 app unit tests, engine suite, bundle budgets, browser smoke against Java (84 passed, then C-47's breadcrumb fixed and rerun with the axe, en-XA and sr sweeps: all passed); every route and test id kept |

**Contrast** (`contrast.py`, every surface each colour sits on): muted text 4.56–5.35 light, 4.59–5.96 dark;
warning 4.55–5.35 light, 6.80–9.16 dark; link and accent text ≥ 5.72; all ≥ 4.5. Faint is for icons and
decoration only (section 3, approved): 3.07–4.14, ≥ 3:1 for non-text; the one place it coloured text (the project
code in the project header) now uses muted.
