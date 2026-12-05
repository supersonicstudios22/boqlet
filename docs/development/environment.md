# Environment variables

Every variable the parts read, by component. Canonical sources: `apps/app/src/config.ts` and
`apps/app/next.config.ts` (app), `services/api/src/main/resources/application.yml` (Java),
`engine/ifc_boq/*.py` and `scripts/*.mjs` (engine), `ops/local/compose.yaml` (the values used
locally) and `ops/pilot/compose.yaml` (the pilot). The local stack sets everything for you; you
need these only to run a part on its own, or to deploy.

## App (`apps/app`)

| Variable | Default | Purpose |
|---|---|---|
| `API_PROXY_TARGET` | `http://localhost:8080` in development | Where `next dev` forwards `/api/v1` (the route handler `app/api/v1/[...path]/route.ts`). In production nothing is forwarded unless it is set (on the pilot Traefik routes `/api/v1`) |
| `NEXT_PUBLIC_API_BASE_URL` | `/api/v1` | Base URL of the API client |
| `NEXT_DIST_DIR` | `.next` | Separate build folder (the browser smoke uses `.next-java`) |
| `BOQLET_CSP` | `report-only` in a production build, `enforce` in development | The Content-Security-Policy (`apps/app/proxy.ts`, `src/lib/csp.ts`): `enforce`, `report-only` (violations logged as `csp.violation` by `/csp-report`, nothing blocked) or `off`. Read at run time |
| `BOQLET_APP_URL` | `http://localhost:3000` in development, unset in production | The app's public origin (the API's variable of the same name): the landing page's canonical URL, Open Graph image and structured data, and the URLs in robots.txt and sitemap.xml (`src/lib/app-url.ts`, review G-045). Unset in production, the page names no canonical URL and the sitemap is empty. Read at run time |
| `BOQLET_STORAGE_ORIGIN` | any `https:` origin in production, `http://localhost:*` in development | The object storage's origin(s) the policy lets the browser upload to and download from (the API's `BOQLET_S3_PUBLIC_ENDPOINT`); several separated by spaces or commas |
| `MODULE_PRICING` | unset | `1` builds the app with the pricing module (`src/modules/pricing`, D-60/D-61): its Pricing tab, settings section and messages. Per org it shows only where `GET /me` lists the org under `modules.pricing.orgs` ([modules](../architecture/modules.md)) |

## Java API (`services/api`)

Full reference with what each does: [services/api/README.md](../../services/api/README.md).

