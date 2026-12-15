# boqlet — product overview

The north star for all work on boqlet. Read it before any task, and check that new work serves the outcomes and
principles here. What is built is described in the feature pages linked below; what isn't is in
[known-limitations.md](known-limitations.md); what may come next is in [roadmap.md](roadmap.md).

## In one paragraph

boqlet turns IFC building models into a **Bill of Quantities (BoQ)**: every piece of work, measured, described and
coded so contractors can price it. A firm uploads its models, chooses **how to measure** (a rule set), **how to code
and group** (one or more classifications) and **what its names mean** (dictionaries). All three are data the firm
owns, not code. It gets a BoQ in minutes, and every number links to its formula, its parameter values and the
elements behind it. The engine asks about what it can't work out instead of guessing. Answers are kept, so a new
model version takes minutes, not days. The firm edits the BoQ freely, saves locked versions, confirms it, exports it
to Excel and shares it read-only by link.

```
getBoq(models, rules, classifications, dictionaries, decisions) -> BoqResult
```

New to BoQs and IFC? Read the [primer](../domain/primer.md) first.

## The problem

1. **Take-off is manual and slow.** People measure from drawings or copy model schedules into Excel; a medium
   building takes days to weeks.
2. **Every design change means doing it again,** and finding by hand what changed.
3. **Numbers aren't traceable.** "412.6 m²" in a cell has no link to the walls or rule behind it; errors surface on
   site, where they are expensive.
4. **Every firm, client and country measures differently** (deductions, units, what counts as an item, codes and
   grouping). Model-based take-off tools (CostX, RIB iTWO, Revit schedules) are rigid, expensive, tied to one vendor,
   or not built for BoQs.
5. **Pricing runs on email and Excel.** (Addressed only by the optional pricing module, O10.)

## Who it is for

The **tenant is the firm that produces the BoQ** (P01). The product is international: no country's standard is built
in (P35, D04).

| | Design-led markets | QS-led markets |
|---|---|---|
| Where | Germany, Austria, Switzerland, Central and Eastern Europe, the Balkans, much of the Middle East and Asia | UK, Ireland, Australia, New Zealand, parts of Africa and Asia |
| Who writes the BoQ | The architect or engineering firm, with the design and tender documents | An independent quantity surveyor (QS) or cost consultant |
| Who owns the model | The same firm | The designers; the QS receives exports |
| Effect on the product | Model problems are fixed fastest in the firm's own authoring tool; versions and carried answers are central | The QS answers questions in the app instead of fixing the model |

boqlet is designed for **design-led firms first** (P01); QS firms use exactly the same flows, and only onboarding
wording differs.

| Who | Access | Roles in code | What they do |
|---|---|---|---|
| Firm staff: the project lead, the BoQ preparer (estimator), the office standards lead, the studio owner | Org user (uses a seat) | Org: `owner`, `admin`, `library_editor`, `member`. Project: `lead`, `estimator`, `approver`, `viewer` | Owners and admins run the org (members, settings, billing, usage, audit). Library editors encode the office standard once for every project. Leads, estimators and approvers produce, check and confirm BoQs. Viewers read |
| Client or investor | Public share link, no account (P28) | — | Read one BoQ version: sheet, explanations, 3D. Approves nothing in the app |
| The operator | Platform admin | `users.platform_role = 'admin'` | Admin console: orgs, users, plans, usage, funnel, health. Metadata only, never project content (BR-57) |
| Contractor or supplier | Vendor (pricing module, P28) | A boqlet account with a vendor profile, linked to firms by invitation | Pricebooks, offers |

Who may do what: [../domain/permissions.md](../domain/permissions.md).

**How a project runs.** Design runs for weeks or months with a new model version every few days or weeks. The BoQ is
saved as a version at milestones (cost check, permit, tender) and confirmed at the end. Tendering and construction
happen outside the product.

## What users must be able to achieve

These outcomes are the yardstick for every feature and test; the test docs map tests to these ids
([../testing/README.md](../testing/README.md)).

