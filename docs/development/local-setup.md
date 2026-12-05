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
  ([engine dependencies](engine-dependencies.md)).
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
A new account makes its organisation in onboarding; the sample project gives a Duplex BoQ.

The first `local:up` builds the images and takes several minutes (Maven and the engine's
dependencies download). Later starts take seconds; they rebuild only what changed.

## Commands

`npm run local:demo`, `local:up`, `local:down` (keeps data), `local:reset` (deletes data), `local:user -- <email>`,
`local:admin -- <email>`, `local:check`, `local:status`, `local:logs -- [service]`: what each does is in
[commands.md](commands.md#run-the-product). `local:up` rebuilds the API and engine images from the
working tree, so run it again after changing `services/api` or `engine`.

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
