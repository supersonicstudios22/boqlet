---
description: Work through docs/review/QA-REPORT.md and fix the open bugs
argument-hint: "[next | all | critical | high | BUG-001 BUG-004 ...]  (default: next)"
---

Work through the bug tracker in `docs/review/QA-REPORT.md`. Arguments: `$ARGUMENTS`

## Which bugs

- **Empty or `next`:** the highest-severity open bug. On a tie, take the lowest ID. Do that one bug, then stop.
- **`all`:** every open bug in severity order (critical → high → medium → low) until none are left.
- **`critical` or `high`:** every open bug at that severity.
- **One or more IDs (e.g. `BUG-003 BUG-012`):** only those.
- **`batch <n>`:** the open bugs of that batch in `QA-REPORT.md` §1 "Fix batches", by the rules written there, which take precedence over steps 7 and 9 below for a batch: one commit per bug, **one push for the whole batch** after one exit check with the checks the batch's diff can affect, a short progress note about every 30 minutes, and no full QA re-run at the batch's end (it runs once, after the last batch).

Skip bugs marked `fixed` or `cannot reproduce`. For a bug with a `Related gap` that is still open in `docs/review/GAPS.md`, fix the gap first, following `/fix-gaps`.

## For each bug

1. Read its details section and set its status to `in progress`.
2. **Reproduce it** with its script in `docs/review/qa/scripts/`, or by following its steps.
   - If it no longer reproduces, check whether an earlier fix covered it. Record which one, or record the evidence that it can't be reproduced. Set the status to `fixed` (with the covering commit) or `cannot reproduce`, and move on.
3. Find the root cause, not just the symptom. Check whether the same cause affects other places, and fix those too.
4. **Write the regression test first:** unit, integration or e2e, whichever fits the bug best. It must fail before the fix.
5. Fix the bug, and confirm the regression test now passes.
6. Re-run the bug's QA script and the scripts for every other scenario in the same area. All must pass, apart from other known open bugs.
7. Run the checks this fix's diff can affect (BLUEPRINT.md §5.0's check economy, DEC-196): tests, lint, type-check and build for every affected package, always `docs/review/tools/verify-quantities`; the engine layer of `docs/review/tools/compare-baseline` only when an engine input changed (`engine/`, `presets/`, `packages/types/`, the baseline, the samples), the stack layer only when the API, the worker, the export or an engine input changed (after `npm run local:up`), `mvn verify` with the CI variables only when `services/api` or the contract changed. Record each check you skip with the `git diff --stat` that proves it can't be affected.
   - Any baseline difference must be intended by this fix. Update the baseline in the same commit and note it in the bug's section.
   - Anything unintended is a regression. Fix it before moving on.
   - Some checks can't run on a developer machine (the LibreOffice workbook test needs `soffice`, the `@perf` browser specs need `BOQLET_BROWSER_PERF` and a quiet runner): CI and the nightly job are their check. Name them in the bug's section as "left to CI" and read their result in step 9.
8. Update `QA-REPORT.md`: set the status to `fixed`, add the commit hash, and add a short "Resolution" note with the root cause and the test added. New bugs you discover become new rows (next free ID, status `open`, with full details), never silent extra scope.
9. Commit directly on `main`, one commit per bug, with the message `fix(BUG-xxx): <title>`. Then push it, so each fix deploys on its own and stays traceable:
   - Push only when every check of step 7 passed on this commit. Never push red, never force-push. Every push to `main` deploys to booqlet.com (P51).
   - Before pushing, run `git pull --rebase origin main` (other sessions may have pushed). If the pull refuses because of uncommitted changes that are not yours (another session in the same folder), or the rebase conflicts, stop and report; never stash, discard or resolve someone else's work. If the rebase brought in changes, rerun the checks the incoming commits can affect (CLAUDE.md; BLUEPRINT.md §5.0's check economy) before pushing.
   - After pushing, the CI run for the commit takes about 50 minutes (`gh run list --branch main -L 3`). You may start the next bug meanwhile, but don't push it until this run is green. If it fails, fixing it comes before anything else: record the failure in the bug's section and treat it as a regression.

For all testing, use only publicly available IFC files: the set from `docs/review/tools/fetch-samples.sh`, plus edge-case files generated from them by a committed script. If a fix needs a case the set doesn't cover, add another public file to `fetch-samples.sh` with its source URL and checksum. Never use private or hand-made models.

If a bug can't be fixed (external dependency, needs an owner decision that judgement really can't settle), mark it `blocked` with the exact reason and what would unblock it. Then continue with the next bug. Don't ask questions.

## Running `all`, `critical` or `high`

Keep context lean. You are the orchestrator: for each bug, spawn a fresh subagent with the bug's ID, its details section and the steps above. Run the subagents one at a time, never in parallel. After each one returns, check its result yourself: the tracker row is updated, the commit exists, the QA script passes, and it is pushed. Start the next while that CI run finishes; confirm it is green before the next push.

When the selected bugs are all done:

1. **Full QA re-run:** run every script in `docs/review/qa/scripts/` across every scenario, not just the fixed ones.
2. Run every check on the final state, in full (no check economy here): both layers of `compare-baseline`, `verify-quantities`, `npm run test`, the build, and `mvn verify` with the CI variables; then confirm the last CI run is green.
3. Append a "Re-test" section to `QA-REPORT.md`: the date, pass/fail per scenario, any new failures as new bug rows, and the remaining open and blocked bugs.
4. Commit and push, as step 9 says.

## Finish

Report which bugs were fixed, which were blocked or couldn't be reproduced, any new bugs you added, the results of the re-run, and how many are still open.
