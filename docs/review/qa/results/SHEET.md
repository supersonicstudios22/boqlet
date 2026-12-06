# QA results · SHEET · BoQ sheet, editing, grouping, viewer

Agent: wave 1, 2026-12-06. Stack: main at 0be8ff1b, production app build, local Docker backend.

## Scenario results

| Scenario | Title | Result | Evidence | Bugs | Notes |
|---|---|---|---|---|---|
| QA-S-105 | Sheet: grouping, subtotals, sort, density, wrap, columns | fail | `scripts/QA-S-105-grouping.mjs` (19/20); `screenshots/QA-S-105-header-s01-1440.png`, `QA-S-105-*.png` | SHEET-12 | grouping by code / storey / measured as / none shows all 44 lines with identical quantities (BR-02); mixed-unit groups (B.01, B.02 m²+m³) have no subtotal; the excluded line is out of B.03's count (3) and subtotal (51.08 = sum); only the grid scrolls at 1440×900 (C-01); sort by quantity descending inside every group; Unit column dragged 72→138 px and resized by keyboard; density and wrap kept on the server per user (back on another device); widths kept per BoQ in the browser (F06: another browser has its own; back after reload); sort is not kept after a reload (not specified). Seed observation confirmed: on a fresh S01 BoQ that needs input the header's figures, notices and actions overlap at 1440×900 (SHEET-12) |
| QA-S-106 | Line detail: "How it is calculated" | pass | `scripts/QA-S-106-line-detail.mjs` (16/16); `screenshots/QA-S-106-decided-line.png`, `QA-S-106-show-in-3d.png`, `QA-S-106-to-confirm.png`; `evidence/QA-S-106-detail.json` | — | viewer: read-only sheet; formula "[Area]: area (main, gross) - [Openings][all]", "78.83 m²", element inputs with source ("Net area 49.201 m² · mean of its two measured faces · the file said 38.406 m² (PSet_Revit_Dimensions.Area)"), "Per Estimator One's decision of Dec 6, 2026: the value measured from the geometry"; Show in 3D focuses the line's 4 elements; "To confirm" filter finds the 5 lines of `stats.flaggedLines`; all 44 lines in the grid by default. The rounding step shows "-0.00399 m²" (its own difference, not a bug) |
| QA-S-107 | Edit every kind; undo; positions | fail | `scripts/QA-S-107-edits.mjs` (24/26); `evidence/QA-S-107-positions.json`; `screenshots/QA-S-107-*.png` | SHEET-7 | quantity (reason required, dialog can't confirm empty), description, unit m²→m, bulk move of two ticked lines (numbered B.01.4/.5), drag onto a line (sortAfter, renumbered), exclude with reason (number removed) and restore (number back), undo ×2, all-or-nothing batch (`400 invalid_quantity`, nothing stored), regenerate keeps all 4 edits with the engine's value. A line can only be dropped *after* another (no way to drag a line to the top of its section) — noted, not filed |
| QA-S-108 | Line edits through the API-only endpoints | pass | `scripts/QA-S-108-override-api.mjs` (17/17); `evidence/QA-S-108-orphan.json` | — | set/list/remove as the batch; no reason → `400 reason_required`; unit alone → `409 unit_needs_quantity`; unknown key → `orphan_override` question at the next run, the edit kept; viewer `403`. The orphan question quotes the raw line key (`walls \| QA ghost type … \| True \|  \| m2`), see Notes |
| QA-S-109 | Manual lines: number, formula, template; edit and remove | fail | `scripts/QA-S-109-manual-lines.mjs` (20/23); `screenshots/QA-S-109-run-failed-bad-formula.png`, `QA-S-109-code-list-open.png` | SHEET-4, SHEET-5, SHEET-6 | number, `building.gross_volume / 100` (10.11), `line(key) * 0.1`, `LINES("walls","m2")` (599.8 = sum of wall lines) evaluated by the engine after Generate; the dialog checks formulas through the API (engine), `__import__("os")…` refused; self-reference flags the line ("circular reference"); PATCH/DELETE `/manual-items` work; manual lines marked "M" |
| QA-S-110 | Import lines from CSV and Excel | fail | `scripts/QA-S-110-import-lines.mjs` (12/13); `evidence/QA-S-110-import.json`; `screenshots/QA-S-110-*.png` | SHEET-8 | CSV and .xlsx of 20 made-up rows + 1 bad unit: columns guessed, "Row 22: \"furlong\" is not a unit boqlet knows", 20 manual lines each, codes applied, `1,234.50` read in the org's format (1,234.56) as 1234.5 and refused in an org whose thousands mark is U+202F ("the decimal mark is \".\" in this firm's numbers, not \",\"") — right (A-30); Unicode kept; re-importing the identical file is refused "Another manual line already has this id." |
| QA-S-111 | Decimal comma and point, boundary values | fail | `scripts/QA-S-111-decimal.mjs` (13/27); `evidence/QA-S-111-values.json`; `screenshots/QA-S-111-sr.png`, `QA-S-111-en.png` | SHEET-1, SHEET-2, SHEET-3 | `12,5`, `12.5`, `0` read right in both orgs; empty marks "to confirm" (by design); `-3`, `abc`, `1e309` send nothing (but silently) |
| QA-S-112 | Very long and pasted text | fail | `scripts/QA-S-112-long-text.mjs` (16/17); `evidence/QA-S-112-text.json`; `screenshots/QA-S-112-sheet.png`, `QA-S-112-share.png` | SHEET-11 | API: 10,001 characters → `400 invalid_body` (no 500); the cell editor's `maxLength` cuts a 10,001-character paste to 10,000 silently; three Excel cells (tabs) and two pasted rows stay in the one description, no spill; Serbian Latin/Cyrillic/emoji/HTML-looking text stored, shown, exported (every sheet of the workbook) and shared exactly; HTML never rendered (no `<b>`, no `<img>`, no script); three-line clamp with Wrap text |
| QA-S-113 | Stale and orphan edits after a model change | fail | `scripts/QA-S-113-stale-orphan.mjs` (13/14); `evidence/QA-S-113-questions.json`; `screenshots/QA-S-113-stale-line.png`, `QA-S-113-questions.png` | SHEET-13 | S05 v2 made by the script with IfcOpenShell (the three 435 mm foundation walls removed; one window and its opening removed from a brick wall, +4.4 %): the wall line keeps its 270 edit, `stale: true`, a non-blocking `stale_override` worded "the engine gave 267.16 m2 when it was edited and gives 278.86 m2 now. The edit (270 m2) still applies." (G-035); the sheet marks it (`data-stale`); "keep" holds and clears the mark at the next run; the vanished line is not in the run and its edit is an `orphan_override` question, cleared by restoring the edit. The orphan question names the line by its raw key (SHEET-13) |
| QA-S-114 | Co-editing: presence, live edits, same-line conflicts | fail | `scripts/QA-S-114-coediting.mjs` (13/15 at a 400 ms gap; 15/15 with `QA_GAP_MS=1000` or `3000`); `evidence/QA-S-114-coedit.json`; `screenshots/QA-S-114-*.png` | SHEET-9 | avatars "ET"/"SL" with names in labels; editing marker on the line; A's edit reaches B in 2.3 s (SSE); the later edit wins on the server and on A's sheet; no merge across lines; B's avatar gone 0.2 s after closing the tab (no DELETE /presence request seen by Playwright on close: the presence ends through the event stream closing — passes the user-visible check) |
| QA-S-115 | Viewer tab: selection, colour modes, section, storeys, isolate, box select | fail | `scripts/QA-S-115-viewer.mjs` (24/25); `evidence/QA-S-115-viewer.json`; `screenshots/QA-S-115-*.png` | SHEET-14 | WebGL software-rendered (SwiftShader); S05 ready in 2.2 s, a pick 0.75 s, a mode change ~1.2 s. A picked element lists exactly the lines whose trace holds it, and opens the sheet on a line; `?line=` lists and highlights its 12 elements (O3 both ways). Coverage / code / source / edited legends use only design-token colours, also in dark mode (C-55, G-021); a legend entry selects its elements. Section box (6 faces) cuts the model; storey filter (Level 1 101, Level 2 93, Roof 7, T/FDN 14 of 215); Show all; Isolate (1 of 215); Hide (214). Shift-drag in the sheet's model pane: "41 lines from 211 elements", "Select these lines" ticks 41, move to "D.01 External walls" (no "Facade" in ACME) sends exactly 41 (`overrides/batch` 200). Shared filters set in 3D: IfcWall 13/44 and a wall type 2/44 lines, the same on the sheet; no material menu (no line keyed by a material); "changed since A" 3/44 in both. The Viewer tab shows saved edits only after Generate (SHEET-14) |
| QA-S-116 | Command palette (Ctrl+K) | pass | `scripts/QA-S-116-palette.mjs` (17/17); `screenshots/QA-S-116-*.png` | — | project, BoQ, model, preset, line by text and by code, element by 8 GlobalId characters (7 find none), "Excel" action; a line opens its BoQ with the detail, an element the Viewer (`?tab=viewer&guids=…`, focus 1); a viewer of one project never sees the other (palette and `GET /orgs/{o}/search`) |
| QA-S-117 | The "not in the models" notice | pass | `scripts/QA-S-117-not-in-models.mjs` (10/10); `screenshots/QA-S-117-*.png` | — | plain BR-12 text; counts 35 measured · 4 derived · 0 manual · 5 to confirm = the run; collapse saved as `preferences.notInModelsCollapsed`, collapsed in a second browser, another person unaffected |
| QA-S-118 | 5,000-line sheet (browser-grouped) | fail | `scripts/QA-S-118-119-large.mjs` with `QA_ONLY=118` (11/12); `evidence/QA-S-118-timings.json`; `screenshots/QA-S-118-5k-sheet.png` | SHEET-10 | Built as the plan says first (an Import lines of 5,000 rows: that held the API ~4 min, SHEET-10), then by batches of ≤ 1,000 manual lines (1,000 in 8.6 s, gate 5 s: fails), a UI Import lines of 300 rows (read 1.3 s, apply 1.1 s), Generate (344 lines) and the run inflated to 5,000. First row 0.9–2.2 s across runs (G-055's 4 s gate not hit); all 5,000 in the grid, 24–25 rows drawn while scrolling top to bottom (worst frame 31–132 ms); typing in search: longest task 0–50 ms; search "Door ironmongery k5 00023" → 14 lines in 29–40 ms; sort by quantity 146–166 ms; an edit 117–200 ms. Measured with other agents running |
| QA-S-119 | 25,000-line sheet (server-grouped) | fail | `scripts/QA-S-118-119-large.mjs` with `QA_ONLY=119` (17/18); `evidence/QA-S-118-119-timings.json`; `screenshots/QA-S-119-groups.png`, `QA-S-119-after.png` | SHEET-12 | Duplex run inflated to 25,000 lines: opens server-grouped in 0.9–3.4 s (first open of a run slower: it is indexed), groups collapsed with subtotals (mixed units none); a group's first 500 lines in 0.4–1.2 s with "more"; detail 0.9–1.1 s; an edit with reason 0.35–0.5 s; a group tick 0.2–0.5 s (keys from `/lines/keys`); search "Bearing Footing" 569 lines, ticked by group, moved and excluded with exactly 569 lines sent (3.0 / 2.8 s; 6.1 / 4.9 s under load, see SHEET-10); drag saves `sortAfter`; a manual line is listed as pending, no "Not found" (G-057); group by storey / measured as on the server (0.4–1.2 s); the IFC class set in the Viewer is named "Not applied above 20,000 lines: IFC class" (known limitation). The header's "25,000 lines" overlaps "✓ COMPLETE" (SHEET-12) |
| QA-S-218 | A lines page carries summaries; a line's detail carries its trace | pass | `scripts/QA-S-218-lines-payload.mjs` (21/21); `evidence/QA-S-218-payload.json`; `screenshots/QA-S-218-detail.png` | — | 44-line Duplex page: 1,646 bytes/line (summary: guid, quantity, model per element) vs 4,489 with `include=trace`; detail adds name, note, inputs, element log |

## Bugs

### SHEET-1 · A quantity typed with the firm's thousands separator is read as a decimal (÷1000), and the firm's own format is refused
- **Severity:** critical
- **Role:** estimator, lead, owner (anyone who edits lines)
- **Scenario:** QA-S-111
- **Related gap:** —
- **Steps to reproduce:** 1. Org with number format `1,234.56` (Settings → number format; the plan's `qa-sheet` org); open a BoQ sheet. 2. Double-click a measured line's quantity, type `1,234`, Enter, give a reason. 3. Same in an org with `1.234,56` (Serbian): type `1.234`. 4. Type `1,234.56` (resp. `1.234,56`), the format the sheet itself displays. 5. Same values in "Add line" → quantity.
- **Script:** `docs/review/qa/scripts/QA-S-111-decimal.mjs` (fails: `en: "1,234" is read as 1234`, `sr: "1.234" is read as 1234`, `en: "1,234.56" is read as 1234.56`, `sr: "1.234,56" is read as 1234.56`, and the four `manual line quantity` checks)
- **Expected:** each value parsed in the org's number format (A-30: never a silent ×1000/÷1000), or refused inline.
- **Actual:** `1,234` (en org) and `1.234` (sr org) are saved as **1.234** (the batch sends `"quantity": 1.234`; the reason dialog reads "1.234 t" / "1,234 t"); the manual line dialog sends `quantity: 1.234` too. `1,234.56` / `1.234,56` are dropped without a word (no request, the cell shows the old value); the manual dialog just greys "Save" with no message.
- **Evidence:** `evidence/QA-S-111-values.json` (`sentQuantity: 1.234` for typed `1,234` / `1.234`); script output above.
- **Suspected cause:** `apps/app/src/features/boq-sheet/edits.ts:209` `typedQuantity` does `Number(text.replace(/\s/g, "").replace(",", "."))`: the first comma becomes the decimal point whatever the org's `numberFormat`; `apps/app/src/features/boq-sheet/edit-dialogs.tsx:118` does the same for manual lines. The app has a formatter (`i18n/boq-format.ts`) but no parser in the org's format; the engine's line import does parse it (A-30).
- **Suggested fix:** one `parseQuantity(text, numberFormat)` next to `boqFormatter`: strip the org's thousands separator only where it groups three digits, read the org's decimal separator; refuse an ambiguous value (`1,234` with decimal `,` is fine; `1.234` in a `.`-decimal org with `,` thousands is 1.234) with a field message; use it in the cell editor, the large sheet's editor and the manual line dialog.
- **Regression test:** app unit test in `apps/app/src/features/boq-sheet/edits.test.ts` (`typedQuantity("1,234", {decimal: ".", thousands: ","}) === 1234`, `("1.234", {decimal: ",", thousands: "."}) === 1234`, `("1.234,56", sr) === 1234.56`); an e2e-java spec editing a cell in an org with `1.234,56`.

### SHEET-2 · A refused quantity (negative, letters, overflow) vanishes without a message
- **Severity:** medium
- **Role:** estimator
- **Scenario:** QA-S-111
- **Related gap:** —
- **Steps to reproduce:** 1. Double-click a quantity cell. 2. Type `-3` (or `abc`, `1e309`, or the org's own `1,234.56`). 3. Enter.
- **Script:** `docs/review/qa/scripts/QA-S-111-decimal.mjs` (fails: `"-3" is refused with a field message`, `"abc" …`, `"1e309" …`)
- **Expected:** refused inline with the field message ("Enter a quantity of zero or more", as the API's `invalid_quantity`), the editor staying open with the typed text.
- **Actual:** the editor closes, nothing is sent, the old value is back; no message anywhere (no alert, no toast, no `cell-editor-note`). The user can't tell the edit was dropped.
- **Evidence:** `evidence/QA-S-111-values.json` (`asked: false, sentRequests: 0, message: null`).
- **Suspected cause:** `apps/app/src/features/boq-sheet/edits.ts:251-253` `cellEdit` answers `{ kind: "none" }` for an unreadable or negative value (`typedQuantity` → `undefined`), the same as "unchanged"; `sheet.tsx:656` `commitCell` closes the editor first (`setEditing(null)`).
- **Suggested fix:** a `{ kind: "invalid", message }` result: keep the editor open with an inline error (as `cell-editor-note`), in both sheets.
- **Regression test:** `edits.test.ts` (`cellEdit` of `-3` / `abc` is invalid, not none); an e2e-java check that the message shows.

### SHEET-3 · No upper bound on a quantity: 20 digits are saved and silently rounded
- **Severity:** low
- **Role:** estimator
- **Scenario:** QA-S-111
- **Related gap:** —
- **Steps to reproduce:** 1. Type `12345678901234567890` into a quantity cell; give a reason.
- **Script:** `docs/review/qa/scripts/QA-S-111-decimal.mjs` (fails: `"12345678901234567890" sends no edit`, `… is refused with a field message`)
- **Expected:** overflow refused with the field message (the plan: "overflow and letters refused").
- **Actual:** accepted: the dialog says "12.345.678.901.234.567.000 t" and `quantity: 12345678901234567000` is stored (the last digits changed by double rounding).
- **Evidence:** script output (`sentQuantity: 12345678901234567000`).
- **Suspected cause:** `typedQuantity` (`edits.ts:209`) and `Adjustments.java:219` check only the sign; no maximum or precision limit.
- **Suggested fix:** a stated maximum (e.g. 1e12 and 15 significant digits) in the parser and in `Adjustments.override`/manual items (`400 invalid_quantity`).
- **Regression test:** `edits.test.ts`; a Java test of `applyLineEdits` with 1e20.

### SHEET-4 · A manual line with a bad formula saved through the API makes every Generate fail
- **Severity:** medium
- **Role:** estimator (API clients; any path that adds manual lines without the dialog's check)
- **Scenario:** QA-S-109
- **Related gap:** —
- **Steps to reproduce:** 1. `POST /boqs/{b}/manual-items` `{ item: { id: "qa-bad-formula", kind: "other", description: "QA api bad formula", unit: "m2", formula: "1 +* 2" } }` → `201`. 2. Generate.
- **Script:** `docs/review/qa/scripts/QA-S-109-manual-lines.mjs` (fails: "a stored bad formula flags its line; the run still completes", "the failed run names the manual line whose formula is wrong")
- **Expected:** formula errors shown, never a crash: refused at save (`400`, as the dialog does through the engine check) or the line flagged with a note at the run, as a cycle is (BR-05: nothing silently dropped, a problem becomes a flagged line).
- **Actual:** the item is stored; every run then ends `failed` with `{"code":"invalid_input","message":"Unexpected '*' at 3 in '1 +* 2'"}`; the header says "Generating failed: Unexpected '*' at 3 in '1 +* 2'" without naming the line. The BoQ can't be generated until someone finds and removes the line (works again after `DELETE /manual-items/{id}`).
- **Evidence:** run `status: failed`, `error.code: invalid_input`; `screenshots/QA-S-109-run-failed-bad-formula.png`.
- **Suspected cause:** `services/api/.../Adjustments.java` (manual item validation near `:270-284`) checks id, description, unit, kind and a negative quantity, not the formula; the engine's `rules.py` `_manual_line` (`:1369`) parses the formula and raises instead of flagging (a cycle is flagged, a syntax error isn't).
- **Suggested fix:** in the engine, catch the expression error per manual line and flag it with a note (as cycles); in the API, check manual formulas with the engine's syntax check on add/patch/batch (`400 invalid_formula`).
- **Regression test:** engine test in `engine/tests/` (a manual line with `1 +* 2` → flagged line, run complete); Java test of `addManualItem` with a bad formula.

### SHEET-5 · Formula errors are shown as raw engine text ("slot manual_formula: Unexpected None at 25 …")
- **Severity:** low
- **Role:** estimator
- **Scenario:** QA-S-109
- **Related gap:** —
- **Steps to reproduce:** 1. "Add line" → "A formula" → `building.gross_volume / (` → Save.
- **Script:** `docs/review/qa/scripts/QA-S-109-manual-lines.mjs` (passes; the text is in its output)
- **Expected:** a message in the user's language that says what is wrong where (e.g. "The formula ends too early: a bracket isn't closed").
- **Actual:** "slot manual_formula: Unexpected None at 25 in 'building.gross_volume / ('" (and "Unexpected text at 16: '.system(\"echo\")' …"); the internal slot name and Python's `None` leak; the same English text in the Serbian UI.
- **Evidence:** script output.
- **Suspected cause:** `apps/app/src/features/boq-sheet/edit-dialogs.tsx:135-136` shows `checkRuleSetPatch(...).problems` as they come; the check is made through a temporary slot `manual_formula` (`checkDoc`, `:60-68`).
- **Suggested fix:** map the engine's expression error to a message key (code + position) and drop the slot prefix for the manual dialog.
- **Regression test:** app unit test of the manual dialog with a problem from the check.

### SHEET-6 · "Add a line": after picking a code, its list opens again over Save and the field reads empty
- **Severity:** low
- **Role:** estimator
- **Scenario:** QA-S-109
- **Related gap:** —
- **Steps to reproduce:** 1. "Add line". 2. In "ACME cost codes" type `B.01`, pick "B.01 Foundations".
- **Script:** `docs/review/qa/scripts/QA-S-109-manual-lines.mjs` (fails: "after picking a code, its list closes (doesn't cover Save)")
- **Expected:** the list closes and the field shows the chosen code; Save is reachable.
- **Actual:** the description fills with "Foundations" (right), but the code field is empty and focused with the whole list open, covering the dialog's Save button (Playwright: "`<li role=option>` … intercepts pointer events"); the user must click elsewhere first.
- **Evidence:** `screenshots/QA-S-109-code-list-open.png`.
- **Suspected cause:** `apps/app/src/features/questions/search-picker.tsx` keeps focus and reopens after `onPick` inside a dialog; `edit-dialogs.tsx:226-234` passes `value={codes[s.id]}` but the input shows the query, not the value.
- **Suggested fix:** close the list and blur on pick, show the picked code's label.
- **Regression test:** app unit test of SearchPicker in a dialog (pick closes the listbox).

### SHEET-7 · A line's unit can be edited to any text ("pcs", "furlong"): the unit registry isn't checked
- **Severity:** medium
- **Role:** estimator, lead
- **Scenario:** QA-S-107
- **Related gap:** —
- **Steps to reproduce:** 1. Edit a line's quantity (with a reason). 2. Double-click its Unit cell, type `pcs`, Enter.
- **Script:** `docs/review/qa/scripts/QA-S-107-edits.mjs` (fails: "the unknown unit pcs is not stored (A-28)", "the unknown unit is refused with a message")
- **Expected:** a unit outside the one unit registry (nr, item, sum, h, mm … t, lb) is refused with a message (A-28: one registry; F06 §6), as the manual line dialog (a fixed list) and the preset check do.
- **Actual:** `POST /boqs/{b}/overrides/batch` with `unit: "pcs"` answers `200`; the edit is stored, kept by Generate and shown on the line; no message. The Unit cell is a free-text input. Such a unit then reaches exports and `LINES("rule", "unit")` sums as an unknown unit.
- **Evidence:** batch answer `200` with `"unit":"pcs"`; `GET /boqs/{b}/overrides` → `unit: "pcs"`.
- **Suspected cause:** `services/api/src/main/java/com/boqlet/api/.../Adjustments.java:223-225` only checks the unit is not empty; `apps/app/src/features/boq-sheet/edits.ts` `cellEdit` (`column === "unit"`) sends any text; the Unit cell (`sheet.tsx:1850`) is a `CellInput`, not the registry's picker.
- **Suggested fix:** check the unit against the registry (`packages/types` units, the same list as `UNIT_CHOICES`) in `Adjustments.override` (`400 invalid_unit` naming the allowed ones) and make the Unit cell a picker of registry units.
- **Regression test:** Java test of `applyLineEdits` with `unit: "pcs"` → 400; app unit test of `cellEdit` for an unknown unit.

### SHEET-8 · Importing a changed file of lines is refused whole (`409 duplicate_id`) instead of adding the changed rows
- **Severity:** medium
- **Role:** estimator
- **Scenario:** QA-S-110
- **Related gap:** —
- **Steps to reproduce:** 1. "Import lines" a CSV of 20 rows → Add (20 manual lines). 2. Change two rows' descriptions in the file. 3. "Import lines" the changed file → Add.
- **Script:** `docs/review/qa/scripts/QA-S-110-import-lines.mjs` (fails: "importing a changed file adds the changed rows as new lines")
- **Expected:** known-limitations "Work not in the models": "importing it again adds the rows that changed as new lines, the unchanged ones keep their ids" — 2 lines added.
- **Actual:** `POST /boqs/{b}/overrides/batch` → `409 {"code":"duplicate_id","message":"Another manual item uses that ID."}`; the dialog says "Another manual line already has this id." and nothing is added (all or nothing). The only way through is to delete the earlier lines or the unchanged rows from the file. The message doesn't say which rows.
- **Evidence:** `evidence/QA-S-110-import.json` (`changed.status: 409, added: 0`).
- **Suspected cause:** `buildLineImport` gives each row an id from its content (by design, the same row → the same id); `apps/app/src/features/boq-sheet/line-import-dialog.tsx` `apply` sends every built item, and `Adjustments.java` refuses the batch on the first existing id (`duplicateManual()`, near `:281`).
- **Suggested fix:** in the dialog (or the build step), leave out items whose id the BoQ already has and say "n rows are already in this BoQ"; add the rest.
- **Regression test:** app unit test of the import dialog's apply with existing ids; a shared scenario in `tests/scenarios/` importing a file twice with a change.

### SHEET-9 · Two edits of one line within half a second: the earlier editor is not told their edit was overwritten
- **Severity:** medium
- **Role:** estimator (two people on one BoQ)
- **Scenario:** QA-S-114
- **Related gap:** —
- **Steps to reproduce:** 1. A and B open the same BoQ. 2. Both double-click line 3's description; A types and presses Enter; ~0.4 s later B does.
- **Script:** `docs/review/qa/scripts/QA-S-114-coediting.mjs` (fails at the default `QA_GAP_MS=400`: "A (the earlier editor) is told B changed line 3, with B's value"; passes at 1000 and 3000 ms)
- **Expected:** BR-29: the later edit wins and the earlier editor is told, with the other's value and "Keep mine" — the scenario says "within a second".
- **Actual:** B's edit wins (right), A's sheet silently shows B's text; no toast. With a gap of 1 s or more the toast "Estimator Two changed this line just now · Now: QA from B, line 3 · Keep mine" appears.
- **Evidence:** script output at 400 ms (`toast: null`) vs 1000/3000 ms (toast text).
- **Suspected cause:** `apps/app/src/features/boq-sheet/sheet.tsx:553-581`: on `boq.line_edited` the sheet looks for A's edit in the undo stack (`takeLinesFromUndo`), but `send()` (`:593-603`) pushes the batch on the undo stack only after A's request resolves; B's event can arrive first, so A's in-flight edit isn't found and no notice is shown.
- **Suggested fix:** register the edit as "mine, pending" when it is sent (keyed by line), and compare event order with the server's answer (e.g. the override's `updatedAt`) when A's response comes back.
- **Regression test:** app unit test of the line-edited handler with an in-flight batch; e2e-java `live.spec.ts` with two contexts saving within 300 ms.

### SHEET-10 · One "Import lines" of 5,000 rows holds the API for about 4 minutes: other requests, sign-in included, answer 500
- **Severity:** critical
- **Role:** estimator (the import); everyone on the platform (the 500s)
- **Scenario:** QA-S-118 (the plan's way of making a 5,000-line BoQ), QA-S-110
- **Related gap:** —
- **Steps to reproduce:** 1. On a BoQ, "Import lines" a CSV of 5,000 rows (or `POST /boqs/{b}/overrides/batch` with 5,000 `manualItems`; the contract allows 20,000). 2. Meanwhile sign in, or use any other org.
- **Script:** `docs/review/qa/scripts/QA-S-118-119-large.mjs` (fails: "a batch of 1,000 manual lines (an Import lines of 1,000 rows) is saved within 5 s"; the 5,000-row run is not repeated by the script, to spare the shared stack)
- **Expected:** a bulk add of a few thousand manual lines takes seconds (E-30b's ≤ 2 s per action at 25,000–50,000 lines; the batch is "all or nothing" in one request) and never affects other users.
- **Actual:** on 2026-12-06 at ~07:53–07:57 UTC the 5,000-row apply did not answer within 180 s (the dialog's request timed out in the test; its transaction committed after ~4 min). Meanwhile `pg_stat_activity` showed 8 requests waiting on locks for 3–4 min (`SELECT … FROM orgs … FOR NO KEY UPDATE`, `UPDATE jobs SET progress/heartbeat_at`, `INSERT INTO audit_events`, `SELECT boq_event(…)`, `UPDATE sessions SET status = 'replaced'`) behind it, and the API's pool was exhausted: `HikariPool-1 - Connection is not available, request timed out after 30000ms (total=10, active=10, idle=0, waiting=7)` → `500 internal` on `POST /auth/sign-in` and `/auth/set-password` (other QA agents' sign-ins failed too). Smaller batches: 250 lines 2.7 s, 500 lines 11.1 s, 1,000 lines 13.7 s (under load). Scaling (QA-S-118, fresh BoQs): 250 manual lines 0.85 s, 500 → 2.4 s, 1,000 → 8.6 s (an earlier run under load: 2.7 / 11.1 / 13.7 s): roughly quadratic, so 5,000 is minutes. Also: on the 25,000-line sheet (QA-S-119) moving 569 filtered lines took 6.1 s and excluding them 4.9 s under load (3.0 s and 2.8 s in a quieter rerun; one batch of 569 overrides; E-30b asks ≤ 2 s per action), consistent with the same per-item re-read.
- **Evidence:** API log `CannotGetJdbcConnectionException … HikariPool-1 … waiting=7` (07:57:33Z); the 500 bodies; `evidence/QA-S-118-timings.json` (`manualBatch`).
- **Suspected cause:** `services/api/src/main/java/com/boqlet/api/.../Adjustments.java:120` answers each added manual item with `findManual(boq, id)`, which reads and parses **every** manual item of the BoQ (`inputs.manualItems(boq, true)`, `:374-376`): N items → N full reads, O(N²) (25 M JSON documents at 5,000); `:118` does the same for overrides (`findOverride` → `inputs.overrides`), so a bulk move or exclusion of thousands of lines is quadratic too. Each `manual()` also runs an unindexed `item->'item'->>'id'` EXISTS (`:281`). All of it inside one `@Transactional` that holds the BoQ's/org's row locks and its events, so every other request of the org queues behind it and the pool runs dry for everyone.
- **Suggested fix:** read the BoQ's manual items and overrides once after the writes and map them by id (or `INSERT … RETURNING`); check duplicate ids with one query (`= ANY(?)`) or an index on `(boq_id, (item->'item'->>'id'))`; keep the transaction short; cap a request's work by time as well as by count.
- **Regression test:** a Java test in `services/api/src/test/java/com/boqlet/api/boq/` applying 5,000 manual items and 5,000 overrides in one batch under a time budget (and counting SQL statements); the nightly `apiPerformanceAgainstJava` could add a 5,000-line Import lines.

### SHEET-11 · Pasting more than 10,000 characters into a description is cut silently
- **Severity:** low
- **Role:** estimator
- **Scenario:** QA-S-112
- **Related gap:** —
- **Steps to reproduce:** 1. Copy a 10,001-character text. 2. Double-click a description cell, paste, Enter.
- **Script:** `docs/review/qa/scripts/QA-S-112-long-text.mjs` (fails: "the clamp is stated to the user (the paste lost a character)")
- **Expected:** "the length limit refused inline or clamped with a stated rule".
- **Actual:** the input's `maxLength` (10,000) drops the rest of the paste; no note, the edit is saved with the cut text.
- **Evidence:** `{"note":[],"inEditor":10000}`; stored description 10,000 characters.
- **Suspected cause:** `apps/app/src/features/boq-sheet/sheet.tsx:1850` passes `maxLength={LIMITS.lineText}` to `CellInput`, which has no note for a cut paste (the manual line dialog's description has the same `maxLength`).
- **Suggested fix:** on paste longer than the limit show the cell note "Cut to 10,000 characters" (or refuse with the limit stated).
- **Regression test:** app unit test of `CellInput` with an over-long paste.

### SHEET-12 · The one-line BoQ header overlaps itself at 1440 px: run figures under the status, the "Answer n questions" button over the other actions
- **Severity:** medium
- **Role:** estimator, lead (anyone on a BoQ at a 1280–1500 px window)
- **Scenario:** QA-S-105 (fresh S01 BoQ that needs input), QA-S-119 (25,000-line run)
- **Related gap:** G-041 (marked fixed)
- **Steps to reproduce:** 1. Window 1440×900. 2. Upload S01 (wall with an opening and a window) into a project, make a BoQ with the as-modelled rules and ACME cost codes, Generate (the run needs input: 2 questions). 3. Look at the header line.
- **Script:** `docs/review/qa/scripts/QA-S-105-grouping.mjs` (fails: "the BoQ header's figures, notices and actions don't overlap at 1440×900 (needs-input run)": `run-line-count × needs-input (39×20 px)`, `needs-input × answer-questions (117×20 px)`, `run-to-confirm × answer-questions`, `run-to-confirm × generate (110×20 px)`); `QA-S-118-119-large.mjs` (fails: `run-line-count × run-complete (32 px)` on a complete 25,000-line run)
- **Expected:** C-01 / G-041: the header's figures, notices and actions never overlap; what doesn't fit wraps or truncates with the full text in a tooltip.
- **Actual:** "5 lines" is drawn on top of "2 questions need an answer before this…"; the "Answer 2 questions" button sits over the rest of that sentence and over "3 lines to confirm"; "Generate again" is drawn under the "to confirm" text and partly under the Answer button (the seed observation, confirmed; Confirm itself is in the "…" menu for this state). On a complete 25,000-line run "25,000 lines" overlaps "✓ COMPLETE".
- **Evidence:** `screenshots/QA-S-105-header-s01-1440.png`; `screenshots/QA-S-119-groups.png`.
- **Suspected cause:** `apps/app/src/features/boqs/boq-header.tsx:249,259,327-354`: from `xl` (1280 px) the header line is `xl:flex-nowrap`, and the run figures (`run-line-count`, `run-complete`, `needs-input`, `run-to-confirm`, `models-to-check`) are all `shrink-0` / `whitespace-nowrap` inside a `min-w-0 xl:flex-1` box without `overflow-hidden`, while the actions (`:215`) are `xl:shrink-0`; when the figures are wider than what is left they spill out of their box and under the actions (only `run-generated` can truncate).
- **Suggested fix:** let the figures wrap to a second line (keep `flex-wrap` at xl) or move the notices ("n questions need an answer", "n lines to confirm") to the notices row below; or `overflow-hidden` + truncation with the full text in `title`. Check at 1280, 1440 and 1600 px with a needs-input run, a complete run and a 25,000-line run.
- **Regression test:** the e2e-java layout spec for C-01 (`C-01`) extended with a needs-input run at 1440×900, asserting the header's leaf boxes don't intersect.

### SHEET-13 · The orphan-edit question names the line by its raw key ("walls | Foundation - Concrete (435mm) | True |  | m²")
- **Severity:** low
- **Role:** estimator
- **Scenario:** QA-S-113 (also seen in QA-S-108)
- **Related gap:** —
- **Steps to reproduce:** 1. Edit a line's quantity. 2. Use a model version in which that line's elements are gone; Generate. 3. Open Questions.
- **Script:** `docs/review/qa/scripts/QA-S-113-stale-orphan.mjs` (fails: "the orphan question names the line, not its raw key")
- **Expected:** the question names the line as the sheet did (its description, e.g. "Wall, Foundation - Concrete (435mm)"), as the `stale_override` question does ("the edit of 'Wall, Exterior - Brick on Block, 417 mm'").
- **Actual:** "The edit for “walls | Foundation - Concrete (435mm) | True | | m²” has no matching line in this run." — the internal line key (rule id, type, flags, unit) shown to the user.
- **Evidence:** `evidence/QA-S-113-questions.json`; `screenshots/QA-S-113-questions.png`.
- **Suspected cause:** `engine/ifc_boq/overrides.py:119-124` (`apply_final`) builds the orphan question from the key only (`params: {lineKey}`), and `apps/app/messages/en/engine.json:11` shows `{lineKey}`; the override doesn't carry the line's description from when it was made.
- **Suggested fix:** keep the line's description with the edit when it is saved (as `engineQuantityAtEdit` is kept) and pass it as a `description` param; fall back to the key only for edits made through the API on unknown keys.
- **Regression test:** engine test in `engine/tests/` for an orphan edit with a stored description; the message param.

### SHEET-14 · The Viewer tab ignores the edits saved since the last run: "Edited" and "Code" colours (and the shared filter) disagree with the sheet until Generate
- **Severity:** medium
- **Role:** estimator, lead, viewer
- **Scenario:** QA-S-115
- **Related gap:** —
- **Steps to reproduce:** 1. On a generated BoQ, edit a line's quantity (or move lines to another code) on the sheet. 2. Open the Viewer tab; colour by "Edited" (or "Code"). 3. Generate; look again.
- **Script:** `docs/review/qa/scripts/QA-S-115-viewer.mjs` (fails: "edited mode shows the edited line's elements as edited"; after Generate it prints `NOTE edited mode after Generate: [["edited",…]]`)
- **Expected:** the 3D view shows the BoQ as the sheet does (D-54, G-024: the sheet and 3D show the same set; F07: *Edited* = elements whose lines carry an edit); the sheet's own model pane does show saved edits at once.
- **Actual:** the Viewer tab's legend says "Not edited 150" with the edit saved; the edited line's elements turn "edited" only after Generate. The same for codes after a move, and for the shared filter's Source = edited / code group set in the Viewer tab (the sheet applies saved edits, the Viewer tab the run's). The sheet's side pane (Model) is right, so the two 3D views of one BoQ disagree.
- **Evidence:** script output (`[["unedited",150]]` before, `[["edited",150]]` after Generate); `screenshots/QA-S-115-mode-code-light.png`.
- **Suspected cause:** `apps/app/src/features/viewer/viewer-tab.tsx:53` builds `linkLines` from the run's lines (`edited: !!l.overridden`), while `apps/app/src/features/boq-sheet/sheet.tsx:388` builds them from `effectiveLines` (run lines + `useOverrides` + manual items, `edits.ts:112`).
- **Suggested fix:** build the Viewer tab's lines with `effectiveLines(lines, overrides, manual, lists)` as the sheet does (one helper shared by both), so colours and filters follow saved edits. Above 20,000 lines keep the stated limitation.
- **Regression test:** app unit test of the Viewer tab's line source (an override not yet generated is `edited`); e2e-java viewer spec: edit a line, colour by Edited, expect its elements edited.

## Notes

- Fixture: `scripts/QA-S-sheet-fixture.mjs` makes an org on Team (`qa-sheet-*`), project, S05 and "Sheet A" (as-modelled rules, ACME cost codes), a lead, two estimators and a viewer. `QA_SHEET_REUSE=1` reuses the last one (cached in the OS temp folder, not committed: it holds session cookies) to spare the shared worker queue. S05 parse + run took ~90 s under load.
- Load: every timing was taken on the shared stack with other area agents running; the shared worker's parse queue held 11–65 parse jobs at times (runs were quick, parses waited up to ~30 min, e.g. S01 for QA-S-105 and the S05 v2 for QA-S-113).
- **Outage caused by this area (SHEET-10):** at ~07:53–07:57 UTC my first QA-S-118 attempt applied a 5,000-row Import lines; the API's connection pool ran dry and other agents' requests (sign-in included) answered 500 for about 4 minutes. The script no longer does that (batches of ≤ 1,000, then the run is inflated); other areas' 5xx in that window are this, not their bug.
- Large runs (QA-S-118/119): made as the e2e harness's `/_test/runs/{id}/inflate` does (not on the local stack): a Duplex run's result in S3 repeated with `#n` key suffixes and its run tables cleared, so the API re-indexes on first read (`inflateRun` in the fixture). Only my own org's runs were changed.
- G-055 (5,000-line first-row gate) is not hit here: first rows 1.2–2.2 s on the 5,000-line sheet (gate 4 s).
- Seed observation (header at 1440×900 on a fresh S01 BoQ that needs input): confirmed, recorded as SHEET-12 (G-041 is marked fixed); the same overlap on a complete 25,000-line run.
- Viewer WebGL is SwiftShader (software) in headless Chromium; viewer timings are software-rendered.
- Once, an unexplained alert dialog overlay blocked "Add line" for a moment (likely another agent's org-wide announcement or terms change); the retry passed. Not reported.
- Not bugs (checked against the docs): column widths are kept per BoQ in the browser (F06); sort is not kept after a reload (not specified); a dropped line goes after the target (no drop to the top of a section); the large sheet offers no IFC class / type menus (known-limitations, above 20,000 lines; the class set in the Viewer is named as not applied); saving a version with edits since the run answers `409 not_ready` (generate first, by design).
- Settings changed: only my own orgs' number format / language (`PATCH /orgs`) and my own people's locale (`PATCH /me`); no platform settings, no `native_auth_limits` changes.
