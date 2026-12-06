# QA results · UI · UI, accessibility and cross-cutting

Agent: wave 2, 2026-12-06. Stack: main at 0be8ff1b, production app build, local Docker backend.

## Scenario results

| Scenario | Title | Result | Evidence | Bugs | Notes |
|---|---|---|---|---|---|
| QA-S-189 | Every screen: axe, console, network | fail | `scripts/QA-S-189-190-screens.mjs` (per browser 6/14; the 8 failing checks are QA-S-190's layout checks, the known 401/404 noise, the local CSP artifact and UI-15); `evidence/QA-S-189-{chromium,firefox,webkit}.json`; `screenshots/QA-S-189-*-1440.png` | UI-15 | 69 screens (public, owner, viewer, admin; every BoQ tab, a saved version, in review, confirmed, needs input, the share page, all admin pages) × 3 browsers. **axe: no serious or critical violation anywhere** (WCAG 2.0–2.2 A/AA; only moderate `heading-order`, `landmark-unique` seen on the sheet). Console: ORG-1 (401 `/sessions/current` on public pages), AUTH-4 (`ApiError` on the not-found page), 404 `/invitations/not-a-token` on a bad invite link (expected), UI-15 (WebKit). No 5xx, no failed request. CSP: see QA-S-196 |
| QA-S-190 | Responsive layouts at phone, tablet and desktop widths | fail | `scripts/QA-S-189-190-screens.mjs` (390/820/1440 in each browser); `screenshots/QA-S-190-*.png` | UI-4, UI-5, UI-6, UI-7, UI-8 | Widths 390×844, 820×1180, 1440×900 (the area notes' set). 820 and 1440: no overflow on any screen. 1440: BoQ header overlap "3 optional questions" under "Confirm BoQ" on every BoQ tab of a *complete* run in all 3 browsers = SHEET-12/RUN-8 (cited, not re-reported). The dashboard, projects, models, sheet, share page and the shell fit at 390 (G-042/G-102/G-103 hold). nfr.md targets ≥ 1280 px (read-only views ≥ 768), so phone findings are low |
| QA-S-191 | Keyboard use | fail | `scripts/QA-S-191-keyboard.mjs` (91/102) | UI-1, UI-2, UI-3 | Pass: "Skip to content" → "Skip to the sheet" focuses the grid; arrows move the line; Left/Right the active cell; Enter and F2 edit; Escape cancels (value unchanged) and returns focus to the grid; Tab leaves the grid in one stop; Ctrl+K opens the palette with focus in its input, finds commands, Escape returns focus to the grid; Column widths dialog reachable and usable from the keyboard (width changed), Escape returns focus to Columns; share page: lines are Tab stops with a ring, Enter opens the detail with focus in it, the close button returns focus to the line. WebKit (as Safari) doesn't Tab to links by default, so its skip links were focused directly. One WebKit run had the palette focus check flaky (passed on the earlier run) |
| QA-S-192 | Screen states: loading, empty, error, not found, read-only | fail | `scripts/QA-S-192-states.mjs` (118/133); `evidence/QA-S-192-states.json`; `screenshots/QA-S-192-*.png` | UI-10, UI-11, UI-12 | Loading: skeletons, no page spinner on 10 of 12 screens (UI-11 for the 2). Empty (an empty Team org and project): projects, dashboard, models, BoQs, decisions, answers, notifications, share links, team all name the next step. Error (500 via `page.route`): projects, BoQs, library, notifications, members show a message with a reference and a Retry that recovers, 3 browsers; the sheet doesn't (UI-10). Not found: project, BoQ, model, model version, preset, org: the not-found page, 3 browsers; a bad share token shows the share page's own "This link is no longer available" (correct). Read-only: archived project, confirmed BoQ, viewer's BoQ and lists: no write controls, no editable cells. A saved version still shows Generate again / Submit for review / Confirm BoQ = VER-2 (cited) |
| QA-S-193 | Languages: Serbian, the pseudo-locale, no literal strings | pass | `scripts/QA-S-193-languages.mjs` (416/438, see Notes); `evidence/QA-S-193-languages.json`; `screenshots/QA-S-193-*.png` | — | 25 core screens in en, en-XA (1440 + 390) and sr (1440 + 390) in Chromium, sr at 1440 in Firefox and WebKit: no message keys, no MISSING_MESSAGE, `<html lang>` right, no overflow at 1440 in any locale. The account language saved with `PATCH /me` (en-XA accepted by the API; the cookie applies it in the production build, E-39). en-XA's unmarked strings were reviewed by hand: all data (project, model, BoQ, preset and seed names, notes, the engine's question options) or the English relative time ("4 hours ago", formats follow the base locale). sr's strings equal to English are Serbian words ("Model", "Format", "Status", "1 element", "0 min") or "Excel". The failing checks are those two heuristics, UI-4/UI-5 again in sr at 390, and en-XA at 390 (the pseudo-locale's unbreakable `~~~~` padding, not a real-language problem) |
| QA-S-194 | Theme, titles, breadcrumbs, tooltips | fail | `scripts/QA-S-194-theme-titles.mjs` (16/26); `evidence/QA-S-194-theme-titles.json`; `screenshots/QA-S-194-viewer-*.png` | UI-9, UI-13, UI-14 | Pass in 3 browsers: Dark/Light/System, dark kept after reload, System follows `prefers-color-scheme`; the viewer is right after a reload. Breadcrumbs on the library preset page. Disabled actions without a described reason are state controls whose reason is evident (Undo with nothing to undo, Move up/down at the ends, viewer Isolate/Hide with no selection, "Create project" before a name, "Save note" before a change) — noted, not reported |
| QA-S-195 | The landing page | pass | `scripts/QA-S-195-landing.mjs` (39/39); `screenshots/QA-S-195-{closed,open,nojs}.png` | — | 3 browsers: closed "accounts are made by invitation" + Sign in; open "Create an account" a moment after load; without JavaScript the closed wording and every heading visible; signed in through the form `/` goes to the org; a hint cookie without a session doesn't loop. Facts (267.16 m², 12 elements) match `landing.json`; no file counts. ORG-1's 401 seen (cited). `publicSignUp` restored to false |
| QA-S-196 | Content-Security-Policy reports | pass | `scripts/QA-S-196-csp.mjs` (31/31); `evidence/QA-S-196-*.json` | — | Report-only header with a fresh nonce, `strict-dynamic`, `report-uri /csp-report`, no `unsafe-eval`; `frame-ancestors 'none'` enforced. `/csp-report` answers 204 to a report, a Reporting-API batch, non-JSON, empty and 70 KB bodies; logged as `csp.violation` with the share token masked (`/s/***`), at most 60 a minute. See Notes for the log server and the storage origin |
| QA-S-197 | The API proxy route | pass | `scripts/QA-S-197-api-proxy.mjs` (17/17); `evidence/QA-S-197-paths.json` | — | `/api/v1/me` forwarded with the cookie (200; 401 without); sign-in through the proxy sets `boqlet_session` `HttpOnly; SameSite=Lax; Path=/api/v1`, host-only; foreign, `null` and missing Origin on a write: 403 `invalid_origin`; `/api/v2/me`, `/api/me`, `/api/v1`, encoded dot segments, `/actuator/health`: 404; `/api/v1/no-such-endpoint`: the API's JSON 404; no `X-Powered-By` |
| QA-S-198 | Module areas and unknown areas | fail | `scripts/QA-S-198-areas.mjs` (71/73) | UI-15 | Without the module: `/areas/vendor`, `/areas/unknown`, `/areas/vendor/invite/x`, `/vendor`, `/{org}/settings/pricing`, `/{org}/settings/unknown` are the not-found page for member and owner in 3 browsers; `GET /me` lists no pricing org. The 2 fails are UI-15 in WebKit. **The with-module half is blocked**: PRC not executed in this run (the owner's decision, 2026-12-06) |
| QA-S-215 | Search and sharing metadata | pass | `scripts/QA-S-215-metadata.mjs` (59/59); `evidence/QA-S-215-*.json`; `screenshots/QA-S-215-*.png` | — | robots.txt allows `/$`, `/opengraph-image`, icons, `/privacy`, `/terms`, `/_next/static/`, disallows `/`; the image (at `/opengraph-image-pwu6ef`, a prefix match of the robots rule) is a 1200×630 PNG; the landing `<head>`: absolute title, description, `index, follow`, Open Graph and Twitter cards, JSON-LD, in 3 browsers; no Duplex/Excel/file counts in the copy; signed-in pages carry no index, canonical or cards. See Notes on the origin |
| QA-S-216 | The sign-in splash | pass | `scripts/QA-S-216-splash.mjs` (93/93); `evidence/QA-S-216-splash.json`; `screenshots/QA-S-216-*.png` | — | 3 sign-ins per browser × 3 browsers: 4–6 shapes, one in every quarter, clear of the logo and of each other, at most one dimension line, a different layout each time; ends by itself (< 8 s) on the org; with reduced motion no animation and the app at once; no splash on a reload; the poster's logo is still (its shapes rise, the logo doesn't move). The 409 of the takeover question is AUTH-1 (cited) |

