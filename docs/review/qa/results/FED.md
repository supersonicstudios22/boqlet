# QA results · FED · Federation

Agent: wave 2, 2026-12-06. Stack: main at 47ddf6fb (app code as 0be8ff1b), production app build, local Docker backend.

## Scenario results

| Scenario | Title | Result | Evidence | Bugs | Notes |
|---|---|---|---|---|---|
| QA-S-133 | Architecture + structure (S07 + S08): duplicates, alignment, overlaps | fail | `scripts/QA-S-133-fed-arch-structure.mjs` (34/35); `screenshots/QA-S-133-run1-header.png`, `QA-S-133-filter-duplicates.png`, `QA-S-133-filter-model-s08.png`, `QA-S-133-answered.png`, `QA-S-133-overlaps.png`, `QA-S-133-final-header.png`; `evidence/QA-S-133-federation.json` | FED-1 | First run = baseline `stack/F01-default` exactly: 76 lines (quantity, unit, element count), 79 question ids with the same blocking flags (15 `duplicate_conflict`, 2 blocking, both suggesting `structure`; blocking `alignment:architecture\|structure`: 16 of 24 shared GlobalIds agree, move (−19.824, −18.808, −0.8) m, turn 37°), warnings the baseline's, CL_W1 455.49 m², `needs_input` (header: "10 questions need an answer"). Kind and model filters, "group by model" correct; the two blocking duplicates answered "structure" and the alignment "align" in the UI (stored as decisions). Run 2: 1 blocking `overlap:architecture\|structure:IfcSlab` appears once aligned and keeps the run `needs_input` (D87); answered "structure" in the UI, run 3 `complete`. Quantities: see Notes, every move explained by an answer |
| QA-S-134 | Architecture + MEP (S05 + S06): discipline ownership | pass | `scripts/QA-S-134-fed-arch-mep.mjs` (18/18); `screenshots/QA-S-134-questions-by-model.png`, `QA-S-134-sheet-filter-mep.png`, `QA-S-134-detail-mep.png`, `QA-S-134-detail-architecture.png`, `QA-S-134-viewer-by-model.png`; `evidence/QA-S-134-arch-mep.json` | — | `complete`; 60 lines equal engine baseline `F02-default` exactly; 4 questions = baseline. Against S05 and S06 run alone (engine baselines summed per key): no line added or removed, no quantity changed; one line's element count differs (see Notes). No line mixes the two models; `lines?modelId=` 41 (S05) / 16 (S06) of 60, the sheet's model filter shows "Filtered: 16 of 60 lines"; line details name the file per element; the viewer colours by model (two legend entries, 218 and 926 elements, two colours) |
| QA-S-135 | Non-blocking overlaps by the federation preset | pass | `scripts/QA-S-135-fed-nonblocking-overlaps.mjs` (17/17); `screenshots/QA-S-135-setup-federation.png`, `QA-S-135-header.png`, `QA-S-135-sheet-warnings.png`, `QA-S-135-questions-overlap.png`; `evidence/QA-S-135-nonblocking.json` | — | With every duplicate, the alignment and the other blocking questions answered, "Fed F01" on the default preset stays `needs_input` on the blocking `overlap:…:IfcSlab`. The library editor copies `federation-default`, sets `overlapBlocking: false`, saves and publishes; the estimator picks it in Setup → Advanced (stored as the published version id). The copy BoQ's run is `complete`; the same overlap is still asked, not blocking, unanswered; a `federation_overlap` warning "1 IfcSlab may be counted twice (architecture and structure)"; header: "COMPLETE · 11 lines to confirm · 57 optional questions, 1 about the models" (link to the questions); the Questions tab filtered to overlaps lists it. No line differs from the blocking run. See Notes on where the overlap is shown |
| QA-S-136 | Models that don't meet in space | pass | `scripts/QA-S-136-fed-models-apart.mjs` (15/15); `screenshots/QA-S-136-sheet-warning.png`, `QA-S-136-viewer-apart.png`; `evidence/QA-S-136-apart.json` | — | The plan's pair S03 + S09 does meet in space (both modelled about the origin; engine element boxes S03 x −29.6…8.9 / y −15.0…9.3, S09 x −9.2…7.6 / y −2.8…5.9), so no `federation_coordinates` warning is right; no alignment, overlap or duplicate question; the federated lines are exactly S03's and S09's lines summed per key, each single run equal to its stack baseline. A pair that really is apart, S09 + S12 (S12 at x 15.4…34.8, z 54.4…83.0): one warning "S09-samplehouse-ifc4.ifc and S12-ios-478-walls-missing-subtractions.ifc do not overlap in space: different coordinate systems? …", no alignment question, the "1 warning" toggle sits above the sheet's lines and opens to the message; the viewer loads both and shows them apart as modelled (colour by model) |
| QA-S-137 | Ownership and scope per revision | fail | `scripts/QA-S-137-fed-ownership-scope.mjs` (13/14); `screenshots/QA-S-137-scope-dialog.png`, `QA-S-137-scope-dialog-subtypes.png`, `QA-S-137-setup.png`; `evidence/QA-S-137-scope.json` | FED-2 | Setup tab: S08's discipline set to MEP for this BoQ only, S07's BoQ scope edited in the dialog; both stored in the revision inputs, `pendingChanges: ["inputs.models"]` until Generate; the models keep `structure` and an empty scope, before and after the run; a new BoQ in the project takes the models' own settings. The run's model report: S08 `discipline: mep`, S07 `excludedByScope` 0 → 35 (= the scope preview). "Exclude IfcFurnishingElement" itself selects nothing in S07 (FED-2); the subtypes added by name exclude the 35. S08 as MEP removed two lines (`linear-other \| IfcMember \| Stringer…` 0.1 m, `stairs \| Non-Monolithic Run…` 1 nr): the S08 copy of the stair aggregate is now kept, so its parts are `covered_by_parent` in `stairs \| Stair` (explained by the ownership change) |
| QA-S-138 | Models per BoQ limit | fail | `scripts/QA-S-138-fed-models-per-boq.mjs` (16/18); `screenshots/QA-S-138-setup-limit-dialog.png`, `QA-S-138-setup-after.png`, `QA-S-138-new-boq-limit.png`; `evidence/QA-S-138-limit.json` | FED-3 | Own Free org `qa-fed-free-…` (1 seat, so the owner acts as estimator) with S05, S06, S07 ready. Live plans Free 2 / Professional 6 / Team 12. A BoQ with S05 + S06 is made; adding S07 answers `402 {"code":"limit_reached","details":{"current":3,"limit":"maxModelsPerBoq","max":2}}` and the BoQ keeps two models; a new BoQ with three models, or on the defaults (every ready model), is refused the same way, never cut silently. UI: ticking S07 in the Setup tab opens the limit dialog "Models in one BoQ: 3 of 2 in use." and the box is not left ticked; the New BoQ dialog (which ticks every ready model) shows the same dialog on submit. Professional: 6 accepted, 7th `402 {current 7, max 6}`; Team: 12 accepted, 13th `402 {current 13, max 12}` (S01 copies as extra models). After a downgrade Team → Free, a 12-model BoQ can't Generate (402, expected) and can't be changed at all except straight down to 2 (FED-3) |
| QA-S-139 | A model version replaced under a working federated BoQ | pass | `scripts/QA-S-139-fed-version-replaced.mjs` (16/16); `screenshots/QA-S-139-new-version-notice.png`, `QA-S-139-changes-vs-A-same.png`, `QA-S-139-changes-vs-A-s17.png`; `evidence/QA-S-139-version-replaced.json` | — | "Fed F01" answered (24 decisions: duplicates, alignment, contradictions, names, the overlap), `complete`, saved as A (new working version B). S08 uploaded again as v2: ready in 0.26 s (parse reused); the BoQ says "newer version 2" and keeps v1 until the header's "Use v2"; Generate: the same 79 question ids, all 24 answers applied, `complete`, no line changed; the report against A: 0 added / removed / changed, 74 unchanged, "What differs: model versions."; the Changes tab shows the same. Then the realistic revision S07 → S17 as architecture v2 (parsed in 89.5 s): all 24 answers still apply, no new question, and again no line, element or question difference — checked in the files: all 454 measured S07 elements keep their GlobalId in S17 (only 60 `IfcDistributionPort` and 4 `IfcOpeningElement` change ids; 54 `FireRating` properties added), so an identical BoQ is right |

