# IFC quantity readiness check (public, no account)

**Status: built behind a flag (2026-12-15), off unless `BOQLET_READINESS_CHECK=true`.** A visitor without an
account uploads one IFC file (at most `BOQLET_READINESS_MAX_MB`, 50 MB by default, 100 at most) and gets a report on how ready the model is
for quantity takeoff, with the fixes to make in the export and a call to create an account (`/sign-up?ref=readiness`).
The page that shows it (`/{lang}/ifc-check`) belongs to the public site; this page covers the check itself.

Where it lives: the report `engine/ifc_boq/readiness.py` (type `ReadinessReport`, `packages/types/src/readiness.ts`;
job type `readiness` in `worker.py`), the API `services/api/src/main/java/com/boqlet/api/readiness/` (routes
`/public/readiness-checks…`, tag `readiness` in `packages/api/openapi.yaml`; table `readiness_checks`,
`V68__readiness_checks.sql`), the app component `apps/app/src/features/readiness/readiness-check.tsx` (messages
`readiness`).

## What the report holds

All of it comes from the engine's own parse and one run of an illustrative default preset (`as-modelled` with the
shipped seed dictionaries `global-seed` and `seed-*`, no classification): no quantity is computed anywhere else and no
formula is evaluated outside the engine (CLAUDE.md rule 4). Counts and shares only: no element ids, no quantities.

- The IFC schema, the authoring tool (IfcApplication, else the header's originating system), the model view, the size.
- Elements per IFC class (normalised: `IfcWallStandardCase` counts as `IfcWall`) and, per class, the share with an IFC
  base quantity set (`BaseQuantities` in IFC2x3 exports, `Qto_*` in IFC4).
- Proxy elements (`IfcBuildingElementProxy`, `IfcBuiltElement`): count and share.
- Elements without a material, among the classes the parse checks for one (its `no_material` check), and elements
  without a type name (no named type and no ObjectType).
- Names the seed dictionaries don't recognise (materials, layer materials, type names, room names): how many, and the
  first 20 with their element counts, the ones a rule of the preset reads first (the dictionary editor's own listing,
  `pipeline.names_in_model`).
- Storeys with their elevation and element count; elements on no storey.
- The questions the default run raises: how many, how many block, and the 10 commonest kinds.
- Openings without a host, openings without a filling, doors and windows that fill no opening.
- A **score per trade** and **top fixes** (below).

## The score (`readiness-score/1`)

Each trade's elements: structure and concrete (beams, columns, slabs, footings, piles, members, stairs, ramps, roofs),
masonry and walls (walls, curtain walls), doors and windows, finishes and rooms (coverings and spaces).

```
score = 100 x sum(weight x share) / sum(weight), over the parts that apply to at least one of the trade's elements
```

| Part | Weight | An element passes when | Applies to |
|---|---|---|---|
| Base quantities | 25 | it carries an IFC base quantity set | every element, rooms too |
| Closed shape | 25 | its body is closed (a trusted volume); an aggregate has parts; a door or window has OverallWidth and OverallHeight | every element, rooms too |
| Material | 20 | the parse found a material | the classes that need one |
| Type name | 10 | it has a named type or an ObjectType | every element, not rooms |
| On a storey | 10 | it sits on a storey | every element, rooms too |
| No open question | 10 | no question of the default run names it | every element, rooms too |

A part no element of the trade needs is left out and the others weigh more. Bands: good from 80, fair from 50, poor
below. A trade with no element in the model has no score. A change of weights or parts is a new rule id.

**Top fixes** are picked from the findings with a severity (high, medium, low), a count and, where one exists, a
public guide on the site (`ifc-base-quantities-explained`, `revit-ifc-export-for-quantities`,
`archicad-ifc-translator-for-quantities`): base quantities missing (share under 50 %), proxies, missing materials,
missing type names, elements on no storey, shapes that are not closed, openings without a host, doors and windows
outside an opening, names not recognised, questions a first run asks. The engine gives codes and numbers; the app
words them (`readiness.report.fixes.<code>`), in plain, tool-neutral advice.

## Abuse resistance and privacy

- **Off by default.** Without `BOQLET_READINESS_CHECK=true` every route answers `404` (the API) and the page is not
  mounted (the app reads the same variable at run time, `features/readiness/config.ts`).
- **Start** (`POST /public/readiness-checks`): the file must be `.ifc` and at most the limit (`400 not_ifc`,
  `file_too_large`); then the human check (`HumanCheck`, `403 human_check_failed`); then at most
  `BOQLET_READINESS_PER_HOUR` (3) starts an hour per address (counted by the address's hash) and
  `BOQLET_READINESS_GLOBAL_PER_HOUR` (200) in all (`429 rate_limited` with `Retry-After`); then at most
  `BOQLET_READINESS_MAX_WAITING` (50) uploaded checks may wait (`503 readiness_busy`). The POSTs need the app's
  Origin, like sign-up. Reading a check is limited to 120 requests a minute per address.
- **The file** goes straight to storage with a signed PUT for the declared size, under `readiness/{id}/`; on
  completion the API checks the size and the first bytes (`ISO-10303-21;`) as for a model, and the engine caps the
  bytes again (`maxBytes`).
- **The engine**: at most `BOQLET_READINESS_MAX_CONCURRENT` (2) readiness jobs are queued or running at a time (a
  scheduled dispatcher hands out the slots, oldest upload first), each at priority 10, after every firm's job and the
  sample projects', in the model pool; one retry for a lost worker, not more. The worker sees `model.ifc`, never the
  visitor's file name. Readiness failures don't count towards the job-failure alert.
- **Nobody's.** A check belongs to no organisation and no user (its job has neither, `V68`), sends no realtime event,
  and can't be read through `/jobs`. Its handle is a random 256-bit token; only its SHA-256 is stored. The platform
  admin sees readiness jobs only as counts (job metrics, failed jobs per day, the `boqlet.readiness.checks` counter by
  outcome).
- **Deleted.** The file is deleted when the check ends; the check, its job and its report
  `BOQLET_READINESS_RETENTION` (one hour) later, also when it failed; an upload never completed after an hour; anything
  older than a day whatever its state; and any file left under `readiness/` after 25 hours (`ReadinessChecks.purge`,
  every minute).

## Not built yet

- `.ifczip` is refused (an archive's expanded size is not bounded by the upload limit).
- The report is in English only until the `readiness` messages are translated (`messages/sr/readiness.json` is a copy
  of the English one).
- A readiness job's time limit is the engine's general one (`BOQLET_ENGINE_JOB_TIMEOUT`).