## Bugs

### UI-1 · Modal dialogs don't trap focus: Tab from the last control leaves the dialog for the page behind it
- **Severity:** medium
- **Role:** every role (keyboard and screen-reader users)
- **Scenario:** QA-S-191
- **Related gap:** —
- **Steps to reproduce:** 1. Open a BoQ's sheet. 2. Press Ctrl+K (the command palette), or Columns › Column widths…. 3. Press Tab repeatedly.
- **Script:** `docs/review/qa/scripts/QA-S-191-keyboard.mjs` (the checks that fail: "Tab stays inside the palette", "Tab stays inside the dialog")
- **Expected:** focus cycles inside the open dialog (screens.md, TF-158…172, E-34: dialogs trap focus and return it).
- **Actual:** after the dialog's last control (the palette's input; the column-widths dialog's Close button) focus moves to a Base UI focus-guard `<span data-base-ui-focus-guard>` outside the popup, then to `<body>`, then to the page behind the modal: "Skip to content", "Skip to the sheet", the wordmark, the org switcher, then back into the dialog. Shift+Tab from the first field also lands on a guard. Chromium and Firefox for both dialogs; WebKit for the palette. Escape still closes and focus returns correctly (that part passes).
- **Evidence:** script output; a focus trace (Chromium, column widths): `column-width-quantity → Close → SPAN[data-base-ui-focus-guard] → BODY → A "Skip to content" → A skip-to-sheet → A wordmark → BUTTON org-switcher → column-width-positionNo`.
- **Suspected cause:** `apps/app/src/components/ui/dialog.tsx:53` (Base UI `Dialog.Popup` in a portal, `@base-ui/react` 1.9.0): the outer focus guards receive focus but don't send it back into the popup; the page outside is marked `aria-hidden`/`data-base-ui-inert` but stays tabbable.
- **Suggested fix:** check the dialog's `modal` setting and the guard handling in Base UI 1.9 (a known guard issue would be fixed by an upgrade); otherwise make the shell `inert` while a modal is open.
- **Regression test:** an e2e-java spec (`a11y-layout.spec.ts` or a new `keyboard.spec.ts`) that opens the palette and a dialog, presses Tab 15 times and asserts `document.activeElement` stays inside `[role=dialog]`.

