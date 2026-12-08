# Spring Boot 4 and Jackson 3: the migration's report

Roadmap item 16's first migration (D312), carried out on 7 and 8 December 2026 from the brief
`SPRING_BOOT_4_PROMPT.md`. The decision is [D325](../decisions.md). Nothing changed on the wire.

## What went out

Both phases, as two commits, pushed together:

1. `build(api): Spring Boot 4.2.0 on Jackson 2 (roadmap item 16)`: the framework alone, with Boot 4's
   Jackson 2 bridge, so that a failure could be told from a Jackson one.
2. `build(api): Jackson 3 (roadmap item 16)`: the bridge removed.
3. `docs: Spring Boot 4 and Jackson 3 (D325)`: this report, the decision, the docs that named the old versions.

## Versions

| | Before | After |
|---|---|---|
| Spring Boot | 3.5.16 | 4.2.0 |
| Spring Framework | 6.2.19 | 7.1.0 |
| Spring Security | 6.5.11 | 7.2.0 |
| Jackson | 2.21.4 | 3.1.8 (`tools.jackson`; annotations stay `com.fasterxml.jackson.annotation` 2.21) |
| nimbus-jose-jwt | 9.48 | 10.9.1 (the version spring-security-oauth2-jose 7.2.0 uses) |
| Tomcat | 10.1.55 | 11.0.27 |
| Flyway | 11.7.2 | 12.11.0 |
| Hibernate Validator | 8.0.3 | 9.1.6 |
| HikariCP | 6.3.3 | 7.1.0 |
| PostgreSQL driver | 42.7.11 | 42.7.14 |
| Micrometer, Micrometer Tracing | 1.15.12, 1.5.12 | 1.18.0, 1.8.0 |
| OpenTelemetry | 1.49.0 | 1.68.0 |
| Logback | 1.5.34 | 1.6.6 |
| JUnit, Testcontainers (tests) | 5.12.2, 1.21.4 | 6.1.3, 2.0.5 |
| openapi-generator | 7.28.0 | 7.28.0, now with `useSpringBoot4` and `useJackson3` |
| Java | 21 | 21 |

## What changed, and why

