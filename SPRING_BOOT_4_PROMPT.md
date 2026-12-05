# Spring Boot 4 migration: the API (`services/api`)

You are running an unattended session on the repo in the current working directory. The API runs **Spring Boot
3.5.16** (Spring Framework 6, Spring Security 6.5, Jackson 2). Boot 3.5's free support has ended or is about to
(check the date on spring.io), so move it to the **latest Spring Boot 4.x** (4.2.0 on 2026-12-05). This is roadmap
item 16 and decision D312: a major upgrade is a planned migration with its own checks, not a Dependabot merge.

**Goal:** the API on Spring Boot 4 with every check green, **the same HTTP behaviour and the same JSON on the wire**,
pushed to `main` and deployed.

## Ground rules

- **Read first:** `CLAUDE.md`; `docs/development/workflow.md`; `docs/architecture/backend.md`, `security.md`,
  `contracts.md`; `docs/development/contract-changes.md`; `docs/testing/README.md`; decisions D209, D312 and DEC-390
  in `docs/decisions.md`.
- **Do not ask the owner any questions.** Use judgement and record every non-obvious call in the report (below) and,
  if it is a decision, in `docs/decisions.md` (next free D id).
- **No behaviour change.** The API's responses, status codes, headers, error bodies and JSON field names, formats and
  null handling stay exactly as they are. Anything the migration changes on the wire is a regression unless a
  recorded decision says otherwise.
- **Work in a detached worktree**, not in the main checkout: `git worktree add --detach <scratchpad>/boot4 main`, then
  `npm install` there. Commit there in logical steps (below). Never force-push, never push red.
- **Use only public IFC samples** (`docs/review/tools/fetch-samples.sh`) for any check that needs a model.
- **Attribution** on every commit, as the repo's other commits have it.

## Phase 0: preflight

1. `main` is clean and its last CI run is green. Docker is running (the native harness and the stack need it).
2. Note the current versions: `mvn -f services/api/pom.xml dependency:tree` (save it in the scratchpad) and the
   generated contract code's settings (`openapi-generator-maven-plugin`: `generatorName spring`, `useSpringBoot3`).
3. Look up, for the Boot 4.x you target: its release notes and migration guide, the Spring Security 7 migration
   guide, and Jackson 3's migration notes. Record the links in the report.

## Phase 1: Spring Boot 4 on Jackson 2 (one commit)

Keep Jackson 2 in this step so any JSON difference cannot come from it. Boot 4 can keep Jackson 2 through its
compatibility support (check the guide for the current module and property).

1. **Parent and BOM:** `spring-boot-starter-parent` to the 4.x you target. Let the BOM manage what it manages; drop
   explicit versions it now manages (keep a pin only with a comment saying why).
2. **Mechanical renames:** try OpenRewrite's Spring Boot 4 recipe (`rewrite-spring`, the `UpgradeSpringBoot_4_x`
   recipe; check its current name) in the worktree, then review its whole diff by hand. Revert anything it changed
   outside the migration.
3. **Modular starters:** Boot 4 splits auto-configuration into modules. In particular:
   - **Flyway is no longer configured from `flyway-core` alone:** add the Flyway starter, or migrations silently stop
     running. Check that `ApiFoundationTest` still applies every migration (V1 to the latest), and that the pricing
     module's own Flyway (`com.boqlet.pricing.PricingConfiguration`, `PricingSchema`) and the repeatable
     `R__Sync_system_presets` still run.
   - The web, JDBC, mail, actuator, validation and security starters, and the per-module **test** starters
     (`@WebMvcTest`, `@JdbcTest` and their slices moved).
   - Micrometer (Prometheus registry, OpenTelemetry tracing bridge and OTLP exporter): metrics and trace export keep
     working (the actuator endpoints the pilot scrapes; `docs/operations/`).
4. **Spring Security 7:** `com.boqlet.api.http.SecurityConfiguration` and anything else on `HttpSecurity`: removed
   APIs, changed defaults (CSRF, session, headers, the Origin check Java requires on every change). The native
   sign-in, sessions, MFA, SSO (`identity/sso/OidcClient`) and SCIM paths keep their behaviour.
   - **nimbus-jose-jwt 10:** the pom pins 9.48 for OidcClient's ID-token check. Move it to the 10.x that Spring
     Security 7 uses and remove its ignore rule from `.github/dependabot.yml`.
