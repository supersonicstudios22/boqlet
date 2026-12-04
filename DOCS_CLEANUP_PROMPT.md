# Documentation cleanup and reorganization: IFC → BoQ app (Boqlet)

You are running an unattended session on the repo in the current working directory. Over time it has built up a lot of documentation from different stages:
- the original specs and phase plans
- AI-written build instructions
- decision logs
- the multi-agent review (`docs/review/`: persona reports, verification files, `BLUEPRINT.md`, `PROGRESS.md`)
- the audit and QA files (`GAPS.md`, `QA-PLAN.md`, `QA-REPORT.md`)
- prompts, notes and assorted READMEs

Much of it overlaps, contradicts other docs, or is no longer accurate.

**Your goal:** a small, accurate, well-organized documentation set that describes the app as it is now and preserves every decision and its rationale. Everything else should be merged in or removed.

## Ground rules

- **Do not ask the owner any questions.** Use judgement, and record every non-obvious call in the cleanup report.
- **The code is the source of truth.** When a doc disagrees with the current code, the doc is wrong. Either fix it, or, if the code looks wrong, add an entry to the backlog (described below). Never document behaviour that doesn't exist as if it does.
- **Never lose knowledge.** Before removing or merging any doc, pull out everything that still matters into the new structure: decisions and their rationale, domain rules, constraints, invariants, the "keep and reinforce" list, spec corrections and known limitations. Git history keeps the raw files, so plain deletion is fine once nothing of value is left in them.
- **Don't change application behaviour.** Outside docs, edit only references to doc paths (in code comments, scripts, configs, `CLAUDE.md` and `.claude/`), and fix comments that are clearly outdated.
- **Keep the working tooling working:**
  - `fetch-samples.sh`, `compare-baseline` and `verify-quantities`
  - the QA scenario scripts
  - the baseline outputs
  - the `/fix-gaps` and `/fix-qa` commands

  If you move any of these, update every reference, including the paths inside the command files.
- **Use `git mv` for moves,** so file history is kept.
- **Commit directly on `main`** in logical steps: inventory, restructure, merges, removals, reference fixes. Never push.

## Phase 1: inventory

Find every documentation-like file in the repo, skipping `node_modules`, build output and vendored code. Include:
- markdown and text docs
- READMEs in every package
- `CLAUDE.md` and anything in `.claude/`
- prompt files
- ADRs, notes, TODO lists and changelogs
- the specs and plans
- everything in `docs/`

For each file, record:
- path, purpose and audience (owner, developer, AI agent, end user)
- last commit date
- whether it is still accurate against the code
- what references it (links, scripts, commands)
- what overlaps with it
- a verdict: **keep**, **rewrite**, **merge into X**, **distill into X then remove**, or **remove**

Write the inventory as a table at the top of the cleanup report (described below).

## Phase 2: target structure

Reorganize into a structure close to the one below. Adapt it where the project clearly needs something different, and record why.

```
README.md                  What the app is, quick start, link to docs/
CLAUDE.md                  Short, current instructions for coding agents: stack, how to run and test,
                           conventions, commit rules (directly on main), pointers into docs/
docs/
  README.md                Index of every doc, with one line each
  product/
    overview.md            Problem, users and personas, core flows, what's in and out of scope
    features.md            Every feature as it exists now, by area
    roles-and-access.md    User → Org → Project hierarchy, roles, permissions, audit
    subscription.md        Seats, quotas, the payment-provider interface and stub (provider not linked yet)
  domain/
    glossary.md            BoQ, IFC and QS terms in plain language
    quantities.md          How quantities are derived: units, net/gross, deductions, proxies, flagging
    rules-and-libraries.md Measurement rulesets, parameter templates, classifications,
                           naming dictionary, BoQ structures, presets vs custom
    runs-and-merging.md    Run lifecycle and states, review queue, versioning and immutability, merging
  architecture/
    overview.md            Frontend, backend and engine, and how they talk; deployment and runtime
    data-model.md
    api.md                 Or a pointer to generated API docs, if they exist
    engine.md              The Python IFC engine pipeline
  decisions/
    README.md              Decision log index
    NNNN-<slug>.md         One short ADR per significant decision: context, decision, rationale,
                           consequences, date. Distilled from every decision log, spec, review
                           conflict resolution and spec correction.
  development/
    setup.md               Running the full stack locally
    testing.md             Test layers, how to run them, the public-IFC-only rule, sample files,
                           the baseline and compare-baseline, verify-quantities, the QA scenario suite
    conventions.md         Code style, structure and commit conventions
  backlog.md               Everything still open: deferred items (billing-provider integration,
                           planned v2 features such as the rule builder), blocked or open gaps and bugs,
                           code-vs-doc mismatches found during this cleanup
```