### UI-2 · On the share page Escape doesn't close a line's detail (the app's sheet closes it)
- **Severity:** low
- **Role:** visitor (share link)
- **Scenario:** QA-S-191
- **Related gap:** —
- **Steps to reproduce:** 1. Open a share link with line detail. 2. Tab to a line's description button, press Enter: the detail opens and takes focus (TF-158, passes). 3. Press Escape.
- **Script:** `docs/review/qa/scripts/QA-S-191-keyboard.mjs` ("share page: Escape closes the detail (as on the app's sheet)")
- **Expected:** Escape closes the detail and returns focus to the line, as on the sheet (`sheet.tsx:1494`, the workspace shortcuts' "Esc closes").
- **Actual:** nothing happens; only the detail's close button closes it (it then returns focus to the line, which passes). All three browsers.
- **Evidence:** script output.
- **Suspected cause:** `apps/app/src/features/shares/public-share.tsx:73` `closeDetail` is wired to the close button only; no keydown handler for Escape.
- **Suggested fix:** an Escape handler on the detail (or the page) that calls `closeDetail`.
- **Regression test:** `apps/app/src/features/shares/public-share.test.tsx`: Escape closes `[data-testid=share-detail]` and focuses the line's button.

### UI-3 · WebKit: native selects show no focus ring when reached with Tab
- **Severity:** low
- **Role:** every role (keyboard, Safari)
- **Scenario:** QA-S-191
- **Related gap:** —
- **Steps to reproduce:** 1. In WebKit open Settings › Members (or the sheet's "Group by", the viewer's mode and storey selects). 2. Tab to the select.
- **Script:** `docs/review/qa/scripts/QA-S-191-keyboard.mjs` ("webkit: focus visible on every Tab stop")
- **Expected:** a visible focus ring on every Tab stop (TF-162).
- **Actual:** WebKit draws nothing (`outline: none`, `box-shadow: none` on the focused select); Chromium and Firefox show the 2 px ring. The selects named: `group-by`, `viewer-mode`, `viewer-storey`, `invite-role`.
- **Evidence:** `screenshots/QA-S-191-webkit-select-focus.png` vs `screenshots/QA-S-191-chromium-select-focus.png`.
- **Suspected cause:** `apps/app/src/components/native-select.tsx:9` styles the ring with `focus-visible:` only and `outline-none`; WebKit doesn't match `:focus-visible` on a `<select>` focused by keyboard here (Playwright's WebKit; confirm in Safari).
- **Suggested fix:** `focus:ring-2` (selects have no pointer-only focus to hide), or keep the native outline for selects.
- **Regression test:** a browser-smoke check in WebKit that a focused `select` has a non-`none` outline or box-shadow.