Sources: the [Spring Boot 4.0 migration guide](https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-4.0-Migration-Guide),
the [4.1](https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-4.1-Release-Notes) and
[4.2](https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-4.2-Release-Notes) release notes, the
[Spring Security migration pages](https://docs.spring.io/spring-security/reference/migration/index.html) and
[Migrating to Jackson 3](https://github.com/FasterXML/jackson/blob/main/jackson3/MIGRATING_TO_JACKSON_3.md).

### Phase 1: Spring Boot 4.2 (on the Jackson 2 bridge)

| Change | Why |
|---|---|
| `spring-boot-starter-web` is `spring-boot-starter-webmvc`; `spring-boot-starter-flyway`, `spring-boot-starter-webmvc-test` and `spring-boot-micrometer-tracing-opentelemetry` added | Boot 4 is modular: Flyway, MockMvc and tracing are not found without their modules. The tracing module is taken, not `spring-boot-starter-opentelemetry`: the starter also brings the OTLP metrics registry, which would start pushing metrics. |
| Imports moved: health (`boot.health.contributor`, `boot.jdbc.health`), Flyway (`boot.flyway.autoconfigure`), `ErrorController` (`boot.webmvc.error`), `UserDetailsServiceAutoConfiguration` (`boot.security.autoconfigure`), `AutoConfigureMockMvc` (37 tests) | The same classes in their modules' packages. |
| `server.error.include-message` is `spring.web.error.include-message` (still `never`); the error path is read from `spring.web.error.path` | Renamed in Boot 4; the old key is an error at start. |
| `management.otlp.tracing.endpoint` is `management.opentelemetry.tracing.export.otlp.endpoint`, so the variable is `MANAGEMENT_OPENTELEMETRY_TRACING_EXPORT_OTLP_ENDPOINT` | Renamed in Boot 4. The pilot's configuration (`ops/pilot/compose.yaml`, the workflows) never set it, so only the docs and a comment changed. |
| `server.forward-headers-strategy` kept | Deprecated in 4.2 (it still works); the pilot sets it through `BOQLET_FORWARD_HEADERS_STRATEGY`, and renaming a setting the pilot depends on is its own change. |
| nimbus-jose-jwt 10.9.1; its Dependabot ignore removed | Spring Security 7's version. |
| Testcontainers 2 artifacts (`testcontainers-postgresql`, `testcontainers-junit-jupiter`) and the non-generic `PostgreSQLContainer` (50 tests) | Testcontainers 2 renamed both. |
| Two test helpers (`NativeSignIn.as`, `NativeWorkerTest.auth`) are generic over the request builder | Spring 7's multipart builder is no longer a subtype of the plain one. No assertion changed. |
| Error Prone's excluded path is `.*generated-sources.*` | The compiler plugin Boot 4 manages (3.16) passes the argument differently and the old pattern no longer parsed. The same sources are excluded. |

### Phase 2: Jackson 3

| Change | Why |
|---|---|
| `spring.jackson.use-jackson2-defaults: true`, with parameter names detected, surrogate pairs written as two escapes, and Jackson 2's limits (nesting 1000, strings 20 million) | Jackson 3 changed defaults; these are the ones the flag does not restore. Found by running the same probes on Jackson 2.21.8 and 3.1.8 and comparing the output. |
| An object with a constructor without arguments is made with it (`Lenient.CONSTRUCTORS`, set on both mappers) | Jackson 3, once it reads parameter names, takes a class's other constructor even when it has one without arguments. Every generated model has both, so a field left out of a request would have arrived as null instead of "not given", and the fields of every answer would have been written in another order. Found by the suite: a run's lines page no longer matched its stored text byte for byte (`NativeWorkerTest.verifyLargeRunPages`). `LenientTest` now holds it. |
| `db/Lenient`: 750 calls of `asText`, `asInt`, `asLong`, `asDouble`, `asBoolean`, `textValue`, `intValue`, `longValue`, `doubleValue`, `decimalValue`, `booleanValue`, `numberValue`, `canConvertToLong` in 154 files go through it | In Jackson 3 these throw, or answer "" for null, where Jackson 2 answered a default ("null", 0, false). `Lenient` answers what Jackson 2 did. `LenientTest` compares it with 1,710 answers recorded from Jackson 2.21.8. |
| Packages `tools.jackson.*`; `fields()` is `properties()`, `isTextual()` is `isString()`, `TextNode` is `StringNode`, `JsonProcessingException` is `JacksonException` | Renamed in Jackson 3. |
| Every `catch (IOException)` around a read or a write keeps its handling (also catches `JacksonException`, or the call goes through `Lenient.write`) | Jackson 3's exceptions are unchecked; without this a bad document would have become a 500 where it was handled. |
| `ApiErrors` and the event stream look for the cause under Spring's wrapper (`Lenient.ioFailure`) | Spring 7's Jackson 3 converter wraps every Jackson failure, the stream's own included: the 413 for a too-large body, the 400 for an unknown field and the silent end of a stream whose reader left depend on finding the cause. |
| Whole-number checking of request bodies (`WholeNumbers`) is a converter customizer | Boot 4 builds the converters differently; the behaviour (`1.5` for an integer field is a 400) is the same and its test is unchanged. |
| The generated API uses Jackson 3 (`useJackson3`) and `JsonNullableJackson3Module` | The generator's and jackson-databind-nullable's Jackson 3 support. |
| Own mappers (`new ObjectMapper()`) are `Lenient.mapper()` | One configuration for every mapper outside Spring's. |

## Checks

All with the CI variables (`docs/testing/README.md`) on this machine, which another job shared (heavy runs took turns).

| Check | Result |
|---|---|
| Phase 1, `mvn verify` | 327 tests, 1 failure: the shared scenario F04-AC2 "a cached parse takes under 10 s" took 11.7 s while other test classes ran beside it. Rerun alone: green. Run jobs on this machine took about 2 s each that evening under Boot 3 as well (0.2 s in the morning), so it was load, not the migration. |
| Phase 2, first `mvn verify` | 329 tests, 1 real failure: a large run's lines came back with their fields in another order, because Jackson 3 builds an object through its implicit constructor even when it has a default one (`allowImplicitWithDefaultConstructor`); that also changed how request models are made. Pinned off in `Lenient` and Spring's mapper, with a `LenientTest` case. |
| Phase 2, rerun | 330 tests, 0 failures, 2 skipped. |
| Final, both phases rebased onto `main` (`6ba88ce1`, batch 7) | 331 tests, 0 failures, 2 skipped: Java tests, the contract suite, the shared scenarios and the browser smoke. |
| API image | `docker build --file services/api/Dockerfile .` builds; the previous release's image (v1.0.0) builds too. |
| Previous release's API on the current schema | `scripts/ci-rollback-check.sh`: passes. |
| `compare-baseline --layer stack`, on a stack of its own (`COMPOSE_PROJECT_NAME=boqlet-boot4`, fresh volumes) | 42 differences, all one kind: the rule sets' version label in three workbook cells per run ("As modelled v9" → "v1"), because a fresh database seeds the system presets at version 1 while the baseline was captured on a stack whose presets had been synced to version 9. Every run: lines +0 −0 ~0, questions +0 −0 ~0. No quantity, unit, line, question or other cell moved. The baseline was not recaptured (it stays the main stack's). |
| `npm run test`, `npm run build:app` | Not run: nothing outside `services/api` and docs changed. |

The baseline tool reaches the database under the Compose project `boqlet-local`; for this run it was pointed at
`boqlet-boot4` by a local edit that was not committed.

## Decisions taken without asking

- **Both phases ship.** Phase 2's checks were all green, so the bridge did not have to stay.
- **Pin Jackson 2's meanings, do not adopt Jackson 3's** (D325): stored documents are read through these accessors.
- **OpenRewrite's recipe was run and not used.** `UpgradeSpringBoot_4_0` targets 4.0, also rewrote to Jackson 3 in the
  same pass and added `@DependsOnDatabaseInitialization` to three beans that do not need it; Phase 1 was done by
  hand from its diff and the migration guide.
- **`server.forward-headers-strategy` stays** although deprecated (above).
- **Phase 1's stack baseline, image build and rollback check were not run on their own**: Phase 1 is never deployed
  alone (the two commits go out in one push and CI runs on the last), and Phase 2's runs of the same checks cover
  everything Phase 1 changed. Phase 1 had its full Java suite.

## What was left

- Hibernate Validator 9 logs HV000271 and HV000272 once at start, for the generated `@Valid` on optional
  (`JsonNullable`) fields. Harmless; it goes when the generator stops writing the annotation there.
- `server.forward-headers-strategy` is deprecated: rename it with `BOQLET_FORWARD_HEADERS_STRATEGY`'s mapping
  when Boot removes it.
- Two decimal nodes of different scale are no longer equal in Jackson 3; no code compares them.
- `Lenient` can be thinned call by call where a caller is known to hold the right node type.
- Reading the next nightly is left to the owner.

## CI and deploy

The CI run of the push that carries this report is the check of record; the deploy to booqlet.com follows it (P51).
The read-only checks after the deploy (health, readiness) are in the changelog row; the sign-in, run and export
walk-through on the pilot was not done, to create no accounts there. Reading the next nightly is left to the owner.
