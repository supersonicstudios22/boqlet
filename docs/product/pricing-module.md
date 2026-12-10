# Pricing module

The pricing module is **built and optional**. It adds what a firm needs to price a BoQ: its own pricebooks and an
estimate per BoQ (F20), a circle of vendors with their own accounts and price lists (F17), and offer requests that send
part or all of a BoQ to vendors and compare their offers (F11). We supply no market prices: every price was typed or
imported by a firm or a vendor (P33).

**Switching it on.** Three switches, all needed:

- The platform: `BOQLET_MODULES_PRICING_ENABLED=true` on the Java backend (`com.boqlet.pricing.PricingConfiguration`).
  Off, none of the module's beans exist, `/pricing/**` answers `404` like any unknown route and the core runs alone.
- The app: built with `MODULE_PRICING=1` (`apps/app/next.config.ts`), which bundles `src/modules/pricing` and the
  `/vendor` area.
- The org: the plan entitlement `pricingModule` (a feature key the module registers, [plans and
  limits](plans-and-limits.md)). No seeded plan has it; the platform admin sets it on a plan or an org override. Off
  for an org (P32): every pricing route answers `404`, the screens are hidden (the app follows `GET /me`
  `modules.pricing.orgs`), the data stays stored and reappears when switched on again, and vendors see that firm as
  "paused".

**The core never depends on it** (P36). It has its own backend package, database schema (`pricing`, migrated from
`db/migration-pricing` after the core), contract (`packages/pricing-api/openapi-pricing.yaml`) and frontend folder. It
reads core data only through the core read interface and appears in core screens only through extension points
(`sheet.selectionActions`, `boq.workspaceTabs`, `settings.orgSections`, `admin.sections`). The boundary and its checks
are in [modules](../architecture/modules.md). CI builds and tests the core with the module removed on every change.