| Group | Variables |
|---|---|
| Database, server | `BOQLET_JDBC_URL`, `BOQLET_DB_USER`, `BOQLET_DB_PASSWORD`, `BOQLET_API_PORT` (8080), `BOQLET_FORWARD_HEADERS_STRATEGY`, `BOQLET_HTTP_COMPRESSION` (`true`: gzip JSON and CSV over 2 KB, review B-18) |
| Sign-in and sessions | `BOQLET_NATIVE_AUTH` (`true` for native sign-in), `BOQLET_SECURE_COOKIE` (`false` only over plain HTTP), `BOQLET_APP_URL` (the one allowed Origin), `BOQLET_INVITATION_SECRET` (≥ 32 bytes) (also seals SSO client secrets, review D-51), `BOQLET_SSO_ALLOW_LOCAL_HTTP` (`true` only for tests and a local identity provider: the API may then call loopback addresses over http). Native sign-in is the only sign-in (D209): the legacy OIDC settings (`BOQLET_OIDC_*`, `BOQLET_PILOT_EMAILS`) are gone and nothing reads them |
| Mail | `BOQLET_SMTP_HOST`, `_PORT` (587), `_USERNAME`, `_PASSWORD`, `_AUTH`, `_STARTTLS`, `_FROM`, `_POLL_MS` |
| Object storage | `BOQLET_S3_BUCKET`, `BOQLET_S3_REGION`, `BOQLET_S3_ENDPOINT`, `BOQLET_S3_PUBLIC_ENDPOINT` (the address browsers use for signed URLs), `BOQLET_S3_WORKER_ENDPOINT` (the address engine workers reach storage at, for the signed URLs each job carries; default `BOQLET_S3_ENDPOINT`, review D-50), plus `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` (the API only) |
| Engine | `BOQLET_ENGINE_TRANSPORT` (`http` default, or `postgres` for the queue), `BOQLET_ENGINE_HTTP_URL`, `BOQLET_WORKER_TOKEN` (the HTTP worker's shared secret, sent as a bearer token; the worker must have the same value), `BOQLET_ENGINE_HTTP_CONCURRENCY`, `BOQLET_ENGINE_JOB_TIMEOUT`, `BOQLET_ENGINE_MODEL_POOL`, `BOQLET_ENGINE_GENERAL_POOL`, `BOQLET_MAX_UPLOAD_MIB` |
| Billing (review D-15) | `BOQLET_BILLING_PROVIDER` (`stub`, the only one: no checkout page, no portal; a chosen plan becomes a request for the platform admin), `BOQLET_BILLING_STUB_SECRET` (signs stub webhooks; unset, every webhook is refused) |
| Name lookups (reviews D-06b, D-07, E-29) | `BOQLET_BSDD_URL` (the bSDD API's base, default `https://api.bsdd.buildingsmart.org`), `BOQLET_NAME_SUGGESTER_URL` (the operator's name suggester, `POST` with the name, its field and the term list; unset: no suggester, `unconfigured`), `BOQLET_NAME_SUGGESTER_TOKEN` (sent as a bearer token, optional). Neither is called until the platform admin allows it in Admin → Settings (`bsddLookupAllowed`, `nameSuggestionsAllowed`, off by default, D210) and the org switches it on |
| Observability | `BOQLET_LOG_FORMAT`, `BOQLET_TRACING_SAMPLING`, `BOQLET_MANAGEMENT_PORT`, `BOQLET_MANAGEMENT_ENDPOINTS` (OTLP endpoint through the standard OpenTelemetry settings) |
| Limits and retention | `BOQLET_PUBLIC_SHARE_REQUESTS_PER_MINUTE` (300), `BOQLET_ORG_PURGE_HOURS` (24), `BOQLET_RUN_INDEX_DAYS` |
| Scheduled-task intervals | `BOQLET_MAINTENANCE_POLL_MS`, `BOQLET_RETENTION_POLL_MS`, `BOQLET_SAMPLE_POLL_MS`, `BOQLET_ALERT_POLL_MS`, `BOQLET_LIMIT_ALERT_POLL_MS`, `BOQLET_BILLING_POLL_MS` (trials and passes, hourly), `BOQLET_JOB_METRICS_POLL_MS`, `BOQLET_ORG_EXPORT_POLL_MS` (org data exports picked up and stalled ones re-queued, 15 s, review D-48) |

## Engine worker (`engine/ifc_boq`)

| Variable | Purpose |
|---|---|
| `ENGINE_STORAGE` | The worker's own storage, for a job or rpc that carries no signed URLs: `presigned` (none: the local stack and the pilot, whose workers hold no storage credentials and refuse such a job, review D-50), `file://<folder>` (`npm run dev:engine-worker` defaults to `engine/.cache/blobs`) or `s3://<bucket>` (a standalone worker with its own `AWS_*` credentials). A job the API sends always carries signed URLs when the API has a bucket, and uses them whatever this says |
| `ENGINE_S3_ENDPOINT` | S3 endpoint for `ENGINE_STORAGE=s3://…` (with the `AWS_*` credentials) |
| `ENGINE_WORKER_PORT` | HTTP worker port (8788) |
| `BOQLET_WORKER_TOKEN` | The HTTP worker's shared secret: when set, `/jobs` and `/rpc` answer `401` without `Authorization: Bearer <token>` (constant-time compare; `/health` is open). Unset, the worker accepts every call and logs a warning (`npm run dev:engine-worker`). The API gets the same value (review A-36) |
| `ENGINE_HTTP_CONCURRENCY`, `ENGINE_MAX_MODEL_MB` | HTTP worker concurrency and model size cap |
| `ENGINE_QUEUE_DSN`, `ENGINE_QUEUE_POOL`, `ENGINE_QUEUE_TYPES`, `ENGINE_QUEUE_CONCURRENCY`, `ENGINE_QUEUE_JOB_TIMEOUT_SECONDS`, `ENGINE_QUEUE_POLL_SECONDS` | The Postgres queue worker (`boqlet-worker`, used on the pilot) |
| `BOQLET_PARSE_MEMORY_MB` | The engine: a parse whose resident memory passes this many MB while building geometry fails as `too_complex` (review B-22); unset, no limit |
| `BOQLET_KERNEL_THREADS` | The engine: the geometry kernel's threads in a parse (review E-20); unset, 0, negative or not a number: the CPUs the process may use, which in a container is its CPU quota rounded up (`cpus: 2` gives 2; G-106, D310), else every CPU; more than that: that. Fewer threads lower a parse's peak memory at the cost of time (`docs/architecture/nfr.md`) |
| `ENGINE_LOG_FORMAT` | `json` for structured logs |
| `IFC_BOQ_CACHE`, `IFC_BOQ_PRESETS`, `IFC_BOQ_SCHEMAS`, `IFC_BOQ_USER_PRESETS` | Cache folder, presets, schemas, the user preset folder (read only when set: `presets/user/` is no longer read by default, review A-31) |

## Setup and local stack

| Variable | Purpose |
|---|---|
| `IFC_BOQ_PYTHON` | The Python `npm install` uses for `engine/.venv` |
| `IFC_BOQ_SKIP_ENGINE_SETUP=1` | Skip the engine setup in `npm install` |
| `LOCAL_APP_PORT`, `LOCAL_API_PORT`, `LOCAL_S3_PORT`, `LOCAL_DB_PORT`, `LOCAL_MAIL_UI_PORT` | Move the local stack's ports (3000, 8080, 8333, 55432, 8025); set the same values for every `local:*` command and the app |

## Test harness

The variables that switch on the shared suites, the browser smoke and the performance suite inside
`mvn verify` (`BOQLET_NATIVE_WORKER_PYTHON`, `BOQLET_NATIVE_NODE`, `BOQLET_NATIVE_SCENARIOS`,
`BOQLET_BROWSER_SMOKE`, `BOQLET_NATIVE_QUEUE_TEST`, `BOQLET_NATIVE_RESILIENCE`, `BOQLET_API_PERF`, the filters, `BOQLET_JAVA_APP`
(the harness's app origin, `http://localhost:3100` unless set: a second harness in another checkout sets another port), `API_URL`,
`PERF_OUT`) are listed in [../testing/README.md](../testing/README.md#how-to-run-each-layer).