| Id | Outcome | Features |
|---|---|---|
| **O1** | **From IFC models to a measured, coded BoQ in minutes**: several discipline models per project, federated into one BoQ, nothing counted twice. Accuracy is not yet validated against a professional BoQ (B-17; the biggest open risk) | F03, F04 |
| **O2** | **Measure the firm's own way**: rule sets, classifications with item numbers and texts, and dictionaries as versioned presets; a setup wizard for the first ones | F10, F16 |
| **O3** | **Trust every number**: each line explains itself ("How it is calculated", formula, parameters, element shares), and line ↔ elements link both ways in the 3D viewer | F06, F07 |
| **O4** | **Nothing silently dropped**: everything the engine can't decide becomes a question; answers are kept and carried across versions and BoQs; work not in the models is flagged as the user's to add | F05, F06 |
| **O5** | **Keep up with design changes**: a new model version re-runs with earlier answers and edits, and a change report shows what changed, line by line | F08 |
| **O6** | **Edit, version and confirm**: full line editing with live co-editing, locked saved versions, optional review and approval, confirm and reopen, audit log | F06, F09 |
| **O7** | **Hand it over**: Excel, CSV, PDF and IFC exports, edits imported back from Excel, public read-only share links | F12, F18 |
| **O8** | **Run the firm's account**: org, invitations, roles, one active session per account, notifications, plans and limits | F01, F02, F13, F14, F15 |
| **O9** | **Operate the platform**: admin console with usage, funnel and health, metadata only | F19 |
| O10 | (Pricing module) pricebooks, estimates, offer requests to vendors | F11, F17, F20 |

Where each feature is described:

| Page | Features |
|---|---|
| [features-accounts-and-admin.md](features-accounts-and-admin.md) | F01 accounts and orgs, F02 projects, F13 notifications, F15 languages, units and formats, F19 platform admin |
| [features-boq.md](features-boq.md) | F03 models and versions, F04 BoQs and runs, F05 questions, F06 the sheet, F07 viewer, F08 change report, F09 versions and approval, F12 exports, F18 share links |
| [library-and-setup.md](library-and-setup.md) | F10 Library (rule sets, classifications, dictionaries), F16 setup wizard |
| [plans-and-limits.md](plans-and-limits.md) | Plans, entitlements, seats, trials, usage; F14 billing |
| [pricing-module.md](pricing-module.md) | The optional module: F11 offer requests, F17 vendors, F20 pricebooks |
| [screens.md](screens.md) | Every route, who sees it |

### Main journeys

