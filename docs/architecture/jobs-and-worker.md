# Jobs, the engine worker, storage and realtime

The engine (`engine/ifc_boq`) runs as a worker with a fixed JSON contract that the Java backend drives.
This page covers that contract, the two transports, object storage, the API's side of a job, the
realtime event stream and the scheduled tasks. Job states: [state machines](../domain/state-machines.md#job).
Tables: [data model](data-model.md).

The worker is `worker.py` (job execution, `JOB_TYPES`, `CONTRACT = "1"`), `rpc.py` (quick calls),
`storage.py` (signed URLs, a local folder or S3), `worker_http.py` (HTTP transport), `worker_queue.py`
(PostgreSQL queue transport) and `sheets/` (the workbooks: `boq_import.py`, `diff_export.py`,
`line_import.py`, `templates.py`). It wraps public engine functions ([engine](engine.md)) such as
`parse.parse_file`, `pipeline.get_boq`, `export_xlsx.export`, `pipeline.names_in_model`,
`presets.check` and `codelist_import`. **No engine logic in the worker**: it only maps JSON to calls.
`service.py` is the wiring the worker, the CLI and the corpus run share.

## Job envelope

```json
{
  "jobId": "uuid",
  "type": "parse | run | preview | diff | export_xlsx | import_boq_edits | readiness",
  "orgId": "uuid (absent for a readiness check: it belongs to no organisation)",
  "input": { "...per type..." },
  "outputPrefix": "orgs/{orgId}/…/attempt-N/",
  "attempt": 1,
  "contract": "1",
  "storage": { "get": { "<key read>": "<signed GET URL>" }, "put": { "<key written>": "<signed PUT URL>" },
               "expiresAt": "…" }
}
```

Result:
```json
{ "jobId": "uuid", "status": "succeeded | failed | cancelled",
  "output": { "...per type..." },
  "error": { "code": "parse_error", "message": "…", "retryable": false },
  "durationMs": 5120, "metrics": { "elementCount": 218, "modelBytes": 2400000 } }
```

Progress events (any number, before the result):
`{ "jobId": "uuid", "stage": "geometry", "pct": 42, "message": "Meshing 180 of 218 elements" }`

All storage references are **keys** relative to the bucket or root. The worker reads inputs from keys
and writes outputs under `outputPrefix`. Writing is idempotent: a retried attempt overwrites only its
own outputs.

Errors any job may end with: `contract_mismatch`, `invalid_input`, `storage_denied`,
`engine_process_failed` (retryable), `engine_error`.

### Storage: signed URLs

The engine workers hold **no storage credentials** (review D-50). With each job the API sends `storage`
(`worker/StorageGrants.java`): a signed GET URL for each key the job reads (`sourceKey`; the models'
`parsedKey` and `meshesKey`; `fromResultKey`, `toResultKey`; `resultKey`, `diffKey`, `fileKey`) and a
signed PUT URL for each fixed name its type writes under its `outputPrefix`:

| Type | Writes |
|---|---|
| parse | `parsed.json.gz`, `meshes.npz`, `geometry.glb`, `scene.json` |
| run | `result.json.gz`, `boq.xlsx` |
| preview | `result.json.gz`, `preview.json`, `diff.json.gz`, `compare/result.json.gz` |
| diff | `diff.json.gz` |
| export_xlsx | `export.<ext>` of its format (`xlsx`, `csv`, `pdf`, `ifc`; the dimension sheet is `xlsx`) |
| import_boq_edits | `edits.json.gz` |
| readiness | nothing (the report is the job's output) |

The engine serves the job from them (`SignedUrlStorage` in `storage.py`, through `granted()` in
`worker.execute`); a key outside them fails the job `storage_denied`, not retried. The rpcs that read a
stored file (`names`, `scope-preview`, `codelist-read`, `lines-read`) carry `storage` the same way,
valid 5 minutes. A job or rpc without `storage` uses the worker's own storage (`ENGINE_STORAGE`, see
[HTTP transport](#http-transport-worker_httppy)); with `presigned` it has none and the job fails
`storage_denied`, retryable, so the API signs the retry.

- **Expiry.** A signature is checked when a request starts, so a URL must outlast only the last request
  a job can make, and no job runs past its limit (`BOQLET_ENGINE_JOB_TIMEOUT`, default `PT30M`; the
  queue worker's `ENGINE_QUEUE_JOB_TIMEOUT_SECONDS` must not be longer). An HTTP job is signed as it is
  sent, for its limit plus 15 minutes. A queued job is signed when it is queued and on each retry
  (columns `worker_grant`, `worker_grant_until`), for one hour in which a worker may claim it plus the
  limit plus 15 minutes; the API signs it again 10 minutes before that hour ends (`Jobs.refreshQueueGrants`,
  every 5 s), so no job needs new URLs while it runs. A URL lives at most 7 days (the SigV4 limit).
- **Address.** URLs are signed for `BOQLET_S3_WORKER_ENDPOINT`, by default the API's own
  `BOQLET_S3_ENDPOINT` (`http://storage:8333` in both Compose files), not the browsers' public address.

## Job types

### parse
Input:
```json
{ "modelVersionId": "uuid", "sourceKey": "orgs/o/uploads/v/source.ifc", "fileName": "Duplex_A.ifc" }
```
Output:
```json
{ "summary": "ModelSummary without modelId/cached (packages/types/src/api.ts)",
  "artifacts": { "parsedKey": "…/parsed.json.gz", "geometryKey": "…/geometry.glb",
                 "meshesKey": "…/meshes.npz", "sceneKey": "…/scene.json" },
  "sha256": "…" }
```
Stages: `download`, `read`, `geometry`, `verify`, `write`. Errors (`error.details` holds the values of
the message, such as a line and byte or an archive's file counts): `not_ifc`, `archive_entries`,
`truncated_file`, `no_project`, `too_complex`, `unsupported_schema`, `corrupt_file`, `too_large`
(`ENGINE_MAX_MODEL_MB`), `parse_timeout` (the queue worker's time limit; retried once), `parse_error`.

### run
Input (everything resolved by the API, so the worker never looks anything up):
```json
{
  "runId": "uuid",
  "models": [ { "id": "modelVersionId", "fileName": "…", "discipline": "architecture",
                "scope": { "exclude": [] }, "parsedKey": "…", "meshesKey": "…" } ],
  "ruleSet": { "doc": "RuleSet | RuleSetPatch", "library": ["parent docs, exact versions"] },
  "classifications": [ { "codeList": "CodeList", "map": "ClassificationMap" } ],
  "dictionaries": ["Dictionary (global → company → project order)"],
  "resolution": "ResolutionSettings",
  "federation": "FederationSettings",
  "decisions": ["Decision (incl. override:{lineKey} decisions)"],
  "manualItems": ["ManualItem (appended to the rule set)"],
  "unitSystem": "metric | imperial",
  "export": { "xlsx": true, "meta": { "project": "…", "boq": "…", "revision": "A", "status": "draft",
              "groupBy": "classification id", "locale": "en", "watermark": "DRAFT" } }
}
```
Output:
```json
{ "resultKey": "…/result.json.gz", "xlsxKey": "…/boq.xlsx",
  "status": "complete | needs_input", "stats": "BoqResult.stats",
  "counts": { "lines": 41, "questions": 3, "blockingQuestions": 0, "warnings": 2 } }
```
`result.json.gz` is a full `BoqResult`, validated against `boq-result.schema.json` before it is
written. Stages: `load`, `names`, `measure`, `federate`, `rules`, `classify`, `export`.

An `override:{lineKey}` decision carries the edited fields as its answer. Line-scope derived formulas
use the edited source quantity; for element-scope formulas the worker scales the source line's derived
contributions by the ratio of edited to measured quantity (if the original is zero or missing, the
trace says no ratio is available). A flag-to-confirm edit clears the affected quantities. The API owns
line order.

Inline manual items are snapshotted as rules under `boq.` ids. Their line keys keep the submitted item
ids (so existing line edits and sort hints still match); the namespaced id is the key only when a
rule-set manual line already has that key. Codes given on the item win over the map and are reported
with source `item`.

### preview
Same input as `run` without the workbook. An optional `compareWith` supplies a second rule-set
document, or other preset ids and documents for one or more input roles; the worker then also runs the
baseline under `compare/` and writes the line comparison. Output: `{resultKey, compareResultKey?, diffKey?}`.

### diff
Input: `{ "fromResultKey", "toResultKey", "fromModels", "toModels", "inputsChanged", "fromDecisions", "toDecisions" }`
(the model manifests carry model id, version id and parsed key). Output:
`{ "diffKey": "…/diff.json.gz", "summary": { "linesAdded", "linesRemoved", "linesChanged", "elementsAdded", "elementsRemoved", "elementsChanged", "questionsNew", "questionsResolved" } }`.
`diff.json.gz` follows `diff.ts` and is validated against its schema. Parsed fields and material
references are compared only for model versions that changed. Line causes come from version snapshots,
element links, rule and parameter changes, edits, and decision snapshots.

### export_xlsx
Input: `{ "resultKey", "diffKey"?, "format"?, "meta": { …as run.export.meta…, "issuedBy", "issuedAt", "issueNote" } }`.
Output: `{ "xlsxKey", "sizeBytes" }`. With `diffKey` the worker writes the change report. `format` is
one of `xlsx` (default), `csv`, `pdf`, `dimsheet`, `ifc` (review D-40). A BoQ export can carry project
and issue metadata, grouping, position numbers and a plan watermark; a `boqId` adds round-trip metadata
and protects the line-key column.

### import_boq_edits (F12)
Input: `fileKey`, `boqId`, `resultKey`, and optionally the caller's current lines as `currentLines`
(workbook at most 32 MiB, else `file_too_large`). Output: `reportKey` for the gzipped
`EditsImportReport` and proposal counts. The engine reads the original grouping from the workbook and
checks the proposed edits against the current lines; a keyed row that is missing or cleared is an
exclusion. Data cells are editable under sheet protection; Excel may ask to unprotect the sheet to move
or delete rows that hold a locked key.

### readiness
The public readiness check ([readiness check](../product/readiness-check.md)): no organisation, no project, no
starter. Input: `{ "sourceKey": "readiness/{id}/source.ifc", "fileName": "model.ifc", "maxBytes": 50000000 }` (the
visitor's file name never reaches the worker). The worker parses the file as a `parse` does (same checks and error
codes, `too_large` above `maxBytes`), runs the illustrative default preset on it and returns
`{ "report": ReadinessReport }` (`readiness.report`, validated against `readiness-report.schema.json`); it writes
nothing. Stages: `download`, `read`, `geometry`, `verify`, `check`. Runs in a child process like a parse
(`ISOLATED`), in the model pool, at most two attempts.

The pricing module has no engine jobs: it writes and reads its workbooks in Java
(`pricing/RequestWorkbook.java`, `OfferImport.java`, `PricebookImport.java`) and uses the engine only
through the `codelist-read` rpc for a price book's table ([modules](modules.md)).

## RPC (quick, synchronous)

`POST {BOQLET_ENGINE_HTTP_URL}/rpc/{op}` (served by `worker_http.py`), JSON in and out, stateless
(`scope-preview` keeps measured parses in memory as a cache only). Java (`worker/WorkerClient.java`)
waits 15 s for an answer (10 s to connect). RPC always goes over HTTP, also when jobs use the queue.
Reading a workbook takes one of two slots (`WORKBOOK_READ_SLOTS`); when both stay busy for 5 s the
worker answers `503` with `Retry-After: 5`. Bad input is `422`, which the API turns into `400 engine_input`.

| op | Input | Output | Engine |
|---|---|---|---|
| `check` | `{kind, doc, library?}` | `CheckPresetResponse` (problems, flattened) | `presets.check`, `presets.flattened` |
| `names` | `{parsedKey, dictionaries[]}` | `NamesResponse` | `pipeline.names_in_model` |
| `name-proposals` | `{field, raw, dictionaries[], bsdd?, ai?}` | `{proposals}`: what bSDD and an AI suggester returned, as the project's own terms (D-06b, D-07) | `names.name_proposals` |
| `scope-preview` | `{parsedKey, dictionaries[], scope}` (at most 100 selectors) | `ScopePreview` (openapi): per selector its count by IFC class, or its `problem` | `scope_preview.preview` (review E-32) |
| `codelist-read` | `{fileKey, fileName?}` (uploaded by the API) | `TableReadResponse` | `codelist_import.read_table` |
| `codelist-build` | `CodeListBuildRequest` | `CodeListBuildResponse` | `codelist_import.build_codes` |
| `lines-read` | `{fileKey, fileName?, numberFormat?}` | `TableReadResponse` with a column guess | `sheets/line_import.read` (review D-37) |
| `lines-build` | `LineImportBuildRequest` | `LineImportBuildResponse` | `sheets/line_import.build` |
| `template-export` | `{kind, doc, library}` | xlsx bytes (base64) | `sheets/templates.py` |
| `template-import` | `{kind, doc, file}` | `TemplateImportResult` (openapi) | `sheets/templates.py` |
| `expr-check` | `{expr, context: "line" \| "element" \| "building"}`, or `{exprs: [...], context}` (at most 20,000: the manual lines of one save, QA BUG-030) | `{ok, problems, readable}`; with `exprs`: `{ok, problems, results}`, one problem or `null` per expression | `expr.py` parser |
| `item-text-sample` | `{items: [{template, line?, filled?, filledFrom?}]}` (at most 500) | `ItemTextSamples` (openapi) | `templates.sample` (review B-13) |
| `rename-param` | `{doc, from, to, library?}` (`library`: the other documents of the chain; a name the document or a rule set it extends already has is refused, BUG-071, BUG-128) | `ParamRename` (openapi) | `templates.rename_param` (review B-13) |
| `rename-id` | `{what: "rule" \| "term", from, to, docs: [{key, kind, doc}]}` (at most 500; the first defines the id) | `{results: [{key, doc, changes, clash}]}` | `id_rename.rename` (review D-35b) |

## Transports

The API picks the job transport with `BOQLET_ENGINE_TRANSPORT` = `http` (default) or `postgres`
(`worker/Jobs.java`). The local stack (`ops/local`) uses `http`; the pilot (`ops/pilot`) uses
`postgres` for jobs plus an HTTP `engine` service for rpcs and the public share's on-demand Excel
(`boq/PublicShares.java`).

### HTTP transport (`worker_http.py`)

- FastAPI, started by `uvicorn ifc_boq.worker_http:app` (`npm run dev:engine-worker`, port
  `ENGINE_WORKER_PORT`, default 8788). Java calls it at `BOQLET_ENGINE_HTTP_URL` (default
  `http://127.0.0.1:8788`); in the local stack the engine port is not published.
- `POST {url}/jobs/{type}` with the envelope answers `application/x-ndjson`: progress events, one per
  line, then the result as the last line. Closing the connection cancels the job: a parse runs in a child
  process that is terminated at once, other types stop at the next stage. Java waits 45 s for the first
  byte (`WorkerClient`); `BOQLET_ENGINE_JOB_TIMEOUT` bounds a job; `BOQLET_ENGINE_HTTP_CONCURRENCY`
  (default 1) caps the API's simultaneous HTTP jobs (`worker/JobDispatcher.java`). The API stores a
  progress event when the stage changes, otherwise at most once a second.
- Also `POST {url}/rpc/{op}` and `GET {url}/health`.
- **Worker token.** With `BOQLET_WORKER_TOKEN` set, `/jobs` and `/rpc` need
  `Authorization: Bearer <token>` (else `401`; constant-time compare). Java sends it from
  `boqlet.worker.token` (the same variable). `/health` stays open; the interactive docs and
  `/openapi.json` are off (review A-36). The local stack and the pilot set it
  ([pilot](../operations/pilot.md#worker-token)).
- **`ENGINE_STORAGE`**, the worker's own storage for a job or rpc without signed URLs: `presigned`
  (none; the local stack and the pilot), `file://<dir>` (default `engine/.cache/worker`;
  `npm run dev:engine-worker` uses `engine/.cache/blobs`) or `s3://<bucket>` with `ENGINE_S3_ENDPOINT`.
- `ENGINE_HTTP_CONCURRENCY` sets simultaneous jobs per HTTP process (default 1).
  `ENGINE_MAX_MODEL_MB` caps input IFC bytes and expanded IFCZIP bytes (default 1024).

### Queue transport (`worker_queue.py`, console script `boqlet-worker`)

- Table `jobs`, claimed through `SECURITY DEFINER` functions from `V12__postgres_worker_queue.sql`:
  `queue_claim(worker, pool, types)` (lowest `priority` first, then `available_at`, `created_at`),
  `queue_renew(worker, job, attempt, report)` (heartbeat and progress) and
  `queue_finish(worker, job, attempt, result)`, which runs `pg_notify('job_finished', id)`. The worker's
  database role (`boqlet_queue` on the pilot, `ops/pilot/queue-grants.sql`) may only EXECUTE these
  functions and touches no table. `queue_claim` puts the job's signed URLs in the envelope (`storage`,
  from `worker_grant`, `V51__worker_storage_grants.sql`) and skips a job whose URLs are past their claim
  window until the API has signed them again.
- Each lease runs the IFC work in a child process, started by a fork server that has imported the engine
  once (Linux; Windows spawns and imports per job). **Heartbeat** every 3 s (`HEARTBEAT_SECONDS`); a new
  stage reaches `jobs.progress` within 0.5 s (`STAGE_SECONDS`), so a job shorter than one heartbeat still
  shows its stages (TF-192). A child that exits without a result, or cannot start, fails its job
  `engine_process_failed` (retryable) as soon as the worker sees it: the worker watches the child's exit,
  not only the pipe, because a spawned child that dies before taking its end of the pipe leaves it open
  (G-056). The API treats a `running` job whose heartbeat is older than 30 s as lost and re-queues it, up
  to `max_attempts` = 3; a result for a lease the worker no longer owns is dropped.
- **Cancel:** the API sets `cancel_requested = true`; the next renew reports it and the job ends `cancelled`.
- **Pools** are chosen by job type, not file size: `parse`, `run`, `preview` and `diff` go to
  `BOQLET_ENGINE_MODEL_POOL`, the rest to `BOQLET_ENGINE_GENERAL_POOL` (both default `default`).
  Workers start with `--pool` / `ENGINE_QUEUE_POOL`, `--types` / `ENGINE_QUEUE_TYPES` (default all six),
  `--concurrency` / `ENGINE_QUEUE_CONCURRENCY` (default 1), `--timeout-seconds` /
  `ENGINE_QUEUE_JOB_TIMEOUT_SECONDS` (default 1800) and `--poll-seconds` / `ENGINE_QUEUE_POLL_SECONDS`
  (default 1); `ENGINE_QUEUE_DSN` is required.
- **Slots on the pilot** (P54, Q61, TF-180): `queue` takes every type; `queue-interactive` claims only
  `run,preview` from the same pool, so a run or preview never waits behind a parse (`ops/pilot/compose.yaml`;
  sizes in [pilot operations](../operations/pilot.md#worker-capacity)). The local stack and the HTTP
  transport have one slot, so there a run can wait behind a parse.
- The API ingests results (`JobDispatcher.ingestQueue`, every second and at once when `EventWakeup`
  hears `job_finished`).

### Priorities

The API sets a job's `priority` when it queues it (`worker/Jobs.java`); the lowest is claimed first by
both transports. A job that has started keeps its slot until it ends.

| Priority | Jobs |
|---|---|
| 0 | runs |
| 1 | previews |
| 2 | comparisons (`diff`) |
| 3 | exports and imports a person asked for (`Jobs.EXPORT`) |
| 5 | an upload's parse (`Jobs.UPLOAD`) |
| 7 | the Excel written when a version is saved (`Jobs.SAVED_VERSION_EXPORT`: nobody pressed Export, so it waits behind every queued run and parse; QA BUG-047, D324) |
| 9 | a new sample project's parse and first run (`Jobs.BACKGROUND`, so sign-ups never hold up a firm's upload; QA BUG-046) |
| 10 | the public readiness check (`Jobs.READINESS`); besides, at most `BOQLET_READINESS_MAX_CONCURRENT` (2) of them are queued or running at a time (`ReadinessChecks.dispatch`) |

## Versioning and validation

- The envelope carries `"contract": "1"`. The worker refuses another major version (`contract_mismatch`).
- The worker validates its inputs (engine documents) against `packages/types/schema` and its outputs
  against the same schemas before writing ([api](api.md#generated-artefacts)).
- `GET /health` on the HTTP transport reports the engine version, contract version and parse format
  (`PARSE_FORMAT` in `parse.py`); the queue worker serves no HTTP and reports the same in its log and in
  each job's result. The API stores `engineVersion` on every run for reproducibility.

## Object storage

S3-compatible API, through `storage/ObjectStorage.java` (AWS SDK v2) in Java and `storage.py` in the
engine. One private bucket per environment. Every environment today runs **SeaweedFS**: the local stack
(`ops/local`, bucket and CORS made by `ops/local/init-storage.py`), the pilot
(`ops/pilot/configure-storage.py`) and the Java tests. Only the API holds the storage key; engine
workers use the signed URLs [above](#storage-signed-urls). A standalone worker can use a local folder
with the same key layout (`ENGINE_STORAGE=file://…`).

### Key layout

Every job writes under its output prefix plus `attempt-N/` (`Jobs.java`), so a retried attempt never
overwrites another. `{id}` is a fresh id where the table names none.

| Key | Written by | Lifetime |
|---|---|---|
| `orgs/{orgId}/uploads/{modelVersionId}/incoming`, then `source.ifc` or `source.ifczip` | the browser (signed PUT or multipart parts to `incoming`); the API seals it as `source.*` on `complete` (`Models.java`, `ObjectStorage.seal`) | while the version exists; an upload never completed is deleted after 24 h |
| `orgs/{orgId}/models/{modelVersionId}/{id}/attempt-N/parsed.json.gz`, `geometry.glb`, `meshes.npz`, `scene.json` | parse job | while the version exists. A second upload of the same file reuses the first version's keys (BR-08: a database lookup by sha256 on `complete`, `ParseJob.parsedBefore`), so nothing is written for it |
| `orgs/{orgId}/runs/{runId}/attempt-N/result.json.gz` (and `boq.xlsx` when the run asks for one) | run job | while the run exists |
| `orgs/{orgId}/diffs/{diffId}/{id}/attempt-N/diff.json.gz` | diff job | a cache, may be recomputed |
| `orgs/{orgId}/previews/{id}/attempt-N/result.json.gz`, `compare/…`, `diff.json.gz`, `preview.json` | preview job | 7 days after the job ended |
| `orgs/{orgId}/exports/{exportId}/attempt-N/export.<ext>` | export jobs (BoQ, saved version, change report) | saved versions (`issued_boq_xlsx`): while the version exists; others: 90 days. The download's file name is the export's `fileName`, not the key |
| `orgs/{orgId}/share-links/{shareLinkId}/{runId}/{variant}/export.xlsx` | the API, through the engine, on a share link's first download (`PublicShares`) | with the link's data |
| `orgs/{orgId}/imports/{id}/source.xlsx` | the API, from the multipart upload (`ImportEdits`) | 7 days after the import job ended |
| `orgs/{orgId}/imports/{id}/attempt-N/edits.json.gz` | import_boq_edits job | 7 days after the job ended |
| `orgs/{orgId}/imports/lines/{id}` | the API, for the `lines-read` rpc (`LineImports`) | deleted when the read answers |
| `orgs/{orgId}/templates/{id}/{slug}.xlsx`; `system/templates/{id}/{slug}.xlsx` for system presets | the API, a preset's Excel template (`LibraryFiles`) | deleted after a day |
| `orgs/{orgId}/data-exports/{id}/boqlet-{slug}-{date}.zip` | the API, an org's data export (`OrgDataExports`, review D-48) | 7 days |
| `readiness/{checkId}/incoming`, then `source.ifc` | the browser (signed PUT for the declared size, at most `BOQLET_READINESS_MAX_MB`); the API seals it on `complete` | deleted when the check ends; the check one hour later (`ReadinessChecks.purge`); anything under `readiness/` after 25 h |
| `internal/code-lists/{userId}/{id}`, `internal/pricebooks/{userId}/{id}` | the API, for the `codelist-read` rpc (`LibraryFiles`; the pricing module's `Pricebooks`) | deleted when the read answers |

Expiry and deletion run in `maintenance/Maintenance.java`. Deleting an org deletes everything under
`orgs/{orgId}/` (BR-52).

Signed URLs: PUT valid 1 h, GET valid 5 min (`UPLOAD_TTL`, `DOWNLOAD_TTL` in `ObjectStorage.java`).
`geometry.glb` and `scene.json` are served with `Cache-Control: private, max-age=31536000, immutable`
(their content never changes for a key).

### Upload flow (model version)

```text
UI ──POST /models/{m}/versions {fileName,sizeBytes}──► API: create version (awaiting_upload),
                                                          check limits, return signed PUT
UI ──PUT file (multipart above 100 MiB)──────────────► storage
UI ──POST /model-versions/{v}/complete──────────────► API: check size and first bytes
                                                          (ISO-10303-21, or a zip for .ifczip),
                                                          sha256: reuse a parse (BR-08) or
                                                          enqueue one
```

Multipart: above 100 MiB the API returns `upload.parts[]`, one URL per 16 MiB part
(`ObjectStorage.java`), and `complete` takes their ETags. The app's uploader
(`apps/app/src/features/models/upload.ts`) PUTs three parts at a time, retries a part three times with
backoff, reads each answer's `ETag` (the bucket's CORS exposes it) and completes with all of them. URLs
signed for an hour are renewed for the same upload by `POST /model-versions/{id}/upload`
(`renewModelUpload`), so a resumed upload keeps the parts it sent. The app and the API take `.ifc` and
`.ifczip`.

## Jobs: the API side

1. **Create:** insert a `jobs` row (`queued`) in the same transaction as the subject change (e.g. the
   run), with `transport`, `pool` and `priority` ([above](#priorities)). A metered job (parse, run,
   preview) first checks the org's processing minutes (`402 limit_reached`).
2. **Watch:** with the HTTP transport `worker/JobDispatcher.java` dispatches and reads the NDJSON; with
   the queue, workers claim the row. Progress is written to `jobs.progress`, and a trigger turns it into
   a `job.progress` event.
3. **Ingest** on success, in one transaction, by the type's handler (`JobHandler`):
   - parse (`ParseJob`): the model version (summary, artifacts, `ready`), the model's latest version;
   - run (`RunJob`): read `result.json.gz`, index it into `run_lines`, `run_line_elements`,
     `run_questions` and the other run tables (`RunIndex`), set the run's status, move
     `boq_revisions.current_run_id`;
   - preview (`PreviewJob`), diff (`DiffJob`: the `run_diffs` row), export (`ExportJob`: the `exports`
     row), import (`ImportEditsJob`: an `edits_import_reports` row).
4. **Usage event** for every parse, run and preview that ends, cancelled ones too (BR-62); the sample
   project's are written with zero minutes.
5. **Failure:** a result with `error.retryable = true`, a lost lease (no heartbeat for 30 s, checked
   every 30 s) or a failed ingestion is re-queued as a new attempt while `attempts < max_attempts` (3).
   Otherwise the subject is marked failed and people are notified.

## Realtime: Server-Sent Events

`GET /api/v1/events` (`text/event-stream`; `realtime/EventController.java`, `Realtime.java` with
`SseEmitter`) uses the session cookie. The app uses fetch-based SSE (`@microsoft/fetch-event-source`,
`apps/app/src/realtime/sse.ts`). Each browser tab has its own stream; a stream lives 5 minutes and the
client reconnects. A heartbeat comment goes every 25 s.

| Event | Data | Sent to |
|---|---|---|
| `job.progress` | `{jobId, type, subjectType, subjectId, projectId, stage, pct, message}` | users with access to the project |
| `job.finished` | `{jobId, type, status, subjectType, subjectId, projectId, error?}` | same |
| `notification.created` | `Notification` | the recipient |
| `entity.changed` | `{entityType, entityId, projectId?, change: "created" \| "updated" \| "deleted"}` | users with access |
| `boq.line_edited` | `{boqId, lineKeys, by, at}` (`BoqLineEdited`) | users with the BoQ open (P31) |
| `boq.presence` | `{boqId, users: [{userId, name, lineKey?}]}` (`BoqPresence`) | users with the BoQ open |
| `session.revoked` | `{sessionId}` | the replaced session only (BR-54) |

A module may add events of its own; the pricing module sends none.

- **Journal.** Database triggers (`V8__realtime_and_notifications.sql`) and the API emit events through
  `boq_event()`. It notes the event in `realtime_outbox`; a deferred trigger publishes it into
  `realtime_events` when the transaction commits, under an advisory lock held only for the rest of that
  commit (D314, `V62__event_order_lock_at_commit.sql`), so the sequence follows commit order and a long
  transaction holds up nobody else. `pg_notify('boqlet_events')` wakes `EventWakeup` on every instance,
  and the streams check the receiver's current access before sending.
- **Resume.** Each event's `id:` is its journal sequence. On reconnect the client sends
  `Last-Event-ID` and the instance replays what followed it from the last five minutes of
  `realtime_events` (rows are deleted after 10 minutes).
- **Invalidation map.** The app turns events into TanStack Query refetches
  (`apps/app/src/realtime/invalidation.ts`): `job.finished` refetches the job, its subject and the
  lists it appears in, and "Needs you"; `entity.changed` refetches the entity and the lists of its type;
  `notification.created` the notifications and "Needs you"; `boq.line_edited` that BoQ's edits and
  manual lines. Events are hints: correctness never depends on receiving one
  ([frontend](frontend.md#data-layer-rules)).

## Scheduled tasks (system actor)

Spring `@Scheduled` tasks inside the API; there is no separate scheduler service. Tasks that must run
once across instances take a Postgres advisory lock (`Maintenance.leader(...)`). They run on a pool of
four scheduler threads (`SchedulingConfiguration`), so a slow run of one task never holds up the others
(with virtual threads on, Spring Boot's own scheduler runs every fixed-delay task on one shared thread).

| Task | Every (default) | Action | Where |
|---|---|---|---|
| Expire | 15 min (`BOQLET_MAINTENANCE_POLL_MS`) | sessions idle longer than `session_idle(user)` (12 h by default, review D-13) → `expired` (BR-54); pending invitations past `expires_at` → `expired`; delete old `realtime_events` (10 min), `boq_presence`, `idempotency_keys` (24 h) and limit notifications older than a year | `Maintenance.expire` |
| Retention | 1 h (`BOQLET_RETENTION_POLL_MS`) | run indexes older than `BOQLET_RUN_INDEX_DAYS` (30) that no revision or live share link uses; audit events past the plan's `auditLogRetentionDays`; `awaiting_upload` versions older than 24 h; exports older than 90 days; finished preview and edits-import jobs after 7 days; org purge `BOQLET_ORG_PURGE_HOURS` (24) after deletion; templates after a day; org data exports after 7 days | `Maintenance.retain` |
| Job dispatch and upkeep | 0.5 s dispatch, 1 s ingest, 30 s lost-job check, 5 s grant refresh | dispatch HTTP jobs, ingest queue results, re-queue jobs whose heartbeat is older than 30 s, re-sign queued jobs' URLs | `worker/JobDispatcher.java` |
| Job metrics | 30 s (`BOQLET_JOB_METRICS_POLL_MS`) | queue gauges | `worker/JobMetrics.java` |
| Limit alerts | 1 h (`BOQLET_LIMIT_ALERT_POLL_MS`) | `limit.near` / `limit.reached` notifications | `billing/LimitAlerts.java` |
| Trials and passes | 1 h (`BOQLET_BILLING_POLL_MS`) | a subscription past `ends_at` drops to its fallback plan; notices 7 days and 1 day before and at the end | `billing/SubscriptionTerms.java` |
| Billing reconciliation | 6 h (`BOQLET_PADDLE_SYNC_POLL_MS`), first 10 min after start | only with a provider that can be asked (Paddle): each org's subscription read back and applied through the webhook path when the provider changed it after the last event; once across instances (advisory lock), one org per 0.5 s, one org's failure counted and skipped (`boqlet.billing.sync`) ([Paddle](../product/plans-and-limits.md#paddle-payments)) | `billing/BillingSync.java` |
| Email outbox | 3 s (`BOQLET_SMTP_POLL_MS`) | send pending email | `mail/EmailDelivery.java` |
| Sample projects | 2 s (`BOQLET_SAMPLE_POLL_MS`) | provision a sample's BoQ once all its models are parsed | `project/SampleProjects.java` |
| Sample fetches | 2 s (`BOQLET_SAMPLE_POLL_MS`) | fetch a catalogue sample's files from their source (P70): cached once in `system/samples/<sha256>`, accepted only on a matching SHA-256, then seeded as the project's models; retried after 1, 2, 3… minutes, five times | `project/SampleFetcher.java` |
| Org data exports | 15 s (`BOQLET_ORG_EXPORT_POLL_MS`) | pick up queued exports and put back those whose writer went away | `org/OrgDataExports.java` |
| Alerts | 1 min (`BOQLET_ALERT_POLL_MS`) | alert thresholds as log lines, and to a webhook and/or email when set (`AlertDelivery`) | `maintenance/AlertMonitor.java` |
| Sign-in housekeeping | 1 h | delete old rate-limit windows, expired set-up links and SSO sign-in states | `http/RateLimits`, `identity/NativeCredentials`, `identity/sso/SsoSignIn` |
| Readiness checks | 2 s (`BOQLET_READINESS_POLL_MS`) dispatch, 1 min (`BOQLET_READINESS_PURGE_POLL_MS`) purge | give waiting checks an engine slot (at most `BOQLET_READINESS_MAX_CONCURRENT`); delete checks, their jobs and files an hour after they end, abandoned uploads after an hour, anything after a day | `readiness/ReadinessChecks.java` |
| Module tasks | per module | each module's `scheduledTasks()`, once across instances (an advisory lock per task); the pricing module closes offer requests past their deadline every 5 min | `extension/ModuleTasks.java` |