5. **Testcontainers 2** (the Boot 4 BOM brings it): artifact renames (`testcontainers-postgresql`,
   `testcontainers-junit-jupiter`) and package changes in the tests and `SuiteSupport`.
6. **Contract code:** the generator must produce code that compiles on Boot 4 (`useSpringBoot4` or its equivalent in
   the current `openapi-generator`). The `jackson-databind-nullable` and the pom's `replacefilter` for the scalar
   decision answer (DEC-390) must still hold: run the decisions save path in the harness.
7. **Everything else in the pom:** Error Prone, ArchUnit (`CoreArchitectureTest`: the core never depends on the
   pricing module, P36), Bouncy Castle, the AWS SDK, the antrun contract copy. Java stays 21.

**Checks for Phase 1** (all of them, in the worktree):
- `mvn -f services/api/pom.xml verify` with every CI variable (`docs/testing/README.md`: queue, resilience, shared
  scenarios, browser smoke; harness app port free-chosen, `BOQLET_TEST_TIME_FACTOR=2`).
- `npm run local:up` from the worktree, then `docs/review/tools/compare-baseline --layer stack`: **0 differences**.
- The API image builds: `docker build --file services/api/Dockerfile .`; and CI's "previous release's API on the
  current schema" job can still run (its steps in `.github/workflows/ci.yml`).
- `npm run test` and `npm run build:app` only if anything outside `services/api` changed.

Commit: `build(api): Spring Boot 4.x on Jackson 2 (roadmap item 16)`.

## Phase 2: Jackson 3 (one commit, only if Phase 1 is green)

1. Move `com.fasterxml.jackson.databind`/`core` to `tools.jackson.*` (the annotations stay in
   `com.fasterxml.jackson.annotation`). About 120 files import Jackson; `ObjectMapper` is in about 60 and `JsonNode`
   in about 80. Jackson 3's exceptions are unchecked (`JacksonException`): remove dead `try`/`catch` and `throws`,
   don't swallow anything that was handled before.
2. **Defaults differ in Jackson 3.** Compare and pin what the API relied on, in `application.yml` (`spring.jackson`)
   or the mapper's builder: dates and times (timestamps vs ISO strings), property order, `null` and empty values,
   enum handling, unknown and trailing properties, float handling. The wire format must not move.
3. The contract code and `jackson-databind-nullable` on Jackson 3: if either has no Jackson 3 version yet, **stop
   after Phase 1**, keep Jackson 2, and record what is missing in the report and in roadmap item 16.
4. Drop the Jackson 2 compatibility setting from Phase 1.

**Checks for Phase 2:** the same as Phase 1, all of them. Commit: `build(api): Jackson 3 (roadmap item 16)`.

## Phase 3: docs, push, deploy

1. **Docs:** a decision (next free D id) with the versions and anything chosen along the way; roadmap item 16 without
   Spring Boot; `.github/dependabot.yml` without the Spring Boot parent and nimbus-jose-jwt ignores;
   `docs/architecture/backend.md` (and any doc naming Boot 3, Spring Security 6 or Jackson 2); a row in
   `docs/changelog.md`; `docs/product/known-limitations.md` if a limitation changes.
2. **Push:** `git fetch`; if `main` moved, rebase and rerun the checks the incoming commits can affect. Push only when
   every check passed and the previous CI run on `main` is green: `git push origin HEAD:main` (it deploys to
   booqlet.com, P51).
3. **Watch** the CI run to the deploy. A job failing on Maven Central's `429` is G-062's case: rerun the failed job
   once. Any other red is a regression: fix it before anything else.
4. **After the deploy:** the pilot's health and readiness endpoints answer; sign in, open a project, run a BoQ on a
   public sample, export it. If the pilot misbehaves, `git revert` the migration commits and push the revert.
5. Read the next nightly's API job: p95 reads and the 50,000-line ingestion against their gates (D311).
6. Remove the worktree.

## Stop rules

- Phase 1 can't be made green with a reasonable change: don't push. Leave the commits in the worktree, write the
  report with what is left, and stop.
- Phase 2 isn't possible yet (a library without Jackson 3): push Phase 1 alone, as above.
- Never weaken, skip or delete a test to get green. A test that encoded Boot 3 behaviour on purpose is updated only
  with a recorded reason.

## Report

Write `docs/review/SPRING-BOOT-4.md`: the versions before and after, what changed and why (with the links from
Phase 0), each check's result, any decision taken, what was left for later, and the CI run and deploy. Commit it
with the docs in Phase 3.
