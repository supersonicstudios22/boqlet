# Completion audit and full QA run: IFC → BoQ app (Boqlet)

You are running an unattended session on the app in the current working directory. Earlier sessions reviewed the app, wrote `docs/review/BLUEPRINT.md` and `docs/review/PROGRESS.md`, and then worked through every work package.

This session does two things, in order:

1. **Completion audit:** verify that every blueprint item was actually delivered. Write the gaps to `docs/review/GAPS.md`.
2. **Full QA run:** design and execute a QA run covering every usage scenario, role and edge case. Write the bugs to `docs/review/QA-REPORT.md`.

The two files are worked through afterwards by the `/fix-gaps` and `/fix-qa` commands, so their format must follow the specs below exactly.

## Ground rules

- **Do not ask the owner any questions.** Use judgement, and record assumptions in the files.
- **Do not fix anything in this session.** Do not change application code. Write only to `docs/review/`, except where the QA steps below say otherwise.
- **Commit directly on `main`.** No branches, no PRs, never push.
- **Don't trust PROGRESS.md.** A package marked done is a claim to verify, not a fact. Check the code, the running app and the acceptance criteria.
- **Every entry needs evidence:** `file:line`, steps to reproduce, a screenshot, a log excerpt, or a command with its output.
- **Be exhaustive.** Record every gap and every bug at every severity. Also record what was verified as working, so the files show what was covered and not only what failed.

## Phase 0: setup

1. Read `BLUEPRINT.md` (including its coverage table and the "keep and reinforce" list), `PROGRESS.md`, `00-context.md` and the git log since the `review/blueprint` work.
2. Bring the full stack up locally: frontend, backend, engine, and any database or services. Run `docs/review/tools/fetch-samples.sh`. Make sure Playwright works headlessly.
3. Run every check and record the results:
   - tests, lint, type-check and build for every package
   - `compare-baseline`
   - `verify-quantities`

## Part 1: completion audit → `docs/review/GAPS.md`

Spawn verifier subagents in parallel, one per blueprint phase (A, B, C, D), or split further if a phase is large. Each verifier gets the blueprint items for its phase, the matching `PROGRESS.md` entries and the related commits. **For every item, it checks the code and the running app against the item's acceptance criteria and its tests.** It assigns one status:

- `done`: every acceptance criterion met, the tests exist and pass, and the behaviour is confirmed in the app
- `partial`: some criteria met
- `missing`: not implemented
- `deviated`: implemented differently from the plan. Record whether the deviation is acceptable (with reasoning) or needs work.
- `regressed`: was working, now broken
- `untested`: works, but the planned tests are missing or don't really test it

You (the main session) also check the following:

- **Feature matrix:** every row marked missing or partial in `00-context.md` is now built.
- **Keep and reinforce:** every item on that list still works.
- **Baseline differences:** every difference `compare-baseline` reports is matched by an intended change recorded in `PROGRESS.md`. Anything unexplained is a `regressed` gap.
- **Quantity accuracy:** `verify-quantities` passes on all samples.
- **Discovered items:** new items found during the packages were planned and delivered, not lost.
- **Split packages:** packages that were split have all their parts completed.
- **Leftovers:** no TODO, FIXME, stub or placeholder code was left behind by the packages. The intended payment-provider stub is the one exception.

### GAPS.md format

1. **Summary:** counts by status and by phase, and overall verdict.
2. **Verified done:** a compact table of item ID, title and evidence. These are not worked on.
3. **Gap tracker table** (the `/fix-gaps` command reads and updates this). Columns:
   - `ID` (`G-001`…)
   - `Source` (blueprint item ID, feature-matrix row or check name)
   - `Title`
   - `Type` (partial / missing / deviated / regressed / untested / leftover)
   - `Severity` (critical / high / medium / low)
   - `Depends on` (other G-IDs)
   - `Status`: starts as `open`; later `in progress`, `fixed` or `blocked`
   - `Commit`: empty for now
4. **Gap details:** one section per gap, headed with its ID. Each section covers:
   - what the blueprint expected
   - what actually exists, with evidence
   - what exactly is missing or wrong
   - the fix approach
   - files and areas affected
   - acceptance criteria
   - tests to add or update
   - effort (S/M/L)
5. **Order of work:** the tracker sorted by dependencies first, then severity.

Commit `GAPS.md` before starting Part 2.

## Part 2: full QA run → `docs/review/QA-PLAN.md` and `docs/review/QA-REPORT.md`

### Step 1: design the plan

Build a scenario matrix in `QA-PLAN.md`. Derive it from the docs, `BLUEPRINT.md`, the actual routes, API endpoints and UI screens in the code, and the data model. Every screen, endpoint, state transition and permission must be reached by at least one scenario. Cover at least:

