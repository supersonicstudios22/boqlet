# Core and modules: the pricing module is removable

The product has a **core** and, for now, one **module**: **pricing** (P36). The core is what the
product is: models → BoQ → editing → versions → export and share, with the Library, accounts,
billing and the admin console. The pricing module (vendors F17, offer requests F11, pricebooks
and estimates F20) is secondary: it can be switched off per org or platform, and it must be
possible to **delete it from the codebase without changing a line of core code**.

## State today (WP-D15: the module's first slices are built)

| Part | Built? |
|---|---|
| Contract `packages/pricing-api/openapi-pricing.yaml` and its generated client | Yes (linted by `npm run api:lint`). Implemented: settings, the rate list (D-60); pricebooks, their import and CSV download, price search, remembered matches and the estimate with its edits, tax, frozen versions and export (D-61, F20). Vendors, offer requests, the vendor area and `template.xlsx` (F11, F17) answer 404 until WP-D16 |
| Java module `com.boqlet.pricing` | Yes: registers through Spring Boot's auto-configuration list (`META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports`), only with the platform flag `boqlet.modules.pricing.enabled` (`BOQLET_MODULES_PRICING_ENABLED=true`); its HTTP shapes are hand-written records after `openapi-pricing.yaml` (`PricingApi`) |
| Schema `pricing`, location `db/migration-pricing` | Yes: the module migrates it itself (`PricingSchema`, history table `pricing.pricing_schema_history`) after the core's Flyway, which never sees it. Not under `db/migration`: no core version number is taken |
| Frontend `apps/app/src/modules/pricing` | Yes (the "or" of the table below; no separate package): registered in `src/modules.ts` behind `MODULE_PRICING=1`, messages `messages/<locale>/pricing.json` named in `src/module-namespaces.ts`; everything it shows loads on demand |
| Java SPI (`com.boqlet.api.extension`: `CoreModule`, `CoreModules`, `CoreEvents`, `ModuleTasks`) | Yes; `CoreModule.workbookRates` (D-60) fills the working workbook's Rate column |
| Plan entitlement `pricingModule` (boolean) | Yes, from the module (`entitlementKeys`); the platform admin sets it on a plan or as an org override |
| Core events | `version.saved` freezes a saved version's estimate (`EstimateVersions`); the others are not used yet |
| Engine `sheets/pricing/`, `pricing.*` jobs | No: the Rate column is filled by the core export from `meta.rates`; a pricebook import reads the file with the engine's generic table reader |
| Boundary checks | ArchUnit `CoreArchitectureTest` (core code) and `CoreTestsArchitectureTest` (core tests) never depend on `com.boqlet.pricing..` / `com.boqlet.modules..`; the ESLint `no-restricted-imports` rule (BR-41): `@/modules/*` only in `src/modules.ts`, `@ifc-boq/pricing-api` only in `src/modules/`; `PricingSwitchTest` (no bean without the flag); the core's error-code and audit-action tests read the core's package only. **No "core only" CI job** yet (a todo, below) |

How to switch it on locally: `BOQLET_MODULES_PRICING_ENABLED=true npm run local:up` (the API container),
`MODULE_PRICING=1 npm run dev -w @ifc-boq/app` (the app), then set `pricingModule: true` for the org
(admin console › the org › entitlement overrides, or on its plan). The module's suite:
`node tests/run.mjs modules` against that stack (`BOQLET_TARGET=local`).

The phases-1–3 mock API had a pricing plugin; it went with the mock (P53). The tables below are
the design the module follows.

## The rule

**Dependencies point one way: the module depends on the core, never the reverse.** No core
code, table, schema, test, screen or API shape names a pricing concept. The module plugs into
the core only through the extension points and events below.

## Boundary, per layer

