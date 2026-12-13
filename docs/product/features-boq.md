# Models, BoQs and the sheet

The main loop of boqlet, as built: upload model versions → generate a BoQ → answer the questions the engine
can't decide → edit the sheet → save, approve and confirm versions → export and share. Each feature keeps its
F-id; code and tests cite `F06 §6` (item 6 of the feature's Behaviour list) and `F06-AC3` (its 3rd acceptance
criterion). What is not built or differs is only in [known limitations](known-limitations.md).

> **Ease of use (P72, [plan](ease-of-use-plan.md)).** The BoQ tabs read Sheet · Questions · Inputs (`?tab=setup`) ·
> Viewer · Exports, then Changes · Versions · Log. **Create and generate** is the create dialog's primary (the name
> prefilled, the presets folded under "Measuring setup"). The line detail opens with **Where this line comes from**
> (text, item, unit, quantity: where each is decided, with links into the Library, DEC-418) and **Rename…** with
> three scopes: only in this BoQ (a description edit), every BoQ for this model type (a meaning in the firm's Names
> and a line text that prints it, DEC-415), every line of this item number (the item text). Questions lead with the
> decision in plain words and each answer says what it does. The first-run checklist and tips (DEC-419) sit on the
> dashboard, the project overview and the screens they point at.

## The main loop (FL-2)

```mermaid
sequenceDiagram
  actor E as Estimator
  participant UI as Next.js app
  participant API as Java API
  participant S as Object storage
  participant W as Engine worker
  E->>UI: Drop IFC files on the Models page
  UI->>API: POST /models/{m}/versions
  API-->>UI: version + signed upload URL(s)
  UI->>S: PUT file (parts above 100 MiB)
  UI->>API: POST /model-versions/{v}/complete
  API->>W: parse job → parsed.json, geometry.glb, meshes.npz, scene.json
  API-->>UI: SSE job.finished, notification
  E->>UI: Create BoQ (project defaults), Generate
  UI->>API: POST /projects/{p}/boqs, POST /revisions/{r}/runs
  API->>W: run job (resolved presets, decisions, edits, manual lines)
  API->>API: ingest lines, questions, log → complete or needs_input
  E->>UI: Answer questions (bulk), edit lines, add manual lines, Generate again
  UI->>API: POST /projects/{p}/decisions, POST /boqs/{b}/overrides, POST /revisions/{r}/runs
  E->>UI: Save version "A" (note, not-in-the-models tick)
  UI->>API: POST /revisions/{r}/issue → frozen Excel, new working version
  E->>UI: When the BoQ is done: Confirm
  UI->>API: POST /boqs/{b}/confirm
```

With approval on (F09 §4), Save is Submit → Approve → Save. A new model version restarts the loop from the
working version (F08); answers carry over, so only new questions are asked.

## F03 Models and versions

Bring IFC files into a project as versions of discipline models, process them in the background, and show what
is in them and what is wrong before any BoQ is made.

0. **One drop zone** (C-38, D136): on the project's Models page every IFC file dropped or chosen (several at
   once for a federated set) becomes a model named after the file (discipline `detect`) with the file as its
   first version; one file opens its version page. A file dropped on a model's row is that model's next
   version. "Add an empty model…" (name and discipline first, the file later) is the secondary path.
1. **Create model:** name and discipline: `architecture`, `structure`, `mep` or any key of the org's
   federation settings (TF-128). Left at `detect`, the discipline is taken from the first version's
   `disciplineGuess`.
2. **Upload a version** (direct to storage, [jobs and worker](../architecture/jobs-and-worker.md)):
   1. The browser checks the extension (`.ifc`, `.ifczip`), the first bytes (`ISO-10303-21;` or a zip; C-39) and
      the size against `maxModelVersionMb` (decimal MB as the API counts it; the refusal names both sizes,
      C-40). Processing minutes are checked before any upload (TF-076).
   2. `POST /models/{id}/versions {fileName, sizeBytes, sha256?, note?}` → the version and its upload
      instructions; `402 limit_reached` on `maxModelVersionMb` or `processingMinutesPerMonth`.
   3. The browser PUTs the file with progress. Above 100 MiB it gets one signed URL per 16 MiB part and sends
      three parts at a time, each retried three times with backoff, then hands every part's ETag to `complete`.
      URLs last an hour; `POST /model-versions/{id}/upload` renews them (`409 upload_not_awaited` once the file
      is in; A-40). An interrupted upload resumes in the same tab with only the missing parts, and after a
      reload when the person chooses the same file again (name and size checked; parts whose MD5 ETag matches
      are skipped; E-27).
   4. `POST /model-versions/{id}/complete`: the backend checks the object and its `ISO-10303-21` header,
      computes the sha256 if missing, and either reuses an identical parse (same sha256 in the org → `ready`
      at once) or queues a `parse` job.
   5. Live progress over SSE (`job.progress`): stages `download`, `read`, `geometry`, `verify`, `write`.
3. **Parse job output** (engine `parse_file`): `ModelSummary`, checks and artifacts (`parsed.json`,
   `geometry.glb`, `meshes.npz`, `scene.json`). The version becomes `ready`, the model's latest version moves,
   the uploader gets `model_version.ready` (emailed when the parse took more than 2 minutes), and members
   working on BoQs that use an older version get `boq.new_version_available`.
4. **Failure:** the version becomes `failed` with a code and a plain message: `not_ifc`, `unsupported_schema`,
   `corrupt_file`, `parse_timeout`. A failed version keeps its number, says why and what to do, and offers
   another file or its removal; Retry is offered for retryable errors; a failed parse can be dismissed from
   Needs you (C-39, D135).
5. **Input-check report** (version page): one summary line first ("3 checks may affect quantities") with plain
   names for kinds of elements, the checks under "Technical checks" (C-41). Header (file, size, schema,
   authoring app, uploader, note, parse time), storeys with elevations, counts by IFC class, openings,
   spaces; **checks** grouped by `CheckCode` with counts, severity and affected GlobalIds, each row opening the
   viewer with those elements (TF-125); a **names preview** (`POST /model-versions/{id}/names`) showing which
   material and type names the project's dictionaries resolve, so upcoming name questions are visible before
   Generate.
6. **Versions table:** number, date, uploader, note (editable, `PATCH /model-versions/{id}`), status, element
   count and the BoQ versions that use it (links). Ticking two ready versions compares their input-check
   summaries: totals, then only the classes and checks that changed (D-32). The element-level diff comes from
   runs (F08).
7. **Scope rules**, edited with the Library's selector parts (D-34): on the model page the scope new BoQs
   take; in a BoQ's Setup tab ("Edit scope") that BoQ's own. The engine checks a rule on save
   (`400 invalid_scope`); as a rule is typed the dialog shows what it selects in the version by IFC class, or
   that it selects nothing (`POST /model-versions/{id}/scope-preview`, E-32). Changing the model's scope
   doesn't change existing BoQs; renaming a model keeps its scope.
