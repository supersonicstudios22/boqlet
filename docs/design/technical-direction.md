Boqlet UI direction: Technical (dark + light) — build brief

Last updated Dec 9, 2026

Goal and scope

The signed-in Boqlet app moves to the Technical direction: a calm, panel-based workspace in the spirit of CAD and BIM tools, available in a dark theme and a light theme. The aim is a screen that a quantity surveyor can work in all day, with dense data, little noise and every number traceable to the model.

The visual reference is two images next to this file: reference/technical-dark.png (dark theme, rail collapsed) and reference/technical-light.png (light theme, rail expanded). This brief is the written spec. Where the images and this brief disagree, this brief wins.

In scope: the app shell (side rail, top bar, tabs, status bar) and every signed-in page. The BoQ sheet is the reference screen and is built first.
Out of scope: the public landing page, the logo and its animation, and the poster and dimension-line language. They keep the current brand identity.
Not changing: features, data, routes and behaviour. This is a visual and layout rework only. Nothing a user can do today goes away; some of it moves into menus.
Themes: both themes ship together and follow the existing theme toggle. Both must be complete; neither is a recolour afterthought.

The main changes compared with the current app:

A collapsible icon rail replaces the fixed 260 px sidebar.
Fewer stacked header rows: the BoQ title moves into the top bar breadcrumb, and the project tabs, BoQ tabs and toolbar each get one compact row.
Each fact appears once per screen. Status counts live in the outline panel and status bar, not in three places.
Inter for interface text, JetBrains Mono for codes, quantities and units.
A three-panel layout on data screens: outline on the left, content in the middle, model and inspector on the right.
App shell

The shell is a full-height side rail plus a content column of fixed-height bars, with only the page body scrolling. One tab row is visible at a time.

Region Size Holds
Side rail 52 px collapsed, 232 px expanded, full height Logo, org switcher, main nav, Help, theme toggle, account, collapse toggle
Top bar 40 px Breadcrumb, version chip, search (Ctrl+K), notifications, the page's primary actions
Tab row 32 px Tabs of the object you are in, plus one short notice on the right if needed
Page body fills the rest, scrolls Panels: outline, content, model and inspector
Status bar 24 px Counts and totals for the current view and selection
Side rail
A slim icon rail, like the sidebar in tools such as Figma or VS Code, with an expanded state. Collapsed it shows icons only; expanded it shows icons and labels.
Top to bottom: logo (the bq mark collapsed, the full wordmark expanded), org switcher (initials collapsed, name and ⇕ expanded), Dashboard, Projects, Library, Team, Settings. Pinned to the bottom: Help, theme toggle, account avatar and the collapse toggle.
Active item: accent tint background plus a 2 px accent bar on the left edge. Icons are 16 px stroke icons with 34 px hit areas (44 px on touch).
Collapsed items show a tooltip with the label on hover and focus.
Collapsed by default. The user's choice is remembered per browser. The [ key toggles it when focus is not in a text field.
Expanding pushes the content; it does not overlay. Animate width over 150 ms, and not at all with prefers-reduced-motion.
Below 768 px the rail is hidden and a menu button in the top bar opens it as an overlay drawer.
Top bar
Breadcrumb on the left: org / project / section / object, for example Pilot Test Duplex / BoQs / Duplex quantities. The last segment is the page h1, set in the same 12–13 px size as the rest of the bar.
The object's state chip (A · Working) sits right after the title.
Right side: search, notifications, then the page's actions. At most one filled (primary) button; the rest are secondary or go into a ⋯ menu.
Tab row
Project pages show the project tabs (Overview, Models, BoQs, Decisions, Library, Activity, Settings). Inside a BoQ the row shows the BoQ tabs instead (Sheet, Questions, Viewer, Changes, Log, Setup, Exports, Versions). The breadcrumb takes the user back up. This removes the stacked double tab row of the current BoQ page.
Active tab: page background with a 2 px accent line on top. Counts sit inside the tab label (Questions 2).
A notice that needs attention (3 library presets outdated · Review) goes at the right end of this row in the warning colour, one line, never as its own block above the content.
Status bar
Neutral panel colour, mono 11.5 px. Left: counts for the view (41 lines · complete · generated 2 weeks ago). Right: the selection sum (Σ sel 129.69 m²), mixed units are listed per unit, never added together.
Accent colour is not used as the bar's fill; only the selection sum uses accent text.
Decluttering rules

Most pages are fine; clutter shows up where many small facts and actions pile into stacked rows. Apply these rules to every page, and fix the BoQ sheet as listed below.