| Layer | Core | Pricing module |
|---|---|---|
| **API contract** | `openapi.yaml` | `openapi-pricing.yaml`, every path under `/pricing/`, its own tags. It may `$ref` core schemas (UserRef, Error, RunLine); core never refs it |
| **Frontend** | `apps/app` core routes and components | `apps/app/src/modules/pricing` (built; a `packages/pricing-ui` package was the alternative), registered at startup through the extension registry; its screens are the Pricing tab and the org settings section `/{org}/settings/pricing` (the vendor area `/vendor/*` comes with WP-D16); its own i18n namespace `pricing` |
| **Backend (Java)** | core modules (`orgs`, `projects`, `boqs`, …) | one module `pricing` with its own controllers, services and Policy. Talks to the core only through the core's public service interfaces (`BoqReadService`, `NotificationRegistry`, `AuditRegistry`, `EntitlementService`, `ExportDataService`) and core events |
| **Database** | core tables | Postgres schema `pricing` (tables `pricing.rates`, `pricing.settings`, `pricing.pricebooks`, …). Foreign keys only **from** `pricing` **to** core tables (`orgs`, `users`, `boqs`, `boq_revisions`), with `ON DELETE CASCADE` (`SET NULL` for people). Its own Flyway location (`db/migration-pricing`) and history table, migrated by the module, so it can be left out. Dropping the schema leaves the core intact |
| **Engine (Python)** | parse, run, preview, diff, core exports | pricing spreadsheets in `engine/ifc_boq/sheets/pricing/` (offer request xlsx, offer import, comparison, pricebook template, priced BoQ) behind job types `pricing.*`; the core worker loads them only if present |
| **Tests** | the core suites | separate suites; **the core suites run and pass with the module absent** (a CI job "core only" to add once the module exists) |

## Extension points the core offers (generic, no pricing in their names)

| Extension point | What a module can add | Used by pricing for |
|---|---|---|
| `nav.orgItems` | an entry in the org's left navigation | Vendors, Pricebooks |
| `boq.workspaceTabs` | a tab in the BoQ workspace | Pricing (estimate), Offers |
| `sheet.selectionActions` | an action on selected lines / sections / elements | Request offers |
| `sheet.lineBadges` | a small badge on lines, from a module query | "sent to 3 vendors" |
| `settings.orgSections` | a section in org settings | pricing settings (stale price age, member editing) |
| `project.overviewCards` | a card on the project overview | open offer requests |
| `area.routes` | a separate area with its own layout and sign-in routing | the vendor area `/vendor` |
| `notifications.kinds` | notification kinds with i18n keys and email templates | `pricing.*` kinds (F13) |
| `audit.actions` | audit action names | `pricing.*` actions |
| `entitlements.keys` | limits and features in the plan table | `pricingModule`, `openOfferRequests`, `vendorsPerRequest` |
| `admin.metrics` | counters and funnel steps in the admin console (F19) | vendors, pricebooks, offer requests |
| `me.extensions` | extra fields on `GET /me` under a module key | `{pricing: {vendor: true, linkedFirms: 3}}` |
| `account.kinds` | an account kind with its own home after sign-in | vendor accounts |

Each extension point is a small typed registry in the frontend and an interface in the
backend. An empty registry is valid: the core renders and works with no modules.

## Core events the module listens to

`run.completed {boqId, revisionId, runId}`, `version.saved {boqId, revisionId, runId, label}`,
`boq.confirmed`, `boq.reopened`, `project.archived`, `org.deleting`, `user.deleted`,
`line_edits.changed {boqId, lineKeys}`. Delivered in-process (Java application events) and on
the same transaction commit; the module's handlers never block or fail a core transaction.

## Core read interface the module uses

- `BoqReadService`: lines of a run (key, position number, item number per classification, item
  text, unit, quantity, source, flags), selection resolution (codes, line keys, element GUIDs →
  line keys), the current run of a BoQ, saved versions.
- `ExportDataService`: the BoQ workbook data (rows, groups, header) so the module can produce the
  priced BoQ in the same layout.
- `IdentityService`: users, org membership and roles; the module keeps vendor profiles and links
  itself.

## Switching off and removing

- **Off for an org** (plan entitlement or org flag): module routes return `404` for that org,
  extension points render nothing, events are ignored for its BoQs, data is kept.
- **Off for the platform** (`boqlet.modules.pricing.enabled` unset or false; the app built without
  `MODULE_PRICING=1`): the module isn't registered at all; `/pricing/**` is an unknown route.
- **Removal checklist:** delete `apps/app/src/modules/pricing`, `apps/app/messages/*/pricing.json`
  and the module's lines in `src/modules.ts` and `src/module-namespaces.ts`; delete
  `services/api/src/main/java/com/boqlet/pricing`, its tests (`src/test/java/com/boqlet/pricing`),
  `db/migration-pricing` and the line in the auto-configuration list; delete `packages/pricing-api`
  and `tests/modules`; drop the schema `pricing`; remove `pricingModule` from plans and overrides. The core builds, migrates and passes
  its suites unchanged. Once the module exists, a CI job must build and test the core without it
  on every change, so the boundary can't erode (not in `ci.yml` today).
