# QA results · EXP · Exports, edits import and share links

Agent: wave 1, 2026-12-06. Stack: main at 0be8ff1b, production app build, local Docker backend.

All scripts use one helper module, `scripts/QA-S-14x-exp-lib.mjs`. It holds:
- the area's fixture: an org; a lead, estimator, approver and viewer, all added through invitations; a project with S05; the BoQ "Exp A" with the `acme-cost-codes` classification; a quantity edit with a reason, an excluded line and a manual line; saved version A; and a later working run
- export download
- the readers

Workbooks are read with openpyxl and the IFC with IfcOpenShell, both from `engine/.venv` (`-I -X utf8`). PDFs are read with Git for Windows' `pdftotext` (xpdf 4, `-raw`), plus a scan of the inflated streams for `/MediaBox` and fonts.

## Scenario results

| Scenario | Title | Result | Evidence | Bugs | Notes |
|---|---|---|---|---|---|
| QA-S-140 | Run Excel, working profile, matches the sheet | pass | `scripts/QA-S-140-144-exports.mjs` (27/27); `scripts/QA-S-14x-change-report.mjs` (6/6); `screenshots/QA-S-140-sheet.png`, `QA-S-140-exports-tab.png`; `evidence/QA-S-140-144-exports.json` | — | Exported from the Exports tab as the estimator. All 7 sheets. Every line's Ref, unit and quantity equal `/lines`. The Excel order equals the sheet's order (rows collected by scrolling the virtual grid). The edited line shows the engine value and the reason. The excluded line is only on "Excluded lines". The manual line is present. The 18 subtotals (count, unit, sum) equal grouped `/lines` (BR-63). Decimals follow TF-055. Landscape, 1 page wide, header row repeated. File name `…_run20261206-HHMMSS.xlsx`. Download gives 302; anonymous gets 401, another org 404. The change report's Excel matches `/diffs/{id}/lines` and the Summary counts |
| QA-S-141 | Issue profile with and without the Calculation sheet | pass | `scripts/QA-S-140-144-exports.mjs` (27/27) | — | The Cover has firm, client, project, BoQ, version and date. Visible sheets: Cover and BoQ, plus Calculation when asked. Line keys sit in hidden column I and on the veryHidden `_boqlet` sheet, which also holds the BoQ id for the import. No uuid in a visible cell. The `~storey` sections (including "Several storeys" and "No storey") match `/lines?groupBy=~storey`; Ref stays the classification's position |
| QA-S-142 | CSV, PDF, dimension sheet and IFC cost schedule | fail | `scripts/QA-S-140-144-exports.mjs` (21/21, `1,234.56` org); `scripts/QA-S-142-147-sr.mjs` (7/8, `1.234,56` org) | EXP-5 | **CSV:** BOM; `,` or `;` by decimal mark; 44 lines equal to the totals. **PDF:** 28 A4-landscape pages, each with firm, project, BoQ and "Page n of m"; Noto Sans; Cyrillic "Ограда градилишта" and "Čačak" print; every Ref, quantity and subtotal is printed. **Dimension sheet:** each squaring equals the line quantity, with the elements under each measured line. **IFC4:** one IfcCostSchedule, 18 section items and 44 line items, 0 IfcCostValue, SI units (t written as kg). The only failure is the number format in the edit notes |
| QA-S-143 | A saved version's Excel is its frozen file | fail | `scripts/QA-S-140-144-exports.mjs` (11/12); `screenshots/QA-S-143-viewer-exports.png`; `evidence/QA-S-140-144-exports.json` (`aExports`) | EXP-2 | The frozen file is byte-identical over 3 downloads (API, and the viewer's UI download), also after another profile was exported. A viewer may export (J01). Its lines equal A's. The failing check is the recorded kind of A's working export |
| QA-S-144 | The sheet's Excel never exports a stale run | pass | `scripts/QA-S-140-144-exports.mjs` (9/9); `screenshots/QA-S-144-ask.png`, `QA-S-144-generated.png` | — | The dialog asks. The last run's Cover says "Not included: Changes made after this run (…): answers, line edits". "Generate and export" exports the new quantity. The Exports tab's own "Export Excel" doesn't ask, but its Cover says what it leaves out, so nothing is left out silently |
| QA-S-145 | Free-plan watermark on exports and share pages | fail | `scripts/QA-S-145-watermark.mjs` (28/30); `screenshots/QA-S-145-share-free.png`, `QA-S-145-share-professional.png`; `evidence/QA-S-145-watermark.json` | EXP-3 | On Free, the working and issue workbooks and the share page's Excel carry "Made with boqlet (Free plan)" in every sheet's header and never in a cell, and the share page shows the badge (`madeWithBadge: true`). On Professional, none of these appear. The failures: the PDF and the dimension sheet have no Free-plan mark |
| QA-S-146 | Imperial project exports | pass | `scripts/QA-S-146-imperial.mjs` (9/9); `evidence/QA-S-146-imperial.json` | — | Units ft2, yd3, ft and tn. The Excel equals `display` exactly (2-dp format), with subtotals in the shown units. CSV and PDF are rounded to the 2 decimals the Excel shows. The IFC is in SI; kg is off by less than 1e-4 from the round trip (889.99994 for 0.89 t) |
| QA-S-147 | Edits import: Excel out, edited, back in | fail | `scripts/QA-S-142-147-sr.mjs` (32/33); `screenshots/QA-S-147-review.png`, `QA-S-147-applied.png`, `QA-S-147-wrong-file.png`; `evidence/QA-S-142-147-sr.json` | EXP-1 | **Read and propose:** `12,75` is read as 12.75 (A-30). Exactly 5 proposals: quantity, description in Cyrillic, unit (sent with the current quantity), move and exclusion. Plus 1 manual line in its group (TF-051). Nothing is applied before Apply. Each quantity change and deletion asks for a reason. Audited as `edits.imported`. **Refused with a reason:** `.xlsm` (also when renamed `.xlsx`), a CSV renamed `.xlsx`, an empty file (400 `invalid_file`), a truncated zip, a PDF, another BoQ's workbook. **Access:** viewer 403; saved version 409 `revision_locked`. The failing check: applying an imported change erases the line's earlier edit |
| QA-S-148 | Create a share link and open it as a visitor | pass | `scripts/QA-S-148-153-shares.mjs` (38/38); `screenshots/QA-S-148-share-dialog.png`, `QA-S-148-visitor.png`, `QA-S-148-detail.png`, `QA-S-148-3d.png`; `evidence/QA-S-148-153-shares.json` | — | **Links:** one made in the UI (pinned; detail, 3D and Excel on; 30 days) and one made through the API, pinned to A. The token is stored as a 32-byte hash and never listed. **Visitor page:** `noindex` with `Referrer-Policy: no-referrer`; API answers are no-store. It shows every line of A, the edited and excluded marks, the legend, positions equal to the app's, and a decimal comma. Search works; the detail opens by mouse and by Enter; the 3D view turns on drag. **Excel download:** equals A's lines by Ref (the public workbook has no line keys). **Data:** no names, emails, reasons, decisions or firm ids. **Isolation: 28 probes, no leak.** The probes: another BoQ's key or text; foreign runId and boqId parameters; forged and foreign cursors; models 0, 2, -1 and abc; a signed geometry URL carrying another object's path (403). With detail, 3D or Excel off, those endpoints answer 404 |
| QA-S-149 | "Latest saved" links follow new saves | pass | `scripts/QA-S-148-153-shares.mjs` (7/7); `screenshots/QA-S-149-working-note.png` | — | The link moves from A to B when B is saved, and its lines equal B's. A pinned working-run link shows the working note |
| QA-S-150 | Edit, expire, revive and revoke a link | fail | `scripts/QA-S-148-153-shares.mjs` (21/22); `screenshots/QA-S-150-expired-row.png`, `QA-S-150-gone.png` | EXP-4 | **Expiry:** a past expiry gives 400 `invalid_body`. An expired link gives 404 and "This link is no longer available". A later expiry revives it, through the API only. **Revoking:** the estimator gets 403 on the lead's link and 204 on their own (F18 "revoke a link one created"); the viewer gets 403; the approver can revoke; editing a revoked link gives 409 `invalid_transition`; an expired link can be revoked. Unknown, expired and revoked tokens give identical 404 bodies. The browser logs the expected 404 as a console error on the gone page; this is inherent, not a bug |
| QA-S-151 | Public links switched off for the org | pass | `scripts/QA-S-148-153-shares.mjs` (13/13); `screenshots/QA-S-151-dialog-off.png`, `QA-S-151-create-while-off.png` | — | **Off:** the link gives 404 and is listed `suspended`. Create gives 409 `public_links_off`. The dialog shows "Public links are switched off for this organisation. An owner or admin can switch them on in Settings › General." (`role=alert`). **Back on:** the link works again; one that expired in the meantime stays 404 and `expired`. A partial settings PATCH keeps the number format. A member can't switch it |
| QA-S-152 | Who may share what (approval, saved-only, archived) | pass | `scripts/QA-S-148-153-shares.mjs` (18/18) | — | **Approval required:** 403 `approval_required_for_share` (`required: approver`), and `shareWorking: false`. **Saved versions only:** 403 `saved_versions_only` for all three roles; sharing A works. **No run:** 409 `no_run`. **Archived:** 409 `boq_archived` on create and on edit; revoke gives 204. Links made earlier keep working (a known limitation) |
| QA-S-153 | Org-wide share links page | pass | `scripts/QA-S-148-153-shares.mjs` (10/10); `screenshots/QA-S-153-org-links.png` | — | The owner and the admin see every link (2 projects; the count equals the DB's). The estimator gets 403 and an outsider 404. The admin revokes a link from the page, audited as `share_link.revoked` |

**Totals:** 9 pass, 5 fail, 0 blocked.

## Bugs

### EXP-1 · Applying an imported edit replaces the line's whole stored edit (the quantity edit and its reason are lost, an excluded line comes back)

- **Severity:** critical. A quantity in the BoQ changes without anyone asking for it.
- **Role:** lead or estimator, any plan.
- **Scenario:** QA-S-147.
- **Related gap:** none known.
- **Steps:**
  1. Edit a line's quantity with a reason (the area fixture uses `quantity = q*1.5+0.125`, reason "Excel review 1").
  2. Export the working Excel.
  3. In Excel, change only that line's description.
  4. Import the file and apply the description proposal.
  5. Read the line's override from `boq_overrides` or `/lines`.
- **Script:** `docs/review/qa/scripts/QA-S-142-147-sr.mjs`, check "applying a description edit keeps the line's earlier quantity edit".
- **Expected:** the stored edit gains `d` and keeps `q` and its reason. The contract for `/boqs/{id}/overrides/batch` says "Omitted fields are not edited".
- **Actual:** `{"before":{"q":12.75,"reason":"Excel review 1"},"after":{"d":"Temeljni zid, opis iz Excela"}}`. The line goes back to the engine quantity and the reason is gone.
  - A probe with the same call showed the same for exclusions: a quantity edit sent for an excluded line drops `excluded`. The line comes back into the totals, and the formwork derived from it grows.
  - The sheet itself doesn't show the bug, because it merges client-side before sending (`apps/app/src/features/boq-sheet/edits.ts`, `withChange`/`batchFor`).
  - The import review sends only the imported fields (`apps/app/src/features/exports/edits-import.tsx`, apply → `{...o.edit}`).
- **Evidence:** `evidence/QA-S-142-147-sr.json` (`keepsEdit`); `screenshots/QA-S-147-applied.png`.
- **Suspected cause:** `services/api/src/main/java/com/boqlet/api/boq/Adjustments.java:76-104` builds the edit from the request alone. `storeOverride` (around :349) then writes it with `ON CONFLICT … DO UPDATE SET edit = excluded.edit`, which replaces the whole edit.
- **Suggested fix:** merge on the server: read the stored edit, overlay only the fields the request carries, and keep `excluded`, `q` and the reasons unless they are sent explicitly (null clears a field). This covers the import and any other API client.
- **Regression test:** a Java test on the batch endpoint: store `{q, reason}`, send `{d}`, expect `{q, reason, d}`; store `{excluded}`, send `{q, reason}`, expect `excluded` kept. Also `tests/scenarios/edits-import.test.ts`: import a description change on a quantity-edited line and assert that the quantity and reason survive.

### EXP-2 · A saved version's working Excel is recorded as the issued workbook ("BoQ (saved)")

- **Severity:** medium.
- **Role:** any member who may export.
- **Scenario:** QA-S-143.
- **Related gap:** none known.
- **Steps:**
  1. Save version A.
  2. On A's run, export `{format: "xlsx", profile: "working"}` (the API, or the Exports tab with the working profile).
  3. List A's exports.
- **Script:** `docs/review/qa/scripts/QA-S-140-144-exports.mjs`, check "a saved version's working export is a run export, not the issued file".
- **Expected:** the working workbook is kind `boq_xlsx`, and only the frozen issue file is `issued_boq_xlsx`.
- **Actual:**
  - Both files are kind `issued_boq_xlsx`, and the Exports tab lists both as "BoQ (saved)".
  - Because of the kind, Maintenance never purges the working file (`Maintenance.java:131`), it goes into the org data export (`OrgDataExportWriter.java:121`), and its download is audited as an issued download.
  - The frozen file itself stays correct and byte-identical.
- **Evidence:** `evidence/QA-S-140-144-exports.json` (`aExports`: `[{kind: issued_boq_xlsx, name: …_working.xlsx}, {kind: issued_boq_xlsx, name: ….xlsx}]`); `screenshots/QA-S-143-viewer-exports.png`.
- **Suspected cause:** `services/api/src/main/java/com/boqlet/api/exports/BoqExports.java:258`: `frozen ? "issued_boq_xlsx" : "boq_xlsx"`. Here `frozen` means "the run belongs to a saved version", not "this is the frozen issue file".
- **Suggested fix:** use `issued_boq_xlsx` only for the file frozen at save time, and record any export made on demand as `boq_xlsx`, also for a saved version's run.
- **Regression test:** a Java test: save a version, export the working profile on its run, and assert kind `boq_xlsx` and that exactly one `issued_boq_xlsx` exists.

### EXP-3 · The Free-plan watermark is missing from the PDF and the dimension sheet

- **Severity:** medium. This is a plan boundary: Free output must say it was made on the Free plan.
- **Role:** any member of a Free org.
- **Scenario:** QA-S-145.
- **Related gap:** none known.
- **Steps:**
  1. On a Free org, export the run's PDF and dimension sheet.
  2. Read every PDF page's text and the dimension sheet's header and footer.
- **Script:** `docs/review/qa/scripts/QA-S-145-watermark.mjs`, checks "Free PDF is marked on every page" and "Free dimension sheet is marked".
- **Expected:** "Made with boqlet (Free plan)" on every PDF page and in the dimension sheet's header, as in the workbooks. Nothing on Professional.
- **Actual:**
  - PDF: 0 of 28 pages carry the mark.
  - The dimension sheet has no header or footer and no print setup.
  - The Free workbooks and the share page are correct.
- **Evidence:** `evidence/QA-S-145-watermark.json`.
- **Suspected cause:**
  - `engine/ifc_boq/export_formats.py:218`: `watermark = "WORKING" if working else ("SAMPLE" if meta.get("watermark") else None)` never prints the Free-plan text, and a working PDF gets no plan mark at all.
  - `export_dimsheet` (around `export_formats.py:394`) writes no header or footer.
- **Suggested fix:** pass the plan mark to the PDF writer separately from the WORKING/SAMPLE stamp and print it in each page's footer. Give the dimension sheet the same header, footer and print setup as the BoQ workbook.
- **Regression test:** engine tests: with `meta.watermark` set, every PDF page's text and the dimension sheet's `oddHeader` contain the Free-plan text, and both are absent without it.

### EXP-4 · An expired share link can't be revived from the share dialog

- **Severity:** medium. The API supports it, and Q46 says to revive by setting a later expiry.
- **Role:** lead, or whoever may edit the link.
- **Scenario:** QA-S-150.
- **Related gap:** none known.
- **Steps:**
  1. Let a link expire (the script moves `expires_at` into the past on its own row).
  2. Open the share dialog.
- **Script:** `docs/review/qa/scripts/QA-S-148-153-shares.mjs`, check "the share dialog offers to edit an expired link's expiry (revive it, Q46)".
- **Expected:** the expired row offers Edit, so the user can set a new expiry.
- **Actual:** the row shows "Expired" with no Edit button (`{"editButtons":0,"status":"expired"}`). Revoke is the only action. `PATCH` with a later `expiresAt` through the API turns the link active again.
- **Evidence:** `screenshots/QA-S-150-expired-row.png`; `evidence/QA-S-148-153-shares.json`.
- **Suspected cause:** `apps/app/src/features/shares/share-dialog.tsx:237`: `link.permissions?.edit && link.status !== "expired"` hides Edit on expired links.
- **Suggested fix:** show Edit on expired links, limited to the expiry. Saving a future date revives the link.
- **Regression test:** a browser test: an expired link's row has Edit, a new expiry is saved, and the row turns active.

### EXP-5 · Edit notes in exports ignore the org's decimal comma

- **Severity:** low.
- **Role:** any member of an org whose number format is `1.234,56`.
- **Scenario:** QA-S-142.
- **Related gap:** the known limitation that line notes are still English (language only; this bug is about the number format).
- **Steps:**
  1. Set the org's number format to `1.234,56`.
  2. Edit a quantity.
  3. Export the PDF (with calculation), the Excel and the CSV.
- **Script:** `docs/review/qa/scripts/QA-S-142-147-sr.mjs`, check "edit notes use the org's decimal mark".
- **Expected:** the numbers in the notes use a decimal comma, like the quantities beside them ("64,42 → 96,755").
- **Actual:**
  - PDF note: "quantity edited: 64.42 96.755". The arrow is also lost in the PDF font.
  - PDF calculation: "Edited quantity: 96.755 m2".
  - Excel Notes column: "quantity edited: 64.42 → 96.755; Reason…".
  - The CSV Notes column is the same.
  - The quantity columns themselves are correct.
- **Evidence:** `evidence/QA-S-142-147-sr.json`.
- **Suspected cause:** the note text is built in the engine with Python's default float formatting, not with the org's number format.
- **Suggested fix:** format the numbers in notes with the same formatter as the quantity cells. In the PDF, use an arrow glyph the embedded font has.
- **Regression test:** engine test: with `numberFormat = "1.234,56"`, the edit note contains "64,42" and no "64.42".

## Notes

- **Not changed:** no platform settings. Only my own orgs' settings were touched (numberFormat; publicLinksAllowed toggled and restored; approvalRequired and shareOnlySavedVersions toggled and put back off).
- **Stored time:** moved only on my own `share_links.expires_at` rows.
- **Job rows:** I set `cancel_requested = true` on 3 queued parse jobs of my own orgs (QA Exp Firm, QA Exp SR Firm, QA Exp Free Firm) while the queue was congested. I reported this to the orchestrator, and after its message I made no further writes to the jobs table.
- **API outage:** in the middle of the run the API answered 500 for a while (`HikariPool … CannotGetJdbcConnectionException`, DB pool exhausted). I waited until `/plans` answered 200 and reran sequentially. The cause was outside this area.
- **Rate limit:** the public share limit in the code is 300/min per (address, token) (`BOQLET_PUBLIC_SHARE_REQUESTS_PER_MINUTE` default), plus 50 tokens per address. The area notes say 60/min. The scripts never flooded, and no 429 was seen.
- **Excel subtotal unit:** the unit is written only beside a sum (deliberate, per a comment in `export_xlsx.py`), while the sheet also shows "item" or "sum" on unit-only groups. Noted, not filed.
- **Forged `_boqlet` id:** a workbook with a forged id gives an empty report with no problem listed. Nothing is applied, but a message would help.
- **Create while links are off:** the share dialog still offers Create, though it shows the alert, and the API refuses with 409.
- **Share page Excel:** generated per link variant rather than from the frozen file. It matches A's lines.
- **LibreOffice:** rendering checks of the workbooks come from CI, as the brief says; they were not run here.
- **Engine queue:** it was heavily congested (100+ parses), so the scripts wait up to 45 minutes per job.