How to handle each kind of existing material:

- **Original specs, phase plans and AI build instructions:** distill what is still true into `product/`, `domain/` and `architecture/`, and turn decisions into ADRs. Open intentions go to `backlog.md`. Then remove the originals.
- **Review material** (persona reports, verification files, `BLUEPRINT.md`, `PROGRESS.md`, the coverage table):
  - First move the lasting knowledge into the new docs: the "keep and reinforce" invariants, domain conclusions, decisions and any spec corrections.
  - Then remove the process files.
  - Add a short `docs/decisions/` entry, or a section in `docs/README.md`, recording that the review and refactor took place, with the commit range for anyone who needs the raw files.
- **`GAPS.md` and `QA-REPORT.md`:**
  - **If they still have open or blocked items:** keep both trackers working exactly as `/fix-gaps` and `/fix-qa` expect. They may move to `docs/tracking/`, as long as the command files are updated to match.
  - **If everything in them is fixed:** move any known limitations to `backlog.md` and remove the files.
  - **Either way:** `QA-PLAN.md` becomes the living QA scenario catalogue. Move it to `docs/development/qa-scenarios.md` next to the scripts' documentation, and keep it in sync with the script names.
- **Prompt files** (review, audit and QA prompts, and the like):
  - One-off prompts that have already run: remove them.
  - Prompts worth re-running, such as the audit and QA run: keep them in one place, `.claude/prompts/`, updated to the new paths.
- **Package READMEs:** keep them short and specific to the package (what it is, how to run and test it), and link to `docs/` instead of duplicating content.
- **Tool and test folders** (scripts, baseline, QA scripts): give them a sensible permanent home, for example `tools/` and `tests/qa/` instead of `docs/review/`, if that reads better. Update every reference.

## Phase 3: write and merge

- Write each target doc in clear, plain language for a developer who is new to the project and to the BoQ domain. Keep it concise: no padding, no repetition between docs, and link instead of copying.
- Check every factual statement against the code: routes, states, roles, rules, config keys, commands. Wherever the code and an old doc disagree, add a line to the cleanup report, and add a backlog entry if the code is the side that looks wrong.
- Make sure every decision recorded anywhere in the old docs ends up either in an ADR or, if it was later reversed, noted in a superseding ADR.

## Phase 4: verify

- **Links:** no broken relative links anywhere. Run a link checker, or write a small script.
- **References:** no remaining references to removed or moved paths. Search the whole repo, including scripts, configs, `CLAUDE.md`, `.claude/commands/`, `.claude/prompts/` and code comments.
- **Tooling:** `fetch-samples`, `compare-baseline` (zero differences expected) and `verify-quantities` still run. The QA scripts still resolve their paths. The command files point at existing files.
- **Quick start:** following `development/setup.md` brings the full stack up.
- **Index:** every doc is in `docs/README.md`, and no doc exists outside the structure without a recorded reason.

## Finish

Write the cleanup report, `docs/cleanup-report.md`, covering:
- the inventory table
- what was kept, rewritten, merged (from → to), distilled and removed
- code-vs-doc mismatches found
- judgement calls

Keep it in the repo for this commit, then remove it in a final commit and put its commit hash in `docs/README.md` under "History", so it stays recoverable without cluttering the docs.

Commit on `main`, and print a short summary: the number of files before and after, the new structure, ADRs created, backlog items added, and any mismatches that need the owner's attention.
