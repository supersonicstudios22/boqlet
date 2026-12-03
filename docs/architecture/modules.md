# Core and modules: the pricing module is removable

The product has a **core** and, for now, one **module**: **pricing** (P36). The core is what the
product is: models → BoQ → editing → versions → export and share, with the Library, accounts,
billing and the admin console. The pricing module (vendors F17, offer requests F11, pricebooks
and estimates F20) is secondary: it can be switched off per org or platform, and it must be
possible to **delete it from the codebase without changing a line of core code**.

## State today (WP-D15, WP-D16: the module is built)

| Part | Built? |
|---|---|
| Contract `packages/pricing-api/openapi-pricing.yaml` and its generated client | Yes (linted by `npm run api:lint`). Implemented: settings, the rate list (D-60); pricebooks, their import and CSV download, price search, remembered matches and the estimate with its edits, tax, frozen versions and export (D-61, F20); vendors, their invitation, profile, firms, pricebooks and the admin list (D-62, F17); offer requests, offers, the request workbook and its import, the comparison and "Use these rates" (D-63, F11). Not built (`404`): `template.xlsx`, offer request attachments, the comparison's export |
| Java module `com.boqlet.pricing` | Yes: registers through Spring Boot's auto-configuration list (`META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports`), only with the platform flag `boqlet.modules.pricing.enabled` (`BOQLET_MODULES_PRICING_ENABLED=true`); its HTTP shapes are hand-written records after `openapi-pricing.yaml` (`PricingApi`). Migrations `V1` rate list, `V2` pricebooks and estimates, `V3` vendors (profiles, links, vendor-owned pricebooks, vendors' matches), `V4` offer requests, invitations and offers |
| Schema `pricing`, location `db/migration-pricing` | Yes: the module migrates it itself (`PricingSchema`, history table `pricing.pricing_schema_history`) after the core's Flyway, which never sees it. Not under `db/migration`: no core version number is taken |
| Frontend `apps/app/src/modules/pricing` | Yes (the "or" of the table below; no separate package): registered in `src/modules.ts` behind `MODULE_PRICING=1`, messages `messages/<locale>/pricing.json` named in `src/module-namespaces.ts`, the vendor area's first URL segment in `next.config.ts` (`MODULE_AREAS`); everything it shows loads on demand |
| Java SPI (`com.boqlet.api.extension`: `CoreModule`, `CoreModules`, `CoreEvents`, `ModuleTasks`, `ModuleMail`) | Yes; `CoreModule.workbookRates` (D-60) fills the working workbook's Rate column; WP-D16 added `accountInvitation` (a module's emailed invitation the core's set-password accepts, for an account kind), `reservedSlugs` (an area's URL segment no org may take) and `ModuleMail` (a module's own email to any address, rendered by its template when due) |
| Plan entitlement `pricingModule` (boolean) | Yes, from the module (`entitlementKeys`); the platform admin sets it on a plan or as an org override |
| Core events | `version.saved` freezes a saved version's estimate (`EstimateVersions`); the others are not used (an offer request compares its frozen lines with the BoQ's current run when it is read, rather than on `run.completed`) |
| Module tasks | `close-due-offer-requests` (every 5 minutes): open requests past their deadline close |
| Engine `sheets/pricing/`, `pricing.*` jobs | No: the Rate column is filled by the core export from `meta.rates`; a pricebook import reads the file with the engine's generic table reader |
| Boundary checks | ArchUnit `CoreArchitectureTest` (core code) and `CoreTestsArchitectureTest` (core tests) never depend on `com.boqlet.pricing..` / `com.boqlet.modules..`; the ESLint `no-restricted-imports` rule (BR-41): `@/modules/*` only in `src/modules.ts`, `@ifc-boq/pricing-api` only in `src/modules/`; `PricingSwitchTest` (no bean without the flag); the core's error-code and audit-action tests read the core's package only. CI's `core-only` job builds and tests the core with the module removed (below) |

