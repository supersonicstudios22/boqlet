# API conventions

Rules every endpoint in `packages/api/openapi.yaml` follows. The Java backend implements them
(the only implementation since P53; phases 1–3 also had a mock API). The shared contract suite
checks part of them (`tests/contract`, docs/testing/README.md).

## Contract workflow

1. `openapi.yaml` is the single source of truth for HTTP. Engine shapes are `$ref`s into
   `packages/types/schema` (D64).
2. Change the contract first, lint it
   (`npm run api:lint`), regenerate the clients (`npm run api:gen`), then change code.
3. The frontend uses a client generated with `openapi-typescript` + `openapi-fetch`. The Java
   backend generates interfaces and DTOs with `openapi-generator` 7.19 (`spring` generator,
   `interfaceOnly`) in the Maven build (`services/api/pom.xml`, from a prepared copy under
   `target/contract`); engine documents travel as `JsonNode`.
4. Versioning: the base path is `/api/v1`. Additive changes (new optional fields, new endpoints)
   are not breaking. Removing or renaming is breaking and needs `/api/v2` or a coordinated
   release (frontend and backend ship together in v1, so coordinated changes are acceptable
   before launch).

## Authentication

- **Native sign-in (P50), the production mode:** `POST /auth/sign-in` sets the opaque session
  cookie `boqlet_session` (HttpOnly, SameSite=Lax, Path=/api/v1, Secure outside local HTTP).
  Every request sends it; state-changing requests must carry the exact app `Origin`
  (`BOQLET_APP_URL`), otherwise they are refused. It is the only sign-in (D209): a bearer token
  signs nobody in, and a request with only one is `401 unauthenticated`.
- `POST /auth/sign-in` answers `409 session_active` when the account is open elsewhere; retry with
  `takeover: true` (BR-54); a sign-in sent with `askTakeover` gets the question as a `200` with the active
  session instead (QA BUG-117, D321: a browser logs an expected 409 as a failed request), and one sent with
  `askCode` gets "give the two-step code" as a `200` with `codeRequired` instead of `401 mfa_required` (QA BUG-132,
  D322; a wrong code stays `401 mfa_invalid`). After sign-in the app binds to that session with `POST /sessions`, which
  answers it.
- In `openapi.yaml` (C07, C103): the security scheme `session` (cookie `boqlet_session`) is required on
  every secured operation; SCIM's operations take the org's `scim` token instead.
- Public endpoints (`security: []`): `POST /auth/sign-in`, `POST /auth/set-password`, `POST /auth/setup-link`,
  `POST /auth/sign-up`, `POST /auth/password-reset`, `GET /auth/sign-up`, `GET /auth/session` (whether the browser
  is signed in, a `200` either way; it gives no access, D321), `GET /plans`, invitation
  previews by token (`GET /invitations/{token}`, `404` for a token that is no invitation; `GET /invitations/{token}/state`
  is the same question answered `200` either way, `found: false` where the other says `404`, D322), `GET /legal/{kind}` (the terms and privacy notice, review D-10), `GET /support` (D-11),
  `/public/shares/{token}/*` (F18) and the billing webhook. `tests/contract/auth.test.ts` checks that every other operation answers `401`
  without a session.

## Identifiers and URLs

- Ids are UUIDs (v7 recommended). Path parameters are ids, never slugs. Org slugs are a
  frontend routing concern, resolved through `GET /me` / `GET /orgs`.
- Values that are not URL-safe (line keys, question ids, GlobalIds) travel in query strings or
  bodies, never as path segments, except `guid`, which is IFC-safe base64.
- Nested resources are created under their parent (`POST /projects/{id}/models`) and then
  addressed flat (`GET /models/{id}`).

## Requests and responses

- JSON, UTF-8, `camelCase` fields. Timestamps ISO 8601 UTC with `Z`. Dates `YYYY-MM-DD`.
- **Money and rates are decimal strings** (`"1234.50"`) in the pricing module's endpoints (BR-47). Quantities
  are JSON numbers as the engine emits them (already rounded by the rule set).
- `PATCH` is a JSON merge patch (only the fields sent change). `PUT` replaces.
- Unknown fields in requests are rejected with `400 unknown_field` (catches client typos).
- An integer field of a request body takes a whole number: a fraction (`720.5`) is `400 invalid_body`, never cut off
  (`720.0` is still an integer; `http/WholeNumbers`, QA BUG-087).
- Responses carry a `permissions` object on projects, BoQs, revisions and presets, and on module resources (UI hints
  only; the server enforces anyway).

## Errors

Body: `{ "code": "snake_case_code", "message": "Human message (English, for logs)", "details": {…} }`.
The UI translates by `code` (with `details` as params). It shows `message` only as a fallback.
Every failure has this body, also those raised before a handler runs (the servlet error page,
`ErrorPages`, is open to every caller so it never turns into a `401`; TF-071).