### UI-4 · The org settings tab strip doesn't wrap: every settings page is 77 px wider than a phone
- **Severity:** low
- **Role:** owner, admin
- **Scenario:** QA-S-190, QA-S-189
- **Related gap:** — (G-042/G-102/G-103 fixed the same kind of overflow elsewhere)
- **Steps to reproduce:** 1. Open `/{org}/settings/general` (any section) at 390 × 844.
- **Script:** `docs/review/qa/scripts/QA-S-189-190-screens.mjs` ("390px: no horizontal overflow", "no control cut off")
- **Expected:** no horizontal overflow of the chrome at phone width (C-56; the project header's tabs wrap).
- **Actual:** `scrollWidth` 467 at 390 px on all eight settings pages (+77 px; +86 px on Audit) in Chromium, Firefox and WebKit; "SIGN-IN" and "AUDIT" sit past the right edge, "SHARE LINKS" breaks over two lines.
- **Evidence:** `screenshots/QA-S-190-chromium-settings-general-390.png`; `evidence/QA-S-189-chromium.json`.
- **Suspected cause:** `apps/app/src/features/settings/settings-nav.tsx:26` `flex gap-6` without `flex-wrap` (the project header, `project-header.tsx:38`, has `flex-wrap gap-x-6 gap-y-2`).
- **Suggested fix:** the project header's classes.
- **Regression test:** extend the `@c12b` C-56 check in `e2e-java/a11y-layout.spec.ts` to Settings › General at 390 px.

### UI-5 · Activity lists overflow at phone width: fixed time and actor columns squeeze the action to ~40 px
- **Severity:** low
- **Role:** every project role; owner (audit)
- **Scenario:** QA-S-190
- **Related gap:** —
- **Steps to reproduce:** 1. Open a project overview (Recent activity), its Activity page, or an archived project, at 390 px.
- **Script:** `docs/review/qa/scripts/QA-S-189-190-screens.mjs` ("390px: no horizontal overflow")
- **Expected:** no horizontal overflow.
- **Actual:** project overview +344 px, project activity +86 px, archived project +47 px, Settings › Audit +86 px (all three browsers); the action text wraps one word per line ("Submitt/a/version") and a long export file name (`UI_Duplex_…_UI_Confirmed_Rev…`) runs off screen.
- **Evidence:** `screenshots/QA-S-190-chromium-project-overview-390.png`.
- **Suspected cause:** `apps/app/src/features/projects/activity-list.tsx:63` (`w-32 shrink-0` time) and `:67` (`w-40 shrink-0` actor) leave no room below ~500 px; the subject link (`:33`) has no `break-words`.
- **Suggested fix:** stack time and actor above the action below `sm`, and `[overflow-wrap:anywhere]` on the subject.
- **Regression test:** the C-56 layout check on a project overview with activity at 390 px.

### UI-6 · Notifications at phone width: a long file name runs under "Mark read", the heading breaks mid-word
- **Severity:** low
- **Role:** every role
- **Scenario:** QA-S-190
- **Related gap:** —
- **Steps to reproduce:** 1. Have an "export ready" notification (its text is the workbook's file name). 2. Open `/notifications` at 390 px.
- **Script:** `docs/review/qa/scripts/QA-S-189-190-screens.mjs` ("390px: no horizontal overflow": notifications +36 px)
- **Expected:** the text wraps inside its row; the action stays readable.
- **Actual:** `UI_Duplex_mxbl5w6220b9_UI_Confirmed_RevFinal_2026-12-06_run….xlsx is ready` is drawn over the "Mark read" link; the page is 36 px wider than the window; the heading reads "Notifica / tions".
- **Evidence:** `screenshots/QA-S-190-chromium-notifications-390.png`.
- **Suspected cause:** `apps/app/app/(app)/notifications/page.tsx:60` (the notification link has no `break-words`/`overflow-wrap:anywhere` inside its `min-w-0` column); `:41` the `h1` is `flex-1` in a wrapping row with the checkbox and button.
- **Suggested fix:** `[overflow-wrap:anywhere]` on the link; let the heading take its own line below `sm`.
- **Regression test:** a unit test of the notifications page with a 120-character unbroken name, or the C-56 check on `/notifications`.

### UI-7 · The platform admin console doesn't fit a phone: the side navigation never collapses
- **Severity:** low
- **Role:** platform admin
- **Scenario:** QA-S-190, QA-S-189
- **Related gap:** —
- **Steps to reproduce:** 1. As the platform admin open `/admin`, `/admin/orgs`, `/admin/orgs/{id}`, `/admin/plans/new`, `/admin/plans/team` or `/admin/settings` at 390 px.
- **Script:** `docs/review/qa/scripts/QA-S-189-190-screens.mjs`
- **Expected:** no horizontal overflow (or a stated desktop-only console; nfr.md targets ≥ 1280 px for the app, so this is low).
- **Actual:** the 208 px side nav stays; content is cut off: /admin +51, orgs +106, settings +170, plans/new +247, plan +247, org +252 px (all three browsers); "Override an entitlement", the plan form's fields, the subscription table are past the edge.
- **Evidence:** `screenshots/QA-S-190-chromium-admin-org-390.png`.
- **Suspected cause:** the admin layout (`apps/app/app/(admin)/layout.tsx` and its nav) has no narrow-screen variant, unlike the app shell's menu button (G-102).
- **Suggested fix:** reuse the app shell's collapsing nav, or say in known-limitations that the console is desktop-only.
- **Regression test:** the C-56 check on `/admin/orgs/{id}` at 390 px, if phones are in scope.

### UI-8 · Three more screens overflow at phone width (model page, new preset, the Questions tab of a run that needs input)
- **Severity:** low
- **Role:** owner, estimator
- **Scenario:** QA-S-190
- **Related gap:** — (RUN-8/SHEET-12 cover the BoQ header at 1440 px)
- **Steps to reproduce:** at 390 px open 1. a model (`/models/{id}`); 2. `/library/rule_set/new`; 3. a needs-input BoQ's Questions tab.
- **Script:** `docs/review/qa/scripts/QA-S-189-190-screens.mjs`
- **Expected:** no horizontal overflow.
- **Actual:** model +34 px ("Upload new version" past the edge); new preset +60 px ("Download empty template"); Questions +54 px (the header's "2 questions need an answer before this BoQ is co…" line doesn't wrap, and the candidate labels "Not a building material (display, marker…" run off). Same in the three browsers.
- **Evidence:** `screenshots/QA-S-190-chromium-boq-needs-input-questions-390.png`, `…-model-390.png`, `…-library-new-390.png`.
- **Suspected cause:** `whitespace-nowrap` buttons in non-wrapping rows; the header's needs-input line (`data-testid=needs-input`) is `nowrap`.
- **Suggested fix:** `flex-wrap` on those rows and wrapping text for the needs-input line.
- **Regression test:** the C-56 check on the three screens.

### UI-9 · The 3D viewer's background takes the previous theme after a theme switch (dark page, light viewer and the reverse)
- **Severity:** low
- **Role:** every role with the Viewer (also the share page's viewer)
- **Scenario:** QA-S-194
- **Related gap:** — (C-55 "the viewer follows the theme")
- **Steps to reproduce:** 1. Open a BoQ's Viewer tab in Dark. 2. Switch the theme to Light from the header. 3. Switch back to Dark.
- **Script:** `docs/review/qa/scripts/QA-S-194-theme-titles.mjs` ("the viewer's background follows a theme switch made on the viewer (C-55)", "a live switch to dark darkens the viewer")
- **Expected:** the viewer's clear colour follows the page at once.
- **Actual:** after Dark → Light the page is light and the viewer stays dark (mean luminance of a background patch 30 before and 30 after); after Light → Dark the viewer turns light (244) on a dark page. A reload shows the right colours (light after reload: >150, passes). Same in Chromium, Firefox and WebKit.
- **Evidence:** `screenshots/QA-S-194-viewer-light.png` (light page, dark viewer), `screenshots/QA-S-194-viewer-live-dark.png`; `evidence/QA-S-194-theme-titles.json`.
- **Suspected cause:** `apps/app/src/features/viewer/model-viewer.tsx:207-208` computes `viewerPalette()` (CSS custom properties read with `getComputedStyle`) in a `useMemo` on `resolvedTheme` during render; next-themes switches the `dark` class on `<html>` after that render, so the palette reads the old theme's tokens — one switch behind.
- **Suggested fix:** read the palette after the class has changed (in an effect, a `requestAnimationFrame`, or a `MutationObserver` on `<html class>`), then `setPalette`.
- **Regression test:** an e2e-java check: open the viewer in dark, switch to light, read the canvas' corner pixel (or `SceneView`'s clear colour through a test hook) and expect the light token.

### UI-10 · When the sheet's first lines request fails, the sheet shows "Loading lines…" for ever: no error, no retry
- **Severity:** medium
- **Role:** every project role
- **Scenario:** QA-S-192
- **Related gap:** —
- **Steps to reproduce:** 1. Make `GET /runs/{id}/lines?limit=1` answer 500 (QA: `page.route`; in the pilot any 5xx or a dropped connection, e.g. PRJ-6/RUN-9's stalls). 2. Open the BoQ's sheet.
- **Script:** `docs/review/qa/scripts/QA-S-192-states.mjs` ("error boq-sheet lines: a 500 shows an error message", "… with a retry")
- **Expected:** screens.md's error state: a message with Retry (the other screens tested do this: projects, BoQs, library, notifications, Settings › Members all show `inline-error` with a Retry that recovers).
- **Actual:** after three tries of `lines?limit=1` the sheet stays on "Loading lines…" (`aria-busy`) with nothing to do but reload. Chromium, Firefox, WebKit.
- **Evidence:** `screenshots/QA-S-192-error-sheet-lines.png`; requests seen: `/api/v1/runs/01a24a7e-347a-…/lines?limit=1` × 3.
- **Suspected cause:** `apps/app/src/features/boq-sheet/sheet.tsx:186`: `if (total.data === undefined) return <p …>{t("loading")}</p>` doesn't look at `total.isError` (the full lines query below it does, `:806`). `large-sheet.tsx:501` and `:599` have the same pattern for groups and pages.
- **Suggested fix:** `if (total.isError) return <InlineError error={total.error} onRetry={() => total.refetch()} />` before the loading line; the same in `LargeSheet`.
- **Regression test:** a unit test of `Sheet` with `useLineTotal` failing (vitest, `sheet.test.tsx` or `large-sheet-pending.test.tsx`): `inline-error` and its Retry are shown.

### UI-11 · Settings › Members and the account page draw no loading state; the account page says "Two-step sign-in: Off" until it knows
- **Severity:** low
- **Role:** every role (account); owner, admin (members)
- **Scenario:** QA-S-192
- **Related gap:** —
- **Steps to reproduce:** 1. Slow the API (QA: 3.5–6 s per call). 2. Open `/{org}/settings/members`, then `/account`.
- **Script:** `docs/review/qa/scripts/QA-S-192-states.mjs` ("loading settings-members: skeletons…", "loading account: skeletons…")
- **Expected:** skeletons while data loads (screens.md, TF-017).
- **Actual:** Members shows the empty table headers (NAME, EMAIL, ROLE…) and the "Teams" and "Invitations" sections empty, with no busy region; Account shows "Two-step sign-in — Off. Signing in needs only your password." and the "Turn on two-step sign-in" button (disabled) while `GET /me/mfa` is still loading, which is wrong for a person who has it on. If `/me/mfa` fails it stays "Off" with no error. The other ten screens tested show skeletons.
- **Evidence:** `screenshots/QA-S-192-loading-settings-members.png`, `screenshots/QA-S-192-loading-account.png`.
- **Suspected cause:** `apps/app/src/features/account/two-step.tsx:61-65`: `const on = status.data?.enabled === true` and the "off" text for `undefined`; no `status.isPending`/`isError` branch. The members tables render before their queries answer.
- **Suggested fix:** `LoadingLines` while `isPending`, `InlineError` on `isError`, in the two-step section and the members, teams and invitations tables.
- **Regression test:** vitest for `TwoStep`: pending query → no "Off" text, a busy region.

### UI-12 · Two kinds of bad URL don't show the not-found page: an unknown saved version opens the working version, a non-UUID id says "The request wasn't valid"
- **Severity:** low
- **Role:** every project role
- **Scenario:** QA-S-192
- **Related gap:** —
- **Steps to reproduce:** 1. Open `/{org}/projects/{p}/boqs/{b}?version=00000000-0000-7000-8000-000000000000`. 2. Open `/{org}/projects/not-a-uuid`.
- **Script:** `docs/review/qa/scripts/QA-S-192-states.mjs` ("not found saved-version", "not found bad-uuid")
- **Expected:** the not-found page, as for unknown project, BoQ, model, version, preset and org ids (those pass in all three browsers).
- **Actual:** 1. the working version's sheet, with no word that the requested version doesn't exist (someone following an old link reads the wrong numbers as the saved version). 2. "The request wasn't valid. Reload the page and try again." with a "Try again" that can't help (the API's 400 for a malformed UUID).
- **Evidence:** `evidence/QA-S-192-states.json` (`notfound-*`).
- **Suspected cause:** 1. the BoQ page's `?version=` handling (`app/(app)/[org]/projects/[projectId]/boqs/[boqId]/page.tsx`) falls back to the working revision when the id isn't among the BoQ's revisions; 2. the project page maps a 400 `invalid_request` to the generic error view rather than to not-found.
- **Suggested fix:** an unknown `version` (or `run`) shows the not-found view (or a notice "this version doesn't exist" with a link to the working version); treat a 400 on a path id like a 404.
- **Regression test:** the e2e `not-found` sweep (`e2e-java/sweep.spec.ts`) with these two URLs.

### UI-13 · Page titles: the sign-in, password reset, legal, onboarding and session pages are just "boqlet"; every admin page is "Platform admin · boqlet"
- **Severity:** low
- **Role:** visitor, every role, platform admin
- **Scenario:** QA-S-194 (also seen in QA-S-215)
- **Related gap:** — (C-47 "distinct titles on all pages", TF-167)
- **Steps to reproduce:** 1. Open `/sign-in`, `/reset-password`, `/terms`, `/privacy`, `/onboarding`; `/{org}/settings` (redirects to General). 2. As the platform admin open `/admin/orgs`, `/admin/users`, `/admin/plans/team`, `/admin/orgs/{id}`…
- **Script:** `docs/review/qa/scripts/QA-S-194-theme-titles.mjs` ("every page has a specific title", "different screens have different titles")
- **Expected:** a specific title per page (WCAG 2.4.2), as the app's other pages have ("General · Settings · QA UI Firm · boqlet", "UI Sheet · Questions · UI Duplex · boqlet", "Create your account · boqlet").
- **Actual:** "boqlet" on sign-in, reset-password, terms, privacy, onboarding, and on Settings › General when reached through `/{org}/settings` (the same page opened directly has its title); all twelve admin pages share "Platform admin · boqlet".
- **Evidence:** `evidence/QA-S-194-theme-titles.json` (`titles`).
- **Suspected cause:** no `usePageTitle` (or `metadata.title`) on the auth pages and onboarding; `apps/app/src/features/admin/admin-shell.tsx:25` sets only `usePageTitle(1, t("title"))` for every section; `/terms` and `/privacy` render `LegalPage`, which calls `usePageTitle(2, t(kind))` (`legal-documents.tsx:30`), yet the title stays "boqlet" 3 s after load (one `<title>` element): outside the `(app)` layout the root metadata's `<title>` wins over the effect's `document.title` (Next's metadata title is re-applied after the client effect). `/sign-up`, which exports `metadata.title`, is right ("Create your account · boqlet").
- **Suggested fix:** titles for those pages ("Sign in · boqlet", "Terms of use · boqlet", "Organisations · Platform admin · boqlet").
- **Regression test:** extend the title check of the e2e sweep to the auth, legal and admin routes.

### UI-14 · Two primary buttons on the Review tab ("Approve" and "Comment") and on project settings ("Save changes" and "Add")
- **Severity:** low
- **Role:** approver/lead (review); lead, owner (project settings)
- **Scenario:** QA-S-194
- **Related gap:** — (G-020 fixed the Models page; C-53)
- **Steps to reproduce:** 1. Open a BoQ in review, tab Review. 2. Open a project's Settings.
- **Script:** `docs/review/qa/scripts/QA-S-194-theme-titles.mjs` ("at most one primary button per screen (C-53)")
- **Expected:** one primary (the next step) per screen (P55, C-53).
- **Actual:** two `bg-action` buttons on each: Review "Approve" + "Comment"; project settings "Save changes" + "Add" (members).
- **Evidence:** `evidence/QA-S-194-theme-titles.json` (`primaries`).
- **Suspected cause:** `apps/app/src/features/versions/review-tab.tsx` (Comment) and the project settings' member form use the default `Button` variant.
- **Suggested fix:** `variant="outline"` for Comment and Add.
- **Regression test:** the e2e C-53 check (one `.bg-action` per screen) on both screens.

### UI-15 · WebKit logs unhandled "Fetch API cannot load …?_rsc=… due to access control checks" errors when leaving most app pages
- **Severity:** low
- **Role:** every signed-in role (Safari)
- **Scenario:** QA-S-189, QA-S-198
- **Related gap:** —
- **Steps to reproduce:** 1. In WebKit, signed in, open a page with the side navigation (dashboard, a project, settings). 2. Go to another URL (address bar or reload) while the page's link prefetches are in flight.
- **Script:** `docs/review/qa/scripts/QA-S-189-190-screens.mjs` ("webkit: no console error, page error or failed request"), `QA-S-198-areas.mjs`
- **Expected:** no page errors (Chromium and Firefox log none for the same steps).
- **Actual:** 1–5 `pageerror`s per screen on 30 of 69 screens: `Fetch API cannot load http://localhost:3000/{org}/projects?_rsc=… due to access control checks.` (also `/library`, `/team`, `/settings`, `/admin/orgs?stuckAt=…`), i.e. the RSC prefetches of the nav links, rejected on unload and not caught.
- **Evidence:** `evidence/QA-S-189-webkit.json` (`problems`).
- **Suspected cause:** Next's `<Link>` prefetch fetches aborted by a full navigation surface as unhandled rejections in WebKit; possibly the framework (Next 16) rather than app code.
- **Suggested fix:** check with the Next version in use; if the framework's, note it in known-limitations ("console noise in Safari"); otherwise `prefetch={false}` on the shell's nav links is not wanted (slower navigation), so prefer a framework upgrade.
- **Regression test:** none in the app; the browser smoke can ignore this one message in WebKit once documented.

## Notes

- **Data:** one seeded fixture, `docs/review/qa/scripts/QA-S-UI-fixture.mjs` (org "QA UI Firm" on Team: project "UI Duplex" with S05 and three BoQs — "UI Sheet" with a finished run, saved version A, a share link and a regenerated working version; "UI Review" in review with approval on; "UI Confirmed" confirmed — a project with an S01 BoQ that needs input, an archived project, a dictionary preset; owner, viewer, approver; the org "QA UI Empty" with its archived sample project; a platform admin of its own so the shared admin isn't taken over). Every script makes it unless `QA_UI_REUSE=1`, which reuses the last one (cookies kept in the OS temp folder, not the repository). The fixture took 31 s (the S05 parse was reused). The sample parse was cancelled on every org made.
- **Already reported, seen again (not re-reported):** SHEET-12/RUN-8 — on a *complete* run with optional questions the header's "3 optional questions" sits under "Confirm BoQ" at 1440 px on every BoQ tab, in Chromium, Firefox and WebKit; at 820 px it wraps and fits. VER-2 — a saved version shows Generate again, Submit for review, Confirm BoQ. ORG-1 — 401 `/sessions/current` on the landing, sign-in, invite and session-conflict pages, 3 browsers. AUTH-1 — 409 at the takeover question (splash and landing scripts). AUTH-4 — `ApiError: The resource was not found.` on the not-found page. PRJ-4 not seen (no long file name in the versions table here).
- **Not reported (judgement):** an unknown top-level URL (e.g. `/no-such-page`, or `/opengraph-image` without its hash) answers HTTP 200 and the client draws the not-found page (soft 404; the plan expects the not-found page, which it is; robots.txt disallows them). `/sign-in` and app pages carry no `noindex`; robots.txt disallows everything but the public pages, which keeps them from being crawled. The en-XA overflow at 390 px comes from the pseudo-locale's unbreakable `~~~~` padding.
- **Local-setup artifacts:** the QA app server has no `BOQLET_APP_URL`, so the sitemap is empty and robots.txt names no sitemap (as `robotsFile`/`sitemapFile` intend without an origin) and Next falls back to `http://localhost:3000` for `og:image`; and no `BOQLET_STORAGE_ORIGIN`, so the production build's report-only CSP allows `https:` storage only and the viewer's geometry (redirected to `http://localhost:8333`) is reported as a `connect-src` violation on the sheet, viewer, saved version, confirmed BoQ and share page (Firefox and WebKit also print it to the console). Neither applies to the pilot (https storage, origin set).
- **QA-S-196's log check** couldn't read the QA app's own stdout (started by the orchestrator), so the script starts a second `next start` of the same `.next-qa` build on port 3107 (stdout to a temp file) and stops it at the end; :3000 was never touched.
- **QA-S-192 count:** the run before the last two script corrections was 115/133 (the extra fails were the share token's own not-found wording, accepted now, and the read-only "says why" check, now limited to labelled controls); the final run is 118/133: its 15 fails are UI-10 (6), UI-12 (6), UI-11 (2) and VER-2 (1).
- **QA-S-193** ends `FAIL` (416/438) although the scenario passes: the failing checks are two text heuristics that flag data (reviewed by hand, listed in the evidence), UI-4/UI-5 again in Serbian at 390 px, and en-XA at 390 px.
- **QA-S-189 per browser:** 69 screens × 3 widths each; Chromium ~25 min, Firefox ~25 min, WebKit ~35 min while other agents ran. axe-core 4.x injected per page (`node_modules/axe-core/axe.min.js`), tags wcag2a/aa, 21a/aa, 22aa; serious and critical only — none. A Chromium spot check with every impact found only moderate `heading-order` and `landmark-unique` on the sheet and `color-contrast` "needs review".
- **Settings changed and restored:** `publicSignUp` (QA-S-195) set false/true and put back to false. The approver's account language set to en-XA and sr and put back to en (QA-S-193); the fixture approver was made an org admin of "QA UI Firm" for the settings screens. Theme choices live in each test browser's storage only.
- **Overlap probe:** Settings › Members flags a hidden "Also add to projects" checkbox (inside a closed `<details>`) as overlapping the Members heading at every width — a false positive of the probe, not a defect.
