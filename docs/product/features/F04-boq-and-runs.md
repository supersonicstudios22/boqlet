# F04 BoQs and runs

> **Status (2026-11-30):** Built. BoQs, inputs, runs as jobs, needs-input state, run history and comparison are built; an earlier finished run of the working version opens read-only from the Versions tab (`?run=`: Sheet, Viewer and Log, with its own lines and edits; review D-33). An org may keep BoQ inputs on its own or listed presets, and the Setup tab marks an input that differs from the project default (review D-29, D172). A second Generate with changed inputs runs beside the active run, and the newest finished run becomes current (TF-094). An unanswered federation overlap keeps the run in needs input (federation settings `overlapBlocking`, default on; review A-19, D87).
> **Not built / differs** (also in [known limitations](../known-limitations.md)):
> - An earlier run opens read-only only for the working version's runs (a saved version opens as itself, F09 §3); its edits are rebuilt from its lines, so an edit that only moved a line shows no mark (the order is the run's).

## Purpose

A BoQ is built from chosen model versions under chosen presets. Generating it is a background
run. The result is either complete or needs input.

## Stories

- As an estimator, I create a BoQ: name it, pick which models (and versions) go in, the rule
  set, the classifications and the dictionaries. The project's defaults are preselected, and
  I can pick any other preset the org has for this BoQ (P19).
- As an estimator, I press Generate and see progress. In seconds (after the first parse) I see
  the sheet, or a "needs input" state with the questions to answer.
- As an estimator, I change one input (another rule set, an extra code list) and regenerate to
  compare.
- As an estimator, I see when a newer model version exists and swap it in.

## Behaviour

1. **Create BoQ:** name (required), description. Creates the working version (a `draft` revision) with inputs
   prefilled from project defaults and every model's latest `ready` version (each model can be
   unticked). Checks `maxModelsPerBoq`.
   **From a model:** when a model version becomes ready, its notification opens the version's
   page, which offers "Generate a BoQ" as its primary action (DEC-68: one click more than a button
   in the notification, accepted as built; review B-17, FM-23): a short dialog with the project's presets preselected and pickers to
   choose others (rule set, classifications) before the first run. Presets are chosen per
   BoQ, never per upload: parsing a model doesn't depend on them.
