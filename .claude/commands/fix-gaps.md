---
description: Work through docs/review/GAPS.md and close the open gaps
argument-hint: "[next | all | G-001 G-004 ...]  (default: next)"
---

Work through the gap tracker in `docs/review/GAPS.md`. Arguments: `$ARGUMENTS`

## Which gaps

- **Empty or `next`:** the next open gap in the file's "Order of work" whose dependencies are all `fixed`. Do that one gap, then stop.
- **`all`:** every open gap, in "Order of work", across two parallel lanes (see "Running `all`"), until none are left.
- **One or more IDs (e.g. `G-003 G-007`):** only those, in dependency order. If a listed gap depends on an open gap you weren't given, do the dependency first and say so.

Skip gaps marked `fixed`. For gaps marked `blocked`, retry only if the blocker is now gone. Items GAPS.md lists as `skipped (decided)` are not gaps: never work on them here (reversing a recorded decision is the owner's call).

**Resuming.** A run can stop part-way (it did once, on a power cut). Before choosing gaps, look for work already done but not pushed: `git log origin/main..main`, `git log origin/main..lane2-gaps` (if that branch exists), `git worktree list` (stale lane and verify worktrees: remove them with `git worktree remove --force` once their commits are on a branch). A tracker row that says `fixed` with an empty Commit cell is committed but not yet pushed. Integrate and push those first, as a batch (below), then continue.

## For each gap

1. Read its details section in `GAPS.md`, plus the source blueprint item in `BLUEPRINT.md` and its notes in `PROGRESS.md`. Set its status to `in progress`.
2. Entry state: the tests of the area you are about to touch, green. The full suites were green at the last pushed batch; don't re-run them per gap.
3. Implement the fix approach until every acceptance criterion is met. If the planned approach turns out wrong, choose a better one and record why in the gap's section (and in `docs/decisions.md` if it is a decision).
4. Add or update the tests listed for the gap. The tests must fail without the fix and pass with it: prove it by running them against the unfixed code.
5. **Targeted checks only:** the new tests, the tests of the touched modules, and lint and type-check of each changed package. The slow shared checks run once per push batch, not per gap (owner's decision, 2026-12-02; BLUEPRINT.md §5.0's check economy, DEC-196). In the gap's Resolution note, list which slow checks the diff needs and which it can't affect, with the `git diff --stat` that proves it:
   - `verify-quantities` and the engine layer of `compare-baseline`: when an engine input changed (`engine/`, `presets/`, `packages/types/`, the baseline, the samples).
   - The stack layer of `compare-baseline`: when the API, the worker, the export or an engine input changed (after `npm run local:up`).
   - `mvn verify` with the CI variables (docs/testing/README.md): when `services/api`, the contract, `tests/scenarios` or the browser-smoke specs (`apps/app/e2e-java`) changed.
   - The full `npm run test` and `npm run build:app`: when `apps/app` or `packages/` changed.
   - **Exception:** a gap meant to change a quantity, an item text or anything in `docs/review/baseline/` runs its own `compare-baseline` runs (`--only …`), updates the baseline with `--capture` in the same commit for intended differences only, and names its runs' differences in its Resolution. Baseline gaps run one after another in lane 1 (they recapture the same files) and may share one push batch (DEC-341, narrowing DEC-74); that batch reruns the full engine and stack compare on the combined state before its push. Anything unintended is a regression: fix it before moving on.
   - Checks that can't run on a developer machine (the LibreOffice workbook test needs `soffice`; the `@perf` browser specs need `BOQLET_BROWSER_PERF` and a quiet runner): name them in the gap's section as "left to CI" and read their result after the push.
6. Confirm the behaviour in the running app with Playwright where the gap is user-facing.
7. Update `GAPS.md`: status `fixed`, a short "Resolution" note in the gap's section. Leave the Commit cell empty; it is filled when the batch is pushed. Anything new you discover becomes a new gap row (next free ID of your lane, status `open`, with a details section and an "Order of work" row), never silent extra scope. After every gap, per CLAUDE.md: a row in `docs/changelog.md`, known-limitations / feature status when they change.
8. Commit, one commit per gap, with the message `fix(G-xxx): <title>`. In a single-gap run (`next` or IDs), you are your own batch: run the slow checks your gap needs, fill in the Commit cell, and push as "Pushing a batch" says. In `all`, don't push; the orchestrator does.

For all testing, use only publicly available IFC files: the set from `docs/review/tools/fetch-samples.sh`, plus edge-case files generated from them by a committed script. If a fix needs a case the set doesn't cover, add another public file to `fetch-samples.sh` with its source URL and checksum. Never use private or hand-made models.

If a gap can't be finished (missing external dependency, needs an owner decision that judgement really can't settle), mark it `blocked` with the exact reason and what would unblock it. Then continue with the next gap. Don't ask questions.

## Running `all`

You are the orchestrator: keep context lean, don't edit code yourself, and spawn one fresh subagent per gap (or per lane-2 set). Brief each with the gap's ID, where to read its details, the steps above, the environment notes below and the lane rules. Check every result yourself: the commit exists and touches only what it should, the tracker row is updated, the working tree is clean.

