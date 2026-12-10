# Marketing restyle: landing and signed-out pages in the new brand — audit and plan

Phase 1 of the owner's brief (2026-12-10): restyle the public landing page and every signed-out screen to the
new brand (the Technical direction, [P64](../technical-direction.md), and the "Turn" logo, [P65](../../brand/logo/README.md)),
in **one fixed look** that never follows a theme. Visual only: copy, section order and sections stay.
Status: **approved by the owner on 2026-12-10 with the recommendations of section 0; built and verified** (§11).

## 0. What needs your answer before Phase 2

Each row has a recommendation; approving the plan approves the recommendations unless you say otherwise.

| # | Question | Recommendation |
|---|---|---|
| Q1 | **Muted text fails on the grey surface.** The brief's muted `#71717A` is 4.83:1 on `#FFFFFF` but **4.47:1 on `#F6F6F7`**, just under 4.5:1. | Use **`#6A6A73`** as the one muted value (4.96:1 on `#F6F6F7`, 5.4:1 on white). It is the value the app's light theme already uses for the same reason (P64, A-series). Visually indistinguishable. |
| Q2 | **White on the dark band's accent fails.** `#FFFFFF` on `#8F75FF` is 3.41:1. | In the dark band `#8F75FF` is used only for **marks** (the selected row's bar, the result line, the active tick): 5.2:1 on `#18181A`, 4.8:1 on `#1F1F22`, never as a button fill. The band has no button; the page's actions stay on the light surfaces, in `#6D4AFF` with white (5.15:1). |
| Q3 | **Input borders.** The brief's border `#E4E4E7` is 1.27:1 on white, too faint for an empty input (WCAG 1.4.11 needs 3:1). | Inputs keep the app's 3:1 input border (`#8E8E96`, 3.25:1 on white), as P64's A3 settled for the app. Cards, dividers and buttons use `#E4E4E7`. |
| Q4 | **The auth poster's tagline disappears.** A centred single card leaves no place for the poster's three strings (`auth.split.label`, `title`, `measure`: "IFC → BOQ · BILLS OF QUANTITIES FROM THE MODEL", "Quantities you can check.", "267.16 m²"). This is the only content that goes, and it goes because the brief's layout has no poster. | Drop them, and delete the three message keys in every language. The card stays quiet. *Alternative:* the tagline as one muted line under the wordmark. |
| Q5 | **Which pages count as signed-out.** The brief names landing, sign-in, sign-up, reset, invite and verification, "and any other signed-out screens". | **In scope** (theme-locked, restyled): `/`, `/sign-in`, `/sign-up` (request, sent, set-password), `/reset-password`, `/invite/[token]`, `/session-conflict`, `/sso/callback`, `/privacy`, `/terms`, and the public error boundary on those routes. **Public share page `/s/[token]`**: theme-locked and its header restyled (wordmark, no colour block), because its readers are signed out. The sheet below it is already the shared sheet table and follows the light tokens. **Out of scope:** the sign-in splash, onboarding, the setup wizard and the empty dashboard. They are signed-in moments that still use the poster language; they are listed in §7 as the next pass. **The root 404** is shared by signed-in and signed-out visitors, so it keeps following the theme. |
| Q6 | **Inter Tight.** The brief says drop it unless there's a strong case. | **Drop it from these pages**: Inter 700 with −0.025 em tracking carries the display sizes well. The package stays for now, because onboarding, the wizard and the empty dashboard (out of scope) still use `.display`. It goes when they are restyled. |
| Q7 | **Screenshots in git.** P64's decision 24 was "taken and reviewed, not kept". This brief asks for `before/` and `after/` folders. | Keep them on disk for review, but **don't commit the PNGs** (about 18 MB for both sets), as in decision 24: add `docs/design/marketing/before/` and `after/` to `.gitignore`. `capture.mjs` (committed) recreates them. Say so if you want them committed. |