2. **Setup panel** (revision inputs; editable only in `draft`):
   - **Models:** list of project models with checkbox, version picker (default latest ready),
     discipline (from the model), scope summary with "edit for this BoQ". A "new version
     available" badge appears when a newer ready version exists.
   - **Rule set:** picker over system, org and project rule sets, showing published versions
     (latest by default, "pin to version n" possible). Shows `basedOn` and a short description.
   - **Classifications:** ordered multi-select (first = default grouping). Classifications
     whose code list needs a download (e.g. Uniclass, `available: false`) show the reason.
   - **Dictionaries:** ordered layers: global (system), company (org), project (always last,
     can't be removed).
   - **Federation settings** and **resolution settings:** advanced, default org/system.
   - **The org's preset policy** (review D-29, LEAD-015): owners and admins choose per preset kind which presets a
     BoQ or a project's defaults may newly choose (Settings > General, "Presets BoQs may use"): any (the default), the
     firm's own (company and project presets, no system preset), or only the presets ticked
     (`OrgSettings.presetPolicy`). The pickers leave out the others (`Preset.allowed: false`); the API refuses a new
     choice outside the policy with `409 preset_not_allowed`, naming the preset. A policy isn't retroactive: what a BoQ
     or project already uses keeps working (marked "not allowed for new choices"), and a new BoQ may keep the
     project's defaults; the sample project is exempt. An input whose preset isn't among the project's defaults is
     marked "differs from the project default".
3. **Generate** (`POST /revisions/{id}/runs`):
   1. Backend resolves inputs into a **run job input** (`docs/architecture/engine-worker.md`):
      flattened preset docs (patches resolved against their exact parent versions), model
      version artifact keys, current project decisions, BoQ overrides and manual items.
   2. Creates `Run(queued)` and a `run` job. Checks `processingMinutesPerMonth`.
   3. Live progress: stages `load`, `names`, `measure`, `federate`, `rules`, `classify`,
      `export`, `index`.
   4. On success, the backend ingests the `BoqResult` into run rows (lines, line-elements,
      questions, warnings, log), sets run status `complete` or `needs_input`, moves
      `revision.currentRunId`, and notifies the requester.
   5. On failure: run `failed`, error message, retry button; previous current run stays shown.
4. **Pending changes indicator:** the revision shows "Inputs changed since this run" when
   inputs, decisions or adjustments differ from those in `currentRun.request` (the backend
   computes `revision.pendingChanges: string[]`, e.g. `["decisions", "inputs.ruleSet"]`).
   Save version (and Submit, with approval on) is disabled while pending changes exist (BR-22).
5. **Run history:** list of runs per revision (time, who, status, line count, flagged count,
   duration), open any old run read-only, compare two (F08).
6. **Archive a BoQ** (lead): hides it from the BoQ list (e.g. an abandoned variant) and makes it
   read-only; restore with `PATCH /boqs/{boqId}` `{archived: false}`. The list offers "Show archived"
   when the project has one (`GET /projects/{projectId}/boqs?includeArchived=true`; without the
   parameter archived BoQs are left out, QA BUG-007); the lead opens it from there and restores it
   from its menu. Different from confirming
   (F09 §5, "done") and from archiving the whole project (F02 §7).
7. **Several BoQs per project:** e.g. "Cost check" under one rule set and "Tender BoQ" under
   another, both from the same models and the same project decisions.

## States shown in the BoQ workspace header

| Run status | Header shows |
|---|---|
| none | "Not generated yet" + Generate |
| queued / running | progress bar with stage; Cancel. From the click on Generate, while its request is still out: the bar as "Waiting to start" and the sheet's skeleton, not "Not generated yet" (QA BUG-067) |
| complete | line count, flagged count, last run time, status badge of the revision; open non-blocking questions about the models (overlaps with `overlapBlocking` off, copies that disagree) as "N questions about the models to check" → Questions tab (review A-19) |
| needs_input | "N questions need an answer before this BoQ is complete" → Questions tab |
| failed | error + Retry; the last good run stays visible underneath. A formula or scope rule the engine can't read (`invalid_formula`) is worded from the error's details (which item, slot or scope rule, and its text) with a link to the Setup tab |

## Edge cases

- Two users press Generate at the same time on one revision: both runs are created; the
  newest finished becomes current.
- A preset version used by a draft revision gets archived: the next generate still works
  (archived ≠ deleted), with a warning to choose a newer version.
- A model removed from inputs: its decisions stay in the project. Questions that no longer
  occur just don't appear.

## API

`GET /projects/{projectId}/boqs`, `POST /projects/{projectId}/boqs`, `GET /boqs/{boqId}`,
`PATCH /boqs/{boqId}`, `POST /boqs/{boqId}/archive`, `GET /boqs/{boqId}/revisions`,
`GET /revisions/{revisionId}`, `PATCH /revisions/{revisionId}`,
`POST /revisions/{revisionId}/runs`, `GET /revisions/{revisionId}/runs`, `GET /runs/{runId}`,
`GET /runs/{runId}/result`, `GET /orgs/{orgId}/presets`, `GET /jobs/{jobId}`, SSE.

## Acceptance criteria

- [ ] Creating a BoQ in a project with two ready models preselects both latest versions and the project defaults.
- [ ] Generating the Duplex BoQ (cached parse) finishes in under 10 s end to end and shows the sheet without a reload.
- [ ] A run with blocking questions lands in `needs_input`, and the header links to the questions.
- [ ] Changing any input shows "Inputs changed since this run" and disables Save version until regenerated.
- [ ] Two runs with different classifications have identical quantities per line key (BR-02, automated).
- [ ] With the policy "firm presets only", choosing a system example answers `409 preset_not_allowed` with a reason; a BoQ that used it before keeps it (review D-29, `boqs.test.ts`).
