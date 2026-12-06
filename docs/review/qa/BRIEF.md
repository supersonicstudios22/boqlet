# Brief for the QA area agents (QA run of 2026-12-06)

You are one of several QA agents executing `docs/review/QA-PLAN.md` on boqlet, one area each, in parallel. The
orchestrating session merges your results into `docs/review/QA-REPORT.md`. Your prompt names your area, its
scenarios and any area notes. This brief is the same for everyone.

## Read first

1. `docs/review/QA-PLAN.md`: the top sections (Assumptions, How to execute, IFC inputs, Not applicable, the
   disagreements) and **every scenario of your area**.
2. `docs/review/qa/README.md` and `docs/review/qa/scripts/lib/qa.mjs` (the shared helpers: use them; add your own
   helpers in your scripts, never edit `qa.mjs`: other agents are using it).
3. The docs your scenarios cite: `docs/product/` (features, flows, screens, plans-and-limits, known-limitations),
   `docs/domain/` (permissions, state machines, business rules), `packages/api/openapi.yaml` for request shapes.
4. `docs/review/GAPS.md` §3 "Skipped by decision" and the two blocked gaps G-027 and G-055.

## What is running (do not restart, rebuild or reset it)

- API `http://localhost:8080/api/v1` (Java, native sign-in), engine worker (one job at a time, as the pilot; jobs of
  every agent share this queue: allow up to 15 minutes per parse or run, and prefer small samples when the scenario
  allows), PostgreSQL (`qa.sql()`), MailHog `http://localhost:8025`, storage `http://localhost:8333`.
- The app, a **production build** on `http://localhost:3000` (`/api/v1` proxied to the API).
- Never run `npm run local:reset`, `local:down`, `local:up`, `docker compose restart/stop`, or a new `next build` /
  `next start` on :3000, unless your area notes say you may (ROB and PRC only).
- The database holds earlier sessions' data. Make your own people and orgs with `qa.person(...)` and
  `qa.createOrg(...)`, prefixed `qa-<area>`; finish the org's setup wizard with `qa.finishSetup` unless the scenario
  tests the wizard; put the org on the plan the scenario needs with `qa.setPlan(orgId, "team")`.
- Shared state: platform settings (public sign-up, idle expiry, support email, legal texts, plans) are global. Change
  them only when a scenario requires it, and put them back. Never `DELETE FROM native_auth_limits` wholesale: use
  `qa.forgetAddressLimits()` (address buckets only) when a sign-in answers 429 for a reason that isn't your test.
- The platform admin is shared (`qa.platformAdmin()`, `qa.adminCall()`); a sign-in as the admin takes over the
  others' admin session, so use `qa.adminCall`, which re-signs on 401. A scenario that tests the admin's own sign-in
  or second factor uses its own admin account (make one with `qa.person` and set `platform_role = 'admin'` in SQL).
- Moving stored time: allowed where a scenario step says so (expiry, trials, purge). Only on your own rows.

## How to work

- **Execute every scenario for real**: Playwright for the UI (`import { chromium, firefox, webkit } from
  "playwright"`, headless), `qa.call`/`qa.must` for the API, `qa.sql` for database state, `qa.mailsTo`/`qa.waitMail`
  for email, `qa.containerLog` for logs. Reading code is for locating a cause, never instead of running the step.
- **One script per scenario or small group** in `docs/review/qa/scripts/`, named by scenario ID, e.g.
  `QA-S-020-org-matrix.mjs` or `QA-S-024-025-project-matrix.mjs`. Each script is self-contained (makes its own data),
  prints `PASS`/`FAIL` per check via `qa.checks(id)`, ends with `QA-S-xxx: PASS|FAIL`, and exits 1 on a failure.
  It must still run after the bug is fixed: that is how `/fix-qa` confirms a fix. Run it, and keep its output.
- **Evidence**: screenshots with `qa.shot(page, "QA-S-xxx-what")` (into `docs/review/qa/screenshots/`); small JSON
  with `qa.evidence("QA-S-xxx-what", data)`; log excerpts and command output pasted (short) into your results.
