# F03 Models and versions

> **Status (2026-11-30):** Partly built. Models, versions, browser upload to signed URLs (files over 100 MiB in 16 MiB parts, each retried, resumable in the same tab, review A-40, and after a reload by choosing the file again, review E-27), parse jobs with live progress and the input-check report are built. Every check row opens the viewer with its affected elements (TF-125); "Remove model" archives a model (P54 Q50, TF-080); a discipline is `detect` or one of the org's federation keys, and the model forms offer those (TF-128); processing minutes are checked before any upload (TF-076); a version a BoQ uses can't be deleted (`409 version_in_use`, TF-032). A failed version keeps its number, says why and what to do, and offers another file or its removal; the models list shows the newest failed or processing attempt; a failed parse can be dismissed from Needs you (review C-39, D135). Uploads start from one drop zone (files become models; a file on a row is its next version) and `.ifczip` is accepted in the browser (review C-38, D136). The version page opens with one summary line (how many checks may affect quantities) and plain names for the kinds of elements; the checks sit under "Technical checks" (review C-41). The versions table shows each version's note and the BoQ versions that use it (links); a version nothing uses can be removed from the table or its page; the note is editable on the version page (`PATCH /model-versions/{id}`); ticking two ready versions compares their input-check summaries (totals, then only the kinds of element and checks that changed, with how many stayed the same) (review D-32). Scope rules are edited with the Library's selector parts: on the model page the scope new BoQs take, in a BoQ's Setup tab that BoQ's own ("Edit scope": what to leave out of the model, what to take from it beyond its discipline; the engine checks it on save, `400 invalid_scope`); renaming a model keeps its scope (review D-34). As a rule is typed the dialog shows what it selects in the version by IFC class, or that it selects nothing (`POST /model-versions/{id}/scope-preview`, the engine's `scope-preview` rpc, review E-32).
> **Not built / differs** (also in [known limitations](../known-limitations.md)):
> - An upload interrupted in another page resumes on the version page once the person chooses the same file again (name and size checked; review E-27); a resumed single-PUT file (under 100 MiB) is sent whole again.
> - A used version can't be deleted (`409 version_in_use` lists what uses it); it can be archived instead (review E-26): an archived version is in no version picker while its BoQs keep it; the model's latest version can't be archived (`409 version_latest`).

## Purpose

Bring IFC files into a project as versions of discipline models, process them in the
background, and show what is in them and what is wrong with them before any BoQ is made.

## Stories

- As an estimator, I add a model ("Architecture"), choose its discipline, and upload an IFC.
  I see upload and processing progress and can leave the page.
- As an estimator, I upload v2 of the Architecture model. BoQs using v1 show "new version
  available".
- As an estimator, I read the input-check report: schema, authoring tool, storeys, element
  counts by class, problems (no material, no geometry, volume mismatches, overlaps), each with
  the elements involved, which I can click to see them in 3D.
- As an estimator, I set scope rules per model ("exclude furniture from this model").

## Behaviour

0. **One drop zone** (review C-38): on the project's Models page, every IFC file dropped or chosen (several at
   once for a federated set) becomes a model named after the file (discipline `detect`) with the file as its
   first version; one file opens its version page. A file dropped on a model's row is that model's next
   version. "Add an empty model…" (name and discipline first, the file later) is the secondary path, and the
   project overview's empty state leads to the upload.
