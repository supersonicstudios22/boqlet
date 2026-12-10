# Boqlet API

The Java backend: Java 21, Spring Boot 4.2, Spring JDBC, Flyway and PostgreSQL. It owns accounts, orgs,
projects, the BoQ and its versions, storage access and the job queue; it sends parse, run, preview and
export jobs to the Python engine worker and never computes a quantity itself. Its routes are generated
from the HTTP contract `packages/api/openapi.yaml` and served under `/api/v1`. The optional pricing module
lives in `com.boqlet.pricing`.

## Build and test

From the repository root:

```bash
mvn -f services/api/pom.xml verify
```

The build regenerates the HTTP interfaces and DTOs from the contract, compiles with Error Prone and runs the
tests; the integration tests start PostgreSQL, object storage and MailHog in temporary containers, so a running
Docker daemon is needed. With the `BOQLET_NATIVE_*` variables set, `verify` also runs the shared contract and
scenario suites and the browser smoke against this Java API, as CI's `api` job does: the variables, how to set
them and how long it takes are in [docs/testing/README.md](../../docs/testing/README.md#how-to-run-each-layer).
Which changes need the full run: [workflow.md](../../docs/development/workflow.md#which-checks-a-change-needs).

## Run it

The usual way is the whole local backend in Docker: `npm run local:up` builds this service's image
(`Dockerfile`, Maven inside Docker) and starts it with PostgreSQL, object storage, MailHog and the engine
worker (`ops/local/compose.yaml`).

To run your own jar, stop the `api` container and start
`java -jar services/api/target/boqlet-api.jar` with the variables of the `api` service in `ops/local/compose.yaml`,
pointed at the published ports ([local setup](../../docs/development/local-setup.md#working-on-one-part)). The
minimum is `BOQLET_JDBC_URL`, `BOQLET_DB_USER` and `BOQLET_DB_PASSWORD`; the port is 8080 unless
`BOQLET_API_PORT` says otherwise. Health: `/actuator/health/liveness` and `/actuator/health/readiness`
(readiness includes PostgreSQL).

## More

| Topic | Doc |
|---|---|
| Every environment variable and its default | [local-setup.md](../../docs/development/local-setup.md#environment-variables) |
| Packages, cross-cutting concerns, key flows, backend tests | [backend.md](../../docs/architecture/backend.md) |
| The contract, codegen and API conventions | [api.md](../../docs/architecture/api.md) |
| Jobs, the queue and its database grants, workers, storage | [jobs-and-worker.md](../../docs/architecture/jobs-and-worker.md) |
| Sign-in, sessions, two-step sign-in, rate limits, shares | [security.md](../../docs/architecture/security.md) |
| Core and modules (the pricing module) | [modules.md](../../docs/architecture/modules.md) |
| The pilot: deploys, setup links, platform admins, backups | [pilot.md](../../docs/operations/pilot.md) |
