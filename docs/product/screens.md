# Screens

Every page of the app: route, who sees it, data, main actions. Routes are Next.js App Router paths under
`apps/app/app/` ([frontend](../architecture/frontend.md)). `{org}` is the org slug, other segments are ids. The
features behind them: [features-accounts-and-admin.md](features-accounts-and-admin.md),
[features-boq.md](features-boq.md), [library-and-setup.md](library-and-setup.md),
[plans-and-limits.md](plans-and-limits.md), [pricing-module.md](pricing-module.md).

Every data screen handles **loading** (skeletons for a screen's data, led by the logo's loading mark; while the whole app waits for the session or a project page for its project, the loading mark centred), **empty** (says the next
action), **error** (message and retry; the `404` page for not found or no access) and **read-only** (archived
project, saved version, confirmed BoQ, a role without the right) states.

Rows marked "(pricing module)" exist only when the module is on ([pricing-module.md](pricing-module.md)).
`/sign-up` is the set-password page for a setup, reset or invitation link, and without a link the public sign-up
form while it is open (P57). `/onboarding`'s invite step shows only when the plan has seats for colleagues (C-30).

## Inventory

| ID | Route | Who | Data (API) | Main actions |
|---|---|---|---|---|
| S01 | `/sign-in`, `/sign-up`, `/reset-password` | public | auth adapter (`/auth/*`) | sign in; sign up by email while open (P57); set a password from a link; ask for a reset link |
| S50 | `/` | public | `GET /auth/sign-up` | the landing page (P58); a browser with the signed-in hint goes to sign-in |
| S51 | `/sso/callback` | public → user | `/auth/sso/*` | finish an enterprise sign-in (D-51) |
| S39 | `/app` | signed-in user | `GET /me` | land in the only or last org, pick one of several, or go to onboarding (F01 §3) |
| S02 | `/onboarding` | user without org | `POST /orgs` | create org, invite |
| S03 | `/invite/[token]` | public → user | `GET /invitations/{token}` | accept |
| S04 | `/account` | user | `GET/PATCH /me`, notification prefs | edit profile, prefs, leave org |
| S05 | `/{org}` | member | projects, attention | open project, new project |
| S40 | `/{org}/projects` | member | projects (active or archived), search | open, filter, new project (F02) |
| S47 | `/{org}/team` | owner, admin; a project lead (their projects) | `GET /orgs/{orgId}/team` | open reviews, blocking questions, BoQs behind a model version, recent confirmations; filter by project and person (review D-30, F02 §5a) |
| S06 | `/{org}/projects/new` | member | entitlements, presets | create |
| S07 | `/{org}/projects/[p]` | project roles | project, models, boqs (working / confirmed), activity | navigate |
| S08 | `/{org}/projects/[p]/models` | lead, estimator, approver, viewer | models + latest versions | add model, upload |
| S09 | `/{org}/projects/[p]/models/[m]` | same | model, versions | upload version, settings, scope |
| S10 | `/{org}/projects/[p]/models/[m]/versions/[v]` | same | version, summary, checks, names preview, viewer | retry, cancel processing (`editModels`, while queued or processing; also on S08), show in 3D |
| S11 | `/{org}/projects/[p]/boqs` | project roles | boqs with current revision | new BoQ |
| S12 | `/{org}/projects/[p]/boqs/[b]` | project roles | BoQ workspace (tabs below; modules may add tabs) | generate, save version, confirm, reopen; rename and description (the menu, `editBoqs`); with approval: submit, approve |
| S12i | … `?tab=review` | project roles, while a version is in review or approved | review status, reviewers, comments | approve, request changes, comment, withdraw |
| S12a | … `?tab=sheet` | | lines, warnings, scene | fills the screen, the grid the one scroll container (review C-01); sheet + 3D side by side, shared filters, detail with "How it is calculated", inline edits, move, reorder, exclude, add line, request prices, share |
| S12b | … `?tab=questions` | lead, estimator, approver; viewer read-only | questions + decisions | answer, bulk, dismiss, promote |
| S12c | … `?tab=viewer` | all | geometry, scene, coverage | select, colour modes |
| S12d | … `?tab=changes` | project roles (viewer read-only: compare, filter and export, as the API allows; review C-14, D120) | diff | compare with, filter, export |
| S12e | … `?tab=log` | lead, estimator, approver; viewer read-only | log | filter |
| S12f | … `?tab=setup` (the **Inputs** tab, P72) | lead, estimator (edit in draft); approver, viewer read-only | revision inputs, presets | change inputs |
| S12g | … `?tab=exports` | project roles | exports | export, download, import edits from Excel |
| S12h | … `?tab=versions` | project roles | saved versions, runs, review comments | open a saved version, compare, download its Excel, share |
| S13 | `/{org}/projects/[p]/decisions` | lead, estimator, approver; viewer read-only | decisions | edit, clear, export CSV |
| S14 | (pricing module) BoQ workspace `?tab=offers` | lead, estimator, approver | the BoQ's offer requests | open |
| S15 | (pricing module) a request opened in the Offers tab | same | request, lines, vendors' status, offers, comparison | remind, send update, extend, close, use rates |
| S16 | `/{org}/projects/[p]/library` | lead, estimator; approver, viewer read-only | project-layer presets | edit project dictionary / patches |
| S17 | `/{org}/projects/[p]/settings` | lead; other project roles read-only | project, members | edit, members, archive |
| S18 | `/{org}/projects/[p]/activity` | lead, approver | project audit | filter |
| S19 | `/{org}/library` | members (edit: library editors) | presets by kind | new, open |
| S49 | `/{org}/library/answers` | members (edit: library editors) | firm answers and proposals across projects | accept or decline a proposal, replace a firm answer (D-24) |
| S41 | `/{org}/library/[kind]/new` | library editors | presets of the kind (to start from) | create a preset: empty, copy or patch (F10 §2) |
| S20 | `/{org}/library/[kind]/[presetId]` | same | preset, draft, versions, usage | edit, preview, publish, archive |
| S21 | `/{org}/settings/general` (`/{org}/settings` opens it) | owner, admin | org | rename, defaults, four-eyes |
| S22 | `/{org}/settings/members` | owner, admin | members, invitations | invite, roles, remove |
| S23 | `/{org}/settings/billing` | owner | billing, plans, entitlements | request a plan ("Manage billing" is hidden while billing is manual, C-43) |
| S24 | `/{org}/settings/usage` | owner, admin | usage | — |
| S25 | `/{org}/settings/audit` | owner, admin | audit | filter, CSV |
| S48 | `/{org}/settings/sso` | owner, admin | SSO connection, verified domains, SCIM tokens | verify a domain, set up OpenID Connect, require SSO, SCIM tokens (D-51) |
| S42 | `/{org}/settings/shares` | owner, admin | every share link of the org's BoQs | revoke (F18 §3) |
| S43 | `/{org}/settings/[section]` | per the module's action | a module's org-settings section (`settings.orgSections`, P36) | as the module defines |
| S44 | `/areas/[area]/…` | per the module | a module's area (`area.routes`, reached through the rewrites `next.config` makes for the modules in the build) | as the module defines |
| S26 | `/notifications` | user | notifications | mark read |
| S27 | (pricing module) `/vendor` | vendor | linked firms, open requests, pricebooks | navigate |
| S28 | (pricing module) `/vendor/requests` | vendor | my requests across firms | open |
| S29 | (pricing module) `/vendor/requests/[invitationId]` | vendor | request, lines, offer, own pricebooks | fill from pricebook, pick, price, import, submit, withdraw, decline |
| S30 | `/{org}/setup` | owner, admin, library editor | org setup, presets, preview, names | setup wizard steps (F16), publish all; required before the dashboard on first start |
| S31 | `/session-conflict` | signed-in user with another active session | `POST /sessions` 409 details | continue here (takeover) / cancel |
| S32 | (pricing module) `/{org}/settings/pricing` (the vendor directory) | org members (edit per setting) | vendor links, shared lists | invite, edit trades, resend, remove, open a vendor's list |
| S33 | (pricing module) `/vendor/invite/[token]` | public → vendor | `GET /pricing/vendor-invitations/{token}` | accept (sign in / up) |
| S34 | (pricing module) `/vendor/firms`, `/vendor/profile` | vendor | linked firms, shared list per firm, profile | choose list per firm, leave, edit profile |
| S35 | `/s/[token]` | anyone with the link | `/public/shares/{token}/*` | read sheet, line explanation, 3D, download if included |
| S37 | (pricing module) `/{org}/settings/pricing` (with the rate list), `/vendor/pricebooks` | org (edit per role) / vendor | pricebooks, items, history | edit, bulk edit, Excel template, import, copy |
| S38 | (pricing module) BoQ workspace `?tab=pricing` | lead, estimator, approver | estimate lines, sources, totals | fill remembered, pick a price, type, export |
| S46 | `/help`, `/help/how-to`, `/help/measuring`, `/help/contact` | signed-in user | `GET /support`, `POST /support/messages` | the in-app guide and "How boqlet measures", sections linked from Questions and Billing; the support address (review D-11); the support form, to the admin's inbox (review D-57) |
| S45 | `/{lang}`, `/{lang}/pricing`, `/{lang}/blog`, `/{lang}/blog/{slug}`, `/{lang}/contact`, `/{lang}/{terms,privacy,dpa,subprocessors,trust,imprint}` (`/`, `/pricing`, `/blog`, `/contact`, `/ifc-check`, `/terms`, `/privacy` redirect to the visitor's language; `/` with no language signal at all is the English page, DEC-436) | public | `GET /plans`, `GET /legal/{kind}`, `GET /support`, `GET /contact`, `POST /contact`, `apps/app/content/` | the public site: landing page, plans, blog, contact, and the legal texts from the repository with the operator's details, the terms and privacy notice with the version the platform admin published (review D-10); the contact page's form (topic preselected by `?topic=`, e.g. pricing's Enterprise card `?topic=pricing`; the human check when configured) with the contact address as the fallback; the web analytics tag on these pages only, when configured |
| S52 | `/{lang}/ifc-check` (only with `BOQLET_READINESS_CHECK=true`, else not found; linked in the site's header and footer and listed in the sitemap only then) | public | `POST /public/readiness-checks`, `POST /public/readiness-checks/{token}/complete`, `GET /public/readiness-checks/{token}` | the free IFC quantity readiness check ([readiness-check.md](readiness-check.md)): upload one IFC file, pass the human check when configured, see the report by trade, the fixes with links to the site's guides, and sign up (`/sign-up?ref=readiness`) |
| S36 | `/admin` (overview, funnel, orgs, orgs/[id], users, support, announcements, plans, plans/[id], plans/new, settings, health; modules add sections at `/admin/[section]`, e.g. pricing's vendors) | platform admin | `/admin/*` | notes, tags, plan change, trial, overrides, suspend, end session; create, edit and delete plans with their effect previewed; currency and public sign-up (P57), session idle expiry (D-13), publish the terms and privacy texts (D-10), the support email (D-11); the ops dashboard links, the support inbox (read, mark handled) and announcements (write, end, edit, delete) (D-57) |

Global chrome (all `/{org}` routes): top bar with org switcher, a search field that opens the
**command palette** (⌘K / Ctrl+K: projects, BoQs, models and presets by name, lines by text or code and
elements by GlobalId in the BoQs' current runs (a line opens the sheet on it, an element the Viewer with it
selected; review E-31), only those the person can open; the page's actions such as "Generate again", "Export Excel", "Go to the questions"; the
settings pages; review C-09, D118), notifications bell, theme switch, user menu. Searching elements by
name is not built. Left nav: Dashboard, Projects, Library, Settings. Over the page, the
platform's running announcements, each dismissible per person (review D-57).
Inside a project: a project sub-nav: Overview, Models, BoQs, Answers (the decisions), Project changes (the
project's library), Activity, Settings (P72). Modules add entries through the extension points (pricing: the Pricing and Offers tabs of
the BoQ workspace, "Request offers" on the sheet's ticked lines, "Pricing" in the org nav and org settings). The vendor area (`/vendor`, pricing module) has its
own minimal chrome, with no org navigation.