## Bugs

### FED-1 · The alignment question says "Quantities do not change" and lists no affected line, yet answering "align" moves four BoQ lines
- **Severity:** medium
- **Role:** estimator (anyone answering questions)
- **Scenario:** QA-S-133
- **Related gap:** —
- **Steps to reproduce:** 1. A BoQ with S07 (architecture) and S08 (structure), default presets; Generate. 2. Read the blocking question `alignment:architecture|structure`: "… Align them for the checks between models (overlaps, duplicates, openings, rooms)? Quantities do not change. Unanswered, they are compared as modelled."; its `affectedLines` is `[]`. 3. Answer "align"; Generate.
- **Script:** `docs/review/qa/scripts/QA-S-133-fed-arch-structure.mjs` (the check that fails: "4: the alignment question tells what its answer does to the BoQ")
- **Expected:** the question tells what the answer does to the BoQ: once aligned, the ownership check finds structure's walls and column in the place of three architecture elements and leaves those copies to structure, so lines change. Either the message says so and `affectedLines` lists the lines, or the answer changes no quantity.
- **Actual:** answering "align" changes four lines: `walls | CL_W1` 455.49 → 325.91 m² (11 → 9 elements), `formwork-walls` 1296.48 → 1037.31 m², `columns-concrete | M_1000` 4.10 m³ removed, `formwork-columns | … M_1000` 18.06 m² removed. Each lost element is an architecture copy (`0NWseyvsH7_gBW225aGtwW` 74.40 m², `0NWseyvsH7_gBW225aGtx$` 55.18 m², column `3lIj7B0LnBjf0mvxk2zuuc` 4.10 m³) that run 2's log says is "left to S08-revit-str-ifc4.ifc (structure), which has it as `3TxIfPTYb4LhjW_mMhaW$_` / `0TdQ3qJgP7IRf$P59Iqauf` / `3OQjd9jwr1COqcP44Fm6HA`", and those structure elements were counted in both runs: the unaligned run counted the same walls and column twice. The aligned numbers are the right ones; the question's text and its empty affected-lines list tell the estimator the opposite, so "keep" (compare as modelled) looks harmless and leaves the double count (129.58 m² of wall, 259.17 m² of formwork, 4.10 m³ of concrete) in a BoQ that can then be `complete`.
- **Evidence:** script output `PASS … CL_W1 = 455.49 m2 less the two architecture copies … {"now":325.91,"expected":325.9}`, `FAIL … {"moved":["walls | CL_W1 | True |  | m2","formwork-walls | m2","columns-concrete | M_1000 |  | m3","formwork-columns | columns-concrete | M_1000 |  | m3 | m2"],"affectedLines":[]}`; run 1 warnings `federation_hole` IfcWall 7 / IfcColumn 3 → run 2 IfcWall 5 / IfcColumn 2; `evidence/QA-S-133-federation.json` (`run1to2`).
- **Suspected cause:** `engine/ifc_boq/alignment.py:232-237` (`question()`) writes "Quantities do not change" and sets no `affectedLines`; `apps/app/messages/en/engine.json:15` (`alignment`) repeats it (and the decision log line `:95` "its quantities do not change"). The transform is used for the ownership/hole check in `federation.py` (step 4), which decides which copy is taken, so the BoQ does change.
- **Suggested fix:** say what aligning does ("Aligned, elements one model has in the other's place are taken once: lines can change") and fill `affectedLines` with the lines whose elements the aligned ownership/overlap checks would move (the engine can compute both frames); keep "the models themselves are not moved".
- **Regression test:** an engine test in `engine/tests/` on the F01 pair: the alignment question's `affectedLines` names `walls | CL_W1 …` and the message no longer claims no change; and a shared scenario asserting the aligned run's CL_W1 = 325.91 m².