| Journey | Steps and routes |
|---|---|
| **Onboarding** (FL-1) | Sign up at `/sign-up` while public sign-up is open (an emailed one-hour link, P57), or from an operator's setup link or an invitation → set a password (signs in at once, C-28) → `/session-conflict` if the account is open elsewhere → `/onboarding` creates the org, empty (P70: "Import a sample project" offers public models) → `/{org}/setup` wizard, required for owners, admins and library editors before the dashboard (P18, Q57) → invite colleagues, only when the plan has seats (C-30) → `/{org}` dashboard. A sample doesn't count as an active project, and its jobs write zero-minute usage (D320) |
| **Main loop** (FL-2, FL-7, FL-9) | `/{org}/projects/new` → Models: add a model, upload, parse job with live progress, input-check report → BoQs: create a BoQ (model versions + presets) → Generate → Questions (bulk answers, promote names to the company dictionary) → Sheet beside the 3D viewer (edit, move, exclude, manual lines, co-editing) → Save version → Confirm. The sequence: [features-boq.md](features-boq.md#the-main-loop-fl-2) |
| **New model version** (FL-3) | Upload v2 → BoQs on v1 show "new version available" → "Use v2" in the working version → Generate (only new questions; answers and edits carried over) → Changes tab against the last saved version → save the next version |
| **Encode the office standard** (FL-6) | `/{org}/library`: rule sets, classifications, dictionaries, resolution settings; a draft (autosaved and checked), preview against a model version, publish version n; Excel round trip; mark as default for new projects |
| **Hand over** (FL-11) | Exports tab (workbook profiles, frozen version Excel, edits import, change report); Share → public `/s/{token}`; every link of the org at `/{org}/settings/shares` |
| **Plans** (FL-8) | A limit answers `402` and the app shows which limit; with Paddle configured a plan is bought at checkout; without it "Request this plan" records a request for the boqlet team and a platform admin changes the plan ([plans-and-limits.md](plans-and-limits.md)) |
| **Operate** (FL-12) | `/admin`: overview, funnel, orgs (notes, tags, plan and trial changes with a reason), users, health, support inbox |
| **Pricing** (FL-4, FL-5) | Only with the module on: [pricing-module.md](pricing-module.md) |

## Why someone would use it

| Strength | Why it matters | Compared with |
|---|---|---|
| **Rules are data the firm owns** | Any standard, client rulebook or house style is a preset, not a feature request | Hard-coded take-off logic in CostX / iTWO; Revit schedules that know no measurement rules |
| **Measure once, view many ways** | Switch code system or grouping without recomputing (classification never changes a number) | Re-doing the take-off per code system |
| **Every number is traceable** | Reviewers check a line in seconds: formula, values, elements in 3D | A number in an Excel cell |
| **Nothing silently dropped** | A missing line in a tender is the worst outcome; the engine flags and asks instead | Tools that skip what they can't classify |
| **Revisions are cheap** | Cached parse, answers and edits carried over, line-by-line change report | Re-measuring and diffing by hand |
| **IFC from any tool** | No vendor lock-in for firms on mixed tool stacks | Tools tied to one authoring vendor (run on 309 files from 30 tools, [the corpus catalogue](../testing/ifc-corpus-catalogue.md)) |
| **Browser-based, Excel out and in** | Nothing to install; the BoQ still lives in the format everyone prices in | Desktop tools, export-only spreadsheets |

## Product principles

Every decision should keep these. The engineering form of several of them is the "Rules of the road" in
[CLAUDE.md](../../CLAUDE.md).

1. **Rules, classifications and dictionaries are data**, chosen per BoQ (P19), never code paths per standard.
2. **Only the engine computes quantities** (BR-01); formulas evaluate in one place (`expr.py`).
3. **Classification never changes a number** (BR-02, D14).
4. **Nothing is silently dropped**: unknowns become questions, missing values become flagged lines, every step is logged.
5. **Every number is traceable** to formula, parameters and elements (P25).
6. **What isn't in the models is the user's to add** (P15): the engine never guesses missing work; the app says so plainly.
7. **The model is never changed**: answers and edits live beside it (D18).
8. **The BoQ is the user's document**: fully editable (P20), edits always shown as edits and kept across regenerations.
9. **Decisions are stable**: question ids are deterministic, so answers survive new runs and model versions.
10. **International by design** (P35): no market, standard or language built in; formats per org.
11. **The core never depends on the pricing module** (P36).
12. **Quiet, precise UI**: colour only where it means something (P43, [design](../development/design.md)).

### Non-goals

- **Not a certified BoQ**: output is a draft that a qualified person approves (D07).
- **Not a price database**: prices come only from a firm's or vendor's own pricebooks, in the optional module (P33).
- **No formal tendering** (packages, sealed bids, award; P34) and **no construction phase** (valuations, final
  accounts): the lifecycle ends at a confirmed BoQ (P32).
- **Not a model editor**, and **no BCF** to designers (P06).
- **No licensed standard content** in the product or repo (DIN, VOB, CSI…; D30–D32,
  [standards and licensing](../domain/standards-and-licensing.md)).
- **No logged-in guests** (P28): org users, public links, platform admins and vendors only.

## Current state

**Released as v1.0.0 (2026-11-21)** and running as an **invite-only pilot** at booqlet.com, the only deployed
environment, which counts as development (P51). Every green push to `main` deploys there. Java is the only backend
(P53); it runs locally in Docker. Everything in O1–O9 is built; the pricing module (O10) is built and optional, with no
further work planned. The UI ships in English, Serbian (Latin script), German and Croatian, plus the pseudo-locale `en-XA` for testing
(D155); the public site at `/{lang}` adds Italian, Spanish and French (P73). Billing is manual until the operator
configures Paddle (P73); the plans are Free with a 30-day Studio trial, Solo, Studio, Team, a Project Pass and
Enterprise.

**How we know the build works:** the engine reproduces the hand-made Duplex BoQ exactly (`engine/tests/test_duplex.py`,
and through the API in `tests/scenarios/duplex.test.ts`); the shared contract and scenario suites, the Java tests and
the browser suite run on every push ([../testing/README.md](../testing/README.md)). **Accuracy on real projects** is
checked only on the Duplex and the public samples; no professional BoQ to compare with yet
([known-limitations.md](known-limitations.md)).

## How we know it's working

**Pilot success measures.** Read in the admin console (Funnel → Pilot measures, `GET /admin/measures`, D-23), from
metadata only (P27), for the period chosen; sample projects are left out.

| Measure | Target | Source |
|---|---|---|
| Time from first upload to first saved BoQ version, medium project | < 1 working day | First ready model version to first saved version, median per project (all sizes) |
| Time to a new saved version after a new model version | < 1 hour | Each model version after a model's first (identical re-uploads left out) to the next saved version in its project; median |
| Share of lines with a quantity from the model (measured or derived) vs flagged | Baseline from pilots | Lines not flagged / lines, over the runs finished in the period |
| Questions per new model version after the first | Falls with every version | Questions on each BoQ's first run on a set of model versions, averaged by version number (v1 … v5+) |
| BoQs confirmed per active project | Baseline from pilots | Confirmed BoQs in active projects / active projects |
| A person new to the app finishes the setup wizard on the Duplex | < 15 minutes | A person check (still open); the funnel's "setup finished" median is a hint |

**For the product as built:** the quality targets ([../architecture/overview.md](../architecture/overview.md)) and
the standing checks: the Duplex acceptance test, CI green on `main`, and the pilot's smoke checks after every deploy
([../operations/pilot.md](../operations/pilot.md)).

**For the business (not yet validated):** firms pay per seat (Q1); their models are good enough that most quantities
come from them (Q2). Both need pilot firms ([roadmap.md](roadmap.md#open-questions)).