- **Console and network**: every UI script uses `qa.signedInContext` and checks `ctx.qa.problems()`; console errors,
  page errors, failed requests and 5xx answers on a screen are findings (low unless they break something).
- **Be exhaustive and precise.** Record every bug at every severity, and record what passed. Test the boundaries the
  scenario names and the obvious neighbours (double submit, empty, very long, Unicode, decimal comma, wrong role).
- **Not bugs:** items of GAPS.md §3 "Skipped by decision"; the plan's "Not applicable" list; behaviour documented
  in `docs/product/known-limitations.md` (note it as "known limitation" in Notes; it is a bug only if it loses data,
  gives wrong quantities or opens a security hole). A failure caused by blocked G-027 or G-055 is linked, not a bug.
- **Do not change application code, docs or anything outside** `docs/review/qa/scripts/QA-S-*` (your own),
  `docs/review/qa/results/<AREA>.md`, `docs/review/qa/evidence/` and `docs/review/qa/screenshots/`. Do not commit or
  push: the orchestrator does. Do not create git branches or stashes.
- **Write your results file as you go** (after each scenario), so nothing is lost if you run out of time or context.
  Keep tool output short (tail, grep); don't print whole pages, logs or JSON dumps into your context.

## Severity

- **critical**: data loss, wrong quantities, a security or isolation hole (another org's data, a role doing what
  it may not), or a crash/500 on a main flow (sign-in, upload, run, sheet, export, share).
- **high**: a main flow broken or wrong without a workaround; a permission shown but refused (or the reverse) on a
  main flow; an export that disagrees with the screen.
- **medium**: a secondary flow broken, a wrong or missing message, a workaround exists, a 500 on a side path.
- **low**: cosmetic, copy, layout, console noise, minor accessibility.

## Results file: `docs/review/qa/results/<AREA>.md` (exactly this shape)

```markdown
# QA results · <AREA> · <area name>

Agent: wave <n>, 2026-12-06. Stack: main at 0be8ff1b, production app build, local Docker backend.

## Scenario results

| Scenario | Title | Result | Evidence | Bugs | Notes |
|---|---|---|---|---|---|
| QA-S-001 | Public sign-up while it is open | pass | `scripts/QA-S-001-sign-up.mjs` (9/9); `screenshots/QA-S-001-onboarding.png` | — | |
| QA-S-002 | … | fail | `scripts/…` (5/7) | AUTH-1, AUTH-2 | |
| QA-S-003 | … | blocked | — | — | needs an OIDC provider; not available locally |

Result is exactly `pass`, `fail` or `blocked`. A scenario that passes with only low findings is `fail` (it has bugs).

## Bugs

### <AREA>-<n> · <one-line title stating the defect>
- **Severity:** critical | high | medium | low
- **Role:** <role(s) affected>
- **Scenario:** QA-S-xxx[, QA-S-yyy]
- **Related gap:** — | G-xxx
- **Steps to reproduce:** 1. … 2. …
- **Script:** `docs/review/qa/scripts/QA-S-xxx-….mjs` (the check that fails: "…")
- **Expected:** …
- **Actual:** …
- **Evidence:** output excerpt, `screenshots/….png`, log lines, DB rows, HTTP status and body
- **Suspected cause:** `path/to/file.ext:123` and why (search the code once you have reproduced it)
- **Suggested fix:** …
- **Regression test:** the test to add (layer and file, e.g. a Java test in `services/api/src/test/...`, a shared
  scenario in `tests/scenarios/...`, an e2e-java spec, an engine test)

## Notes

Assumptions, known limitations observed (with their known-limitations line), timings under load, what was skipped
and why, platform settings changed and restored.
```

## When done

Reply with a short summary (under 300 words): scenarios pass/fail/blocked, each bug's id, severity and title, and
anything the orchestrator must know (settings you could not restore, scenarios that need another wave).
