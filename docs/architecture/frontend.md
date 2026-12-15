# Frontend architecture

The product frontend lives in `apps/app`. It is a **UI only**: no business logic, no quantity
computation (BR-01), no direct engine access. It talks to the Java backend through the client
generated from `packages/api/openapi.yaml` (`@ifc-boq/api`).

## Stack

| Concern | Choice | Notes |
|---|---|---|
| Framework | **Next.js (App Router)**, React 19, TypeScript strict | Next.js **16.4.6**, React **19.3.1** (pinned in FE-001). `output: "standalone"` for containers |
| Data fetching | **TanStack Query v5** + `openapi-fetch` client generated with `openapi-typescript` | Server state lives only in the query cache |
| Realtime | SSE via `@microsoft/fetch-event-source` (sends auth headers) | One connection per tab, in the app layout |
| Tables | **TanStack Table v8 + TanStack Virtual** | BoQ sheet, comparison, decisions, audit |
| Forms | plain React state and controlled inputs (no form library) | Server validation is the authority |
| URL state | Next's `useSearchParams` (no `nuqs`) | Tabs (`?tab=`), selected line (`?line=`) |
| Client state | React state and context (no Zustand) | |
| i18n | **next-intl** (ICU) | `messages/{en,sr}/*.json`, pseudo-locale `en-XA` ([below](#i18n)) |
| Styling | **shadcn/ui** from preset `b38miVKzY` (Tailwind CSS 4 + Base UI primitives, components kept in the repo), tokens from [design](../development/design.md); fonts Inter (interface and the signed-out pages), JetBrains Mono (data, labels) and Inter Tight (display in onboarding and the wizard), self-hosted via `@fontsource-variable/*` | **Decided (P23, P43, P64, P66)** |
| 3D | three.js over the engine's `geometry.glb` (`src/features/viewer`) | Lazy-loaded chunk |
| Decimals | no decimal library: the API sends money as decimal strings, the pricing module formats them (`src/modules/pricing/money.ts`) | |
| Tests | Vitest + Testing Library (unit); Playwright browser tests against Java (`e2e-java`, `npm run e2e:java -w @ifc-boq/app`) | [testing](../testing/README.md) |
| Lint | ESLint (next, typescript; no literal UI strings, [i18n](#i18n)). No Prettier | |
| Errors and monitoring | no error tracking (Sentry not set up, needs an account) | |

### Pinned versions

Set in FE-001; change them deliberately and update this table.

| Package | Version | Where |
|---|---|---|
| `next` | 16.4.6 | `apps/app` |
| `react`, `react-dom` | 19.3.1 | `apps/app` |
| `tailwindcss`, `@tailwindcss/postcss` | 4.3.5 | `apps/app` |
| `@base-ui/react` | 1.9.0 | `apps/app` (shadcn/ui style `base-mira`, preset `b38miVKzY`) |
| `shadcn` | 4.23.1 | `apps/app` (only for `shadcn/tailwind.css`; components are added with `npm run ui:add -w @ifc-boq/app -- <name>`, see below) |
| `class-variance-authority`, `clsx`, `tailwind-merge`, `tw-animate-css`, `lucide-react` | 0.7.1, ^2.1.1, 3.7.3, 1.4.0, 1.85.0 | `apps/app` |
| `openapi-typescript` | 7.13.0 | product root (`npm run api:gen`) |
| `openapi-fetch` | 0.17.0 | `packages/api`, `packages/pricing-api` |
| `@redocly/cli` | 2.86.0 | product root (`npm run api:lint`) |
| `next-intl` | 4.16.2 | `apps/app` (no locale in the URL; the cookie `boqlet-locale` carries the user's language) |
| `@tanstack/react-query` | 5.108.4 | `apps/app` |
| `@tanstack/react-table`, `@tanstack/react-virtual` | 8.21.3, 3.14.31 | `apps/app` (the BoQ sheet, FE-009: Table owns the columns and their visibility, Virtual the rows; both are skipped by the React Compiler, see the `incompatible-library` comments) |
| `three`, `@types/three` | 0.187.0 | `apps/app` (the 3D viewer, FE-016, loaded on demand when a viewer opens) |
| `next-themes`, `sonner` | 0.4.6, 2.0.8 | `apps/app` (theme class on `<html>`, default "system"; toasts) |
| `@fontsource-variable/jetbrains-mono`, `@fontsource-variable/inter-tight` | 5.3.0 | `apps/app` (self-hosted, every subset incl. Latin Extended and Cyrillic) |
| `eslint`, `eslint-config-next` | 9.39.5, 16.4.6 | `apps/app` (ESLint 10 is not supported by `eslint-plugin-react` yet) |
| `vitest`, `@vitejs/plugin-react`, `@testing-library/react`, `jsdom` | 5.1.2, 6.3.0, 16.3.3, 31.0.1 | `apps/app` (`npm run test` goes through `scripts/vitest.mjs`, which upper-cases a Windows drive letter in the cwd; Git Bash otherwise makes Vitest load itself twice) |
| `@playwright/test` | 1.65.2 | `apps/app` (`npx playwright install chromium` once per machine) |
| `@axe-core/playwright` | 4.14.1 | `apps/app` (the browser sweep's accessibility scan, `e2e-java/sweep.spec.ts`; known violations in `axe-known.json`) |
| `@microsoft/fetch-event-source` | 2.0.1 | `apps/app` (SSE) |
| TypeScript | ^5.6.3 (5.9 installed) | every workspace |

**shadcn components.** The registry's `base-mira` components import `cn` from an npm package
named `cn`; this repo doesn't take that dependency. `apps/app/scripts/ui-add.mjs` fetches a
component (and its registry dependencies) from `https://ui.shadcn.com/r/styles/base-mira/`,
points `cn` at `src/lib/utils.ts` (the classic clsx + tailwind-merge helper) and prints any npm
dependency still to add. Don't run `npx shadcn add` directly: it tries to install `cn`.
Local changes to added components (re-applied by hand after `ui:add --overwrite`): `dialog.tsx`
translates its "Close" text (`common.close`); `button.tsx` default and icon sizes are 32 px with
13 px text (the guidelines' control density); `button.tsx`, `badge.tsx`, `input.tsx` and `select.tsx`
use the full-strength `ring-ring` focus ring (not `ring-ring/30`), and the destructive variant of
`button.tsx` and `badge.tsx` is a red fill with `text-destructive-foreground` (WCAG contrast, TF-162).
`skeleton.tsx` is used through `LoadingLines` (`src/components/loading.tsx`); a failed query shows
`InlineError` (`src/components/errors/inline-error.tsx`, message and Try again).

## Rendering model

- The app is behind authentication and is data-heavy. Pages are **client components that fetch
  through TanStack Query**. Server Components are used for layouts, static chrome and the
  public pages (sign-in shell, invitation previews, the landing page).
- **The public site (`/{lang}/…`, P58).** Landing page, pricing, blog, contact, the IFC readiness check and the
  legal texts in the site languages (`SITE_LOCALES`: en, de, sr, hr, it, es, fr), server-rendered under `app/(marketing)/site/[lang]/`
  (`src/features/site/`). `proxy.ts` rewrites `/{lang}/…` there with the language in a request header that
  `i18n/request.ts` reads (`<html lang>` follows), and redirects `/` (signed out), `/pricing`, `/blog`, `/contact`,
  `/ifc-check`, `/terms` and `/privacy` to the visitor's language (`src/lib/site-routing.ts`, `src/i18n/detect.ts`: the
  switcher's cookie, the country header, `Accept-Language`, English; crawlers always English). The blog and the
  legal texts are Markdown files in `apps/app/content/` (`content.ts`: front matter, `{{placeholders}}` from
  `BOQLET_LEGAL_*`; `markdown.tsx`: the site's renderer), read from disk at run time and shipped in the standalone
  build (`outputFileTracingIncludes`). The pricing page, the legal versions and the contact address are read from
  the API on the server (`src/lib/server-api.ts`, `BOQLET_API_INTERNAL_URL`). Client code: the landing page's
  draw-in (`landing-motion.tsx`), its sign-up action, the language links, the contact page's form
  (`src/features/contact/contact-form.tsx`; `?topic=` preselects its topic, `features/contact/topics.ts`) and the
  IFC readiness check (`/{lang}/ifc-check`, `src/features/readiness/site-readiness-check.tsx`), which is mounted, linked
  in the header and footer and listed in the sitemap only while `BOQLET_READINESS_CHECK=true` (read at run time;
  otherwise the page is not found). Both forms take the human check's widget from the root layout's
  `HumanCheckProvider` when a provider is configured, and ask for no answer when none is. The site's layout
  (`app/(marketing)/site/[lang]/layout.tsx`) renders the web analytics tag (`src/features/analytics/`, when
  `BOQLET_ANALYTICS_*` is set), so it is on the public site only, never in the signed-in app. The session cookie is scoped to
  `/api/v1`, so the server can't see it on `/`: the native adapter keeps a readable hint cookie,
  `boqlet-signed-in` (`src/auth/signed-in-hint.ts`), set when a session is found and cleared when
  none is, and set by every sign-in before it opens the next page. With the hint, `/` redirects to
  `/app` on the server; `/{lang}` is the site for everyone. Without it, the pages for signed-out visitors (the site,
  sign-in, sign-up, reset, an invitation) take the visitor as signed out and don't ask the API
  (`useSession("hinted")`, P62: the question's 401 is an error in the browser's console); the app's own pages always
  ask. The hint is not a credential: `/app` checks the real session as every page does.
  Search (`src/features/site/seo.ts`, `pages.ts`): per page title, description, canonical URL (the page's own, or
  English's in a language the page isn't written in), hreflang for every language it is written in with English as
  `x-default`, Open Graph and Twitter cards (the image is `/{lang}/og-image.png`), schema.org JSON-LD
  (SoftwareApplication with the plans as offers on the landing page, BlogPosting and BreadcrumbList on posts), an
  RSS feed per language (`/{lang}/blog/rss.xml`), and `app/robots.ts` and `app/sitemap.ts`, which open only the
  site to crawlers and list every language's URL. Every URL in them is on `BOQLET_APP_URL`, read at run time.
- **No Next.js route handlers with business logic.** Next serves the UI. The API is a separate
  service on the same domain: the client calls `NEXT_PUBLIC_API_BASE_URL` (default `/api/v1`);
  in development the route handler `app/api/v1/[...path]/route.ts` (`src/api/proxy.ts`) passes
  `/api/v1/*` to `API_PROXY_TARGET` (default the local Java API, `http://localhost:8080`) and answers
  `503 api_unavailable` when it can't be reached (TF-183); in production the edge routes `/api/v1`
  to the API (the handler answers only when `API_PROXY_TARGET` is set). The other route handlers are
  `app/csp-report/route.ts`, which logs Content-Security-Policy violation reports and stores nothing, and the
  site's feed and shared image (`/{lang}/blog/rss.xml`, `/{lang}/og-image.png`).
- The Next proxy (`apps/app/proxy.ts`, Next 16's name for middleware) routes the public site's languages (above) and
  sets the Content-Security-Policy with a fresh nonce on every page ([security](security.md#web-security)). It does
  no auth: each page asks for the session.

## Folder structure

```text
apps/app/
  proxy.ts                             # the site's languages and the Content-Security-Policy per page (see Rendering model)
  app/
    layout.tsx, robots.ts, sitemap.ts
    (marketing)/page.tsx               # `/`: the public landing page (P58); a signed-in browser goes to /app
    app/page.tsx                       # `/app`: where a signed-in person starts (their org, onboarding, admin, a picker)
    api/v1/[...path]/route.ts          # dev proxy to the Java API
    csp-report/route.ts                # CSP violation reports, logged only
    (public)/layout.tsx
    (public)/(auth)/layout.tsx         # the sign-in layout: one card under the wordmark (AuthCard, P66)
    (public)/(auth)/{sign-in,sign-up}/[[...rest]]/page.tsx
    (public)/(auth)/{reset-password,session-conflict,sso/callback}/page.tsx
    (public)/(auth)/invite/[token]/page.tsx
    (public)/s/[token]/page.tsx        # share link (F18)
    (public)/{terms,privacy}/page.tsx
    (app)/layout.tsx                   # auth gate, SSE connection, QueryClientProvider, IntlProvider
    (app)/{onboarding,account,notifications}/page.tsx
    (app)/help/{,contact,measuring}/page.tsx
    (app)/areas/[area]/[[...segments]]/page.tsx   # module areas (area.routes): the pricing module's /vendor
    (app)/[org]/layout.tsx             # org chrome: top bar, left nav, org resolution by slug
    (app)/[org]/page.tsx               # dashboard
    (app)/[org]/team/page.tsx
    (app)/[org]/setup/page.tsx         # setup wizard (F16)
    (app)/[org]/library/{,answers}/page.tsx
    (app)/[org]/library/[kind]/{new,[presetId]}/page.tsx
    (app)/[org]/projects/{,new}/page.tsx
    (app)/[org]/projects/[projectId]/layout.tsx      # project sub-nav
    (app)/[org]/projects/[projectId]/{,activity,decisions,library,settings}/page.tsx
    (app)/[org]/projects/[projectId]/models/{,[modelId],[modelId]/versions/[versionId]}/page.tsx
    (app)/[org]/projects/[projectId]/boqs/page.tsx
    (app)/[org]/projects/[projectId]/boqs/[boqId]/page.tsx   # workspace with ?tab=
    (app)/[org]/settings/layout.tsx
    (app)/[org]/settings/{,general,members,billing,usage,audit,shares,sso}/page.tsx
    (app)/[org]/settings/[section]/page.tsx          # module sections (settings.orgSections)
    (admin)/admin/layout.tsx           # platform admin console (F19)
    (admin)/admin/{,orgs,orgs/[orgId],users,plans,plans/new,plans/[planId],settings,funnel,health,announcements,support}/page.tsx
    (admin)/admin/[section]/page.tsx   # module sections (admin.sections)
  src/
    api/            client.ts, keys.ts (query keys), hooks/<resource>.ts, errors.ts, global-errors.ts, query-client.ts,
                    proxy.ts, idempotency.ts, jobs.ts, not-found.ts, two-step-hold.ts
                    (the generated types are in packages/api/src/schema.d.ts, imported from @ifc-boq/api)
    auth/           AuthAdapter.ts, adapters/native.tsx (P50, the only adapter), auth-gate.tsx, app-session.ts,
                    session-conflict.tsx, session-device.ts, signed-in-hint.ts, sso-callback.tsx, email-check.ts,
                    password-rule.ts, revoked.ts, leaving.ts, sign-up-open.ts
    realtime/       sse.ts (connect, reconnect, Last-Event-ID), invalidation.ts (event → query keys),
                    realtime-provider.tsx, boq-events.ts, local-jobs.ts
    features/       one folder per feature: account, admin, announcements, audit, boq-sheet, boqs, changes,
                    command-palette, decisions, exports, help, landing, legal, library, models, notifications,
                    orgs, projects, questions, settings, setup, shares, team, versions, viewer (three.js)
    extensions/     the extension registries (registry.ts, area-host.tsx); empty without a module
    modules/pricing/ the pricing module's screens and its registration (register.tsx)
    modules.ts      the only place a module is registered (pricing, behind MODULE_PRICING=1)
    module-namespaces.ts  the modules' message namespaces
    components/     ui/ (shadcn), shell/, errors/ (incl. the limit dialog and the not-found gate), shared components
    i18n/           config.ts, request.ts, engine-message.ts, units.ts, boq-format.ts, locale-sync.tsx, parse-number.ts, …
    lib/            permissions.ts, utils.ts, csp.ts, held-while-typing.ts, …
    __tests__/      app-wide checks (literal strings, i18n composition, locale catalogues, tokens, accessibility rules)
  messages/{en,sr}/<namespace>.json, messages/en-XA/ (generated pseudo-locale)
  e2e-java/         Playwright browser tests against Java (playwright.java.config.ts)
```

The pricing module lives in `src/modules/pricing` (not a `packages/pricing-ui` package): `register.tsx` registers
the BoQ workspace's Pricing and Offers tabs, "Request offers" on the sheet's ticked lines, the org settings section
and nav item, the vendor area `/vendor`, the vendor account kind, its notification kinds and the admin console's
Vendors section, with its `pricing` i18n namespace ([modules.md](modules.md)).

## Data layer rules

1. **Generated types only.** No hand-written API types. `npm run api:gen` regenerates
   `packages/api/src/schema.d.ts` from `packages/api/openapi.yaml` (`npm run api:check` fails CI
   when it is stale). Engine types (`BoqLine`,
   `Question`, `RuleSet`...) come from `@ifc-boq/types` when a component needs the engine
   shape directly (Library editors).
2. **Query keys** are centralised in `src/api/keys.ts`: `['project', id]`, `['run', id, 'lines', params]`...
3. **Immutable data is cached forever:** runs that finished, their lines/questions/log, model
   versions that are `ready`, preset versions that are published, scene/geometry
   (`staleTime: Infinity`). Mutable lists use `staleTime` 30 s plus SSE invalidation.
4. **SSE → invalidation map** (`realtime/invalidation.ts`):
   - `job.finished {type: "parse", subjectId}` → `['modelVersion', subjectId]`, `['models', projectId]`
   - `job.finished {type: "run"}` → `['revision', …]`, `['runs', revisionId]`, `['boq', …]`
   - `entity.changed {entityType, entityId}` → that entity and its parent lists
   - `notification.created` → `['notifications']` + toast when relevant
5. **Mutations** are optimistic where a control must answer at once: line edits and manual lines (one batch,
   `api/hooks/edits.ts`), a revision's inputs, account and notification preferences, a dismissed announcement.
   They roll back on error and show the translated error; the rest wait for the server.
6. **Errors:** one `ApiError` class with `code`, `details`, `status`. Global handling: `401` →
   `auth.signIn({returnTo})`; `402` → `<LimitDialog>` (F14); `403 mfa_required_by_org` (the org requires two-step sign-in, the account has none) → the account page alone, at its two-step section, with the way back once it is on (`src/api/two-step-hold.ts`, QA BUG-015); `404` on a query → the not-found page in place of the page (the query client reports it to the route's `NotFoundGate`, `src/api/not-found.ts`; nothing is thrown to an error boundary, which would log it as an error, QA BUG-054; the API's `400 invalid_parameter` for an id in the URL that isn't one shows the same page, QA BUG-102), except where a panel reads a part of the page (the line detail's `useLine`, the share hooks: `throwOnError: false`, an inline error, review G-057);
   `409 revision_locked` and other state conflicts → a toast and refetch. Everything else →
   inline error with retry.
7. **Permissions:** `can(resource.permissions, "approve")` for UI gating, from the API's
   `permissions` objects. Org-level from `GET /me`. Never infer permissions from roles in more
   than one place (`src/lib/permissions.ts`).

## Auth adapter

`src/auth/AuthAdapter.ts` is the interface (P10): `useSession(need?)` (status `loading`, `authenticated`,
`anonymous` or `unavailable`; `need: "hinted"` on pages a signed-out visitor is expected on), `getAccessToken`,
`signIn`, `signUp`, `signOut({ returnTo, reason })`, the backend session it is bound to (`appSession`,
`bindAppSession`, BR-54), `retrySession`, and optional in-app pages (`SignInPage`, `SignUpPage`,
`ResetPasswordPage`) and `createAccountFromInvitation`. `safeReturnTo` accepts only same-site paths.

- `native` adapter (P50, the only one): email and password forms on the boqlet domain; the API
  sets an opaque HttpOnly session cookie. Restoring the session, a 4xx means signed out; no answer or
  a 5xx means "unavailable" (asked again every 5 s), so an API restart never signs anyone out. The
  auth gate shows "unavailable" as an error with Try again (`retrySession`). No component imports a
  provider SDK directly.

## BoQ workspace (the heaviest screen)

- Route `/{org}/projects/{p}/boqs/{b}?rev=&tab=&line=&group=`. Default: the current
  revision, Sheet tab.
- Loads `boq` → `revision` → `currentRun` → `lines` (one request, `limit=20000`,
  `src/api/hooks/sheet.ts`), in parallel with `questions` count and `warnings`. **Gap:** the
  planned switch to server-side grouping above 20k lines is not built, although Java supports
  `groupBy`/`level` (`boq/RunReads.java`).
- Grouping by code path is done client-side with memoised selectors.
- Selection (line keys, element GlobalIds) is shared between sheet, detail panel and viewer
  through React state in the workspace; the selected line is mirrored to `?line=`. The filters are
  shared too (review D-54): `features/boq-sheet/filter-store.ts` keeps them per run while the page is
  open, read and set by the sheet's filter bar, the 3D pane beside it and the Viewer tab.
- The viewer is a lazy chunk (`features/viewer/lazy-viewer.tsx`, next/dynamic; three.js loads on demand
  inside it). It loads `geometry.glb` for each input model version and `scene.json`, `coverage` for the run.
  At scale (review D-55, `features/viewer/batches.ts`): the elements are merged in world space into batches
  of at most 262,144 vertices, one material each, every vertex tagged with its element's index; each
  element's colour and state (solid, ghosted, hidden) is one texel of a state texture the shaders read, so
  a repaint is one pass over typed arrays and one upload (a paint's sets are converted to index arrays once
  per set); picking tests the ray under the cursor against every element's box, copies the few elements it
  crosses out of their batches and draws their indices into a 1x1 target there (solid first, then ghosted;
  review G-006, DEC-372); edge outlines are merged per batch after the first frame. The glTF parse itself still runs on
  the main thread. The viewer (`scene-view.ts`, `batches.ts`, `links.ts`, `model-viewer.tsx`) keeps the engine's
  convention of one glb node named by GlobalId, finds an aggregate's parts through the scene index
  (`SceneIndex.elements[guid].parts`), and uses the engine-produced glb as its one geometry source.

## Library

`src/features/library` holds the Library editors (rule sets, classifications, dictionaries,
resolution settings; the documents are described in [rules and libraries](rules-and-libraries.md)). Its
plain-language "story" helpers (`lib/readable.ts`, `dictionary/dict-story.tsx`,
`classification/class-story.tsx`) explain a document without evaluating it; the API serves drafts (autosaved,
ETag), publish, versions, where used and preview.

The editors keep no copy of engine text or expression logic (rule 4, review B-13): an item text's
"Reads as" and its samples come from `POST /presets/item-texts/sample` (rpc `item-text-sample`; the
engine splits the template and fills it with its own number format, without a preview run;
`api/hooks/item-texts.ts` debounces typing and sends a page's requests as one call), and renaming a
rule set's slot is `POST /presets/rename-param` (rpc `rename-param`; expressions are parsed, so a
string literal is never changed; a rule set that extends another sends its parent's version as
`parentVersionIds`, so a rename onto a slot of the parent is refused, C122). "Rename everywhere" on an item or a term (`rename-id-dialog.tsx`) is
`POST /presets/{id}/rename-id` (rpc `rename-id`, review D-35b): the server renames across the presets in reach
and writes drafts, so the dialog saves pending edits first and loads the draft again after; "Rebase on version n"
(`parent-rebase.tsx`) reads `GET /presets/{id}/parent-rebase` and shows each conflict before the rebase.

## i18n

The product rules (locales, units, currency) are [F15](../product/features-accounts-and-admin.md#f15-i18n-units-locale-currency);
this is how the app holds them.

Every UI string goes through next-intl (ICU message format). The lint rule `react/jsx-no-literals`
(`apps/app/eslint.config.mjs`) forbids text in JSX; a `no-restricted-syntax` rule forbids literal text in
`aria-label`, `aria-description`, `title`, `placeholder` and `alt`. Sentences, labels and lists come whole from
the catalogue and are not glued together in code (`src/__tests__/i18n-composition.test.ts`). Catalogues are
`apps/app/messages/{locale}/{namespace}.json`, one file per namespace; the namespaces are listed in
`src/i18n/config.ts` `NAMESPACES`, and modules bring their own (`pricing`, `src/module-namespaces.ts`). A new
namespace is added there and as `messages/en/<name>.json`. Locales are `en`, `sr` (formatted as `sr-Latn`, since
plain `sr` writes lists in Cyrillic) and `en-XA`, the generated pseudo-locale (accented, about 30 % longer;
`scripts/pseudo-locale.mjs`), excluded from lint and offered in the language picker only outside production.
`scripts/check-locale.mjs` and `src/__tests__/locale-catalogues.test.ts` hold every catalogue to English's keys, ICU
arguments, tags and select options; Serbian plurals add `few`. The browser sweep runs the core screens in `en-XA`
and `sr` (`e2e-java/sweep.spec.ts`, B-06). The UI language is the `boqlet-locale` cookie; `LocaleSync`
(`src/i18n/locale-sync.tsx`) sets it once from `GET /me` `user.locale` when a browser has none, and an existing
cookie wins. Engine messages render through `src/i18n/engine-message.ts` (`engine.{code}` with params, else the
engine's `message`). Units display from the `units` namespace (`src/i18n/units.ts`); BoQ numbers and dates are
formatted by `src/i18n/boq-format.ts`.

## Performance budgets

- Per-route budgets for the JavaScript a route loads before it is interactive, in KiB gzip
  (`apps/app/bundle-budgets.json`; e.g. `/` 220, `/{org}` 300, the BoQ workspace 400), enforced in CI by
  `npm run bundle:check -w @ifc-boq/app` (`scripts/bundle-budget.mjs`; `--write` resets them with 10 % headroom).
  Chunks loaded later (the viewer, dialogs) are not counted.
- Sheet payload (review B-18): the line list carries each line's trace as a summary (its formula, its
  source line, and per element the guid, quantity and model the filters and the viewer need); the line
  detail reads the full trace from `/lines/by-key`. The API stores each line's summary when the run is indexed and
  sends it as stored (review G-060: the page reads neither the line's JSON nor its trace). The API gzips JSON. The viewer repaints once per
  frame, in one batched texture write (review D-55). The shared filters are an external store
  (`useSyncExternalStore`), whose updates React renders synchronously; the grid filters on a `useDeferredValue` of
  them (review G-005), so a key press renders the box and the chips, and the filter, the rows and their commit follow
  in a render the next key interrupts. The 3D view beside the grid keeps the last settled search until typing pauses
  for 300 ms (`lib/held-while-typing.ts`, a memoised viewer, review E-33), so its repaint over every element is once
  per pause, not per key; the viewer draws its ghost pass once, empty, when idle after a model is in (`SceneView.warmUp`),
  so the first ghosted frame doesn't build its program and pipeline (90-200 ms without a GPU, G-005). Budgets: no task
  over 100 ms while typing at 4,000 lines, the 3D view's repaint after the pause at most 250 ms (nightly perf spec,
  DEC-353).
- The BoQ workspace route loads the sheet only; every other tab (Review, Questions, Viewer, Changes, Log, Setup,
  Exports, Versions), the line detail and the header's and sheet's dialogs (save, submit, request changes, reopen,
  share, a reason) are `next/dynamic` chunks loaded when first shown (review E-33).
- Sheet: 60 fps scroll at 20k rows (virtualised rows, fixed row height, no per-row
  subscriptions).
- Lighthouse performance ≥ 80 on the dashboard (warm API): a target; no check runs it.

## Environment

| Variable | Example |
|---|---|
| `NEXT_PUBLIC_API_BASE_URL` | `/api/v1` (proxied in dev to `API_PROXY_TARGET`, default the local Java API on `http://localhost:8080`) |
| `API_PROXY_TARGET` | `http://localhost:8080` (dev default); in production unset, the edge routes `/api/v1` |
| `NEXT_DIST_DIR` | build folder override (the Java browser smoke uses `.next-java`) |
| `MODULE_PRICING` | `1` builds the app with the pricing module (`src/modules/pricing`); unset, the core alone |

In dev, the `/api/v1` route handler forwards to the Java API so cookies behave as in production
(same origin). Full list of variables: [local setup](../development/local-setup.md).

## Modules (P36)

The pricing module lives in `src/modules/pricing` (WP-D15). The app imports it in exactly one place
(`src/modules.ts`), and registers it only when the build flag `MODULE_PRICING` is set; its message
namespace `pricing` is named in `src/module-namespaces.ts` and loaded with the core's. Core code never
imports from a module; modules import core components, hooks and the core client's error handling, and
call their own contract through their own generated client (`@ifc-boq/pricing-api`). A lint rule
(`no-restricted-imports`) forbids `@/modules/*` (and `@ifc-boq/pricing-ui`) anywhere but `src/modules.ts`,
and `@ifc-boq/pricing-api` outside `src/modules/`. Per org, the module's entries show only where `GET /me`
lists the org under `modules.pricing.orgs` (org scope `modules`, the `me.extensions` point). Everything
it shows loads on demand (`next/dynamic`), so the core's bundles carry only its registration. CI builds
the app without the module flag (`typecheck`) and with the module's files removed (`core-only`, G-037); a build with
`MODULE_PRICING=1` is to be added.

The extension points (FE-039) are typed registries in `src/extensions/registry.ts`, read through
`@/extensions` (importing it runs `src/modules.ts` first): `nav.orgItems` (left navigation, after
the core's items), `boq.workspaceTabs` (`?tab=<id>`, after the core's tabs, not on a saved version
opened read-only), `sheet.selectionActions` (in the sheet's bulk bar), `sheet.lineBadges` (a hook
per module, called once per sheet; badges after the line's description), `settings.orgSections`
(`/{org}/settings/{path}`, served by `settings/[section]`), `project.overviewCards`, `area.routes`
(a first URL segment outside any org: next.config rewrites `/{area}/…` to `/areas/{area}/…`, before the
`[org]` segment, for the areas of the modules in the build; `AreaHost` renders the area), `notifications.kinds` (text from the module's namespace),
`account.kinds` (an account kind's home after sign-in, e.g. a vendor's `/vendor`) and `admin.sections` (a module's
admin console section at `/admin/{path}`). Labels and panels are
components, so a module renders its own namespace and queries. Registering one key twice throws.
`src/extensions/testing/test-module.tsx` registers one entry on every point for the unit tests;
the app never imports it. `settings.orgSections` entries may also say whether they show for an org
(`visible`), as tabs and navigation entries do.
