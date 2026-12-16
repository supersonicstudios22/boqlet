# Local setup

The product runs on one machine the same way the pilot does: the Java API with native sign-in,
the Python engine worker, PostgreSQL, S3-compatible object storage and a mail catcher, in Docker.
The app runs on the host with hot reload and passes `/api/v1` through to the API. There is no
other backend: the mock API was removed (P53).

## Requirements

- **Node.js 24** (22 works) for the app and the scripts: CI, the nightlies and the pilot's image run 24 (D313).
- **Python 3.10–3.13** on your PATH (`python3`, or `py` on Windows) for the engine's own tests and
  CLI: `npm install` creates `engine/.venv` (use `IFC_BOQ_PYTHON=/path/to/python npm install` to pick
  one; if Python is missing, npm still installs and prints what to do; `npm run setup:engine` later).
  It installs the pinned versions of `engine/requirements-dev.lock`, and again after a pull that changes a lock
  ([upgrading an engine dependency](workflow.md#upgrading-an-engine-dependency)).
- **Docker with Compose v2** (Docker Desktop on Windows and macOS) for the backend. The images build
  the Java service with Maven and install the engine inside Docker, so Java, Maven and Python are not
  needed on the host to run the product.
- **Java 21 and Maven 3.9** only to build and test `services/api` outside Docker (`mvn verify`).

## Start

The quickest way, one command:

```bash
npm install
npm run local:demo                       # backend + app on :3000 + a demo account, ready to sign in
```

`local:demo` starts the backend (as `local:up`), sets up the account `demo@example.test` with a new
generated password through Java's own `POST /auth/set-password` (from a setup link, or a reset link
when the account exists, so running it again just resets the password), makes it the owner of
"Demo Firm" with the setup wizard finished and the Duplex sample project, starts the app (`next dev`
with `/api/v1` proxied to the API) and prints the sign-in URL, the email and the password. Sign in
with them at http://localhost:3000/sign-in. Ctrl+C stops the app; the backend keeps running
(`npm run local:down` stops it).

| Flag | Effect |
|---|---|
| `--email <email>` | Another account than `demo@example.test` |
| `--password <password>` | A password of your own (15 to 128 characters) instead of a generated one |
| `--no-org` | Only the account: it makes its organisation in onboarding |
| `--port <n>` | The app on another port. The backend allows the app's origin only, so this restarts the API with that origin (`LOCAL_APP_PORT`); run `npm run local:up` again before going back to `dev:app` on 3000 |

For example `npm run local:demo -- --email me@example.test --password "a long password of mine"`.
The app builds into `apps/app/.next-demo`, so a `next build` in `.next` keeps working beside it.

Or step by step:

```bash
npm run dev:app                          # starts the backend (local:up), then the app on :3000
npm run local:user -- you@example.com    # prints a sign-up link; open it, set a password
```

Open the link, choose a password of 15 characters or more, sign in at http://localhost:3000.
A new account makes its organisation in onboarding, empty; "Import a sample project" fetches a public model from
its source (the local stack needs internet for that; `local:demo` imports the bundled Duplex instead).

The first `local:up` builds the images and takes several minutes (Maven and the engine's
dependencies download). Later starts take seconds; they rebuild only what changed.

## Commands

Every npm script, run from the repository root. The most used ones are also in [CLAUDE.md](../../CLAUDE.md);
how to test is in [../testing/README.md](../testing/README.md).

### Run the product

| Command | What it does |
|---|---|
| `npm install` | Installs the workspaces; `postinstall` creates `engine/.venv` and installs the engine (Python 3.10–3.13). Never fails if Python is missing; it prints what to do |
| `npm run dev:app` | `local:up`, then the app (`npm run dev -w @ifc-boq/app`) on http://localhost:3000 with `/api/v1` proxied to the Java API on 8080 |
| `npm run local:up` / `local:down` / `local:reset` | Build and start the backend in Docker (Java, engine worker, PostgreSQL, SeaweedFS, MailHog) and wait until the API is ready / stop, keep the data / stop and delete the data. `local:up` rebuilds the API and engine images from the working tree: run it again after changing `services/api` or `engine` |
| `npm run local:demo` | `local:up`, a demo account and org, the app on :3000; prints the sign-in URL, email and password ([Start](#start)). Ctrl+C stops the app, not the backend |
| `npm run local:user -- <email>` | A one-hour sign-up link (or a password-reset link if the account exists) |
| `npm run local:admin -- <email>` | Make an existing account a platform admin (`/admin`) |
| `npm run local:suites` | The shared contract and scenario suites (`tests/`) against the local stack. `-- --filter permissions,library` runs some files, `-- --suite contract` one suite (`contract`, `scenarios`, `perf`, `modules`). The test-clock scenarios are skipped ([testing](../testing/README.md#how-to-run-each-layer)) |
| `npm run local:check` | End to end through the API on the local stack: sign-up, sign-in, org, project, Duplex upload, parse, BoQ run with its lines |
| `npm run local:status` / `npm run local:logs -- [service]` | Containers and API readiness / follow logs (`api`, `engine`, `db`, `storage`, `mail`) |
| `npm run dev:engine-worker` | A standalone engine worker on 8788 with files in `engine/.cache/blobs` (`ENGINE_WORKER_PORT`, `ENGINE_STORAGE`, `ENGINE_HTTP_CONCURRENCY`, `ENGINE_MAX_MODEL_MB`) |
| `npm run build:app` | Production build of the app |
| `npm run start -w @ifc-boq/app` | Serve a production build of the app (`build:app` first) on port 3000 |

### Check and test

| Command | What it does |
|---|---|
| `npm run test` | `typecheck` + `lint` + `test:app` + `test:engine` |
| `npm run typecheck` | `tsc` in every workspace (app, packages, tests) |
| `npm run lint` | The app's ESLint (includes the no-literal-UI-strings rule, F15) |
| `npm run test:app` | The app's Vitest unit tests |
| `npm run test:engine` | `ruff check` and `mypy` (strict on `engine/ifc_boq`; `engine/pyproject.toml` names the few untyped ifcopenshell and trimesh functions it may call), then pytest in `engine/tests`, including the Duplex acceptance test. With arguments (`-- tests/test_diff.py`, `-- -k name`) only pytest runs, with them |
| `mvn -f services/api/pom.xml verify` | The Java build (Error Prone: its errors and the checks listed in `pom.xml` fail the compile) and its tests (Docker needed); with the `BOQLET_NATIVE_*` variables also the shared suites and the browser smoke ([testing](../testing/README.md#how-to-run-each-layer)) |
| `npm run test:contract` / `npm run test:scenarios` | The shared suites against `API_URL`. They work only inside `NativeWorkerTest` (its test-only routes and seeded sessions); outside it they stop at once and say so (`tests/run.mjs` checks for `BOQLET_JAVA_SUITE_USERS`) |
| `npm run perf -w @ifc-boq/tests` | The shared performance suite (TS-002 API latency); inside `NativeWorkerTest` only, with `BOQLET_API_PERF=1` |
| `npm run e2e:java -w @ifc-boq/app` | The browser smoke (`apps/app/e2e-java`); needs `BOQLET_JAVA_API` and the test-only routes, so `NativeWorkerTest` starts it |
| `npm run bundle:check -w @ifc-boq/app` | Per-route bundle budgets after `build:app` (`--write` resets them with 10 % headroom) |
| `npm run api:lint` | Lint both HTTP contracts |
| `npm run api:gen` / `npm run api:check` | Regenerate the clients' types from the contracts / fail if they are out of date |
| `npm run codegen` | Regenerate the JSON Schemas from `packages/types/src` |
| `bash tests/regression/tools/fetch-samples.sh` | Download the public IFC samples the regression tools use (`--verify` checks them offline) ([testing](../testing/README.md#public-samples-and-the-baseline)) |
| `tests/regression/tools/compare-baseline` | Re-run the samples through the engine and the local stack and diff against `tests/regression/baseline/` ([testing](../testing/README.md#public-samples-and-the-baseline)) |
| `tests/regression/tools/verify-quantities` | Independent quantity checks on the samples ([testing](../testing/README.md#public-samples-and-the-baseline)) |

Which of these a change needs: [workflow.md](workflow.md#which-checks-a-change-needs).

### Engine tools

| Command | What it does |
|---|---|
| `npm run boq -- <file.ifc> [more.ifc] --out boq.xlsx` | Command-line run, no backend. Several files are federated. `--rules`, `--dict`, `--class`, `--decisions`, `--disciplines`, `--json`, `--save-parsed`, `--quiet`; `--out` writes the format its extension names (`.xlsx`, `.csv`, `.pdf`, `.ifc`) or `--format xlsx\|csv\|pdf\|dimsheet\|ifc`; `--help` for all. Exit code 0 complete, 2 needs input (blocking questions), 3 a file the engine refuses (`error (<code>): <file>: <message>` on stderr: `not_ifc`, `truncated_file`, `no_project`, `too_complex`) |
| `npm run corpus -- <folder>` | Run every IFC in a folder; one summary row per file, schema-validated. Use before adding fixtures |
| `npm run catalogue` | Regenerate `docs/testing/ifc-corpus-catalogue.md` from `fixtures/corpus/catalogue.json` |
| `npm run setup:engine` | Install the engine into its venv at the pinned versions (`engine/requirements-dev.lock`; `npm install` does it when a lock changes). Upgrading a pin: [workflow.md](workflow.md#upgrading-an-engine-dependency) |
| `npm run import:uniclass` | Download Uniclass 2015 EF into `presets/classifications/uniclass2015-ef/codelist.json` |
| `npm run i18n:pseudo -w @ifc-boq/app` | Write the pseudo-locale (`apps/app/messages/en-XA`) from the English messages (F15) |
| `npm run ui:add -w @ifc-boq/app -- <name>` | Add a shadcn/ui component (style base-mira); never `npx shadcn add` |

## What runs where

| Service | Address on the host | Notes |
|---|---|---|
| App (host, `next dev`) | http://localhost:3000 | Native sign-in. `/api/v1` is forwarded to `API_PROXY_TARGET`, default http://localhost:8080. |
| `api` (Java) | http://localhost:8080 | `BOQLET_NATIVE_AUTH=true`, cookies without `Secure` (plain HTTP), the app's origin `http://localhost:3000`. Health: `/actuator/health/readiness`. |
| `engine` | not published | The HTTP worker the API calls (`BOQLET_ENGINE_TRANSPORT=http`). |
| `db` (PostgreSQL 16) | `localhost:55432`, user and database `boqlet`, password `boqlet-local` | Flyway creates the schema when the API starts. |
| `storage` (SeaweedFS, S3) | http://localhost:8333 | The browser uploads and downloads here directly with signed URLs; `storage-init` creates the bucket and allows the app's origin (CORS). |
| `mail` (MailHog) | http://localhost:8025 | Every email the API sends: invitations, notifications, sign-up and reset links (P57; sign-up is off until a platform admin opens it in Admin › Settings: `npm run local:admin -- <email>` makes one). |

Everything is in `ops/local/compose.yaml` (project name `boqlet-local`); the helper is
`scripts/local.mjs`. The secrets in it are fixed local-only values. Ports can be moved with
`LOCAL_APP_PORT`, `LOCAL_API_PORT`, `LOCAL_S3_PORT`, `LOCAL_DB_PORT`, `LOCAL_MAIL_UI_PORT`; set the
same values for every `local:*` command and for the app (`API_PROXY_TARGET`, `--port`).

## Working on one part

- **Engine only.** `npm run dev:engine-worker` runs a standalone worker on 8788 with its files in
  `engine/.cache/blobs`; `npm run test:engine` and `npm run boq` need no backend at all.
- **Java with your own build.** Stop the `api` container (`docker compose -f ops/local/compose.yaml
  stop api`) and run the jar against the same services with the variables in the `api` service
  of `ops/local/compose.yaml`, replacing the service names with `localhost` and the published
  ports. The engine is not published; run `npm run dev:engine-worker`: it needs no storage
  settings, since the API sends every job and storage rpc with signed URLs for
  `BOQLET_S3_ENDPOINT` (`http://localhost:8333` here; review D-50).
- **The app against the pilot or another API.** `API_PROXY_TARGET=<api origin> npm run dev -w @ifc-boq/app`.
  Java accepts changes only from its configured app origin (`BOQLET_APP_URL`).

## Environment variables

Every variable the parts read, by component. Where they are read: `apps/app/src/config.ts`,
`apps/app/next.config.ts` and `src/lib/` (app), `services/api/src/main/resources/application.yml` and `@Value`
fields (Java), `engine/ifc_boq/*.py` and `scripts/*.mjs` (engine and setup). The values used locally are in
`ops/local/compose.yaml`, the pilot's in `ops/pilot/compose.yaml`. The local stack sets everything for you; you
need these only to run a part on its own, or to deploy.

### App (`apps/app`)

| Variable | Default | Purpose |
|---|---|---|
| `API_PROXY_TARGET` | `http://localhost:8080` in development | Where `next dev` forwards `/api/v1` (`app/api/v1/[...path]/route.ts`). In production nothing is forwarded unless it is set (on the pilot Traefik routes `/api/v1`) |
| `NEXT_PUBLIC_API_BASE_URL` | `/api/v1` | Base URL of the API client |
| `NEXT_DIST_DIR` | `.next` | Separate build folder (the browser smoke uses `.next-java`) |
| `BOQLET_CSP` | `report-only` in a production build, `enforce` otherwise | The Content-Security-Policy (`apps/app/proxy.ts`, `src/lib/csp.ts`): `enforce`, `report-only` (violations logged as `csp.violation` by `/csp-report`, nothing blocked) or `off`. Read at run time |
| `BOQLET_APP_URL` | `http://localhost:3000` in development, unset in production | The app's public origin (the API's variable of the same name): the landing page's canonical URL, Open Graph image and structured data, robots.txt and sitemap.xml (`src/lib/app-url.ts`). Unset in production, the page names no canonical URL and the sitemap is empty. Read at run time |
| `BOQLET_STORAGE_ORIGIN` | any `https:` origin in production, `http://localhost:*` in development | The object storage origin(s) the policy lets the browser upload to and download from (the API's `BOQLET_S3_PUBLIC_ENDPOINT`); several separated by spaces or commas |
| `MODULE_PRICING` | unset | `1` builds the app with the pricing module (`src/modules/pricing`): its Pricing tab, settings section and messages. Per org it shows only where `GET /me` lists the org under `modules.pricing.orgs` ([modules](../architecture/modules.md)) |
| `BOQLET_API_INTERNAL_URL` | `API_PROXY_TARGET`, else `http://localhost:8080` in development | The API from the web server, for the public site's plans, legal versions and support address (`src/lib/server-api.ts`; 3 s timeout, cached 60–300 s) |
| `BOQLET_COUNTRY_HEADER` | `cf-ipcountry` | The request header with the visitor's two-letter country that the edge sets, for the site's language redirect ([pilot](../operations/pilot.md#the-public-site)); absent, the browser's languages decide |
| `BOQLET_DEMO_SHARE_URL` | unset | A public share link to a sample BoQ: the landing page's "See a sample BoQ" (hidden while unset) |
| `BOQLET_LEGAL_TEXTS` | unset | `live` shows the repository's legal texts on the site; unset, `/terms` and `/privacy` show the admin-published version if any and every legal page says the text is being prepared (not indexed, not in the sitemap). Set it only once the texts are reviewed and every statement in them (hosting, backups, company) is true |
| `BOQLET_LEGAL_*` | unset: `[name not set]` in the text | The legal texts' details (`src/features/site/placeholders.ts`): `COMPANY_NAME`, `COMPANY_ADDRESS`, `COMPANY_REGISTRATION`, `COMPANY_TAX_ID`, `MANAGING_DIRECTOR`, `CONTACT_EMAIL`, `PRIVACY_EMAIL`, `SECURITY_EMAIL`, `PHONE`, `EU_REPRESENTATIVE`, `UK_REPRESENTATIVE`, `HOSTING_PROVIDER`, `HOSTING_LOCATION`, `BACKUP_LOCATION`, `EMAIL_PROVIDER`, `GOVERNING_LAW`, `JURISDICTION`, `EFFECTIVE_DATE`, `LIABILITY_CAP` (an English default); optional ones drop their line |
| `BOQLET_PADDLE_CLIENT_TOKEN`, `BOQLET_PADDLE_ENVIRONMENT` | unset: `/checkout` says payment isn't set up and the CSP allows no Paddle origin | Paddle.js on `/checkout` (`sandbox` or `production`) ([plans](../product/plans-and-limits.md#paddle-payments)) |
| `BOQLET_HUMAN_CHECK`, `BOQLET_HUMAN_CHECK_SITE_KEY`, `BOQLET_HUMAN_CHECK_ENDPOINT` | `off` | The public forms' human check widget: `turnstile` or `friendly-captcha` (the API's provider and site key; `ENDPOINT` `eu` for Friendly Captcha's EU endpoint) |
| `BOQLET_ANALYTICS_SCRIPT_URL`, `BOQLET_ANALYTICS_DOMAIN` | unset: no analytics | A Plausible-compatible, cookieless script on the public site's pages only |
| `BOQLET_READINESS_CHECK`, `BOQLET_READINESS_MAX_MB` | `false`, 50 | The public IFC readiness check page `/{lang}/ifc-check` (the API's flag and limit) |
| `BOQLET_SENTRY_DSN_APP`, `BOQLET_SENTRY_ENVIRONMENT`, `BOQLET_SENTRY_RELEASE`, `BOQLET_SENTRY_SAMPLE_RATE` | unset: off; `production`; unset; 1.0 | The web server's errors to Sentry (`instrumentation.ts`) |

### Java API (`services/api`)

Defaults in brackets; no default means unset.

| Group | Variables |
|---|---|
| Database, server | `BOQLET_JDBC_URL`, `BOQLET_DB_USER`, `BOQLET_DB_PASSWORD` (all three required), `BOQLET_API_PORT` (8080), `BOQLET_FORWARD_HEADERS_STRATEGY` (`none`), `BOQLET_HTTP_COMPRESSION` (`true`: gzip JSON and CSV over 2 KB) |
| Sign-in and sessions | `BOQLET_NATIVE_AUTH` (`false`; `true` for native sign-in, the only sign-in, D209), `BOQLET_APP_URL` (the one allowed Origin; required with native sign-in; also the base of links in mail and shares), `BOQLET_SECURE_COOKIE` (`true`; `false` only over plain HTTP, as locally), `BOQLET_INVITATION_SECRET` (at least 32 bytes, randomly generated; the same value in every API process; signs invitation links and seals SSO client secrets), `BOQLET_PLATFORM_ADMIN_MFA` (`true`: platform admins need two-step sign-in for the console; the local stack sets `false`), `BOQLET_SSO_ALLOW_LOCAL_HTTP` (`false`; `true` only for tests and a local identity provider: the API may then call loopback addresses over http). The legacy `BOQLET_OIDC_*` and `BOQLET_PILOT_EMAILS` are gone and nothing reads them |
| Mail | `BOQLET_SMTP_HOST`, `BOQLET_SMTP_PORT` (587), `BOQLET_SMTP_USERNAME`, `BOQLET_SMTP_PASSWORD`, `BOQLET_SMTP_AUTH` (`true`), `BOQLET_SMTP_STARTTLS` (`true`: STARTTLS enabled and required; the local stack sets port 1025 and `AUTH`, `STARTTLS` `false` for MailHog), `BOQLET_SMTP_FROM`, `BOQLET_SMTP_POLL_MS` (3000: the mail outbox poll), `BOQLET_INVITATIONS_PER_HOUR` (20: invitation and resend mails per org per hour) |
| Object storage | `BOQLET_S3_BUCKET` (the private bucket), `BOQLET_S3_REGION` (`eu-central-1`), `BOQLET_S3_ENDPOINT` (an S3-compatible server; unset: AWS), `BOQLET_S3_PUBLIC_ENDPOINT` (the address browsers use for signed URLs, when it differs from `BOQLET_S3_ENDPOINT`), `BOQLET_S3_WORKER_ENDPOINT` (the address engine workers reach storage at, for the signed URLs each job carries; default `BOQLET_S3_ENDPOINT`), plus `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` (the SDK's default credential chain; only the API holds storage credentials). The bucket's CORS must allow the app's origin to PUT and GET and expose `ETag` (multipart uploads; `ops/pilot/configure-storage.py`). On a versioned bucket the API's storage role must also list and delete object versions and delete markers and abort multipart uploads, or an org purge leaves data behind |
| Engine | `BOQLET_ENGINE_TRANSPORT` (`http`, or `postgres` for the queue), `BOQLET_ENGINE_HTTP_URL` (`http://127.0.0.1:8788`; with `postgres` still used for small synchronous rpcs such as names and workbook templates), `BOQLET_WORKER_TOKEN` (the HTTP worker's shared secret, sent as a bearer token; the worker must have the same value), `BOQLET_ENGINE_HTTP_CONCURRENCY` (1), `BOQLET_ENGINE_JOB_TIMEOUT` (`PT30M`), `BOQLET_ENGINE_MODEL_POOL` and `BOQLET_ENGINE_GENERAL_POOL` (`default`: the queue pools for models, runs, previews and comparisons / Excel and import jobs), `BOQLET_MAX_UPLOAD_MIB` (1024; a plan can set a lower limit) |
| Modules | `BOQLET_MODULES_PRICING_ENABLED` (`false`): the platform switch of the pricing module; per org the plan entitlement `pricingModule` ([modules](../architecture/modules.md)) |
| Billing | `BOQLET_BILLING_PROVIDER` (`stub`: no checkout page, no portal, a chosen plan becomes a request for the platform admin; `paddle`: Paddle Billing), `BOQLET_BILLING_STUB_SECRET` (signs stub webhooks; unset, every webhook is refused); with `paddle`, all required: `BOQLET_PADDLE_API_KEY`, `BOQLET_PADDLE_WEBHOOK_SECRET`, `BOQLET_PADDLE_ENVIRONMENT` (`sandbox` or `production`), `BOQLET_PADDLE_PRICES` (`solo:month=pri_…,solo:year=pri_…,…,project-pass=pri_…`); optional `BOQLET_PADDLE_DISCOUNTS` (`western-balkans=dsc_…`, the discounts an admin may give an org, DEC-437) ([plans](../product/plans-and-limits.md#paddle-payments)) |
| Public forms | `BOQLET_HUMAN_CHECK` (`off`; `turnstile` or `friendly-captcha`), `BOQLET_HUMAN_CHECK_SITE_KEY`, `BOQLET_HUMAN_CHECK_SECRET` (required with a provider), `BOQLET_HUMAN_CHECK_ENDPOINT`; `BOQLET_CONTACT_TO` (where contact form messages go; unset: the support address) |
| Getting-started emails | `BOQLET_ONBOARDING_EMAILS` (`false`), `BOQLET_ONBOARDING_SENDER_NAME`, `BOQLET_ONBOARDING_REPLY_TO`, `BOQLET_ONBOARDING_POLL_MS` (600000); unsubscribe links are signed with `BOQLET_INVITATION_SECRET` |
| Readiness check | `BOQLET_READINESS_CHECK` (`false`), `BOQLET_READINESS_MAX_MB` (50), `BOQLET_READINESS_PER_HOUR` (3 per address), `BOQLET_READINESS_GLOBAL_PER_HOUR` (200), `BOQLET_READINESS_MAX_CONCURRENT` (2), `BOQLET_READINESS_MAX_WAITING` (50), `BOQLET_READINESS_RETENTION` (`PT1H`), `BOQLET_READINESS_POLL_MS` (2000), `BOQLET_READINESS_PURGE_POLL_MS` (60000) ([readiness check](../product/readiness-check.md)) |
| Error tracking and alerts | `BOQLET_SENTRY_DSN` (unset: off), `BOQLET_SENTRY_ENVIRONMENT` (`production`), `BOQLET_SENTRY_RELEASE`, `BOQLET_SENTRY_SAMPLE_RATE` (1.0); `BOQLET_ALERT_WEBHOOK_URL`, `BOQLET_ALERT_EMAIL` (unset: alerts are log lines only), `BOQLET_ALERT_REPEAT_MINUTES` (60) |
| Name lookups | `BOQLET_BSDD_URL` (`https://api.bsdd.buildingsmart.org`), `BOQLET_NAME_SUGGESTER_URL` (the operator's name suggester, `POST` with the name, its field and the term list; unset: no suggester), `BOQLET_NAME_SUGGESTER_TOKEN` (sent as a bearer token, optional). Neither is called until the platform admin allows it in Admin › Settings (off by default, D210) and the org switches it on |
| Observability | `BOQLET_LOG_FORMAT` (unset: text; `ecs` for structured logs), `BOQLET_TRACING_SAMPLING` (1.0), `BOQLET_MANAGEMENT_PORT` (the API port; set one to keep the management endpoints internal), `BOQLET_MANAGEMENT_ENDPOINTS` (`health`; `health,prometheus` for metrics scraping). The OTLP endpoint goes through the standard OpenTelemetry settings |
| Limits and retention | `BOQLET_PUBLIC_SHARE_REQUESTS_PER_MINUTE` (300, per address and API instance), `BOQLET_ORG_PURGE_HOURS` (24: the grace period before a deleted org's data and storage prefix are erased), `BOQLET_RUN_INDEX_DAYS` (30: the line indexes of older superseded runs are dropped after this many days; current, saved and pinned runs keep theirs, and a dropped index can be rebuilt from the run's stored result) |
| Scheduled-task intervals (ms) | `BOQLET_MAINTENANCE_POLL_MS` (900000), `BOQLET_RETENTION_POLL_MS` (3600000), `BOQLET_SAMPLE_POLL_MS` (2000), `BOQLET_ALERT_POLL_MS` (60000), `BOQLET_LIMIT_ALERT_POLL_MS` (3600000), `BOQLET_BILLING_POLL_MS` (3600000: trials and passes), `BOQLET_PADDLE_SYNC_POLL_MS` (21600000: Paddle reconciliation, only with `BOQLET_BILLING_PROVIDER=paddle`), `BOQLET_JOB_METRICS_POLL_MS` (30000), `BOQLET_ORG_EXPORT_POLL_MS` (15000: org data exports picked up, stalled ones re-queued) |

### Engine worker (`engine/ifc_boq`)

| Variable | Purpose |
|---|---|
| `ENGINE_STORAGE` | The worker's own storage, for a job or rpc that carries no signed URLs: `presigned` (none: the local stack and the pilot, whose workers hold no storage credentials and refuse such a job), `file://<folder>` (`npm run dev:engine-worker` defaults to `engine/.cache/blobs`) or `s3://<bucket>` (a standalone worker with its own `AWS_*` credentials). A job the API sends always carries signed URLs when the API has a bucket, and uses them whatever this says |
| `ENGINE_S3_ENDPOINT` | S3 endpoint for `ENGINE_STORAGE=s3://…` |
| `ENGINE_WORKER_PORT` | HTTP worker port (8788) |
| `BOQLET_WORKER_TOKEN` | The HTTP worker's shared secret: when set, `/jobs` and `/rpc` answer `401` without `Authorization: Bearer <token>` (`/health` is open). Unset, the worker accepts every call and logs a warning. The API gets the same value |
| `ENGINE_HTTP_CONCURRENCY`, `ENGINE_MAX_MODEL_MB` | HTTP worker concurrency and model size cap |
| `ENGINE_QUEUE_DSN`, `ENGINE_QUEUE_POOL`, `ENGINE_QUEUE_TYPES`, `ENGINE_QUEUE_CONCURRENCY`, `ENGINE_QUEUE_JOB_TIMEOUT_SECONDS`, `ENGINE_QUEUE_POLL_SECONDS` | The Postgres queue worker (`boqlet-worker --pool <name>`, used on the pilot). Its database role needs only the `queue_*` function grants ([jobs and worker](../architecture/jobs-and-worker.md)) |
| `BOQLET_PARSE_MEMORY_MB` | A parse whose resident memory passes this many MB while building geometry fails as `too_complex`; unset, no limit |
| `BOQLET_KERNEL_THREADS` | The geometry kernel's threads in a parse; unset, 0, negative or not a number: the CPUs the process may use (in a container its CPU quota rounded up, D310), else every CPU. Fewer threads lower a parse's peak memory at the cost of time |
| `ENGINE_LOG_FORMAT` | `json` for structured logs |
| `BOQLET_SENTRY_DSN`, `BOQLET_SENTRY_ENVIRONMENT`, `BOQLET_SENTRY_RELEASE`, `BOQLET_SENTRY_SAMPLE_RATE` | Error tracking to Sentry (`error_tracking.py`), off unless the DSN is set; the worker needs outbound access to it |
| `IFC_BOQ_CACHE`, `IFC_BOQ_PRESETS`, `IFC_BOQ_SCHEMAS`, `IFC_BOQ_USER_PRESETS` | Cache folder, presets, schemas, the user preset folder (read only when set) |
| `IFC_BOQ_STRICT_INVARIANTS` | `1`: a result that breaks an engine invariant raises instead of logging (the engine tests and `compare-baseline` set it) |

### Setup and local stack

| Variable | Purpose |
|---|---|
| `IFC_BOQ_PYTHON` | The Python `npm install` uses for `engine/.venv` |
| `IFC_BOQ_SKIP_ENGINE_SETUP=1` | Skip the engine setup in `npm install` |
| `LOCAL_APP_PORT`, `LOCAL_API_PORT`, `LOCAL_S3_PORT`, `LOCAL_DB_PORT`, `LOCAL_MAIL_UI_PORT` | Move the local stack's ports (3000, 8080, 8333, 55432, 8025); set the same values for every `local:*` command and the app |
| `BOQLET_MODULES_PRICING_ENABLED=true` | Before `npm run local:up`: the local API with the pricing module on (with `MODULE_PRICING=1` for the app) |

The test harness's variables (`BOQLET_NATIVE_*`, `BOQLET_BROWSER_SMOKE`, `BOQLET_API_PERF`, `BOQLET_JAVA_APP`,
`BOQLET_TEST_TIME_FACTOR`, the filters, `API_URL`, `PERF_OUT`) are in
[../testing/README.md](../testing/README.md#how-to-run-each-layer).

## Troubleshooting

- **`local:up` can't bind a port on Windows.** Hyper-V and WinNAT reserve port ranges that move
  between reboots, and the database's 55432 can fall in one. `netsh interface ipv4 show
  excludedportrange protocol=tcp` lists them; move the port with `LOCAL_DB_PORT` (or the others
  above) and set the same value for every `local:*` command.
- **A new Tailwind class renders unstyled in `next dev`.** The dev server's scanner can miss a class
  first used in a changed file under a bracketed route folder (`app/(app)/[org]/…`); restart
  `next dev`. Production builds scan every file.
- **A new or renamed message shows as its raw key (`boqs.dialog.title`) in `next dev`.** The dev
  server can keep serving the message catalogues it loaded at start (`src/i18n/request.ts` imports
  `messages/<locale>/*.json` dynamically) after a file in `apps/app/messages` changes; restart
  `next dev`. Production builds and the tests read the files afresh.

## Tests

`npm run local:check` checks the local stack end to end. The shared contract and scenario suites and
the browser smoke can't run against it: they need the test-only `SuiteSupport` routes and the test
sign-in, which exist only in the Java test sources, so they run inside `mvn verify`
(`NativeWorkerTest`) on Testcontainers. How to run every layer: [../testing/README.md](../testing/README.md).