**Status.** No further work and no QA are planned for it. The module's own suite is `tests/modules` (`node tests/run.mjs modules`, against the local stack).
Not built: see [known limitations](known-limitations.md#product-app-java-backend-worker) ("Pricing module").

**Flows.** FL-4, pricebooks and the firm's estimate: a library editor creates a pricebook in org settings › Pricing,
downloads the empty CSV template, fills it, uploads, reviews and saves; an estimator opens the BoQ's Pricing tab,
"Fill remembered prices", "Pick a price" for the rest (matches remembered), exports the priced BoQ; on the next project
the same item numbers price themselves. FL-5, offer requests: a member invites a vendor (email, company, trades); the
vendor signs up from the email, keeps a pricebook and chooses which list this firm sees; an estimator selects sections
in the sheet, "Request offers", picks vendors and an optional deadline, sends; the vendor fills from their pricebook,
picks the rest and submits (or uses the Excel workbook); the estimator compares the offers with the estimate and copies
a vendor's rates into it; when the BoQ changes, "Send update" and the vendors confirm their prices.

## F11 Offer requests and offers

The firm sends the whole BoQ, or a part, to one or more of its vendors (F17) and gets priced offers back, filled from
the vendors' own pricebooks where they can; it compares them side by side and may take their rates into its estimate
(F20). There are no formal tenders: no packages, sealed bids or award; choosing a contractor happens outside the app
(P34).

| Concept | Meaning | Code name |
|---|---|---|
| Offer request | What the firm sends: name, message, optional deadline, the frozen lines it covers. | `OfferRequest` |
| Request line | A frozen copy of a BoQ line: position no., item number, item text, unit, quantity, notes. | `OfferRequestLine` |
| Update | A new frozen set of lines after the BoQ changed (update 0 is the first send). | `OfferRequest.currentUpdate` |
| Offer invitation | One vendor's invitation to one request. | `OfferInvitation` |
| Offer | A vendor's priced answer: a rate per line, notes, qualifications, valid until. | `Offer`, `OfferLine` |

Firm side (lead, estimator and approver see, send, update and close requests; a viewer gets `403`):

1. **Send.** "Request offers" is a selection action of the sheet (F06): the ticked lines or the whole BoQ; the API
   also takes section codes and elements. The dialog chooses 1 to 50 vendors from the directory (filtered by trade),
   the name, message, an optional deadline and whether partial offers are allowed (default on). Inviting a new vendor
   inline (`invite`), the item-text classification (`textSystem`, P14; default the run's first classification), the
   currency (default the project's) and sending a saved version (`revisionId`) are API-only. **Send** reads the lines
   of the BoQ's current run through the core read interface and freezes them in the module's tables with position
   numbers (P30) and item texts (BR-40); the vendors are notified. With the org setting `offersFromSavedVersionsOnly`
   (default off) only a saved version can be sent.
2. **While open.** The Offers tab shows the status per vendor (invited, viewed, declined with a reason, submitted);
   submitted offers are visible at once. **Remind**, remove or add vendors. "The BoQ changed since this was sent" is
   computed when the request is read (its run against the BoQ's current run, D203); **Send update** freezes the same
   selection again (update n+1), tells the vendors what changed (added, removed, quantity changed) and turns their
   offers into drafts with rates carried over where line key and unit are the same (BR-43). **Close** (or
   automatically at the deadline, a module task every 5 minutes), **extend** (reopens), **cancel**.
3. **Compare.** `GET /pricing/offer-requests/{id}/comparison`: per line the request's no., item text, unit and
   quantity, each vendor's rate and amount, the lowest and median rate and the firm's estimate (F20) when there is
   one; totals per vendor and a ranking (complete offers first). Flags: a missing rate on a line with a quantity, a
   rate beyond the request's deviation threshold from the median (default 30 %, 0 to 1000), the lowest per line,
   vendor notes. "Fill missing rates with the median" is a view, never saved. **Use these rates** copies all of a
   vendor's rates, or one line's, into the estimate with the source "offer from {vendor}, {date}"; it needs the
   estimate's edit roles (lead, estimator) and a request in the project's currency.

Vendor side (`/vendor`):

1. **Invitation.** Email and in-app notice, to `/vendor/requests/{invitationId}`. A vendor not yet linked gets the
   vendor invitation first (F17 §2).
2. **Requests list** (`/vendor/requests`): every request from every linked firm, with firm, name, deadline and status
   (new, viewed, submitted, declined, closed).
3. **Request page.** Firm, message, deadline; the lines (flagged ones show "quantity to be confirmed") with a rate, the
   amount (recomputed by the backend) and a note. **Fill from my pricebook** (F20 §3) prefills the lines with a
   remembered match for this firm; for the others the vendor picks an item from their own pricebooks (remembered for
   this firm) or types a rate; matching is never guessed (P33). General notes, qualifications, valid-until date; a
   pricebook in another currency is converted with an exchange rate the vendor enters once per request. **Submit**
   (every line with a quantity needs a rate unless partial offers are allowed), **withdraw** or edit and resubmit
   while open, **decline** with an optional reason.
4. **Excel round-trip.** The request workbook is written by the module: a protected .xlsx with a hidden line key column
   and open Rate and Note columns. The vendor fills it in and uploads it (.xlsx or .csv); the import is synchronous,
   reads the file with the engine's table reader, matches by line key (or a unique position number when the key
   column was dropped) and puts the rates into the draft with a report. Excel never submits by itself.
5. **After an update:** a banner says what changed; rates carried over by line key and unit; changed lines marked.
6. **After close:** read-only.

Also: one currency per request. Rates keep up to 4 decimals; amounts round to the currency's minor units (BR-47). Two
requests may hold the same line; each is independent. A vendor sees only the lines sent to them and nothing else of
the firm; every firm route and another vendor's invitation answer `404` (BR-46). Notifications (`pricing.*`, F13): the
firm when an offer is submitted or declined; the vendor when a request is sent, updated, reminded or closed. API:
`openapi-pricing.yaml`, `/pricing/boqs/{boqId}/offer-requests`, `/pricing/offer-requests/*`,
`/pricing/offer-invitations/*` (firm) and `/pricing/vendor/requests/*` (vendor).

**Acceptance** (cited as F11-AC1…):
- AC1 An estimator sends two sections to two vendors with no deadline; each vendor sees exactly those lines and
  nothing else of the firm, within a minute.
- AC2 With remembered matches for this firm, "Fill from my pricebook" prefills those lines; the others stay empty
  until the vendor picks or types a rate.
- AC3 After the BoQ changes, "Send update" re-freezes the lines, notifies the vendors and carries their rates over by
  line key and unit.
- AC4 The comparison shows every vendor's rates, totals, lowest and median per line and the firm's estimate; "Use these
  rates" copies them into the estimate with the source shown.
- AC5 An offer workbook filled in LibreOffice and in Excel imports with 100 % of lines matched.

## F17 Vendors

A firm's contractors and suppliers get **vendor accounts**, linked to every org that invited them. A vendor keeps
their own pricebooks (F20) and decides which one each firm may see; firms use those prices in their estimates and send
offer requests (F11). A vendor is the third kind of access (P28): a person with an ordinary boqlet account (the core's
sign-in and session) and a vendor profile, never an org member and never a seat; one person can be a member and a
vendor at once. Vendors see only what is sent to them (BR-46, BR-55).

| Concept | Meaning | Code name |
|---|---|---|
| Vendor account | A user with a vendor profile: company, trades, contact. Free. | `User.vendorProfile` |
| Vendor link | A vendor in one org's directory: invited, active, removed. Each org sees only its own link. | `VendorLink` |
| Shared price list | The one pricebook a vendor shows to one linked firm, or none. | `VendorLink.sharedPricebookId` |

1. **Vendor directory** (org settings › Pricing). A table of the org's vendors: company, contact, email, trades (the
   org's own labels), status (invited, active), the shared price list (or "not shared"), requests sent, offers
   received, last activity; search and a trade filter. **Invite vendor** (email, company, contact, trades) emails a
   link valid 30 days, which can be resent; an email that already has a vendor account is just linked. A vendor's row
   opens the list they share, read-only, below the table. **Edit** the org's labels; **remove** the link (past requests
   and offers stay, the shared list is no longer visible). Who: every org role invites and edits while the org setting
   `membersCanInviteVendors` is on (default), otherwise owner and admin; removing is owner and admin. Everyone in the
   org sees the directory and the shared lists.
2. **Vendor sign-up and the vendor area** (`/vendor`). The invitation opens `/vendor/invite/{token}`, a signed-in page.
   A person without an account gets the core's sign-up link with the same token (the core's set-password accepts an
   open vendor invitation, `CoreModule.accountInvitation`); with an identity provider instead of native sign-in they
   sign up there first. Accepting needs the signed-in email to be the invited one (`409 email_mismatch`). The area:
   home (linked firms, open requests, pricebooks); **Linked firms** (`/vendor/firms`): per firm the one price list it
   sees (default none), and "Leave"; **Profile** (`/vendor/profile`): name, company, trades, phone; the vendor's own
   pricebooks (F20 §1).
3. **Turning the module off, or removing it.** Off for an org: the Vendors, Pricing and offer screens and actions are
   hidden, the data stays, vendors see the firm as "paused". Off for the platform: no vendor sign-ups and no vendor
   area. The module can also be removed without touching the core (P36).

Also: a vendor linked to two orgs sees both separately and may share a different list with each; neither org sees the
other's link, lists, requests or offers. A vendor who deletes a shared list leaves the firm's link "not shared"; rates
already taken into an estimate stay with their source and date. The admin console has a Vendors section. API:
`openapi-pricing.yaml`, `/pricing/orgs/{orgId}/vendors`, `/pricing/vendor-links/*`, `/pricing/vendor-invitations/*`,
`/pricing/vendor/profile`, `/pricing/vendor/firms/*`.

**Acceptance** (cited as F17-AC1…):
- AC1 A member invites a vendor; the vendor signs up from the email and shows as active in the directory.
- AC2 A vendor linked to two orgs shares list A with one and nothing with the other; each org sees exactly that and
  neither sees the other's link.
- AC3 Switching the module off for an org hides every vendor and pricing screen and answers `404` on their endpoints;
  switching it on again shows the same data.

## F20 Pricebooks and pricing

Firms and vendors keep their prices in pricebooks and pull from them instead of typing rates for every BoQ (P33). A
firm prices its own BoQ on a pricing screen separate from building it: pricing never changes a quantity, line or
classification (BR-02) and never touches the IFC to BoQ flow. Vendors price offer requests the same way.

| Concept | Meaning | Code name |
|---|---|---|
| Rate list | The firm's rate per item code and unit from a date (D199). | `RateList` |
| Pricebook | A named list of priced items owned by an org or a vendor, in one currency. | `Pricebook` |
| Pricebook item | Ref, description, unit, rate, trade/tags, price date, notes. | `PricebookItem` |
| Estimate | The firm's priced view of one BoQ: a rate per line, its source, totals. | `Estimate`, `EstimateLine` |
| Remembered match | "For this item, use that pricebook item", saved on a pick and reused. | `PriceMatch` |

1. **Pricebooks** (firm: org settings › Pricing; vendor: `/vendor/pricebooks`). A list (name, currency, items, last
   updated); an owner may keep several. The editor is a plain table: ref, description, unit, rate, trade, price date
   (set when the rate changes, editable), notes; add, edit, delete, search. Every rate change keeps the previous rate
   and date in the item's history. **Import:** download the pricebook (or an empty template) as CSV (`items.csv`),
   edit, upload .xlsx or .csv: the engine's table reader reads it in the firm's number format, and the changes (added,
   changed, removed) and the problems by row and column are shown for review before anything is saved; a number that
   reads two ways is a row problem (D326). **Copy** a pricebook. Who edits firm pricebooks: owner, admin, library
   editor, and members when the org setting `membersCanEditPricebooks` is on (default off); a vendor edits their own.
2. **Pricing a BoQ** (BoQ workspace › Pricing tab, added through `boq.workspaceTabs`; the Sheet tab stays quantities
   only). Columns: no. (P30), item text, unit, quantity (read-only), **rate**, amount, **source** (pricebook and ref,
   "offer from {vendor}", the rate list, or "manual"), price date; section subtotals, a total and an optional tax
   percentage. A line is priced by its own rate, else its remembered match (shown "remembered"), else the rate list.
   **Fill remembered prices** makes the remembered prices the lines' own, so a later pricebook change doesn't move
   them. **Pick a price** searches the org's pricebooks and the list each active vendor shares with it, filtered to the
   line's unit, with text search; each result shows owner, ref, description, unit, rate and price date; a pick sets
   the rate and remembers the match; nothing is guessed (P33). **Type a rate**, **use offer rates** (F11 §3), or
   **clear**. One currency per estimate, the project's: a price in another currency is refused (`409
   currency_mismatch`) or the line is flagged. A price date older than the org setting `stalePriceMonths` (default
   12, 1 to 120) is flagged. The estimate follows the BoQ by line key: quantity changes recompute amounts, new lines
   appear unpriced and are counted, removed lines leave. On the core event `version.saved` the module freezes its own
   copy for that version. Who: lead, estimator and approver see it, lead and estimator edit; a confirmed BoQ's
   estimate is read-only.
3. **Remembered matches.** Firm: keyed by the line's item number in the org's grouping classification plus unit
   (stable across projects), or without one its normalised text plus unit; shared by the whole org. Vendor: the same
   key kept per firm, pointing to the vendor's own item, used by "Fill from my pricebook" (F11). A match whose item was
   deleted is dropped from prefill; matches can be reviewed and removed, those pointing nowhere listed first.
4. **Vendors' price lists seen by a firm.** From the directory (F17) a firm opens the list a vendor shares with it,
   read-only and searchable; it appears in "Pick a price". The firm never sees a vendor's other lists.
5. **Exports.** The priced BoQ is the core's working workbook with the Rate column filled (D199, through the generic
   hook `CoreModule.workbookRates`), for a lead, estimator or approver; it is listed for the whole project on the
   Exports tab. The issue workbook never carries the firm's rates. The offer request workbook and its import: F11
   vendor side §4; the pricebook CSV: §1.

Also: every rate, percentage and exchange rate is sent to the API as a plain number with a point (`1250.5`); a comma
is refused (D326). A unit mismatch on a pick needs a confirmation and is flagged. A list no longer shared leaves its
rates in the estimate with their source. API: `openapi-pricing.yaml`, `/pricing/orgs/{orgId}/pricebooks`,
`/pricing/pricebooks/*`, `/pricing/orgs/{orgId}/rates`, `/pricing/orgs/{orgId}/price-search`,
`/pricing/orgs/{orgId}/price-matches`, `/pricing/boqs/{boqId}/estimate` (and `/lines/batch`, `/fill-remembered`,
`/export`); the vendor's `/pricing/vendor/pricebooks`, `/pricing/vendor/price-search`, `/pricing/vendor/price-matches`.

**Acceptance** (cited as F20-AC1…):
- AC1 A firm imports a 500-item pricebook, reviews and saves; a later upload with 3 changed rates shows exactly those 3
  changes.
- AC2 On the Duplex BoQ, prices picked for 10 lines prefill those 10 lines as "remembered" in a second project with
  the same item numbers.
- AC3 "Pick a price" shows the firm's own pricebooks and only the lists vendors share with this firm, filtered to the
  line's unit.
- AC4 A quantity change in the BoQ (a new run or a line edit) updates the amount on the Pricing tab; new lines appear
  "without a price".
- AC5 No quantity, line or classification changes when an estimate is edited (BR-02 extended to pricing).