### FED-2 · A scope rule on a parent IFC class selects none of its subtypes: "exclude IfcFurnishingElement" leaves an IFC4 model's 35 furniture elements in
- **Severity:** medium
- **Role:** estimator, lead (BoQ scope), anyone editing a model's scope; library editors writing class selectors
- **Scenario:** QA-S-137
- **Related gap:** —
- **Steps to reproduce:** 1. A BoQ with S07 (Revit 2021, IFC4: 32 `IfcFurniture`, 3 `IfcSystemFurnitureElement`). 2. Setup tab → S07 → "Edit scope" → Exclude → pick class `IfcFurnishingElement` (offered by the picker's furniture group). 3. Or `POST /model-versions/{S07}/scope-preview {"scope":{"exclude":[{"ifcClass":"IfcFurnishingElement"}]}}`.
- **Script:** `docs/review/qa/scripts/QA-S-137-fed-ownership-scope.mjs` (the check that fails: "1: 'exclude IfcFurnishingElement' selects S07's 35 furnishing elements")
- **Expected:** the rule selects the model's furnishing elements: in IFC4 `IfcFurniture` and `IfcSystemFurnitureElement` are subtypes of `IfcFurnishingElement` (the plan's step and the scope's own description, "ignore furniture in this model", D44).
- **Actual:** the preview says "Selects nothing in this model: check the class, field and value." (`{"count":0,"classes":[]}`), and a run with it excludes 0 elements. Only naming the subtypes (`IfcFurniture` 32, `IfcSystemFurnitureElement` 3) excludes them (`excludedByScope` 35). The same rule on an IFC2x3 model works (QA-S-063 counted 61 `IfcFurnishingElement` in S05), so a firm's scope or rule written once behaves differently per schema. The warning in the dialog is the workaround's only hint.
- **Evidence:** script output `FAIL … {"preview":{"state":"nothing","count":"0",…},"apiPreview":{"count":0,"classes":[]}}`, `INFO dialog previews with the subtypes added: [["nothing","0"],["count","32"],["count","3"]]`; run 2 model report `excludedByScope: 35`; `screenshots/QA-S-137-scope-dialog.png`.
- **Suspected cause:** `engine/ifc_boq/rules.py:274-276` (`select`, shared by rules and federation): `ifcClass` matches `el["ifc_class"]` or `el["ifc_class_raw"]` exactly, with no IFC inheritance; the parser keeps `IfcFurniture` as its own class.
- **Suggested fix:** match an `ifcClass` selector on the element's class or any of its IFC supertypes (the parser can record the supertype chain from the schema, e.g. `ifcopenshell` `is_a(…)`), or at least expand the abstract parent classes the picker offers (`IfcFurnishingElement`, `IfcBuildingElement`, `IfcFlowSegment`…) to their subtypes; keep the "selects nothing" warning.
- **Regression test:** an engine test in `engine/tests/` on S07 (or a tiny IFC4 file with one `IfcFurniture`): `scope-preview`/federation `exclude: [{ifcClass: "IfcFurnishingElement"}]` counts it; and the same for a rule selector.

### FED-3 · After a downgrade, a BoQ over the models-per-BoQ limit refuses every input change that doesn't bring it straight down to the limit (removing one model, changing a preset)
- **Severity:** medium
- **Role:** estimator, lead in an org whose plan was lowered (trial or pass ending, admin plan change, billing)
- **Scenario:** QA-S-138
- **Related gap:** —
- **Steps to reproduce:** 1. On Team, a BoQ with 12 models. 2. The org moves to Free (`maxModelsPerBoq` 2). 3. `PATCH /revisions/{working}` with 11 of the 12 models, or with only `{"federationVersionId": null}` (a preset change, models untouched).
- **Script:** `docs/review/qa/scripts/QA-S-138-fed-models-per-boq.mjs` (the checks that fail: "after a downgrade, a BoQ over the limit can still be reduced (removing a model is not refused)" and "… a change that adds no model (a preset) is not refused")
- **Expected:** as for seats ("a grant is refused only when it adds past the plan, so an org already over its seats after a downgrade can still make changes that add none", plans-and-limits.md), a change that adds no model is accepted; Generate may stay refused until the BoQ fits.
- **Actual:** 12 → 11 models: `402 limit_reached {current: 11, max: 2}`; a preset-only change: `402 {current: 12, max: 2}`, and the app shows the limit dialog "Models in one BoQ: 12 of 2 in use." for a change that has nothing to do with models. Only a change straight to ≤ 2 models is accepted. Generate answers `402 {current: 12, max: 2}` (consistent with the plan).
- **Evidence:** script output `INFO removing one model from it on Free (12 → 11, still over 2): {"status":402,…,"current":11,"max":2}`, `INFO a preset-only change … {"status":402,…,"current":12,"max":2}`.
- **Suspected cause:** `services/api/src/main/java/com/boqlet/api/boq/BoqInputs.java:98` (`validate`) checks the size of the whole merged input on every PATCH, not whether the patch adds models (`before` is at hand there).
- **Suggested fix:** check `maxModelsPerBoq` only when the new model count exceeds both the maximum and the count before (`before.getModels().size()`); keep the check on create and on Generate.
- **Regression test:** a Java test in `services/api/src/test/...` (BoQ inputs): an over-limit revision after a plan change accepts a preset change and a model removal, refuses an addition with 402.

## Notes

- **Org and data.** One Team org `qa-fed-…` (owner, estimator, lead, viewer; sample parse cancelled, setup finished). The six
  samples were parsed once in project `P-fed` (S07 42.6 s, S08 49.5 s, S05 11.6 s, S06 36.1 s, S03 4.4 s, S09 4.3 s from
  upload to ready, queue shared); every scenario then makes its own project and uploads its samples again, which the
  org's same-sha256 reuse makes ready in about a second. The org and people are remembered in
  `%TEMP%/qa-fed-state.json` (`QA_FED_STATE`) so a re-run reuses them; delete it to start from a new org.
  Decisions are per project, so each scenario's project starts unanswered.
- **QA-S-133 quantities, all explained.** Run 1 = baseline. Run 1 → 2 (answers: the 2 blocking duplicates "structure",
  alignment "align", the other 7 blocking questions with the engine's suggestion: 4 contradictions "geometry", names
  `Wall - Timber Clad` and `SIP 202mm Wall - conc clad` → `wall.external` (first candidate), `Rubble` → `unspecified`):
  CL_W1 455.49 → 325.91, formwork-walls 1296.48 → 1037.31, columns M_1000 and their formwork removed (FED-1: the
  alignment's ownership check), `paint-walls | None` renamed `paint-walls | wall.external` with the same 281.29 m² (the
  name answer). Run 2 → 3 (overlap IfcSlab "structure"): `slabs | Pad 2` 436.76 → 149.42 m², the architecture slab's
  overlapping copy dropped (checked: the line lost only GlobalIds of the overlap question). The plan's "CL_W1 455.49 m²
  from the structure copy" holds for the first run; the duplicate answers ("structure" = the copy already used) moved
  nothing. The plan's step order (overlaps answered before regenerating) cannot be followed: the overlap question only
  exists once the alignment is answered and the run regenerated.
- **QA-S-133 UI.** The questions' model filter names a model as "discipline · file name" (`architecture ·
  S07-revit-arc-ifc4.ifc`), the sheet and the line detail by file name, never by the model's own name ("S07 ARC"); with
  two versions of one file name in one BoQ that would be ambiguous, but it is not wrong here. Alike duplicates sit
  collapsed under one heading (E-08); the script opens the group as a person would. The alignment question's
  `suggestion` is `keep` while its recommended option is `align` (the value used unanswered vs the advice): consistent
  with the message, noted only.
- **QA-S-134 element count.** `paint-walls | wall.party` has 157.67 m² both alone (S05) and federated, but 24 elements
  alone and 50 in the federation (the federated trace lists the party wall once per room face, e.g. `…:143239 [face a
  Bathroom 2]`, `[face a Bedroom 2]`); the engine baseline F02 has the same 50. Quantity right; the element count of
  that line means "faces" in a federation. Not reported as a bug.
- **QA-S-135 where the open overlap shows.** The header names no overlap: it says "57 optional questions, 1 about the
  models" and links to the Questions tab, where the overlap is listed (filter "overlap"); the sheet's "18 warnings"
  toggle opens a list where "1 IfcSlab may be counted twice (architecture and structure)." is the last of 18 (after 15
  `federation_hole`, `implausible` and `unhosted_opening` lines, in a list capped at 12 rem with a scroll). It is never
  hidden, as BR-31 asks, but it is easy to miss on a "COMPLETE" BoQ; a suggestion, not a bug.
- **QA-S-136 pair.** The plan's S03 + S09 premise ("don't meet in space") does not hold for these files; the scenario
  was run on S03 + S09 (no warning, correct) and on S09 + S12 (warning). S12 is small (parsed in seconds).
- **QA-S-137 discipline choice.** The Setup tab's discipline list is fixed (`architecture, structure, mep`,
  `apps/app/src/features/boqs/setup-tab.tsx:23`), while the model form offers the federation presets' discipline keys
  (QA-S-098); a BoQ on a preset with a fourth discipline can't pick it per revision in the UI. Not tested further (no
  such preset in this org); noted for LIB.
- **QA-S-139.** The first run of the script reported 15/16: its Changes-tab check counted `summary-linesUnchanged` (74)
  as a change (my regex); fixed, re-run. "Saved as A" is `POST /revisions/{id}/issue` (as VER did). The S17 pair
  turned out not to move any quantity (see the row); a revision that moves elements is in VER's S18 → S19.
- **Timings under load (queue shared with wave 2).** Runs of the S07 + S08 federation took 20–60 s each; S17's parse
  89.5 s; every script finished within 15 minutes.
- **Settings.** No platform setting was changed. Plans changed only on the area's own orgs (`qa-fed` stays Team;
  `qa-fed-free` ends on Free).
- **QA-S-138 neighbours.** The New BoQ dialog ticks every ready model whatever the plan allows (16 on Free in the
  re-run), so on a Free project with three or more models the first "Create" always meets the limit dialog; it then
  explains the limit, so this is a suggestion (tick at most `maxModelsPerBoq`), not a bug. Limit refusals are not
  in the org audit log (none found for `%limit%`); not asked by the plan. The Free org stays on Free (it is the area's
  own); the main `qa-fed` org was never moved off Team.