- **Roles and access:**
  - every role the app defines (e.g. org owner/admin, member, any read-only role)
  - a user who belongs to several orgs
  - a user removed from a project or org mid-session
  - a non-member trying to reach another org's or project's data by UI, URL and direct API calls
  - an unauthenticated user
  - expired sessions
- **Personas end to end:**
  - casual one-time user: sign up → first BoQ → export
  - quantity surveyor: custom rulesets, parameter tuning, classification mapping, naming dictionary, review queue, revisions, merging, traceability to GUIDs
  - team lead: org setup, invites, seats, shared libraries, consistency across members, audit trail
  - designer-level UI checks: states, dense tables, keyboard use, accessibility
- **Full lifecycle of every entity:** create, read, update, delete, versioning and immutability rules for user, org, project, IFC file, run, BoQ, merged BoQ, and library items (presets and custom).
- **Runs:** every run state and transition, including pending review, plus blocked, cancelled, failed and retried runs. Two runs at once on the same project. Re-running an unchanged file.
- **Merging:** automatic and manual/selective, conflicting lines, merging runs with different rulesets or classifications.
- **Subscription logic with the stub provider:** seat limits, IFC-processing quota reached or exceeded, quota reset, plan changes.
- **IFC inputs:**
  - every sample, both IFC2x3 and IFC4, the large file and the malformed file
  - an empty file, a wrong file type renamed to `.ifc`, a duplicate upload, very long file names, and Unicode and Serbian characters in names and data
  - missing quantity sets, odd units, elements without materials
- **Data entry:** validation for every form, boundary values, decimal comma vs decimal point, negative and zero quantities, very long text, pasted content.
- **Export:** every format, checked against the on-screen BoQ for matching totals, grouping and units.
- **Robustness:**
  - refresh, back button and closing the tab during uploads and runs
  - restarting the backend or engine mid-run
  - slow network
  - concurrent edits by two users on the same BoQ or library
  - double-clicked submit buttons
- **Performance:** the large file, and a BoQ with thousands of lines (scroll, filter, sort, edit).
- **Cross-cutting:**
  - responsive layouts at mobile, tablet and desktop widths
  - Chromium, Firefox and WebKit through Playwright
  - accessibility checks (axe), with no console errors
  - no failed network requests on any screen
  - server logs free of unhandled errors

Each scenario gets an ID (`QA-S-001`…), area, role, preconditions, steps, expected result and priority.

### Step 2: execute

Spawn QA subagents in parallel, one per area of the plan (e.g. auth and access, org and team, projects and files, runs and review queue, rules and libraries, BoQ editing and grouping, merging, export, subscription, robustness and performance, UI and accessibility). Each one:

- **Executes its scenarios for real:** Playwright for the UI, direct HTTP calls for the API, plus checks on database state where useful. Code reading is not a substitute.
- **Saves its executable scenario scripts** to `docs/review/qa/scripts/`, one per scenario or group, named by scenario ID. These scripts are how `/fix-qa` reproduces a bug and confirms its fix later.
- **Collects evidence:** screenshots into `docs/review/qa/screenshots/` and relevant logs.
- **Records a result for every scenario:** pass, fail or blocked.
- **Uses fresh test data,** created through the app or seed scripts, and cleans up after itself so the agents don't interfere with each other. Agents that need shared state must use separate orgs.

### Step 3: report

Merge the results, remove duplicate bugs, and link any bug that is already covered by a gap (`See G-xxx`). Write `QA-REPORT.md`:

1. **Summary:** scenarios run, passed, failed and blocked, by area; bug counts by severity; overall verdict.
2. **Bug tracker table** (the `/fix-qa` command reads and updates this). Columns:
   - `ID` (`BUG-001`…)
   - `Title`
   - `Severity`: critical = data loss, wrong quantities, security, or a crash on a main flow; high; medium; low
   - `Area`
   - `Role`
   - `Scenario` (`QA-S-` IDs)
   - `Related gap`
   - `Status`: starts as `open`; later `in progress`, `fixed`, `blocked` or `cannot reproduce`
   - `Commit`: empty for now
3. **Bug details:** one section per bug, headed with its ID. Each section covers:
   - steps to reproduce
   - the script that reproduces it
   - expected and actual results
   - evidence
   - the suspected cause, with `file:line` if found
   - a suggested fix
   - the regression test to add
4. **Scenario results:** the full list of scenarios with their results and links to evidence.

Add `docs/review/qa/screenshots/` to `.gitignore`. Commit the scenario scripts and both QA files.

## Finish

- Check that every blueprint item has a status in `GAPS.md`, and that every scenario in `QA-PLAN.md` has a result in `QA-REPORT.md`.
- Commit on `main`.
- Print a short summary: gap counts by type and severity, bug counts by severity and area, scenario pass rate, and the commands to run next. Run `/fix-gaps` first, then `/fix-qa`.
