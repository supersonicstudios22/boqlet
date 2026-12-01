---
description: Work through docs/review/GAPS.md and close the open gaps
argument-hint: "[next | all | G-001 G-004 ...]  (default: next)"
---

Work through the gap tracker in `docs/review/GAPS.md`. Arguments: `$ARGUMENTS`

## Which gaps

- **Empty or `next`:** the next open gap in the file's "Order of work" whose dependencies are all `fixed`. Do that one gap, then stop.
- **`all`:** every open gap, one after another in "Order of work", until none are left.
- **One or more IDs (e.g. `G-003 G-007`):** only those, in dependency order. If a listed gap depends on an open gap you weren't given, do the dependency first and say so.

Skip gaps marked `fixed`. For gaps marked `blocked`, retry only if the blocker is now gone. Items GAPS.md lists as `skipped (decided)` are not gaps: never work on them here (reversing a recorded decision is the owner's call).

## For each gap

1. Read its details section in `GAPS.md`, plus the source blueprint item in `BLUEPRINT.md` and its notes in `PROGRESS.md`. Set its status to `in progress`.
2. Run its entry state: tests green, and `compare-baseline` and `verify-quantities` results noted.
3. Implement the fix approach until every acceptance criterion is met. If the planned approach turns out wrong, choose a better one and record why in the gap's section.
4. Add or update the tests listed for the gap. The tests must fail without the fix and pass with it.
5. Run the full checks: tests, lint, type-check and build for every affected package, plus `docs/review/tools/compare-baseline` and `docs/review/tools/verify-quantities`.
   - Every baseline difference must be intended by this gap. Update the baseline in the same commit and note it in the gap's section.
   - Anything unintended is a regression. Fix it before moving on.
6. Confirm the behaviour in the running app with Playwright where the gap is user-facing.
7. Update `GAPS.md`: set the status to `fixed`, add the commit hash, and add a short "Resolution" note to the gap's section. Anything new you discover becomes a new gap row (next free ID, status `open`), never silent extra scope.
8. Commit directly on `main`, one commit per gap, with the message `fix(G-xxx): <title>`. Then push it, so each fix deploys on its own and stays traceable:
   - Push only when every check of step 5 passed on this commit. Never push red, never force-push. Every push to `main` deploys to booqlet.com (P51).
   - Before pushing, run `git pull --rebase origin main` (other sessions may have pushed). If the pull refuses because of uncommitted changes that are not yours (another session in the same folder), or the rebase conflicts, stop and report; never stash, discard or resolve someone else's work. If the rebase brought in changes, rerun the checks the incoming commits can affect (CLAUDE.md; BLUEPRINT.md §5.0's check economy) before pushing.
   - After pushing, check the CI run for the commit (`gh run list --branch main -L 3`). If it fails, fixing it comes before the next gap: record the failure in the gap's section and treat it as a regression.

For all testing, use only publicly available IFC files: the set from `docs/review/tools/fetch-samples.sh`, plus edge-case files generated from them by a committed script. If a fix needs a case the set doesn't cover, add another public file to `fetch-samples.sh` with its source URL and checksum. Never use private or hand-made models.

If a gap can't be finished (missing external dependency, needs an owner decision that judgement really can't settle), mark it `blocked` with the exact reason and what would unblock it. Then continue with the next gap. Don't ask questions.

## Running `all`

Keep context lean. You are the orchestrator: for each gap, spawn a fresh subagent with the gap's ID, its details section and the steps above. Run the subagents one at a time, never in parallel, because gaps may touch the same files. After each one returns, check its result yourself: the tracker row is updated, the commit exists, the checks pass, and it is pushed with its CI run green. Then start the next.

When every gap is `fixed` or `blocked`:

1. Run every check once more on the final state.
2. Append a "Final verification" section to `GAPS.md` with the results and the list of blocked gaps.
3. Commit and push, as step 8 says.

## Finish

Report which gaps were fixed, which were blocked and why, any new gaps you added, and how many are still open. When none is open, the next step is the QA run (`QA_PROMPT.md`), then `/fix-qa all`.