These become decision **P66** (the signed-out pages: one fixed light look, Inter; amends P43, P58, P59 and P60
for the public pages) and **DEC-392+** for the smaller calls made in Phase 2.

## 1. Screenshots (before)

Taken by [capture.mjs](capture.mjs) from the local stack (`npm run local:demo`), signed out, in a fresh browser
per condition, with reduced motion so every animation shows its final state. There are 17 screens × 2 widths
(1440, 390) × 3 conditions: **os-light** (OS light, no saved theme), **os-dark** (OS dark), **app-dark** (OS
light, the app's toggle saved as dark). The files are in [before/](before/), named `<screen>.<condition>.<width>.png`.

Screens: `landing`, `sign-in`, `sign-in-error` (wrong password, inline error), `sign-in-email-invalid`,
`sign-up`, `sign-up-sent`, `set-password` (a real sign-up link from MailHog), `set-password-stale` (a link that
matches nothing), `reset-password`, `reset-sent`, `invite-invalid`, `session-conflict`, `sso-callback`,
`share-invalid`, `privacy`, `terms`, `not-found`.

All 102 were taken (17 × 2 × 3). How, for the record:
- The shots come from a fresh `next dev` on :3200 against the shared local backend (`APP=http://localhost:3200
  ORIGIN=http://localhost:3000`). The `next dev` already on :3000, started hours earlier by another session, had
  gone stale after the P65 logo files were removed: it answered `/sign-in` with a 500 ("Objects are not valid as a
  React child"). A fresh server renders the same code cleanly, so this is not a product bug.
- `set-password` uses a link from `npm run local:user -- marketing-shots@example.test` (public sign-up is closed
  locally, so no mail arrives).
- `sign-up-sent.app-dark.390` and `reset-sent.app-dark.390` show the form's inline error ("The request came from
  another site…") instead of the sent message, from the second-port setup. They still show the error style
  the restyle has to cover.

**What they prove:** the pages switch today. **os-dark** and **app-dark** both render every page in ink and paper
dark (`.dark` from next-themes, `defaultTheme="system"`). The auth poster is dark in all three, scoped `.dark`.

Not captured: a valid invitation and a valid share link. Both need a signed-in admin to create them, and the
other session's demo data is not mine to change. Both reuse the same layout as their captured invalid state.
Phase 3 creates one of each on a throwaway account.

## 2. Tokens: a fixed `marketing` set

One block in `apps/app/app/globals.css`, applied when the page carries `data-ui="marketing"` (the same pattern as
`data-ui="technical"`). It sets the shared names (`--background`, `--foreground`, `--action`, `--input`, …), so the
app's own `Button`, `Input`, `Checkbox`, `Link` and toasts render right without per-component overrides. It is
also published as `--mk-*` aliases for the landing page's own CSS. No hex values in components.

| Token | Value | Shared name it sets | Use |
|---|---|---|---|
| `--mk-bg` | `#FFFFFF` | `--card`, `--popover`, `--control`, `--panel` | Landing page, auth card, inputs |
| `--mk-bg-subtle` | `#F6F6F7` | `--background` (auth), `--muted`, `--hover` | Auth backdrop, alternate landing bands, title block |
| `--mk-border` | `#E4E4E7` | `--border`, `--divider` | Card edges, hairlines, table rules |
| `--mk-input` | `#8E8E96` | `--input`, `--border-strong` | Input boundaries (3:1, Q3) |
| `--mk-text` | `#18181B` | `--foreground`, `--foreground-strong` | Text, the rail, ink lines |
| `--mk-muted` | `#6A6A73` | `--muted-foreground` | Secondary text, mono labels (Q1) |
| `--mk-accent` | `#6D4AFF` | `--action`, `--ring`, `--brand`, `--selection-bar` | Primary buttons, focus, the logo's "boq", the active tick |
| `--mk-accent-hover` | `#5B3FD6` | `--action-hover`, `--link` | Hover; link text (6.2:1) |
| `--mk-accent-tint` | `#EFEAFF` | `--selection` | (rare) selected states |
| `--mk-error` | `#C62423` | `--destructive`, `--status-error` | Inline errors only, always with words (5.3:1 on `#F6F6F7`) |
| Dark band | `#18181A` / `#1F1F22` surfaces, `#2E2E32` border, `#D4D4D8` text, `#FFFFFF` strong, `#95959C` muted, `#8F75FF` accent marks, `#2F2A45` tint, `#C7B8FF` accent text, `#7FB4FF` derived, `#F0A85A` to confirm | the same shared names, re-set inside `.mk-dark` | The showcase band only |

Also fixed in the block: `color-scheme: light`, `--control-height: 40px`, `--ui-text: 14px`, `--ui-font: Inter`,
`--radius: 3px`, no shadows (`--shadow-*` none, except menus). The old `--data-blue/orange/yellow/red` and paper and
ink tokens are **not read** by any marketing component afterwards. They stay in `:root` for the onboarding and
wizard posters (Q5) and the 3D data colours.

Contrast, all measured: text `#18181B` 16.4:1 on `#F6F6F7`; muted `#6A6A73` 4.96:1; link `#5B3FD6` 6.2:1; white on
accent 5.15:1; dark band text `#D4D4D8` 12.0:1, muted `#95959C` 5.5:1 on `#1F1F22`, `#C7B8FF` 9.2:1, derived
`#7FB4FF` 7.7:1, to confirm `#F0A85A` 8.2:1, accent mark `#8F75FF` 4.8:1.

## 3. Locking the theme

The theme lives in `next-themes` (`components/theme-provider.tsx`, `defaultTheme="system"`, key `boqlet-theme`). The
lock has two layers, so neither a stored theme nor the OS can get through:

1. **The provider forces light on these routes.** `ThemeProvider` reads `usePathname()` and passes
   `forcedTheme="light"` when the path is a signed-out route. The list lives in one module,
   `lib/signed-out-routes.ts`, which is unit-tested. next-themes writes the forced theme in its pre-paint
   script, so there is no flash. It ignores `prefers-color-scheme` and **does not overwrite the saved choice**.
   On the way into the app (`/app`, `/[org]…`) the forced theme lifts and the user's saved or system theme applies
   as today. This works on client navigation too, because the provider re-renders with the path, not the server
   layout.
2. **The tokens can't be darkened.** The marketing block is `:root:has([data-ui="marketing"])`, which outranks
   `.dark`, and it sets `color-scheme: light`. Even if `.dark` reached `<html>` (a cached script, an extension), the
   page and its portals (toasts, menus) keep the fixed palette. There are no `dark:` variants in marketing components.

**Theme toggle:** no signed-out page has one today (`ThemeSwitch` is only in the app shell, the admin shell and the
vendor area), so none needs removing. A test asserts none renders on these routes.

## 4. Type, logo, shape

- **Inter** for headings and body: headings 600–700, −0.02 to −0.025 em. The h1 is `clamp(40px, 5.4vw, 64px)`
  at 700; h2 is 32–44 at 650; h3 is 18 at 600; body is 16/1.6 on the landing page and 14 px on auth.
- **JetBrains Mono** for eyebrow labels (12 px, uppercase, 0.06 em, muted), rail station numbers, step numbers,
  codes, quantities, units and the dimension line's annotations. Body copy is no longer mono anywhere.
- **Logo:** `Wordmark` in the landing header (24 px), the footer and above the auth card (28 px). The landing hero
  keeps `<Logo state="unfold">`, which already plays once per load and is static with reduced motion (P65). Its
  `--brand` is `#6D4AFF` from the marketing block. Nothing else on these pages moves the logo.
- **Corners** are 3 px everywhere, with no shadows. Buttons and inputs are 40 px.

## 5. Page by page

### Landing (`/`), section by section

| Section | Today | After |
|---|---|---|
| Page | Paper `#F2EDE3`, 24 px grid, all mono | White `#FFFFFF`, no grid; Inter |
| Header | Wordmark, two anchors, outline "Sign in" | The same three, in Inter 14; "Sign in" is the shared secondary button at 40 px |
| Rail (running dimension) | 2 px ink line down the left, slashed ticks, mono station numbers | **1 px** ink line (`--mk-text` at full strength on the rail, `--mk-border` for the faint parts), 9 px slashed ticks, mono 11 px station numbers in muted. **The section in view gets a purple tick and an ink number**: an IntersectionObserver in `LandingMotion`, one active at a time, `aria-hidden` as today. With reduced motion the colour still moves (state, not motion) but nothing draws. |
| Hero | Eyebrow, unfold logo, h1, lead, 2 buttons; **right: the Bauhaus poster** (blue square, yellow quarter circle, red circle, orange and ink bars) with two dimension lines | Left column unchanged except type. **The poster is replaced by a line drawing**: a slab outline in 1 px ink on white (an L-shaped floor plate with one opening, in the style of a tender drawing), measured by the same two dimension lines with the same two labels (`hero.area`, `hero.elements`). Mono annotations; the area line draws after the logo unfolds. Decorative and `aria-hidden`, as now. No colour fills. |
| What it is | 4 items, a 2 px ink bar above each | The same 4 items; a 1 px `--mk-border` rule above each, with a 24 px ink segment at its start (the tick) |
| How it works | 4 steps with **blue square, orange circle, yellow quarter circle, red triangle** icons; a chain dimension over them | **Shapes removed.** Each step leads with its mono number ("01"), already in the copy as `how.step`. The chain dimension stays in 1 px ink with ticks at each step. |
| How it is calculated | Sample sheet on a paper card; yellow and orange tags; breakdown beside it | **The dark band**: see §6 |
| General notes | Ink top rule, numbered list | The same; Inter body, mono numbers, `--mk-border` row rules, a 1 px ink top rule |
| Access | Title, `AccessAction`, the rail turning into the purple line under the action | The same; the closing line stays purple (it is the action), 2 px → 1.5 px to match the hairline rail; the label in mono |
| Footer (title block) | Ink-ruled cells, mono uppercase, wordmark | Kept as a drawing's title block (it is the dimension-drawing idea, not Bauhaus): `--mk-border` cell rules on `--mk-bg-subtle`, mono labels in muted, values in Inter |

### Auth pages (sign-in, sign-up, set-password, reset, invite, session conflict, SSO callback)

`AuthSplit` becomes `AuthCard`: the page on `#F6F6F7`, the wordmark centred above a single white card (max
400 px, 1 px `--mk-border`, 3 px corners, 32 px padding, no shadow), and the footer links (Terms, Privacy, support)
centred below it. The forms inside don't change. They already use the shared `Input`, `Button`, `Checkbox` and
inline `role="alert"` errors, so they pick up the 40 px controls and the palette from the tokens. The primary button
stays left-aligned beside its secondary actions (§10, decision 1). **Removed:** `AuthPoster` (the dark half with the four shapes, the large logo, the
tagline and its dimension line) and the four small shapes beside the wordmark below `lg`. At 390 px the card fills
the width with 16 px margins; the wordmark stays above it.

### Legal pages (`/privacy`, `/terms`)

Today they are bare `<main>` with a display title and mono text. After: the wordmark header from the landing page,
the content on white at 72 ch, Inter body, and an Inter h1 at 700. No other change.

### Share page header (`/s/[token]`, Q5)

The colour block goes. The wordmark, project and BoQ title are in Inter 700. The sheet below is unchanged; it takes
the light tokens.

### Public error boundary

`(public)/error.tsx` renders inside the marketing surface, so it takes the tokens. No layout change.

## 6. The dark showcase band

"How it is calculated" becomes a full-bleed band in the app's dark tokens (`.mk-dark` scope, §2), so the
product shows itself the way people use it. The copy is unchanged: label, title, the five sample rows, the
breakdown (gross, openings, rounded), the result, the formula and the footnote.

**A faithful static rebuild, not a screenshot.** A screenshot goes stale with every UI change, blurs on 2× and
3× screens, can't be translated, and hides the table from screen readers. The rebuild uses the Technical
sheet's real geometry: a 32 px tab row, 30 px rows, mono 11.5 px codes and quantities, sentence-case column
heads, the **Source column as words** (derived in `#7FB4FF`, ⚠ to confirm in `#F0A85A`, measured plain), the
selected row in accent tint with a 2 px `#8F75FF` bar, and on the right the inspector panel (label left in muted,
value right in mono) with the purple result dimension line. Inside a frame on `#1F1F22` panels over the `#18181A`
band, with 1 px `#2E2E32` dividers. It stays a real `<table>`, in a named, focusable region that scrolls sideways
at 390 px (as today). The inspector drops below the table on narrow screens.

The rail crosses the band as a 1 px `#3A3A3E` line with its tick and number in the band's muted. Its active tick is
`#8F75FF`.

Data colours inside the band (`#7FB4FF`, `#F0A85A`) are the app's status colours, not the retired Bauhaus hues.
Each always comes with its word.

## 7. What happens to each old element

| Element | Where | Fate |
|---|---|---|
| Hero poster (blue square, yellow quarter, red circle, orange and ink bars) | landing hero | **Retired**; replaced by the ink line drawing (§5) |
| Step shapes (square, circle, quarter, triangle) | How it works | **Retired**; mono step numbers |
| Yellow "derived" / orange "to confirm" tags | sample sheet | Replaced by the app's Source words in the dark band |
| `AuthPoster` (shapes, large wordmark, tagline, dimension line) | auth pages ≥ lg | **Retired**, strings deleted (Q4) |
| The four small shapes beside the wordmark | auth pages < lg | **Retired** |
| Share page colour block | `/s/[token]` | **Retired** |
| 24 px paper grid | landing, auth poster | **Retired** on these pages |
| Paper `#F2EDE3`, ink `#151515`, purple `#6D3CE0` | `:root` (all public pages) | No longer read on these pages. Kept in `:root` for the out-of-scope signed-in posters |
| Inter Tight (`.display`) | titles | Not used on these pages (Q6) |
| Mono for all text, uppercase labels | public pages | Mono only for labels, numbers and codes |
| Running dimension (rail, ticks, chain dimension, closing purple line, title-block footer) | landing | **Kept**, restyled (§5) |
| `DimensionRule` | hero, sheet result | Kept; marketing pages pass a 1 px weight |
| **Still on the poster language after this:** the sign-in splash, onboarding, setup wizard, empty dashboard, `poster.tsx`, `splash-composition.ts` | signed-in | Out of scope (Q5); the next pass |

## 8. Build steps (Phase 2), each its own commit on `main`

1. Tokens and the lock: the marketing block in `globals.css`, `signed-out-routes.ts`, `forcedTheme` in
   `ThemeProvider`, `data-ui="marketing"` on the public and marketing layouts. Unit tests for the route list and
   the forced theme.
2. Auth: `AuthCard` replaces `AuthSplit`; the poster strings are deleted (Q4) in every language.
3. Landing: type, header, rail, the active tick (scroll-spy), sections, footer. The hero drawing replaces the
   poster. The step shapes go.
4. The dark showcase band.
5. Legal pages and the share header.
6. Docs: `design.md` ("Two looks" becomes the app plus the fixed marketing look; typography; poster language;
   dimension line), decision P66 and DEC rows, known limitations, changelog.

Checks per commit: typecheck, lint (no literal strings), the app's unit tests, the landing and auth e2e specs
that touch what changed. One full `npm run test` before each push (memory: check economy).

## 9. Verify (Phase 3)

- `node docs/design/marketing/capture.mjs after`. The script compares the three conditions per screen and
  width **pixel for pixel** and reports any difference, instead of relying on eyes alone.
- A grep over the marketing components and CSS for `data-blue|data-orange|data-yellow|data-red|--paper|--ink|
  poster|Inter Tight|font-display|dark:`, which must find nothing.
- Contrast measured in the browser on every text node of every screen, against its actual background
  (the dark band included), using the rework's `contrast.py` approach. Each must be at least 4.5:1, or 3:1 for
  large text.
- `npm run test`; the e2e specs for landing and sign-in; reduced-motion run (the unfold shows the wordmark, no
  draw).

## 10. Decisions made in Phase 2

1. **Submit buttons stay left-aligned, not full-width.** Several forms put the submit beside a secondary action
   (Cancel, the takeover question's two answers, the join form's sign-out), so a stretched button would break those
   rows; left-aligned is also the app's convention.
2. **The marketing marker turns on the `technical:` variants** (menus, the disabled look, table rows): the
   signed-out pages use the Technical components' looks. `classic:` (the paper look) now applies only where
   neither marker is on the page: the root 404 and the splash.
3. **The screenshot folders are git-ignored** (Q7); `capture.mjs` recreates them (DEC-395).
4. **Section 03 is a static rebuild** of the sheet and inspector (DEC-393); the Source cell's "to confirm" mark is
   the app's `TriangleAlert` icon, not a literal ⚠ (the no-literal-strings lint).
5. **"You are here" on the rail**: the section crossing a thin band 40 % down the viewport gets `data-active`
   (an IntersectionObserver in `LandingMotion`); its tick turns 2 px purple and its number ink. It runs with reduced
   motion too, since it is a colour, not a movement.
6. **The hero drawing** is an L-shaped floor plate of twelve bays (matching "12 elements"), 1.5 px ink outline on
   `#F6F6F7`, `#E4E4E7` bay lines, two 1 px dimension lines with mono measurements; it draws after the logo unfolds.
7. **Legal pages** get the landing header's wordmark; the share page keeps its layout minus the colour block.

## 11. Verification (Phase 3)

| Check | Result |
|---|---|
| After screenshots, 17 screens × 1440 / 390 × OS light, OS dark, app dark (102) | **Taken**; `capture.mjs` compares them byte for byte: **identical across all three conditions** for every screen and width |
| Theme lock in the browser (OS dark + saved dark) | `/`, `/sign-in`, `/privacy`: no `.dark`, `color-scheme: light`, white page, no theme switch; the saved `dark` is kept and `/help` (an app route) applies it. Now also an e2e test in `landing.spec.ts` |
| Old palette, poster components, old logo | None in the signed-out components and CSS (`data-blue/orange/yellow/red`, `--paper`, `--ink`, `Poster`, `font-display`, `dark:`, `AuthSplit`, the old wordmark files) |
| Text contrast, every text node, both widths, both OS schemes | **All ≥ 4.5:1** (3:1 large); lowest 4.59:1 on the landing page; the dark band included |
| `npm run test` (typecheck, lint, app unit tests, engine tests incl. Duplex) | **Pass**: 209 files / 1089 app tests, 1077 engine tests |

Not reachable locally: the sign-up "sent" state (public sign-up is closed in the local stack, so the page shows
"Sign-up isn't open yet") and the reset "sent" state (the second dev server's origin is refused, so the form shows
its inline error). Both are the same card with one paragraph.

**Refinements (done, P67)**
- Done: the share page's "link no longer available" state has the legal pages' header (`PublicHeader`).
- Done: the sign-in splash, onboarding, the setup wizard and the empty dashboard are in the new brand; Inter Tight and
  the `classic:`/`technical:` variants are gone (P67). The project cards keep their compositions.
- Done: the hero's bay lines use `--border-strong`, legible at 300 px.
- Done: an e2e test in the browser smoke compares the three conditions pixel for pixel (DEC-397).