Extension points in use: `nav.orgItems`, `boq.workspaceTabs` (Pricing, Offers), `sheet.selectionActions` (Request
offers), `settings.orgSections` (Pricing: rate list, pricebooks, vendors, settings), `area.routes` (`/vendor`),
`account.kinds` (`vendor`: home `/vendor` for a vendor in no org), `admin.sections` (Vendors), `notifications.kinds`
(`pricing.offer_*`), `admin.metrics`, `me.extensions`, `audit.actions`, `entitlements.keys`. Not used yet:
`sheet.lineBadges`, `project.overviewCards`.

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
| **Tests** | the core suites | separate suites; **the core suites run and pass with the module absent** (CI's `core-only` job); the module's suite `tests/modules` runs nightly with the module on (`module-suite`) |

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
| `account.kinds` | an account kind with its own home after sign-in (`CoreModule.accountKind`; an emailed invitation the core's set-password accepts, `CoreModule.accountInvitation`) | vendor accounts |
| `admin.sections` | a section of the admin console at `/admin/{path}` | Vendors (accounts with counts) |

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
  (`en` and `sr`; `en-XA` is generated from `en` and git-ignored, so it goes if present and isn't regenerated without
  `en/pricing.json`) and the module's lines in `src/modules.ts`, `src/module-namespaces.ts` and `next.config.ts` (`MODULE_AREAS`); delete
  `services/api/src/main/java/com/boqlet/pricing`, its tests (`src/test/java/com/boqlet/pricing`),
  `db/migration-pricing` and the line in the auto-configuration list; delete `packages/pricing-api`
  and `tests/modules`; drop the schema `pricing`; remove `pricingModule` from plans and overrides. The core builds, migrates and passes
  its suites unchanged. `scripts/remove-modules.mjs` does exactly this list in a checkout (and fails if a
  path or line it names has moved, so update both together); CI's `core-only` job runs it on every change and then
  `typecheck`, `lint`, `test:app`, `build:app` and the API's `mvn verify`, so the boundary can't erode (G-037).

## The vendor access kind: security review (WP-D16)

A vendor is the third kind of access (P28), built inside the module on the core's own sign-in. Reviewed for WP-D16:

| Question | How it is answered | Checked by |
|---|---|---|
| Who is a vendor? | A person with a boqlet account (core `users`, native sign-in, one active session, BR-54) and a row in `pricing.vendor_profiles`, made only by accepting a firm's invitation. Never an org member: no membership row is written, so every core route treats a vendor as any non-member (`404`) | `VendorBoundaryTest` (no profile: `404`), `pricing-vendors.test.ts` (`GET /me` has no memberships) |
| What does a vendor reach? | `/pricing/vendor/*` and `/pricing/vendor-invitations/*`, each checking the profile first (`PricingAccess.vendor`), and their own pricebooks (`Pricebooks.readable`/`editable` by owner). Every vendor read is keyed on the vendor's user id through the firm's link to them (`OfferStore.invitationOf`, `Vendors.ownLink`, `PriceMatches.listVendor`); another vendor's invitation, link, offer, match or pricebook is `404` | `VendorBoundaryTest`, `pricing-offers.test.ts` F11-AC1 |
| What does a vendor see of a firm? | The firm's name, and of a request sent to them its name, message, deadline, currency and the current update's frozen lines (position, item number and text, unit, quantity), nothing else: no models, elements, explanations, estimate, other vendors or offers (BR-46) | `pricing-offers.test.ts` F11-AC1 (fields of a line, firm routes `404`) |
| What does a firm see of a vendor? | Its own link (its labels, the vendor's name and email) and the one pricebook the vendor shares with it, read-only, only while the link is active and the module on; changing it is `403`. Never the vendor's other lists, matches or offers to other firms (BR-55) | `VendorBoundaryTest`, `pricing-vendors.test.ts` F17-AC2 |
| The invitation token | HMAC-SHA256 over the link and a nonce with the server's invitation secret: never stored (only its SHA-256), not in the email outbox (the email derives it again), 30 days, replaced on resend, cleared on accept or removal. Accepting needs the signed-in account's email to be the invited one (`409 email_mismatch`) | `VendorTokensTest`, `VendorBoundaryTest` |
| Account creation from the invitation | The core's set-password asks the modules (`CoreModule.accountInvitation`) when a token is neither a setup link nor an org invitation; the module answers the address only for an open, unexpired invitation of an active org with the module on. The token proves the address as an org invitation's does; an address that has an account signs in instead (set-password refuses an existing address) | `pricing-vendors.test.ts` F17-AC1 (local stack) |
| Rate limits, enumeration | Invitations: 20 an hour per org (`RateLimits`), as the core's. Unknown or malformed tokens are `404`; the preview needs a session | `VendorBoundaryTest` |
| Writes after the deadline | An offer changes only while its request is open and before its deadline, and while the firm's link is active (BR-45) | `VendorBoundaryTest`, `pricing-offers.test.ts` |
| The admin console | `GET /pricing/admin/vendors`: platform admins only (`404` otherwise), with the core console's second-factor rule; counts only (BR-57) | `pricing-vendors.test.ts` |

Residual risks, accepted: a vendor's email address is visible to every member of a linked firm (as an invitee's is);
a vendor's account is a full boqlet account (they could create an org of their own, as anyone with an account may).