Each fact once per screen. If a count or status is in the outline panel or status bar, it is not repeated in the header.
One primary button per view. Everything else is secondary, icon-only with a tooltip, or in a ⋯ menu.
At most about 7 visible controls in a toolbar. Rarely used actions go into grouped menus (Import / Export, View).
One row per job. Navigation, page actions, view controls and content each get one row; nothing wraps into a second row at 1440 px.
Secondary information moves to the sides: outline and source counts on the left, details of the selected item in the inspector on the right.
Columns that repeat the group header are hidden by default and stay available in Columns.
Notices are one line, in the tab row or as a dismissible row, never a block that pushes content down.
Quiet labels. No uppercase with letter-spacing on body labels; reserve uppercase for panel headings only.
BoQ sheet: current vs new
Current New
Project title + project tabs, then BoQ title + meta + actions, then a notice, then BoQ tabs: four stacked rows before the toolbar Breadcrumb with BoQ title and actions in the 40 px top bar; one 32 px tab row with the BoQ tabs
3 lines to confirm appears in the header, in the stats line and as row flags Counts live in the outline's Sources panel and the status bar; row flags stay
2 optional questions link in the header Count in the Questions tab label, and a link in the Sources panel
Library preset notice as its own row with an orange rule One line at the right end of the tab row
Ten toolbar buttons: Group by, Filters, search, Undo, Add line, Import lines, Excel, Model, Columns Group, Filter, search on the left; Undo (icon), + Line, Import / Export menu, Columns on the right. The Model toggle becomes a control on the model panel itself
ITEM column repeats the group code on every row Hidden by default
Save version, Generate again, Share, ⋯ as four bordered buttons Save version filled; Generate again and Share secondary; ⋯ for the rest
Fixed 260 px sidebar 52 px rail, expandable
BoQ sheet reference layout

The BoQ sheet body is three panels side by side: outline (240 px), table (fills), model and inspector (360 px). Both side panels can be collapsed, and the table takes the space.

Outline panel (left)
Heading: Outline · ACME cost codes (the active grouping).
One row per group: code in mono, name, line count. Clicking scrolls the table to that group; the group in view is highlighted with the accent tint.
Below it a Sources panel: Measured 33, Derived 5, Manual 0, To confirm 3 (warning colour), Optional questions 2 (link). Each row is a filter: clicking it filters the table to that set.
Table (middle)
Compact toolbar row (see Decluttering), then the table.
Columns by default: No. (mono, muted), Description, Unit (mono), Quantity (mono, right-aligned, strong), Source (mono, coloured by type). Item, Rule and others are available in Columns.
Rows 30 px; group rows the same height on the panel colour, bold, with the code in mono. Row dividers 1 px; no zebra striping.
Selected row: accent tint plus a 2 px accent bar on the left edge. The selection drives the model highlight and the inspector.
Lines to confirm: the Source cell shows ⚠ conf in the warning colour. Keep the drag handle and checkbox from today, shown on row hover and when anything is selected.
Header and group rows stick while scrolling; totals stay in the status bar.
Model and inspector (right)
Model viewport on top (about 300 px tall, resizable), on the viewport colour with a 24 px grid. Its header shows the file name and N highlighted. View controls (fit, isolate, reset, hide) sit as small icon buttons in the viewport corner.
Elements of the selected line are drawn in the accent colour at about 35 % fill with an accent outline.
Inspector below for the selected line: Description, Quantity with unit, Rule, Elements (for example IfcSlab × 3), Source, Status. Label left in muted text, value right; values in mono where they are codes or numbers.
This panel replaces the separate Model toggle button in today's toolbar.
Tokens

All colours come from tokens in globals.css, one set per theme; components never use raw hex values. Map these onto the existing token names where they exist and add the rest. The accent should be the app's existing purple token, tuned per theme to the values below.