8. **Remove a version:** a version nothing uses can be removed from the table or its page. A used one answers
   `409 version_in_use` naming what uses it (TF-032) and can be **archived** instead (E-26): it leaves every
   version picker while its BoQs keep it; the model's latest version can't be archived (`409 version_latest`).
   "Remove model" archives the model (P54 Q50, TF-080).

Also:
- The same content uploaded twice is a new version number shown as identical, with no second parse.
- Versions left in `awaiting_upload` are cleaned up after 24 h.
- Models in different coordinate systems: the run raises an `alignment` question to align them for the checks
  between models (D-52); models that still don't meet in space are warned about (BR-32).
- The models list shows the newest failed or processing attempt of each model.

API: tag Models in `packages/api/openapi.yaml` (`/projects/{projectId}/models`, `/models/{modelId}/versions`,
`/model-versions/{versionId}/…`), plus `GET /jobs/{jobId}` and SSE `GET /events`.

**Acceptance** (cited as F03-AC1…):
- AC1 Uploading the Duplex shows upload progress, processing stages, then the report, with no page reload.
- AC2 Leaving and coming back during processing shows the live state; a notification arrives when it is ready.
- AC3 A non-IFC file fails with `not_ifc` and a readable message, and no job is retried.
- AC4 Identical content uploaded twice in an org parses once (one parse job, two versions).
- AC5 Every check row opens the viewer with exactly the affected elements highlighted.
- AC6 A file over `maxModelVersionMb` is refused before the upload starts (browser) and at version creation
  (server).

## F04 BoQs and runs

A BoQ is built from chosen model versions under chosen presets; generating it is a background run whose result
is complete or needs input.

1. **Create BoQ:** name (required) and description. Creates the working version (a `draft` revision) with
   inputs from the project defaults and every model's latest `ready` version (each can be unticked); checks
   `maxModelsPerBoq`. **From a model:** a ready version's notification opens its page, whose primary action
   "Generate a BoQ" is a short dialog with the project's presets preselected (B-17, DEC-68). Presets are chosen
   per BoQ, never per upload: parsing doesn't depend on them.
2. **Setup panel** (the revision's inputs; editable only in `draft`):
   - **Models:** checkbox, version picker (default latest ready), discipline, scope summary with "Edit scope"
     (F03 §7); a "new version available" badge when a newer ready version exists.
   - **Rule set:** system, org and project rule sets, latest published version by default or pinned to a
     version.
   - **Classifications:** ordered multi-select; the first is the default grouping. One whose code list needs
     a download (`available: false`) says why.
   - **Dictionaries:** ordered layers global → company → project; the project dictionary is always last and
     can't be removed.
   - **Federation settings** and **resolution settings** (advanced). An unanswered federation overlap keeps
     the run in needs input unless the federation settings' `overlapBlocking` is off (A-19, D87).
   - **The org's preset policy** (D-29, D172): owners and admins choose per preset kind which presets a BoQ or
     project defaults may newly choose (Settings › General, "Presets BoQs may use"; `OrgSettings.presetPolicy`):
     any (default), the firm's own (no system presets) or only those ticked. Pickers leave the others out
     (`Preset.allowed: false`); the API refuses a new choice outside the policy with `409 preset_not_allowed`
     naming the preset. Not retroactive: what a BoQ or project already uses keeps working, marked "not allowed
     for new choices"; the sample project is exempt. An input whose preset isn't among the project's defaults
     is marked "differs from the project default".
3. **Generate** (`POST /revisions/{id}/runs`): the backend resolves the inputs into a run job input (flattened
   preset documents, model version artifacts, project decisions, line edits and manual lines;
   [jobs and worker](../architecture/jobs-and-worker.md)), creates `Run(queued)` and a `run` job (checks
   `processingMinutesPerMonth`). Live stages: `load`, `names`, `measure`, `federate`, `rules`, `classify`,
   `export`, `index`. On success it ingests the `BoqResult` (lines, line elements, questions, warnings, log),
   sets the run `complete` or `needs_input`, moves `revision.currentRunId` and notifies the requester. On
   failure the run is `failed` with a retry, and the previous current run stays shown. A second Generate runs
   beside the active one; the newest finished run becomes current (TF-094).
4. **Pending changes:** `revision.pendingChanges` (e.g. `["decisions", "inputs.ruleSet"]`) lists what differs
   from the current run's request; the sheet's banner names it (F06 §6). Save version, and Submit with approval
   on, are disabled while it is non-empty (BR-22).
5. **Run history** (Versions tab): runs per revision with time, who, status, line and flagged counts, duration.
   An earlier finished run of the working version opens read-only (`?run=`: Sheet, Viewer and Log, with its
   own lines and edits; D-33); any two runs compare (F08).
6. **Archive a BoQ** (lead): hides it from the list and makes it read-only; restore with `PATCH /boqs/{boqId}`
   `{archived: false}`. The list offers "Show archived" when the project has one
   (`GET /projects/{projectId}/boqs?includeArchived=true`; without it archived BoQs are left out, BUG-007).
   Different from confirming (F09 §5) and from archiving the project (F02 §7).
7. **Several BoQs per project**, e.g. a cost check and a tender BoQ under different rule sets, from the same
   models and the same project decisions.

Header by run status:

| Run status | Header shows |
|---|---|
| none | "Not generated yet" + Generate |
| queued / running | progress bar with stage and Cancel; from the click on, "Waiting to start" and the sheet's skeleton (BUG-067) |
| complete | line count, flagged count, run time, the revision's state; non-blocking questions about the models as "N questions about the models to check" (A-19) |
| needs_input | "N questions need an answer before this BoQ is complete" → Questions tab |
| failed | the error and Retry over the last good run; an `invalid_formula` is worded from its details (item, slot or scope rule, its text) with a link to Setup |

Also: a preset version archived under a draft still generates, with a warning to choose a newer one. A model
removed from the inputs leaves its decisions in the project; questions that no longer occur just don't appear.

API: `/projects/{projectId}/boqs`, `/boqs/{boqId}`, `/revisions/{revisionId}`, `/revisions/{revisionId}/runs`,
`/runs/{runId}`, `/runs/{runId}/result`.

**Acceptance** (cited as F04-AC1…):
- AC1 Creating a BoQ in a project with two ready models preselects both latest versions and the project defaults.
- AC2 Generating the Duplex BoQ (cached parse) finishes in under 10 s end to end and shows the sheet without a
  reload.
- AC3 A run with blocking questions lands in `needs_input`, and the header links to the questions.
- AC4 Changing any input shows the pending changes and disables Save version until regenerated.
- AC5 Two runs with different classifications have identical quantities per line key (BR-02, automated).
- AC6 With the policy "firm presets only", choosing a system example answers `409 preset_not_allowed` with a
  reason; a BoQ that used it before keeps it (`boqs.test.ts`).

## F05 Questions and decisions

The engine asks when it can't decide. Answers are stored once per project and apply to every run, every BoQ and
every new model version; that scope is shown where it matters (C-17).

| Kind (`QuestionKind`) | Example | Answer control | Blocking |
|---|---|---|---|
| `unknown_name` | Material "BETON C25" (14 elements) is in no dictionary | term picker, "Not relevant", up to 3 fitting terms, search over translations and aliases (C-16) | if a rule needs the field; placeholders ("Default", "<By Category>") never |
| `missing_data` | Door D-12 has no width; a rule needs it | number with unit, or "flag the line" | rule's `onMissing: ask` |
| `unmatched` | 23 IfcFurniture "Chair-Desk" are measured by no rule | rule picker or exclude | no |
| `double_claim` | Two rules measure the same slab for area | choice of rule | yes |
| `unclassified` | A line has no code in "ACME cost codes" | code picker | if the map says `ask` |
| `classification_conflict` | Two map rules give different codes | code picker | no |
| `contradiction` | Wall W-3 states 12.1 m³, geometry 9.8 m³ (−19 %); also IsExternal vs the type, a type name's material (D-04) | reported / geometry, recommended marked | above the block threshold (resolution settings, default 50 %), unless a unit error (the geometry is recommended; D71–D73) |
| `overlap` | W-3 (Architecture) and W-77 (Structure) overlap 96 % | keep A / keep B / keep both | unless `overlapBlocking` is off |
| `duplicate_conflict` | Copies of one GlobalId in two models disagree | the model whose copy is measured (A-18, D86) | per settings |
| `alignment` | Two models disagree on coordinates | align them for the checks between models (D-52) | per settings |
| `orphan_override` | An edit no longer matches a line | remove the edit / keep for later | no |
| `stale_override` | The model moved under a quantity edit (D-36) | keep the edit, or restore the line | no |

1. **Questions tab** (`GET /runs/{runId}/questions` joined with project decisions): unanswered and blocking
   first, then by kind and occurrences; filter by kind, model (grouped by model in a federated BoQ, C-19) and
   answered. A run lists the questions it asked plus those its decisions answered (TF-137). Each question lists
   the lines its elements feed (C-15); questions that change nothing are under "For information", collapsed.
   Alike open questions (one kind, answer, class, type or name and the same differing fields) are one group,
   answered at once with ids still per element (E-08). The header says "Complete" and then what is left; the
   tab badge names blocking and optional questions (C-20). Viewers see questions and decisions read-only (Q44).
2. **Answering** writes a project decision: `POST /projects/{projectId}/decisions`
   `{decisions: [{questionId, kind, answer, note?}]}`, one or many (bulk only within one kind and answer type).
   `?dryRun=true` lists the revisions that would go back to draft (BR-23); the warning shows only when that list
   isn't empty. Replacing a colleague's answer is asked first, naming them and the BoQs it applies to, and they
   are told (`decision.replaced`, C-17).
3. **Not auto-regenerated:** the sheet's pending banner counts answers not applied yet with the edits, with
   "Apply now" (C-08, F06 §6).
4. **Suggestion:** a question's `suggestion` is preselected and marked; a click on it, or Space/Enter, accepts
   it (P54 Q60, TF-173). Arrow keys move the choice without answering (BUG-052). Name questions can also offer
   proposals from bSDD and the operator's name suggester, where the platform admin allows the source and the
   org opted in ("Suggest terms"; D-06b, D-07, E-29); nothing is applied without a click.
5. **Name answers:** the term becomes a decision; "Also add to the project dictionary" (default on) publishes a
   project-dictionary version with the entry, which follows the answer: clearing or replacing the answer
   publishes a version without it (`answer:<field>:<raw>`, BUG-008), and a confirmation says so (BUG-114).
6. **Promote** (library editor): `POST /decisions/{decisionId}/promote {dictionaryPresetId}` publishes a new
   version of the org dictionary with the entry, audited. An answer's entry goes first in its dictionary,
   because the first matching entry wins (BUG-028).
7. **Decisions page** (`/{org}/projects/{p}/decisions`): every decision with kind, question in the Questions
   tab's words, answer, who and when, note, used in latest runs; edit, clear, CSV (the answer in words beside
   the stored value, C-18). "History" lists earlier answers, replaced or cleared, by whom and when (D-25, D168).
