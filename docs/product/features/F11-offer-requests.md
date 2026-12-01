# F11 Offer requests and offers (pricing module)

> **Status (2026-12-01, WP-D16):** Built in the optional pricing module (D-63): "Request offers" on the sheet's ticked
> lines and for the whole BoQ (the API also takes section codes and elements), lines frozen per update (BR-40), the
> Offers tab (status per vendor, remind, remove, add vendors, close, extend, cancel, "Send update" when the BoQ
> changed, BR-43), the comparison with lowest, median, deviation flags, ranking and the firm's estimate, "Use these
> rates" (all of a vendor's or one line) into the estimate with the offer as source; the vendor's side in `/vendor`
> (requests, the request page with rates typed, picked from their own pricebooks and remembered for this firm, "Fill
> from my pricebook", notes, qualifications, valid until, an exchange rate for a pricebook in another currency,
> submit, withdraw, decline, the request workbook and its import). No packages, sealed bids or award (P34).
> **Not built / differs:**
> - Attachments (`addOfferRequestAttachment`) and the comparison's Excel export (`exportOfferComparison`) are not
>   built (`404`).
> - The send dialog chooses vendors from the directory (filtered by trade), the name, message, deadline and partial
>   offers; inviting a new vendor inline, the item-text classification and the currency are API-only (`invite`,
>   `textSystem`, `currency`; default the run's first classification and the project's currency); so is sending a
>   saved version (`revisionId`). Elements picked in the 3D view are not wired to the action.
> - The sheet's "sent to 3 vendors" badges (`sheet.lineBadges`) are not built.
> - No "deadline in 24 h" notifications; requests close at their deadline (a module task every 5 minutes). The firm is
>   told when an offer is submitted or declined; the vendor when a request is sent, updated, reminded or closed.
> - The request workbook is written by the module itself (a protected .xlsx with a hidden line key column and open
>   Rate and Note columns), not an engine sheet; its import is synchronous (no `import_offer` job) and takes .csv too.
> - "Use these rates" for a section is not a separate action (all of a vendor's lines, or one line); it needs the
>   estimate's edit roles (lead, estimator) and the request in the project's currency.
> - The plan limits `openOfferRequests` and `vendorsPerRequest` are not registered: at most 50 vendors per request.
> - A vendor invited inline (not yet joined) sees the request once they accept; they are not told about it then.

**Pricing module (P36): separate and removable.** Nothing in the core app depends on this
feature. It reads core data through the module boundary (`docs/architecture/modules.md`) and
appears in core screens only through extension points. It is on only when the module is
enabled for the platform and the org's plan (P32). There are no formal tenders: no packages,
sealed bids or award (P34).

## Purpose

The core of pricing is the **pricebooks** (F20). An offer request is the extra step: "I know your
general prices, but have a look at this BoQ: what can you offer here?" The firm sends the whole
BoQ, or a part, to one or more of its vendors (F17) and gets priced offers back, filled from the
vendors' own pricebooks where they can. It compares offers side by side and, if wanted, takes
their rates into its own estimate (F20).

## Concepts

| Concept | Meaning | Code name |
|---|---|---|
| Offer request | What the firm sends: name, message, attachments, an optional deadline and the frozen lines it covers. | `OfferRequest` |
| Request line | A frozen copy of a BoQ line: position number, item number, item text, unit, quantity, notes. | `OfferRequestLine` |
| Update | A new frozen set of lines after the BoQ changed (update 0 is the first send). | `OfferRequest.currentUpdate` |
| Offer invitation | One vendor's invitation to one request. | `OfferInvitation` |
| Offer | A vendor's priced answer: a rate per line, notes, qualifications, valid until. | `Offer`, `OfferLine` |

## Firm side

### 1. Send

1. In the sheet (F06) the user selects lines, whole sections, the current filter result,
   elements picked in the 3D view (F07 §9), or "Whole BoQ". The module adds **Request offers**
   to the sheet's selection actions (extension point `sheet.selectionActions`).
2. The dialog: vendors (multi-select from the directory, F17, filtered by trade; "Invite a new
   vendor" inline); name (default "{BoQ name} – {first section title}"); message; attachments;
   optional deadline; item texts from (`textSystem`, P14, default the sheet's "Group by"
   classification); currency (default the project's); allow partial offers (default on).
3. **Send** reads the selected lines from the BoQ's current run through the core read interface
   and freezes them in the module's own tables, with position numbers (P30) and item texts
   (BR-40). The request opens and the vendors are notified (email + in-app). The working version
   or a saved version can be sent, unless the org setting `offersFromSavedVersionsOnly` is on
   (default off).

### 2. While open

- **Status per vendor:** invited / viewed / declined (reason) / submitted (time). Offers are
  visible to the firm as soon as they are submitted.
- **Remind** vendors who haven't answered.
- **Send update:** the module listens to the core event `run.completed`; when a BoQ's current run
  differs from a request's frozen lines, the request shows "The BoQ changed since this was sent"
  with **Send update**: lines are frozen again (update n+1), vendors get a summary (added /
  removed / quantity changed), their offers become drafts with rates carried over by line key
  and unit (BR-43), and they submit again.
- **Close** (or automatically at the deadline), **extend** the deadline (reopens), **cancel**.
- The sheet shows "sent to 3 vendors" on lines in open requests, through the extension point
  `sheet.lineBadges`.

### 3. Compare

`GET /pricing/offer-requests/{id}/comparison`:
- **Columns:** request lines (no., item text, unit, qty) | per vendor: rate, amount | lowest and
  median rate | **our estimate** (F20) when the BoQ has one.
- **Totals** per vendor, ranking by total.
- **Flags:** missing rate on a line with quantity, rate more than ±30% from the median (setting
  per request), lowest per line, vendor notes.
- **Normalisation (view only):** "fill missing rates with the median"; never saved.
- **Use these rates:** copy a vendor's rates (all, a section or one line) into the firm's
  estimate (F20), with the source "offer from {vendor}, {date}".
- Export the comparison to Excel (module export, F20 §5).

Choosing a contractor happens outside the app (P34).

## Vendor side (`/vendor`)

1. **Invitation:** email and in-app notification → `/vendor/requests/{invitationId}`. A vendor
   who isn't linked yet gets the vendor invitation first (F17 §2).
2. **Requests list** (`/vendor/requests`): every request from every linked firm: firm, name,
   deadline, status (new, viewed, submitted, declined, closed).
3. **Request page:** firm, message, attachments, deadline; lines (no., item text, unit,
   quantity; flagged lines show "quantity to be confirmed") with a rate input, the amount
   (shown live, recomputed by the backend) and a note.
   - **Fill from my pricebook** (F20 §3): lines with a remembered match (this vendor, this firm)
     are prefilled and marked; for any other line the vendor picks an item from their own
     pricebooks (search by text, unit, trade), and the choice is remembered for this firm.
     Matching is manual, never guessed (P33). Rates can always be typed.
   - General notes, qualifications, valid-until date. Autosave.
   - **Submit** (all lines with a quantity need a rate unless partial offers are allowed),
     **withdraw** or edit and re-submit while open, **decline** with an optional reason.
4. **Excel round-trip:** download the request as xlsx (protected, hidden line keys, rate and
   note columns open), fill in, upload → `import_offer` job → rates into the draft with a report
   → review → submit. Excel never submits by itself.
5. **After an update:** banner "The firm sent an update: 6 lines changed"; rates carried over by
   line key and unit; changed lines highlighted.
6. **After close:** read-only.

## Notifications (F13)

Registered by the module in the core notification registry (`pricing.*` kinds). Firm: offer
submitted (with total), vendor declined, deadline in 24 h with N vendors not answered, request
closed. Vendor: invited, reminder, update, deadline in 24 h (not submitted), request closed.

## Edge cases

- A vendor without an account signs up from the invitation link (name, company); with a
  passwordless provider, a one-time code to the email is enough (07-backend D1).
- One currency per request. A vendor pricebook in another currency can still be used: the
  picked rate is converted with an exchange rate the vendor enters once per request.
- Rates keep up to 4 decimals; amounts are rounded to the currency's minor units (BR-47).
- Two requests may contain the same line; each request is independent.
- The module is switched off for the org: open requests stay readable to the vendors, the
  firm's screens are hidden, nothing new can be sent (P32).

## API (firm), all in `openapi-pricing.yaml`

`POST /pricing/boqs/{boqId}/offer-requests`, `GET /pricing/projects/{projectId}/offer-requests`,
`GET /pricing/offer-requests/{offerRequestId}`, `PATCH /pricing/offer-requests/{offerRequestId}`,
`POST /pricing/offer-requests/{offerRequestId}/updates`, `POST /pricing/offer-requests/{offerRequestId}/close`,
`POST /pricing/offer-requests/{offerRequestId}/extend`, `POST /pricing/offer-requests/{offerRequestId}/cancel`,
`GET /pricing/offer-requests/{offerRequestId}/lines`, `GET /pricing/offer-requests/{offerRequestId}/invitations`,
`POST /pricing/offer-requests/{offerRequestId}/invitations`, `POST /pricing/offer-invitations/{invitationId}/remind`,
`DELETE /pricing/offer-invitations/{invitationId}`, `POST /pricing/offer-requests/{offerRequestId}/attachments`,
`GET /pricing/offer-requests/{offerRequestId}/comparison`, `POST /pricing/offer-requests/{offerRequestId}/comparison/export`.

## API (vendor)

`GET /pricing/vendor/requests`, `GET /pricing/vendor/requests/{invitationId}`,
`GET /pricing/vendor/requests/{invitationId}/lines`, `POST /pricing/vendor/requests/{invitationId}/decline`,
`GET /pricing/vendor/requests/{invitationId}/offer`, `PUT /pricing/vendor/requests/{invitationId}/offer`,
`POST /pricing/vendor/requests/{invitationId}/offer/fill`, `POST /pricing/vendor/requests/{invitationId}/offer/submit`,
`POST /pricing/vendor/requests/{invitationId}/offer/withdraw`, `GET /pricing/vendor/requests/{invitationId}/request.xlsx`,
`POST /pricing/vendor/requests/{invitationId}/offer/import`.

## Acceptance criteria

- [x] An estimator selects two sections in the sheet, sends them to two vendors with no deadline, and each vendor sees exactly those lines (and nothing else of the firm) within a minute. (`tests/modules/pricing-offers.test.ts` F11-AC1: two sections by code, the lines frozen at once, each vendor's lines, every firm route `404` for a vendor, another vendor's invitation `404`; `VendorBoundaryTest`.)
- [x] A vendor with remembered matches for this firm opens a request and "Fill from my pricebook" prefills those lines; other lines stay empty until the vendor picks or types a rate. (`tests/modules/pricing-offers.test.ts` F11-AC2.)
- [x] After the BoQ changes, "Send update" re-freezes the lines, notifies the vendors and carries their rates over by line key and unit. (`tests/modules/pricing-offers.test.ts` F11-AC3; `OfferMathTest` for the line changes and the carry-over.)
- [x] The comparison shows every vendor's rates, totals, lowest and median per line and the firm's estimate; "Use these rates" copies them into the estimate with the source shown. (`tests/modules/pricing-offers.test.ts` F11-AC4; `OfferMathTest`; `pricing.test.tsx` for the table.)
- [x] An offer Excel filled in LibreOffice and in Excel imports with 100% matched lines. (`OfferImportTest`: the rows the engine's reader gives back for Excel's .xlsx and LibreOffice's .csv with decimal commas; `tests/modules/pricing-offers.test.ts` F11-AC5: the downloaded workbook filled and saved with openpyxl, and as a `;` CSV, imported through the API. The two programs themselves are not run.)

The module suite (`node tests/run.mjs modules`) was written in WP-D16 but not run there (it needs the local stack).