Colour
Token Dark Light Used for
bg-app #18181A #F6F6F7 Page background, active tab
bg-panel #1F1F22 #FFFFFF Rail, top bar, side panels, group rows
bg-tabbar #1F1F22 #F4F4F5 Tab row
bg-control #2A2A2D #FFFFFF Buttons, inputs
bg-viewport #141416 #FAFAFA 3D model background
grid-line #232328 #ECECEF Viewport grid
border #2E2E32 #E4E4E7 Panel and bar dividers
border-strong #3A3A3E #D4D4D8 Control borders
divider #26262A #EFEFF1 Table row lines
text #D4D4D8 #27272A Body text
text-strong #FFFFFF #18181B Titles, quantities, active tab
text-muted #8E8E96 #71717A Labels, codes, secondary text
text-faint #6E6E76 #A1A1AA Icons at rest, placeholders
accent #7A5CF0 #6D4AFF Primary button, active marks, model highlight
accent-tint #2F2A45 #EFEAFF Selected row, active rail item, state chip
accent-text #C7B8FF #5B3FD6 Links, accent text on tint
warning #F0A85A #B45309 To confirm, outdated presets
source-measured #7FB4FF #2563EB Source cell: measured
source-derived #C7B8FF #5B3FD6 Source cell: derived
source-manual #8E8E96 #71717A Source cell: manual

Keep the existing brand rules: purple means act or you are here, and no green anywhere. Every text and background pair must reach 4.5:1 contrast; check the muted and faint shades against both panel colours.

Type
Inter for all interface text. JetBrains Mono for codes (A.01.1, B.02), quantities, units, chips and the status bar. Inter Tight stays for the landing page and brand only.
Sizes: 12 px base for tables, toolbars and panels; 13 px for the top bar title; 11 px uppercase with 0.06 em tracking for panel headings only; 11.5 px mono in tables and the status bar. Weights 400, 500 and 600.
Quantities use tabular figures and are right-aligned.
Spacing, radius, size
4 px spacing grid. Panel padding 12 px horizontal.
Control height 26 px; top bar 40 px; tab row 32 px; table row 30 px; status bar 24 px.
Radius 3 px on controls and chips, in line with the current 2–3 px rule. Panels have no radius.
No shadows inside the app shell; depth comes from the panel and background colours. Menus and popovers may use one soft shadow.
Components and states

Build or restyle these shared components first, then use them everywhere; no page should hand-roll its own variant.

Component Spec
Button, primary Accent fill, white text, 26 px, 600 weight. One per view
Button, secondary bg-control, border-strong, text colour
Button, icon 26 × 26 px, 16 px stroke icon, tooltip and aria-label required
Input / search bg-control, border-strong, 26 px; focus ring 2 px accent
Menu / popover bg-panel, border, 3 px radius, one soft shadow, 28 px items
Tab 32 px row; active = bg-app with 2 px accent top line; count inside the label
Chip Mono 11 px, 3 px radius. State chip (A · Working) on accent-tint with accent-text
Panel heading 11 px uppercase, text-muted, 0.06 em tracking, 8 × 12 px padding, bottom border
Key–value row Label muted left, value right, divider below; mono for codes and numbers
Table row 30 px, divider below; hover = slight tint; selected = accent-tint + 2 px left accent bar
Rail item Icon 16 px in a 34 px square; label when expanded; active = accent-tint + left bar
Status bar 24 px, bg-panel, mono 11.5 px, text-muted; selection sum right-aligned

States every interactive component needs: rest, hover, focus-visible (2 px accent ring), active or selected, disabled (50 % opacity, no pointer), and loading where it fetches. Empty states are one line of muted text plus one action, inside the panel they belong to.

Accessibility, responsiveness and done criteria
Accessibility
Text contrast 4.5:1 in both themes, including muted labels and the warning colour on panels. Source colours are never the only signal: the Source cell always carries its word.
Every control is a real button, a or input, reachable by Tab, with a visible focus ring. Icon-only buttons have aria-label and a tooltip.
The rail, panels and table are landmarks (nav, aside, main). The collapse toggles expose aria-expanded.
Respect prefers-reduced-motion: no width animations, no model auto-rotation.
Responsiveness
Width Layout
≥ 1280 px Rail + outline + table + model panel
1024–1279 px Outline collapses to a toggle; model panel stays
768–1023 px Model panel becomes a toggled overlay on the right; table full width
< 768 px Rail becomes a drawer; toolbars wrap into a menu; table scrolls sideways in its own box
Done when
[ ] Tokens for both themes are in globals.css, and the design guidelines doc is updated to describe the Technical direction.
[ ] The shell (rail, top bar, tab row, status bar) is shared by every signed-in page.
[ ] The BoQ sheet matches this brief in both themes at 1440 px, with no toolbar wrapping.
[ ] Every other signed-in page uses the shell, the shared components and the decluttering rules.
[ ] No raw hex values or one-off button styles remain in app components.
[ ] Before and after screenshots of each page in both themes at 1440 px and 390 px are saved in the repo.
[ ] Lint, type check and existing tests pass; no feature or route was removed.
