# The pilot: operations runbook

booqlet.com is the one deployed environment (P51): production since v1.0.0 and still counted as
development (an invite-only pilot). This page is how it is built, configured, deployed and operated.
Security design behind it: [security](../architecture/security.md); the worker and jobs:
[jobs and worker](../architecture/jobs-and-worker.md). Everything runs as containers on any provider with
containers, Postgres and S3-compatible storage (P09); the pilot is one Contabo host.

## Topology

The host (eight shared vCPUs, 24 GB RAM, 450 GB disk) is shared with another application, Narudzbe.
The only shared container is the edge proxy (Traefik), which terminates TLS. The `boqlet-pilot` Compose
project ([ops/pilot/compose.yaml](../../ops/pilot/compose.yaml)) has its own database, backend and outbound
networks and an internal `boqlet-pilot-ingress` bridge to the edge; no boqlet container publishes a host
port or joins a Narudzbe network. Boqlet data sits in its own Postgres and SeaweedFS volumes.

| Service | Image / command | Pilot limits | Notes |
|---|---|---|---|
| `db` | `postgres:16-alpine` | 1 GB | A container, not a managed database. `init-db.sh` creates the roles; the API owns the `boqlet` database; the queue login `boqlet_queue` may execute only the three queue functions (`queue-grants.sql`) |
| `storage` | SeaweedFS (`chrislusf/seaweedfs`, S3 API) | 1 GB | Bucket `boqlet-pilot`; browsers upload and download through signed URLs at `files.booqlet.com` |
| `storage-config` | the engine image, `configure-storage.py` | one-off | Profile `setup`, not started by `up`: sets the bucket's CORS and checks it is private. The only container besides `api` and `storage` that holds the storage key |
| `boqlet-web` | Next.js (`apps/app`, standalone; `ops/pilot/web.Dockerfile`) | 768 MB | Stateless; no business logic |
| `api` | Java (`services/api/Dockerfile`; CI builds it from its Maven cache, DEC-411) | 2 CPU, 1.5 GB | Stateless; native sign-in; `BOQLET_ENGINE_TRANSPORT=postgres`; runs the scheduled tasks itself (advisory locks, no separate scheduler); runs Flyway at start |
| `engine` | `ops/pilot/engine.Dockerfile`, HTTP worker (`uvicorn ifc_boq.worker_http:app`) | `ENGINE_HTTP_CPUS` 1, `ENGINE_HTTP_MEMORY` 1.5 GB | Internal only: rpc (`/rpc/{op}`) and the share page's synchronous Excel |
| `queue` | the engine image, `boqlet-worker` | `ENGINE_QUEUE_CPUS` 2, `ENGINE_QUEUE_MEMORY` 4 GB | Claims every job type from Postgres as `boqlet_queue`; not serverless (D61); scale by adding workers per pool |
| `queue-interactive` | as `queue`, `ENGINE_QUEUE_TYPES=run,preview` | `ENGINE_INTERACTIVE_CPUS` 1, `ENGINE_INTERACTIVE_MEMORY` 2 GB | Runs and previews only (P54, Q61), so a run never waits behind a parse |
| ingress | Traefik, the shared edge (outside the project; routes in `traefik-routes.json`) | | TLS and routing |
| Email | SMTP through the API's outbox (`BOQLET_SMTP_*`) | | The provider and its credentials are the operator's |
| Billing | none | | Manual billing for pilots (D7); the webhook answers `400 unsupported_provider` |

