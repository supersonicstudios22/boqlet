# boqlet QA report

**Run:** 2026-12-06, on `main` at `0be8ff1b` (v1.0.0 plus the gap run), local Docker stack (Java API, engine worker, PostgreSQL, SeaweedFS, MailHog) with the app as a production build on :3000. Plan: [QA-PLAN.md](QA-PLAN.md). Scripts, raw results and evidence: [qa/](qa/README.md). This is step 3 of 4; `/fix-qa all` works through the tracker in section 2.

## 1. Summary

**Verdict: not ready to widen the pilot until the four critical bugs are fixed; the core holds.** {{RUN}} of {{SCENARIOS}} scenarios were executed, {{PASS}} passed ({{PASSRATE}} %), {{FAIL}} found at least one bug and {{BLOCKED}} are blocked. {{BUGS}} bugs are open: **{{CRITICAL}} critical, {{HIGH}} high, {{MEDIUM}} medium, {{LOW}} low** ({{RAW}} write-ups by the area agents, merged where several areas met the same defect).

What is wrong, most important first:

1. **One firm, or anyone holding a share link, can stop the platform for everyone** (BUG-001, BUG-004). A long "Import lines" holds a platform-wide advisory lock for minutes; the API's ten database connections run out and every org's sign-in, upload, Generate and new BoQ answer 500. It happened during this run (07:53–07:57 UTC, a 5,000-row import) and took down eight agents' scripts at once. **A share link does the same without an account** (BUG-004): twelve parallel reads of one share link use up the same ten connections, and the whole API stalls for 30 seconds, then answers 500.
2. **A typed quantity can be saved a thousand times too small** (BUG-002): `1,234` in an English-format firm, or `1.234` in a decimal-comma firm, is stored as 1.234; `1,234.56` is dropped without a word.
3. **Importing edits from Excel erases earlier edits** (BUG-003): the import replaces a line's whole stored edit, so a quantity edit and its reason are lost and an excluded line returns to the totals.
4. **Permissions with holes, inside one org** (high): an approver who was not chosen can end a review; a member gets round "leads and admins create projects" through the sample project.
5. **Work that disappears or can't be found** (high): an edit refused at session expiry is lost; an archived BoQ can't be found or restored in the app; a cleared name answer keeps applying.
6. **Plans applied wrongly** (high): the browser checks a model file against the public plan's size, so an org given a larger limit can't upload; and a plan paid through the provider keeps a running trial's end date, so the hourly job later drops the paying org to the fallback plan.

What held, with nothing found:

- **Isolation.** Every id-bearing API operation (174) called with another org's real ids answers as for an unknown id; the unauthenticated sweep, the share pages (28 probes) and the platform admin console (an admin sees no org content; a non-admin gets 404 on all 30 admin operations) leak nothing.
- **Quantities.** The Duplex equals the hand BoQ through the stack; every public sample S01–S12 equals its baseline line for line, the 65 MB file included; federated BoQs equal their single-model runs summed and the federation baselines; a different code list moves no quantity (CLAUDE.md rule 6); question ids are stable across runs, BoQs and model versions; a line traces to the same GlobalIds in the detail, the viewer, the API, the workbook and the IFC file.
- **Restarts and interruptions.** The API and the engine restarted mid-run, mid-parse, mid-edit and mid-export lose nothing; a refresh or a closed tab during a run changes nothing; an interrupted upload offers to resume, the 376 MiB file included; the email outbox keeps sending while another scheduled task is slow.
- **Immutability.** A confirmed BoQ refuses every write operation of the API (160 of 160), with approval on and off.
- **Accessibility.** axe finds no serious or critical violation on any screen, in three browsers.

### Checks before the run (Phase 0)

| Check | Result | Where |
|---|---|---|
| Typecheck (all workspaces), lint | pass | local |
| App build (`next build`, production) | pass | local |
| App unit tests | 827 passed (155 files) | local |
| Engine tests incl. the Duplex acceptance | 1,006 passed, 3 skipped (LibreOffice), 1 failed: `test_dependency_lock` (the local venv had `opentelemetry-api` 1.45.1, the lock 1.45.3); 3 of 3 passed after `npm run setup:engine` — the machine's drift, not the product's | local |
| Java tests (`mvn verify`) | 258 run, 0 failures, 9 skipped (the native suites, off without `BOQLET_NATIVE_*`) | local |
| `verify-quantities` | 36 OK, 2 KNOWN (S07's terrace slab in the floor area, documented) | local |
| `compare-baseline`, engine layer | no differences | local |
| `compare-baseline`, stack layer | {{STACK_BASELINE}} | local |
| LibreOffice workbook test, shared scenarios, browser smoke against Java, contract, core without the pricing module, previous release on the current schema | pass | CI run 47539791849 on `0be8ff1b` |
| Nightly: UI and API performance budgets, the pricing module suite | pass (run 47539809491, a manual dispatch after `0be8ff1b`); the scheduled nightly 47510763555 failed in the pricing suite ("no vendor invitation mail"), before `0be8ff1b` moved the scheduled tasks to a pool | CI |
| Playwright headless | Chromium 158, Firefox 159, WebKit 27.2 launch | local |

### How the run went, and what that means for the numbers

- **Three waves of area agents** on one machine (eight, then five and a rerun pass, then robustness alone), each area with its own orgs and people. 203 scenario scripts are in `docs/review/qa/scripts/`, one per scenario or group, each re-runnable.
- **The pricing module was not tested**: the owner decided during the run to skip it (it is optional and off in the pilot). Its 12 scenarios (QA-S-199–QA-S-210) and the with-module half of QA-S-198 are `blocked` for that reason, not because of a defect.
- **The engine ran one job at a time**, as the pilot does. With every agent creating orgs, the queue held 90 to 120 parses for most of wave 1 (waits of 10 minutes on average); timings from wave 1 are "under load" and say so. The reruns and wave 3 ran on a quiet stack.
- **The stall of 07:53–07:57 UTC** (BUG-001) killed scripts in every area running then; all were re-run afterwards and only the re-run results are reported.
- **Public IFC files only**: S01–S14, six more added by this run (S15–S20: Cyrillic data from a real exporter, an exporter unit-scale error, two revision pairs, a 376 MiB file) and derived edge files E01–E10, all in `docs/review/tools/fetch-samples.sh` and `make-edge-cases.py`.
- **Gaps:** no failure was caused by the two blocked gaps (G-027, G-055; the 4,000-line sheet's first row showed in 0.9–2.2 s here). One bug is a regression of a gap marked fixed: the BoQ header overlapping at 1440 px (G-041).
- **Where the plan and the documented product differ**, the agents tested the documented behaviour and said so (section 5): among them the denied-access audit rows (D189), a viewer previewing a draft (D97), the admin's org view staying out of the org's own log (F19), S03 and S09 not being apart in space, and a table name in QA-S-217.
