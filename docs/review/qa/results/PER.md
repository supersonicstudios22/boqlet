# QA results · PER · Personas end to end

Agent: wave 2, 2026-12-06. Stack: main at 0be8ff1b, production app build, local Docker backend.

## Scenario results

| Scenario | Title | Result | Evidence | Bugs | Notes |
|---|---|---|---|---|---|
| QA-S-211 | Casual one-time user: sign up → first BoQ → export | fail | `scripts/QA-S-211-casual-user.mjs` (39/40); `evidence/QA-S-211-timings.json`, `QA-S-211-workbook-vs-sheet.json`; `screenshots/QA-S-211-*.png`, `QA-S-211-exports-tab.xlsx`, `QA-S-211-sheet-button.xlsx` | PER-1 | Whole journey through the UI works and matches the baseline `stack/S05-default` (44 lines); the Exports tab's workbook is grouped differently from the sheet (PER-1); the sheet's Excel button agrees with the sheet row by row, subtotals and total. Timings in Notes |
| QA-S-212 | Quantity surveyor: own rules, codes, names, answers, versions, federation, traceability | fail | `scripts/QA-S-212-quantity-surveyor.mjs` (34/38); `evidence/QA-S-212-journey.json`, `QA-S-212-trace.json`; `screenshots/QA-S-212-*.png`, `QA-S-212-B-working.xlsx` | PER-2, PER-3, PER-4, PER-5 | Federation is S05 + S06 (the orchestrator's choice; the plan says S07 + S08). Rule set tuned (blinding, hardcore), made-up code list (QA.*) imported and suggested (25 of 51 kinds coded), dictionary by the editor (its Excel upload fails, PER-2/PER-3), answers one by one and in bulk, a name promoted to the dictionary (v2), a quantity edit with reason, a manual line, versions A and B with the change report, a line traced to 12 GlobalIds (detail, 3D view, API, Calculation sheet, IfcOpenShell). BR-02 and O5 hold |
| QA-S-213 | Team lead: org, invites, roles, seats, shared preset, consistency, audit | pass | `scripts/QA-S-213-team-lead.mjs` (50/50); `evidence/QA-S-213-journey.json`; `screenshots/QA-S-213-*.png`, `QA-S-213-usage-2026-12.csv` | — | All through the UI: Team onboarding with the invite step, the setup wizard "Make it ours" (blinding on; Publish all publishes the changed rule set, the untouched item list and names stay drafts), two projects defaulting to the firm's rule set, five invitations with org and project roles from Settings › Members (seats 1→6 at once; accepting from the MailHog link doesn't count twice), a team staffing both projects, approval and four-eyes on. Two estimators answer the same contradiction differently and each sees the other's answer named; the South answer proposed, accepted by the lead in Library › Answers (conflict shown), offered in North as the firm's answer and used with one click; both BoQs then equal (the thickness answer moves no S05 quantity under these rules, so equality is also true before it: the check proves consistency of the whole BoQ, not of that answer). Review: Erik submits, Ari approves and saves A (permissions.md: the estimator doesn't save an approved version); the lead submitting South gets no Approve and the API refuses `403 four_eyes`. Team view, audit log (actors named) and usage CSV. The seat line "1 of 25 seats in use" didn't update after the five invitations (ORG-2, not re-reported) |
| QA-S-214 | Designer-level checks: states, dense tables, keyboard, accessibility | fail | `scripts/QA-S-214-designer-checks.mjs` (27/32); `evidence/QA-S-214-designer.json`; `screenshots/QA-S-214-*.png` | PER-6, PER-7 | Own org instead of the seeded `qa-ui` (the UI area owns it; inflating its run would change its fixture): a 600-line BoQ (S05 run inflated as the e2e harness does), opened in 1.6–3.2 s. Densities 28/32/36 px exactly, 18/15/13 lines in view at 1440×900, the choice kept after a reload. Status tags: one style per word (C-54), no "blocking" style misused. Six empty states each explain themselves with the next action; the viewer's sheet is read-only (no Generate, Add line, Save, cell editor) but keeps Excel. Keyboard: Tab reaches every action, toolbars by arrows (C-04), every focus visible; the grid opens a line's detail with the arrows and Escape closes it; Add line works by keyboard; accepting a suggested answer doesn't (PER-6). 200 %: the content reflows, the top bar doesn't (PER-7). axe-core: no serious or critical violations on 8 screens; moderate/minor only (Notes) |

## Bugs

### PER-1 · The Exports tab's "Export Excel" of an unclassified BoQ writes one "Unclassified" section, not the sheet's storey groups
- **Severity:** medium
- **Role:** estimator, lead (anyone who exports); the casual Free user meets it on their first export
- **Scenario:** QA-S-211
- **Related gap:** —
- **Steps to reproduce:** 1. A BoQ on S05 with no classification (the default for a new Free org). 2. Generate. 3. The sheet groups by storey (T/FDN, Level 1, Level 2, Roof, Several storeys, No storey), and so does the share page. 4. Exports tab → Export Excel → download the new file.
- **Script:** `docs/review/qa/scripts/QA-S-211-casual-user.mjs` (the check that fails: "Exports-tab workbook: its sections are the sheet's groups, in order")
- **Expected:** the workbook's sections are the groups the person saw on the sheet (or the tab lets them choose the grouping), as the sheet's own Excel button does (that file passes every check).
- **Actual:** the BoQ sheet's header reads `Rules: As modelled v4 | Grouping: none | …`; all 44 lines are in one "Unclassified" section, positions 1–44 in sequence, one subtotal. The Exports tab shows no grouping choice at all. Quantities, units and the total are right.
- **Evidence:** `{"sheet":["T/FDN","Level 1","Level 2","Roof","Several storeys","No storey"],"workbook":["Unclassified"],"title":"Rules: As modelled v4  |  Grouping: none  | …"}`; `screenshots/QA-S-211-exports-tab.xlsx` against `screenshots/QA-S-211-sheet-button.xlsx`; `evidence/QA-S-211-workbook-vs-sheet.json`.
- **Suspected cause:** `apps/app/src/features/exports/exports-tab.tsx:46`: `groupBy` starts as `systems[0]?.id ?? null`, which is `null` (no grouping) when the run has no classification. The grouping select is only drawn when `systems.length > 1` (line 77), so the built-in groupings (`~storey`, `~rule`) are never offered there.
- **Suggested fix:** default `groupBy` to the sheet's current grouping (`~storey` when there is no classification), and show the select whenever there is more than one choice, counting the built-in groupings.
- **Regression test:** `apps/app/src/features/exports/exports-tab.test.tsx`: with a run without classifications, Export sends `groupBy: "~storey"` and the select offers storey and rule.

### PER-2 · The dictionary's "Upload from Excel" refuses every new name with "entries/n: 'source' is a required property"
- **Severity:** medium
- **Role:** library editor, owner (company dictionary); lead (project dictionary)
- **Scenario:** QA-S-212
- **Related gap:** —
- **Steps to reproduce:** 1. Library › Dictionaries › a new empty dictionary. 2. "Download as Excel". 3. On the Names sheet add rows for new names, leaving Entry empty as the Read me says (name, match, fields, meaning), e.g. "Baksteen" / exact / material / masonry.brick. 4. "Upload from Excel".
- **Script:** `docs/review/qa/scripts/QA-S-212-quantity-surveyor.mjs` (the check that fails: "new names added in the dictionary's Excel (Entry left empty, as its Read me says) are read (PER-2)")
- **Expected:** the six rows are read as six new entries, ready to apply.
- **Actual:** "6 ROWS COULDN'T BE READ: entries/0: 'source' is a required property … entries/5: …". The review also lists the same rows as six changes ("'Baksteen' means masonry.brick (new)"), so the screen contradicts itself, and the raw JSON-schema text is shown to the user. Workaround: add the names one by one with "+ New name" in the editor (done in the script).
- **Evidence:** `evidence/QA-S-212-journey.json` (`templateReview`); `screenshots/QA-S-212-names-upload.png`; the filled workbook `screenshots/QA-S-212-names.xlsx`.
- **Suspected cause:** `engine/ifc_boq/sheets/templates.py:424` (`read_dictionary`): a new entry is built as `dict(before or {}, id=eid, field=…, match=match, term=term)`; `before` is empty for a new row, so `source` is missing, and `packages/types/src/dictionary.ts:112` requires `source: "seed" | "user" | "import" | "ai_confirmed"`.
- **Suggested fix:** set `source="import"` (or `"user"`) on entries made from a new row; keep `before["source"]` for edited ones. Map schema errors to a sentence per row.
- **Regression test:** an engine test in `engine/tests/test_preset_templates.py`: a dictionary workbook with a new row (Entry empty) reads to a draft that passes the dictionary schema.

### PER-3 · The dictionary template says "separate spellings with |", but only " | " (with spaces) is split: "Opeka|Цигла" is one name
- **Severity:** low
- **Role:** library editor, owner
- **Scenario:** QA-S-212
- **Related gap:** —
- **Steps to reproduce:** 1. Download a dictionary's Excel. 2. On the Names sheet write `Opeka|Цигла` as the name of one row (as the Read me says: "Several spellings: separate them with |."). 3. Upload.
- **Script:** `docs/review/qa/scripts/QA-S-212-quantity-surveyor.mjs` (the check that fails: "\"Opeka|Цигла\" is read as two spellings, as the Read me says (\"separate them with |\") (PER-3)")
- **Expected:** two spellings, "Opeka" and "Цигла", for one meaning.
- **Actual:** the review lists one name `'Opeka|Цигла'`; it would only ever match that literal text.
- **Evidence:** `evidence/QA-S-212-journey.json` (`templateReview`: `… 'Opeka|Цигла' …`).
- **Suspected cause:** `engine/ifc_boq/sheets/templates.py:422`: `values = text.split(" | ")` needs the spaces; the Read me (`templates.py:373`) doesn't mention them.
- **Suggested fix:** split on `|` and strip each part (`[v.strip() for v in text.split("|") if v.strip()]`), or say " | " in the Read me.
- **Regression test:** `engine/tests/test_preset_templates.py`: `Opeka|Цигла` and `Opeka | Цигла` both read as two values.

### PER-4 · MEP lines are described by the raw IFC class with "-" placeholders ("IfcBoiler - -", "IfcPipeSegment -, system -")
- **Severity:** low
- **Role:** estimator, QS (and the client who reads the BoQ)
- **Scenario:** QA-S-212
- **Related gap:** —
- **Steps to reproduce:** 1. A BoQ on S06 (the MEP model) with the As modelled rules. 2. Generate. 3. Read the "Fittings, terminals, equipment" and "Pipes, ducts, cables" lines.
- **Script:** `docs/review/qa/scripts/QA-S-212-quantity-surveyor.mjs` (the check that fails: "the MEP lines read as items a QS recognises (not a raw IFC class with '-' placeholders) (PER-4)")
- **Expected:** a description a QS recognises ("Boiler", "Pipe segment, DN 50, heating"), with absent parts left out or named.
- **Actual:** 16 of the 19 S06 lines read `IfcBoiler - -`, `IfcController - -`, `IfcPipeSegment -, system -` … (the same in the baseline `stack/S06-default`, so the quantities are right). On the sheet, the export and the share page the client sees the schema's class names and dashes.
- **Evidence:** `docs/review/baseline/stack/S06-default/lines.json.gz` (descriptions); `screenshots/QA-S-212-run1.png`.
- **Suspected cause:** `presets/rules/as-modelled.json` (rules `mep-items`, `pipes`): `"description": "{ifc_class} {predefined_type} {nominal_size}…"` and `"{ifc_class} {nominal_size}, system {system}…"`; an absent value prints as `-`, and `{ifc_class}` is the raw entity name.
- **Suggested fix:** a readable class label (a term or a label function in the rule language, not a Python special case) and drop empty parts in descriptions; or describe by the element's type name when it has one.
- **Regression test:** an engine test on S06 (`engine/tests/test_certification_samples.py`): no MEP line description starts with `Ifc` or holds a lone `-`.

### PER-5 · "Working workbook of this version" under saved version B writes a file named and titled C while C has no run of its own
- **Severity:** low
- **Role:** estimator, lead
- **Scenario:** QA-S-212
- **Related gap:** — (related to EXP-2, which is about the kind of such a file)
- **Steps to reproduce:** 1. Save version B (working version C opens and shares B's run until it is generated). 2. Exports tab → under "Files of version B" → "Working workbook of this version".
- **Script:** `docs/review/qa/scripts/QA-S-212-quantity-surveyor.mjs` (the check that fails: "\"Working workbook of this version\" under saved version B writes B's workbook (title and file name say B) (PER-5)")
- **Expected:** a working workbook of B: file `…_RevB_…`, title "(B) (WORKING)", listed under B.
- **Actual:** the file is `…_RevC_…`, its title reads "(C) (WORKING)", and it is listed under "Files of version C". Once C is generated, the same action writes B correctly.
- **Evidence:** script output (`{ title, row }`); `screenshots/QA-S-212-B-working.xlsx`.
- **Suspected cause:** `services/api/src/main/java/com/boqlet/api/boq/BoqExports.java:159-163` (`startRun`, the workbook): `scope = boqs.bill(run.boq())` is the BoQ's current (working) revision, and because C still points at B's run, `runId.equals(scope.revision().run())` holds, so the export takes C's label. The Exports tab sends only the run id.
- **Suggested fix:** let the tab say which version it is exporting (the revision id, or `POST /revisions/{id}/exports`) and use that revision's label; or prefer the saved revision when the run is shared.
- **Regression test:** a Java test: save B, export the working profile of B's run before C is generated, and assert the file name and title say B.

### PER-6 · A preselected suggested answer can't be accepted from the keyboard: Space and Enter on it do nothing
- **Severity:** medium
- **Role:** estimator, lead (keyboard and screen-reader users)
- **Scenario:** QA-S-214
- **Related gap:** —
- **Steps to reproduce:** 1. A BoQ on S05; Generate. 2. Questions tab: the thickness contradiction shows its options with the suggested one already checked. 3. Tab to that radio (it takes focus) and press Space, then Enter.
- **Script:** `docs/review/qa/scripts/QA-S-214-designer-checks.mjs` (the check that fails: "Space (or Enter) on the preselected suggested answer accepts it, as a click does (Q60, TF-173) (PER-6)")
- **Expected:** Space (the radio's own key) on the checked suggestion accepts it, as a mouse click on it does (Q60, TF-173): the question is answered and leaves the list.
- **Actual:** nothing happens; no decision is stored. The arrow keys don't help: ArrowRight stores the *other* option ("geometry") as the project's answer at once, the row leaves the Unanswered list and focus with it, so ArrowLeft can't come back; the suggested answer ("reported") can then only be restored by finding the row under Show › Answered. A keyboard user who tries ends with the answer they didn't want, applied to every BoQ in the project and shown to other projects as "answered elsewhere".
- **Evidence:** script output; `evidence/QA-S-214-designer.json` (`keyboard.radioWorkaround`: `{"suggested":"reported","afterArrowRight":["geometry"],"history":[["\"geometry\"","t"]]}`).
- **Suspected cause:** `apps/app/src/features/questions/answer-control.tsx:146-150` (`ChoiceAnswer`): acceptance of the checked option relies on `onClick`; Chromium fires no click (and no change) for Space on a radio that is already checked. And `onChange` commits (`onPick` → `onChange(v, true)`), so every arrow press is an answer.
- **Suggested fix:** handle `onKeyDown` Space/Enter on the checked radio like the click; and either don't commit on arrow moves (commit on Space/Enter or blur) or give the group an explicit "Accept" button for the suggestion.
- **Regression test:** `apps/app/src/features/questions/answer-control.test.tsx`: a keydown Space on the checked radio calls `onChange(value, true)`; an e2e-java keyboard spec answers a suggested question with Tab + Space.

### PER-7 · Between about 640 and 800 px wide (a 1440 px window at 200 % zoom) the top bar is 79 px too wide: every page scrolls sideways
- **Severity:** low
- **Role:** every role (low-vision users who zoom; small laptop windows)
- **Scenario:** QA-S-214
- **Related gap:** —
- **Steps to reproduce:** 1. Sign in at 1440×900 and zoom to 200 % (the same as a 720×450 CSS-pixel viewport at 2×). 2. Open the dashboard, the BoQ list, a BoQ's sheet or its Questions tab.
- **Script:** `docs/review/qa/scripts/QA-S-214-designer-checks.mjs` (the checks that fail: "200 %: \"sheet\" | \"questions\" | \"dashboard\" | \"boqs\" has no page-wide horizontal scroll (PER-7)")
- **Expected:** the page reflows to the width (WCAG 1.4.10); the header fits.
- **Actual:** `document.scrollWidth` is 799 at a width of 720 on all four pages; the element past the edge is the user menu (`user-menu`, right edge 799 px) with the person's name (`user-name`); the search box is squeezed to an icon-wide sliver. Everything else (the sheet, the actions) reflows, and Generate can still be reached.
- **Evidence:** `screenshots/QA-S-214-zoom200-dashboard.png`, `QA-S-214-zoom200-sheet.png`; `evidence/QA-S-214-designer.json` (`zoom`).
- **Suspected cause:** `apps/app/src/components/shell/user-menu.tsx:44`: the name is shown from `sm` (640 px) up (`sr-only sm:not-sr-only`), but the top bar only has room for it from about 800 px; the bar doesn't shrink or wrap its items.
- **Suggested fix:** show the name from `lg` (or let it truncate with `min-w-0`/`max-w-*`), and give the search box a minimum width.
- **Regression test:** an e2e-java layout spec (`a11y-layout.spec.ts`): at 720×450 the dashboard and the sheet have `scrollWidth <= innerWidth`.


## Notes

- **Method.** Every journey is driven through the UI in headless Chromium at 1440×900 (QA-S-214 also at 720×450 CSS px ×2 for 200 % zoom, and keyboard only); the API, SQL, MailHog, openpyxl and IfcOpenShell (`engine/.venv`) only verify. The shared helpers of these scripts are in `scripts/QA-S-PER-lib.mjs` (sheet collector for the virtualised grid, workbook reader, axe-core runner, step timer); they also import `QA-S-PRJ-lib.mjs`, `QA-S-LIB-common.mjs` and `QA-S-sheet-fixture.mjs` (`inflateRun`) read-only. 211, 212 and 214 are self-contained; 212 and 213 take `PER_STATE=<file>` to resume during development; the results above are from fresh runs (no state).
- **Platform setting.** QA-S-211 opens public sign-up through `qa.adminCall` (`PUT /admin/settings`, reason "QA run PER QA-S-211"), puts it back as soon as the account exists and again in `finally`; checked after the last run: `publicSignUp=false`, its value before. Nothing else global was changed.
- **Sample projects.** Each org's sample parse is cancelled (`qa.cancelSampleParse`) unless used; the 211 org is made through the UI, its sample is cancelled after onboarding.
- **Timings, QA-S-211** (fresh run, stack shared with four other agents): sign-up form → "check your email" 4.2 s; email link → password → signed in 2.3 s; onboarding 3.2 s; suggested setup 0.6 s; new project 2.0 s; upload 0.6 s; parse to "Ready" 60.8 s (7–14 s in quieter runs); New BoQ 0.8 s; Generate → lines 32.5 s (the run itself takes ~2 s: after the first Generate the workspace stays on the Setup tab and the script waits for the sheet, then opens it); a line's explanation 1.3 s; answering three questions and generating again 39 s; Exports-tab Excel 2.1 s; sheet Excel 1.1 s; share link 0.8 s; the share page signed out 1.1 s. A first-time user goes from the landing page to a shared, exported BoQ in under 3 minutes of waiting. `evidence/QA-S-211-timings.json`.
- **QA-S-212 federation choice.** S05 + S06 (architecture + MEP), as the orchestrator asked, instead of the plan's S07 + S08. They align: no alignment or duplicate questions were raised, so that part of F-federation is not exercised here (FED covers it). Timings (fresh run): the whole QS journey is about 2.5 minutes of waiting in the UI, the longest steps being the first federated Generate (≈ 39 s, the script waits for the sheet as in 211) and the dictionary Excel round trip (9 s); S06 was ready within the first minute. In one of three fresh runs the dictionary picked in BoQ Setup right after the page opened was not added (the BoQ kept only the seed dictionary, no message); waiting for the Setup tab to finish loading before picking avoided it in the next run, so it is recorded here, not as a bug (not reproduced).
- **Known issues met, not re-reported:** SHEET-12 / RUN-8 (the BoQ header at 1440 px reads "44 lines · genera…", see `screenshots/QA-S-211-boq-generated.png`); ORG-2 (the seat line stays "1 of 25 seats in use" after five invitations, 213); LIB-5 (212's code-list import left the made-up list's text column unmapped; the script sets it by hand); EXP-2 (the kind of a saved version's working workbook; PER-5 is a different defect of the same button); AUTH-1 / ORG-1 (the 401 of `sessions/current` on public pages, filtered from the console checks).
- **Observations, not bugs:** the line detail lists elements by name; their GlobalIds are only in the hover title (they are in the 3D view, the API and the workbook's Calculation sheet, so O3 holds); "Suggest codes" mapped `mep-items` to the made-up list's top-level section "QA" rather than an item; an estimator (member) has `editPresets: true` on a revision's permissions (consistent with the org's library settings in this org; not checked further).
- **QA-S-214 coverage.** Uses its own org (`Design Check …`) rather than the seeded `qa-ui` org: the UI area owns that fixture and inflating one of its runs would change it under them. The screens visited showed the status tags "A · working", "B · working · last saved A", "info" and the quiet suggestion tag; the review states (in review, approved, issued) are seen in 213's screenshots (`QA-S-213-four-eyes.png`, `QA-S-213-team-view.png`) with the same words. axe-core found nothing serious or critical; moderate/minor only: dashboard `page-has-heading-one` (1), sheet `heading-order` (1) and `landmark-unique` (1), versions `empty-table-header` (2). The modal focus trap (UI-1) was not retested here.
