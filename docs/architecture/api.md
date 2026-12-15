# Types, contracts and HTTP conventions

Two sources of truth define every shape that crosses a boundary:

- **`packages/types/src`** (TypeScript) for the engine's documents: presets, parsed models, measured
  elements, BoQ results, diffs. The engine, the worker and the app all follow it; Java passes these
  documents through as JSON.
- **`packages/api/openapi.yaml`** (OpenAPI 3.1) for HTTP between the app and the Java backend. It
  `$ref`s engine shapes from `packages/types/schema` instead of redefining them (D64).

Each file in `packages/types/src` opens with a header comment on its design; read it alongside this page.
How to change the HTTP contract: [workflow.md, "Changing the HTTP contract"](../development/workflow.md#changing-the-http-contract);
every change gets the next id in the [C series](../decisions.md#c-series).

## Engine types (`packages/types/src`)

| File | Main exports | Role |
|---|---|---|
| `rules.ts` | `OurRuleType = RuleSet \| RuleSetPatch`, `Param`, `Value<T>`, `Selector`, `QuantitySpec`, `DeductionRule`, `ItemRule`, `DerivedRule`, `ManualItem`, `Breakdown`, `OnMissing`, `Band`, `Rounding` | The rule set ([rules and libraries](rules-and-libraries.md)) |
| `measured.ts` | `MeasuredElement`, `MeasuredField`, `Opening`, `Layer`, `Face`, `Unit`, `Provenance` | Everything measured per element: the only fields rules can use |
| `families.ts` | `ElementFamily`, `IFC_FAMILIES`, `FAMILY_INFO` | Every IFC2x3 / IFC4 / IFC4.3 element class mapped to one of 8 measurement families, with the quantity kinds each allows |
| `units.ts` | `UNITS`, `KIND_DIMENSION`, `IMPERIAL_DISPLAY` | The unit registry (review A-28): every unit a line may be stated in, its dimension and its factor from SI |
| `parsed.ts` | `ParsedModel`, `ParsedElement`, `Header`, `SpatialNode`, `Catalogues`, `Relationship`, `Check`, `CheckCode` | One parsed IFC version, reusable across runs |
| `dictionary.ts` | `Dictionary`, `Term`, `DictionaryEntry`, `Extractor`, `ResolutionSettings`, `Resolution`, `DictionaryInput` | Name dictionaries ([rules and libraries](rules-and-libraries.md)) |
| `classification.ts` | `CodeList`, `Code`, `ClassificationMap`, `MapRule`, `LineMatch`, `CodeTarget`, `LineCode`, `ClassificationInput` | Code lists and the maps that assign them |
| `engine.ts` | `getBoq` (declaration), `ModelInput`, `ModelScope`, `FederationSettings`, `Decision`, `BoqLine`, `LineSource`, `Question`, `QuestionKind`, `AnswerType`, `Warning`, `LogEntry`, `LogStage`, `BoqResult` | The engine's outside view and its output |
| `diff.ts` | `RunDiff`, `LineChange`, `ElementChange`, `Change`, `ChangeCause`, `DiffSummary` | The change report between two runs (`diff.py`, F08) |
| `messages.ts` | `QuestionCode`, `WarningCode`, `LogCode`, `EngineMessageCode` | Stable codes for engine messages; the app renders them from its `engine` catalogue, the English text is the fallback |
| `api.ts` | `ModelSummary`, `SceneIndex`, `RunRequest`, `NamesRequest`/`NamesResponse`, `TableReadResponse`, `CodeListBuildRequest`/`Response`, `LineImportBuildRequest`/`Response`, `CheckPresetRequest`/`Response`, and the proof of concept's leftovers (`PresetsResponse`, `RunResponse`, `SavePresetRequest`, `ApiError`) | What the engine reports about models and quick calls; several are mirrored by schemas in `openapi.yaml` |
| `index.ts` | re-exports everything | Import as `@ifc-boq/types` |

The package has no build step: `exports` points at `src/index.ts`, and the app compiles it directly.

### Generated artefacts

`npm run codegen` (`packages/types/scripts/codegen.ts`, ts-json-schema-generator) writes the schemas
under `packages/types/schema/` and two data files for the engine. Never hand-edit them.

| Output | From type | Validated or read by |
|---|---|---|
| `rule-set.schema.json` | `OurRuleType` | `presets.py` on every load and `check`; the worker, each job's rule set and its library |
| `manual-item.schema.json` | `ManualItem` | the worker, a run's manual items |
| `parsed-model.schema.json` | `ParsedModel` | the worker, every parse output; contract test |
| `measured-element.schema.json` | `MeasuredElement` | `presets.py` and `rules.py` (the fields item texts and formulas may reference) |
| `dictionary.schema.json` | `Dictionary` | `presets.py`; the worker |
| `resolution-settings.schema.json` | `ResolutionSettings` | `presets.py`; the worker |
| `codelist.schema.json` | `CodeList` | `presets.py`, `codelist_import.py`; the worker |
| `classification-map.schema.json` | `ClassificationMap` | `presets.py`; the worker |
| `boq-result.schema.json` | `BoqResult` | the worker, every run result; contract test |
| `run-diff.schema.json` | `RunDiff` | the worker, every diff; `test_diff.py` |
| `decision.schema.json` | `Decision` | the worker, a run's decisions |
| `federation-settings.schema.json` | `FederationSettings` | `presets.py`; the worker |
| `run-request.schema.json` | `RunRequest` | `presets.py` validates a model's `ModelScope` against its definition (also `scope_preview.py`) |
| `engine/ifc_boq/data/families.json` | `IFC_FAMILIES`, `FAMILY_INFO` | `measure.py` (family per IFC class) |
| `engine/ifc_boq/data/units.json` | `UNITS`, `KIND_DIMENSION`, `IMPERIAL_DISPLAY` | `units.py` |

After a type change: edit `packages/types/src`, run `npm run codegen`, update the engine and, where
affected, presets and the UI, then `npm run test`. Two contract tests in `engine/tests/test_duplex.py`
(`test_result_matches_the_typescript_contract`, `test_parsed_model_matches_the_typescript_contract`) fail
when the engine's output and the types disagree; `test_presets.py` fails when a preset no longer validates.

Java generates no classes from these schemas. Its HTTP DTOs come from `openapi.yaml`, and engine
documents (rule sets, results, parsed models) pass through Java as `JsonNode`, validated by the engine.

## The data layers

```
IFC file
  │  parse.py (slow, once per file content; reused by sha256, BR-08)
  ▼
ParsedModel           faithful snapshot: no dictionary, no adopted quantities, no decisions
  │  names.py + measure.py (+ dictionaries, + name decisions)          fast
  ▼
MeasuredElement[]     names resolved to terms, one number adopted per quantity, provenance kept
  │  rules.py (+ rule set, + rule decisions)                          fast
  ▼
BoqLine[]             quantity, unit, description, trace, location, tags
  │  classify.py (+ code lists and maps, + code decisions)            fast
  ▼
BoqResult             lines with codes, questions, warnings, checks, log, stats, rule-set snapshot
```

### ParsedModel (`parsed.ts`)

One JSON per IFC version. Ids are IFC GlobalIds wherever the file has them (stable across versions,
used to match elements between revisions); catalogue entries without one get deterministic ids
(`mat:<step id>`, `mls:…`, `prf:…`, `cls:…`). Lengths, areas, volumes and masses are converted to SI
(masses to kg, from grams and pounds too) and plane angles to degrees; a property's or quantity's own
`Unit` wins over the project's (A-29), and the original units stay in `header.units`. Coordinates are
as in the file (federation aligns later). Meshes are not in the JSON: they are in `geometry.glb` (one
node per GlobalId, for viewers) and the engine's sidecar `meshes.npz` (float64, for work across
models; `engine/ifc_boq/geometry.py`), which is not part of the TypeScript contract.

| Part | Holds |
|---|---|
| `header` | file name, size, SHA-256, IFC schema, model view, authoring app, units and conversion, georeference, project, discipline guess, parse info |
| `spatial` | project, site, building, storeys (elevations), spaces, zones as a tree; spaces keep psets, quantities and volumes |
| `catalogues` | types, materials, layer sets, profiles, systems, classification references (elements point to these) |
| `elements` | raw names and properties, type properties separately, reported and geometric quantities side by side (never merged), references to storey, parent, children, host, openings, material, type |
| `openings` | host, filling, width, height, depth, area measured from geometry |
| `relationships` | contains, aggregates, nests, voids, fills, type assignment, space boundaries, connections, systems, groups |
| `verification` | checks with severity and the elements involved (`CheckCode`), and a count per code |
| `geometry` | pointer to the geometry store |
| `stats` | element, opening and space counts, count per class |

Deliberately raw: names, materials and property values exactly as in the file (tool-specific sets
like `PSet_Revit_Dimensions` stay in `psets`; only IFC quantity sets go in `quantities.reported`).

### MeasuredElement (`measured.ts`)

The vocabulary rules can use: identity (guid, normalised `ifc_class`, family, type and family names,
material and element type as **dictionary terms**, raw names kept), location and status (storey,
elevation, spaces, zone, new/existing/demolish/temporary, design option), flags (`is_external`,
`load_bearing`), dimensions, areas, volumes and mass, reinforcement and MEP fields, parts (openings,
layers, host, parent, children), the IFC's own classification references, every property flattened as
`"Pset.Prop"`, `provenance` per numeric field (reported, geometry, derived, user) and warnings.

Absent means "not applicable or not known"; that is what triggers a rule's `onMissing`. `MeasuredField`
is an explicit string union of the numeric fields (kept in sync with the interface by a compile-time
check) so it can appear in the JSON Schema.

### BoqResult (`engine.ts`)

| Field | Meaning |
|---|---|
| `status` | `complete`, or `needs_input` while at least one **blocking** question is open |
| `ruleSet` | the flattened rule set actually used (`meta.chain` shows the extends chain) |
| `lines[]` | `BoqLine`: key, rule id and kind (item/derived/manual), description, unit, quantity (`null` = flagged), source (measured/derived/manual/flagged), family, line-key values, trace (formula, params used, elements with their share and the `model` they come from, source line for derived), codes per code list, location, tags, notes |
| `questions[]` | id (deterministic), kind, blocking, message, answer type (drives the UI control), guids, field/raw/occurrences for names, suggestion |
| `warnings[]` | code, message, guids, rule id |
| `checks[]` | verification checks from parsing |
| `log[]` | ordered `LogEntry`: seq, stage, level (info/detail/warning), message, rule id, line key, guid, data |
| `building` | `BuildingMeasures`: whole-building values formulas read as `building.*`, with provenance and notes |
| `models[]` | `ModelReport` per model combined: file name, discipline, elements, taken, left to others, excluded by scope, duplicate GlobalIds, taken without owner |
| `stats` | elements, measured, excluded, unmatched, lines, flagged lines, decisions applied, duration |

`FederationSettings` (preset `presets/settings/federation.json`): `disciplines` (each with `owns`
selectors or `rest: true`), `storeyTolerance` (m), `duplicateOverlap` (0–1), `overlapBlocking`
(default true, D87). `ModelScope` = `{ include?, exclude? }` selectors per model (D44), stored per model
and BoQ by the backend.

`Decision` = `{ questionId, scope: "project" | "company", answer, note?, decidedBy?, decidedAt? }`;
`answer: null` means "leave it" (dismissed without an answer).

## HTTP contract files

| File | What | Client |
|---|---|---|
| `packages/api/openapi.yaml` | The core contract: every `/api/v1` operation the app and Java share | `@ifc-boq/api` (generated `packages/api/src/schema.d.ts`, openapi-fetch) |
| `packages/pricing-api/openapi-pricing.yaml` | The optional pricing module's contract (P36), built and served when the module is on | `@ifc-boq/pricing-api` |
| `packages/api/redocly.yaml` | Lint rules for both | |

- `npm run api:lint` lints both files; `npm run api:gen` regenerates both clients after an edit;
  `npm run api:check` (in CI) fails when the generated clients are out of date.
- The app uses the clients generated with `openapi-typescript` + `openapi-fetch`. Java generates its
  interfaces and DTOs with `openapi-generator` 7.28 (`spring` generator, `interfaceOnly`) in the Maven
  build (`services/api/pom.xml`, from a prepared copy under `target/contract`).
- Versioning: the base path is `/api/v1`. Additive changes (new optional fields, new operations) are
  not breaking. Removing or renaming is; the app and Java ship together, so such a change is made in
  both in the same commit.

The proof of concept's own HTTP API (`engine/ifc_boq/api.py`, removed in FE-046) is in the git tag
`poc-final`. Its quick operations live on as engine rpcs behind the Java API
([jobs and worker](jobs-and-worker.md#rpc-quick-synchronous)).

## HTTP conventions

Every operation in `openapi.yaml` follows these rules; Java is the only implementation (P53). The
shared contract suite (`tests/contract`, [testing](../testing/README.md)) checks part of them.

### Authentication

- **Session cookie.** `POST /auth/sign-in` (password, P50) and SSO (`POST /auth/sso/start`, `POST
  /auth/sso/callback`) open the opaque session cookie `boqlet_session` (HttpOnly, SameSite=Lax,
  Path=/api/v1, Secure outside local HTTP). It is the only credential (D209): a bearer token signs
  nobody in, and a request with only one is `401 unauthenticated`.
- **Origin.** State-changing requests must carry the exact app `Origin` (`BOQLET_APP_URL`); otherwise
  `403 invalid_origin`.
- **One session per account** (BR-54). `POST /auth/sign-in` answers `409 session_active` when the
  account is open elsewhere; retry with `takeover: true`. A sign-in sent with `askTakeover` gets that
  question as a `200` with the active session instead (D321: a browser logs an expected 409 as a failed
  request), and one sent with `askCode` gets "give the two-step code" as a `200` with `codeRequired`
  instead of `401 mfa_required` (D322; a wrong code stays `401 mfa_invalid`). After sign-in the app
  binds to that session with `POST /sessions`.
- In `openapi.yaml` the security scheme `session` (cookie `boqlet_session`) is required on every
  secured operation (C07, C103). SCIM's operations (`/scim/v2/*`) take the org's `scim` bearer token
  instead, with no session and no Origin check.
- **Public operations** (`security: []`): `POST /auth/sign-in`, `POST /auth/set-password`,
  `POST /auth/setup-link`, `GET` and `POST /auth/sign-up`, `POST /auth/password-reset`,
  `POST /auth/sso/start`, `POST /auth/sso/callback`, `GET /auth/session` (whether the browser is signed
  in, `200` either way; it grants nothing, D321), `GET /plans`, `GET /invitations/{token}` (`404` for a
  token that is no invitation) and `GET /invitations/{token}/state` (the same question answered `200`
  either way, `found: false`, D322), `GET /legal/{kind}` (terms and privacy notice, review D-10),
  `GET /support` (D-11), `/public/shares/{token}/*` (F18), `GET` and `POST /contact` (the site's contact form, C133),
  `/public/readiness-checks` (C134), `POST /public/email-unsubscribe/{token}` (C135) and
  `POST /webhooks/billing/{provider}` (`stub` or `paddle`).
  `tests/contract/auth.test.ts` checks that every other operation answers `401` without a session.

### Identifiers and URLs

- Ids are UUIDs (v7). Path parameters are ids, never slugs; org slugs are a frontend routing concern,
  resolved through `GET /me` and `GET /orgs`.
- Values that are not URL-safe (line keys, question ids, GlobalIds) travel in query strings or bodies,
  never as path segments, except `guid`, which is IFC-safe base64.
- Nested resources are created under their parent (`POST /projects/{id}/models`) and then addressed
  flat (`GET /models/{id}`).

### Requests and responses

- JSON, UTF-8, `camelCase` fields. Timestamps ISO 8601 UTC with `Z`; dates `YYYY-MM-DD`.
- Quantities are JSON numbers as the engine emits them (already rounded by the rule set). Money and
  rates in the pricing module are decimal strings (`"1234.50"`, BR-47).
- `PATCH` is a JSON merge patch (only the fields sent change); `PUT` replaces.
- Unknown fields in a request body are refused with `400 unknown_field` (it catches client typos).
- An integer field takes a whole number: a fraction (`720.5`) is `400 invalid_body`, never cut off
  (`720.0` is still an integer; `http/WholeNumbers`, QA BUG-087).
- Projects, BoQs, revisions, presets and module resources carry a `permissions` object: hints for the
  UI only; the server enforces anyway.
- Free-text fields have a `maxLength` and request arrays a `maxItems` (TF-174; the values are in the
  description at the top of `openapi.yaml`).

### Errors

Body: `{ "code": "snake_case_code", "message": "Human message (English, for logs)", "details": {…} }`.
The UI translates by `code`, with `details` as parameters, and shows `message` only as a fallback.
Every failure has this body, including those raised before a handler runs (the servlet error page,
`http/ErrorPages`, is open to every caller so it never turns into a `401`; TF-071).

| Status | When | Example codes |
|---|---|---|
| 400 | invalid input | `invalid_body`, `unknown_field`, `invalid_parameter` (a query, path or header value of the wrong type, out of range, an unknown option or a bad page cursor; TF-079), `invalid_cursor` (the audit cursor), `invalid_file`, `engine_input` (the engine refused a quick call's input; code lists answer `invalid_file`), `invalid_request` (refused before routing, e.g. `//` or `;` in the path), `not_ifc`, `offer_incomplete` |
| 401 | no or invalid credentials | `unauthenticated`, `mfa_required`, `mfa_invalid` |
| 402 | plan limit | `limit_reached` (+ `details.limit`, `details.current`, `details.max`) |
| 403 | not allowed | `forbidden` (+ `details.required`: the least role that may), `four_eyes` (+ `details.required: approver`; TF-013), `invalid_origin` |
| 404 | missing or not visible: one body for both, `{"code": "not_found", "message": "The resource was not found."}`, whichever check failed (D99) | `not_found` |
| 405 | method not served on this path | `method_not_allowed` (+ `Allow`) |
| 406 | response type not available | `not_acceptable` |
| 409 | blocked by state | `invalid_transition` (+ `details.state`, the current state; TF-030), `revision_locked`, `project_archived`, `deadline_passed`, `boq_confirmed`, `unit_needs_quantity`, `draft_conflict`, `draft_has_problems` (publishing a draft the engine check refuses; + `details.problems`), `slug_taken`, `already_member`, `last_owner`, `not_ready`, `model_not_ready`, `session_active` |
| 413 | upload or request body too large | `too_large`; `model_too_large` for a model version over the upload limit |
| 429 | rate limit | `rate_limited`, `auth_throttled` (see [Rate limits](#rate-limits)) |
| 500/503 | server or engine unavailable | `internal` (logged with the request id), `engine_unavailable` |

### Pagination

Cursor-based: `?cursor=&limit=` returns `{ "items": [...], "nextCursor": "opaque" | null }`. Cursors
are opaque strings. Default limit 100, maximum 1000 (the shared `Limit` parameter). Exceptions:

- **BoQ lines** (`listLines`): default 5,000, up to 20,000 per page (`RunReads.java`).
- **Notifications** (`listNotifications`): the contract allows 1000, but the server returns at most
  200 per page (`realtime/Notifications.java`).
- **Org search** (`searchOrg`): at most `limit` hits per kind, default 8, at most 50.

Small bounded lists (members, models, versions) return plain arrays.

### Concurrency

- Preset drafts, which several people may edit, return an `ETag` and accept `If-Match`
  (`library/Library.java`). A mismatch is `409 draft_conflict` with the current `etag` and `updatedAt`
  in `details`.
- State transitions are idempotent where natural: approving an approved revision returns `200` with
  the current state, not an error.

### Idempotency

`POST` operations that start jobs or send email accept `Idempotency-Key` (a UUID); the same key from
the same user on the same operation within 24 h returns the first response (`http/Idempotency.java`;
keys are deleted after 24 h by maintenance). They are: `generateRun`, `retryModelVersion`,
`completeModelUpload`, `compareRuns`, `previewPreset`, `exportRun`, `exportDiff`, `importBoqEdits`,
`confirmBoq`, `issueRevision`, `createShareLink`, `inviteMember`, `resendOrgInvitation`,
`startOrgDataExport`. The pricing module's operations take none.

The app (`apps/app/src/api/idempotency.ts`) reuses a key for the same action asked again within 3 s
(a double click, a retry after a dropped answer). An action repeated on purpose once its result is
known is a new action with its own key: a Retry of a failed run or parse names the run or job it follows.

### Long-running work

Operations that start work return `202` with a `Job` (or an object that includes it). Follow it by
SSE (`job.progress`, `job.finished`) or by polling `GET /jobs/{id}`: the app's `waitForJob`
(`apps/app/src/api/jobs.ts`) polls every 100 ms in the first second, every 250 ms up to 10 s, then
every 500 ms, and gives up after two minutes by default. When a job finishes, its `output` holds public
references (`exportId`, `diffId`, `importReport`, …) and the subject (run, model version, export) is
updated too. The job lifecycle and the worker: [jobs and worker](jobs-and-worker.md).

### Server-Sent Events

`GET /api/v1/events`, `text/event-stream`. One event:

```text
id: 01HF…
event: job.progress
data: {"jobId":"…","type":"run","subjectType":"run","subjectId":"…","projectId":"…","stage":"rules","pct":60}

```

Reconnect with `Last-Event-ID`. The response carries `Cache-Control: no-cache, no-transform` and
`X-Accel-Buffering: no`: without `no-transform`, compressing proxies (the Next dev rewrite among them)
buffer the stream and events arrive late or never. Clients treat events as hints to refetch. Presence
in a BoQ is reported with `PUT /boqs/{boqId}/presence` (every 20 s while the BoQ is open; it lapses
45 s after the last call). The events, their payloads (`BoqLineEdited` and `BoqPresence` are also
in the contract), the journal and the replay: [jobs and worker, "Realtime"](jobs-and-worker.md#realtime-server-sent-events).

### Files

- Model uploads go **directly to storage** with the `UploadInstructions` the API returns (one signed
  PUT, or multipart parts above 100 MiB), then `POST /model-versions/{id}/complete`
  ([upload flow](jobs-and-worker.md#upload-flow-model-version)).
- Small files go to the API as multipart form uploads of at most 20 MB: code lists, Excel edits and
  line imports, preset templates, and the pricing module's price books and offers.
- Downloads answer `302` to a signed URL (`Cache-Control: no-store`). The app follows the redirect with
  `window.location` or an anchor for files, and with `fetch` for `scene.json` and `geometry.glb`.

### Localisation

`Accept-Language` is ignored for data. The API returns codes and parameters, not translated text (P07).
Emails are rendered server-side in the recipient's locale, English or Serbian (`mail/EmailDelivery.java`).

### Rate limits

The limited operations ([security](security.md)) answer `429` over the limit: `auth_throttled` for
sign-in, set-password and account-link requests, `rate_limited` for share pages, invitation mail and any
429 the servlet answers. Every 429 carries `Retry-After` (seconds) and `details.retryAfterSeconds`
(`http/RateLimits.tooMany`, review B-21). There are no `RateLimit-*` headers.

### Modules

A module's operations live in their own OpenAPI file (`openapi-pricing.yaml`) under a path prefix
(`/pricing/`), follow every convention here, and may `$ref` core components (as
`../api/openapi.yaml#…`). The core file never references a module (P36, [modules](modules.md)).
