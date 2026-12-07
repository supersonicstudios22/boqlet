# Screens

Every screen of v1: route, who sees it, data, actions, and the states it must handle. Routes
are Next.js App Router paths (see `docs/architecture/frontend.md`). `{org}` is the org slug,
other segments are ids.

All data screens must handle **loading** (skeletons, not spinners for whole pages), **empty**
(explains the next action), **error** (message + retry; `404` page for not found/no access),
and **read-only** (archived project, saved version, confirmed BoQ, insufficient role) states.

Screens marked "(pricing module)" belong to the optional pricing module, built (WP-D15, WP-D16) and on only
with the platform flag and the org's plan ([modules](../architecture/modules.md)); where it differs from the
rows below is in the status blocks of F11, F17 and F20. Every other screen in the inventory
exists at its route under `apps/app/app/` (2026-11-21); `/sign-up` is the set-password page for
a setup, reset or invitation link, and without a link the public sign-up form while it is open
(P57, F01); `/onboarding`'s invite step shows only when the plan has seats for colleagues
(review C-30).

## Inventory

| ID | Route | Who | Data (API) | Main actions |
|---|---|---|---|---|
| S01 | `/sign-in`, `/sign-up`, `/reset-password` | public | auth adapter (`/auth/*`) | sign in; sign up by email while open (P57); set a password from a link; ask for a reset link |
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
| S12f | … `?tab=setup` | lead, estimator (edit in draft); approver, viewer read-only | revision inputs, presets | change inputs |
| S12g | … `?tab=exports` | project roles | exports | export, download, import edits from Excel |
| S12h | … `?tab=versions` | project roles | saved versions, runs, review comments | open a saved version, compare, download its Excel, share |
| S13 | `/{org}/projects/[p]/decisions` | lead, estimator, approver; viewer read-only | decisions | edit, clear, export CSV |
| S14 | (pricing module) BoQ workspace `?tab=offers` | lead, estimator, approver | the BoQ's offer requests | open |
| S15 | (pricing module) a request opened in the Offers tab | same | request, lines, vendors' status, offers, comparison | remind, send update, extend, close, use rates |
| S16 | `/{org}/projects/[p]/library` | lead, estimator; approver, viewer read-only | project-layer presets | edit project dictionary / patches |
| S17 | `/{org}/projects/[p]/settings` | lead; other project roles read-only | project, members | edit, members, archive |
| S18 | `/{org}/projects/[p]/activity` | lead, approver | project audit | filter |
| S19 | `/{org}/library` | members (edit: library editors) | presets by kind | new, open |
| S41 | `/{org}/library/[kind]/new` | library editors | presets of the kind (to start from) | create a preset: empty, copy or patch (F10 §2) |
| S20 | `/{org}/library/[kind]/[presetId]` | same | preset, draft, versions, usage | edit, preview, publish, archive |
| S21 | `/{org}/settings/general` | owner, admin | org | rename, defaults, four-eyes |
| S22 | `/{org}/settings/members` | owner, admin | members, invitations | invite, roles, remove |
| S23 | `/{org}/settings/billing` | owner | billing, plans, entitlements | checkout, portal |
| S24 | `/{org}/settings/usage` | owner, admin | usage | — |
| S25 | `/{org}/settings/audit` | owner, admin | audit | filter, CSV |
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
| S46 | `/help`, `/help/measuring`, `/help/contact` | signed-in user | `GET /support`, `POST /support/messages` | the in-app guide and "How boqlet measures", sections linked from Questions and Billing; the support address (review D-11); the support form, to the admin's inbox (review D-57) |
| S45 | `/terms`, `/privacy` | public | `GET /legal/{kind}` | read the terms of use and the privacy notice the platform admin published (a placeholder until then; review D-10) |
| S36 | `/admin` (overview, funnel, orgs, orgs/[id], users, support, announcements, plans, plans/[id], plans/new, settings, vendors, health) | platform admin | `/admin/*` | notes, tags, plan change, trial, overrides, suspend, end session; create, edit and delete plans with their effect previewed; currency and public sign-up (P57), session idle expiry (D-13), publish the terms and privacy texts (D-10), the support email (D-11); the ops dashboard links, the support inbox (read, mark handled) and announcements (write, end, edit, delete) (D-57) |