| Status | When | Example codes |
|---|---|---|
| 400 | invalid input | `invalid_body`, `unknown_field`, `invalid_parameter` (a query, path or header value that is refused: of the wrong type, out of range, an unknown option or a bad page cursor; TF-079), `invalid_cursor` (the audit cursor), `invalid_file`, `engine_input` (the engine refused a quick call's input; code lists answer `invalid_file`), `invalid_request` (refused before routing, e.g. `//` or `;` in the path), `not_ifc`, `offer_incomplete` |
| 401 | no or invalid credentials | `unauthenticated` |
| 402 | plan limit | `limit_reached` (+ `details.limit`, `details.current`, `details.max`) |
| 403 | role not allowed | `forbidden` (+ `details.required`: the least role that may), `four_eyes` (+ `details.required: approver`; TF-013) |
| 404 | missing or not visible: one body for both, `{"code": "not_found", "message": "The resource was not found."}`, whichever resource or scope check failed (D99) | `not_found` |
| 405 | method not served on this path | `method_not_allowed` (+ `Allow`) |
| 409 | blocked by state | `invalid_transition` (+ `details.state`, the current state; TF-030), `revision_locked`, `project_archived`, `deadline_passed`, `boq_confirmed`, `unit_needs_quantity`, `draft_conflict`, `draft_has_problems` (publishing a draft the engine check refuses; + `details.problems`), `slug_taken`, `already_member`, `last_owner`, `not_ready`, `model_not_ready` |
| 413 | upload or request body too large | `too_large`; `model_too_large` for a model version over the worker's upload limit |
| 429 | rate limit | `rate_limited` (share pages, invitation mail, and any 429 the servlet answers; with `Retry-After` in seconds and `details.retryAfterSeconds`); `auth_throttled` (sign-in, set-password, account-link requests; the same `Retry-After` and `details.retryAfterSeconds`, review B-21) |
| 500/503 | server or engine unavailable | `internal` (logged with the request id), `engine_unavailable` |

## Pagination

Cursor-based: `?cursor=&limit=` → `{ "items": [...], "nextCursor": "opaque" | null }`. Cursors
are opaque strings. Default limit 100, maximum 1000 (lines: up to 20,000 per page, see
`listLines`). Small bounded lists (members, models, versions) return plain arrays.

## Concurrency

- Mutable documents with concurrent editors (preset drafts, offer drafts) return an `ETag`
  and accept `If-Match`. A mismatch gives `409 draft_conflict` with the current version in
  `details`.
- State transitions are idempotent where natural: approving an approved revision returns
  `200` with the current state, not an error.

## Idempotency

`POST` endpoints that create jobs or send emails accept `Idempotency-Key` (UUID). The same key
within 24 h returns the first response. The frontend sets it for generate, export, open
share link, save version; in the pricing module: send offer request, submit offer.
The app reuses a key for the same action asked again within 3 s (a double click, a dropped answer).
An action repeated on purpose once its result is known is another action with its own key: a
Retry of a failed run or parse names the run or job it follows (`apps/app/src/api/idempotency.ts`).

## Long-running work

Endpoints that start work return `202` with a `Job` (or an object that includes it). Follow
the job by SSE (`job.progress`, `job.finished`) or by polling `GET /jobs/{id}` (fallback,
every 2 s with backoff). When a job finishes, its `output` holds public references
(`exportId`, `diffId`, `importReport`...). The subject entity (run, model version, export) is
also updated.

## Server-Sent Events

`GET /api/v1/events`, `text/event-stream`. Format per event:
```text
id: 01HF…
event: job.progress
data: {"jobId":"…","type":"run","subjectType":"run","subjectId":"…","projectId":"…","stage":"rules","pct":60}

```
Events: `job.progress`, `job.finished`, `notification.created`, `entity.changed`,
`boq.line_edited`, `boq.presence` (payloads in `docs/architecture/storage-jobs-realtime.md`; the last
two also as `BoqLineEdited` and `BoqPresence` in the contract). Presence is reported with
`PUT /boqs/{boqId}/presence` (every 20 s while the BoQ is open, ends 45 s after the last call). Reconnect with `Last-Event-ID`.
Heartbeat comments every 25 s. Clients treat events as hints to refetch.
The response carries `Cache-Control: no-cache, no-transform` and `X-Accel-Buffering: no`:
without `no-transform`, compressing proxies (the Next dev rewrite among them) buffer the stream and
events arrive late or never (found in FE-004).

## Files

- Uploads go **directly to storage** with the `UploadInstructions` the API returns (signed
  PUT, or multipart parts over 100 MB), then a `complete` call. Exceptions: small multipart
  form uploads (≤ 20 MB) for code lists and offer imports go to the API.
- Downloads: `302` to a signed URL. The frontend follows the redirect with
  `window.location`/anchor for files, and with `fetch` for `scene.json`/`geometry.glb`.

## Localisation

`Accept-Language` is ignored for data. The API returns codes and params, not translated text
(P07). Emails are rendered server-side in the recipient's `locale` (English and Serbian, `mail/EmailDelivery.java`).

## Rate limits

The limited endpoints (security.md lists them) answer `429` over the limit. Every 429 carries
`Retry-After` (seconds) and `details.retryAfterSeconds`, whether its code is `rate_limited` or
`auth_throttled` (`http/RateLimits.tooMany`, review B-21). No `RateLimit-*` headers.

## Modules

A module's endpoints live in their own OpenAPI file (`openapi-pricing.yaml`) under a path prefix
(`/pricing/`), follow every convention here, and may `$ref` core schemas. Core schemas never ref
a module (P36, `docs/architecture/modules.md`).