8. **Carry-over:** question ids are deterministic (`name:{field}:{raw}`, `missing:{rule}:{guid}`,
   `unmatched:{class}:{type}`, `unclassified:{system}:{lineKey}`, `overlap:…`, `duplicate_conflict:{guid}`), so
   answers apply to new model versions and other BoQs (BR-04, BR-05). Ids carry no model: one name in two models
   is one question. A decision whose question no longer appears is kept and marked "not used by current runs";
   one whose term was removed is asked again and marked "term no longer exists".
9. **Viewer link:** "Show in 3D" opens the viewer with the question's elements isolated (above 300 GlobalIds the
   link carries the question id, `?question=`).

Also:
- **Firm answers** (D-24, D167): each question shows how the org's other active projects answered it (named
  where the reader sees the project) and the firm's answer with "Use the firm's answer". Anyone who answers
  proposes for the firm; a library editor, admin or owner accepts (a name into a company dictionary, anything
  else as the firm's answer, offered, never applied) or declines. The Library's "Answers across projects" lists
  every answered question, conflicts first, and the open proposals.
- **One cause, one question** (E-08, D276): a stated area derived from a contradicted thickness follows the
  thickness question; a model with no openings gets one "fills no opening" warning; typeless proxies are one
  question per class. A door or window flagged otherwise than its wall is asked once per type; unanswered, its
  own flag decides (E-11, D277).

API: `/runs/{runId}/questions`, `/projects/{projectId}/decisions`, `/decisions/{decisionId}`,
`/decisions/{decisionId}/promote`, `/orgs/{orgId}/terms`.

**Acceptance** (cited as F05-AC1…):
- AC1 Answering all blocking questions of a `needs_input` run and regenerating gives a `complete` run.
- AC2 A new model version with the same names asks nothing again (Duplex and a renamed copy, automated).
- AC3 Bulk-answering 10 unknown names is one request and one regenerate.
- AC4 Changing a decision that an `approved` revision's run used warns first and, confirmed, moves the revision
  to `draft`.
- AC5 A promoted answer appears in a new org dictionary version, and a new project using it doesn't get the
  question.

## F06 BoQ sheet

The working view of a BoQ: every line, grouped and subtotalled, traceable to its elements and formula, and
editable like a spreadsheet (P20); edits survive regeneration and new model versions and always show as edits
(BR-09).

The workspace fills the screen on the Sheet tab (C-01): one header line for the BoQ (name, state, run figures,
actions), the tabs row ending with the counts by source and the warnings button, one filter bar (Group by, a
Filters popover whose choices show as removable chips, search), the actions in a fixed order (Undo · Add line ·
Excel · Model · Columns; one "⋯" menu below 1280 px), and the grid as the page's one scroll container. The
command palette (⌘K / Ctrl+K) lists the BoQ's actions and finds projects, BoQs, models and presets
(`GET /orgs/{orgId}/search`, C-09).

1. **Data and grouping:** `GET /runs/{runId}/lines` (lines with `codes`, `location`, `source`, `overridden`,
   `toConfirm`, `positionNo`). Up to 20,000 lines the browser groups by the chosen system's code path; lines
   without a code go to "Unclassified" at the end, never hidden (BR-03). Above 20,000 the sheet opens grouped on
   the server, collapsed with subtotals, a group's lines loaded 500 at a time; every sheet action works by line
   key there (B-19, E-30, E-30b; [limits](known-limitations.md#product-app-java-backend-worker)). **Built-in
   groupings** (C-07): Storey (bottom to top by elevation, then "Several storeys", "No storey") and "Measured
   as" (per rule in rule-set order, then "Added by hand"), `~storey` / `~rule`; a view only, no number changes
   (rule 6). Under them Item, item texts and position numbers stay the first classification's, and lines can't be
   dragged onto a section. A BoQ with no classification opens by storey; the sheet's Excel uses the same grouping.
2. **Columns:** No. (§13), Item (code in the Group-by system), Description, Unit, Quantity, Source, Storey,
   Quantity type, Tags, Notes and one toggleable column per extra classification. **Source** (`status-mark.tsx`)
   names derived, manual and to confirm (with the reason, e.g. "2 of 3 elements measured") in short words, with a
   legend on its header (P72); each mark is named for screen readers. A Description that is an item text carries a
   small mark with its hint; an edited one its edit dot. When room is short,
   Storey hides first, below 1280 px Item too; a column the person toggled keeps their choice. Units show as
   m² m³; numbers follow the org's format (TF-021) and the rule set's rounding. A flagged quantity shows "—" with
   the reason. **Description** is the line's item text in the Group-by system (`codes[system].text`, P14), else
   the rule set's line text; switching Group by switches texts without a request. **Sorting, density, widths**
   (C-06): a header click sorts inside each group (ascending, descending, back; natural order; empty last;
   also in Columns › Sort); row height Compact 28 / Default 32 / Comfortable 36 px and "Wrap text" (three lines)
   are server-side user preferences; a column edge drags to resize and double-clicks to fit, widths kept per BoQ
   in the browser, "Reset column widths" restores them.
3. **Subtotals** (BR-63): per group the line count and, when all lines share one unit and one is measured, the
   sum; excluded lines are out of both. No money in the sheet: prices live in the optional pricing module's
   Pricing tab (P32).
4. **Filters:** source (measured, derived, manual, to confirm, flagged, edited, excluded), storey, family,
   model, IFC class, type, material, code group, "changed since" a saved version, and search over description
   and code. Filters never change the data; the header shows "Filtered: 37 of 412 lines". The filter bar is
   shared with the 3D view (F07 §9).
5. **Line detail** (`GET /runs/{runId}/lines/by-key?key=`): a drawer with its own scroll, resizable over the
   model pane, or beside the grid at most 45 % wide (C-03). It shows the item text in full with "Measured as:"
   the rule set's line text, unit, quantity, source; the **trace**: readable formula, parameters, elements
   (GlobalId, name, model, share, note, and each element's measured inputs and where they came from: "Net volume
   4.587 m³ · from PSet_Revit_Dimensions.Volume", "Thickness 0.417 m · from the material layer set"; C-10, E-10),
   the source line of a derived line, codes per system with their source, location, notes, the measure log of
   its elements (first 200) and the line's log. Shares show 3 decimals with the unit (C-11). **How it is
   calculated** (P25) opens the detail: the engine's trace steps in plain words ("Area of both faces of 12 walls
   … = 312.40 m². Minus 8 openings larger than 0.5 m² … = −45.24 m². Result 267.16 m²."); each step expands to
   its elements, each rule-set value links to its Settings question, a derived line shows its chain, an edited
   line shows the engine's value, the edit, who and why, and a step names the decisions it rests on with who
   answered and when (A-06). The same explanation is in the Excel "Calculation" sheet (F12) and share links
   (F18). "Show in 3D" selects the line's elements (F07).
6. **Line edits** (working version, estimator and up, P20):
   - **Overwrite** quantity (or mark as flagged), description or unit. A unit change needs a new quantity
     (`409 unit_needs_quantity`); the unit is picked from the unit registry (nr, item, m, m2, m3, kg, …), any
     other text is refused (`400 invalid_unit`, also for manual lines and Excel imports; BUG-031).
   - **Move** to another section: drag onto a group row or change the Item to another code of the Group-by
     system; other systems keep their codes.
   - **Reorder** within a section by dragging (presentation only).
   - **Exclude:** the line leaves totals and the exports' BoQ sheet but stays struck through under the
     "Excluded" filter and in the Excel's "Excluded lines" sheet (BR-03); its derived lines leave it out too (P54
     Q48).
   - **Bulk:** tick lines (shift-click, a section, a filter result, or elements picked in 3D) → move, exclude,
     plus module actions (extension point `sheet.selectionActions`).
   Each line's edit is one `LineOverride` (by line key) with the changed fields; a reason is required for
   quantity changes and exclusions. Edits save as they are made (`POST /boqs/{boqId}/overrides`), show at once,
   and apply on the next run (only the engine computes; C-08): until then one banner under the header names what
   waits ("3 edits and 1 answer not applied yet." · Apply now (generate again) · What's waiting) and says Save
   version waits. Applied, quantity edits and exclusions feed derived lines. Edited cells carry a marker
   (hover: the engine's value); "Restore" per field or line removes the edit; Ctrl+Z undoes the last 20 edits.
   A quantity edit the model has since moved by more than 0.5 % is marked in the attention colour and asked
   about (`stale_override`, D-36). An edit refused because the session ended or the API was unreachable is kept
   and offered again (TF-146, TF-183). Edits carry over to new revisions and show in the change report, the
   review screen and the Excel.
7. **Manual lines** ("Add line", working version): description, unit, quantity or a formula over `building.*`,
   other lines (`line("key")`, an excluded line counts 0) and rule totals (`LINES("rule id", "unit")`), code per
   classification (prefilled from the group), notes. Saved as a `ManualItem`
   (`POST /boqs/{boqId}/manual-items`) and applied on the next run, so it is coded, logged and exported like any
   line; the engine orders manual lines that read each other and flags a cycle or missing line (D-37). An
   unreadable formula is refused on save (`400 invalid_formula`); one already stored flags its line instead of
   failing the run (BUG-030). Picking a code fills an empty description with its item text and unit. "Import
   lines" adds a CSV/Excel block with a column-mapping step (`/boqs/{id}/line-import/read`, `/build`; rows it
   can't read are listed, never zeros).
8. **Warnings** (e.g. models that don't overlap, missing meshes), each with affected elements: closed, one
   button at the end of the tabs row; open, a list above the sheet.
9. **Log tab:** `GET /runs/{runId}/log`, paged, filtered by stage, level, rule, line key, GlobalId.
10. **Keyboard:** arrows move the selection; the selected line has an active cell (Left/Right), F2 or Enter edits
    it (TF-159); `/` focuses search; the grid is one Tab stop (TF-161). No focus jump on load; "Skip to the
    sheet"; each toolbar is one Tab stop with arrows inside; `g s`, `g q`, `g v`, `g e` for the tabs shown, `?` lists every key (C-04, P71). Selection is shared with
    the viewer.
11. **Read-only modes:** saved versions and confirmed BoQs are read-only for everyone; people without edit
    rights see no edit actions.
12. **Not in the models** (P15, BR-12): the counts by source ("120 measured · 8 derived · 3 manual · 2 to
    confirm") sit at the end of the tabs row with a button opening the paragraph "This BoQ contains what the
    models contain. Work not modelled as objects (for example earthworks, plaster, screed, …) is in it only if
    your rule set derives it or you add it." Collapsed per user on the server (P54 Q55), never removed. The same
    text is the empty state of an empty group and the Add line dialog's help; saving asks for a tick (F09 §2);
    the Excel carries a note (F12). The examples come from the message catalogue: a reminder, not a check.
13. **Position numbers** (P30, BR-28): the section's code plus a running number (`5.1`, `D.01.1`; the separator
    from the code list), following line order; they renumber at once in the working version as lines are added,
    moved, reordered or excluded (excluded lines get none). Lines without a code are `0.1`, `0.2` under
    "Unclassified". The backend computes them (`positionNo`); a saved version freezes them for its Excel, share
    links and offer requests. On a server-grouped sheet No. is the run's number until the next run.
14. **Live co-editing** (P31, BR-29): everyone with the BoQ open sees who else is in it (header avatars, a
    coloured marker on the line someone edits). Each saved edit reaches the others within a second (SSE
    `boq.line_edited`) and applies without a reload; runs and saved versions arrive the same way. On the same
    line the later save wins, judged by the line edit's last writer, so two saves within half a second are told
    apart. The earlier editor is told "Ana changed this line just now" with her value and **Keep mine**, which
    saves their value again as the later edit. Their undo entries for that line are dropped: Ctrl+Z undoes only
    one's own edits, and undo stacks are per browser tab. Edits to different lines never conflict.

Also: while a BoQ's first run works, the Sheet tab shows the grid's outline with "Generating…"; later runs keep
the previous sheet on screen (C-05). A manual line whose code disappears in a new classification version lands
in "Unclassified". An edit on a derived line still wins when its source changes; the change report gives the
cause.

API: `/runs/{runId}/lines` (`/by-key`, `/keys`, `/by-keys`), `/runs/{runId}/warnings`, `/runs/{runId}/log`,
`/boqs/{boqId}/overrides` (and `/batch`), `/overrides/{overrideId}`, `/boqs/{boqId}/manual-items`,
`/manual-items/{itemId}`, `POST /presets/check`.

**Acceptance** (cited as F06-AC1…):
- AC1 Switching Group by between two classifications regroups at once (no request) and keeps every line visible.
- AC2 Every line's detail shows formula, parameters and element shares summing to the line quantity (within
  rounding).
- AC3 A quantity edit, text edit, move, reorder and exclusion each survive regeneration and a new model version,
  and appear in the Excel (the quantity edit with its reason).
- AC4 A unit change without a quantity is refused with the reason shown; Ctrl+Z undoes the last edit.
- AC5 Every line's detail starts with a plain-words "How it is calculated" whose steps add up to the quantity,
  each rule-set value linked to its Settings question.
- AC6 A manual line added under "9 Preliminaries" appears there after regeneration, with that group's code.
- AC7 With item texts, Description shows them; switching to a system without texts shows the rule set's line
  texts; the line detail shows both.
- AC8 The "not in the models" notice and the counts by source show on every draft sheet; collapsing it is kept
  per user on the server (`GET /me` `preferences`).
- AC9 Position numbers renumber at once after a move or exclusion in the working version and stay unchanged in a
  saved version.
- AC10 Two browsers on one BoQ: an edit in one appears in the other within 1 s; editing the same line in both
  keeps the later edit and tells the earlier editor.
- AC11 The sheet scrolls smoothly at 20,000 lines (60 fps target on a mid-range laptop; perf test).

## F07 3D viewer

Show where a number comes from: click a line and see its elements, click an element and see which lines it
feeds, spot what is not measured. three.js over the engine's glb (`apps/app/src/features/viewer`); That Open
Engine is not used (D66).

1. **Geometry:** the engine's per-version `geometry.glb` (one mesh node per GlobalId) and `scene.json`
   (`SceneIndex`: class, name, type, storey, parent, the nodes that draw each element; spaces; openings), from
   `GET /model-versions/{id}/geometry` (302 to a signed, immutable URL) and `/scene`.
2. **Several models:** every model version of the run in one scene, a toggle per model with its discipline
   colour. Models are shown where they are modelled; an `alignment` answer aligns them for the engine's checks
   only (BR-32).
3. **Line → elements:** selecting a line highlights its trace elements (through `parts` for aggregates such as
   roofs and stairs) and frames them; the rest is ghosted (ghost / hide / normal).
4. **Element → lines:** clicking an element shows class, name, type, storey, model, key properties and the
   lines it feeds with its share (`GET /runs/{runId}/elements/{guid}`), each clickable back to the sheet. Class,
   type and material each have "show only this", which sets the shared filter.
5. **Colour modes:** Coverage (measured, excluded, unmatched, covered by parent; `GET /runs/{runId}/coverage`),
   Code group, Source, Model, Changes (added, changed, unchanged; removed as ghosts from the earlier version),
   Edited (elements of lines with a current edit, in the Viewer tab and the sheet's pane alike, BUG-035).
6. **Tools:** orbit, pan, zoom, fit to selection, storey filter, one axis-aligned section box, isolate, hide,
   box select, reset. No measuring tools.
7. **Entry points:** the Viewer tab, the sheet's model pane, "Show in 3D" from line detail, questions and
   input-check rows, and the model version page (no run: checks only, no coverage).
8. **Performance at scale** (D-55): elements merged into batches of at most 262,144 vertices with one material
   and an element index per vertex; colours and solid / ghost / hidden states are one texel per element, so a
   repaint is one pass; picking renders candidate element ids to a 1×1 target (G-006). The panels list at most
   200 elements with the count of the rest. Without a GPU (software WebGL) frames are drawn off screen so the
   page is never held (G-109, DEC-373). WebGL 2 is required.
9. **Editing with the model** (P25): from 1280 px the workspace opens sheet and model side by side (resizable,
   collapsible; first visit narrow, the sheet 68 %; `sheetModelOpen`, `sheetSplit` are server-side preferences,
   C-03). The line detail is a drawer over the model, never a third column. **One filter bar drives both** (D-54,
   kept per run while the page is open): filtering narrows the lines and shows only their elements (a line's
   matching elements strongest). Selecting a section row highlights its lines' elements; so does the Code-group
   legend. Picking (click, shift-click, box) lists "N lines from M elements" with F06 §6's bulk actions and "only
   these lines". In the Changes tab the model opens in Changes mode and a changed element lists its lines from
   both runs with before, after and Δ (TF-102). Keys: Esc clears, F frames, H hides, I isolates.

Not built: see [known limitations](known-limitations.md#product-app-java-backend-worker) (main-thread glTF parse,
material filter from line keys).

**Acceptance** (cited as F07-AC1…):
- AC1 Selecting a Duplex line highlights exactly its trace elements (roof lines highlight the roof slab parts).
- AC2 Clicking any element lists every line it contributes to, with its share.
- AC3 Coverage mode shows unmatched elements in a distinct colour; their count equals the `unmatched`
  occurrences.
- AC4 A two-model run shows both models, each toggleable.
- AC5 Filtering by storey and code group shows only those lines and their elements; box-selecting elements
  lists their lines with the bulk actions.
- AC6 In the Changes tab the Duplex v1 → v2 elements are coloured added / changed, and clicking one shows its
  lines before and after.
- AC7 The Duplex viewer is interactive within 3 s of opening the tab on a warm cache.

## F08 Revisions and change report

When a model changes, bring the working version up to date quickly, answer only what is new, and show exactly
what changed and why.

1. **New version available:** when a model the working version uses has a newer ready version, the BoQ shows a
   badge; "Use v4" swaps it into the inputs (a pending change). A confirmed BoQ shows "Reopen to update".
2. **The next working version is automatic** (F09 §2): saving opens the next one with the same inputs and
   `basedOnRevisionId` = the saved one. Line edits and manual lines live on the BoQ and carry over.
3. **Change report** (Changes tab, every project role including viewers; C-14, D120): the current run against
   the frozen run of `basedOnRevisionId`, or before the first save against any earlier run.
   `POST /runs/{runId}/compare {againstRunId}` runs the engine `diff` job; the result is cached as `RunDiff`.
4. **Content:** a summary (lines added / removed / changed / unchanged, elements per model, questions new /
   resolved, inputs that differ, how many changed lines the threshold hides with "Show" setting it to 0 %;
   C-12); a lines table grouped like the sheet with change type, before, after, Δ, Δ% and causes
   (`elements_added`, `elements_removed`, `elements_changed`, `rules_changed`, `decision_changed`,
   `override_changed`), filtered by type, |Δ%| ≥ threshold (default 1 %) and group; an elements table (GlobalId,
   model, change, changed fields, lines affected); the viewer in Changes mode (added blue, changed orange,
   removed as a red ghost). An edited line whose engine quantity changed is listed, with the engine's value under
   the edit (TF-093).
5. **Matching:** lines by `lineKey`, elements by GlobalId and model. A line whose rule's line key changed shows
   as removed plus added with cause `rules_changed`; the legend explains it. When more than half of a model's
   elements were removed and more than half of its new ones added, the summary warns that GlobalIds were
   probably regenerated by the authoring tool (`guidChurnWarning`).
6. **Compare any two runs** of the same BoQ or any BoQ in the project, from run history: the same report.
7. **Export** to Excel (F12): names both runs (`_changes_run<from>-<to>.xlsx`), prints landscape one page wide
   with repeated headers; added and removed lines carry only their real causes (E-12, D274).

Also: a model removed between revisions makes all its elements "removed". A report above 20,000 lines is paged
by the server (E-30b; [limits](known-limitations.md#product-app-java-backend-worker)).

API: `POST /runs/{runId}/compare`, `/diffs/{diffId}` (`/lines`, `/elements`, `/export`).

**Acceptance** (cited as F08-AC1…):
- AC1 After saving version A, swapping in a modified model (Duplex with one wall deleted and one door changed)
  gives a report listing exactly the affected lines and elements.
- AC2 The working version regenerates without asking any question already answered for version A.
- AC3 Line edits made before version A still apply after it and are listed when their lines changed.
- AC4 The change report opens in under 3 s for the Duplex (cached diff under 500 ms).

## F09 Versions, confirmation, optional approval, audit

A BoQ is a living document until the firm says it is done (P29). Every BoQ has a **working version** (a `draft`
revision), editable and regenerated as models change. **Save version** locks a labelled snapshot and work goes
on in a new working version. **Confirm** marks the BoQ done and read-only; **Reopen** makes it workable again.
Approval is optional per org. State machine: [state machines](../domain/state-machines.md); roles:
[permissions](../domain/permissions.md).

1. **Working version:** editable by leads and estimators (F06); the header reads "Working · last saved B".
2. **Save version** (lead, estimator): a dialog with label (next letter, editable), note and the "not in the
   models" reminder with the manual-line count and the tick "I have added the work the models don't contain"
   (P15). Needs a finished run reflecting the current inputs, decisions and edits (`409 not_ready` with the
   reason). Blocking questions don't prevent saving; the dialog lists them and the version carries a "3
   questions open" badge. On save the backend freezes the run id, a copy of the line edits and manual lines, the
   position numbers (P30) and the estimate if there is one, and starts the frozen Excel. The revision becomes
   `issued` ("Saved") and a new `draft` opens at once with the same inputs (`basedOnRevisionId`).
3. **Saved versions** (Versions tab): label, note, who, when, line count, open-questions badge; open read-only
   (sheet, viewer, explanation, estimate), the frozen Excel ("Writing the Excel…" until written, BUG-118),
   compare (F08), share (F18), request offers (pricing module).
4. **Approval (optional):** org setting `approvalRequired` (owner, admin; default off; plan feature
   `approvalWorkflow`).
   - "Save version" becomes **Submit for review**: pick reviewers (leads and approvers by effective role, owners
     and admins too; the picker lists exactly whom the API accepts,
     `GET /revisions/{id}/reviewer-candidates`, B-14), a message. Revision → `in_review`, reviewers notified.
   - **Review screen:** the sheet read-only, the change report against the last saved version first, the
     questions summary, every line edit with its reason, who made it and when (C-13), manual lines, warnings;
     comments per line or overall.
   - **Request changes** (comment required) → `draft`. **Approve** → `approved`. **Save** (approver or lead) →
     `issued` as in §2. With `fourEyes`, the submitter can't approve or save their own submission
     (`403 four_eyes`).
   - **Approval policy** (D-28, D171), both off by default: **Only the chosen reviewers may approve**
     (`onlyChosenReviewers`; others get `403 not_chosen_reviewer` and see "Waiting for the reviewers"; an
     approver who wasn't asked can't withdraw either, BUG-009) and **strict four-eyes** (`approverNotSaver`; the
     approver can't save, `403 approver_not_saver`). The submitter and the other chosen reviewers are told who
     approved or requested changes (`revision.approved`, `revision.changes_requested` with `chosenReviewer`;
     `revision.submitted` names the reviewers).
   - The app shows a version in review or approved read-only; Withdraw returns it to `draft`. An edit or answer
     through the API while `in_review` or `approved` withdraws the review and tells the reviewers (BR-23);
     Generate and the edits import answer `409 revision_in_review` until then.
   - **Share links follow the check** (A-46, D105): with approval on, a link to an unsaved version is made only
     by the project's lead or an approver (`403 approval_required_for_share`); **Share only saved versions**
     (`shareOnlySavedVersions`) applies that to everyone, approval on or off (`403 saved_versions_only`). Links
     made before stay.
5. **Confirm BoQ** (lead; with approval on, an approver or lead): saves a final version first if the working
   version differs from the last saved one (with approval on, that one must be approved and saved). The BoQ
   becomes `confirmed`: read-only for everyone (`409 boq_confirmed`, owners included), shown as done on the
   project overview; open offer requests can still be answered. A confirmed BoQ may be archived and restored by
   the lead (P54 Q54, TF-096); while archived, reopening and every write answer `409 boq_archived`.
6. **Reopen BoQ** (lead): reason required, audited; a new working version from the last saved one.
   Confirmation is the firm's own "done", never a contract lock.
7. **Archive project** (F02 §7): every BoQ in it becomes read-only, confirmed or not.

**Audit log** (BR-51): an append-only `AuditEvent` for every change of data, in the project activity
(`/{org}/projects/{p}/activity`, leads and approvers) and the org audit (`/{org}/settings/audit`, owner and
admin), filtered by actor, action, entity and date, kept for the plan's `auditLogRetentionDays` (Q45). Events say
what changed: before and after of answers, line edits and manual lines; a published preset version and its note
(D-25). Cancelled jobs, failed parses and runs and review comments are audited (TF-034, TF-091); every `403`
names the required role (TF-013). The action names and their payloads are listed in
[business rules](../domain/business-rules.md).

API: `POST /revisions/{revisionId}/issue | submit | request-changes | approve | reopen | comments`,
`POST /boqs/{boqId}/confirm | reopen`, `GET /projects/{projectId}/audit`, `GET /orgs/{orgId}/audit`.

**Acceptance** (cited as F09-AC1…):
- AC1 With approval off, Save version locks a labelled snapshot and work continues in a new working version with
  no other step.
- AC2 A saved version stays byte-identical (sheet, position numbers, Excel) while the working version changes.
- AC3 With approval on, Save becomes Submit → Approve → Save; with four-eyes the submitter can't approve
  (`403`, `code: four_eyes`).
- AC4 With "Only the chosen reviewers may approve" an admin who wasn't chosen gets `403 not_chosen_reviewer`;
  with strict four-eyes the approver gets `403 approver_not_saver` on Save; the other chosen reviewers are told
  who approved (`versions-roles.test.ts`).
- AC5 Confirming makes every write return `409 boq_confirmed`, owners included; Reopen (with a reason) restores a
  working version and is audited.
- AC6 Every transition writes an audit event with actor and time, visible in the project activity.

## F12 Exports

Every export is written by the engine from a stored run (only the engine computes), as a job (`export_xlsx`,
the loading mark, then `GET /exports/{exportId}/download`, a 302 to a signed URL). Code: `apps/app/src/features/exports`,
Java `boq/BoqExports`, engine `export_xlsx.py`, `export_formats.py`, `export_ifc_cost.py`, `sheets/boq_import.py`.

| Export | Content | Trigger |
|---|---|---|
| BoQ workbook (per run) | Grouped like the sheet (a classification, or `~storey` / `~rule`), nested by the full code path with line counts and shared-unit subtotals as SUBTOTAL formulas, the sheet's order and positions, each quantity with its own decimals; Lines, Trace, Questions sheets in the working profile | `POST /runs/{runId}/exports` |
| Saved version workbook | The `issue` workbook with label, save date and note, frozen at save (BR-25) | saving a version |
| PDF | Landscape A4, header with firm, project, BoQ, version, date and "page n of m"; the profile's workbook pages; Noto Sans (Latin, Greek, Cyrillic; E-22) | `format: pdf` |
| CSV of lines | The org's decimal mark, `;` between columns where `,` is the decimal mark, UTF-8 with BOM | `format: csv` |
| Dimension sheet | Each line's elements with timesing, dimensions and squaring | `format: dimsheet` |
| IfcCostSchedule | IFC4, unpriced: a cost item per section and line (D-41) | `format: ifc` |
| Change report workbook | Line changes with before/after/Δ/Δ%/causes, element changes | `POST /diffs/{diffId}/export` |
| Decisions CSV, audit CSV | The decisions table; filtered audit events (streamed) | decisions page, audit page |

The Exports tab's "Format" picks `exportRun.format` (`xlsx`, `csv`, `pdf`, `dimsheet`, `ifc`; D-40, D181,
D182); a format other than xlsx is always a new file. GAEB DA XML and ÖNORM A 2063 are not built (D207;
[known limitations](known-limitations.md#product-app-java-backend-worker)).

- **Two workbooks** (`profile`, C-22, D124): **to send** (`issue`): a Cover (firm, client, project, BoQ, version,
  date in the firm's format, note, anything left out), the BoQ sheet (Notes only say why a quantity is to be
  confirmed: no team notes, edit reasons or "Measured as") and with `includeCalculation` the Calculation sheet; no
  Log, Questions, Inputs, Lines or Excluded lines. **Working** (`working`): every sheet. Both keep the hidden
  line-key column and the `_boqlet` sheet, so either imports back. The working version exports `working` (the
  sheet's Excel button always does); a saved version answers its frozen `issue` file. Another choice for a saved
  version is a new `boq_xlsx` file from the same run, named `_working` or `_issue-calculation` (only the frozen
  file is `issued_boq_xlsx`, P63). The Exports tab offers "Working workbook (all sheets)", "To send: cover and
  bill", "To send, with the calculation", and "Working workbook of this version" per saved version (BUG-108).
- **Ref column** (C-23, D125): each line's position number as the sheet shows it ("B.02.3"; 1, 2, 3 without a
  classification); section rows carry the codes.
- **Description:** the item text in the export's grouping classification (P14), else the rule set's line text;
  the Lines sheet has both ("Measured as" and one item-text column per classification with texts).
- **Not in the models** (P15): a note above the BoQ table ("Quantities are taken from the models only. …
  (N manual lines)"), from the export's message catalogue.
- **Pending changes** (A-41): with edits or answers waiting, the sheet's Excel asks **Generate and export** (the
  default for someone who can edit) or **Export the last run**, whose cover gets a "Not included" row and the BoQ
  sheet a note (`meta.pendingChanges`). Nothing is regenerated without asking.
- **File names:** `{projectCode or name}_{boqName}_Rev{label}_{yyyy-mm-dd}_run{yyyyMMdd-HHmmss}.xlsx`, sanitised;
  `run…` is when the run finished (UTC), so two runs' files never share a name (A-41). Change reports end
  `_changes_run<from>-<to>.xlsx`.
- **Printing** (C-21): every sheet prints landscape, one page wide, header row repeated, the BoQ sheet's print
  area Ref to Notes, a footer "project · BoQ · version (· WORKING)" with "Page x of y"; the paper size is the
  printer's. The Duplex BoQ prints on two pages (`test_export_libreoffice.py`).
- **Watermarks:** a working version's workbook carries WORKING; a saved one doesn't. The Free plan's
  `exportWatermark` ("Made with boqlet (Free plan)") is in the header of every sheet, the dimension sheet's
  header and every PDF page's footer, never in a cell (BUG-041).
- Numbers and dates follow the project locale; headers come from the export's message catalogue; units as in
  the run. Every export records an `Export` row and an audit event; downloads of saved-version files are
  audited (`export.downloaded`).
- Pricing module exports belong to the module ([pricing module](pricing-module.md)); the core hands module code
  the workbook data through `ExportDataService` and knows nothing about prices.

**Editing in Excel and importing back** (P20): the BoQ sheet carries each line's key in a hidden, protected
column; the rest is free to edit. **Import edits** (Exports tab, working version, estimator and up:
`POST /revisions/{revisionId}/edits-import` → engine `import_boq_edits` job → `GET /jobs/{jobId}/edits-import-report`)
gives a review list: quantity, description and unit changes, moves (a row under another heading, or its Ref
changed to another section's code or a position number in another section: "C.02.4" moves to C.02; a number in
its own section is no move), deleted rows as proposed exclusions, rows without a key as proposed manual lines in
their group, rows it couldn't read. The user ticks what to apply (reasons as F06 §6 requires;
`POST /boqs/{boqId}/overrides/batch`). A proposal carries only what changed and is laid over the line's earlier
edit (BUG-003). The list shows 200 changes at a time and reads only those lines (`/runs/{runId}/lines/by-keys`,
E-30b). A quantity typed as text is read with the firm's separators, and an ambiguous one is a row problem, not a
guess (A-30, D94). Rate and Amount columns are ignored (P04). Lines from another BoQ or a run whose keys no longer
exist are reported line by line ("line not in this BoQ"), never applied.

**Acceptance** (cited as F12-AC1…):
- AC1 A Duplex run's Excel opens in Excel and LibreOffice without repair prompts, and its totals match the sheet.
- AC2 With item texts, the BoQ sheet's Description holds the filled texts and the Lines sheet holds both texts.
- AC3 The working version's export carries a WORKING watermark; a saved version's doesn't and is frozen.
- AC4 A Duplex Excel with one quantity changed, one row moved, one row deleted and one row added imports as exactly
  one quantity edit, one move, one proposed exclusion and one proposed manual line.

## F18 Public share links

Send a BoQ to anyone (a client, a colleague outside the firm, a permit office) as a read-only, revocable link
opened without an account, with the same sheet, explanations and 3D view the firm sees (P26). Code:
`apps/app/app/(public)/s/[token]`, Java `boq/ShareController`, `ShareLinks`, `PublicShares`.

1. **Create** (BoQ workspace › Share):
   - **What:** "This version as it is now" (pins the working or saved version's current run; default) or
     "Always the latest saved version" (follows each newly saved version; empty until one is saved). Pinning an
     unsaved version follows the approval rules (F09 §4); the dialog then offers the latest saved one and says
     why.
   - **Includes:** the sheet (always), grouped by the chosen classification, `~storey` or `~rule`; line detail
     with How it is calculated (default on); the 3D view (default on); the calculation log (off); Excel download
     (off). The Excel is the `issue` workbook (with the Calculation when line detail is included) unless the link
     sets `excelProfile: working` (the sheets the other includes allow; never Questions or Inputs).
   - **Edit marks:** "Show edit marks and the measured value" (default on, P54 Q52). Off, an edited quantity is a
     plain quantity with no mark, no element shares and no explanation on that line (C-27, D128).
   - **Expires:** never, 7, 30 (default) or 90 days. A past expiry is refused; an expired link is revived by
     editing its expiry (Q46).
   - Optional **label** for the firm's list. The dialog shows the link with a copy button and says the link is
     the only secret.
2. **The public page** (`/s/{token}`): a header with the wordmark, firm, project, BoQ name, revision label and
   run date; a working version says so in a note above the sheet. The sheet read-only with grouping and search:
   No. (the position number), the status marks with a one-line legend, Description, Unit, Quantity (C-26); rows
   virtualised above 500 lines. Line detail (each element's measured inputs, settings by their labels, elements
   by their model's file name, the formula in words; no questions or measure log; C-10, C-25) and the 3D view, as
   included. An edited quantity shows as edited with the engine's value and no reason or author, unless edit
   marks are off. Never shown: questions, decisions, edit reasons, history, reviewers, member names, vendor or
   price data. On the Free plan a footer carries the "Made with" badge.
3. **Manage** (Share): label, what, includes, created by, expiry, views, last viewed, status. **Revoke** ends a
   link at once (`404`, "This link is no longer available"). Editing changes includes and expiry, never the token.
4. **Org setting** `publicLinksAllowed` (owner, admin; default on): off, every link stops working until it is on
   again.
5. **Plans:** the `shareLinks` feature; the Free plan's links carry the badge ([plans](plans-and-limits.md)).

| Action | lead | estimator | approver | viewer |
|---|---|---|---|---|
| Create, edit a share link | ✓ | ✓ | ✓ | |
| Revoke any link of the project | ✓ | | ✓ | |
| Revoke a link one created | ✓ | ✓ | ✓ | |

Owners and admins may revoke any link in the org (Settings › Share links lists them all).

**Security** (BR-56, [security](../architecture/security.md)): the token is 32 random bytes, base64url, stored
only as a hash. Public endpoints are read-only and rate-limited (300 requests a minute per address and token on
each instance, `BOQLET_PUBLIC_SHARE_REQUESTS_PER_MINUTE`; at most 50 tokens per address a minute; `429` with
`Retry-After`; DEC-67), and answer `404` for unknown, expired or revoked tokens and when `publicLinksAllowed` is
off. No firm id reaches a visitor: models are numbered by their place in the share (1, 2, …) for scene and
geometry (C-25, D127, E-28; automated check); setting labels are sent, never the rule set's values or ids. Pages
carry `noindex, nofollow` and `Referrer-Policy: no-referrer`. Geometry and Excel are served through short-lived
signed URLs. Each view updates a count and last-viewed time (no IP stored). Create, edit and revoke are audited.

Also: a pinned run keeps showing after its working version is saved, labelled with the saved version. An archived
project's links keep working; deleting the org ends them. An archived BoQ's links keep working and can be
revoked, but no link is created or edited (`409 boq_archived`) until it is restored (A-39, D100). A BoQ with
several models loads all of them.

API: `/boqs/{boqId}/share-links`, `/share-links/{shareLinkId}`, `/orgs/{orgId}/share-links`; public, no
authentication: `/public/shares/{token}` (`/lines`, `/lines/by-key`, `/scene`, `/geometry/{versionId}`,
`/export`).

**Acceptance** (cited as F18-AC1…):
- AC1 A link on the Duplex BoQ opens in a private window with no account and shows the sheet, the line explanation
  and the 3D view, and nothing not included.
- AC2 Revoking a link makes it return `404` within a second; turning `publicLinksAllowed` off does the same for
  every link of the org.
- AC3 A "follow latest saved" link shows version A, then B as soon as B is saved, with no change to the link.
- AC4 The public endpoints never return member names, decisions, questions, vendor data or prices (automated
  check over every public endpoint).