Global chrome (all `/{org}` routes): top bar with org switcher, a search field that opens the
**command palette** (⌘K / Ctrl+K: projects, BoQs, models and presets by name, lines by text or code and
elements by GlobalId in the BoQs' current runs (a line opens the sheet on it, an element the Viewer with it
selected; review E-31), only those the person can open; the page's actions such as "Generate again", "Export Excel", "Go to the questions"; the
settings pages; review C-09, D118), notifications bell, theme switch, user menu. Searching elements by
name is not built. Left nav: Dashboard, Projects, Library, Settings. Over the page, the
platform's running announcements, each dismissible per person (review D-57).
Inside a project: a project sub-nav: Overview, Models, BoQs, Decisions, Library, Activity,
Settings. Modules add entries through the extension points (pricing: the Pricing and Offers tabs of
the BoQ workspace, "Request offers" on the sheet's ticked lines, "Pricing" in the org nav and org settings). The vendor area (`/vendor`, pricing module) has its
own minimal chrome, with no org navigation.

## Wireframes

### S05 Dashboard
```text
┌ [Org ▾]  Search…                                                  🔔3  (A) ┐
│ Needs you                                                                   │
│  • Tender BoQ: model v4 available — Riverside Housing          [Open]     │
│  • 12 questions: Cost check (working) — Office K7                    [Answer]   │
│  • (pricing) Offers "Shell & core": 2 of 5 vendors answered     [Open]     │
│ Projects                                          [+ New project]           │
│  ┌──────────────┐ ┌──────────────┐ ┌──────────────┐                         │
│  │Riverside     │ │Office K7     │ │+ Sample      │                         │
│  │3 models · 2  │ │1 model · 1   │ │  project     │                         │
│  │BoQs · 1 done │ │BoQ · 12 ?    │ │              │                         │
│  └──────────────┘ └──────────────┘ └──────────────┘                         │
└─────────────────────────────────────────────────────────────────────────────┘
```

### S10 Model version report
```text
Architecture › v3 (ready) · Duplex_A.ifc · 2.4 MB · IFC2X3 · Revit 2011 · uploaded by Marko
Note: "after facade change"                                    [Viewer] [Retry]
┌ Storeys ───────────┐ ┌ Elements by class ───────────────┐ ┌ Checks ─────────────────────┐
│ Level 1   0.00     │ │ IfcWall 57 · IfcDoor 14 · …      │ │ ⚠ volume_mismatch  4  [3D]  │
│ Level 2   3.10     │ │ IfcSpace 19 · openings 31        │ │ ⚠ no_material      2  [3D]  │
└────────────────────┘ └──────────────────────────────────┘ └─────────────────────────────┘
Names preview with [dictionaries ▾]:  42 names · 37 resolved · 5 would be asked  [details]
```

### S12b Questions
```text
Questions (7 unanswered · 4 blocking)   Filter [kind ▾][model ▾][unanswered ☑]   [Regenerate (3 new answers)]
☐ BLOCKING  Material "BETON C25" — 14 elements                 [term: concrete › in situ ▾] [3D]
☐ BLOCKING  Material "Kalkzandsteen" — 31 elements             [term: ________ ▾]           [3D]
☐ BLOCKING  Overlap: Wall W-3 (Arch) ⨯ W-77 (Struct) 96%       (•) keep Structure ( ) keep both
☐ info      23 × IfcFurniture "Chair-Desk" not measured        [rule ▾ | exclude]
Selected 2 → [Apply same answer]   ☑ also add to project dictionary   [Promote…]
```

### S15 Offer comparison (pricing module)
```text
Offers: Concrete works · closed · 3 offers · ☐ fill missing with median (view only)  [Export] [Use rates ▾]
No.    Description                 Unit  Qty     │ Alfa Bau      │ Beton d.o.o.  │ CityBuild    │ low   median │ ours
2.1.1  Strip footings C25/30       m³    16.53   │ 120.00  1,984 │ 112.50  1,860 │ 165.00 ⚠ 2,727│ 112.50 120.00
2.1.2  Ground slab 150             m²    210.40  │  38.00  7,995 │   — missing   │  41.00  8,626│  38.00  39.50
…
Total                                            │ 412,880 (2)   │ 398,100 (1)*  │ 455,900 (3)  │
* incomplete: 1 line without rate
```

### S29 Vendor: offer request (pricing module)
```text
ACME Architects · Riverside Housing — "Concrete works"            [Fill from my pricebook]
Deadline: 14 Dec 2026 12:00 CET (your time 12:00)   Attachments: specs.pdf, drawings.zip
[Download Excel] [Upload priced Excel]                                 Draft saved 10:41
No.    Description                 Unit  Qty     Rate (source)                Amount     Note
2.1.1  Strip footings C25/30       m³    16.53   [ 120.00 ] remembered: B-104  1,983.60  [   ]
2.1.2  Ground slab 150             m²    210.40  [  38.00 ] picked: B-220      7,995.20  [   ]
2.1.9  Sump (qty to be confirmed)  nr    —       [ 450.00 ] typed                  —     [   ]
Total 412,880.00 EUR      Qualifications [ … ]   Valid until [ 2027-03-01 ]
[Decline]                                                         [Submit offer]
```
