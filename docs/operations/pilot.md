# Boqlet invited pilot on Contabo

The one deployed environment (booqlet.com, P51): production since v1.0.0, still treated as
development (no real users yet). **What is current:** sign-in is native (P50) and enrollment uses
setup links; releases are deployed automatically from `main` by GitHub Actions into
`/srv/boqlet/current` — both in the [sign-in and rollout runbook](auth-and-deploys.md), which
supersedes the Keycloak sign-in, the `PILOT_EMAILS` enrollment and the manual image release below.
Sections below marked *(2026-11-16 go-live record)* describe the first deployment from `v_1`
(release `e184cf6`) and stay as the record; the topology, worker capacity, proxy, observability
and backup sections still apply.

## Live deployment *(2026-11-16 go-live record)*

The v1 stack went live on 2026-11-16 on Contabo host `vmi3709447` (IPv4 `212.47.65.124`) using branch `v_1`, application baseline `e184cf6`, and the pilot packaging and internal JWKS configuration under [ops/pilot](../../ops/pilot). The host has eight shared vCPUs, 24 GB RAM and a 450 GB virtual disk. The deployed Linux amd64 image IDs and upstream registry digests are in [images.lock](../../ops/pilot/images.lock).

| Endpoint | Handler |
| --- | --- |
| [booqlet.com](https://booqlet.com/) | Next.js web with same-origin Java requests under `/api/v1` |
| `auth.booqlet.com` | Not routed: the Keycloak rollback was removed (D209, review E-24); its DNS record, the `boqlet_identity` database and the Keycloak container go by the operator checklist below |
| `files.booqlet.com` | SeaweedFS path-style presigned GET and PUT for the `boqlet-pilot` bucket, plus CORS preflight |

Traefik terminates TLS with the existing HTTP ACME resolver. The only shared container is the edge proxy. The `boqlet-pilot` Compose project has its own database, engine/storage and outbound networks and an internal `boqlet-pilot-ingress` bridge to the edge. Boqlet containers have no published host ports or membership in Narudzbe application networks. Narudzbe's edge still publishes TCP 80 and 443 using its original egress network and firewall rules. Boqlet data sits in its own Postgres and SeaweedFS volumes. The API owns the `boqlet` database, and the queue login can execute only the three queue functions in that database. Management paths are private. Sign-in is native to the Java API (P50, D209): no token issuer and no Keycloak. *(At go-live Keycloak owned the `boqlet_identity` database and the API validated its tokens; that database stays until the operator checklist's Keycloak step, review N-154.)* [Traefik file provider](https://doc.traefik.io/traefik/reference/dynamic-configuration/file/) · [Keycloak release](https://www.keycloak.org/2026/11/keycloak-2682-released) · [SeaweedFS release](https://github.com/seaweedfs/seaweedfs/releases/tag/4.53)

The `corvus` Route 53 profile owns zone `Z069621532Y34GLCPNQXE`. Change `C00922063NL8NL9T6EIRZ` reached `INSYNC`. It replaced the apex A record to `65.109.104.52` and created the auth and files A records, all with TTL 300. The test record still resolves to `65.109.104.52`. The exact prior-value-checked [cutover](../../ops/pilot/dns-cutover.json) and [rollback](../../ops/pilot/dns-rollback.json) batches can be reviewed separately. [Route 53 change semantics](https://docs.aws.amazon.com/cli/latest/reference/route53/change-resource-record-sets.html)

## Operator checklist

Steps that only someone with access to the pilot host, the repository's GitHub settings or the owner's
accounts can take (D208, review WP-E1). Each names the section to follow and the review row it closes;
remove a step here, and add a `docs/changelog.md` row with the date, in the commit that records it done.
Until a step is done the defaults stay as they are: report-only CSP, the bSDD lookup and name suggestions
not allowed, the Serbian catalogue offered, alerts as log lines.

**On the host (`/srv/boqlet`)**

- [ ] Point `/srv/boqlet/current` at a current release and add `WORKER_TOKEN` to `pilot.env`; recreate
      `api` and the engine together ([Worker token](#worker-token)). The same release brings
      `BOQLET_STORAGE_ORIGIN` ([Content-Security-Policy](#content-security-policy)). Review N-19.
- [ ] After the step above and a day without `csp.violation` lines, set `WEB_CSP=enforce`
      ([Content-Security-Policy](#content-security-policy) steps 1–2); then a commit makes `enforce` the
      production default in `apps/app/src/lib/csp.ts`. Review N-18.
- [ ] Install `ops/pilot/backup.sh` from a root systemd timer (hourly) with `BACKUP_REMOTE` set to an
      encrypted rclone remote off the host; fetch a dump back from the remote, run `restore-check.sh` on
      it and record the date ([Observability and backups](#observability-and-backups)). Review D-56.
- [ ] The Keycloak rollback is gone from the repository (D209, review E-24): run `edge.sh` with the current
      `traefik-routes.json` so the `auth.booqlet.com` route leaves the shared proxy; remove the stopped
      `identity` container and its image, the `boqlet_identity` database and role (after a final dump kept
      with the backups), `IDENTITY_ADMIN_PASSWORD` from `pilot.env`, `$PILOT_STATE_DIR/boqlet-realm.json`, and
      the `auth.booqlet.com` A record (Route 53). Review N-32. Then a commit removes `IDENTITY_DB_PASSWORD`
      (`ops/pilot/prepare-state.sh`, `compose.yaml`) and `boqlet_identity` (`init-db.sh`, `check-private.sh`) from the
      repository (review N-154).
- [ ] When the owner chooses the accounts: an alert destination, an error tracker and an OTLP collector
      (`MANAGEMENT_OPENTELEMETRY_TRACING_EXPORT_OTLP_ENDPOINT`). Until then alerts are log lines (the owner, 2026-11-21). Review D-56.

**GitHub (repository settings)**

- [ ] Dependabot alerts and security updates, and secret scanning with push protection
      (Settings → Code security). Review N-30.
- [ ] Actions billing and spending limit in good standing: on 2026-11-30 four pushes to `main` never
      started a job ("recent account payments have failed or your spending limit needs to be
      increased"), so nothing deployed. Review N-78.
- [ ] After every push to `main`, watch the `ci` run until it is green (`gh run watch`) or fix it at
      once: a red `main` deploys nothing and the next pushes inherit the red. Review N-78.
- [ ] Only if GitHub Advanced Security is enabled: restore `.github/workflows/codeql.yml` from history
      (D157, [testing](../testing/README.md)). Review N-88.

**The owner's input (never written by an agent)**

- [ ] The terms and privacy texts: write them and publish version 1 in the admin console (Settings →
      Legal texts); every account accepts on its next sign-in (review D-10). Until then `/terms` and
      `/privacy` show placeholders and the console warns before sign-up is opened. Review N-79.
- [ ] bSDD and name suggestions: read bSDD's terms of use before allowing the bSDD lookup; choose the
      suggester (`BOQLET_NAME_SUGGESTER_URL`) and review its data protection before allowing name
      suggestions. Both are allowed in the admin console (Settings → Name lookups, off by default; review
      E-29, D210); only then can an org switch them on (D153). Review N-84.
- [ ] A native reader goes through `apps/app/messages/sr` against
      [translation-sr.md](../development/translation-sr.md); the catalogue is offered meanwhile
      (machine-assisted, review D-08). Review N-85.

**Checks that need a person or a machine**

- [ ] First setup under 15 minutes (v1 criterion 12): a person new to the app runs the setup wizard on
      the sample, timed; record the time in [F16](../product/features/F16-setup-wizard.md). Review C-36.
- [ ] The viewer at scale: on a machine with a GPU and WebGL 2, run `BOQLET_BROWSER_PERF=1
      BOQLET_BROWSER_SMOKE_FILTER=@perf-viewer` through `NativeWorkerTest#browserSmokeAgainstJava`,
      record the four numbers in [nfr.md](../architecture/nfr.md) ("Viewer: 200k elements"), and do the
      by-hand pass of review D-54/D-55 (class and coverage colours, ghosting, section box, picking a
      ghosted element, box select, dark mode). Review N-101.

## Operator commands

Use the pinned Narudzbe SSH host key and the existing authorized operator access. The trusted Compose configuration of the current release is under `/srv/boqlet/current/ops/pilot` (`auth-and-deploys.md`); the go-live release was under `/srv/boqlet/releases/e184cf6/boqlet_v1/ops/pilot`, from before the product root became the repository root (FE-046). Compose uses `/srv/boqlet/state/pilot.env`, mode 0600 inside a root-only directory. It holds per-project credentials and deployment settings. Keep it out of source archives, shell output and support logs.

```sh
cd /srv/boqlet/current/ops/pilot
docker compose --env-file /srv/boqlet/state/pilot.env ps
sh check-private.sh
python3 check-public-edge.py
```

The first boot used [prepare-state.sh](../../ops/pilot/prepare-state.sh), a Docker network created with `docker network create --internal boqlet-pilot-ingress`, and [compose.yaml](../../ops/pilot/compose.yaml). At go-live: start `db storage identity boqlet-web api engine` and check API readiness after Flyway. Today there is no `identity` service: the Keycloak rollback and its `legacy-identity` profile were removed (D209, review B-16); start `db storage boqlet-web api engine`. Run the following before starting the queue.

```sh
docker exec -i boqlet-pilot-db-1 psql -v ON_ERROR_STOP=1 -U boqlet_admin -d boqlet < queue-grants.sql
docker compose --env-file /srv/boqlet/state/pilot.env run --rm storage-config
docker compose --env-file /srv/boqlet/state/pilot.env up -d queue
sh check-private.sh
```

*(Manual procedure, superseded by the automatic rollout from `main` in `auth-and-deploys.md`; kept for an authorised manual promotion.)* For an application release, build the three first-party images from the product root with one new immutable release tag. Use `services/api/Dockerfile`, `ops/pilot/web.Dockerfile` and `ops/pilot/engine.Dockerfile` as the Dockerfile paths, and the product root as each context. Keep the API, engine and web versions aligned. Review the migration for forward and backward compatibility, snapshot before promotion, and keep the former images. Change `PILOT_RELEASE` in the private env file, recreate affected services and re-run the checks. Use the recorded upstream digests when restoring infrastructure images. Rebuilding tags from a changed runtime or dependency index may differ from the deployed binaries.

## Worker capacity

| Setting | Initial value |
| --- | --- |
| `ENGINE_QUEUE_CONCURRENCY` | 1 job slot |
| `ENGINE_QUEUE_CPUS`, `ENGINE_QUEUE_MEMORY` | 2 CPUs, 4 GiB |
| `ENGINE_QUEUE_KERNEL_THREADS` | 1 (`BOQLET_KERNEL_THREADS` of `queue` and `queue-interactive`: under a 2-CPU quota more threads parse no faster and use twice the CPU, D310, [nfr.md](../architecture/nfr.md)) |
| `ENGINE_QUEUE_POOL`, `ENGINE_QUEUE_JOB_TIMEOUT_SECONDS` | `default`, 1,800 seconds |
| `ENGINE_INTERACTIVE_CONCURRENCY`, `ENGINE_INTERACTIVE_CPUS`, `ENGINE_INTERACTIVE_MEMORY` | 1 slot, 1 CPU, 2 GiB (`queue-interactive`: runs and previews only) |
| `ENGINE_HTTP_CONCURRENCY`, `ENGINE_HTTP_CPUS`, `ENGINE_HTTP_MEMORY` | 1, 1 CPU, 1.5 GiB |
| `MAX_UPLOAD_MIB` | 512 MiB |
| `ENGINE_QUEUE_PARSE_MEMORY_MB`, `ENGINE_INTERACTIVE_PARSE_MEMORY_MB`, `ENGINE_HTTP_PARSE_MEMORY_MB` | 3,400, 1,700, 1,300 MB (`BOQLET_PARSE_MEMORY_MB`: a parse past it fails as `too_complex` instead of the container being killed, review B-22; set below each `mem_limit`, because the geometry kernel's own peak happens inside a shape: S07 builds to about 1.2–1.6 GB inside the kernel while the parser keeps about 0.3 GB). **Operator:** the server's root-owned `compose.yaml` gets these lines with the next Compose update (DEC-101); without them nothing changes |

`queue-interactive` (P54, TF-180) claims only `run` and `preview` jobs from the same pool, so an
interactive run doesn't wait behind a parse; `queue` still takes every type, runs included when
it is free. A run reads the parsed model, not the IFC, so it needs less memory than a parse; 2 GiB
is an assumption to check against peak run memory of real pilot models. **Memory budget:** the
default services' limits add up to about 11.75 GiB (db 1, storage 1, web 0.75, API 1.5, engine
1.5, queue 4, queue-interactive 2) of the host's 24 GB, which it shares with Narudzbe; the
assumption is that Boqlet keeps within 12 GiB (`engine/tests/test_pilot_capacity.py` checks the
Compose file against it) and leaves the rest to Narudzbe and the OS. CPU limits add up to 6 of the
8 shared vCPUs. **Rollout:** a Compose change is an operator task (`auth-and-deploys.md`): point
`/srv/boqlet/current` at a release with this file, install its `deploy-release.sh`, then
`docker compose --env-file /srv/boqlet/state/pilot.env up -d --no-deps queue-interactive`;
`check-private.sh` checks the slot once it runs, and later deploys recreate it with the others.

Set values in `pilot.env`. On a drained queue, apply slot, CPU or memory changes with `docker compose --env-file /srv/boqlet/state/pilot.env up -d --no-deps queue`. Pool, timeout and maximum upload size must be kept in sync with the API and relevant engine services. Review queue wait time, job duration, peak memory and host headroom with actual pilot IFCs before increasing parallelism. The proxy has a 60-second read timeout and a 120-second write timeout. The upload API uses a single PUT through 100 MiB and 16 MiB parts above that, so check slow connections with actual pilot models before promising supported transfer times.

## Worker token

The HTTP worker (`engine`) refuses `/jobs` and `/rpc` without the API's bearer token once it has
one (review A-36, D98). Both read `WORKER_TOKEN` from `pilot.env` (`api` as `BOQLET_WORKER_TOKEN`,
`engine` likewise, `ops/pilot/compose.yaml`); with the key absent or empty both run without it, as
before (the network boundary only), so a deploy whose trusted Compose file predates the change
keeps working. `prepare-state.sh` writes the key for a new host. **Turning it on is an operator
task, and the API and the engine must get it together**, or every rpc (names, preset checks, code
lists, the share page's Excel) answers `503 engine_unavailable`:

1. Point `/srv/boqlet/current` at a release whose `ops/pilot/compose.yaml` passes `WORKER_TOKEN`
   (`grep WORKER_TOKEN /srv/boqlet/current/ops/pilot/compose.yaml`).
2. Add the key once: `printf 'WORKER_TOKEN=%s\n' "$(openssl rand -hex 32)" >> /srv/boqlet/state/pilot.env`
   (as root; the file stays mode 0600).
3. Recreate both in one command: `docker compose --env-file /srv/boqlet/state/pilot.env up -d --no-deps api engine`,
   then `sh check-private.sh` and `python3 check-public-edge.py`.
4. Check the guard (a call without the token):
   `docker compose --env-file /srv/boqlet/state/pilot.env exec -T engine python -c "import urllib.request as u; u.urlopen(u.Request('http://127.0.0.1:8788/rpc/check', b'{}', {'Content-Type': 'application/json'}))"`
   ends with `HTTP Error 401: Unauthorized`, and the engine log no longer says "BOQLET_WORKER_TOKEN is not set".

To rotate it, replace the line and repeat step 3. To roll back, empty the value and repeat step 3.

## Two-step sign-in (review D-47)

Platform admins need two-step sign-in (an authenticator app) to use the admin console: `BOQLET_PLATFORM_ADMIN_MFA`
is on unless set to `false` (the local stack and the Java suite turn it off; never on the pilot). A new admin
signs in, turns it on under Account, then opens the console. An org may require it of its members (Settings ›
General); until a member turns it on, every call but their account, sign-in and sessions answers
`403 mfa_required_by_org`.

**Lost the app and the recovery codes.** After checking who is asking (a call back on a number the org has on
file, never on the strength of an email alone), the operator removes the person's second factor on the
database host, and the person turns it on again after signing in with the password:

```sql
DELETE FROM user_mfa WHERE user_id = (SELECT id FROM users WHERE lower(email) = lower('person@example.com'));
```

Write the reason in the support log; the person's next sign-in is audited as usual.

## Worker storage access

Since review D-50 (D191) the engine containers (`engine`, `queue`, `queue-interactive`) hold no storage
key: the API sends every job and storage rpc with signed URLs for exactly the objects it reads and
writes ([engine-worker.md](../architecture/engine-worker.md#storage-signed-urls)), signed for
`BOQLET_S3_ENDPOINT` (`http://storage:8333`). Images from that release on use the URLs whatever their
Compose file says, so a deploy whose trusted Compose file still gives the engines the key keeps working;
**taking the key away is an operator task**:

1. Point `/srv/boqlet/current` at a release whose `ops/pilot/compose.yaml` has `ENGINE_STORAGE: presigned`
   in `x-engine-environment` and the `storage-config` service.
2. Recreate the engines: `docker compose --env-file /srv/boqlet/state/pilot.env up -d --no-deps engine queue queue-interactive`,
   then `sh check-private.sh` and `python3 check-public-edge.py`.
3. Check: `docker compose --env-file /srv/boqlet/state/pilot.env exec -T queue env | grep -c '^AWS_'` prints `0`
   (likewise for `engine`), and a model upload parses and its BoQ runs.

The bucket's CORS check (`configure-storage.py`) now runs in the one-off `storage-config` service
(profile `setup`), the only container besides the API and the storage itself that gets the key. To roll
back, restore the previous Compose file and repeat step 2. `BOQLET_ENGINE_JOB_TIMEOUT` (the API) must
not be shorter than `ENGINE_QUEUE_JOB_TIMEOUT_SECONDS` (the queue workers): the URLs are signed for the
API's limit. Both come from `ENGINE_QUEUE_JOB_TIMEOUT_SECONDS` in this Compose file.

## Rolling back across a repeatable migration

`deploy-release.sh` restores the previous image set when a new one fails verification, on the
database the new API has already migrated. Flyway in the older API ignores newer *versioned*
migrations by default, but since review A-3 the API also has a *repeatable* one
(`R__Sync_system_presets`, D81), which an older image would see as "missing" and refuse to start on.
Every image since review WP-B3 accepts it (`spring.flyway.ignore-migration-patterns:
"*:future,repeatable:missing"` in `application.yml`), and `ops/pilot/compose.yaml` passes the same as
`SPRING_FLYWAY_IGNOREMIGRATIONPATTERNS` for older ones. The first deploy with the repeatable migration
went out on 2026-11-27, from an image that has the setting, so every release a rollback can return to
has it (review N-27, closed in WP-E1). Should a rollback to an older image ever fail at Flyway
validation, add the line to the `api` service's `environment` in the host's Compose file and recreate
it: `PILOT_RELEASE=<previous> docker compose --env-file /srv/boqlet/state/pilot.env up -d --no-deps api`.

## Content-Security-Policy

The web app sends a Content-Security-Policy with a nonce on every page (review A-38, D101;
`security.md` "Web security"). A production build sends it as **report-only** until told otherwise:
browsers report what it would block to `/csp-report`, and the web container logs each report as one
`csp.violation` line (tokens masked, at most 60 a minute). `ops/pilot/compose.yaml` sets the storage
origin (`BOQLET_STORAGE_ORIGIN: https://files.booqlet.com`) and the mode (`BOQLET_CSP: ${WEB_CSP:-report-only}`);
like every Compose change, these reach the pilot when the operator points `/srv/boqlet/current` at a
release that has them (before that the policy is report-only and allows any https storage origin).

1. After a deploy with the policy, use the app as usual for a day (upload, the 3D view, the sheet,
   Excel, a share link), then look for reports:
   `docker compose --env-file /srv/boqlet/state/pilot.env logs boqlet-web --since 24h | grep csp.violation`.
2. None (or only browser extensions, whose `blocked` is `chrome-extension` or similar): add
   `WEB_CSP=enforce` to `pilot.env` and `docker compose --env-file /srv/boqlet/state/pilot.env up -d --no-deps boqlet-web`.
   The response header becomes `Content-Security-Policy` (`curl -sI https://booqlet.com/sign-in`).
3. A real violation: leave it report-only and fix the policy in `apps/app/src/lib/csp.ts` first.

To switch it off in an emergency: `WEB_CSP=off` and recreate `boqlet-web`.

## Pilot enrollment *(2026-11-16 go-live record; superseded by setup links, `auth-and-deploys.md` "Sign-in")*

Keycloak registration and password reset start disabled. Keep `PILOT_EMAILS` limited to verified bootstrap owners. Those addresses bypass the requirement for a pending organisation invitation. With the address confirmed, create the owner in the Boqlet realm through private admin access and use a verified password setup flow. Enable Keycloak registration with mandatory email verification only after configuring the realm SMTP settings. Configure the same Boqlet-scoped sender in the Java API via `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD` and `SMTP_FROM` in `pilot.env` (passed to the API as `BOQLET_SMTP_*`). This still applies to invitation and notification email. Verify delivered mail to an authorized test recipient before sending real invitations. With mail enabled, additional pilots join using a pending matching invitation. Keep public Keycloak administration blocked.

## Shared proxy and rollback

The live proxy reads a merged dynamic route file at `/srv/boqlet/edge/routes.json` and uses the overlay at `/srv/boqlet/edge/compose.yaml`. The original Narudzbe release Compose and route files remain the source for Narudzbe settings. A future release that recreates the proxy must include the overlay last and regenerate the merged route file from the new Narudzbe source and [Boqlet routes](../../ops/pilot/traefik-routes.json). Test the merge with [check-edge-candidate.sh](../../ops/pilot/check-edge-candidate.sh) before modifying the shared container. Scope proxy operations to the proxy service. The Boqlet stack stays on its own Compose project.

The four Boqlet routers in [traefik-routes.json](../../ops/pilot/traefik-routes.json) name the `private-headers` middleware. It is not defined in this repo: [merge-routes.py](../../ops/pilot/merge-routes.py) adds the Boqlet routers to the Narudzbe release route file, and the middleware comes from that file, so what it sets can't be known from here. Boqlet doesn't rely on it: the app sets its own response headers (`apps/app/next.config.ts`) and the API sends HSTS, nosniff and frame denial itself (`docs/architecture/security.md`, TF-046). If a Narudzbe release drops the middleware, the merged Boqlet routers fail, and the route probes in [check-edge-candidate.sh](../../ops/pilot/check-edge-candidate.sh) should fail before the proxy changes.

[edge.sh](../../ops/pilot/edge.sh) captures the exact baseline Compose files and arms a four-minute rollback before applying ingress. Confirm that both applications answer over public HTTPS and that the Docker DNAT destination matches the firewall's expected proxy-egress IP before confirming. An observed initial parser error caused a brief Narudzbe 404; baseline rollback restored HTTPS, and the corrected schema passed the exact-image candidate test before the successful retry.

Both frontends initially registered the Compose service name `web` on separate networks that Traefik could see. Docker DNS resolved Traefik's Narudzbe upstream to the Boqlet frontend. The Boqlet service now uses `boqlet-web`, and [check-private.sh](../../ops/pilot/check-private.sh) rejects aliases shared by the projects on their proxy-facing networks. [check-public-edge.py](../../ops/pilot/check-public-edge.py) verifies the distinct frontend titles, canonical Narudzbe redirect, both APIs and the Boqlet OIDC issuer. Proxy confirmation runs it before disarming rollback.

For a Boqlet-only app rollback, restore the last compatible image set and run the authenticated smoke check. For a full cutoff, use `bash edge.sh rollback` with the recorded baseline and verify the Narudzbe apex and API bootstrap. Apply the DNS rollback batch from the Boqlet zone if returning the apex to its former server. Keep the Boqlet volumes. Do not use `docker compose down -v` to roll back an image or routing change.

## Observability and backups

What BE-025 added (2026-11-21). The code ships with every release; the Compose settings (`BOQLET_LOG_FORMAT`, `BOQLET_MANAGEMENT_ENDPOINTS`, `ENGINE_LOG_FORMAT`) are an operator task like every Compose change (`docs/operations/auth-and-deploys.md`): copy `ops/pilot/compose.yaml` to `/srv/boqlet/current/ops/pilot` and recreate `api` and `queue`.

| What | Where | Notes |
|---|---|---|
| Logs | `docker compose logs api queue` | JSON (ECS) from the API: one `com.boqlet.api.access` line per API request (method, path, status, `durationMs`) and every line with `requestId`, `userId`, `orgId`, `jobId` and trace ids where known; the queue worker's JSON lines carry `jobId`, `jobType`, `attempt`, `jobStatus`, `durationMs`. Follow a job across both by `jobId`. |
| Metrics | `GET http://api:8080/actuator/prometheus` on the internal network | Request rate, latency and errors per endpoint (`http_server_requests`), queue depth and oldest wait per pool (`boqlet_jobs_*`), job duration by type, status and size class (`boqlet_jobs_duration`), run ingestion (`boqlet_runs_ingestion`), live-update streams (`boqlet_sse_connections`), limit hits (`boqlet_limits_hits`), connection pool (`hikaricp_*`). Not exposed by the ingress (it routes `/api/v1` only). |
| Traces | OpenTelemetry through Micrometer | Spans are exported only when `MANAGEMENT_OPENTELEMETRY_TRACING_EXPORT_OTLP_ENDPOINT` is set (an OTLP collector); sampling `BOQLET_TRACING_SAMPLING` (default 1.0). |
| Alerts | log lines | Checked every minute by each API instance (`AlertMonitor`): `queue_wait` > 300 s, `job_failure_rate` > 5 % in the last hour (from 20 jobs), `api_5xx_rate` > 1 % in 5 min (from 100 requests), `db_connections` > 80 % of the pool, `storage_errors` (a probe). A WARN line `alert.firing <name>` when one starts, INFO `alert.resolved <name>` when it ends; gauge `boqlet_alerts_firing{alert}`. **No destination yet** (the owner, 2026-11-21: log only); `docker compose logs api | grep alert.firing` shows them. |
| Ops links | Admin console → Settings → Ops dashboards | Named links (at most ten) to wherever the operator reads logs, metrics or a status page; the console's health page lists them next to the failed jobs, refused billing webhooks and email bounces (review D-57). |
| Email bounces | Admin console → Health | Emails the SMTP server refused for good in the last 30 days (a 5xx reply or an invalid address at send time); they are not retried. Bounces reported later by the receiving server arrive at the `SMTP_FROM` mailbox and are not read by boqlet: check that mailbox. |
| Backups | [backup.sh](../../ops/pilot/backup.sh) | `pg_dump -Fc` of `boqlet`, the roles, and a tar of the object volume into `/srv/boqlet/backups`, 14 days kept; `BACKUP_REMOTE` (an rclone remote) copies them off the host. **Not installed yet**: run it from a root systemd timer, hourly for RPO 1 h. |
| Restore check | [restore-check.sh](../../ops/pilot/restore-check.sh) | Restores the newest dump into a scratch database, compares every table's row count with the live one and drops it. The same restore runs in CI on the local stack (`services/api` `BackupRestoreTest`). |
| Org data exports | the `api` container's temporary directory, then `orgs/<org>/data-exports/` in storage | A firm's export (review D-48) is written by the API to its temporary disk (as large as the firm's models, briefly) and then stored for 7 days; one at a time per API instance. A failed one logs `Organisation export <id> failed.`; stored files it could not read are counted in a WARN line and listed in the zip's `manifest.json`. |

## Verification and current limits

The first four points are the go-live record (2026-11-16, Keycloak sign-in, migration V14). Since then: native sign-in (V15, 2026-11-18), migrations up to V16, and automatic rollouts from `main` with the checks in `auth-and-deploys.md`. Still open: see `docs/product/known-limitations.md` (pilot operations).

- Public TLS and endpoints passed for app and OIDC. Unsigned object requests and the Keycloak admin path are blocked. The Narudzbe apex returned HTTP 200 and its correct-origin API bootstrap returned 200 after the proxy rollout.
- A verified synthetic Keycloak account outside the allowlist returned `invitation_required`. The same account on the temporary allowlist authenticated through PKCE and used the Secure/HttpOnly app cookie. The live API signed a browser-origin upload, the queue parsed 218 IFC elements, the API served a signed GLB, and a separate bundled sample produced a complete BoQ. The account and temporary allowlist entry were removed and the test organisation went through ordinary deletion.
- Private readiness, queue grants and configured worker limits passed with Postgres migration v14. Run [verify-live.sh](../../ops/pilot/verify-live.sh) only from a controlled verification window. It briefly recreates the API to add and remove its synthetic allowlist entry.
- Initial owner enrollment, external SMTP delivery, provider-side session revocation and independent off-host Boqlet backup/restore still require qualification. Boqlet backups and recovery are separate from Narudzbe's. Preserve the Postgres databases, object volume and private runtime configuration together. Use a distinct backup destination and restore onto disposable volumes before relying on recovery for real pilot data.