1. **Create model:** name, discipline (`architecture`, `structure`, `mep` + any discipline key
   in the org's federation settings), optional scope. The discipline is suggested from the first
   version's `disciplineGuess` if the user leaves it as "detect".
2. **Upload a version** (direct to storage, see `docs/architecture/storage-jobs-realtime.md`):
   1. Client validates: extension `.ifc` or `.ifczip` (review C-38), the first bytes (`ISO-10303-21;`, or a zip; C-39), size ≤ `maxModelVersionMb` (decimal MB, as the API counts it; the
      refusal names both sizes next to the upload, review C-40). Sizes are shown in B, KB (below 0.1 MB), MB or GB.
   2. `POST /models/{id}/versions {fileName, sizeBytes, sha256?, note?}` → `{version, upload: {url, method, headers}}`.
      Checks entitlements (`402 limit_reached`, `maxModelVersionMb`, `processingMinutesPerMonth`).
   3. Client PUTs the file to `upload.url` with progress. Over 100 MiB, `upload.parts` holds one signed
      URL per 16 MiB part (`partSizeBytes`): the client PUTs each slice (three at a time, each retried
      three times with backoff), keeps each part's `ETag` and sends them all to `complete`. Signed URLs
      last an hour: `POST /model-versions/{id}/upload` renews them for the same storage upload
      (`renewModelUpload`, `409 upload_not_awaited` once the file is in) (A-40).
   4. `POST /model-versions/{id}/complete` → backend verifies the object exists, checks the
      header starts with `ISO-10303-21`, computes sha256 if missing, then either reuses an
      identical parse (same sha256 in org → straight to `ready`) or enqueues a `parse` job.
   5. Live progress through SSE (`job.progress`): stages `download`, `read`, `geometry`,
      `verify`, `write`, with pct.
3. **Parse job output** (engine `parse_file`): `ModelSummary`, verification checks, artifacts
   (`parsed.json`, `geometry.glb`, `meshes.npz`, `scene.json`). Version → `ready`, model
   `latestVersionId` updated, notification `model_version.ready` to the uploader, and
   `boq.new_version_available` to project members working on BoQs that use an older version
   of this model.
4. **Failure:** version → `failed` with a code and a human message
   (`not_ifc`: "This file is not an IFC file"; `unsupported_schema`; `corrupt_file`;
   `parse_timeout`). Retry is offered for retryable errors.
5. **Input-check report** (model version page):
   - header: file name, size, schema, authoring app, uploaded by/at, note, parse time;
   - storeys (name, elevation);
   - counts by IFC class (table, sortable), openings, spaces;
   - **checks** grouped by `CheckCode` with counts, severity and affected GlobalIds; each row
     opens the viewer with those elements isolated;
   - **names preview:** distinct material/type names and whether the selected dictionaries
     resolve them (engine `names` call, `POST /model-versions/{id}/names`), so the user sees
     upcoming name questions before generating.
6. **Version list per model:** number, date, uploader, note, status, element count, and
   "used by" (BoQ revisions referencing it). Compare two versions' summaries side by side
   (counts by class delta). The element-level diff comes from runs (F08).
7. **Scope rules** (model settings): include/exclude selectors built with the same selector UI
   as the Library (F10): IFC class, family, dictionary term, property, storey. Copied into new
   BoQ revisions. Changing it on the model doesn't change existing revisions.
8. **Delete version:** only if no run references it. Otherwise "archived" (hidden from pickers).

## Screens

- `/{org}/projects/{p}/models` (list of models with latest version status, upload dropzone per model)
- `/{org}/projects/{p}/models/{m}` (versions table, settings: name, discipline, scope)
- `/{org}/projects/{p}/models/{m}/versions/{v}` (input-check report, viewer tab)

## Edge cases

- Same file uploaded twice to the same model: allowed, a new version number with "identical to
  v3" shown. No re-parse.
- Upload interrupted: the version stays `awaiting_upload`. "Resume upload" continues it in the
  same tab, sending only the parts not yet sent (fresh URLs when they expired). After a reload
  the version page offers "Resume upload…": the person chooses the same file (name and size
  checked), and only the parts storage doesn't hold with the same bytes (their ETag is the
  part's MD5) are sent (review E-27). Abandoned versions are cleaned up after 24 h.
- A huge model (> 300 MB) on Enterprise: allowed, routed to the large worker pool (NFR).
- Models in different coordinate systems: when the elements both models contain under one GlobalId, or their map conversions, show an offset, the run asks to align them for the checks between models (an `alignment` question, review D-52); models that still don't meet in space are warned about (BR-32).

## API

`GET /projects/{projectId}/models`, `POST /projects/{projectId}/models`, `GET /models/{modelId}`,
`PATCH /models/{modelId}`, `DELETE /models/{modelId}`, `GET /models/{modelId}/versions`,
`POST /models/{modelId}/versions`, `GET /model-versions/{versionId}`,
`PATCH /model-versions/{versionId}` (note), `DELETE /model-versions/{versionId}`, `POST /model-versions/{versionId}/complete`,
`POST /model-versions/{versionId}/retry`, `GET /model-versions/{versionId}/geometry`,
`GET /model-versions/{versionId}/scene`, `POST /model-versions/{versionId}/names`,
`GET /jobs/{jobId}`, `POST /jobs/{jobId}/cancel`, SSE `GET /events`.

## Acceptance criteria

- [ ] Uploading the Duplex shows upload progress, then processing stages, then the report, with no page reload.
- [ ] Leaving and coming back during processing shows the live state. A notification arrives when it is ready.
- [ ] A non-IFC file fails with `not_ifc` and a readable message, and no job is retried.
- [ ] Uploading identical content twice in an org parses once (one parse job, two versions).
- [ ] Every check row opens the viewer with exactly the affected elements highlighted.
- [ ] Over `maxModelVersionMb` is rejected before upload starts (client) and at version creation (server).