The engine containers hold **no storage key** (D191): the API sends every job and storage rpc with URLs
signed for exactly the objects it reads and writes, for `BOQLET_S3_ENDPOINT` `http://storage:8333`
([storage: signed URLs](../architecture/jobs-and-worker.md#storage-signed-urls)).

The local stack (`ops/local/compose.yaml`: `db`, `storage`, `storage-init`, `mail` (MailHog), `engine`,
`api`) is the development twin: [local setup](../development/local-setup.md).

## Configuration

Every variable, with its default: [local setup, "Environment variables"](../development/local-setup.md#environment-variables);
the Java service's are explained in [services/api/README.md](../../services/api/README.md). On the pilot,
Compose reads `/srv/boqlet/state/pilot.env` (mode 0600 in a root-only directory: per-project credentials and
settings; keep it out of archives, shell output and support logs) and maps its keys to each service.
[`ops/pilot/pilot.env.example`](../../ops/pilot/pilot.env.example) lists every key it may hold, which are
generated, and what to gather for each optional feature.

| Service | Main variables |
|---|---|
| `boqlet-web` | `BOQLET_CSP` (from `WEB_CSP`), `BOQLET_STORAGE_ORIGIN` (the Content-Security-Policy, D101); `BOQLET_APP_URL` (canonical URL, Open Graph image, robots.txt and sitemap); `BOQLET_PADDLE_CLIENT_TOKEN`, `BOQLET_PADDLE_ENVIRONMENT` (from `PADDLE_CLIENT_TOKEN`, `PADDLE_ENVIRONMENT`: Paddle.js on `/checkout`); `BOQLET_SENTRY_DSN_APP` (from `SENTRY_DSN_APP`) and the shared `BOQLET_SENTRY_*` ([error tracking](#error-tracking-alert-destination-and-uptime)); optional, off unless set: `BOQLET_HUMAN_CHECK`, `BOQLET_HUMAN_CHECK_SITE_KEY`, `BOQLET_HUMAN_CHECK_ENDPOINT` (from `HUMAN_CHECK`, `HUMAN_CHECK_SITE_KEY`, `HUMAN_CHECK_ENDPOINT`) and `BOQLET_ANALYTICS_SCRIPT_URL`, `BOQLET_ANALYTICS_DOMAIN` (from `ANALYTICS_SCRIPT_URL`, `ANALYTICS_DOMAIN`; [security](../architecture/security.md#human-check)); `BOQLET_API_INTERNAL_URL` (the API from the web server, for the public site's plans, legal versions and support address); `BOQLET_COUNTRY_HEADER` (from `WEB_COUNTRY_HEADER`), `BOQLET_DEMO_SHARE_URL` (from `WEB_DEMO_SHARE_URL`) and `BOQLET_LEGAL_*` (from `LEGAL_*`; `BOQLET_LEGAL_TEXTS=live` shows the repository's legal texts, set only after review): the public site, see [The public site](#the-public-site); `BOQLET_READINESS_CHECK`, `BOQLET_READINESS_MAX_MB` (from `READINESS_CHECK`, `READINESS_MAX_MB`: the public IFC check's page, [readiness check](../product/readiness-check.md)). In development `API_PROXY_TARGET` (where the app forwards `/api/v1`); `NEXT_PUBLIC_API_BASE_URL` (default `/api/v1`) |
| `api` | `BOQLET_JDBC_URL`, `BOQLET_DB_USER`, `BOQLET_DB_PASSWORD`; `BOQLET_NATIVE_AUTH`, `BOQLET_APP_URL`, `BOQLET_INVITATION_SECRET`; `BOQLET_S3_*` and `AWS_*`; `BOQLET_ENGINE_TRANSPORT`, `BOQLET_ENGINE_HTTP_URL`, `BOQLET_ENGINE_MODEL_POOL`, `BOQLET_ENGINE_GENERAL_POOL`, `BOQLET_ENGINE_JOB_TIMEOUT`, `BOQLET_WORKER_TOKEN`; `BOQLET_SMTP_*` (from `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM`); `BOQLET_MAX_UPLOAD_MIB`; `BOQLET_LOG_FORMAT`, `BOQLET_MANAGEMENT_ENDPOINTS`; billing `BOQLET_BILLING_PROVIDER` and `BOQLET_PADDLE_*` (from `BILLING_PROVIDER`, `PADDLE_API_KEY`, `PADDLE_WEBHOOK_SECRET`, `PADDLE_ENVIRONMENT`, `PADDLE_PRICES`, `PADDLE_DISCOUNTS`; [Paddle](../product/plans-and-limits.md#paddle-payments)); `BOQLET_ALERT_WEBHOOK_URL`, `BOQLET_ALERT_EMAIL`, `BOQLET_ALERT_REPEAT_MINUTES` (from `ALERT_*`); `BOQLET_SENTRY_DSN` (from `SENTRY_DSN_API`) and the shared `BOQLET_SENTRY_*`; optional: `BOQLET_HUMAN_CHECK`, `BOQLET_HUMAN_CHECK_SITE_KEY`, `BOQLET_HUMAN_CHECK_SECRET`, `BOQLET_HUMAN_CHECK_ENDPOINT` (from `HUMAN_CHECK*`), `BOQLET_CONTACT_TO` (from `CONTACT_TO`); `BOQLET_ONBOARDING_EMAILS`, `BOQLET_ONBOARDING_SENDER_NAME`, `BOQLET_ONBOARDING_REPLY_TO` (from `ONBOARDING_*`: getting-started emails); `BOQLET_READINESS_CHECK`, `BOQLET_READINESS_MAX_MB`, `BOQLET_READINESS_PER_HOUR`, `BOQLET_READINESS_MAX_CONCURRENT` (from `READINESS_*`) |
| `engine` | `ENGINE_STORAGE=presigned`, `ENGINE_MAX_MODEL_MB`, `BOQLET_WORKER_TOKEN`, `BOQLET_PARSE_MEMORY_MB` |
| `queue`, `queue-interactive` | `ENGINE_QUEUE_DSN`, `ENGINE_QUEUE_POOL`, `ENGINE_QUEUE_TYPES`, `ENGINE_QUEUE_CONCURRENCY`, `ENGINE_QUEUE_JOB_TIMEOUT_SECONDS`, `ENGINE_LOG_FORMAT`, `BOQLET_PARSE_MEMORY_MB`, `BOQLET_KERNEL_THREADS`; `BOQLET_SENTRY_DSN` (from `SENTRY_DSN_ENGINE`, also on `engine`) and the shared `BOQLET_SENTRY_*` |

`BOQLET_ENGINE_JOB_TIMEOUT` (the API) must not be shorter than `ENGINE_QUEUE_JOB_TIMEOUT_SECONDS` (the
workers), because the URLs are signed for the API's limit; both come from `ENGINE_QUEUE_JOB_TIMEOUT_SECONDS`
in `compose.yaml`.

## The public site

booqlet.com/{lang} (`en`, `de`, `sr`, `hr`, `it`, `es`, `fr`) is the public site: landing page, pricing, blog,
contact and the legal texts, rendered by `boqlet-web` from `apps/app/content/` and the message catalogues. `/`,
`/pricing`, `/blog`, `/contact`, `/terms` and `/privacy` redirect (307) to the visitor's language: the switcher's
cookie `boqlet-site-locale` (one year, set only when the visitor picks a language), else the visitor's **country**
from a request header, else the browser's `Accept-Language`, else English; crawlers always get English. The country
is read from the request and never stored or logged.

- **Country header.** `BOQLET_COUNTRY_HEADER` (pilot: `WEB_COUNTRY_HEADER`, default `cf-ipcountry`, Cloudflare's).
  The pilot's edge is Traefik straight from DNS, which sends no country, so detection falls back to
  `Accept-Language` until the operator puts a CDN in front (Cloudflare adds `CF-IPCountry`) or a GeoIP middleware
  on the `boqlet-web` router that sets a two-letter ISO country header, and names it here. The edge must
  overwrite, never pass through, a client's own header of that name.
- **Legal details.** The legal texts' placeholders (`{{companyName}}` and the rest,
  `apps/app/src/features/site/placeholders.ts`) come from `LEGAL_*` in `pilot.env` (`LEGAL_COMPANY_NAME` →
  `BOQLET_LEGAL_COMPANY_NAME`, …; the list is in `compose.yaml`). An unset required value shows as
  `[name not set]` on the page; an optional one (`{{phone?}}`) drops its line. Then publish the terms and the
  privacy notice in the admin console with "Insert the default text", so the version people accept is the text
  the site shows.
- **Legal texts go live by a switch.** The repository's texts are drafts that state EU hosting, hourly off-host
  encrypted backups and restore tests. The site shows them only with `LEGAL_TEXTS=live` (`BOQLET_LEGAL_TEXTS`); until
  then `/terms` and `/privacy` show the admin-published version, if any, and every legal page says the text is being
  prepared (not indexed, not in the sitemap). Switch it on after a lawyer's review and once every statement in them
  is true (backups installed with the off-host copy, hosting as stated).
- **Sample BoQ.** `WEB_DEMO_SHARE_URL`: a public share link (`https://…` or `/s/…`) for the landing page's
  "See a sample BoQ"; unset hides the button.

## Environments and migrations

Two: `local` (a developer machine, `ops/local`) and the pilot (`ops/pilot`), P51. There is no staging;
where older text says "staging", read the pilot or the local stack. Flyway migrations run when the API
starts, before it takes traffic.

**Expand and contract.** A deploy that fails verification is rolled back automatically to the previous
image set, on a database the new API has already migrated. So every schema change must work with the
previous app image: add first, use, remove in a later release. Flyway in an older API ignores newer
versioned migrations; for the repeatable one (`R__Sync_system_presets`, D81) every image since review WP-B3
has `spring.flyway.ignore-migration-patterns: "*:future,repeatable:missing"` (`application.yml`), and
`compose.yaml` passes the same as `SPRING_FLYWAY_IGNOREMIGRATIONPATTERNS` for older images. Every release a
rollback can reach has the setting.

## Routing

| Host | Handler |
|---|---|
| `booqlet.com` | `boqlet-web`; Traefik routes `/api/v1` to `api`, so cookies stay same-origin. The edge exposes nothing else of the API (`/actuator` stays internal) |
| `files.booqlet.com` | SeaweedFS, path-style signed GET and PUT for `boqlet-pilot`, plus CORS preflight; CORS allows PUT/GET from the app origin only (`configure-storage.py`) |
| `auth.booqlet.com` | Not routed (the Keycloak rollback was removed, D209); its DNS record goes by the operator checklist |

## Accounts and sign-in

- **Native sign-in** (P50). People enter email and password on booqlet.com; the API verifies Argon2id
  hashes and issues an opaque Secure, HttpOnly session cookie. State-changing requests must come from the
  exact boqlet origin. One active session per person; a takeover asks for confirmation. Architecture:
  [security, "Authentication"](../architecture/security.md#authentication).
- **Invitees** open their organisation invitation and choose "Set up your invited account": the email
  comes from the invitation, they set a password, then accept the membership. Once signed in anyone may
  create a separate organisation ([F01](../product/features-accounts-and-admin.md#f01-accounts-organisations-members)).
- **Public sign-up and self-service reset** (P57). A platform admin opens or closes public sign-up in the
  admin console (Settings, with a reason; audited). While open, anyone can ask for a sign-up link at
  `/sign-up`; anyone with an account can reset their password from "Forgot your password?", open or not.
  Both email their link, so SMTP and `BOQLET_INVITATION_SECRET` (at least 32 bytes) must be set; without the
  secret both answer `503 link_unavailable`. Check the default plan's limits (Admin › Plans) before opening
  sign-up: every new person's first org starts on it.
- **Setup links by hand** (the first owner, an assisted reset). Verify the address independently, then on
  the host run `bash issue-setup-link.sh EMAIL setup` (a new account) or `bash issue-setup-link.sh EMAIL
  reset` (an existing one) from `/srv/boqlet/current/ops/pilot`. It prints a bearer link valid for one hour;
  share it only through the recipient's verified private channel. The database keeps a hash; setting the
  password consumes it; a reset ends the account's sessions. It never grants platform admin.
- **Platform admins** are set in the database (`users.platform_role = 'admin'`) and need two-step sign-in
  (an authenticator app) for the admin console: `BOQLET_PLATFORM_ADMIN_MFA` is on unless set to `false`
  (only the local stack and the Java suite turn it off; never the pilot). An org may require two-step
  sign-in of its members (Settings › General); until a member turns it on, every call but account,
  sign-in and sessions answers `403 mfa_required_by_org`.
- **Lost authenticator and recovery codes.** After checking who is asking (a call back on a number the org
  has on file, never on an email alone), remove the second factor and write the reason in the support log;
  the person turns it on again after signing in:
  `DELETE FROM user_mfa WHERE user_id = (SELECT id FROM users WHERE lower(email) = lower('person@example.com'));`
- **Enterprise SSO and SCIM** (review D-51). An org owner sets it up in the app (Settings › Sign-in):
  verifies an email domain with a DNS TXT record, enters the identity provider's issuer, client ID and
  secret (the provider registers redirect URI `https://booqlet.com/sso/callback`, scopes
  `openid email profile`), turns SSO on, and may create a SCIM token (base URL
  `https://booqlet.com/api/v1/scim/v2`). Nothing is configured per org on the server. The server needs
  `BOQLET_NATIVE_AUTH=true`, `BOQLET_APP_URL` (the redirect and SCIM URLs are built from it),
  `BOQLET_INVITATION_SECRET` (it also seals client secrets; rotating it means owners enter them again,
  `409 sso_secret_unreadable` until then), outbound https from `api` to the providers, and DNS for TXT
  lookups. Never set `BOQLET_SSO_ALLOW_LOCAL_HTTP` on the pilot (tests and a local provider only). If an
  org enforces SSO and its provider breaks, an owner outside the domain turns enforcement off, or the
  operator does: `UPDATE org_sso_connections SET enforced = false WHERE org_id = '<org>'`.
- **No Keycloak rollback** (D209). The `identity` service, its realm file, the `auth.booqlet.com` route
  and the app's Keycloak adapter are gone, and Java reads no `BOQLET_OIDC_*` or `BOQLET_PILOT_EMAILS`
  (a leftover `PILOT_EMAILS=` in `pilot.env` is harmless). What is left on the host goes by the operator
  checklist.
- **Locally**: `npm run local:user -- <email>` prints a one-hour setup (or reset) link and
  `npm run local:admin -- <email>` makes an account a platform admin.

## Test accounts

Four persistent accounts in the organisation **Boqlet Pilot Test** (`pilot-test`), sharing the sample
project **Pilot Test Duplex**, or after a reset an empty org as a new firm starts (below). Sign in at [booqlet.com/sign-in](https://booqlet.com/sign-in).

| Email | Org role | Project role |
|---|---|---|
| `owner@test.booqlet.invalid` | Owner | Lead |
| `estimator@test.booqlet.invalid` | Member | Estimator |
| `approver@test.booqlet.invalid` | Member | Approver |
| `viewer@test.booqlet.invalid` | Member | Viewer |

- Each has its own random password. The passwords and the project link live only on the host, in
  `/srv/boqlet/state/test-users.json` (mode 0600), handed to testers through the operator's private
  channel. The `.invalid` addresses receive no email, so a reset is operator-assisted.
- `python3 ops/pilot/seed-test-users.py` on the host creates them: passwords through the native sign-in
  API, the org and the sample through the product API, the memberships in Postgres, the project roles
  through the API. The org's setup is marked complete so the owner lands on the project. Only this org gets
  overrides (four seats, the approval workflow); no platform admin is created.
- The seed is idempotent: it keeps the passwords, the org, the project and the work in it, so run it again
  to check the setup or finish an interrupted seed. It signs each account in and out while checking
  access, so never run it during a test session. It is explicit data setup, not part of app start or
  deploys; on a fresh host run it after the API is ready and keep the credentials file with the database.
- **Back to a new firm's starter view**: `python3 ops/pilot/seed-test-users.py --reset` deletes the org
  through the API (the owner's own delete), backdates the deletion so the API's maintenance purges it on
  its next pass (every 15 minutes; the script waits up to 45), clears the four accounts' own state
  (preferences and the first-run guide, notification settings, notifications, dismissed announcements)
  and seeds the org again with no projects and setup not started. Passwords, seats and the approval
  override stay. Later plain runs keep it empty; `--sample` goes back to the shared Pilot Test Duplex
  with setup marked done. The members' `org_deleted` emails go to the `.invalid` addresses.

## Deploys from main

Every green push to `main` deploys; there is no manual release step.

- **CI** ([.github/workflows/ci.yml](../../.github/workflows/ci.yml), [CI](../testing/README.md#ci)) runs
  for pushes and pull requests. Its `deploy` job runs only for a push to `main`, after every other job
  passes (`api`, `contract`, `typecheck`, `engine`, `workbooks`, `audit`, `local`, `rollback`,
  `core-only`). It builds `boqlet-web`, `boqlet-api` and `boqlet-engine` tagged with the full commit SHA,
  skips the deploy if a newer push has superseded it, and streams the image archive over SSH to the host.
  `nightly.yml` runs the performance and pricing-module suites and deploys nothing.
- **GitHub environment `boqlet-pilot`**, restricted to `main`, serialises deploys. It holds the secret
  `BOQLET_DEPLOY_KEY` (a dedicated deploy SSH key) and the variables `BOQLET_KNOWN_HOSTS` (the verified
  host-key line) and `BOQLET_DEPLOY_TARGET` (SSH login and host).
- **The receiver.** [deploy-release.sh](../../ops/pilot/deploy-release.sh) is installed root-owned as
  `/usr/local/sbin/boqlet-deploy-release`, and the deploy key's public half is authorised only with
  `restrict,command="/usr/local/sbin/boqlet-deploy-release"`; the operator's own key stays separate. It
  takes a lock, accepts at most 3 GiB and exactly the three expected image tags, recreates `api`,
  `boqlet-web`, `engine`, `queue` and `queue-interactive` with the trusted root-owned Compose file under
  `/srv/boqlet/current/ops/pilot`, and verifies (`check-private.sh`, then `check-public-edge.py`). On
  success it records the revision as `PILOT_RELEASE` in `pilot.env`; on failure it restores the previous
  images. For a manual promotion of images already loaded: `deploy-release.sh --local FULL_SHA`.
- **What a deploy doesn't change:** Compose, Traefik, DNS, secrets and the persistent services (`db`,
  `storage`). A change to `compose.yaml` reaches the host only when the operator points
  `/srv/boqlet/current` at a release that has it (and installs its `deploy-release.sh`), then recreates the
  affected services.
- A stalled deploy job (cancelled after 35 minutes in "Deploy the image set") leaves the pilot on the
  previous release; rerun the failed job once.

## Operator commands

From `/srv/boqlet/current/ops/pilot`; every Compose command takes `--env-file /srv/boqlet/state/pilot.env`.

```sh
docker compose --env-file /srv/boqlet/state/pilot.env ps
sh check-private.sh          # readiness, queue grants, worker limits, no shared aliases on the edge networks
python3 check-public-edge.py # both sites' front pages and APIs, boqlet's sign-in endpoint
bash verify-live.sh          # synthetic account: setup link, sign-in, signed upload, parse, BoQ (check-live.py); cleans up
```

**Pilot acceptance walk** (after a release, in a verification window, synthetic accounts only): run
`verify-live.sh`; then, with a synthetic account, sign in, upload and parse a model, generate a BoQ, answer a
question, export the Excel and open a share link. Clean up the synthetic accounts and data as `verify-live.sh`
does; never touch other accounts. No load or destructive tests on the pilot (P51).

A fresh host: `sh prepare-state.sh RELEASE` writes the state and keys; create the network
(`docker network create --internal boqlet-pilot-ingress`); start `db storage boqlet-web api engine` and wait
for the API to be ready (Flyway); then grant the queue and start it:

```sh
docker exec -i boqlet-pilot-db-1 psql -v ON_ERROR_STOP=1 -U boqlet_admin -d boqlet < queue-grants.sql
docker compose --env-file /srv/boqlet/state/pilot.env run --rm storage-config
docker compose --env-file /srv/boqlet/state/pilot.env up -d queue queue-interactive
sh check-private.sh
```

Infrastructure images are pinned by digest in [images.lock](../../ops/pilot/images.lock). Never use
`docker compose down -v`: it deletes the volumes.

## Worker capacity

| Setting (`pilot.env`) | Value |
|---|---|
| `ENGINE_QUEUE_CONCURRENCY` | 1 job slot |
| `ENGINE_QUEUE_CPUS`, `ENGINE_QUEUE_MEMORY` | 2 CPUs, 4 GiB |
| `ENGINE_QUEUE_KERNEL_THREADS` | 1 (`BOQLET_KERNEL_THREADS`: under a 2-CPU quota more threads parse no faster and use twice the CPU, D310) |
| `ENGINE_QUEUE_POOL`, `ENGINE_QUEUE_JOB_TIMEOUT_SECONDS` | `default`, 1,800 s |
| `ENGINE_INTERACTIVE_CONCURRENCY`, `_CPUS`, `_MEMORY` | 1 slot, 1 CPU, 2 GiB (`queue-interactive`) |
| `ENGINE_HTTP_CONCURRENCY`, `_CPUS`, `_MEMORY` | 1, 1 CPU, 1.5 GiB |
| `MAX_UPLOAD_MIB` | 512 MiB |
| `ENGINE_QUEUE_PARSE_MEMORY_MB`, `ENGINE_INTERACTIVE_PARSE_MEMORY_MB`, `ENGINE_HTTP_PARSE_MEMORY_MB` | 3,400, 1,700, 1,300 MB (`BOQLET_PARSE_MEMORY_MB`: a parse past it fails as `too_complex` instead of the container being killed; kept below each `mem_limit` because the geometry kernel peaks inside a shape) |

- `queue-interactive` claims only `run` and `preview` from the same pool; `queue` still takes every type.
  A run reads the parsed model, not the IFC, so 2 GiB is an assumption to check against real pilot models.
- **Budget:** memory limits add up to about 11.75 GiB (db 1, storage 1, web 0.75, API 1.5, engine 1.5,
  queue 4, queue-interactive 2) of the 24 GB shared with Narudzbe; boqlet keeps within 12 GiB
  (`engine/tests/test_pilot_capacity.py` checks `compose.yaml`). CPU limits add up to 6 of 8 vCPUs.
- Apply slot, CPU or memory changes on a drained queue:
  `docker compose --env-file /srv/boqlet/state/pilot.env up -d --no-deps queue` (and `queue-interactive`).
  Keep pool, timeout and maximum upload in sync between the API and the engine services. Check queue wait,
  job duration, peak memory and host headroom with real pilot models before adding parallelism.
- The proxy has a 60 s read and 120 s write timeout. Uploads are one PUT up to 100 MiB and 16 MiB parts
  above that; check slow connections with real models before promising transfer times.

## Worker token

The HTTP worker (`engine`) refuses `/jobs` and `/rpc` without the API's bearer token once it has one
(D98). Both read `WORKER_TOKEN` from `pilot.env` (`api` and `engine` as `BOQLET_WORKER_TOKEN`); with it
empty both run without it (the network boundary only). **The API and the engine must get it together**, or
every rpc (names, preset checks, code lists, the share page's Excel) answers `503 engine_unavailable`:

1. Point `/srv/boqlet/current` at a release whose `compose.yaml` passes `WORKER_TOKEN`.
2. As root: `printf 'WORKER_TOKEN=%s\n' "$(openssl rand -hex 32)" >> /srv/boqlet/state/pilot.env`.
3. `docker compose --env-file /srv/boqlet/state/pilot.env up -d --no-deps api engine`, then
   `sh check-private.sh` and `python3 check-public-edge.py`.
4. A call without the token,
   `docker compose --env-file /srv/boqlet/state/pilot.env exec -T engine python -c "import urllib.request as u; u.urlopen(u.Request('http://127.0.0.1:8788/rpc/check', b'{}', {'Content-Type': 'application/json'}))"`,
   ends in `HTTP Error 401: Unauthorized`, and the engine log no longer says "BOQLET_WORKER_TOKEN is not set".

To rotate, replace the line and repeat step 3; to roll back, empty the value and repeat step 3.

To take the storage key away from a host whose Compose file still gives it to the engines: point
`/srv/boqlet/current` at a release with `ENGINE_STORAGE: presigned` and the `storage-config` service,
recreate `engine queue queue-interactive`, and check that
`docker compose --env-file /srv/boqlet/state/pilot.env exec -T queue env | grep -c '^AWS_'` prints `0` and a
model still parses and runs.

## Content-Security-Policy

The web app sends a Content-Security-Policy with a nonce on every page (D101; [security, "Web
security"](../architecture/security.md#web-security)). `compose.yaml` sets the storage origin and the mode
(`BOQLET_CSP: ${WEB_CSP:-report-only}`). In report-only mode browsers report what it would block to
`/csp-report`, and the web container logs one `csp.violation` line per report (tokens masked, at most 60 a
minute).

1. After a deploy with the policy, use the app for a day (upload, 3D, the sheet, Excel, a share link), then
   `docker compose --env-file /srv/boqlet/state/pilot.env logs boqlet-web --since 24h | grep csp.violation`.
2. None, or only browser extensions: add `WEB_CSP=enforce` to `pilot.env` and recreate `boqlet-web`
   (`up -d --no-deps boqlet-web`); `curl -sI https://booqlet.com/sign-in` shows `Content-Security-Policy`.
3. A real violation: stay report-only and fix the policy in `apps/app/src/lib/csp.ts` first.

Emergency off: `WEB_CSP=off` and recreate `boqlet-web`.

## Shared proxy

- The live proxy reads a merged route file at `/srv/boqlet/edge/routes.json` with the overlay
  `/srv/boqlet/edge/compose.yaml`. Narudzbe's own release files stay the source for its settings.
  [merge-routes.py](../../ops/pilot/merge-routes.py) adds boqlet's routers
  ([traefik-routes.json](../../ops/pilot/traefik-routes.json)) to Narudzbe's route file. A release that
  recreates the proxy includes the overlay last and regenerates the merged file; test the merge with
  [check-edge-candidate.sh](../../ops/pilot/check-edge-candidate.sh) before touching the shared container,
  and scope proxy operations to the proxy service.
- The boqlet routers name the `private-headers` middleware, which comes from Narudzbe's route file, not
  this repo. Boqlet doesn't rely on it: the app sets its own headers (`apps/app/next.config.ts`) and the API
  sends HSTS, nosniff and frame denial itself. If a Narudzbe release drops it, the probes in
  `check-edge-candidate.sh` fail before the proxy changes.
- [edge.sh](../../ops/pilot/edge.sh) captures the baseline Compose files and arms a four-minute rollback
  before applying ingress; confirm both sites answer over HTTPS (`check-public-edge.py`) before disarming.
  The web service is named `boqlet-web`, not `web`, because two frontends with the same service name on
  networks Traefik sees made Docker DNS send Narudzbe's traffic to boqlet; `check-private.sh` rejects
  shared aliases.
- **Rollback.** A boqlet-only app rollback: restore the last compatible image set and run `verify-live.sh`.
  A full cutoff: `bash edge.sh rollback` with the recorded baseline, check the Narudzbe site and API, and,
  to return the apex to its former server, apply [dns-rollback.json](../../ops/pilot/dns-rollback.json)
  (the forward batch is [dns-cutover.json](../../ops/pilot/dns-cutover.json)). Keep the boqlet volumes.

## Observability

Logs, metrics, alerts and API traces (BE-025). The Compose settings (`BOQLET_LOG_FORMAT`,
`BOQLET_MANAGEMENT_ENDPOINTS`, `ENGINE_LOG_FORMAT`) are in `compose.yaml`.

| What | Where | Notes |
|---|---|---|
| Logs | `docker compose logs api queue` | JSON (ECS) from the API: one `com.boqlet.api.access` line per request (method, path, status, `durationMs`), every line with `requestId`, `userId`, `orgId`, `jobId` and trace ids where known. The queue worker's JSON lines carry `jobId`, `jobType`, `attempt`, `jobStatus`, `durationMs`. Follow a job across both by `jobId` |
| Metrics | `GET http://api:8080/actuator/prometheus`, internal network only | `http_server_requests`; queue depth and oldest wait per pool (`boqlet_jobs_*`); `boqlet_jobs_duration` by type, status and size class; `boqlet_runs_ingestion`; `boqlet_sse_connections`; `boqlet_limits_hits`; `hikaricp_*` |
| Traces | OpenTelemetry through Micrometer, API only | Exported only when `MANAGEMENT_OPENTELEMETRY_TRACING_EXPORT_OTLP_ENDPOINT` is set; sampling `BOQLET_TRACING_SAMPLING` (default 1.0). The app and the engine have none |
| Alerts | log lines; a webhook and/or email when set | `AlertMonitor`, every minute in each API instance: `queue_wait` > 300 s (the oldest due job a person waits for; background jobs such as the sample project's don't count), `job_failure_rate` > 5 % in the last hour (from 20 jobs), `api_5xx_rate` > 1 % in 5 min (from 100 requests), `db_connections` > 80 % of the pool, `storage_errors` (a probe). WARN `alert.firing <name>`, INFO `alert.resolved <name>`, gauge `boqlet_alerts_firing{alert}`; `docker compose logs api \| grep alert.firing`. Delivery: [below](#error-tracking-alert-destination-and-uptime) |
| Error tracking | Sentry, when a DSN is set | API, web server and engine workers, each off until its DSN is set; ERROR lines and unhandled errors only, scrubbed: [below](#error-tracking-alert-destination-and-uptime) |
| Uptime | an external monitor (the operator's) | `https://booqlet.com/sign-in` (the web app) and `https://booqlet.com/api/v1/plans` (the API and its database): [below](#error-tracking-alert-destination-and-uptime) |
| Ops links | Admin console › Settings › Ops dashboards | Up to ten named links; the console's health page lists them beside failed jobs, refused billing webhooks and email bounces |
| Email bounces | Admin console › Health | Mail the SMTP server refused for good in the last 30 days (not retried). Bounces reported later go to the `SMTP_FROM` mailbox, which boqlet doesn't read |
| Org data exports | the `api` container's temp directory, then `orgs/<org>/data-exports/` in storage | Written to temp disk (as large as the firm's models, briefly), stored 7 days, one at a time per API instance. A failure logs `Organisation export <id> failed.` |

### Error tracking, alert destination and uptime

Everything here is off until its variable is set in `pilot.env` (the keys below; `compose.yaml` maps them), and
each takes effect when the service is recreated (`up -d --no-deps api boqlet-web` and so on). None of them is
needed for the app to run, and a failing destination never fails a request or a job.

**Error tracking (Sentry, EU region).** Create an organisation in Sentry's EU region (data stored in the EU, ingest
host `*.ingest.de.sentry.io`) and three projects: `boqlet-api` (Java / Spring Boot), `boqlet-app` (Node.js) and
`boqlet-engine` (Python). Set their DSNs as `SENTRY_DSN_API`, `SENTRY_DSN_APP` and `SENTRY_DSN_ENGINE`; optionally
`SENTRY_ENVIRONMENT` (default `production`) and `SENTRY_SAMPLE_RATE` (share of error events sent, 0 to 1, default
1.0). The release is the deployed commit (`PILOT_RELEASE`), so an error names the build it came from.

| Part | Variable in the container | What is sent |
|---|---|---|
| API | `BOQLET_SENTRY_DSN` | Sentry's Spring Boot 4 starter and its Logback appender, configured only with a DSN (`ErrorTrackingEnvironment`): ERROR log lines (every unhandled request failure is one) and uncaught exceptions. No performance tracing, no default PII, no request body; `ErrorTracking` drops the user, headers, cookies and the query (method and path only, tokens in the path masked) and masks emails, bearer tokens, JWTs, signed-URL parameters and long tokens in every message, exception text, tag and context. The request, org and job ids stay (tags), the user's id in the log context. Breadcrumbs are WARN lines, masked the same way |
| Web server | `BOQLET_SENTRY_DSN_APP` | Server errors only (`instrumentation.ts`, `onRequestError`): one envelope POST per error with the error's type, masked message and stack, the route and the request's method and masked path. No Sentry SDK and nothing in the browser bundle; at most 30 events a minute per process, 3 s timeout |
| Engine | `BOQLET_SENTRY_DSN` | `sentry-sdk` (in the image; imported only with a DSN), in the worker and in each job's own process: ERROR lines and uncaught exceptions. No model data: no local variables, exception texts and log arguments replaced (only ids and numbers kept), no breadcrumbs; the full text stays in the worker's log under the same `jobId` |

The engine containers (`engine`, `queue`, `queue-interactive`) have no route out of the host's internal networks,
on purpose: they parse untrusted files. Their DSN only reports once the operator gives them one (an `outbound`
network in a Compose override), a trade-off for the owner; until then failed jobs show in the admin console's
health page and the `job_failure_rate` alert. `api` and `boqlet-web` are on `outbound`.

**Alert destination.** `ALERT_WEBHOOK_URL`: the API POSTs JSON `{title, severity, details, at, text, alert, state,
value, threshold}` (`severity` `critical` for `api_5xx_rate` and `storage_errors`, else `warning`; `info` when
resolved), so a Slack or Mattermost incoming webhook shows `text` as it is; for ntfy, Discord, Teams or a pager, put
a relay that maps the JSON in between. `ALERT_EMAIL`: comma-separated addresses, sent directly over the API's SMTP
settings (`SMTP_*` and `SMTP_FROM` must be set), not through the email outbox, so an alert about the database still
goes out. The same alert goes out at most once per `ALERT_REPEAT_MINUTES` (default 60), repeated as "Still firing"
after that while it lasts, and a "Resolved" message follows when it clears (only for a firing message that was
sent). Timeouts: 5 s to connect and 10 s per call for the webhook, 5 s for SMTP; a failure is a WARN line without
the webhook's URL. The state is in memory per API instance: a restart may send a firing alert again, and two API
instances would each send.

**Uptime.** Point an external monitor (any HTTPS uptime service, every 1 to 5 minutes) at:

| URL | Expect | Covers |
|---|---|---|
| `https://booqlet.com/sign-in` | `200` | The edge, TLS and the web container |
| `https://booqlet.com/api/v1/plans` | `200`, JSON | The edge, the API and its database (a public read of the plan list) |

`https://booqlet.com/api/v1/auth/session` (`200 {"signedIn":false}` without a cookie) answers without the
database, if the monitor should tell the two apart. The API's own readiness (`/actuator/health/readiness`) stays
internal (`check-private.sh`).

## Backups

Targets: RPO 1 h, RTO 4 h; the goal is Postgres point-in-time recovery for 14 days. The pilot's Postgres is
a container, so hourly dumps stand in for it until a managed database is used. Object storage: bucket
versioning for `uploads/`, `runs/`, `exports/`; parse artifacts can be recomputed from `uploads/`.

- [backup.sh](../../ops/pilot/backup.sh), as root: `pg_dump -Fc` of `boqlet`, the roles
  (`pg_dumpall --roles-only`) and a tar of the object volume (crash-consistent) into
  `/srv/boqlet/backups`; keeps `BACKUP_KEEP_DAYS` (14) days; with `BACKUP_REMOTE` (an rclone remote) each
  new file is also copied off the host. **Not installed yet** (operator checklist): run it hourly from a
  root systemd timer.
- [restore-check.sh](../../ops/pilot/restore-check.sh): restores the newest dump into a scratch database,
  compares every table's row count with the live one, and drops it. Weekly. The same restore runs in CI on
  the local stack (`BackupRestoreTest` in `services/api`).
- Boqlet's backups are separate from Narudzbe's. Keep the database, the object volume and the private
  configuration together, and restore onto disposable volumes before relying on a backup for real data.

## Operator checklist

Steps only someone with access to the host, the repository's GitHub settings or the owner's accounts can
take (D208). When one is done, remove it here and add a [changelog](../changelog.md) row with the date in
the same commit. Until then the defaults stay: report-only CSP, the bSDD lookup and name suggestions not
allowed, the Serbian catalogue offered, alerts as log lines only, no error tracking.

**On the host (`/srv/boqlet`)**

- [ ] Point `/srv/boqlet/current` at a current release and add `WORKER_TOKEN` to `pilot.env`; recreate
      `api` and `engine` together ([Worker token](#worker-token)). The same release brings
      `BOQLET_STORAGE_ORIGIN`. Review N-19.
- [ ] After that, and a day without `csp.violation` lines, set `WEB_CSP=enforce`
      ([Content-Security-Policy](#content-security-policy)); then a commit makes `enforce` the production
      default in `apps/app/src/lib/csp.ts`. Review N-18.
- [ ] Install `backup.sh` from a root systemd timer (hourly) with `BACKUP_REMOTE` set to an encrypted rclone
      remote off the host; fetch a dump back, run `restore-check.sh` on it and record the date
      ([Backups](#backups)). Review D-56.
- [ ] Clear what is left of Keycloak (D209): run `edge.sh` with the current `traefik-routes.json` so the
      `auth.booqlet.com` route leaves the proxy; remove the stopped `identity` container and its image, the
      `boqlet_identity` database and role (after a final dump kept with the backups),
      `IDENTITY_ADMIN_PASSWORD` from `pilot.env`, `$PILOT_STATE_DIR/boqlet-realm.json`, and the
      `auth.booqlet.com` A record. Review N-32. Then a commit removes `IDENTITY_DB_PASSWORD`
      (`prepare-state.sh`, `compose.yaml`) and `boqlet_identity` (`init-db.sh`, `check-private.sh`).
      Review N-154.
- [ ] When the owner chooses the accounts: point `/srv/boqlet/current` at a release whose `compose.yaml` maps the
      `SENTRY_*` and `ALERT_*` keys; create the Sentry projects in the EU region and set `SENTRY_DSN_API`,
      `SENTRY_DSN_APP` (and `SENTRY_DSN_ENGINE` if the owner gives the engine containers a route out); set
      `ALERT_WEBHOOK_URL` and/or `ALERT_EMAIL`; recreate `api` and `boqlet-web`; add the two uptime URLs to an
      external monitor ([Error tracking, alert destination and uptime](#error-tracking-alert-destination-and-uptime)).
      An OTLP collector (`MANAGEMENT_OPENTELEMETRY_TRACING_EXPORT_OTLP_ENDPOINT`) stays open. Review D-56.

**GitHub (repository settings)**

- [ ] Dependabot alerts and security updates, and secret scanning with push protection (Settings › Code
      security). Review N-30.
- [ ] Actions billing and spending limit in good standing: on 2026-11-30 four pushes to `main` never started
      a job because of failed payments, so nothing deployed. Review N-78.
- [ ] After every push to `main`, watch the `ci` run until it is green (`gh run watch`) or fix it at once:
      a red `main` deploys nothing and the next pushes inherit the red. Review N-78.
- [ ] Only if GitHub Advanced Security is enabled: restore a CodeQL workflow (D157). Review N-88.

**The owner's input (never written by an agent)**

- [ ] The terms and privacy texts: check the repository's texts (`apps/app/content/legal/`), set the `LEGAL_*`
      details in `pilot.env`, and publish version 1 in the admin console (Settings › Legal texts, "Insert the
      default text"); every account accepts on its next sign-in. Until then the console warns before sign-up is
      opened. Review N-79.
- [ ] bSDD and name suggestions: read bSDD's terms before allowing the bSDD lookup; choose the suggester
      (`BOQLET_NAME_SUGGESTER_URL`) and review its data protection before allowing name suggestions. Both
      are allowed in the admin console (Settings › Name lookups, off by default; D210); only then can an
      org switch them on (D153). Review N-84.
- [ ] A native reader goes through `apps/app/messages/sr` against
      [design, "UI text and translation"](../development/design.md#ui-text-and-translation); the catalogue
      is offered meanwhile (machine-assisted, review D-08). Review N-85.

**Checks that need a person or a machine**

- [ ] First setup under 15 minutes (v1 criterion 12): a person new to the app runs the setup wizard on the
      sample, timed; record the time in [F16](../product/library-and-setup.md#f16-setup-wizard). Review C-36.
- [ ] The viewer at scale: on a machine with a GPU and WebGL 2, run `BOQLET_BROWSER_PERF=1
      BOQLET_BROWSER_SMOKE_FILTER=@perf-viewer` through `NativeWorkerTest#browserSmokeAgainstJava`, record
      the four numbers in [quality targets](../architecture/overview.md#quality-targets) ("Viewer: 200k
      elements"), and check by hand the class and coverage colours, ghosting, section box, picking a
      ghosted element, box select and dark mode (review D-54, D-55). Review N-101.

## History

- 2026-11-16: go-live on the Contabo host from the `v_1` branch, Keycloak sign-in, invite allowlist.
- 2026-11-18: native sign-in (migration V15); Keycloak stopped.
- 2026-11-19: the first automatic rollout from CI through the forced-command receiver.
- 2026-11-21: v1.0.0; deploys move from `v_1` to `main` (FE-047); logs, metrics and alerts (BE-025).
- 2026-11-23: the pilot test accounts seeded (the owner's request).
- 2026-11-27: the first deploy with the repeatable migration; every rollback target since accepts it.
- Later: the Keycloak rollback removed from the repository (D209); `queue-interactive` (P54) and the
  storage-key-free engines (D191) added.

The step-by-step records of these cutovers were removed in the docs cleanup of 2026-12; the earlier
history is kept in an offline git bundle.
