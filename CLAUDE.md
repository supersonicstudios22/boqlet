# CLAUDE.md

The entry point for AI agents (and people) working on **boqlet**. The repository root is the product
root; every path in the docs is relative to it, and every command runs in it.

## What boqlet is

A web app that turns IFC building models into a **Bill of Quantities**, measured, coded and
traceable, for **the firm that produces the BoQ**: design and engineering firms first, QS and
cost-consultant firms on the same flows. A firm uploads its discipline models, chooses how to
measure, how to code and what its names mean (all three are data it owns, not code), answers the
questions the engine can't decide, edits and versions the BoQ, confirms it, exports it to Excel and
shares it by link. Every number shows its formula, its values and the elements behind it, and a
new model version takes minutes, not days.

```
getBoq(models, rules, classifications, dictionaries, decisions) -> BoqResult
```

**Released as v1.0.0 (2026-11-21)**, running as an invite-only pilot at booqlet.com: Next.js app
(`apps/app`), Java backend (`services/api`), Python engine as its worker (`engine/`).

## Before any work

1. **Read [docs/product/overview.md](docs/product/overview.md)**: the problem, the users, the
   outcomes (O-ids), the principles and non-goals, what is built and what isn't. Check that your task
   serves those outcomes and keeps the principles; if it would break one, or a settled decision
   ([docs/decisions.md](docs/decisions.md)), stop and ask the owner.
2. Read [docs/development/workflow.md](docs/development/workflow.md): how to work, what to decide
   yourself and what to ask, and where to write things down after every task.
3. Read the docs for the area you touch (map below). For how things work, **the code wins**: if a
   doc disagrees with it, fix the doc.

## Docs map

| Need | Read |
|---|---|
| Index of every doc, the id families, and what the 2026-12 cleanup removed | [docs/README.md](docs/README.md) |
| The product: overview, the features (F-ids) by area, plans, screens, known limitations, roadmap and open questions | [docs/product/](docs/product/overview.md) |
| The domain: BoQ and IFC primer and terms, business rules (BR-xx), permissions, state machines, standards and licensing | [docs/domain/](docs/domain/primer.md) |
| How it is built: components, quality targets, invariants (K1–K28); engine, rules, API, jobs, backend, data model, frontend, security, modules | [docs/architecture/overview.md](docs/architecture/overview.md) |
| Run it locally, every command and environment variable; how to work, which checks a change needs, contract changes; design | [docs/development/](docs/development/local-setup.md) |
| Testing: layers, how to run each against the real backend, the public samples and baseline (`tests/regression/`), CI | [docs/testing/README.md](docs/testing/README.md) |
| Operate the pilot: hosting, deploys, sign-in enrollment, backups | [docs/operations/pilot.md](docs/operations/pilot.md) |
| Every decision (the P, D, BE, C and DEC series; a new one takes the next id of its series) | [docs/decisions.md](docs/decisions.md) |
| What was done | [docs/changelog.md](docs/changelog.md) |

## Key commands

```bash
npm install                              # workspaces + engine/.venv (Python 3.10–3.13)
npm run local:demo                       # backend + app on :3000 + a demo account; prints the email and password to sign in with
npm run dev:app                          # backend in Docker (Java, engine, PostgreSQL, SeaweedFS, MailHog) + app on http://localhost:3000
npm run local:user -- you@example.com    # one-hour sign-up link for an account (local:admin -- <email> makes a platform admin)
npm run local:check                      # end to end on the local stack: sign-up, upload, parse, BoQ run
npm run test                             # typecheck, lint, app unit tests, engine tests (incl. the Duplex acceptance test)
mvn -f services/api/pom.xml verify       # Java tests; with BOQLET_NATIVE_* also the shared suites and browser smoke (docs/testing)
npm run codegen                          # after editing packages/types/src
npm run api:gen                          # after editing packages/api/openapi.yaml
npm run boq -- model.ifc --out boq.xlsx  # the engine from the command line, no backend
```

All commands: [local-setup.md#commands](docs/development/local-setup.md#commands). Environment variables:
[local-setup.md#environment-variables](docs/development/local-setup.md#environment-variables).

## Rules of the road

1. **Types first.** Change a shape in `packages/types/src`, run `npm run codegen`, then update the
   engine and the UI. `test_result_matches_the_typescript_contract` fails if the engine drifts.
   **Contract first** for HTTP: `packages/api/openapi.yaml`, then `npm run api:gen`, Java and the app
   in one commit ([contract changes](docs/development/workflow.md#changing-the-http-contract)).
2. **No measuring logic in rules, no rule logic in measuring.** `measure.py` decides which number
   to trust per element; `rules.py` only selects, combines and labels ([engine](docs/architecture/engine.md)).
3. **Rules are data.** New behaviour for a standard is a new slot, quantity kind or expression
   function in the type, not a special case in Python keyed on a preset id.
4. **Only the engine computes; formulas are evaluated in one place**, the engine's safe evaluator
   (`expr.py`). Never `eval`. No second evaluator in the browser or Java; preview through the engine.
5. **Nothing is silently dropped.** An element no rule measures becomes an `unmatched` question;
   a missing value becomes a flagged line or a question; every decision is logged.
6. **Classification never changes a number.** If a change to a code list moves a quantity, it is a bug.
7. **Keep the Duplex acceptance test green.** If a number changes on purpose, update `HAND_BOQ`
   in `engine/tests/test_duplex.py` and say why in the commit.
8. **No licensed standard content in the repo.** No DIN, VOB, CSI (MasterFormat, OmniClass,
   UniFormat) text, tables or code lists, and never feed such documents to AI tools to extract
   rules. Presets here are illustrative placeholders ([sourcing](docs/domain/standards-and-licensing.md)).
9. **Question ids are deterministic** (built from content). No random ids; stored decisions depend
   on them matching across runs and model versions.
10. **International product.** Do not bias defaults, language or examples to one country. No
    literal UI strings: everything goes through `apps/app/messages` (the lint rule enforces it).
11. **The core never depends on the pricing module** (P36, [modules](docs/architecture/modules.md)).

## Working rules

- **Work on `main`; every green push deploys to booqlet.com** (the only environment, which counts as
  development, P51). Never push red. CI: [docs/testing/README.md](docs/testing/README.md#ci).
- After every task: a row in [docs/changelog.md](docs/changelog.md); update
  [docs/product/known-limitations.md](docs/product/known-limitations.md) and the feature's status
  block when a limitation or gap changes; record decisions in [docs/decisions.md](docs/decisions.md).
- Each topic lives in one doc; link to it instead of repeating it.
- The app has its own agent note from Next.js: [apps/app/AGENTS.md](apps/app/AGENTS.md) (read the
  bundled Next.js docs before writing Next.js code).