**Two lanes, in parallel.** Within a lane, gaps run one at a time.

- **Lane 1, the main checkout, branch `main`:** the gaps that rebuild the local stack (`npm run local:up`), run the native e2e harness (its app port is 3100), change `services/api` or the contract, change the baseline, or depend on a gap in progress. Lane 1 follows "Order of work".
- **Lane 2, a git worktree:** the gaps that change only `apps/app`, docs or engine code that can't move the baseline, and need no stack rebuild. Lane 2 may run the native harness on its own app port (`BOQLET_JAVA_APP=http://localhost:3300`, every other port is free-chosen; DEC-371), never lane 1's 3100; while it does, lane 1 measures no timing or perf work. Give it a set of five to eight gaps at a time, chosen from the order so it never touches a file lane 1 is on. Create it by hand: `git worktree add -b lane2-gaps <scratchpad>/lane2 main`, then `npm install` in it. The Agent tool's `isolation: worktree` refuses on Windows when the drive-letter case differs. Lane 2 uses the local stack read-only (its own `next dev` on port 3200; never `local:up`, `dev:app`, `local:demo` or a docker restart), commits on `lane2-gaps` and never pushes.
- **Ids:** so the lanes don't collide, give lane 2 its own block for new gap ids (G-1xx above the highest existing) and for decision ids (a D-number block above lane 1's, for example the highest + 10).
- **Environment notes for every brief:**
  - Vitest runs through `node scripts/vitest.mjs`; plain `npx vitest` fails from Git Bash on the drive-letter case.
  - Local object storage allows CORS only from `:3000`, so model geometry won't load in another dev server.
  - MailHog catches local email.
  - Agents leave the stack up and healthy and report the test data they leave behind.

**Batching pushes.** Batches replace one push per gap (owner's decision, 2026-12-02). Each batch:

1. In a detached verify worktree (`git worktree add --detach <scratchpad>/verify main`, then `npm install` once; reuse it with `git checkout --detach <sha>`), start from `main`'s HEAD. Never rewrite `main`'s commits. Cherry-pick lane 2's new commits on top.
2. Conflicts come only in `GAPS.md` and `docs/changelog.md`. Resolve them by reading them, never blindly:
   - Pure additions (new changelog rows, new gap rows or sections): keep both.
   - Neighbouring tracker rows changed on both sides: take each row from the side that changed it.
   - Afterwards, check that every G-id appears once in the tracker and that no conflict markers are left.
3. Run, once, the union of the slow checks the batch's gaps listed (step 5). Run them in the verify worktree, never where an agent is editing. A failure is found by the gap whose files it touches; fix it there (or in a follow-up commit) before pushing.
4. Add one commit that fills in the Commit cells of the batch's gaps with their hashes as pushed.
5. Push only when every check passed and the previous CI run on `main` is green: `git push origin HEAD:main` from the verify worktree. Never push red, never force-push. Every push to `main` deploys to booqlet.com (P51).
   - First `git fetch`: if another session pushed meanwhile, rebase the batch onto `origin/main` and rerun the checks the incoming commits can affect.
6. Watch the CI run (about 50 minutes; `gh run watch <id> --exit-status` in the background). Start the next batch meanwhile, but don't push it until this run is green. A red run comes before everything else: record it in the gaps' sections and treat it as a regression.
7. Catch up the lanes, and only while each is idle (between two subagents, so no agent's tree is touched):
   - In the main checkout: `git pull --rebase origin main`. Lane 1 commits that are already pushed are skipped, and later ones replay on top.
   - Lane 2: `git checkout -B lane2-gaps origin/main`, then cherry-pick any lane 2 commits not yet pushed.
   - Never stash, discard or resolve someone else's work. If the pull refuses because of changes that aren't yours, stop and report.

**Progress.** If the owner asks for periodic progress, schedule a recurring report (CronCreate). Each report gives the gaps pushed, committed, in progress and left, and an estimate from the measured time per gap.

**Stopping early.** On "wind down" (power, time):
- Start no new gap. Let running agents finish the gap they are on and commit it; a gap that can't finish keeps its tracker row `open`.
- Push what passes its batch checks. Leave the rest committed locally; "Resuming" picks it up.
- Report what is pushed, what is committed but not pushed, and which lane 2 commits are not yet on `main`.

When every gap is `fixed` or `blocked`:

1. Run every check on the final state, in full (no check economy here): both layers of `compare-baseline`, `verify-quantities`, `npm run test`, the build, and `mvn verify` with the CI variables; then confirm the last CI run is green.
2. Append a "Final verification" section to `GAPS.md` with the results and the list of blocked gaps.
3. Commit and push, as a batch.
4. Remove the lane and verify worktrees and the `lane2-gaps` branch.

## Finish

Report which gaps were fixed, which were blocked and why, any new gaps you added, and how many are still open. When none is open, the next step is the QA run (`QA_PROMPT.md`), then `/fix-qa all`.
