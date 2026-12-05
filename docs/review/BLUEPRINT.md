# boqlet review — BLUEPRINT

Consolidated plan from the multi-perspective review of `main` at `3868013` (2026-11-23). Inputs:
`docs/review/00-context.md` (architecture, runs, baseline, feature matrix FM-01…FM-123), six persona reports
(`01-engineering.md` ENG-001…032, `02-product.md` PRD-001…028, `03-casual-user.md` CAS-001…032,
`04-civil-engineer.md` QS-001…023, `05-team-lead.md` LEAD-001…023, `06-design.md` UX-001…048) and four
verification files (`verify-engine.md`, `verify-backend.md`, `verify-frontend.md`, `verify-product.md`).
Severities and categories are the **verifiers' final ones**; where a verifier corrected a fact, the item plans
the corrected version. New problems found by the verifiers are `VER-001…VER-007` (list in DEC-05).

This file is the plan; `docs/review/PROGRESS.md` is the tracker. A follow-up session reads both, picks the
next work package (WP) and follows the execution instructions near the end of this file.

---

## 1. Executive summary

**Overall state.** boqlet v1.0.0 is a well-built modular system: a contract-first HTTP API (OpenAPI → Java
interfaces + TS client), centralised tenant isolation that held across 55 cross-org calls, immutable runs with a
rebuildable row index, a real expression parser (never `eval`), deterministic question ids, strong security
basics and an unusually accessible UI (80 axe scans: 0 critical, 1 serious). On clean prismatic elements the
engine is exact (22 independent checks agree to < 0.1 %), traceability ("How it is calculated", the Calculation
sheet, 3D links) is the best the QS reviewer has seen, and revisions are cheap (v2 → change report in < 15 s).
All local gates passed (265 engine tests, 405 app tests, typecheck, lint, build, `api:check`); the full
`mvn verify` failed only on two load-induced timeouts and passed on a targeted re-run.

**Most serious issues** (verified):

1. **Wrong quantities that look right.** Revit 2021 IFC4 exports double every slab area silently
   (`Qto_SlabBaseQuantities.NetArea` = total surface; S07 ×2.22, S08 ×2.54; QS-003, now critical). A reported
   volume 1,000× the closed mesh is adopted and the "recommended" answer keeps it; the area is then derived from
   it because `BaseQuantities.GrossArea` is missing from the area sources (S09: 146,199 m² slab; QS-001 =
   PRD-001 = CAS-001, critical). Contradictions never block, so such a BoQ reaches "complete" (QS-002).
   Several default measuring rules understate or misstate common items (wall area from volume ÷ thickness,
   footing formwork, material breakdown ×4.6, pile caps, proxies billed, federation conflicts resolved silently).
2. **Silent correctness bugs in the one evaluator and the rule engine**: non-ASCII literals mangled
   (ENG-001), FLOOR/CEIL steps (ENG-005), duplicate question ids that make a run fail permanently (ENG-003),
   unknown units converted ×1 (ENG-010), Excel import reads "1,234" as 1.234 (ENG-018).
3. **Security**: user regexes run unbounded on the shared rpc engine and freeze it (GIL), reachable with
   *view* rights (ENG-006); worker HTTP/rpc unauthenticated; no CSP.
4. **Hand-off and control gaps**: browser uploads > 100 MiB cannot work (ENG-002); the sheet's Excel button
   exports the last run without the visible edits (CAS-002); with approval + four-eyes on, an estimator can
   share an unreviewed working version (LEAD-004); a stale library draft silently drops a promoted answer
   (LEAD-001); org rule-set versions never reach existing projects (LEAD-002).
5. **Product readiness**: accuracy never validated against a professional BoQ (PRD-007); the required wizard
   runs before any model exists (PRD-002); Free cannot sell (no prices configured, checkout 409, no trial,
   PRD-003); the Excel is an audit workbook, prints badly, no PDF (CAS-003, CAS-015); demo/ACME presets shown
   to customers (PRD-009); naming questions dominate the review queue (QS-022).
6. **Tests prove the authors' paths**: weak oracles (a tautological scenario assertion, a circular Duplex wall
   method, an all-zero-passes certification test), none of the engine defects covered; the shared suites only
   run inside `NativeWorkerTest`; browser coverage lost in P53.

**Main strengths to defend**: rules/classifications/dictionaries as versioned data the firm owns;
every number traceable to formula, values and elements in the app, the Excel and the share page; questions
instead of guesses, carried across versions; cheap revisions with a correct change report; tool-neutral IFC in
a browser. Section 2 lists what must not break.

**The plan.** 192 items in 45 work packages, four phases: **A** correctness and safety (46 items, 11 WPs),
**B** architecture, refactor and test foundations (24, 6), **C** UX, design and flows (59, 12), **D**
planned-but-missing and newly necessary features (63, 16), with real billing-provider integration the only
thing out of scope (plus the documented non-goals FM-107, FM-108). Phase A changes quantities on purpose; each
such package lists the baseline runs and lines it expects to move.

---

## 2. Keep and reinforce

These must survive every refactor. Each follow-up session checks that its package keeps them (most are
guarded by existing tests; where not, the item that touches them adds a test).

| # | Keep | Why | Evidence |
|---|---|---|---|
| K1 | **Tenant isolation through `ProjectAccess.require` / `OrgAccess`**; another org's ids answer 404 like nonexistent ids | The core security property of a multi-tenant BoQ store | 01-engineering W1 (`docs/review/repro/eng/idor.mjs`, 55 calls all 404); `services/api/.../project/ProjectAccess.java:59-64` |
| K2 | **Strict request validation** (`400 unknown_field`) and **contract-first HTTP** (`packages/api/openapi.yaml` → Java interfaces + TS client, `npm run api:check`) | Keeps the three parts in sync; every API change is reviewed in one file | 01 W2, W3; CLAUDE.md rule 1 |
| K3 | **Session and CSRF design**: Argon2id (OWASP params), opaque `HttpOnly; Secure; SameSite=Lax` cookie, exact-Origin check on unsafe methods, sign-in throttling, `/admin/*` 404 to non-admins | Sound auth basics | 01 W4; `identity/NativeCredentials.java:27`, `NativeIdentityFilter.java:42` |
| K4 | **Parameterised SQL everywhere**; dynamic SQL appends fixed fragments only | No injection surface | 01 W5 |
| K5 | **Upload, workbook and CSV safety**: signed content length, size check on complete, STEP/zip sniffing, single-file `.ifczip`, zip-bomb guards, formula defusing in xlsx and CSV | Untrusted files from the internet | 01 W6, W7; `storage/ObjectStorage.java:68,107,111`, `engine/ifc_boq/sheets/xlsx_guard.py:36-56`, `export_xlsx.py:76-83` |
| K6 | **Runs are immutable** (`result.json.gz` is the record); `run_*` tables are a COPY-filled, prunable, rebuildable index | Right pattern for a data pipeline; makes re-ingestion and recovery safe | 01 W8; `boq/RunIndex.java:125-134`, `maintenance/Maintenance.java:72-85` |
| K7 | **Deliberate concurrency**: `FOR UPDATE` before state changes, partial unique indexes (one active run per revision, one active decision per question), no older run replacing a newer one, `SKIP LOCKED` queue | Co-editing and parallel runs stay consistent | 01 W9; `V7__boqs_and_runs.sql:69,122`, `boq/RunJob.java:76-81` |
| K8 | **One expression evaluator** (`engine/ifc_boq/expr.py`), a real parser with null semantics, aggregates and `explain()`; never `eval`; no second evaluator in Java or the browser | CLAUDE.md rule 4; ENG-001/005 are local fixes, not design faults | 01 W10 |
| K9 | **Deterministic question ids** built from content | Stored decisions survive runs and model versions (rule 9) | 01 W11, 04 W6 (geometry answer re-applies on Duplex v2) |
| K10 | **SSE filtered per member** and DB triggers → `realtime_events` → SSE | Live updates without leaks | 01 W12; `realtime/Realtime.java:115-130` |
| K11 | **Exact measurement of prismatic elements**, unit handling (inch files, mm quantity sets, kernel mm fallback), **opening deductions per element** shown in the trace | The accuracy base the Phase A fixes build on | 04 W1–W3; `docs/review/tools/verify-quantities` → OK 22 |
| K12 | **Traceability**: "How it is calculated" (steps, formula as read and written, settings, element shares, codes, log), viewer highlight, Excel Calculation sheet with GlobalIds | The product's differentiator (O3, P25) | 04 W4, 06 W3, 02 W4, 03 W5 |
| K13 | **The engine detects contradictions** (reported vs geometry) and keeps both values in the log | Phase A turns detection into the right default; do not remove the comparison | 04 W5 |
| K14 | **Revisions**: answers and edits carried over, correct change report (lines, elements, causes, 3D colouring, Excel); a known file is not reprocessed (SHA-256 dedupe, BR-08) | O5, "a new model version takes minutes" | 04 W6–W7, 05 W5–W6, 03 W8 |
| K15 | **Federation de-duplicates by GlobalId** (no double count of shared elements) | O1 "nothing counted twice" | 04 W8 |
| K16 | **Nothing disappears silently**: excluded elements counted and greyed, elements without a value named on their line, unmatched → questions, the "not in the models" notice | O4, rule 5, P15 | 04 W9, 03 W14 |
| K17 | **Approval workflow** server-enforced (submitter can't approve own, confirmed BoQ refuses edits `409`, reopen needs a reason, audited) and **role checks that explain themselves** (`403 required: …`) | O6, team trust | 05 W1, W2 |
| K18 | **Live co-editing** (edits visible within seconds, undo leaves others' edits alone) and the review screen (edits with reasons, comments, compare to last saved) | O6 | 05 W3, W4; `features/boq-sheet/edits.ts:210-226` |
| K19 | **Edits are always shown as edits** and the reason travels (line, Excel notes, share page); manual lines with kinds | P20, O6 | 03 W6, W7 |
| K20 | **Excel as a pricing document**: Rate column, live Amount and SUBTOTAL formulas, sheet protection, hidden line-key column + `veryHidden` `_boqlet` sheet for the round-trip import | O7; the round trip depends on the hidden keys | 03 W9, 04 W11, verify-product PRD-012 |
| K21 | **Plans as data** (`402 limit_reached {limit,current,max}`, `limit_events`), admin console with impact preview and funnel | P57; Phase D builds on it | 02 W7, W8 |
| K22 | **Accessibility baseline**: sheet is a real `treegrid` with roving arrows, F2/Space/Ctrl+A/`/`/Ctrl+Z; visible focus ring; status words never colour-only; announced errors | WCAG 2.2 AA target (nfr.md) | 06 W1, W2, W4, W5, W15 |
| K23 | **Visual language**: one typeface, hairlines, purple only for act/here (P55), dimension-line progress, onboarding poster | P43, P55, design-guidelines | 06 W7, W12, W13 |
| K24 | **Share dialog and share page**: pin vs follow-latest, what is included, expiry, revoke, noindex, calm dead-link page | O7, F18 | 02 W6, 03 W10, 06 W9, W11 |
| K25 | **Input-check report** after upload (schema, tool, classes, checks with "Show in 3D", names, "Generate a BoQ") | Best first-value moment | 02 W2, 03 W4 |
| K26 | **Engine speed at small/mid size** (S09 parse 10.8 s, run 1 s; Duplex parse 4–8 s) | Time to value | 02 W1, 03 W1 |
| K27 | **The Duplex acceptance test against an independent hand BoQ** (`HAND_BOQ`, `fixtures/reference/duplex-hand-boq.xlsx`) and **honest validation docs** | Rule 7; QS-021 makes the walls independent too, it does not remove the test | 01 W16, 04 W12 |
| K28 | **The architecture boundaries**: ArchUnit `CoreArchitectureTest`, the CI deploy gate, `contents: read` CI permissions, the core never depending on pricing (P36) | Keeps the modular monolith modular | 01 W15; CLAUDE.md rule 11 |

---

## 3. Decision log

Every judgement call made while consolidating. "Overturns Pxx — owner to confirm" marks the few places where a
settled decision is changed; those items are still planned, and the item says what to do instead if the owner
declines.

### 3.1 Review-process decisions (made by the main review session)

| Id | Decision | Rationale |
|---|---|---|
| DEC-01 | (a) The review's sample set and the ignore rules for `_scratch/`, `_samples/`, `_screenshots/` live in `docs/review/.gitignore` (not the root `.gitignore`), so the review session wrote only under `docs/review/`. | Write-only-to-`docs/review` rule of the review brief. Follow-up sessions keep it; samples are re-fetched with `bash docs/review/tools/fetch-samples.sh` and never committed (licences, size). |
| DEC-02 | (b) The review brief asked for a separate review branch; **the owner chose to commit the review on `main` instead (2026-11-23)**, consistent with CLAUDE.md (work on `main`). The review commit is not pushed. **Follow-up sessions work on `main` per CLAUDE.md**: small commits, never push red; every green push deploys to the pilot (P51). | Owner decision; one branch, as the repo's rules say. A session that pushes is deploying: run the exit check first. |
| DEC-03 | (c) The pricing module (F11/F17/F20, deferred by P48) is planned in Phase D as an optional, removable module (P36), **last** (WP-D15, WP-D16). | P48 defers it; P36 keeps it removable; PRD-020 recommends the freeze. |
| DEC-04 | (d) **Real billing-provider integration is the only thing out of scope.** Subscription and quota logic (trials, downgrades, plan versions, upgrade requests, usage) is built behind a `PaymentProvider` interface with a stub implementation (WP-D4). | Review brief; BE-D7 (manual billing for pilots), P57 (prices shown, not charged). |
| DEC-05 | (e) The review did not update `docs/changelog.md`, `docs/product/known-limitations.md` or feature status blocks (write-only-to-`docs/review` rule). **Follow-up sessions update them after each item**, per CLAUDE.md. New problems found by the verifiers get ids: **VER-001** share line detail lists element models as raw version-id prefixes (empty `modelNames`, `public-share.tsx:248-256`; verify-frontend §1.8); **VER-002** share 3D panel says "0 elements of this line" for a line with 3 elements (verify-frontend §1.8); **VER-003** model and model-version pages have the bare title "boqlet" (verify-frontend §1.8, UX-020 worse); **VER-004** a 74-byte file shows "SIZE 0 MB" (verify-frontend §1.8); **VER-005** `model_version.ready` sends no email at all (`category = null`, `worker/Jobs.java:360-380`, `realtime/Notifications.java:46-48`; FM-50 missing, not partial; verify-product §1.5); **VER-006** S10 (65 MB Dutch model) resolves "0 of 0 distinct names", so its materials/types never reach the names stage (verify-engine §1.8); **VER-007** the Excel rule-chain label in BoQ!A2 carries a version id where the parent preset's slug is expected ("version-9d493c18-… -> slug"; verify-product PRD-012 detail). | CLAUDE.md working rules; the verifiers asked for these to be planned. |
| DEC-06 | (f) The **engine baseline** is the CLI path (in-process, no JSON round trip); the **stack baseline** is the worker path. S12 differs between them (engine: `TypeError` crash; stack: complete, 5 lines; 00-context §10). A-31 makes the two paths identical; until then a session must not "fix" one layer's S12 by editing the baseline of the other. | 00-context §8, §10. |
| DEC-07 | (g) The full `mvn verify` failed on two load-induced timeouts (`permissions.test.ts` P9 at 60 s; `browserSmokeAgainstJava` overall limit) and passed on a targeted re-run (00-context §4). Exit checks run it on a quiet machine; a timeout-only failure is re-run once with `-Dtest=NativeWorkerTest` and the relevant filter before it is treated as red. B-08 makes the suite load-tolerant. | Avoids false reds; never push on an unexplained red. |

### 3.2 Severity and classification calls

| Id | Decision | Rationale |
|---|---|---|
| DEC-08 | Final severities are the verifiers'. Notable changes from the reports: QS-003 high → **critical** (all Revit 2021 IFC4 slab areas doubled); ENG-020 low → medium; ENG-003, QS-004, QS-007, CAS-004, LEAD-003, PRD-002, PRD-004, PRD-005, CAS-003, UX-001, UX-004, UX-005 → medium; ENG-009, ENG-015, ENG-019, PRD-011, PRD-015, PRD-019, PRD-020, UX-002, UX-014, UX-022, CAS-007, CAS-016 → low. Rejected: **CAS-030** (Unit/Kind selects are labelled implicitly; axe clean) and **CAS-032** (not reproducible; shared-load artefact). | Verifiers reproduced with evidence; the plan uses their facts (e.g. ENG-011 "null" set is *ignored* on the worker path, not adopted; PRD-012 line-key column is already hidden; FM-123 and FM-19 are partial; FM-50 is missing). |
| DEC-09 | **High-severity control and data-integrity gaps go to Phase A** even when they are feature-shaped: LEAD-001 (data loss), LEAD-002 (silent divergence of standards), LEAD-004 (control bypass), CAS-002 (wrong numbers leave the office), ENG-002 (uploads broken). | Phase A = wrong numbers, data loss, security, crashes; these are all "a wrong or unapproved number reaches a client". |
| DEC-10 | **Classification-only defects** (QS-007) are planned in Phase A but rated below quantity defects; the fix must leave every quantity identical (rule 6) and the WP's exit check verifies that. | CLAUDE.md rule 6; verify-engine judgement. |
| DEC-11 | **Medium/low items whose fix is the same code as a high one ride along** in the same package (e.g. QS-008 with QS-001's line flags, ENG-022 with ENG-006's regex engine). | One coherent change per area; fewer baseline recaptures. |

### 3.3 Duplicate clusters merged (each kept every source id)

| Id | Cluster → item | Not merged, because the fix differs |
|---|---|---|
| DEC-12 | QS-001 = PRD-001 = CAS-001 (+ LEAD-016 symptom, + FM-117) → A-01, A-02 (two root causes: missing `BaseQuantities.GrossArea`; adopting a ×1000 reported value) | LEAD-016's general plausibility checks → A-07 with QS-013; QS-002's blocking policy → A-04 |
| DEC-13 | Wizard cluster PRD-002 = PRD-014 = CAS-006 = UX-004 = UX-035 (+ FM-62/63/64, FM-11 gap) → C-34, C-35, C-36 | UX-034 (poster language) → C-37 |
| DEC-14 | Names cluster QS-022 ≈ PRD-006 ≈ CAS-004 (+ FM-98) → C-16 (answerable name questions) and D-06 (names at scale, FM-27) | ENG-009 (blocking detected by regex over JSON) → A-26 |
| DEC-15 | Demo presets PRD-009 = CAS-009 = UX-036 (+ FM-121) → C-42 | LEAD-015 (org policy of allowed presets) → D-29 |
| DEC-16 | Layout pressure UX-003 = CAS-031 = QS-019 = UX-008 (+ UX-026, UX-027) → C-01 (height, toolbar, bulk bar) and C-03 (width: detail drawer, description priority) | UX-001 status gutter → C-02 (it also serves UX-010, UX-044) |
| DEC-17 | Watermark PRD-026 = CAS-029 → C-21 | — |
| DEC-18 | Client Excel PRD-012 = CAS-015 (+ FM-120) → C-22 | QS-016 is split: print setup → C-21, item numbers/texts → C-23, split-line descriptions (with CAS-025) → C-24, CSV/dimension sheet → D-40 |
| DEC-19 | Notifications CAS-026 = UX-023 = LEAD-019 (+ VER-005, FM-50) → C-49 | UX-041 activity entries → C-51 |
| DEC-20 | Set-password CAS-019 = PRD-022 = UX-032 → C-28; onboarding fields CAS-007 = CAS-020 = PRD-023 → C-29; invite promise CAS-021 = PRD-024 = UX-033 (+ FM-05) → C-30; upload CAS-022 = PRD-025 = UX-012 (+ FM-17) → C-38; failed parse CAS-010 = UX-011 → C-39 (engine codes ENG-012 → A-32) | — |
| DEC-21 | Pricing copy PRD-027 = UX-039 = CAS-012 (display part) → C-43; Free cannot sell PRD-003 (+ CAS-012 pass, LEAD-011 price part) → D-16, D-19 | LEAD-011 seat counting by role → D-20 |
| DEC-22 | Reveals ENG-023 ~ QS-020 → A-12 (one slot change: reveals move to finishes and are counted once per face) | QS-009 (finishes ignore the opening rule) → A-11 |
| DEC-23 | Oracles ENG-027 ~ QS-021 → B-02, B-03, B-04 (split by kind of test) | QS-004 wall method → A-09 (changes numbers; B-03 re-derives the hand values independently) |
| DEC-24 | Contradiction/completion ENG-020 ~ QS-002 → A-19 (overlaps) and A-04 (contradictions) | PRD-015 = CAS-023 wording → C-20 |
| DEC-25 | Main-material mechanism CAS-017 ~ LEAD-003 | CAS-017 → A-14 (slab concrete from concrete layers); LEAD-003 → D-24 (org answer policy) |
| DEC-26 | Share edits CAS-028 ~ LEAD-004 | LEAD-004 → A-46 (control); CAS-028 → C-27 (share-dialog option) |
| DEC-27 | Reviewer choice ENG-016 ~ LEAD-009 | ENG-016 → B-14 (`canReview` from the API); LEAD-009 → D-28 (approval policy) |
| DEC-28 | Share labels UX-009 = UX-046 = VER-001 (+ VER-002) → C-25; UX-010 + CAS-016 + FM-67 → C-26 | — |
| DEC-29 | Viewers' Changes tab LEAD-020 = FM-39 → C-14 | — |
| DEC-30 | Disabled reasons UX-013 ~ UX-014 → C-52; dashboard UX-018 = LEAD-023 (+ UX-038) → C-50 | — |

Count: 19 merged clusters (DEC-12…DEC-30). Elsewhere a finding is listed in more than one item only when
its parts need different fixes (coverage table, section 7).

### 3.4 Conflict resolutions (personas, code vs spec)

| Id | Conflict | Decision | Rationale |
|---|---|---|---|
| DEC-31 | **Reported value vs geometry** (QS-001/003): "always geometry" vs "always the file" | Unit-scale ratios (10^±3, 10^±6 within 2 %) are treated as exporter unit errors: the geometry is used, the question stays (non-blocking, geometry recommended) and the line carries a note. Other contradictions above a **block threshold** (default 50 %, a resolution setting) block, with the recommendation chosen by plausibility (closed mesh → geometry). Below it, as today. | Keeps K13 (both values logged) and rule 5; fixes the critical cases without blocking every Revit model. |
| DEC-32 | QS-002 "downgrade name questions that only affect a code" | **Not adopted.** Name answers also move quantities (Air → `air_gap` creates a 68,713 m³ concrete line, verify-engine §4); blocking stays as today except that A-27 detects referenced fields from the AST, and C-16 gives blocking name questions a "Not relevant" answer. | Verifier evidence; rule 5. |
| DEC-33 | ENG-008 "claim `body` by default" | **Not adopted.** Instead a non-blocking `double_count` warning when an element feeds two *item* rules of the same quantity family without a declared claim (A-20); a new BR in `business-rules.md`. | Wall + paint + formwork legitimately share an element; a default claim would fire on every finish rule. |
| DEC-34 | Wall area method (QS-004) and the Duplex test (QS-021) | Wall area comes from the measured faces net of openings; volume ÷ thickness becomes a cross-check that raises a contradiction (A-09). `HAND_BOQ` party-wall values are re-derived by hand from the faces and updated in the same commit with the reason (rule 7); B-03 re-derives the remaining walls independently. | Rule 7 allows intended changes with a stated reason; the face area is the reference method (04 A2). |
| DEC-35 | Reveals (QS-020, ENG-023) | Reveals belong to finishes (plaster, paint, lining) and are counted once per face with depth per face; the `wall_add_reveals` slot moves from the walls item to the finish items; `standard-style-example` is updated. `rules-language.md` presets table changes. | QS practice; avoids overstating structure and the double count. |
| DEC-36 | Proxies (QS-014) | Proxies are no longer billed by default: `include_proxies` default `false` in `as-modelled.json`; proxies become `unmatched` questions grouped by type (never silently dropped), with an answer to measure one by count/area/volume. | Rule 5; entourage objects never belong in a BoQ. |
| DEC-37 | Federation duplicates (QS-006) and overlaps (ENG-020) | Same-GlobalId copies that differ in class, type, material, thickness or quantity beyond tolerance raise a `duplicate_conflict` question showing both values; the default answer is the **owning discipline's** copy. Overlap questions block by default (`federation.overlapBlocking: true`, a federation setting); no new run status (avoids a types-wide status change). | Hidden discipline clashes and "complete" with a double count are worse than one more question. |
| DEC-38 | **Casual vs power user — edits and Excel** (CAS-002, CAS-005) | Keep rule 4 (only the engine computes): no client-side "apply edits". The sheet's Excel button, when inputs are pending, offers "Generate and export" (default) or "Export the last run" and says what is missing; no silent auto-regenerate (processing minutes, large models). The pending state gets a clearer banner (C-08). | verify-backend judgement; one evaluator. |
| DEC-39 | **Wizard depth** (P18 vs PRD-002/CAS-006) | **P18 is kept** (the wizard stays required for a new org). It becomes cheap and useful: the sample Duplex exists from org creation and is the wizard's preview model, one button publishes the whole suggested setup, steps 2–3 show summary cards instead of embedded editors, formulas sit behind a closed disclosure, no-effect questions are hidden. | Satisfies casual users (one click) and firms (the wizard previews on a real model) without overturning P18 / P54 Q57. |
| DEC-40 | **Client-facing vs audit Excel** (PRD-012, CAS-015, QS-016) | Two export profiles, `issue` (Cover with firm and client, BoQ, optional Calculation; no internal ids) and `working` (today's workbook). Contract first: `profile` on the export request (`packages/api/openapi.yaml`). The run/sheet default stays `working`; the frozen saved-version export and the share page download default to `issue`. The hidden line-key column and `_boqlet` sheet stay in both (round trip, K20). | Both personas get their document; round-trip import keeps working. |
| DEC-41 | **Showing edits on share pages** (CAS-028 vs P54 Q52) | P54 Q52 stays the default (edited quantity shown as edited with the engine's value, no reason). The share dialog gets "Show edit marks and the measured value" (default on); off shows the quantity only. F18 §2 ("no edits history") is corrected to P54 Q52. | Doesn't overturn P54; gives contractors the choice. |
| DEC-42 | **Approval vs sharing** (LEAD-004: F09 "a formal check before something leaves the office" vs F18 "share the working version") | When the org has `approvalRequired`, people who can't approve may create links only to saved (issued) versions or `latest_issued`; leads/approvers keep working-version links with the WORKING watermark. An org setting "Share only saved versions" applies it to everyone. F18 §1 is amended to defer to F09. | The firm's control must hold; the spec conflict is resolved in favour of the control. |
| DEC-43 | **Decisions per project vs per BoQ** (ENG-032, LEAD-003) | Keep project-wide decisions (F05, O5, rule 9); no rule-set id in question ids (would orphan stored decisions). The answer dialog shows the scope ("applies to 3 BoQs", from the existing `dryRun`) and who answered before (C-17). Org-level consistency is a Phase D feature (D-24: conflicting answers across projects, promotion of non-name answers as proposals). | Verifier: scoping to BoQs contradicts F05/O5. |
| DEC-44 | **Project defaults** (LEAD-002) | No floating "latest of preset X" defaults (a regenerate would silently move quantities to a new standard, against BR-07). Instead: default pickers at project creation and in project settings (FM-12), a "newer version available" badge on project defaults and BoQ inputs (like models), a "move to latest" action per BoQ and a bulk one in "where used", and a warning on archived defaults (FM-13). | verify-backend judgement. |
| DEC-45 | **Starring** (LEAD-008: two starred rule sets, `updated_at` picks; a draft save flips the default) | One explicit org default per preset kind (a radio "Default for new projects"), set deliberately and audited; draft saves never change it. Starring stays a favourite marker only. F10 and F02 change. | Removes a silent, order-dependent default. |
| DEC-46 | **Sheet density** (UX-007, UX-048 vs guidelines) | Implement the guidelines' density switch (Compact 28 / Default 32 / Comfortable 36), default 32 px; sortable headers inside groups (grouped order stays the default); column resize; a "Wrap text" toggle giving the F06 three-line clamp. | Guidelines are owner-confirmed (P41/P43); power users ask for it. |
| DEC-47 | **UX-001 Source column hidden beside 3D** (TF-107 trade-off) | Replace the hidden column by an always-visible narrow **status gutter** (icon + tag, `aria-label`) next to the line number; Storey drops first when width is short. The same component marks status on the share page and at 1024 px. | Resolves the TF-107 trade-off instead of reversing it. |
| DEC-48 | **UX-013 "keep primary buttons enabled"** vs the guidelines' disabled style | Keep the disabled style; add a visible reason next to the button and inline validation under fields. | verify-frontend judgement 8. |
| DEC-49 | **UX-016 checkbox accent**: `--link` (purple) vs `--foreground` (ink) | Ink (`--foreground`); purple is reserved for act/here (P55). | verify-frontend left it to the owner; P55 decides it. |
| DEC-50 | **UX-002 focus jump** fix | Fix the StrictMode-unsafe guard in `useRefocusWhenLost` (compare the previous dependency value, not a mount flag); refocus only after a user-initiated change. | Root cause per verify-frontend; production unaffected today but the guard is fragile. |
| DEC-51 | **Failed upload numbering** (UX-011 "don't number a version until it parses") | Keep version numbers (history stays honest); label failed ones "failed attempt", let them be removed (uses the existing `DELETE /model-versions/{id}`), show them in the models list, and let a failed job be dismissed from Needs you. | Renumbering would break references in notifications and audit. |
| DEC-52 | **Single session and splash** (PRD-028 vs P22, P56) | **Keep P22 and P56.** Only honour `prefers-reduced-motion` (skip the animation). The two-device request is recorded for the owner. | Settled decisions; the splash is already skippable. |
| DEC-53 | **Market and export formats** (PRD-005) | No change of first market (personas.md names a class of design-led markets, several use Excel). Phase D adds an export-format adapter with CSV, PDF and a dimension sheet first (D-40), then GAEB DA XML / ÖNORM A 2063 / IfcCostSchedule adapters (D-41) after a sourcing check: exchange-format schemas only, never licensed standard texts or tables (rule 8). | International principle (P35), rule 8, Q12 stays the market question. |
| DEC-54 | **Rates in the core** (PRD-021 vs P32/P36) | A simple firm rate library keyed by item code is built as the **first slice of the optional pricing module** (D-60), behind its flag and plan entitlement, removable (P36). Not core. | Keeps P32/P36; delivers the cost-check job early within Phase D. |
| DEC-55 | **Pricing model** (PRD-019, LEAD-011) | The commercial model stays the admin's data (P57, P17). Code adds only mechanisms plans can't express today: an expiring plan / pass (D-16), seat counting by role (D-20). Prices are not seeded by code. | P57: limits and prices are data. |
| DEC-56 | **Imperial** (PRD-016) | Interim: the unit-system choice says "Output is metric for now" (onboarding, project, rule-set editor) instead of hiding it (keeps the stored preference); D-09 builds imperial output on the unit registry. | International principle; no silent ignore. |
| DEC-57 | **Preset cleanup** (PRD-009) | Preset ids and files stay (tests, the CLI default and the review baseline use `acme-cost-codes`, `demo-trades`, `acme-house-rules`, `demo-tweaked`). They are marked `example` in the seed (`V5__Seed_system_presets.java` / a new migration) and hidden from pickers and the wizard by default; the Library shows them under "Examples" with "Show examples"; "Duplex project answers" is used only by the sample project. Federation and Resolution move under "Advanced". | No baseline churn; customers stop seeing fixtures. |
| DEC-58 | **Grouping without a classification** (CAS-008) | The sheet offers grouping by storey and by "measured as" (rule) without a classification — a view, no number changes (rule 6). New orgs get no default classification (the stack baseline relies on that); the wizard's step 2 offers "Use simple trade sections" as a choice. | Rule 6; avoids an unasked default. |
| DEC-59 | **Sample project decisions** (QS-017) | Seeded decisions are attributed to a system actor ("boqlet sample"), and the party-wall contradiction is left open with an explanatory note so the sample teaches it. | Audit honesty; teaching value. |
| DEC-60 | **Viewers and the change report** (LEAD-020, FM-39) | Show Changes to everyone who can view the BoQ (the API already allows it). **Refines P54 Q44 — owner to confirm**; if declined, document Changes as "editors only" in F09/screens.md and close LEAD-020 as by design. | The change report is what read-only managers want most. |
| DEC-61 | **Approval policy** (LEAD-009 vs F09 §4 "approver or lead") | Keep the default; add an org option "Only the chosen reviewers may approve" and a notice to the chosen reviewers when someone else approves; optional strict approver ≠ saver. F09 §4 gains the option. | Extends, doesn't overturn. |
| DEC-62 | **Legacy OIDC/Keycloak path** (ENG-029) | Remove it in B-16 — **owner to confirm** (it removes the documented rollback path in `docs/operations/auth-and-deploys.md:19`). If the owner declines, keep it, add a test that boots it, and label it "rollback only" in the code and docs. | A rollback across the native-auth migrations (V15+) is no longer realistic; a second auth path costs security effort. |
| DEC-63 | **Staging** (FM-78 vs P51) | Planned (D-58) but **overturns P51 — owner to confirm**; the item is not executed until confirmed. | P51 says one environment "until further notice". |
| DEC-64 | **Worker authentication** (FM-74 vs P54 Q47) | A shared secret on worker HTTP/rpc is added now (A-36); scoped storage identity later (D-50). P54 Q47 accepted the gap *for the pilot*; closing it does not overturn it. | ENG-006 makes the engine the weakest boundary. |
| DEC-65 | **Regex dialect** (ENG-006, ENG-022) | User patterns run on RE2 (`google-re2`, linear time); the documented dialect becomes "RE2 syntax" in `packages/types/src/dictionary.ts` (types first) and the guides; patterns RE2 refuses are rejected at check with a clear message. | One fix settles both findings. |
| DEC-66 | **Usage minutes** (FM-57) | Minutes are the engine's processing time (`durationMs`), as built; `plans-and-limits.md` is corrected (queue waits are not billed). | Fairer to customers; the code already does it. |
| DEC-67 | **Share rate limit** (FM-68) | Keep 300/min (configurable, `BOQLET_PUBLIC_SHARE_REQUESTS_PER_MINUTE`); F18 is corrected (a share view makes several calls). | Spec number was arbitrary; code value works. |
| DEC-68 | **"Generate a BoQ" from the model-ready notification** (FM-23) | Accept the built behaviour (the notification opens the version page, which has the primary "Generate a BoQ"); F04 is corrected. | Same outcome, one click more, no code. |
| DEC-69 | **Email language** (FM-49) | Emails follow the user's UI locale; while the UI is English-only, emails are English; the Serbian templates stay for when an `sr` UI ships (D-08). F13 is corrected. | P07/P35; consistency. |
| DEC-70 | **`ownedOrgsPerUser` on ownership transfer** (FM-08; F01 vs plans-and-limits disagree) | Enforce it on transfer too (D-14); `plans-and-limits.md` "Definitions" is aligned with F01. | Otherwise the limit is trivially bypassed. |
| DEC-71 | **Mobile < 768 px** (CAS-016, UX-043) | Out of v1 scope (nfr.md); only the cheap fixes (quantity cell wraps, chrome doesn't overflow) are planned. | nfr.md. |
| DEC-72 | **Who may create projects** (LEAD-013) | New org setting, default "every member" (today's permissions.md); `permissions.md` documents the setting. | Teams ask for it; default unchanged. |
| DEC-73 | **S10 "0 names"** (VER-006) | Treated as a suspected engine defect in Phase A (A-33): investigate first; if names are genuinely all resolved by IFC class, document that and close. | A 65 MB real model with zero names is implausible. |
| DEC-74 | **Order inside Phase A** | Engine quantity packages first (WP-A1…A5) because their baseline changes compound; each package recaptures the baseline before the next starts. | Keeps baseline diffs attributable to one item. |
| DEC-75 | **Global search** (FM-31) is planned in Phase C (C-09) as a power-user flow, not Phase D. | It is navigation, not a new capability. |
| DEC-76 | **Reference-project accuracy validation** (PRD-007, FM-83) is the first Phase D package (WP-D1), before commercial work. | "Before any paid pilot" (PRD-007); trust precedes billing. |

### 3.6 Judgement calls made while executing packages

Calls a package session made where an item was ambiguous or its text disagreed with the code or with another
item. The package's PROGRESS.md row points here.

| Id | Package / item | Decision | Rationale |
|---|---|---|---|
| DEC-77 | WP-A1 A-02 | **999× is a unit error.** A-02's Tests line lists "999 (not a unit error)", but the rule it implements (DEC-31, A-02's approach) is "within 2 % of 10^±3 / 10^±6", and 999 is 0.1 % from 1000. The 2 % rule is kept; tests pin 999× and 1019× as unit errors and 970×, 1030× as ordinary contradictions. | The documented rule wins over one example in a test list; a band narrower than 0.1 % would miss real exports rounded to a few digits. |
| DEC-78 | WP-A1 A-03 | **"Width exceeds the plan dimensions" applies only to clear plates** (the gate the existing thickness check uses: thin axis ≤ half the middle one, sides within 30 %). | S07/S08 steel piles are modelled as `IfcSlab` BASESLAB with `Width` = their 6 m length, consistent with their stated volume and area; their "plan" is 0.3 m, so the literal rule would turn every pile into a 0.3 m plate. |
| DEC-79 | WP-A1 A-02…A-04 | **A contradiction's `suggestion` is what the engine uses while nobody answers**, as `Question.suggestion` is documented ("what the engine would use if nobody answers"); "recommended" and "used" are therefore the same. A question collecting several elements suggests the geometry as soon as one of them uses it (unit error, implausible value, a plate's stated Width); each element's own line note and log say what it used. | One meaning for `suggestion` in the contract; a recommendation the engine does not follow would leave the ×1000 value in a blocking run's interim sheet. |
| DEC-80 | WP-A1 A-04 | **`presets/settings/resolution.json` is not edited**; the defaults (10 / 50) live in the type's docs and `measure.py`. | `V5__Seed_system_presets` seeds system presets once: a new key in the file would reach fresh databases only, and the pilot's copy would differ from every developer's. Absent keys take the defaults everywhere. |
| DEC-81 | WP-A1 A-04 | **Resolution drafts are checked by the engine before publishing** (`presets.check("resolution")`, registered in `Library.java` CHECKS); `ResolutionSettings` gains optional `id` / `name`. Federation drafts stay unchecked (N-01). | A-04's "preset check refuses bad values" needs the check to run; the new scenario showed that the Library writes `id`/`name` into every resolution preset, which the schema refused, so a run on an org resolution preset could not pass the worker's schema check (a pre-existing defect, fixed because A-04's acceptance depends on it). |
| DEC-82 | WP-A1 | **The baseline is recaptured once, in the package's last commit**, not per item; each item's baseline effect is recorded in PROGRESS.md's log with its item id. | The Phase A text ("every package that moves numbers recaptures the baseline in its last commit"); a full capture takes ~50 min. |
| DEC-83 | WP-A2 A-05 | **A line fed by any open contradiction is "to confirm"**, blocking or not, unit errors included, and `stats.flaggedLines` counts these lines (no new stats key); the line keeps its `source`; a person's quantity edit confirms it. A-05's acceptance "lines with no missing data unchanged" is read as *quantities* unchanged. | A-05's title asks for contradiction-fed lines; Java keeps a fixed set of stats keys (`RunJob.retain`), so a new key would need a contract change for one count. The Duplex party-wall line becomes "to confirm", which matches DEC-59 (the sample keeps that contradiction open to teach it). |
| DEC-84 | WP-A2 A-06 | **The trace names contradiction answers and `missing_data` values**, with the author's display name and the time from the job input; name and `unmatched` answers are counted in `decisionsApplied` but not named per element (a known limitation). `TraceDecision.answer` is schema `{}`; public share lines drop trace decisions (BR-56). | Those two kinds change how an element is measured; name answers act through the dictionary layer and need their own wiring. The Java generator cannot read a nested multi-type field, and the existing BR-56 scenario caught the share leak. |
| DEC-85 | WP-A2 A-07 | **Name words are a multilingual default list in the resolution settings, matched as whole words** (not regexes, so no ReDoS before A-35); the floor-line check covers floor slabs only, with a 1 % margin; pile caps warn too ("cap" is in the item's list); no "treat as IfcPile / IfcFooting" action, because no reclassification rule exists (the item's own condition). | CLAUDE.md rule 10 (no single-language defaults); S03's pitched roof and S10's one-storey slabs were false positives at the exit check. |
| DEC-86 | WP-A2 A-08 | **Every door or window that fills no opening warns, one warning each**, also on models that have no openings at all (S10: 464). Grouping them is a later item (N-06). | The item asks for each element with its nearest wall; S10 genuinely has no `IfcOpeningElement`, so none of its walls is reduced. |
| DEC-87 | WP-A3 A-09 | **Faces are a wall's area only when its oriented box is at most 1.5x its thickness thick** (besides the existing clear-plate gate and a horizontal thin axis); otherwise volume / thickness stays. **Layer volumes stay layer area x layer thickness** (the documented breakdown rule), so a notched wall's layers add up to a little more than its volume (known-limitations "Wall area"). Consequence: an answer to a wall's thickness or volume contradiction no longer moves its m2 area (only m3, thickness-based quantities and the description); `test_versions.py` now checks the answer on the line trace instead. | The item's risk line (curved walls: faces are selected by normal); a box much thicker than the wall is a curved or bent wall whose faces the normal test only partly finds. Scaling layers to the volume would change the breakdown contract and every layer line; A-24 (WP-A6) owns breakdown volumes. |
| DEC-88 | WP-A3 A-10 | **Contact faces are detected geometrically, against solids of the structural classes in the same model, whatever their material; `PARSE_FORMAT` is not bumped.** A point 2 cm outside a vertical face, on a fixed 0.2 m lattice, lying inside another closed footing, wall, slab, column, pile or beam (winding number; no spatial index, `rtree` is not installed) marks contact. The field is optional: a parse made before A-10 falls back to 2 x (length + width) x height. | The item says "less faces in contact with other concrete where detectable": the parser does not resolve materials, and formwork is not needed against any solid. Bumping the format would make every run on the pilot's stored parses fail (`parse_format_mismatch`; nothing re-parses automatically), the comment in `parse.py` now says when to bump. |
| DEC-89 | WP-A3 A-11 | **Paint to plasterboard becomes an item rule** (face breakdown, `claims: ["paint"]`), not a derived rule with a new expression function; **`paint_walls_formula` is removed** with its room-faces choice; the "separate slot the firm may change" is `finish_openings` (`as_walls` default / `own`) with three `finish_opening_*` slots. Three engine fixes the item needs: `partFilter` after breakdown, face parts deduct their share of the openings, and a side's room faces are scaled to the side when the uncovered sliver is too small to be a face. Which face carries which layer comes from the IFC layer-set usage and the placement (already parsed); unknown, the last layer goes on side a (noted). | A derived rule only evaluates an expression: following the wall's five opening modes there would need a second deduction implementation (rule 4: one place). A distinct claim keeps A-20's "two item rules of one family without a claim" quiet. A firm patch that set the removed slot still runs (patches are validated on their own), its value ignored; `presets.check` refuses it in a new draft. |
| DEC-90 | WP-A3 A-12 | **Reveal depth per face = the opening's depth / 2 (frame taken as central), for every `addReveals`, not only on finishes; the wall slot is removed, not renamed** (`finish_add_reveals` on `paint-walls`). The package's expected "S05/S03/S07/S09-standard wall areas lose reveals" does not happen: standard-style-example removes the `walls` item and its `wall-layers` never had `addReveals`, so `wall_add_reveals: true` changed nothing (no baseline run has an `add.reveals` step); those runs' paint lines gain reveals instead. `room-walls` (a formula over the room's net wall area) gets no reveals. | The opening's frame position is not parsed ("or the opening's depth on that face" is not available); half per face makes `both` and two face parts agree. One rule for every deduction keeps a firm's own `addReveals` consistent with the preset's. |
| DEC-91 | WP-A3 A-13 | **The slab-edge default stays "outer edge and the edges of openings"** (now `(src.perimeter_outer + src.perimeter_openings) * src.thickness`, the same number as the old `src.perimeter * src.thickness`); "Outer edge only" is the other choice. `perimeter_openings` comes from the openings' plan boxes, `perimeter_outer` = perimeter less that; a reported `Perimeter` is the total; a perimeter not longer than its openings' edges is taken as outer. Firm patches holding the old second formula are not rewritten. | The old default's label said "outer edge" while it measured both; keeping the number (formwork to opening edges is formwork) avoids a silent drop in every BoQ with slab openings. The opening outline is not parsed (box only). Stored patches are firm data (never edited by a code change). |
| DEC-92 | WP-A3 exit check | **A repeatable Flyway migration publishes changed system presets as new versions, parents first; pinned versions stay** (D81). Done inside WP-A3 rather than as a new item, because the package's preset changes (A-10 to A-13) otherwise never reach the stack or the pilot, and its expected baseline names the stack runs. No version is edited in place; the version ids continue V5's naming (`...:<slug>:<n>`); a fresh database gets no extra version. | The stack layer of the first full compare showed A-09 (engine) but not A-10/A-11 (presets): V5 seeds once and nothing else writes system presets. Editing version 1 in place would silently move pinned BoQs (rule 7 asks for visible changes). |
| DEC-93 | WP-A4 A-14 | **In-situ means concrete layers without screed and precast (default), with a slot for every concrete layer; a single-layer part keeps the element's volumes; N-10 (concrete masonry resolving to concrete) is fixed here.** The item's acceptance "S09: in-situ concrete = precast/concrete layers only" became: S09 has no in-situ concrete (its floors are screed, insulation, air, block and precast; "Simple floor" is screed on a floor block). | CAS-017 itself lists screed and precast among the layers that are not in-situ concrete; the item calls the line "In-situ concrete". Without the dictionary fix the S09 block layers would have stayed "concrete" and the item would have measured blocks. A single layer is the element, so its reported or measured volume is the right one (S05's 127 mm slabs unchanged); A-24 still owns multi-layer volumes. |
| DEC-94 | WP-A5 A-18 | **One `duplicate_conflict` question per GlobalId** (the item's id), not grouped by type; it **blocks** when a quantity differs beyond the resolution settings' `contradictionBlockPct` (the item names no blocking rule; same thresholds as contradictions), and the warn threshold judges quantities as larger / smaller − 1. **The owning discipline is judged on every copy** (a listed, non-`rest` discipline whose selectors match any copy), and this order (body, owner, own copy, model order) applies to all copies, not only conflicting ones (one predictable rule; copies that agree give the same numbers). **Aggregates compare names only**, and a value only one copy has is no conflict. Lines fed by an open one are not marked to confirm (N-13). | The certification roof's two copies are aggregates of different parts (slabs vs girders), so comparing their rolled-up volumes would have blocked a correct federation; F01's 8 steel piles differ only in material, and per-object answers keep the id stable across versions. |
| DEC-95 | WP-A5 A-21 | **IsExternal is a fallback after the dictionary type, not an override**: "add `OR is_external` to external walls" would have coded the Duplex party wall (type `wall.party`, IsExternal TRUE) external, against the documented rule that the type wins (test_duplex); the contradiction becomes a `code_check` warning instead. **The check is data**, a new `MapRule.expect` condition, not wall logic in `classify.py` (rule 3). **Catch-all walls go to ACME's existing `Z.99` "To be classified"** rather than `onUnmapped: ask`, so the run gains no questions; demo-trades' catch-all `masonry` becomes masonry-only (99 Other is its "to be classified"); uniclass2015-ef is not applicable (`EF_25_10 Walls` holds every wall). Standard-style `wall-layers` lines are not keyed by `is_external`, so ACME's wall rules now give `mixed_line` warnings where a layer line mixes external and internal walls (N-14). | The item's own acceptance (S01/S07/S09 external walls coded external) holds either way; the order keeps every existing code that a type decides. |
| DEC-96 | WP-A6 A-24 | **Material groups follow the layer rule (area x thickness), and the sum check logs instead of flagging or scaling.** The item's acceptance "Duplex walls material gross total = 239.76 m3 ± 0.1 %" cannot hold with its own change ("gross_volume = gross_area × t per material group, as for layers"): layers give 243.70 m3 on the Duplex, +1.6 % from its four notched walls (DEC-87), and material groups now equal layers exactly (the ×4.6 is gone). Scaling parts to the solid would move shipped layer lines (`slab-concrete`, `wall-layers` formwork), which the package's expected baseline excludes; flagging every notched wall's lines "to confirm" would mark correct Duplex lines. A warning in the log names both sums (2 % tolerance, at least 1 litre; volume items only); no shipped preset × sample triggers it. | The layer rule is documented (D76, DEC-87); the known-limitations row keeps "layer volumes as a share of the element's volume" as the later fix. |
| DEC-97 | WP-A6 A-27 | **A capped expression is a `/presets/check` problem (200, `ok: false`), not a `400`.** The item's acceptance says "`POST /presets/check` with the repro → `400` with a problem location", but the contract documents only `200 CheckResponse` for that endpoint and every other invalid draft (syntax errors included) comes back as `ok: false` with its problems, which the Library shows inline; a 400 would make one kind of bad expression behave unlike the rest. The location is in the problem text ("nested too deeply at 2000"). The 400 path exists where input is refused rather than checked: the worker's 422 becomes the API's `400 engine_input`. A third cap (200 chained operators) is added because the evaluator recurses once per operator, so a long flat `a + b + ...` within 10,000 characters would still exceed Python's stack. The Java test is the shared scenario (`line-edits.test.ts`, run by `NativeWorkerTest` against Java) rather than `ErrorResponsesTest`, which has no engine. | No contract change for one error; the outage-looking 503 is what the item fixes. |
| DEC-98 | WP-A8 A-31 | **Renamed unnamed sets are kept, not adopted as reported quantities.** S12's unnamed sets hold "Volume", "Total Surface Area" and "Footprint Area" under no set name; no quantity source names `#<id>` sets, so they stay in the element's data (and the `pset_renamed` check) without becoming a reported volume, as on the worker path before. The item's risk ("the renamed sets' quantities now count") would need a source pattern guessing what an unnamed set means; the sources stay data a firm can extend (`quantity_sources.json`). The in-process parity is done in `parse_file` (a JSON round trip of the ParsedModel), not by schema-validating every parse, so the CLI, the review tool and the tests all take the worker's path. | S12's engine lines now equal the stack's (5 lines, same quantities); guessing would change S12 against the stack. |
| DEC-99 | WP-A8 A-34 | **The rule chain is shown as names and versions everywhere, so the engine layer's Excel changes too.** The package expected no engine-layer change (system presets have slug ids), but the fix that meets the acceptance ("Rules: Petra rules v3 → As modelled v1") is one format for every chain: BoQ!A2 and the Inputs sheet's "Rule set chain" read `meta.chainLabel` (each level's name and version, the rule set first), so every engine run's A2 reads e.g. "Rules: As modelled (master template) v1.0.0" instead of "Rules: As modelled (master template) (as-modelled)". `meta.chain` (ids) stays for machines. The API puts the published version number into each level's document, so the stack shows "v3", not the file's "1.0.0". | One label rule instead of a special case for `version-` ids; the cell text is the only difference (no quantity, code or status). |
| DEC-100 | WP-A9 A-35 | **Unsaved dictionaries need the right to edit presets, which an org library editor has on any project they can see; a stored pattern RE2 refuses fails the run; `` next to a non-ASCII letter is refused.** The item says "require `editPresets` (library editor)"; a project-role check alone would have taken P54 Q43's preview away from library editors who are viewers on a project, so `ProjectAccess.presetEditor` accepts owner, admin and library_editor or the project's `editPresets`. A pattern RE2 refuses (published before RE2, or in an unsaved draft) raises a `ValueError` naming the entry (an `engine_input` error), not a silent non-match (CLAUDE.md rule 5). RE2's ``/`\w`/`\d` are ASCII; Latin-script names are also matched accent-folded, so shipped patterns match exactly as before (3,800 pattern x name pairs compared), and `` written next to a non-ASCII letter, which could never match, is refused with the `\pL` spelling. The acceptance's 10 ms: 0.06 ms measured. The editor's `flags` field is not read by the engine (N-17, a known limitation). Found at the targeted scenario run: the generated DTO defaults `draftDictionaries` to `[]`, so the check is on a non-empty list (b94db4f). | P54 Q43 stays as answered; rule 5; international names (rule 10). |
| DEC-101 | WP-A9 A-36 | **The worker enforces the token only once it has one.** The pilot's deploy reuses the root-owned Compose file and `pilot.env` (`deploy-release.sh`; Compose and secrets are operator tasks), so a worker refusing every call without a token would break every rpc on the first green push. Without `BOQLET_WORKER_TOKEN` both sides keep the network-boundary control and the worker logs a warning; the operator sets `WORKER_TOKEN` and recreates `api` and `engine` together (`docs/operations/pilot.md` "Worker token", written before any push). The FastAPI docs and `/openapi.json` are switched off on the internal service as well. | The item's risk line (deploy ordering); never push red. |
| DEC-102 | WP-A9 A-37 | **One body for every `404 not_found`, set in `ApiException`, instead of mapping each access helper.** Mapping per resource (the item's second option) would leave the next helper to get it wrong; every `not_found` now says "The resource was not found." (the specific text stays the exception's message for the log), as do the unknown-route handlers. No test or app text read the specific messages (the app shows its own `not_found` text). | One rule in one place covers BoQs, runs, revisions, presets, models, jobs, notifications. |
| DEC-103 | WP-A9 A-38 | **`proxy.ts`, not `middleware.ts`; inline styles allowed; report-only by default in production with a report endpoint; no `upgrade-insecure-requests`.** Next 16 renamed middleware to `proxy` (bundled docs). Server-rendered `style` attributes need `style-src 'unsafe-inline'` (a nonce would disable it). "Report-only first on the pilot" needs reports someone can read, so `/csp-report` logs a masked `csp.violation` line, and the default stays report-only until the pilot has run one deploy without reports (N-18); `next dev` and the browser smoke enforce, so a violation fails CI. The storage origin is configuration (`BOQLET_STORAGE_ORIGIN`), with "any https origin" when unset so a pilot whose Compose file predates it is not broken. `upgrade-insecure-requests` would break the local stack's plain-http storage, and HSTS already covers the pilot. | The item's approach and risk ("blocked signed-URL uploads or the viewer"); checked in a browser on a dev and a production build. |
| DEC-104 | WP-A9 A-39 | **Editing a link of an archived BoQ is refused too**, with the same `409 boq_archived`; revoking stays allowed. The item names creation; an edit can revive an expired link (P54 Q46), which is sharing again. The contract gains the `409` on `updateShareLink` (it already answered one for revoked links). | "Archived content can't be published" (the item's why). |
| DEC-105 | WP-A10 A-40 | **Resume keeps its state in the tab's memory, and "re-request URLs if expired" is a new endpoint.** The uploader keeps the parts sent and their ETags in memory (`UploadSession`), not in browser storage, so a reload starts a new version (known limitation); `renewModelUpload` (`POST /model-versions/{id}/upload`, contract C22) re-signs the same multipart upload. A renew after 24 h answers `409 upload_expired` without recording the failure (a refusal rolls the transaction back; the hourly sweep or `complete` records it). Parts go three at a time; retries cover no answer, 403 (after renewing), 408, 429 and 5xx. | The item asks for resume "within the URL lifetime (re-request URLs if expired)"; the API had no way to re-sign. Persisting signed URLs and file handles across reloads would need IndexedDB and the File System Access API, more than the item's M effort. |
| DEC-106 | WP-A10 A-41 | **The dialog names what changed, not "N edits and M answers"; the file name ends `_run<yyyyMMdd-HHmmss>` (UTC), not `_run<HHMM>`; the BoQ sheet's header line carries the note too.** `pendingChanges` (the header's words: line edits, answers, models, ...) is what the API knows without a new count; counting edits would need a contract change for one dialog. The run's date and seconds are in the name because the browser check exported a run from three days earlier as `..._2026-11-25_run1335` (read as today), and two runs a few seconds apart would share `HHMM`. "Generate and export" is offered only to someone who can edit the BoQ (`editBoqs`); others see why and export the last run. | The item's own fallback ("or run number") shows the name format is open; runs have no number in the contract. |
| DEC-107 | WP-A10 A-42 | **Label by effect, binding unchanged.** `exportWatermark` keeps true = watermark (Java, the presets, the overrides all read it so); its name becomes "Watermark on exports" in the one `errors.limit.name` key (editor, billing page, limit dialog), and the editor's switch reads "On" rather than "Included" for it (`SETTING_LIMITS`). The impact line "would lose it" now reads correctly (an org loses the watermark). | Inverting the binding would touch the stored entitlements and the override API for a label problem; the item allows either. |
| DEC-108 | WP-A11 A-43 | **Dictionaries merge three ways by entry id; a rule-set draft is refused and rebased whole; the app settles all conflicts one way.** A promotion is an additive entry, but an editor can change the same entry, so the merge is per id (`DraftMerge`), and only a real conflict refuses. Rebase is `keep: mine | theirs` plus optional per-conflict `choices`; the app offers the two whole choices (per-entry picking in the editor is left out, known limitation). The rule-set refusal is not reachable through today's API (a preset has one draft and only promotions publish past an open draft, for dictionaries only): it guards drafts the V24 backfill finds behind and later publish paths (D-27), so its scenario covers the dictionary refusal and rebase only. | The item asks for "keep mine / take theirs per entry" and "refuse rather than merge" for rule sets; the acceptance's rule-set 409 cannot be produced without writing to the database. |
| DEC-109 | WP-A11 A-44 | **Newer-version info is a read-only list beside the inputs, not inside them; the bulk move skips reviews; creation keeps the org defaults.** `presetInputs` sits on `BoqRevision` and `defaultPresets` on `Project` (not in `RevisionInputs` / `ProjectDefaults`, which are also request bodies and stored JSON). "Move working BoQs to the latest" skips a version in review or approved instead of withdrawing the review (BR-23) for everyone at once, and moves project defaults only when asked. The pickers are in project settings; the creation form keeps taking the org's defaults (one more form for the same choice; new item N-23). | The item lists pickers "at project creation and in project settings"; settings is where the frozen default can be fixed, which is the reported harm. |
| DEC-110 | WP-A11 A-45 | **One default rule set; classifications and dictionaries may be several defaults.** A project has one rule set but a list of classifications and dictionaries, and before V25 every starred one of those was a default; one per kind would have dropped some on migration ("must reproduce today's choice"). The order-dependent pick was the rule set's, which is now unique (index `presets_one_default_rule_set`). Federation and resolution presets are not offered (new projects take none). | The item says "one explicit default per preset kind" and "migration picks today's effective default"; both hold for the single-valued input. |
| DEC-111 | WP-B1 B-01 | **Hard and soft invariants.** The item says both "logs an error entry" and "the worker reports `result_invalid`", and its risk note "log-only in production". Duplicate ids or keys can never be stored (Java would refuse the rows), so they fail the run as `result_invalid` everywhere; the number and count checks are soft: a warning entry in production (the log has no `error` level, `LogEntry.level`), an exception in strict mode. The breakdown "parts sum to the element" check stays A-24's `log.quantity.parts_volume` (it needs the element's own volume, which the result does not carry); the invariant checks each item line against its elements' shares instead. | Keeps production runs going on a model that trips a soft check while every test and the strict compare fail on it. |
| DEC-112 | WP-B2 B-05 | **The local target uses the stack's own sign-in, not a test image.** The item offers "provisions accounts through the local stack's admin/setup links"; the roadmap had a test image with `SuiteSupport`. The suites now speak native sign-in (setup link by SQL, `POST /auth/set-password`, `POST /auth/sign-in`, cookie + Origin) when `BOQLET_TARGET=local`, every run makes its own people and orgs (seed slugs `studio-demo-<run>`), and the four scenarios that need `suite_clock` skip there. | Tests the product image as deployed, with no second build; the harness path is unchanged. |
| DEC-113 | WP-B2 B-08 | **"Retry only a timeout" in Playwright.** Playwright retries every failure; `e2e-java/fixtures.ts` records how each attempt ended and fails a retry at once unless the first attempt ended `timedOut` (or `passed`/`skipped`, when a serial group reruns). Vitest does it with `retry.condition` on its timeout message. Flaky passes are listed in the log and the CI job summary. | Meets "a genuine failure still fails" with the runners' own retry. |
| DEC-114 | WP-B2 B-07 | **The F08-AC4 3 s timing leaves the deploy gate.** The nightly perf spec measures it (median of 3, production build); the `model-versions` scenario keeps the uncached report's job and lines. The 4,000-line sheet budgets are regression gates above the spread of three runs here (first row 2.1–2.8 s, gated at 4 s; longest task while typing 87–141 ms, gated at 250 ms); the 2 s and 100 ms targets are B-18/B-19's, which tighten the gates when they land. | A timing on a loaded 2-CPU runner was a false red (DEC-07); a budget the code cannot yet meet would make the nightly job always red. |
| DEC-115 | WP-B3 entry | **The two red CI jobs were fixed first, as separate commits, inside WP-B3.** The local entry check was green, but CI on `main` had been red since WP-A3 (`rollback`: Flyway in the previous release refused the repeatable `R__Sync_system_presets`) and WP-A5 (`engine`: a test loaded the git-ignored Uniclass code list), so nothing had deployed since WP-A2. Stopping would have left the gate this package hardens red; both fixes are small and verified (`49a215b`; `017c109`, D109). | Section 5.0's entry rule: "fix it first as a separate commit"; this package's exit check needs a green CI. |
| DEC-116 | WP-B3 B-09 | **pip-audit checks the runtime lines of `engine/requirements.txt` (above `# dev`), not the whole file; every matrix leg and the audit gate the deploy; CodeQL does not.** The item says `-r engine/requirements.txt` and "a PR with a vulnerable *prod* dependency fails"; the file also lists pytest, httpx and hypothesis, which never ship, so they are left out as `npm audit --omit=dev` leaves out dev packages. A newly published advisory can block an unrelated deploy: intended, the fix is an upgrade (Dependabot). CodeQL runs in its own workflow (a `needs` cannot cross workflows), on pushes, PRs and weekly; Java with `build-mode: none`, plus the `actions` language for the workflows. The 3.10 and 3.13 legs run the same sample checks as 3.12 (0 differences on both in Docker, Linux). | The item's "prod dependency"; P51 (CI is the only gate). |
| DEC-117 | WP-B3 B-10 | **The mypy baseline is a per-module list of error codes in `engine/pyproject.toml`, not inline ignores; ruff leaves out E501, E741, E731 and B905; Error Prone fails on its errors only; one commit for the three tools.** Strict mypy finds 1,244 errors in 35 of 38 modules (572 untyped calls, 263 untyped defs, 233 bare generics; about 100 real-looking ones, all checked samples false positives: guard functions mypy can't narrow through, a `dict` annotation where a list is accepted). Inline `# type: ignore` on ~1,200 lines of the code that produces numbers would bury it; a module's block (codes with today's counts) burns down by deleting codes, and a new module is strict. Ruff: no formatter runs, so line length is not a lint; `l` for a line and named lambdas are the house style; `zip(strict=True)` would raise where the engine relies on the shorter side (a behaviour change). The 12 B023 closures are all called within their iteration (false positives): their loop values are bound as defaults, as `rules.py` already did next to one, so behaviour is identical (compare-baseline 0 differences). Error Prone's one error class (literal bidi characters in `TextInput.java`, the Trojan-Source pattern) is fixed by writing them as Unicode escapes; its ~25 warnings stay printed (the reference-equality and `wait` ones checked: intentional). The app needed 12 non-null assertions under `noUncheckedIndexedAccess` (11 in tests, one swap whose indexes are checked). The item allowed a split per tool; all three fitted. | "Strict, with a baseline of ignores to burn down" (the item); no behaviour change from lint. |
| DEC-118 | WP-B4 B-12 | **BR-63 is the one definition; a group of only excluded lines is still listed by `/lines?groupBy` (count 0, no unit, no sum); the Excel leaves its unit cell blank when there is no sum.** The sheet and the Excel never show such a group (the Excel leaves excluded lines out of its BoQ sheet), and the API's group list follows its filter, so dropping the row would make paging by `groupPath` lose a group the client asked for. The Excel's blank unit beside a blank quantity is display only (its `subtotal()` returns the unit per BR-63); writing the unit would have moved Excel cells for groups whose lines are all to confirm. | The vectors pin count, unit and sum identically in Vitest, JUnit and pytest; no output moves. |
| DEC-119 | WP-B4 B-13 | **One batched rpc for "Reads as" and samples (at most 500 a call, a 240-a-minute bucket of its own); the engine reads values back from a preview's filled text against `filledFrom`; a rename leaves text that does not parse alone.** A code-list page shows up to 200 item texts, so one call each would be 200 rpc calls and hit the 60-a-minute rpc limit on the first page. The readback (`blankValuesFrom`, moved into the engine) keeps the sample's expression values while a draft is typed, as the client did. The client's regex renamed `p.a` inside labels and string literals; the engine renames identifiers in strings that parse as expressions and in template blanks, so a label "Uses p.a" no longer changes (intended). | Rule 4 (one evaluator) and the acceptance ("`"a"` in a string literal untouched"). |
| DEC-120 | WP-B4 B-15 | **`waitForJob` is a function, not the item's `useJob` hook; one delay policy (100 ms for 1 s, 250 ms to 10 s, then 500 ms); the admin CSV quotes only where RFC 4180 needs it; `kg/m3` leaves the unit pickers.** Every caller waits inside a mutation or a query function, where a hook can't run. The policy keeps the preview's TF-134 cadence and slows long exports. The admin export quoted every cell; one writer means one quoting rule (no test read the quotes). `kg/m3` was offered but the engine refuses it since A-28. | One implementation each (the acceptance); the existing preview-cadence test runs against the shared policy. |
| DEC-121 | WP-B4 B-16 | **The "declined" variant, with a finding for the owner: the Java test harness signs in through the OIDC filter.** No owner confirmation is recorded (DEC-62), so the path stays, labelled rollback only, and `OidcConfigurationTest` boots its real decoder. `ApiFoundationTest.Tokens` and `SuiteSupport` reach `IdentityFilter` with a stub `JwtDecoder`, so removing the path first needs that harness on native sign-in (N-32). | The entry check's rule; recorded as D110. |
| DEC-122 | WP-B4 B-17 | **design-system.md lists what `apps/app/src` has, built or not built, and the unused shadcn `ui/select.tsx` is deleted.** Selects are native (`native-select.tsx`) and nothing imported the shadcn one; "note it" would keep a component the doc then has to explain. The favicon is still missing (N-35). | The code wins (CLAUDE.md). |
| DEC-123 | WP-B5 B-18 | **The list's trace is a summary in the same `RunLine` shape (formula, source line, per element guid, quantity and model; params `{}`; no steps), full with `include=trace`; the 15 % target is read on the wire.** The item offers "a compact array or a separate stream" for the viewer's ids; keeping the schema means no app type or viewer change, and Java's own readers (exports, shares) keep full lines. S08: 927 KB full, 317 KB as summaries (34 %: each element's guid, quantity and model remain), 17.9 KB gzipped (1.9 %). Going under 15 % uncompressed needs a new element shape in the contract (N-37). WP-B5 was split: B-19 (L) and B-20 (M) went to WP-B5b, as section 6.1 step 5 allows. | The acceptance names gzip with the payload; the change is visible to API clients only as a smaller trace, documented on the operation. |
| DEC-124 | WP-B6 B-22, B-23 | **WP-B6 keeps B-24; B-22 and B-23 move to WP-B6b; B-23's 60 % target needs the kernel too.** On this machine S06's geometry kernel alone (`ifcopenshell.geom.iterator`, 12 threads) iterates its 968 shapes in 25.6 s of the parse's 38.5 s, and the Python post-processing already runs while the kernel works, so making it parallel (B-23's process pool) can bring S06 to about 26 s + 3 s (≈ 75 %), not 60 %. B-23's one clear single-thread win landed here (mass properties once per mesh: 968 calls instead of 1,760). B-22 (meshes streamed out of memory) is a large change to every stage that reads `self.meshes` (rooms, contact faces, intersections, openings, overlaps, the viewer export) and needs its own session. B-23 depends on B-22, so both moved. | Section 6.1 step 5; the measurements are in PROGRESS.md. |
| DEC-125 | WP-B5b B-19 | **B-19 moves to WP-B5c; WP-B5b closes with B-20.** Server grouping and windowing changes how the sheet holds its lines: client-side grouping, virtualisation, line edits, co-editing, position numbers, filters and the viewer's scope all read the full list today, so windowed data reaches each of them (the item's own risk). It needs its own session with the perf spec and the browser smoke around it; B-20 (backend only) was finished first and verified. | Section 6.1 step 5. |
| DEC-126 | WP-B5c B-19 | **A separate server-grouped view above 20,000 lines, read-only for now; the 2 s gate is the 25,000-line view's, the 4,000-line sheet keeps its 4 s gate.** The item allows "pages within an expanded group"; rewriting the full sheet (client grouping, virtualisation, edits, co-editing, positions, filters, the 3D scope) for windowed data would have put every sheet behaviour at risk for BoQs few firms reach, so the full sheet stays unchanged up to the threshold and `LargeSheet` is its own path. Its edits, live updates and the shared 3D filter are N-40; WP-B5c's exit text "edits and co-editing on a windowed sheet keep working" is read as: the full sheet's editing unchanged (browser smoke green), the windowed view read-only and saying so. The 4,000-line first-row gate stays at 4 s (DEC-114: 1.59 s in one run today, 3.0 s on a busier machine this morning); the new 25,000-line gate is 2 s, the item's acceptance. | Scope and risk; the acceptance (25,000 lines open collapsed in < 2 s) is met: 1.60 s. |
| DEC-127 | WP-B6b B-22 | **The parse memory peak is the geometry kernel's, so B-22 is the `too_complex` guard, and its "S07 peak < 50 %" is blocked on the kernel.** Measured on S07: peak working set 1,577 MB with 12 kernel threads, 1,293 MB with 4, 1,196 MB with 2, while after the geometry step the process holds 296 MB and the parser's meshes are 12.6 MB of arrays plus 77 MB of trimesh caches. The item's premise (every trimesh kept until the end) holds, but those meshes are a small part; streaming them to a sidecar would save at most ~90 MB and touch every stage that reads them. The guard (`BOQLET_PARSE_MEMORY_MB`, resident memory checked every 25 shapes, `IfcFileError("too_complex")`, mapped by Java and explained by the app) is set below each pilot worker's limit; fewer kernel threads were not adopted (no time measured on S06; the pilot's workers have 1–2 CPUs anyway). The "CI memory test on S07" is not added: CI fetches S01–S05 and S09 only. | Measurements in PROGRESS.md; the guard is the part of B-22 that changes what a user sees. |
| DEC-128 | WP-C1 C-01 | **The "not in the models" counts and the run's warnings move to the end of the BoQ tabs row; the project's sections stay.** Measured at 1440×900: with the project header and the BoQ header on one line each, the filters in a popover and the actions in one row, the grid still showed 19 rows; the end of the tabs row (≈ 600 px free at 1440) takes the counts and the warnings button through a portal slot (`InTabsRow`), which makes 20. A breadcrumb in place of the project's sections would have saved a row too but takes away one-click Models and Decisions from the BoQ page, so it was left to C-47. | The acceptance (≥ 20 rows) is met without changing navigation; the paragraph, never removed, opens from the counts (F06 §12 updated). |
| DEC-129 | WP-C1 C-01 | **The ≥ 20 rows are measured with the one-time rules hint dismissed and no "newer version" notices; a filter in force may wrap the filter bar.** The hint ("These numbers use the neutral rules", dismissible) and the newer-preset notices (one row per preset, N-42) are conditional rows; at 1440 a filter chip with "Filtered: x of y" doesn't fit beside the five labelled actions, so the bar wraps while a filter is on. The acceptance's "no layout shift" is about ticking a row, which the floating bulk bar meets. | The day-to-day sheet meets the criterion; the conditional rows are a choice of their own (N-42 proposes folding the notices). |
| DEC-130 | WP-C1 C-02 | **The Source column is removed, not hidden; Item becomes optional.** The gutter carries what Source showed (word on hover and for screen readers, the to-confirm reason), so a second place for it would only take width; Item is hidden by default below 1280 px and can be switched back on in Columns. | "Replaces the hidden Source column" (DEC-47); one place for a line's status. |
| DEC-131 | WP-C1 C-03 | **"Model open" and the split ratio are server-side user preferences (contract change C27); the drawer's width is per session.** "Remembered per user" read with Q55 (P54), which made the notice's collapse a server preference; the drawer width is a working adjustment, reset to 440 px. The sheet's default share beside the model is 68 % (not 55 %) so Description keeps ≥ 320 px at 1440 with the detail open. | Consistent with Q55; the acceptance width needed the narrower default model pane. |
| DEC-132 | WP-C1 C-04 | **The refocus hook acts only when the change removed the focused control, judged from the focus seen at render time (and the last one the component saw, for a button disabled while its request ran).** A document-wide "last focused" record was tried first and went stale across unrelated changes; render-time focus needs no global state and is StrictMode-safe. "User-initiated" is read as "the control the person was on went away". | The blueprint's "refocus only after user-initiated changes" without guessing intent from events. |
| DEC-133 | WP-C2 C-06 | **Density and "Wrap text" are server-side user preferences (contract change C28); column widths are per BoQ in the browser (`localStorage`).** The item says "persisted per user" for density and "per BoQ" for widths; Q55 (P54) and DEC-131 put per-user layout on the server, but a server copy of widths per BoQ and user would grow without bound and follow one BoQ's texts only, so widths stay in the browser. Sort is per visit (not persisted): the sheet's own order is what the Excel and the numbers follow. | Item wording; DEC-131; bounded server state. |
| DEC-134 | WP-C2 C-06 | **Sorting by keyboard is in Columns › Sort; the header buttons and resize handles are not Tab stops.** The grid stays one Tab stop (TF-161, C-04); the same sort is reachable from the Columns menu, which is in the actions toolbar. Resizing is by pointer only (no keyboard resize yet: N-45). Lines without a value sort last in both directions. | One Tab stop per toolbar (C-04); "largest first" must not open on lines to confirm. |
| DEC-135 | WP-C2 C-07 | **The built-in groupings are `~storey` and `~rule`, a view: Ref, item texts and position numbers stay the first classification's, no drag onto a storey, and an unclassified BoQ opens by storey.** The `~` prefix (like the engine's `~` "none" section) keeps them apart from classification ids, which the app never creates with it; a line on one storey of several goes under it, a line on several under "Several storeys". The edits import learns the grouping from the workbook's `_boqlet` head so storey and rule sections read as headings, never as new rows or moves. Rule labels come from the run's own rule-set snapshot (the engine) and its preset version (the sheet). Defaulting an unclassified sheet to Storey gives a casual user sections without the unasked default classification DEC-58 rules out; a chosen grouping lasts for the visit. Storeys are ordered by name, since lines carry no elevation (N-47). | Rule 6; DEC-58; the baseline's default exports stay unchanged (Java's default `groupBy` is untouched). |
| DEC-136 | WP-C2 C-08 | **The pending banner counts edits in the browser from the run's lines against the current edits; a changed order counts as applied when the line was already reordered; a server-grouped BoQ names its edits without a count.** The run's lines carry the edits they were generated with (`overridden`), so the comparison needs no new API; the order is the backend's index and can't be read from a line. Loading every line of a BoQ above 20,000 lines for a count would undo B-19, so "line edits" is named instead. The two older notices go (one place for "not applied yet"). | DEC-38; no second evaluator (only presence and values are compared, nothing computed). |
| DEC-137 | WP-C2 C-09 | **The palette is built on the existing Dialog, not cmdk; the search covers names (projects, BoQs, models, presets), not elements or line texts; archived BoQs and models are left out.** `ui:add command` would add cmdk for one listbox; the WAI-ARIA combobox/listbox pattern on the Dialog gives the same keys with no new dependency for B-09's supply-chain gate. Visibility reuses `ProjectAccess`'s own condition (now `VISIBLE_IN_ORG`, the one string every project read uses) and the Library's list (`PresetCatalog.visibleHeads`), per the item's risk note. Settings pages are listed for every role and the page itself still decides (a member opening Members sees what the page allows). Element and text search: N-46. | Item risk note (reuse `ProjectAccess` filters); B-09; scope of DEC-75. |
| DEC-138 | WP-C3 C-10 | **Provenance as codes per measured field, carried on trace elements; the acceptance text follows A-09.** Since A-09 the Duplex foundation wall's area is the mean of its measured faces, not volume ÷ thickness, so its detail reads "Net area 11 m² · mean of its two measured faces · Net volume 4.587 m³ · from PSet_Revit_Dimensions.Volume · Thickness 0.417 m · from the material layer set" (the volume and thickness are the faces' cross-check, `uses`). The source is a `basis` code plus data, written into words by the app (rule 10), not the log's English. Inputs are on every trace element (the expected baseline change), fetched with the line by key; the measure log entries of a line's elements come from the API by GlobalId, capped at 200, with a partial index rather than a scan. The API reads `field` as the MeasuredField enum, so the engine names only those (read from the schema). Share links keep the inputs (a client's "how") without the question ids and get no element log. Rooms and aggregates keep a provenance without a basis (known limitation). | D119 |
| DEC-139 | WP-C3 C-11 | **Engine text keeps its numbers; only its unit symbols are relabelled.** An element's note and the log entries are the engine's English ("[area] area (main) = 21.7288", 4 decimals, rounded by the engine); rewriting their numbers in the browser would parse English text. The app labels their units (m2 -> m², a symbol standing alone, never inside a name or a GlobalId) and formats every number it owns: shares, totals, step values and settings to 3 decimals with the unit. The line's own quantity keeps the sheet's 6-decimal display (the same number on every screen, TF-021). | — |
| DEC-140 | WP-C3 C-14 | **DEC-60 decided: Changes for viewers (the item's first variant), not the "declined" fallback.** The entry check says the declined variant applies without an owner answer; since then the owner has asked that review packages never wait on them and decide by judgement (unlike B-16's removal, DEC-121, this change takes nothing away and matches the API and the permission matrix). Recorded as D120; reversible by restoring the tab condition. | D120 |
| DEC-141 | WP-C4 C-15 | **Affected lines, not a what-if per option; "For information" is `noEffect` only.** The item allows "the engine's what-if per option where cheap, else the line names": a what-if means running the rules once per option, so each question lists the lines its elements feed with their current quantity (the first 10 in BoQ order and a count), computed once in `pipeline.affected_lines`. The FYI group holds the questions whose answer changes nothing under the current rules (a name in a field no rule reads, `noEffect`); placeholder names (C-16) can move a number when answered, so they stay in the main list, non-blocking. | D121 |
| DEC-142 | WP-C4 C-16 | **Candidates are offered, never preselected; placeholders are asked only when the global seed made them `unspecified`; "Air" is a placeholder.** `suggestion` keeps meaning "what the engine uses" (DEC-79), so the top-3 fitting terms are a separate `candidates` field shown as one-click chips; a name question's control starts empty. A firm's own mapping to `unspecified` (company or project layer) is a decision, not asked again. "Air" maps to `unspecified` as the item and its baseline note say (DEC-32's 68,713 m³ concrete line came from `air_gap`); a firm maps it to `air_gap` where it is a cavity. The new abbreviation and material entries move no quantity but change some line keys and codes where the rules key or map on the resolved term (S07/F01 "Generic 150mm": its only layer "SH_resin Floor" now resolves to a resin floor, ACME B.02 → H.01); recorded in the baseline log. S03's blocking names are object names ("house - outer wall - house left"), not vocabulary: unchanged (N-51). | D122 |
| DEC-143 | WP-C4 C-17 | **The dry run runs only when approved work or a colleague's answer is at stake; the previous author is notified, in the app only.** A dry run before every answer would put a dialog before every click; the app knows each question's current author and asks only when it differs from the user (or a BoQ is in review/approved, BR-23), and the dialog then shows the BoQs the answer applies to. The item's "notify the BoQs' estimators" is narrowed to the person whose answer changed (the acceptance's "previous author notified"): the BoQs' estimators already see the "not applied yet" banner, which now names who answered. One `decision.replaced` per request and author, no email category; clearing a colleague's answer counts. The UI dialog has unit coverage of its trigger (`byOthers`) and API scenario coverage, no browser spec (N-53). | D123 |
| DEC-144 | WP-C4 C-18 | **The CSV's readable column is `answer_text` right after `answer`; decisions carry the question's code and params as a plain string and object.** A reader by column name is unaffected; `questionCode` is not the `QuestionCode` enum because a stored question may come from an older or newer engine and must never fail the read. | C35 |
| DEC-145 | WP-C4 C-19 | **`modelIds` only in federated runs.** A single-model run has one model, so the field would repeat it on every question; the Model filter and grouping show only when the run has several models. | C36 |
| DEC-146 | WP-C4 C-20 | **"to confirm" moves from the run's figures into the status line.** The figures read "41 lines · generated …"; then "Complete" or what blocks; then "3 lines to confirm" and "2 optional questions, 1 about the models" (the A-19 models notice folded in), so completeness and what is left read in one place. | — |
| DEC-147 | WP-C5 C-21 | **The share page's "small note" is the existing "Made with boqlet" badge with its link; the watermark text is "Made with boqlet (Free plan)" in the centre header of every sheet; no paper size is set.** | The badge already shows for `exportWatermark` orgs (`PublicShare.madeWithBadge`); a second note would say the same. The printer's paper size keeps the product neutral between A4 and Letter (rule 10). |
| DEC-148 | WP-C5 C-22 | **`includeCalculation` is a second request field (not a third profile); a saved version's other profiles are new `issued_boq_xlsx` files (`_working`, `_issue-calculation`), never replacing the frozen one; saved versions from before keep their (working-style) frozen file.** | DEC-40 names two profiles and an optional Calculation. BR-25 says a saved version answers the file frozen with it, so another profile can only be another file of the same stored run; rewriting old frozen files would break BR-25. |
| DEC-149 | WP-C5 C-22 | **The issue Cover's date is formatted by the backend: the org's `dateFormat` with the app's own tokens (yyyy, yy, MM, M, dd, d; `boq-format.ts`), else the locale's long date; the share page's issue workbook has no client.** | The engine has no locale data; Java mirrors the app's token rule exactly, not `DateTimeFormatter.ofPattern` (whose letters would differ from what the app shows). The share page never shows the client, so its workbook doesn't either. |
| DEC-150 | WP-C5 C-23 | **The position number replaces the code in Ref and the separate "No." column is dropped; the engine numbers lines itself when the API sends none (CLI, tools); the edits import reads a typed position as its section only in workbooks marked `refs positions`, and a Ref with a different number of separators than the line's position as a code.** | The blueprint's "Ref = position number" and "No. numeric" describe one column; two columns with the same number would confuse. The separator count tells "B.99" (a code) from "B.02.3" (a position) without the code list; older workbooks keep their meaning. |
| DEC-151 | WP-C5 C-23 | **Item texts are added to every item-level code of `acme-cost-codes` (2026.2) and `demo-trades` (0.2.0), each wrapping `{description}` in own-words work text; the BoQ sheet drops the "Measured as" note when the item text already contains the description.** | Texts built on `{description}` never leave a blank (no `item_text_blank` warnings) and stay illustrative, not standard text (rule 8). Without the note the Duplex BoQ prints on two pages again (C-21's check failed at three after C-23). |
| DEC-152 | WP-C5 C-24 | **The words are rule-set data (`lineKeyWords`, types first) with a generic fallback (the value itself, `true` as the field name); a missing value adds nothing unless the field has `none` words; a last-resort "(n)" in key order; term ids read as ids.** | Rule 3 (rules are data). The fallback keeps every rule set distinct without words; numbering makes the acceptance (no shared description) hold for any key shape. Term labels in descriptions are a wider change (N-56). |
| DEC-153 | WP-C6 C-25 | **"No internal ids" allows the shared model version ids, which the public viewer endpoints and the traces' `elements[].model` already use; setting labels go on `PublicShare` once (not per line), without values; the as-written formula is omitted on the share page, not behind a disclosure.** | Replacing version ids by ordinals would change three public endpoints for ids that resolve only through the token; the test asserts that every UUID is one of them, so any other id that leaks fails it. Values are the firm's settings: the line's trace already carries the ones it used. A client has no use for the syntax (C-25 allows either). |
| DEC-154 | WP-C6 C-27 | **No Flyway migration: `editMarks` lives in the link's existing `options` jsonb, and a link without it reads as on. With marks off an edited line's detail is not shared (404, shown as a note) and its element shares are null in the list; the WORKING watermark becomes a note above the sheet; the footer's wordmark moves to the header.** | The blueprint's migration assumed a column; options are already a document. "Off shows the quantity only" (DEC-41) would leak through the calculation steps and the shares, which add up to the measured value; a note is honest without revealing it. Of the two watermark options the note is the one that never overlaps text and is read by screen readers. One wordmark per page. |
| DEC-155 | WP-C7 C-28 | **`set-password` signs in only when asked (`signIn`), and a reset signs in too; the link's address comes from a new `POST /auth/setup-link`.** The item says "the set-password endpoint returns a session"; making that the default would turn `204` into `201` for the baseline tool, `scripts/local.mjs`, the pilot's `check-live.py` and `seed-test-users.py` (which run against booqlet.com after a deploy). The app always sends `signIn`. "The sign-up page shows which email the link is for": setup links don't carry the email (and an email in a URL ends up in logs), so the form asks by token in a POST body; the lookup doesn't consume the link and a refusal counts as a failed attempt. | The acceptance ("sign-up → onboarding without a second sign-in") holds for every flow the app has; nothing outside the app changes. P22 holds without a takeover question (a new account has no session; a reset ends them first). |
| DEC-156 | WP-C7 C-29 | **The ISO code lists live in the app; names come from `Intl.DisplayNames`; the same pickers replace the free-text boxes in org settings and both project forms.** The item names onboarding only, but the settings and project forms had the same 2- and 3-letter boxes (the same "Ireland → IR" defect) and the component was ready. The address shows the app's own host (`booqlet.com` on the pilot, `localhost:3000` locally); a name with no letter a–z or digit (another script) suggests no address and opens the editor with "Choose a web address" instead of `000`. A stored code the list doesn't have (BGN, since Bulgaria's euro) still shows as its code. | One defect, one fix; the code lists are public identifiers, not licensed content (rule 8), and names in the person's language need no translation files. |
| DEC-157 | WP-C7 C-30 | **The invite step shows when the new org has a seat left after its owner; the first step's sentence is the honest one for every plan.** The plan isn't known before the org exists, so step 1 always says "You can invite colleagues from Settings › Members when your plan allows" (true on Free and on Team); after creation the step appears only when `entitlements.limits.seats − usage.seats ≥ 1` (at most 10 rows), owner role not offered. New orgs start on Free (one seat), so in the pilot the step shows only if the platform admin makes a plan with more seats the default; the browser test does that through a new harness endpoint (`/_test/default-plan`, tests run one at a time) and puts Free back. | FL-1 step 3 for plans that can use it; no promise on plans that can't. |
| DEC-158 | WP-C7 C-31 | **The invitation preview says whether the address has an account; the one-screen join is an optional adapter capability.** `hasAccount` is visible to whoever holds the link, which was emailed to that address; `invitedBy` is the name only, not the inviter's email. The page uses `AuthAdapter.createAccountFromInvitation` (native only: set-password with the invitation token and `signIn`, then accept); the Keycloak rollback keeps "Sign in to accept". If accepting fails after the account is made (a seat limit, a withdrawn invitation), the person stays signed in and the page says why. The email's role is in words ("as a member"); English and Serbian like the other mails. | One screen for the common case; no new endpoint; nothing changes for providers whose passwords aren't in the app. |
| DEC-159 | WP-C7 C-32 | **"Leads" are people with the project role `lead` on an active project of the org; a sample stays open; the member empty state is for anyone who doesn't see all projects.** Org roles have no lead, so `leads_and_admins` = owners, admins, and members or library editors who lead an active project. The sample project (training) is allowed whatever the setting: samples don't count against `activeProjects`, which was the item's reason. The "You haven't been added to a project yet" state shows to everyone without `seeAllProjects` (library editors and members) with no visible project, naming up to three owners and admins (every member may list members). | The setting's purpose (no stray projects counting against the plan) without blocking the people who run projects or training. |
| DEC-160 | WP-C7 C-33 | **Reduced motion: 300 ms in all, no fade.** The item says "the logo statically for ≤ 300 ms"; the old path was 800 ms plus a 300 ms fade, and a fade is motion, so the still logo shows 300 ms and the app follows at once; a click or key ends it at once. | Acceptance "≤ 300 ms" measured end to end. |
| DEC-161 | WP-C8 C-42 | **Example presets: a column set by a migration, filtered in the app, never refused by the API.** `presets.example` (V27) for the eight demonstration presets by slug (not a field in the preset files: their docs are echoed in results, so a file change would move the baseline); the API lists and accepts them as before (inputs, tests, the CLI, the baseline); pickers keep one that is already chosen, so the sample project (which uses `acme-cost-codes`) never shows a blank choice. | DEC-57 "ids unchanged, no baseline churn"; D-29 owns refusing presets by policy. |
| DEC-162 | WP-C8 C-34 | **The sample is made by the org controller after the org's transaction, and one of the two party-wall contradictions stays open.** A sample that can't be made (storage) must never fail sign-up, so it is not in `Orgs.create`'s transaction; the name "Duplex (sample)" is the app's own. DEC-59 asks for both "decisions by a system actor" and "the contradiction open": the thickness is answered by "boqlet sample" with a note, the volume is left open and the BoQ's description says why. BoQ and run stay the person's (they asked for the org); only the answer was never theirs. | Satisfies C-34's three acceptance lines literally; no seeded decision credits a person. |
| DEC-163 | WP-C8 C-34 | **A reused parse is reported under the version's own file name (worker).** With a sample in every org, any Duplex the firm uploads reuses the sample's parse (BR-08), whose header named the sample's file; the share page, the Excel's model name and run reports showed it. Java already sends each model's `fileName` to run jobs, so the worker sets the parsed header's file name from it. Not a new item: C-34 made the old BR-08 gap common, so it was fixed with it. | Found by `shares.test.ts`; non-deduplicated runs are unchanged (the names were already equal). |
| DEC-164 | WP-C8 C-35 | **"Use the suggested setup" creates nothing; "no-effect questions" means "no rule reads the slot".** The one-click path marks setup done and leaves the org on the system presets, which is what "the org default points at the system preset" needs without a server-side slot rule; "Make it ours" archives an unchanged rule-set patch at publish. A question is hidden when no rule, line key or formula reads its slot (`referencedSlots`); on As modelled that hides nothing today, and the wall-face choice the review saw as no-effect does change areas since A-09 (its stale help is N-65). "Use simple trade sections" is not offered: its preset is an example (C-42). | `EntitlementService` unchanged; the % inputs (N-64) need a slot field and move the baseline, so they went to WP-C8b with C-36 (L). |
| DEC-165 | WP-C8 C-37 | **Sign-in needed nothing; the wizard's fourth step mirrors the first shape.** P58 already put sign-in in the poster (`AuthSplit`), and the logo animation belonged to another session that was changing it, so sign-in was left alone. `Poster` has three compositions: step 4 uses the first one mirrored rather than editing the shared component. The step names stay as the dimension line's ticks (links back), so there is one progress model. | Coordinated with the landing-page session (it owned `poster.tsx`, `auth-split.*` and the splash at the time). |
| DEC-166 | WP-C9 C-40 | **A refused size is decimal MB rounded up to one decimal, and the check uses that value.** 50,000,001 bytes is 50.1 MB, over 50; exactly 50,000,000 is allowed. The app's check and message round the same way (`refusedMb`, integer division so 50.1 never drifts to 50.2). The limit dialog and the bell get their own sentence for this limit ("This file is 65.1 MB; your plan allows files up to 50 MB"); the email keeps its subject only, which has no numbers. The worker's `MAX_UPLOAD_MIB` stays a technical MiB limit (operators set it). | Rounding half-up after an exact check would print "50.0 MB; your plan allows 50 MB" for a refused 50.04 MB file. |
| DEC-167 | WP-C9 C-39 | **The newest non-ready version comes with the model (`Model.latestAttempt`); a failed job is dismissed per job by its starter; a failed parse also leaves Needs you by itself; the browser refuses a non-IFC file before a version exists.** The list needed the attempt without one request per model; Needs you is already per starter (`created_by`), so a column on the job (`dismissed_at`, V29) is enough, and a removed or re-parsed version makes the item stale. With the header check S14 never reaches a version from the browser, so the acceptance "S14 shows its reason with both actions" is met through a version made by the API (as another client would), in `states.spec.ts` `@c9-failed`. Hints are shown only where the reason doesn't already say what to do. | DEC-51 kept: numbers are never reused, and the failed attempt stays in the versions table until removed. |
| DEC-168 | WP-C9 C-38 | **Each file in the drop zone is a new model; no matching on names.** See D136. The model is named after the file without its extension; a refused file in a drop is named and the others go up; an upload refused after its model was made leaves the empty model in the list (a drop on its row fills it). | Guessing "a new version of Architecture" from a file name would version the wrong model silently. |
| DEC-169 | WP-C9 C-41 | **"May affect quantities" is sorted by check code in the app (`check-impact.ts`), not a new engine field; "(detected)" when the model's discipline equals its file's guess.** The item allows an engine flag "if not present", but an engine field would be in every parse and every baseline run for a reading aid; the codes already say what they are, and an engine `error` counts too. The detected label can't tell a person's matching choice from the guess, which reads the same. | No baseline change (the package expects none); rule 4 holds (nothing computed, only sorted). |
| DEC-170 | WP-C8b N-64, N-65 | **`asPercent` on the number slot, display only; one As modelled version (1.2.0) for both fixes.** The value stays the factor (formulas multiply by it; stored answers and patches keep working); editors convert at the input and the story texts ("5 %", "none" for 1). N-65's text fix rides the same version bump, so As modelled runs change once. | Rule 3 (data, not a frontend case keyed on slot ids); one recapture for both. |
| DEC-171 | WP-C8b C-36 | **"Names that change a line" = name questions a rule reads (not `noEffect`) whose elements feed at least one line in the preview; "Start separately" copies the drafts and the copier becomes `startedBy`; "Suggest codes" and the items table split to WP-C8c; the timed person check stays the owner's.** C-35 left step 2 a summary card by decision (DEC-164), so a code table is a new screen plus an engine RPC (effort L, the item's own risk note says split it). The 15-minute check needs a person new to the app; a scripted run is no evidence of it, so criterion 12's timing is recorded as not done, not faked. On Free a copy hits `libraryOrgPresets` (one per kind) and the limit dialog says so; the alternative (sharing one draft silently) is what "Open" already does. | The acceptance "criterion 12 runs as written on the sample" is met for the parts this package builds; its timing is blocked on a person (PROGRESS). |
| DEC-172 | WP-C10 C-43, C-44 | **"Free" comes from a new `Plan.default`, not the plan id or a price of 0 alone; quotas are shown for seats and active projects only; "Manage billing" hides on the `manual` provider.** Plans are admin data (ids and prices may change); the default plan is what "free" means to a new org. The other limits are checked at their action (model size at upload, C-40; models per BoQ in the inputs) where a quota line would be noise. With manual billing (D7) the portal only echoed the return URL. C-43's "one primary on the recommended plan" is C-53's (WP-C12). | One commit for C-43 and C-44: both edit the billing page and the forms. |
| DEC-173 | WP-C10 C-46 | **Read-only in the app by reducing the permissions it was sent, not by changing the API's maps.** The project and preset permission maps also decide refusals inside the API (preset edits, preset moves): made false for a suspended org, those writes would answer 403 instead of `409 org_suspended`. The app reduces them in the project scope and the BoQ and preset hooks (`readOnly`), so every button that reads a permission hides without a per-button check. | The API stays the boundary; one place per kind of permission. |
| DEC-174 | WP-C11 C-48 | **Account and Notifications get the shell of the org last opened, not an org-less shell.** The shell needs an org for its navigation; the last-opened org (local storage) or the first is what a person returns to, and someone in no org gets a plain `<main>`. The shell's markup moved into a client `ShellFrame` so both the org pages and these two render the same frame. | Closes N-26 (no main landmark on `/notifications`). |
| DEC-175 | WP-C11 C-49 | **A ready model is emailed only after a parse over 2 minutes (`READY_EMAIL_AFTER_MS`); the reason comes from the version's stored error code.** A short parse is watched in the app, so an email for it is noise; a long one is waited for elsewhere. The parse job's class is not public to `Jobs`, so the failed code is read from `model_versions.error` rather than passed in. | Old notifications without the new params read with defaults (no missing ICU argument). |
| DEC-176 | WP-C11 C-51 | **An audit event's subject is looked up per row in the read (a lateral join per entity kind, within the org), not stored on the event.** Old events gain names too, and a renamed model reads by its current name; the lookup is bounded by the page size. In-text subject links are underlined (axe `link-in-text-block`: the link colour alone doesn't tell them apart). | Contract change C45. |
| DEC-177 | WP-C12 C-52 | **Unit tests mock the Tooltip to its trigger (`src/test-setup.ts`); the browser suite tests the tooltip itself.** Base UI's tooltip reaches React through a CommonJS `use-sync-external-store` shim that Vitest's aliases can't redirect, so it loaded the workspace root's React 18 beside the app's 19. Changing the hoisting would move every package; the mock keeps unit tests about the trigger's name and state. | `title` stays for component props and the full text of truncated values. |
| DEC-178 | WP-C12 C-55, C-59 | **The viewer and the avatars take their colours from the design tokens at run time.** The viewer reads the page's CSS variables (`paletteFrom`) and re-reads them on a theme change, so dark mode needs no second table; avatars use only the data colours that carry white text at 4.5:1 (blue, red, ink, ink-mid), chosen by a stable hash of the person, with initials lengthened when two collide. | One source for colours (design-guidelines). |
| DEC-179 | WP-C12 (split) | **The axe allow-list, the 390 px chrome, the long lists and As modelled's name split to WP-C12b.** The package was too large for one coherent exit; the name is a preset text every As modelled run echoes (a recapture), so it goes with the other baseline-touching item, and the axe and list items share the sweep. | Section 6.1 step 5. |
| DEC-180 | WP-C11/C12 exit | **TF-005's browser test reaches the limit dialog through a place taken meanwhile.** Since C-44 the new-project form is disabled when the quota is full, so the old path (submit at the limit) can't happen from the form; a project made by another tab while the form is open still gets the 402 and the dialog, which is what the dialog is for. | Found by the joint exit check; no product change. |
| DEC-181 | WP-C8c C-36b | **"Suggest codes" uses the Library's client matcher (`suggest`), not a new engine RPC; the item texts are shown, not edited, in the wizard.** The item named an engine RPC; the matcher already ships, is tested and is what the Library's classification editor offers, so one matcher serves both and no Java route or contract changes (the package's "Java if a route is added" doesn't apply). It proposes codes from titles only, which the review accepted ("matching each row's label to the codes' short names"). Editing item texts stays in the Library, where a text's placeholders are explained. | D142. Rule 4 holds: the engine fills the texts the wizard shows. |
| DEC-182 | WP-C12b C-56 | **A table's box is a focusable region only while it overflows; below 640 px the theme choice moves into the user menu and the org switcher keeps its icon.** A tab stop on every table would cost keyboard users a stop per table for nothing; a `ResizeObserver` adds it when the table is wider than its box. At 390 px the top bar couldn't hold the org name, the theme switch and the avatar; the theme is the least used of the three, and the switcher's label still names the org. | Closes the last allow-listed axe violation; `axe-known.json` is empty. |
| DEC-183 | WP-C12b C-57 | **One `VirtualRows` for the four lists, loading the next page as the end comes into view instead of "Load more"; rows are `div`s, not table rows.** A virtual `<table>` needs spacer rows and fixed column widths that fight the header; a CSS grid per row with a sticky header keeps the columns aligned and rows measured. Column names for screen readers are left as N-67. The overview's short Activity (a `limit`) stays a plain list. | Same library as the sheet (TanStack Virtual). |
| DEC-184 | WP-C12b C-58b | **The glossary is tooltips on the Library's kind tabs and the rule-set editor's Settings tab, not a `Term` component across the app; the wizard keeps its own explaining texts.** The words are first met in those tabs, and the Library already had a one-line hint per kind (`library.hints`); the wizard's steps already explain each part in their intros. As modelled 1.3.0 changes only its name and description. | One recapture (every As modelled run echoes name, version and description). |
| DEC-185 | WP-C12b C-56 | **The dictionary editor's `scrollable-region-focusable` stays on the axe allow-list, with its reason, as a false positive; C-56's "empty allow-list" is met but for it.** Its names table's box is now a focusable region (checked in a browser: reached by Tab, scrolled by the arrow keys), but a read-only preset's editor is inside `<fieldset disabled>` and axe-core's `focusDisabled` treats every descendant of one as disabled, while HTML disables only form controls there. Removing it means replacing the read-only fieldset with per-control disabling in every Library editor (N-68), too wide for this package. | `axe-known.json` carries the reason in `why`. |
| DEC-186 | WP-D1 D-01 | **D-01 is blocked, not skipped.** No professional reference BoQ for a model is available (open question Q36; the item needs pilot firms' BoQs with permission). The other four items do not depend on it; the harness and the accuracy table wait for the owner's reference projects. | The item's own risk note; the entry check says to mark it blocked and continue. |
| DEC-187 | WP-D1 D-02 | **A column's or beam's face is deducted only against concrete or masonry, and only solid members get their faces measured.** S08's 450 x 450 column had four timber joists butting its sides (5.36 m2 with every contact deducted, 5.4 m2 by the acceptance): a joist fixed after the pour leaves the face formed, so the parser lists contacts per element and measure keeps the concrete and masonry ones. Measuring every member's faces tripled S08's parse (22.8 -> 69.3 s), so only sections at least 0.15 m both ways that fill 70 % of their box (a concrete member, not a joist, a rolled section or a tube) are measured; the rest use their box. The new switch `concrete_frame_items` is on, so the wizard's checklist has 15 switches. | Acceptance (5.4 m2), parse time (B-24, B-23), D143. |
| DEC-188 | WP-D1 D-03 | **No section table; "dictionary terms for section families" not added.** UB/UC, IPE/HE and PFC mass tables are standard content (rule 8): masses come from what the designation states, the IFC profile's dimensions, or a hollow section's or angle's dimensions in its name; IPE 200 or 200PFC without dimensions fall back with a note naming the section. The families are recognised by `data/sections.json`'s patterns; no rule keys on a family, so dictionary terms for them would change nothing today (N-72). The seed's profile extractor was fixed in passing (it cut HSS63.5X63.5X7.9 to HSS63 and missed 200UB25.4). | D144; rule 8. |
| DEC-189 | WP-D1 D-04 | **The S01/S09 acceptance is met on built walls; the material answer acts on measuring.** After A-21 neither S01 (no type) nor S09 (Wall-Ext with IsExternal true) has an IsExternal clash, and no sample has one, so the IsExternal question is tested on hand-built walls (one question per type; answers change codes only, quantities identical). The material question's "name" answer sets the element's material, like the other contradiction answers that decide how an element is measured; parts of an aggregate are not asked (S09's 20 curtain-wall mullions named "...Glazing" would have been noise). | D145; rule 6. |
| DEC-190 | WP-D1 D-05 | **The envelope is used only where it closes; no lines move.** An open outline (S09's three flagged walls: 23 m3) is refused and the slab method stays, with the reason in the log; S07 and S09 keep the slab method. IfcSpace volumes are net, so they are not used for a gross volume. No As modelled line reads `building.gross_volume`, so the expected "every line using it" moves nothing. | D146; acceptance (Duplex 1,011.42 vs hand 1,011.4 m3). |
| DEC-191 | WP-D2 | **WP-D2 does D-06's seeds; the bSDD lookup (D-06b) and D-07 go to WP-D2b, D-08 and D-09 to WP-D2c.** D-06's acceptance (S07 −50 %, a Dutch model with the nl seed) is met by the seeds alone. bSDD and AI suggestions are the same feature twice: a proposal a person confirms, behind an org opt-in, with only the name sent (one UI, one setting pattern, one data-sent review). D-08 and D-09 are F15's two halves and each touches the sheet, the share page and the exports; D-09 is larger than its "M": line keys carry the rule's unit and edits, minimums, rounding and derived lines are stated in it. | One coherent package per session (6.1 step 5); none of the split items depends on another package's open work. |
| DEC-192 | WP-D2 D-06 | **Language seeds are global-layer dictionaries with entries only; the global seed stays English plus its older multilingual entries.** A seed per language (not more words in one regex) keeps short local words from colliding across languages (Dutch `hout`, German `Boden`, Serbian `lim`); the terms stay in the global seed, so a seed is never used alone, and it comes after the global seed in the layer, refining what that leaves open. The existing multilingual entries in the global seed were not moved out: moving them would change every existing project's resolution for no gain. | International product (P35, rule 10); DEC-14. |
| DEC-193 | WP-D2 D-06 | **A new project gets the seed of its locale's language; existing projects and BoQs are not changed.** The project locale ("nl-NL") is the only signal of the modellers' language at creation; English has no separate seed. Existing projects keep their pinned defaults (BR-07); a firm adds a seed in the BoQ setup or the project's defaults. Defaults sent with the request (`ProjectCreate.defaults`) are taken as they are. | Defaults only prefill (P19, F02); no silent change to a pinned BoQ. |
| DEC-194 | WP-D2 D-06 | **Door and window part materials ("Door - Frame", "Window Frame") are placeholders, and blocking is unchanged otherwise.** They name a part, not a material, like "Default": asked, never blocking (C-16's placeholder rule), not given a made-up material. N-51's rule (block only names that can change a measured quantity) was not adopted here: DEC-32 keeps blocking as it is, and the seeds alone meet the acceptance; N-51 stays for WP-E1. The global seed's `startsWith "Stahl"` was dropped in D-06 (it made "Stahlbeton" steel; no sample had it). | DEC-32; rule 5 (nothing silently dropped). |
| DEC-195 | WP-D1b | **WP-D1b is skipped, the owner's decision (2026-11-30).** There is no reference project (a model with a quantity surveyor's BoQ and permission to use it, Q36), so D-01's accuracy table is not made in this review. `skipped` is a new tracker status for a package the owner chose not to do; WP-E1 treats it like `done` when deciding whether it can start. Accuracy against professional BoQs stays an open product question (Q36) and a known limitation; N-71 stays open for WP-E1. |
| DEC-196 | process (owner, 2026-11-30) | **Check economy: checks a change cannot affect are recorded, not run; packages without baseline changes share one exit check.** Most of a package's time went on re-running long checks on code they could not see: the entry check repeating the last exit on the same commit, the engine layer (≈ 30 min) after Java-only changes, `mvn verify` (≈ 45 min) after app-only ones, and a full exit per package for runs of packages that change no number. The owner asked for a permanent faster process without losing quality; the rules are in §5.0 ("Check economy"). Every skip is proven by a `git diff` recorded in PROGRESS.md; batches never include a package that moves quantities (DEC-74); targeted checks still run per item, so a failure is found in the item that caused it or, at worst, in the batch's one full check. |
| DEC-197 | WP-D3 exit check | **CI on `main` was red since the WP-C8c/C12b push (29 Nov 16:08); budgets raised where the shell moved, CodeQL given `actions: read`.** `ci` failed on `bundle:check`: `/account` and `/notifications` (286 KiB, budget 260) since C-48 put them inside the app shell (the `[org]` pages that share it have 300), `/onboarding` 267 (C-29/C-30's pickers and invitations), `/s/[token]` 289 (C-26/C-27); WP-D3 added 1–3 KiB (the Help menu, the terms gate) and four routes without a budget. Measured on a993053 (before WP-D3) and after. Budgets: shell pages 300 like `[org]`, `/onboarding` 280, `/s/[token]` 300, `/areas` 270, `/terms` and `/privacy` 260, `/help` 300. The sign-in adapter's own growth was removed instead (the terms checkbox in a light module). `codeql` failed in the analyze step with "Resource not accessible by integration" reading the workflow run: the job lacked `actions: read`. Lesson for the exit check: `bundle:check` is a CI gate and belongs in it (`npm run bundle:check -w @ifc-boq/app` after `build:app`). |
| DEC-198 | WP-D2b | **D-06b and D-07 in one commit; a provider-agnostic suggester endpoint; exact-name bSDD mapping; the scenario replaced by a Java test.** The two items share the setting pattern, the endpoint, the engine op and the chips (DEC-191: "the same feature twice"), so one commit carries both. D-07's "model provider configured by the operator" is an HTTP contract the operator's service implements (D154), so no provider SDK or key lives in boqlet. The engine maps bSDD classes by exact names only (D153): the term index's fuzzy scoring proposed "Concrete" -> aerated-concrete block and "Glass" -> mineral wool. The blueprint's "scenario answering a proposal" would make CI call bSDD; `NameProposalsTest` (stubbed clients) proves off = no call, the cache, `unconfigured`/`unavailable`, and that nothing is written; answering a proposal is the existing decisions path. bSDD's API terms could not be found (2026-11-30): enabling it is left to the owner. |
| DEC-199 | WP-D2c D-08 | **Serbian is the second locale; translated by parallel agents against one glossary, checked by a validator, reviewed by a person later.** "Pick by pilot demand": no demand is recorded, and Serbian is the only other language already in the product (emails, a seed), so it is the cheapest end-to-end proof that a new language is "a catalogue folder, no code change". The owner asked for the translation to be done by subagents in parallel (2026-11-30): eight agents, one shared glossary, `check-locale.mjs` as the gate, then one consistency pass. Quality risk stays the owner's review (the blueprint's "translation quality — owner review"). Four log codes stay English rather than invent text the params don't carry. |
| DEC-200 | WP-D2c D-09 | **Group subtotals over shown values; edits in the measured unit; the Excel import converts back.** A group mixing lines converted to ft² and lines already in ft² shows one ft² subtotal (the one-unit rule over what each line shows), which the sheet, Java and the Excel compute alike. An edit is typed in the rule's unit (the field says so), so keys, edits and derived lines never change unit (DEC-191); a quantity typed into the Excel's display column is converted back on import from the row's recorded measured unit, never read as if it were metric. Lines sheet keeps measured units with shown columns beside them; Calculation stays measured. Changes, affected lines and the viewer stay in measured units (a limitation, not a conversion in the app). |
| DEC-202 | WP-D4 | **WP-D4 does D-15, D-19 and D-16; D-17 and D-18 move to WP-D4b.** The three done items are one coherent layer (the provider seam, what a request does without a checkout page, and plans that end); D-17 needs a read-only state wired through every write check that today keys on `archived` (four places plus the project permissions) and an owner's choice of the writable projects, and D-18 changes what a subscription points at (a plan version). Each deserves its own focused session; D-16 already calls a `PlanChangeListener` on every plan change for D-17 to implement. Judgement calls made in the items: the stub has **no** "manual billing" portal page (D-15's text) but no portal at all, as C-44/C-52 already said ("hide Manage billing until the provider interface reports a portal"); the stub's checkout records the choice as a plan request, which D-19 makes reach the operator; the operator is the support address, else every platform admin; one open request per org; the trial is the default plan's setting (a new org starts on it), and trials set before V36 keep their date as a label so the deploy downgrades no pilot org; the end job is hourly rather than daily (the same idempotent pass, ends within the hour). | D-15, D-16, D-17, D-18, D-19; DEC-04, DEC-55. |
| DEC-214 | Batch exit check (WP-D5, WP-D4b, WP-D6, WP-D7) | **The batch's one baseline change, D-24's `otherAnswers: []` on every question in the stack results, is recorded as intended and the stack layer recaptured in the batch's exit-check commit, instead of unbatching WP-D6.** DEC-196 rule 5 keeps packages that move quantities or recapture out of a batch so differences stay attributable (DEC-74); this one is a single additive field with one source (D-24, named in the compare output), no line, quantity, status or question moved, so attribution is not at risk. WP-D6's "expected baseline changes: none" missed that the stack layer stores question payloads. | WP-D6 D-24; DEC-74, DEC-196. |
| DEC-201 | WP-D2b/D2c exit check | **The BoQ workspace budget goes from 390 to 400 KiB.** The route grew to 393 KiB with two features that live on it: the name-proposal chips (D-06b, D-07) and the imperial display helpers in the sheet, line detail and large sheet (D-09). Both are small and always reachable from the sheet; splitting them out would add a loading step to answering a question. The exit check found it (`bundle:check`, DEC-197); the next growth of this route should move the Questions tab behind a dynamic import instead. |
| DEC-203 | WP-D5 D-20 | **Seat roles are two boolean entitlements, `viewerSeatsFree` and `approverSeatsFree`, not a `seatRoles` list.** The catalogue has only number and boolean types, and the admin plan editor, overrides, the impact preview and the billing page all key on them; LEAD-011 names exactly those two roles (read-only and approver seats). With either on, a seat is an owner, admin or library editor, an org member with a project role that isn't free, or a pending invitation other than as a member; a member with only free roles or none yet uses none (the item's "viewer seat" = a member whose highest project role is viewer). Roles on the sample project don't count, so trying the Duplex never costs a seat. The rule lives in one SQL function (`org_seats`, V37) used by the API and the admin console's `admin_org_rows`. Enforcement: member invitations skip the seat check on such a plan; every grant that can add a seat (org role change, project creation's lead, project member add and role change) compares the count before and after in its transaction (the org row is locked) and is refused only when it went up past the limit, so an org over its seats after a downgrade isn't blocked by changes that add none. | D-20; DEC-55. |
| DEC-204 | WP-D5 D-21 | **"Comped status" is shown as "priced plans set by hand", not a comped flag.** The item asks for orgs on a priced plan, trials apart, revenue from configured prices and a comped status. Billing is manual (D7): every org on a priced plan today was set by the platform admin and is invoiced by hand, so `provider = 'manual'` means "billed by hand", not "free of charge", and nothing in the data marks a comp. The tile counts priced orgs set by hand; revenue counts every priced, non-trial org at its list price per month (yearly / 12), labelled "shown, not charged". A real comped flag waits for a provider that charges (N-91). The `payingOrgs` tile key is replaced (the tiles map is open and only the app reads it). | D-21; P57, D7. |
| DEC-205 | WP-D5 D-22, D-23 | **Usage and pilot measures use what is already recorded; definitions where the items leave room.** D-22: a member's minutes are those of the jobs they started (a parse to the uploader, a run to whoever generated it); "edits" are line edits (edited, restored, manual lines, from the audit), not answers or settings; the CSV is the month per member (the page has the rest); minutes were already processing time in plans-and-limits (DEC-66), so only the page and the stale known-limitations line changed. D-23: no new events (P27); the measures are computed from model versions, the audit's `version.saved`, runs' stats and BoQ status: "medium project" is not separated (no size class exists), "after a new model version" is the next saved version in that project, "questions per model version" is each BoQ's first run on a set of versions grouped by the highest version number; the setup-wizard time is a person check. They sit on the funnel page (same period selector) rather than a new console page. | D-22, D-23; P27, DEC-66. |
| DEC-206 | WP-D4b D-17 | **A downgrade's excess projects are archived by the plan, chosen by last activity, swapped by the owner at any time.** Read-only reuses status `archived` plus `plan_locked_at` (V38, `Project.lockedByPlan`) rather than a new status or flag: the four write checks, the project permissions and the background paths that skip archived projects already cover it, `activeProjects` already excludes it, and an older image reads it as archived (a new enum value would fail to parse there). The most recently active projects (the project list's activity) stay writable, not the oldest the item names: that is the work in progress. No grace period: the owner can swap at any time (archive one, "Make writable" on another, which needs room as a restore does), and nothing is lost meanwhile. Every plan change calls the listener: the job's end, the admin's plan change, an override change (an override can lower `activeProjects` too), a plan edit (for each org on the plan, P57 "now") and, new here, billing webhooks. An upgrade restores only what the plan archived, never a person's archive. "Invites blocked while over seats" already held (TF-076: `seats >= max` refuses an invitation that needs a seat) and still holds with V37's `org_seats`, shown by the D-20 scenario's last step; not rebuilt. The banner shows to every member (a member meets the read-only projects too), the plans link to the owner (`manageBilling`); the dashboard and project list show the plan-archived projects with the active ones, marked. | D-17; P57, DEC-202, DEC-203. |
| DEC-207 | WP-D4b D-18 | **Plan versions version the terms only, apply to every version of the plan, and key "at renewal" on the billing period.** A version is the entitlements and the price (what an org agreed to); name, description, order, visibility, the default and the trial stay on the plan and change in place, without a version. "Now" and "at renewal" reach every org on the plan, grandfathered ones too (P57's "every org on the plan"; the admin chooses per publish, and the editor says how many orgs that is); "never" leaves all. "At renewal" = the subscription's `current_period_end`, once it has passed and is after the version's publication (a stale past end doesn't count), applied by the hourly job, or a billing webhook that starts a later period of the same plan. With manual billing `current_period_end` is null, so it behaves like "never" until a provider sets a period or the admin moves the org ("Move to version n" on its page, which is the existing subscription call with the org's own plan). A trial's or pass's end is not a "renewal" of the same plan: it changes plan, and a new plan is always its current version. Rollback: `plans.entitlements` and the price stay the current version's (the customer catalogue reads them), a trigger mirrors them into the current version's row and another sets a subscription's version on insert and plan change, so an older image's writes stay valid and its plan edits reach the current version's orgs; it reads current terms for grandfathered orgs while it runs (recorded, D166). "Now" makes the orgs' projects follow the new limits (D-17); "never" and "renewal" change no limit, so they call nothing until the move. | D-18; P57, DEC-206. |
| DEC-208 | WP-D6 D-24 | **A non-name answer accepted becomes the firm's answer, offered when the question is asked, not a resolution setting the engine applies.** The item has library editors accept "contradiction preferences into resolution settings". The resolution settings have no slot for an answer per question, and one that the engine applied by default would be a new measuring input (types, `measure.py`, the trace and the decisions log): engine work that would pull the batched exit into the engine baseline, and a number that moves without a person answering in that project. So any answer can be proposed; a name answer accepted goes into a company dictionary (as before), any other becomes the firm's answer to that question id, shown with "Use the firm's answer" in every project that is asked it and compared in the org report, applied only by a person (one click, a logged decision). Automatic application of contradiction preferences is N-92. Other projects' answers are named only where the reader sees that project (the item's risk: "only for users who can see both, or anonymised counts"); the org report is for owners, admins and library editors, who read every project's answers. | D-24; DEC-43, rule 5. |
| DEC-209 | WP-D6 D-27 | **Library approval has its own endpoints and is on every plan; a submitted draft is frozen.** The item says "reusing the review flow": the BoQ review is revisions with reviewers, comments and four-eyes in `Boqs.java`, which a preset version doesn't have, so the Library mirrors its shape (submit with the note, approve publishes, request changes with a comment, the submitter withdraws, the approver is not the submitter) with three calls of its own. A submitted draft can't be saved or rebased, as a revision in review can't be edited, so what is approved is what was submitted; the clone drafts a parent's publish rebases lose their submission. The switch isn't tied to the plan's `approvalWorkflow` (that gates the BoQ review); governance of the firm's standards matters on any plan. | D-27; LEAD-008, A-45, D-24. |
| DEC-210 | WP-D7 D-28 | **"Only the chosen reviewers" covers the verdict (approve and request changes), not the save; strict four-eyes is "approver ≠ saver" beside `fourEyes`.** The named check is the approval: once a chosen reviewer approved, any approver or lead may save (with strict four-eyes, not the approver), so a firm doesn't need two chosen reviewers to finish. The options are org settings under the approval (no plan feature of their own); notices go to the other chosen reviewers for both verdicts, reusing `revision.approved` and `revision.changes_requested` (their texts name who). `revision.submitted` now names the reviewers (WP-D6 left that to D-28). | D-28; DEC-61, LEAD-009. |
| DEC-211 | WP-D7 D-29 | **The preset policy is a mode per kind (any / firm / listed), checks only new choices, and lives in the org settings.** "Firm presets only" counts project presets as the firm's; "list" may name system presets (a firm that standardises on a shipped code list). A choice the BoQ or project already had is never refused, so switching a policy on doesn't stop work in progress; a new BoQ may take the project's defaults (the lead's choice, checked when it was made after the policy). The org's automatic defaults (global seed dictionary, "as modelled" when no rule set is a default) aren't checked at project creation: they are the platform's starting point, not a choice. The "differs" mark is the app's (it compares the project's default presets), not an API field. | D-29; LEAD-015, DEC-161. |
| DEC-212 | WP-D7 D-30 | **"Leads opting in" means two things, both built: a lead (project role) gets the team page over the projects they lead without asking, and opts in to a project-wide "Needs you".** The team page is a read of state they already see project by project, so it needs no opt-in; the opt-in is the dashboard list, which would otherwise fill with other people's work. "Not regenerated after a new model version" is read as "the working version uses an older version of a model than its latest" (the same test as the BoQ's "new version available"); filters run in the app over the one response (a lead's scope is tens of BoQs). | D-30; LEAD-010. |
| DEC-213 | WP-D7 | **WP-D7 does D-28, D-29 and D-30; D-31 moves to WP-D7b.** D-31 is the package's one L item (teams as a new table with a default role, five membership operations, invitations with projects, the permission matrix) and the one with "permission edge cases" as its risk; the three done items are the governance layer (who approves, which presets, what a lead sees) and share no code with staffing. A session of its own keeps the seat checks WP-D5 put on every membership grant in view and lets the batch's exit check run on what is done. WP-D12's D-51 maps SCIM groups to D-31's teams: WP-D7b comes later in the order, so D-51's SCIM part waits for it (the package already allows splitting SSO from SCIM). | D-28, D-29, D-30, D-31, D-51. |
| DEC-215 | WP-D8 D-33 | **An earlier run opens in the workspace with `?run=`, not on a new `…/runs/{runId}` route; its edits come from its own lines.** The item names a new route; the workspace already opens a saved version read-only with `?version=` (F09 §3) and keeps the header, the tabs and the Sheet, Viewer and Log as they are, so the run takes the same path (one read-only mode, not a second page to keep in step). Which edits to show: today's edits laid over an old run would show numbers the run never had, and the run's input snapshot is not in the API; each line's `overridden` holds what the run applied (fields and the engine's values), so the edits are rebuilt from it (`overridesOfRun`). A move has no target there and shows no mark; the order is the run's. Only the working version's runs are listed (a saved version opens as itself). |
| DEC-216 | WP-D8 D-35 | **D-35 does unarchive, the structured version diff and "keep other columns"; the manual rebase of a "Based on it" clone and the id rename across documents move to WP-D8b (D-35b).** The item is L and says "split per sub-feature if large" (rule 5). The three done are each self-contained and close a gap a library editor meets every day (a preset archived by mistake, "what changed in v4?", a code list's NRM column); the two moved need engine work (a reference-aware id rename like `renamePresetParam`) and a conflict flow for patches (A-43's, for clones), and the package also holds D-36. Unarchive does not restore the favourite mark or "default for new projects" archiving cleared (a default is a deliberate, audited choice, A-45); the new `permissions.unarchive` is computed only for archived presets so lists pay no extra lookup. The structured diff is one function over the document's shape (lists of objects matched by `id`/`code`/`key`, objects of objects by key, nested objects one level deep), not one per kind, so a new kind needs no code. |
| DEC-217 | WP-D8 D-36 | **The value at the edit lives in the edit's JSON (no migration); the question id carries the engine value; the scenario sits in `model-versions.test.ts`.** The item lists a Flyway migration, but `line_overrides.edit` is `jsonb` and already reaches the engine as the decision's answer, so `engineQuantityAtEdit` needs no column, and saved versions' frozen edits carry it too. Java sets it, not the client: the engine value of the current run's line, under any earlier edit (`overridden.engineQuantity`). Tolerance 0.5 % of the value at the edit, at least 1e-6 (one figure, in `overrides.py`, BR-09). "Keep" must hold until the model moves again without Java rewriting the edit, so the question id is `stale_override:{lineKey}:{engine quantity now}`: an answer to it is an ordinary project decision, and a new value asks again (rule 9: from content). No "use the new value" answer: restoring the line in the sheet already does that, and an answer that deletes an edit would be a second path to the same change. The acceptance case (Duplex v1 edit, v2 changes a wall) needs v2, which `model-versions.test.ts` already uploads, so the test is there rather than in `line-edits.test.ts`. |
| DEC-218 | WP-D7b D-31 | **A team is a staffing shortcut, not a live group; one bulk endpoint with three sources; offboarding is the project's bulk remove; the invite form gives one role to its projects.** "Team role is a default, project role wins" (the item's risk) is simplest when a team never writes roles after it is used: adding it copies its people in, existing members are skipped as `already_member`, and editing or deleting the team leaves projects alone (SCIM in D-51 can map groups to teams on the same terms). People, teams and "copy from project" share one `members/bulk` call and one seat check (WP-D5's check before and after the grant, `limits.checkSeatsAdded`); the first source naming a person decides, so an explicit list beats a team and a team beats a copied project; a `role` in the request applies to everyone (people need one). "Bulk remove on offboarding" is `members/remove` on a project (leaving the org already removes someone from every project, F01); the last lead stays (`409 last_lead`, nothing removed). Invitations store `[{projectId, role}]` (one role per project in the API); the app's invite form offers one role for the projects it ticks, enough for "join these as estimator", and a per-project role is a later refinement. Who manages teams follows who invites (owners and admins); everyone reads them, since leads staff their projects. |
| DEC-219 | WP-D9 D-37 | **`LINES` sums a rule's lines, not a code's; manual lines run after the derived lines; the block import is an engine read and build with no store of its own; item templates are a code's item text and a new `Code.unit`.** The item names `lines(code)`, but codes are given in step 5, after manual lines, and a map rule may read `qty`: summing by code would make a line's code depend on a line's quantity that depends on codes. A rule id is known before classification and is what derived rules already read (`from`), so `LINES("rule id", "unit")` it is; summing a classification section stays a sheet subtotal. Derived lines' edits now apply before manual lines, so `line()` reads the edited value as derived rules do (an excluded line counts 0, Q48). A cycle flags every line in it (never a guess at an order); `LINES` over lines in two units needs the unit. "Import lines" reuses the code-list reader (`read_table`, number cells written in the firm's format so text and number cells parse alike, A-30) and the existing edits batch (all or nothing, audited as manual lines), so no new table or job. Item templates: the item asks for "item text + default unit/kind"; the kind is what the line is (a preliminary, a provisional sum), not what its code is, so only `Code.unit` is added (a label, rule 6), and an item text with blanks is replaced by the title (a manual line has no element to fill them). |
| DEC-220 | WP-D9 D-38 | **The client template is a code list (`kind: "client"`) made by the existing import; its order is reported, not enforced.** "Codes, item texts, order" map onto what a code list already holds: codes in the file's order, `description` as the item text and the hierarchy from the separator; the one field missing was the unit, added as `Code.unit` (shared with D-37's templates). A client BoQ has one text column, so mapping it to title and item text is allowed and the title becomes the first line (cut at 120 characters). Ordering lines by list position instead of code order would touch the sheet, the Excel, position numbers and the server-side grouping for every list, and client numbering is almost always in code order; so the import reports a file whose siblings are out of code order (N-97 for a list-order option). The acceptance ("a sample client workbook becomes a classification used by a BoQ") is an engine test: the workbook is built in the test (no client document in the repo, rule 8), imported, and used with a one-rule map on the Duplex. |
| DEC-221 | WP-D9 D-39 | **"Start from your last BoQ" is a server call that makes drafts; the old-workbook reading of F16 "Later" stays out.** The item says "a saved BoQ's presets and answers (as org drafts)": one endpoint (`setup/from-boq`) reads the BoQ's current inputs and makes the drafts the wizard already works in, so the steps, the preview and "Publish all" are unchanged. Answers: name answers are what a firm repeats project to project and have a dictionary form (a promotion's entry), so they go into the dictionary draft; other answers are project-specific (D-24 keeps them as proposals) and are not copied. A kind the org already has is continued, as "Make it ours" does, so the plan's company-preset limit is never hit by a second run; the BoQ's rule set then reaches the org only when the org has none. F16's "upload a BoQ you made before" (xlsx, Q23: how to match items to kinds of line) is the owner's open question and is not part of D-39. |
| DEC-222 | WP-D10 D-40 | **ReportLab for the PDF; every format reads one layout; the dimension sheet is a workbook.** The item allows "a headless renderer or ReportLab" and names the risk "PDF engine weight in the worker image": ReportLab is pure Python with a small C accelerator (a few MB), where a headless browser or LibreOffice would add hundreds of MB to every worker. Rather than refactor the tested workbook writer, `export_formats.layout` walks the same groups with the workbook's own helpers (`_Group`, `section_path`, `position_numbers`, `shown`, `subtotal`), so the PDF and CSV can't order or total differently. The PDF shows the bill only (no Cover or Calculation pages; its header carries the Cover's facts) in Helvetica: a font with wider coverage is a later item (N-99). The CSV is data: lines only, the section in a column, the firm's decimal mark without thousands marks, `;` between columns where `,` is the decimal mark (Excel's own CSV convention in those locales), UTF-8 with a BOM. A dimension sheet for a second QS is a workbook (they tick it in Excel), named `_dimensions.xlsx`. The job type stays `export_xlsx` (its name is stored on jobs and handlers); `format` in its input picks the renderer and `fileKey` names the file. |
| DEC-223 | WP-D10 D-41 | **IfcCostSchedule built; GAEB DA XML and ÖNORM A 2063 skipped as the owner's (the session's instruction: anything needing the owner is skipped).** The item puts a sourcing check first. IFC4 is buildingSMART's open schema and ifcopenshell is already a dependency, so the cost schedule is built and validated against the schema in the test. GAEB's terms for building its format into a sold product could not be verified here, ÖNORM A 2063 is a paid standard whose text may not be copied or fed to AI tools (rule 8), and whether DACH firms need either at launch is the owner's Q12: both go to WP-D10b (D-41b) with status `skipped`. |
| DEC-224 | WP-D11 D-42 | **Faces from the opening body's reach; a one-face void is a recess; the embedded intersection and 2nd-level boundaries split to D-42b.** "Detect recesses as void features in the wall body" and "place each opening on the faces it cuts" are one measurement: an opening's body projected on the host's thin axis either reaches both faces (through), one (a niche) or none (an inner void). Measured sides already see a niche (its back face replaces the face it cut), so the only error was counting it as an opening: gross area and room faces were inflated. The tolerance (5 % of thickness, 5 mm minimum) absorbs exporters that stop the body at the face. A filled opening keeps door/window even when it reaches one face. Per-face embedded intersection (a column showing through one face of a wall) and 2nd-level space boundaries (IfcRelSpaceBoundary geometry) need face-level solid intersection and sample models carrying 2nd-level boundaries, which none of the review samples has: they become D-42b (WP-D11b) rather than guesses. No parse-format bump: `faces` is optional and measure falls back to "both". |
| DEC-225 | WP-D11 D-43 | **The facility part rides beside the storey, not in it; terrain by plan area behind a switch.** Putting facility parts into `storey` would feed building measures (gross floor area per storey) and the storey elevation; a separate `part` keeps them out, and the sheet's Storey views fall back to it (`storeysOf`), so an infrastructure BoQ splits by part without a new column. A rule item "Terrain and planting" measures `footprint_area` (the plan of the faces looking up, the measure a landscape item is priced by), off by default as the item asks; while on, "Other components" leaves geographic elements out (a selector on the switch), so nothing is counted twice. As modelled goes to 1.5.0 (the baseline records the version). |
| DEC-226 | WP-D11 D-44 | **Only names verified on an export; design options through the model scope; Allplan left out.** The review's ArchiCAD samples (S11, S12) are what there is: S11 carries German `ArchiCADQuantities` and `AC_Pset_RenovationAndPhasing`; its Netto-Volumen, Dicke/Wanddicke and Länge der Wand in der Achse equal the BaseQuantities (and the masonry layer's measured body), while Brutto-Volumen (+4 %) and the side areas (+14 %, reveals included) do not, so only the first are sources, after IFC's own sets. A status table (data, like the quantity sources) maps ArchiCAD's renovation status. No sample has Allplan phases or design options, so neither is guessed; "an option filter on BoQ inputs" exists as D-34's per-model scope (a selector on the option's property). |
| DEC-227 | WP-D11 D-45 | **Isolate the parse only, in the HTTP worker only.** The queue worker (the pilot, CI's queue test) already runs each job in a child process that it terminates on cancel, so the gap was the HTTP transport, which ran `execute` in a thread. Only parse jobs make long native calls (the geometry iterator, B-22's sidecar); isolating them costs one process start per upload, while isolating previews would add it to every Library change. B-22 already streams meshes, so a child holds no more memory than the thread did. A test hook (`IFC_BOQ_TEST_PARSE_DELAY_S`) stands in for a long native call (replaced by DEC-380: the test holds the parse in the child itself). |
| DEC-228 | WP-D11 D-46 | **IDS on the rule set, read by the engine itself, reported as run warnings.** "A preset may carry an IDS": the rule set is the preset whose rules depend on the data (IsExternal for wall codes, materials for concrete), so it carries the requirements. ifctester (IfcOpenShell's IDS tool) needs the IFC file and a new dependency, while a run has only the parsed model; the facets a BoQ depends on (entity, attribute, property, material) are a few dozen lines over the parsed elements, and the rest is said, not passed. Failures are run warnings with GuIDs (the workspace's warnings already show elements in 3D); a separate model-page report would need the rule set the model page doesn't have. |
| DEC-242 | WP-D13 D-53 | **D-53 is skipped as the owner's: a CDE connector is tested only against a vendor's sandbox with the firm's app registration.** Its acceptance is "an ACC sandbox file imports as a version", which needs an Autodesk Platform Services app (client id and secret registered by the owner, with its terms accepted) and a sandbox account; Trimble Connect likewise. A connector built against guessed responses would be untested code on a sign-in path. Following the session's instruction (anything that needs the owner is skipped), D-53 moves to WP-D13b with status `skipped`; the rest of WP-D13 goes ahead. |
| DEC-243 | WP-D14 D-56, D-58, D-59 | **The operations items that need the owner are skipped; D-57 goes ahead.** D-56's acceptance is a restore drill from an off-host copy and a forced error in a tracker: it needs operator access to the pilot host, an off-host bucket and an error tracker the owner chooses (and pays for); D-58 is marked "owner to confirm" (it overturns P51, the single environment); D-59 is an owner decision on offering on-premise at all. All three move to WP-D14b with status `skipped` (the session's instruction); D-57 (admin console tiles, ops links, support inbox, announcements) needs none of that. |
| DEC-229 | WP-D12 D-47 | **TOTP first, the admin requirement as a default-on setting, the org requirement in the identity filter.** The item says "TOTP (and WebAuthn later)": TOTP needs no browser API or attestation and covers every authenticator app; WebAuthn stays later. The admin requirement is a setting (`BOQLET_PLATFORM_ADMIN_MFA`, true by default) because the Java suite and the local stack seed admins without an authenticator (their sessions don't go through sign-in); `NativeAuthTest` proves the default (403, then 200 once enrolled). "An org setting to require it for members" is checked once per request in the native identity filter (memberships of orgs whose settings say `requireMfa`), with the account, sign-in, sessions and legal routes exempt so a member can turn it on; a per-route check in OrgAccess would have missed project routes. Recovery codes are hashed like tokens; the TOTP secret is stored as is (it must be read to check a code); the operator's recovery is a documented SQL line after a call back, not an endpoint. The endpoints get their own tag so the account controller stays the parallel D-48 work's. |
| DEC-231 | WP-D12 D-48 | **Judgement calls.** (1) *Who exports:* owners and admins, not owners only: permissions.md gives admins every project, the audit log and settings, so the zip holds nothing they can't already read; it is audited (`org.data_export_started`, `org.data_export_downloaded`) and kept to a suspended org (exit planning, `ORG_READ_ACTIONS`). (2) *No engine job:* the `jobs` table is the worker's queue (claimed by transport and pool, metered, retried through worker heartbeats); a Java-side job would need a third transport and skips in claim, reclaim, ingest and metrics. A status row with its own claim (`SKIP LOCKED`), heartbeat (20 s), requeue (2 min, three attempts) and a one-slot virtual-thread executor per instance is ~250 lines and leaves the worker untouched. (3) *Format:* every table as stored (`row_to_json`, JSON Lines with ids) rather than a curated schema: complete, no mapping to keep up, and the manifest says what each file is; runs' line indexes, diffs and share-link tokens are left out (derived, or secret); the audit log without the request's IP. (4) *Download as JSON `{url}`* instead of the BoQ exports' `302`: the app fetches redirects as blobs, which a multi-gigabyte zip can't be. (5) *Deleted name in English data:* the API names a deleted account "Deleted user" (stored in the row, like the sample actor "boqlet sample", DEC-59) so every view, CSV and new run trace shows it without per-site code; the app doesn't translate it (a `deleted` flag on `UserRef` and a helper at ~35 sites was out of proportion). (6) *Stored copies:* names copied next to an id in stored JSON are rewritten (`boq_revisions.frozen` line edits and manual lines, `orgs.setup.startedBy`); copies without the id (engine traces' decision authors in runs made before the deletion, notifications' texts, workbooks already written, audit `data`) can't be told from other text and are left (known limitation). (7) *Confirmation:* the account's email typed (like the org's name for deleting an org); a password re-entry would not work in OIDC mode. (8) *Distinct error code* `confirm_email_mismatch` (the existing `confirm_mismatch` text names the organisation). (9) *The last platform admin* is refused too (`409 last_platform_admin`), so the operator can't lock themselves out. |
| DEC-230 | WP-D12 D-49 | **Rate-limit in memory per instance; no org; the route pattern.** "One audit row per minute per actor/route" is a sampling rule, so a per-instance in-memory window (bounded at 10,000 keys) is enough: two instances may each write one row a minute, which still bounds the volume. The row has no org: an org-scoped row would show a cross-org probe in the probed org's audit (leaking that the id exists) or in the prober's (telling the org about a member's probing it can't act on); the platform admin is who acts on probing. The handler hook is an interface in the HTTP layer implemented by the audit package, so the HTTP layer doesn't depend on audit. Admin-console 404s for non-admins are refused in the identity filter before the handler and are not audited (they reveal nothing and would mostly be noise). |
| DEC-232 | WP-D12 D-50 | **Judgement calls on scoped worker storage.** (1) Queue jobs are signed by the API when queued (enqueue, retry) and kept fresh by a 5 s sweep, stored in `jobs.worker_grant` and handed out by `queue_claim` (replaced in place, `CREATE OR REPLACE`), rather than signed at claim through a new worker-callable function: no new `GRANT` for `boqlet_queue` (the pilot applies `queue-grants.sql` by hand, so a new function would break the queue on the first push), and no round trip through the API before a job can start. (2) A job's PUT URLs cover the fixed set of names its type may write (a run's `boq.xlsx` even without `export.xlsx`, a preview's `compare/` and `diff.json.gz` even without a comparison), all under its own fresh attempt prefix, instead of mirroring the engine's conditions in Java: the boundary that matters is the attempt prefix, and a drift between Java and Python would fail jobs. An export signs only `export.<ext>` of its format (`ExportGrantTest` ties `EXPORT_EXTENSIONS` to `BoqExports.FORMATS`). (3) URL lifetime = job limit + 15 min (HTTP), + a 1 h claim window (queue), capped at the SigV4 7 days; no refresh endpoint, since a signature is checked at request start and a job cannot run past its limit (the BLUEPRINT's "refresh endpoint" risk is met by signing per attempt instead). (4) A key outside the grant is `storage_denied`, not retryable (a bug or a forged input); a job with no grant on a worker without storage is `storage_denied`, retryable, so the API signs the retry (jobs queued before the deploy; the sweep normally signs those first). (5) `queue_claim` hands out a grant only for the attempt it was signed for; a grant for another attempt (a job re-queued by a pre-D-50 API after a rollback) goes out as no grant, so a rolled-back credentialed worker still runs it. (6) `S3Storage` and `ENGINE_STORAGE=s3://` stay for a standalone worker; the signed URLs win whenever a job carries them, so new images work under the pilot's current Compose file and the key comes off when the operator installs the new one. (7) URLs are signed for `BOQLET_S3_WORKER_ENDPOINT` (default `BOQLET_S3_ENDPOINT`, the internal address), never the browsers' public one. (8) The engine uses stdlib `urllib` (Content-Length always: S3 refuses chunked PUTs to signed URLs; 3 tries on 5xx/connection errors as boto3 did). |
| DEC-233 | WP-D12 D-51 | **D-51 done whole (SSO and SCIM); OIDC only, SAML left out; SCIM inside `/api/v1`; JIT and SCIM only through verified domains.** The item allowed splitting SSO and SCIM; both are done because they share the domain verification, the membership rules (`org/Provisioning`: seats, last owner, session end) and the settings page, and WP-D7b's teams exist. SAML is not "trivial" (XML signature validation, metadata, a second library) and every provider the pilot's firms name speaks OIDC: left for D-51b. SCIM lives at `/api/v1/scim/v2`, not `/scim/v2`: the pilot's edge already routes `/api/v1` to the API, the request-size filter and logs apply, and the contract's server stays one; `RequestPaths.scim` exempts it from the session filters. Domain verification is DNS TXT behind `DomainVerifier` (stubbed in tests); an address in a verified domain is the org's to provision or link, nothing else is. The acceptance runs in `EnterpriseSignInTest` (Testcontainers, an in-process test IdP serving discovery, JWKS and a token endpoint that checks PKCE and the client secret); the IdP-facing client is also proved Docker-free in `OidcClientTest`. | D-51. |
| DEC-234 | WP-D13 D-52 | **Judgement calls.** (1) **GlobalIds first, then map conversions; no grids**: a shared object is the strongest evidence (it is the same thing in both files), map conversions are metadata a modeller may have left at defaults; the parser does not read `IfcGrid`, and reading it means a parse-format bump (every model parsed again) for evidence the GlobalIds and map conversions already give on the baseline; recorded as a limitation. (2) **Robust medians, not least squares**: copies that were modified (A-18's `duplicate_conflict`, 8 of F01's 24) must not drag the transform; the turn is the median turn of the placement x axes (a 2D least-squares fit only without axes), the shift the median; at least 3 copies and half of them must fit within 5 cm, and half already within 5 cm means the models agree (the rest is modelling, A-18's question). Placement origins are used before box centres: they move exactly with the model, a box centre only approximately when it turns. (3) **Turn only when clearly needed** (it moves an element by more than 5 cm), only about the vertical, no scale: survey and project base points differ by a shift and a turn to north; anything else is not an origin problem. (4) **Id from the model pair, not the offset** (rule 9): an answer holds for the next version; the transform is measured again every run and logged with the answer (`log.decision.alignment`), so a changed offset is visible. (5) **Blocking follows `overlapBlocking`**: unanswered, overlaps and duplicates between the models cannot be found, the same hidden double count A-19 blocks for; no second setting. `suggestion` is `keep` (what an unanswered run does), `align` the recommended option. (6) **Views, not moves**: federation works on shallow copies of the aligned model with moved boxes, opening and room boxes, and meshes copied and moved on first read; the measured elements are shared, so quantities cannot change; rooms are matched with the element's axes turned but its faces keep their own normals; storeys stay by IFC elevation (an attribute, not geometry); the envelope volume is per model; the viewer still shows models as modelled. (7) **The question names no elements** (`guids`): `affectedLines` would list the lines of a handful of evidence elements while the answer moves every comparison between the models; the evidence GlobalIds are in `params.examples` and `modelIds` names both models. (8) **Chained models**: each model is compared with the models before it in order; one that agrees with an aligned model follows its alignment (logged), so architecture + structure (offset) + services (coordinated with structure) need one answer. |
| DEC-235 | WP-D13 D-54 | **Judgement calls.** (1) Shared state as a per-run in-memory store (`filter-store.ts`, `useSyncExternalStore`) rather than URL parameters: the filters include a set of line keys and a compare label, and tab switches keep them; a reload clears them, as before. (2) Material is the line keys' dictionary term (`material`, `layer_material`, or an expression over them), because the scene index carries no material per element: a line whose rule does not key by material has none; a per-element material would need `SceneIndex.elements[].material` from the engine (a types and contract change, and old scenes re-parsed), left out and listed in known limitations. (3) Class and type filter lines by any of their elements, and the model then shows only the matching elements of those lines (`scopedElements`); until the scene index is in, a class or type filter lets every line through and the popover says it is loading. (4) "Changed since" offers saved versions (not earlier runs or other BoQs, which the Changes tab keeps) and keeps added and changed lines; while the report is computed nothing is hidden. (5) The popover's fields and the 3D view load on demand (next/dynamic) to keep the BoQ page within its bundle budget; `next build` could not run in the worktree (Turbopack does not follow the node_modules junction), so the budget is for the integrating session to check. |
| DEC-236 | WP-D13 D-55 | **Judgement calls.** (1) "Merged geometry per material" built as merged geometry per batch with one shared material and per-element colour from a state texture: colours change per mode and selection, so grouping by material would mean re-merging on every repaint; one texel per element gives the same draw-call count and a batched repaint. (2) Ghosting by a second, transparent pass over the same batch geometry, culling in the vertex shader what the pass does not draw, instead of rebuilding index buffers. (3) Picking by rendering element indices into a 1x1 target (`setViewOffset`), solid then ghosted, so the "prefer what is shown strongly" rule holds. (4) "Large selections streamed": a selection of any size is one texture write, so there is nothing to stream on the GPU side; what grew with the selection was the URL (now the question's id above 300 GlobalIds), the framing key (a signature) and the panel lists (capped at 200 with the count). (5) Batches of 262,144 vertices: about 100 ms per merge task on a busy machine, tens to hundreds of draw calls for 200k elements. (6) WebGL 2 required (three.js 0.169 already needs it). (7) The unit benchmark's budgets are regression guards with room for a loaded runner (a new colour mode's full conversion ≤ 500 ms, a new selection ≤ 50 ms and under half of it); the browser numbers come from the nightly `@perf-viewer` spec, not run here. Not done: moving the glTF parse off the main thread (a worker), the one long task left while a large model loads. |
| DEC-237 | WP-D14 D-57 | **Bounces at send time only; a form for support; announcements to everyone, dismissed per account.** The item asks for "SMTP bounce handling in `EmailDelivery`" and a bounce/complaint intake "if the mail setup offers one": the pilot sends through a plain SMTP relay (`BOQLET_SMTP_*`), whose later bounces come back as emails to the sender address; reading that mailbox (IMAP) or a provider's webhook (each provider's own format) would be speculative code for a provider not chosen, so the send-time permanent failures (5xx replies, JavaMail's invalid addresses, unparseable addresses) are counted and no longer retried, and the outbox row's id is what a later intake would match. D-11 built only a support address, so the form was added (the item's fallback); its copy to the operator follows D-19's plan-request recipients and carries the sender as Reply-To, so the operator answers from their mail client and the inbox only needs list, read and handled. Announcements are dismissed per account on the server (the item says "per person"; a browser's storage would bring a dismissed one back on another device) and need no reason (they are the message, and are audited with their window, not their text). The shell loads the announcement list's UI only when there is one to show (bundle budget). The ops links ride on `PUT /admin/settings` with a reason, as every platform setting; they live in their own column so `PlatformConfig.Values` stays unchanged. Scenario test in a new file (`admin-operations.test.ts`) so it merges apart from the parallel health change. |
| DEC-240 | WP-D15 D-61 | **F20 in full except what needs vendors and offers; one currency; pricebooks under settings.** All five F20 acceptance criteria are met by the module's suite (AC3's vendor half trivially: no vendor exists until WP-D16). Remembered matches price lines on sight, which is what "opening a second project … prefills" asks; "Fill remembered" freezes them as the line's own. Exchange rates are not built: the task set one currency, and a wrong rate is worse than a refused one. The import reuses the engine's table reader instead of a `sheets/pricing` reader: the parsing is generic, the diff is the module's. Pricebooks under org settings reuse a point the core has rather than adding an org route point. Left for later (not blocking F20's criteria): bulk edits, the editor's trade filter, a virtualised editor, the priced BoQ's "Price sources" sheet. | F20 acceptance criteria; P33 (manual, remembered); P36. |
| DEC-239 | WP-D15 D-60 | **The module's own Flyway location, not V49/V50.** modules.md prescribes `db/migration-pricing`, so the schema can be left out with the module; the module runs it after the core's migrations with its own history table. **Auto-configuration, not a core scan:** the only file outside the module that names it is Spring's auto-configuration list (deleted with it). **Rates in the working workbook only:** the issue workbook goes to the people who price the BoQ. **Frontend in `apps/app/src/modules/pricing`:** a new `packages/pricing-ui` workspace would need a lockfile change for no gain; the lint rule keeps the core from importing it either way. | P36, DEC-54 (rates as the module's first slice). |
| DEC-238 | WP-D8b D-35b | **The clone rebase settles conflicts per entry of the patch; the id rename's reach is the presets that inherit or share the id, as drafts.** A patch states differences, so a conflict is something the clone changes that the original changed between the version it extends and its latest (flattened by the engine), keyed like A-43's (`items:<id>`, `remove:<id>`, `params:<name>`, `field:scope` …); slots compare only the fields the clone sets, so the original rewording a question doesn't conflict with the clone's answer. `GET` shows every conflict with both sides before the person chooses; `POST` takes `keep` + `choices` (A-43's request body). `save()` still moves a clone's draft to the original's newest version on its next save (TF-140, unchanged): the manual rebase is for a clone whose current document is on an older version (a system preset updated by a deploy, an automatic draft discarded). Rename reach: an item id in the rule set and its "Based on it" rule sets, down the chain; classification maps that code by it are listed only, since a map is not tied to one rule set. A term id in the org's own dictionaries, rule sets and classifications (a project dictionary: that project's), since a term is one vocabulary; system presets never. Every change is a draft; a preset the caller can't edit, with a submitted draft, or already using the new id is listed and left alone. An inherited id is refused (`id_inherited`): renaming it in a patch would bring the parent's item back next to a renamed copy. The existing in-editor id field keeps its local rename (derived sources, a patch's parent item); "Rename everywhere" is the one that reaches other presets. The engine reads at most 500 documents a call; the API sends batches of 200, each led by the defining document. |
| DEC-245 | WP-D16 D-63 | **F11's five criteria in the module; the Excel round-trip without an engine sheet.** All five are covered by `tests/modules/pricing-offers.test.ts` (written, not run in this session: the local stack is the owner's) and by Docker-free `OfferMathTest`/`OfferImportTest`. AC1's "two sections in the sheet" goes through the API's section codes; the sheet's own action sends the ticked lines (a section is ticked as its lines). AC5 is met with a module-written .xlsx (hidden key, protected) and the engine's generic table reader: the rows Excel and LibreOffice give back match by key, so no `sheets/pricing` code or job was needed. Left out, recorded in F11 and known-limitations: attachments, the comparison's export, line badges, "deadline in 24 h" notices, the plan limits `openOfferRequests`/`vendorsPerRequest` (a fixed 50 vendors per request), inline vendor invitations in the dialog. | F11 acceptance criteria; P33, P34, BR-40, BR-43, BR-45, BR-47. |
| DEC-244 | WP-D16 D-62 | **The vendor access kind on the core's sign-in, through two generic seams; security review recorded in modules.md.** A vendor is an ordinary account with a module profile: no new authentication, no public route, no membership. The two core seams are generic (`CoreModule.accountInvitation` for an account kind's emailed invitation; `reservedSlugs` for an area's URL segment), as are `ModuleMail`, `account.kinds` and `admin.sections`; ArchUnit stays green. The review (modules.md "The vendor access kind") checks who is a vendor, what a vendor reaches and sees, what a firm sees, the token, account creation, rate limits, the deadline and the admin console, each with its test; residual risks accepted: a vendor's email is visible to a linked firm's members, and a vendor's account may create an org like any account. F17's three criteria are covered by `tests/modules/pricing-vendors.test.ts` (written, not run) and `VendorBoundaryTest`. | F17 acceptance criteria; P28, BR-46, BR-50, BR-55, BR-57. |
| DEC-241 | WP-D11b D-42b | **The section at the face, not the shared volume; boundaries as the room's net face; only faces change.** "The area its body takes on that face's plane" is the embedded body's section on a plane just inside the face (the middle of its depth within the 5 %-of-thickness band the opening test uses), intersected with the host's own faces there: exact for prisms, zero where the host mesh is already cut around the body, and per face, so a column 100 mm into a 200 mm wall reduces the room's face and not the outer one. The section is built from trimesh's plane cut, its loops closed with shapely and each loop kept when a point of it is inside the solid (winding number): no scipy, no boolean engine. The wall's own area and the `embedded` deduction (volume / thickness) are left as they were: the item asks for the faces, and the main area follows its own adoption policy; a face deduction skips what is already off the face, so nothing comes off twice. 2nd-level boundaries: the boundary area with inner boundaries out is the room's net face, and its gross is that over the side's net share, because finish rules start from a face's gross and take the side's openings off in proportion; this makes the rule's result equal the boundary area. Detection takes IFC4's class and the IFC2x3 convention (Name "2ndLevel", Description "2a"/"2b"); polygons from curve-bounded planes (polylines, composite curves of polylines, indexed polycurves without arcs) and poly-loop faces; anything else falls back per room with a note. None of the review samples has 2nd-level boundaries (S05/S06/S13 carry 1st-level only), so the fixture is hand-written. Cross-model per-face intersection (a structural model's column in an architectural wall) is not done: federation keeps today's `embedded` without `faces`, deducted as before. |
| DEC-246 | WP-E1 D-58 | **No staging; P51 stands (D204).** The one "owner to confirm" item still open (DEC-63) is decided against: P51 is the owner's and was restated on 2026-11-20; risky changes are exercised on the local native stack and in CI (`mvn verify` with the browser smoke, the rollback job), and operator-applied settings already go report-only first. Revisit when a firm outside the invited pilot works on boqlet or a change cannot roll back. WP-D14b stays `skipped`: D-58 closed by D204, D-59 by D205, D-56 on the operator checklist (D208). | Alternative not taken: D-58's second Compose stack, deploy on push and promote by tag (cost and operator work for one or two operators); reversible by a later item. |
| DEC-247 | WP-E1 D-59 | **On-premise is not offered for now (D205).** P09 keeps the images cloud-neutral; a supported package waits for a firm that asks and the owner's will to support it. | A package is a support promise for a team that has not yet installed its own off-host backups (D-56). Alternative not taken: build D-59's package now. |
| DEC-248 | WP-E1 D-53 | **CDE connectors wait for the inputs only the owner has (D206).** Missing: an Autodesk Platform Services app registration (client id and secret, terms accepted) and an ACC sandbox; Trimble Connect likewise. WP-D13b stays `skipped`; no E item, because nothing of D-53 can be accepted without them and a connector built against guessed responses would fix a shape before the vendor answers. | DEC-242; untested code on a sign-in path. |
| DEC-249 | WP-E1 D-41b | **GAEB and ÖNORM not at launch (D207).** Q12 stays open as the market question; GAEB is built when a DACH firm needs it for a tender and its terms for a sold product are confirmed in writing, ÖNORM A 2063 only with a licence. WP-D10b stays `skipped`. | P35 (no market's format first), rule 8, no DACH pilot firm has asked. Alternative not taken: GAEB from the public schema now, terms later. |
| DEC-250 | WP-E1 B-16 / N-32 | **The legacy OIDC/Keycloak path is removed (D209, amends D110) — E-24.** Unlike WP-B4 (DEC-121), which took the entry check's "declined" fallback because removal takes something away, E-01 decides every open decision: `auth-and-deploys.md` itself says a rollback across the native-auth migrations is not realistic, so the path protects nothing; D-51's enterprise sign-in (`identity/sso/*`) is separate code and does not use it. The harness moves to native sign-in first, as its own commit. | DEC-62's reasoning (a second auth path costs security effort) now holds without its counterweight. Alternative not taken: keep it labelled rollback only. |
| DEC-251 | WP-E1 N-84 | **bSDD lookup and name suggestions need the platform admin's permission (D210) — E-29.** The consolidation found the owner's check of bSDD's terms unenforced (any org admin can switch the lookup on); the platform switch makes the checklist step real. | Alternative not taken: rely on the checklist alone. |
| DEC-252 | WP-E1 E-01 part 1 | **Operator and owner-input rows become one checklist in `docs/operations/pilot.md` (D208).** N-18, N-19, N-30, N-78, N-79, N-85, N-88, N-101, D-56 and C-36's criterion 12 need host or GitHub access, accounts, money, a person or legal text: marked `→ operator checklist`. N-78's cause was found to be GitHub Actions billing (four pushes on 2026-11-30 never started a job), so the checklist has a billing line besides "watch CI after a push". N-27 is closed, not listed: the first deploy with the repeatable migration went out on 2026-11-27 from an image with the Flyway setting, so the step was moot; `pilot.md`'s stale text was trimmed. Defaults while a step is open: report-only CSP, lookups off, Serbian offered (unreviewed, as known-limitations says), alerts as log lines. | E-01 part 1's rule for steps only an operator can take. |
| DEC-253 | WP-E1 N-63, N-90, N-91 | **Small product calls.** Onboarding offers invitations only when the plan has a seat to fill (D211: no pending invitations on Free). `past_due` changes nothing and `cancel` waits for a real provider (D212, DEC-04); comped orgs stay "set by hand" (DEC-204). | An invitation that cannot be accepted is a dead end; rules about a provider that does not exist would be guesses. |
| DEC-254 | WP-E1 N-35, N-85 | **The favicon is drawn from the owner's logo, not waited for; the pseudo-locale leaves production — E-39.** P56 makes the owner's SVG the brand, so an icon from its mark implements a decision rather than inventing a brand; `en-XA` (a layout test) was found in the account language select for every user. Serbian stays offered without an "unreviewed" mark: the pilot is invite-only and a native review is on the checklist. | Alternative not taken: keep N-35 open for the owner; mark Serbian as machine-assisted in the UI (one more label for a temporary state). |
| DEC-255 | WP-E1 E-01 part 1 | **Decisions already settled, recorded here so none stays open.** C-14 (DEC-60) was decided in WP-C3 (DEC-140, D120). D-01 and N-71 rest on the owner's skip of WP-D1b (DEC-195): the missing input is a reference BoQ with permission (Q36). N-72 is closed by DEC-188 (no rule keys on a section family); N-74 by DEC-192 (more language seeds by pilot demand); N-91 by DEC-204; N-100 by D192 (OIDC only, one connection per org: SAML, several connections and the SCIM extras when an enterprise firm asks); N-17's variant "map `i` to RE2" is declined (E-23 drops the field instead). | Each closes with the decision that already covers it. |
| DEC-256 | WP-E1 E-01 part 2 | **How the open rows became E-02…E-44 in nine packages.** Every open row was checked against the code on 2026-12-01 (four read-only agents in parallel, by area; the main session integrated and spot-checked). Fixed by later work: N-07 (a8b1c8b6), N-52 (017e74fe), N-58 (adaa571e); N-31 closed (CI green on `a5778f5`, CodeQL removed by D157, its nightly part is N-39). Merged where rows share a cause or a fix (e.g. N-12 + N-15 + N-03 + N-06 question noise; N-11 + N-14 line keys; N-08 + N-13 + N-49 trace completeness; N-50 + N-82 structured params; N-81 + N-83 imperial). Order (DEC-74): packages that move quantities first (WP-E2, then WP-E3), then those that recapture without moving quantities (WP-E4, WP-E5), then the engine package with no baseline change (WP-E6); backend, sheet, app and tooling (WP-E7…WP-E10) need only WP-E1 and may share one exit check. Proposals corrected against the code: N-12 groups by ObjectType or class, never by stripping a tool's numbering (rule 3); N-16's glob may not contain `[`; N-38 moves `box_pairs` to `geometry.py`; N-34's shared hook no longer exists and is recreated (four copies, not two); N-05 drops the id ranges instead of updating them; N-57's precondition (a fallback for blanks) is already met; N-46's target WP-D13 was done without it. `check-blueprint.py`'s Phase E source pattern matches only two-digit N ids, so no E item cites only N-100 or N-101 (both closed in part 1). | E-01 part 2. |
| DEC-257 | WP-E2 E-02 | **A `Gross*` area: the contradiction check stays like for like (D213).** E-02 proposed comparing the derived net area with the measured sides and dropping the `+ open_area` branch. Both comparisons have the same absolute difference; comparing the stated gross with the sides plus the openings keeps the question's "the file says" figure and its percentage on the value the file states, so the branch stays. Only the adoption changes: gross = the stated value, net = gross - openings. A `Gross*` value no larger than its openings is read as before. | E-02. |
| DEC-258 | WP-E2 E-05 | **One name question for S08's metal members, not one per type (D216).** E-05's acceptance asked one question per beam type. The three types share one material name ("Metal Stud Layer"), and an answer to a name is a dictionary entry for that name, so they get one `unknown_name` question for the name (61 elements), never blocking, measured as before until answered; answering steel moves all three to steel by mass. The mechanism is data: a seed entry with `confidence` < 1, here only for members (`when` on IfcBeam, IfcColumn, IfcMember), so copper and zinc (also `metal` in the seed) are not asked. `SC15012` is aluminium by the file's own material, so nothing changes for it. | E-05. |
| DEC-280 | WP-E7 E-29 | **Org name-lookup settings stay stored but inert while the platform disallows them; only a switch-on is refused (409 not_allowed_by_platform).** | E-29. |
| DEC-281 | WP-E7 E-25 | **The owner sees a closed request (reason, date) for 30 days or until a new request; no email.** | E-25. |
| DEC-282 | WP-E7 E-26 | **Archive via `updateModelVersion.archived`; the latest version can't be archived; pickers keep the version they already hold; one query for the model list (latest by id + DISTINCT ON newest).** | E-26. |
| DEC-283 | WP-E7 E-28 | **Models in public responses are numbered 1..n by input order; `modelVersionIds` removed; an unclassified share defaults to Storey; rule labels sent only with `~rule`.** | E-28. |
| DEC-284 | WP-E7 E-27 | **Resume after reload by re-choosing the file on the version page; MD5-of-bytes against the part ETag; no browser spec (a 101 MiB reload is impractical; scenario and unit tests cover it).** | E-27. |
| DEC-285 | WP-E7 E-24 | **E-24 split: app, compose, realm and route removed now; the Java path and the harness move go to WP-E7b (N-110).** | E-24. |
| DEC-290 | WP-E8 E-33 | **The 3D view follows the search after a 300 ms pause; non-default tabs, the line detail and dialogs are dynamic chunks (D250).** The 100 ms gate is set in the perf spec; its first measurement is the WP-E8 exit check. | E-33. |
| DEC-291 | WP-E8 E-31 | **Line and element hits come from current runs only (D251):** lines by text or code (≥ 2 chars) via V53 `run_lines.search`, elements by GlobalId prefix (≥ 8, case-sensitive); element names not searched; unread runs not searchable. | E-31. |
| DEC-292 | WP-E8 E-32 | **The preview counts each selector before ownership, with the project's dictionaries (D252);** a refused selector returns `problem`, not a 400; measured parses cached (2) in the engine. | E-32. |
| DEC-293 | WP-E8 E-30 | **E-30 split (D253):** part 1 = built-in groupings server-side, edits as overrides by line key on loaded pages, quantity in cell, detail actions, manual lines; WP-E8b = moves, bulk ticks, positions, shared 3D filter, description/unit/code edits there, paged Changes and edits import (N-120). | E-30. |
| DEC-300 | WP-E9 E-34 | **The read-only Library uses `ReadOnlyRegion` (DOM-level, one by one) instead of the fieldset or a prop on every control; DEC-185's allow-list entry is removed and `axe-known.json` is empty.** The rule set's inherited-item fieldsets go too. | E-34; D260. |
| DEC-301 | WP-E9 E-34 | **Keyboard widths are a "Column widths…" dialog, not header arrow keys; the sweep emulates reduced motion, moves the pointer away and waits for finite animations (infinite ones, such as spinners, are not awaited; 10 s cap, then it scans).** "Green ten runs in a row" is for the integrator to observe. | E-34; D261. |
| DEC-302 | WP-E9 E-35 | **Validation is in the app with a minimal email shape; onboarding's create button is enabled with an empty name and says what is missing; SearchPicker shows up to 400 items in full.** The join and set-password forms were already noValidate (C-28, C-31). | E-35; D262, D263. |
| DEC-303 | WP-E9 E-36 | **Two new read endpoints (project-defaults, draft/rebase) rather than app-side copies of server logic; the seed hint names unchosen seeds without guessing the names' language; the creation pickers load lazily; the project settings bundle budget goes to 320 KiB.** "On a name question" is one hint above the name questions, not one per question. | E-36; D264–D266; C100, C101. |
| DEC-304 | WP-E9 E-38 | **Provenance is stored on the membership, with a trigger keeping a deleted team's name; the current team name shows while the team exists.** Migration V52 (renumber if taken). | E-38; D267; C102. |
| DEC-305 | WP-E9 E-39 | **The favicon mark is the "b" (the logo's first purple glyph), not the full wordmark or the animation's "o"; light and dark inside the SVG; the apple-icon is a committed PNG, not generated at runtime.** | E-39; D268. |
| DEC-306 | WP-E9 E-37 | **The two debounce copies found beyond the four listed (admin users search, plan impact) also use the hook; N-80's "members list" has no session display, so only the admin user list changed.** | E-37; D269. |
| DEC-310 | WP-E10 E-41 | **Every growing id range in CLAUDE.md and docs/README.md replaced by its series name** (decisions, C, S, F, O, FL); the old-path row "D1–D18 → BE-D1…" kept, being a historical rename, not a count | E-41. |
| DEC-311 | WP-E10 E-41 | **The uncapped line check is not added to a run's difference count** (it reads data the deep diff walks); it counts only when the deep diff finds nothing, so a run with a moved line is never clean | E-41. |
| DEC-312 | WP-E10 E-42 | **"Geometry-kernel modules" = parse, measure, geometry**; federation is fully typed | E-42. |
| DEC-313 | WP-E10 E-42 | **parse.sha256's signature annotated** (one line, type-only) instead of keeping a no-untyped-call override for worker | E-42. |
| DEC-314 | WP-E10 E-43 | **Fire-and-forget submit() became execute()**: the only change is that an unexpected failure is reported by the thread instead of kept in an unread Future; the scheduled pollers keep their futures unread with a documented suppression | E-43. |
| DEC-315 | WP-E10 E-43 | **Gate by an explicit check list, not -Werror**; a check a newer Error Prone adds prints until fixed and listed | E-43. |
| DEC-316 | WP-E10 E-44 | **Nightly ingestion budget 15 s** (about 2× the green spread 5.7–7.1 s, median of 3); the package may close before the seven nightlies, recording them when seen | E-44. |
| DEC-317 | WP-E4 E-11 | **IsExternal: doors and windows against their wall only; no element against its type, no slab check yet.** The type-against-element comparison was built and dropped after the sample compare: on S07 (and F01) six of its seven questions compared an element with the authoring tool's default type flag (curtain-wall windows, plates and members external on the element, false on the type), the element being right. The global seed has no term saying a slab is external or internal, so a slab-against-term check would never ask; it waits for such a term (N-146). Unanswered, a door's or window's own flag decides its code (the suggestion, DEC-80), not the wall's. | E-11. |
| DEC-318 | WP-E4 E-08 | **What "one cause" means in code.** An area follows the thickness question only when stated area x stated thickness is within 10 % (the default warn threshold) of the stated or the mesh volume, and never for a unit error. Untyped proxies (IfcBuildingElementProxy, IfcProxy) group by class; other classes keep grouping by name (their names are not per object, and their stored answers stay valid). The Questions tab's alike key is kind + answer control + class + type or name + differing fields; name questions are never grouped; the group answers with an explicit "Answer all N" button, not on choosing an option. The model-wide unhosted warning keeps the code `unhosted_opening` with `scope: model` (no contract change). | E-08. |
| DEC-319 | WP-E4 E-09 | **A field read only by a line key needs names only on that rule's lines.** Keying paint by `element_type` made As modelled reference it, so the first exit compare showed every unknown type name in runs without a classification turn blocking (S03 stack: the proxies "origin", "geo-reference", "house - chimney"), a regression of E-09's own making. Fixed in the package: a field an item rule reads only in its line key or description is needed for the elements on that rule's lines; read anywhere else or by a map it stays needed everywhere (A-26). Narrowing blocking to names that move a quantity is still E-13's (WP-E5). Preset versions: As modelled 1.6.0, Standard-style 0.2.0. | E-09. |
| DEC-320 | WP-E4 E-10 | **Sources without a bigger trace.** An aggregate's source is basis `parts` without listing its children (they are traced elements of their own); rooms get one new basis, `room_solid` (engine contract only; not in the HTTP API); a face-list formula names each face of the element (basis `face`, `from` its side), not only those its WHERE keeps. | E-10. |
| DEC-321 | WP-E4 entry | **Entry check in a clean worktree.** The first entry compare ran while E-09's preset edits were in the working tree and picked them up; it was stopped and rerun from a detached worktree at 10eecfdb (samples, parse cache and engine/.venv linked in, removed after): 0 differences in 34 runs. | Entry check. |
| DEC-323 | (owner's decision, 2026-12-01) | **A stopping rule for the consolidations.** From E-45 on, a consolidation packages only rows that affect correctness, security or privacy, data loss or a main flow; the rest go to known limitations or the roadmap with the reason; a consolidation that packages nothing closes the log and appends no further package. Without it each consolidation's packages log new rows and the plan never ends. The audit and QA prompts were aligned the same day: every blueprint phase (A–E and later ones), `skipped (decided)` items that are not gaps, the QA checklist in boqlet's terms (federation, revisions and approval, plans and limits), and `/fix-gaps` and `/fix-qa` moved to `.claude/commands/`. | E-45. |
| DEC-322 | (owner's request, 2026-12-01) | **A second consolidation package, WP-E11 (E-45), last in the order.** The N rows logged during Phase E (22 open: N-103…N-147) had no package; E-01 foresaw appending one when the last E package is done, and the owner asked for it now so the plan always ends in a package. Like WP-E1 it has no prerequisites and is listed last, so it is taken only when nothing before it can be; its new items are E-46 onwards in WP-E12 onwards. `check-blueprint.py`'s Phase E source pattern now accepts three-digit N ids (DEC-256 noted the two-digit limit). | E-45. |
| DEC-324 | WP-E5 E-13 | **"A quantity the name can change" = one of the name's elements feeds an item rule's line whose unit is not a count.** Elements no rule measures (unmatched, excluded, or a disabled rule's) and counted ones (doors, furniture, proxies counted by number) do not make a name block; it is asked with `params.unmeasured` and its answer still acts (DEC-32). A classification map reading the field still makes a measured element's name block: a wrong code on a measured line is a wrong BoQ (QS-002 stays declined). **Build-ups:** S10's composites carry no layers in the file (Synchro dropped every IfcMaterial, A-33), so "measures its layers" cannot hold there; `build_up` (global seed 0.6.0) is a material term that answers such a name: the element is measured whole under it, and an element with a layer set keeps its own layers (the answer is to the `material` name, not to its layers). Not offered as a candidate from IFC data (the name's words decide), found by its label and aliases in every seed language. | E-13; D279. |
| DEC-325 | (owner's decision, 2026-12-01) | **One exit check for the rest of Phase E (amends DEC-196 rule 5).** WP-E5, WP-E6, WP-E8b, WP-E7b and WP-E10b share one full exit check at the end (compare-baseline full on both layers after `local:up`, `mvn verify` with the CI variables, `npm run test`, `build:app`, `bundle:check`, one recapture, `verify-quantities --strict`), although several recapture the baseline. Attribution (DEC-74) is kept per item instead: every engine item runs `compare-baseline --only <its samples>` (parse cache) and records its differences in the PROGRESS log before the next item; Java items run their test classes; WP-E10b's "0 differences" is proved by an engine-layer compare from its own worktree against the baseline it started from. A difference the end check finds that no item's run explains is a regression. | The owner's request: keep the quality, drop the repeated hour-long checks. |
| DEC-326 | WP-E5 E-14 | **Term words in the rule set's language, not the project's.** E-14 said "the project's locale, falling back to `label`". A description is written in its rule set's language (`meta.locale`; every shipped rule set is `en`), so a term in the project's language inside an English template would mix two languages in one line; the engine takes the rule set's `meta.locale`, a classification item text its code list's `locale` (else the rule set's), else `label`. No new job input and no Java change. A firm that writes its rule set in German gets German words by setting `meta.locale`. The labels (de, fr, nl, sr for all 81 terms) are the session's own everyday trade words (rule 8), written by a subagent and spot-checked; the global seed's other `locales` (es, it, hr, bs) have no language seed and are not required. | E-14; D280. |
| DEC-327 | WP-E5 E-15 | **A calculation is said by its measured inputs, not by step sentences; four codes and the quantity logs first.** E-15 asked for structured params "as steps have". The element's inputs (C-10's `TraceInput`, already rendered in words and the firm's format by the line detail) say what a calculation used; the rule's formula is in "How it is calculated". So `log.quantity.element` and `log.derived.source` carry `inputs`, `log.measure.adopted` carries `ifcClass`, `material` {raw, term} and `inputs`, and a trace element carries `noteCode` (`calculated`, `user_value`, `default_value`, `waiting`, `missing`) and `noteValue`; the app passes an input-describer to the log's renderer (`MessageHelpers`). The four fallback codes and the `federation_hole` warning carry their texts' values (an invariant's numbers, the hole's class, model and owners, the duplicate question's params, the rooms' names). Left English, listed in known-limitations: the measure notes of rooms, aggregates, formwork faces and building measures, the rule-set problem text, a count's calculation. | E-15; D281. |
| DEC-328 | WP-E5 E-16 | **Guarded clauses, not a thickness; "" from an expression is deliberate.** The expression language has no number-to-text function, so a clause like ", 100 mm thick" can only be a plain blank, which warns when missing; the descriptions already carry the thickness. The texts add what the descriptions do not: load-bearing or not (only when `LoadBearing` is stated: `IF(load_bearing = true, ..., IF(load_bearing = false, ..., ""))`) and the fire resistance (`fire_rating`), on ACME D.01, D.02, E.01, E.02, G.01 and demo-trades 02, 03, 04 (ACME 2026.3, demo-trades 0.3.0). `templates.render`: an `{expr: ...}` blank that returns "" renders nothing and raises no `item_text_blank` (BR-11 amended); a plain field or an expression returning nothing (None) still shows the blank and warns. An item text reads the line's first element (as before), so a line whose elements disagree on LoadBearing reads the first's. | E-16; D282. |
| DEC-329 | WP-E5 E-17 | **The elevation, not an order number; sections and menus, not line order.** `location.elevation` is the storey's own elevation (the lowest a storey of that name has: a federation's aligned storeys share a name, D-52), absent when the storey states none or the line is on several (`storeys` is listed bottom to top instead). An order number would differ between runs of different models; an elevation is the model's own fact. The Excel, PDF and CSV sections (`_Group.order`), the sheet's groups and Storey filter menu, and the server's `~storey` groups (`RunReads.builtInGroups`) sort by it, storeys without one after in natural order. The line order inside a section and the position numbers are unchanged (they follow the primary classification, then the rule set; reordering every BoQ's lines by storey is not what E-17 asks). | E-17; D283. |
| DEC-330 | WP-E10b E-42b | **No stub files; exact untyped calls listed; Optional invariants named per line.** ifcopenshell 0.9 and trimesh 4 ship `py.typed`, so their `ignore_missing_imports` entries were dropped and no `engine/stubs` written (stubs would replace the libraries' own types); `untyped_calls_exclude` names six exact functions (ifcopenshell's `entity_instance.is_a`, `geom.main.settings`, `geom.main.iterator.get`; trimesh's `intersections.mesh_plane`, `grouping.group_rows`, `exchange.gltf.export_glb`), not packages; a value Optional but set on every path that reads it gets `# type: ignore[code]  # <the invariant>` (25 in all), never `assert` (runtime change) or `Any`; four reused locals renamed or declared once with their union; explicit `-> Any` where numpy or a raw IFC attribute is untyped. Two latent edge cases logged, not fixed (N-148). Written in a parallel worktree (DEC-325), its 0 differences proved by a full engine-layer compare from that worktree. | E-42b; D284. |
| DEC-331 | WP-E6 E-18 | **A preference is an answer the settings give: applied through the answers lookup, not asked.** `pipeline._Answers.get` returns the firm's `contradictionPreferences` answer for a `contradiction:{thickness\|volume\|area\|length}:...` id no decision answers (a question id beats quantity + class beats quantity), remembers it in `preferred`, and membership (`in`) stays the project's decisions, so the question is dropped like an answered one, the trace decision carries `source: "settings"` (types, codegen, api:gen) and `log.decision.preference_applied` says so (en, sr; the line detail reads "Per the firm's resolution settings"). Not counted in `answeredQuestionIds` or `decisionsApplied` (no one answered). Only geometry/reported answers on the four numeric quantities (material and IsExternal contradictions are code questions, not numbers). The "proposal can write it" part and a form are not built (N-149): the slot is edited in the resolution editor's JSON tab. Found on the way: `measure` and `federation` replaced an empty answers object with `{}` (`answers or {}`), which would have dropped the preferences of a project with no decisions; now `is not None`. | E-18; D285. |
| DEC-332 | WP-E6 E-21 | **The list's order travels on the line: each code path step carries its `order`.** With `CodeList.order: "list"`, `classify` writes each path step's index in the list, so every consumer sorts without the code list: the engine's `sort_key` (hence position numbers), `export_xlsx` / `export_formats` sections (`_Group.order`, shared with E-17's storeys), the sheet's groups and top-group menu (`model.ts`), and the server-grouped view (`RunReads.groups`: `min(list_order)` then the path, so a list without order keeps today's order, unclassified first). The import does not set "As listed" on its own (DEC-220: it reports the order); the About panel has the choice. `Code.unit` is a Select of the registry's units in the code table; it is information on the item, never a measuring unit (rule 6). | E-21; D286. |
| DEC-333 | WP-E6 E-20 | **The grid's pairs, then the sweep's own x test; the default stays every CPU.** `box_pairs`, `sweep_pairs` and `PAD` moved from federation.py to geometry.py (federation imports them; parse must not import federation). Parse sorts its candidates by min x as before and takes `geometry.box_pairs` over their mesh bounds (padded 5 mm, all three axes), then keeps the sweep's test (B's min x below A's max x less 0.1 mm), so the pairs intersected are a subset of the sweep's that contains every pair with a shared volume, in the same order: intersections and checks are unchanged (Duplex test; compare-baseline). `BOQLET_KERNEL_THREADS` (worker setting): unset keeps `cpu_count()`, the measured numbers are in nfr.md; the default is not lowered, because the pilot's worker runs one parse at a time and B-22's memory limit already fails a parse cleanly. | E-20; D287. |
| DEC-334 | WP-E6 E-19, E-23 | **Ranges in the check, not the schema; a stored `flags` is dropped on edit; the key-order bug fixed inside E-23.** E-19's federation ranges (`storeyTolerance` ≥ 0, `duplicateOverlap` in (0, 1], 0 refused because `ratio >= 0` would make every pair of one class a duplicate) live in `presets.check`, so an already stored preset outside them still runs and only new drafts are refused; several `rest` disciplines are not refused (the engine accepts them). The scenario sits in `library.test.ts` on its own org (no model or run needed). E-23: editing a regex entry drops a stored `flags` (ignored, unknown to the editor). The resolver took an entry's match method from the first key of `match`, and PostgreSQL's jsonb orders `flags` before `regex`, so a stored regex entry with `flags` never matched: fixed (`names.match_method`), because E-23's acceptance ("a dictionary with `flags` still loads and runs") fails without it; pilot dictionaries with `flags` now match names they silently missed. Written in a parallel worktree (DEC-325). | E-19, E-23; D288. |
| DEC-335 | WP-E6 E-22 | **The PDF follows its profile's workbook; Noto Sans for Latin, Greek and Cyrillic only.** Pages are the workbook's: issue gets the Calculation only when it is asked for (DEC-40), working always (the working workbook has it), so the Exports tab offers "with the calculation" for the PDF too (the backend already passed it; file name `_issue-calculation`). The Calculation lists the lines the Excel's sheet lists (excluded ones included): kept alike, a fix belongs to both. Noto Sans (OFL, a licence for fonts, not standard content, rule 8) covers Latin, Greek and Cyrillic; CJK, Arabic, Hebrew, Indic and Georgian still print as boxes (known limitation: a font per script would grow the image by megabytes). No pypdf: the test reads text through ToUnicode itself. Not made byte-deterministic (nothing depends on it). Written in a parallel worktree (DEC-325). | E-22; D289. |
| DEC-336 | WP-E7b E-24b | **The harness move first, then the removal; the queue stopped, not dropped.** The harness move is its own commit (73ca51a7), then the removal (6257c8aa). `provider_session_revocations` is stopped (V57 drops its trigger and function and empties it), not dropped, because a rollback to the previous release still prunes it (TF-186); a later release drops it (N-153). `IdentityFilter` goes whole (all of it was the bearer path). `POST /sessions` stays in the contract answering the native session (its stale 409 is N-152); `BOQLET_NATIVE_AUTH` stays (N-151). Proved by `mvn verify` with the native CI variables at the shared exit check (DEC-325): every `NativeWorkerTest` scenario now signs in natively. Alternatives not taken: dropping the table now (breaks rollback), removing the native flag in the same package (scope). | E-24b; D290. |
| DEC-337 | WP-E11 E-45 | **The second consolidation under the stopping rule (DEC-323): two rows packaged, the rest closed with a reason.** Part 1: no row was `open (owner)`, no E package is blocked; WP-E8b's leftovers are judged when it reports. Part 2: the 30 open rows (N-103…N-156) were checked against the code (a read-only agent, spot-checked): N-149 (an answer the firm's settings gave cannot be changed in the product: a lost decision, a main flow) → E-46; N-147 (the save gate's race: a main flow's gate) → E-47; both in WP-E12 (no numbers, no baseline). N-132, N-140, N-150, N-156 fixed directly (docs, a text, a Windows-only memory read). N-154 → the operator checklist. Ten rows → known limitations (no wrong number: a fallback is traceable, a model defect is flagged, a switch is inert, an aid is approximate, or a measurement is pending): N-103, 104, 105, 111, 113, 114, 121, 123, 145, 146. Fourteen → roadmap (performance at scale, tooling, typing, test debt, unreachable edge cases, cleanups after E-24b): N-112, 122, 130, 131, 133, 134, 141, 142, 143, 148, 151, 152, 153, 155. Alternatives not taken: packaging N-146 (needs seed terms nobody asked for, DEC-317) and N-152 (contract text only). | E-45; D291. |
| DEC-338 | WP-E12 E-46 | **The question is listed again, built in the pipeline, not a second list.** Measure never builds a question a preference answers, so `pipeline.settings_answered` builds one per preferred id from the id (quantity, class, type), the elements whose measured `decisions` name it and the contradiction's two choices; it is in `questions` with `code: question.settings_answered`, `blocking: false`, `suggestion` = `settingsAnswer` = the firm's answer. The existing answer dialog then posts a project decision, which wins on the next run (the question leaves; the trace's source becomes the decision). Not a separate `settingsAnswered` result field (E-46's sketch): one list keeps every question path (affected lines, models, the dialog) working. The app's counts treat it as answered; Java's run `stats.questions` leaves it out (blocking was never counted). Contract C104 (`QuestionWithDecision.settingsAnswer`). | E-46; D292. |
| DEC-339 | WP-E8b E-30b | **Done in full, by line key; the run's state where the database has nothing newer.** `/lines` `source` follows the sheet's `shownSource` (measured and derived leave out lines to confirm, flagged includes them; the sheet scenario's expectation updated); the Edited / Excluded filters and positions are the run's; IFC class, type and "only these lines" are named as not applied above 20,000 lines rather than ignored (rule 5); bulk edits go 20,000 keys per request (not atomic across requests); `listDiffLines`' `minDeltaPct` now hides exactly what the app's `passes` hides (an edited line whose engine value moved less than the threshold was kept before); the Changes tab pages on the sheet's own 20,000 threshold. Contract changes renumbered C105–C107 at integration (main had taken C103, C104). Written in a parallel worktree (DEC-325). | E-30b; D293. |
| DEC-340 | Phase E end check (CI) | **The Duplex BoQ prints on three landscape pages, not two.** CI's LibreOffice job (not run locally: no soffice on the review machine) found the Duplex BoQ on 3 pages after E-16's longer item texts. The test keeps what C-21/C-23 asked (fit to width, landscape, the header row on every page) and allows up to 3 pages; shortening the example texts to save a page would undo E-16. The Duplex doors' FireRating is Revit's placeholder "Fire Rating", so their text reads "fire resistance Fire Rating" (N-157). | E-16; C-23. |
| DEC-341 | `/fix-gaps all` (owner, 2026-12-02) | **Gaps that change the baseline share one push batch.** Each such gap still runs in lane 1 one after another (they recapture the same files), runs its own `compare-baseline` runs and captures only its own intended differences, and says in its Resolution which runs moved and why; the shared batch then reruns the full engine and stack compare on the combined state (0 differences against the last capture) before its single push. G-013 goes out with batch 3 under this rule. | Each baseline gap otherwise waited a full CI cycle (≈ 50 min) for its own push; attribution stays per gap because each capture and Resolution names its own differences. Narrows DEC-74's "one item per recapture" for push batching only. |
| DEC-352 | `/fix-gaps` G-033, B-23 | **B-23's vectorised hull and per-type property-read cache are declined: together they are under 1 % of S06's parse CPU.** Measured 2026-12-03 on the review machine (12 CPUs): S06's parse takes 481 CPU s (77 s wall) at the default kernel threads; `_hull2d` 968 calls in 1.73 s, `pset_dict` 9,702 calls over 6,438 distinct sets in 2.10 s, both on the main thread while the kernel's threads work (DEC-124), so neither would shorten the parse. A cache saves only the repeat reads (≈ 0.7 s). A vectorised hull needs scipy (not in the pinned engine, G-051) or shapely's GEOS hull, whose exact predicates keep near-collinear points the float chain drops and can flip an oriented box's axis on a rectangle's equal-area edges: a baseline difference for no measurable gain. The billed CPU is the kernel's thread count (1 thread 152 CPU s / 157 s; 4: 369 / 82; 12: 481–533 / 77–87): G-106. | The measurements are in GAPS.md's G-033 Resolution; closes B-23's remaining CPU items with DEC-124. Revisit if a profile shows Python post-processing above a few per cent of a parse's CPU. |
| DEC-353 | `/fix-gaps` G-005, E-33 | **The search gate (E-33's 100 ms) counts the key presses, up to the 300 ms pause after which the 3D view follows the search; the 3D view's one repaint after the pause is gated as a viewer frame, at D-55's 250 ms; `nfr.md` keeps 100 ms as the typing target.** Profiled 2026-12-04 in the harness (production build, Chrome traces and CPU profiles, the CPU throttled 1-3x; GitHub's runner is about 2x): every long task the nightly's "longest task while typing" caught here was that repaint, not a key: the frame that first ghosted the model built the ghost pass's program and pipeline (about 15-25 ms of script and 45 ms in the GPU process with software WebGL, the main thread waiting in Commit): 91-108 ms unthrottled here, 194-219 ms on the runners. The fix removes both costs (the viewer draws the empty ghost pass once when idle after a model is in; the sheet filters in a deferred render), and keeping one number for two things would hide which of them slipped: without a GPU any frame of the 3D view is software rasterising (about 33 ms here) that no change in the app removes, and it is a viewer frame by nature (D-55's recolour budget), so it is measured and gated as one. The spec now waits for the model to be loaded and warmed before typing (its load is not the typing's). | E-33, G-005. |
| DEC-354 | `/fix-gaps` G-104, E-06 | **The building values leave out what the dictionary names site, foundation or roof void (D302), and S07's remaining difference stays named, not guessed.** Pads, piles and pile caps are dictionary terms (`building_pad`, `pile`, `pile_cap`) with seed entries on slabs' type names; where the type name says nothing (Revit's "600mm Diameter") the building values read the family name through the same entries, without changing the element's `element_type` (so no line, code or question moves). Retaining walls already had a term (`wall.retaining`); roof voids get `space.roof_void` with an entry for a space named only "Roof": in S05, S06 and S09 that space is no floor area (S09 a void under the roof, the Duplex a space over its flat roof), and the seed resolving it removes their non-blocking name question. A slab of an IfcRoof is a roof by its parent, and a curtain wall without its own body is read from its parts (no names). Not fixed by a heuristic: S07's lower terrace slab ("Floor:Insitu Concrete 225mm", 0.6 m below Level 1, outside the house, not external): a slab-below-its-storey rule needs a storey frame exporters do not keep the same, and with the walls open at Level 1 nothing else says it is outside; it stays a KNOWN verify-quantities row. G-029's Level 2 hand value (the slabs, "the walls do not close") was wrong: the five walls touch at their corners and their STEP points enclose 127.47 m2, the engine's value. | E-06, G-029, G-104; the hand table in engine.md "Building floor areas against hand outlines". |
| DEC-355 | `/fix-gaps` G-105, E-46 | **A question the firm's settings answered and the project then answered is the project's question in the API, not only in the app.** `GET /runs/{id}/questions` is what every client reads about a run (the app's Questions tab and counts, `stats.questions` uses the same `settingsAnswer` rule, any integration): `settingsAnswer` says "this run used the firm's answer", which is false for a run that applied the project's decision, so the API must not send it; re-grouping in the app's `splitByEffect` would leave the API's statement wrong for every other client. Only `Decisions.questions` re-adds a stored question (the engine emits only the ids it answered, TF-137), so the change is there (`Decisions.forProject`): the stored question with `settingsAnswer` is listed without it, under a new message code `question.settings_for_project` ("your firm's resolution settings use the {quantity} {answer}. Which should this project use?") with the same id (rule 9), params, choices and suggestion (the firm's answer: what applies again if the decision is cleared). Not the contradiction's own code: its params (the stated and measured values, the range) are not in the stored question and the API computes nothing. Not a param on `question.settings_answered`: a client reading the code would still take it for the firm's answer. The decision's own stored question (Decisions page, CSV, `questionCode`) stays as it was asked, like every other decision's; the run where the project answers still lists the settings row with its pending decision until regenerated. | G-105, DEC-338; contract C111. |
| DEC-356 | `/fix-gaps` G-107, E-44 | **A run's element links are keyed to their run, not to each line; the nightly gates the slowest ingestion and makes the stall's trigger happen in every run.** Cause, reproduced on the native harness with `auto_explain`: an autovacuum of `run_lines` that lands while a run's links are written (its lines written, not committed) leaves statistics without the run; the per-row check of the foreign key `run_line_elements(run_id, line_key) → run_lines` was then planned on the smaller `(run_id, sort_index)` index with `line_key` as a filter, reading the whole run for each of 33,900 links (95 s of 106 s; 0.9 s → over 120 s in a two-session psql replay); the same key's cascade made a 50,000-line delete take 7.5 min (a stale per-connection plan). Not chosen: `plan_cache_mode = force_custom_plan` (still a plan per link, and the stale statistics still mislead it), an `ANALYZE` inside the indexing transaction (cannot see the uncommitted rows, and holds a lock that would serialise ingestions), dropping the `(run_id, sort_index)` uniqueness (the sheet's order reads need it). Keyed to `runs(id)` (V58): the links are written from the same lines in the same transaction, and every delete of a run's lines (Maintenance's pruning; the harness) now deletes its links, so no link outlives its run, and deleting a run deletes its links in one statement. RunIndex clears a run's links before writing them, for links an older image left after pruning during a rollback. The test runs `VACUUM ANALYZE run_lines` as the links' COPY starts in each run (the worst case, deterministic, instead of one night in several) and gates the slowest run at `BOQLET_INGEST_MAX_MS` (twice the budget; the nightly 30 s: a stall is about 100 s, the runners' spread 5.5–8.1 s) besides the median. |
| DEC-357 | `/fix-gaps` G-052, E-30b | **The reads over a whole run read two stored, generated columns of each line (V59): `head`, the line without its trace (`STORAGE MAIN`), and `find`, a search's lowercased text used as a quick test before the exact one; and a page of `/lines` reads its rows one position at a time (`LATERAL … LIMIT 1`).** Chosen over a per-run summary table filled by `RunIndex` and over one column per field: generated columns have one definition, in SQL; rows indexed before the migration get them, an earlier image's COPY (which names its columns) still fills them after a rollback, and there is no second per-line table to delete or key (G-107's lesson). The head keeps every field the filters, sections, groups and position numbers read (the code paths are per classification, so not fixed columns), so their SQL changed only in the column it reads and every result is the same (`LineFilterTest`, `GroupSubtotalTest`); it is 0.8 KB against the line's 4.6 KB, and `STORAGE MAIN` keeps it in the row uncompressed (by default PostgreSQL compressed it in 84 % of rows). `find` holds the codes in their JSON text, so it is a superset only for a query without `"`, `\` or control characters (`RunReads.findable`); any other query reads the head alone. The page: with the statistics not yet knowing a new run, the planner put the whole run on the outer side of the join and read it once per line of the page (3.2 s for 500 lines of 50,000); a LATERAL subquery with a LIMIT is not flattened into a join, so each position is one index lookup whatever the statistics. Costs: the migration rewrites `run_lines` once (8–32 s per 50,000 lines on the loaded review machine); 0.8 KB more per indexed line; at ingestion the generated expressions measured within the noise of parsing the lines (SQL, 50,000 lines: 17.2 s without, 17.3 s with). | E-30b. |
| DEC-358 | `/fix-gaps` G-053, E-30b | **The nightly's empty No. was the spec's line, not the product's; the change report keeps its code and its 2 s budget; the harness's inflated run says its own size.** The line `perf.spec.ts` checked was the first `sheet-line` on the page, which with a manual line pending (the E-30 test before saves one) is that line, listed on top with no position number until the next run places it (by design, F06/E-30); every line of an opened group carries its number (the server numbers by sort index, independent of the page's filter). So the spec, not the product, changes: it adds its own pending manual line (so the case is tested whether or not E-30 ran in its worker), checks that line has no number, and edits a line of the opened group. `/_test/runs/{id}/inflate` now writes `stats.lines` (the run and its stored result), as a real run of that size has it: with the Duplex's 76 the BoQ header counted pending edits from every line (`/lines?limit=20000` three times, 9.7 + 7.7 + 4.3 s at 50,000 in the harness) beside the tick and search being measured. The change report's first lines were profiled at 50,000 lines (harness, production build): a fixed chain (the page's boot about 0.55 s, then session, project, BoQ and revisions, compare, the report's first page, each request 0.02-0.21 s) whose length does not grow with the run; the nightly before G-052 already had 1,660 ms at 25,000. Neither a cut nor a runner budget is warranted on that evidence (the gap's two options): the 2 s budget stays, and the nightly at 50,000 decides; a red there becomes a gap for the BoQ page's request chain (the compare starts only after the BoQ and its revisions are read). |
| DEC-359 | `/fix-gaps` G-057, E-30 | **A pending manual line has its own detail, and the line detail keeps its 404.** The gap offered two fixes (give the panel the pending line, or let `useLine` handle its 404 in the panel); both are taken, for different cases. A manual line saved since the run (just saved, or picked from the list on top) is shown by `PendingLineDetail` (its description, the "placed when the BoQ is generated again" note, its actions), the small sheet's pending detail made shared, so the run is never asked for a line it can't have: the person sees the line as pending, not an error. Any other line the run doesn't have (a `?line=` link to a key of another run, a pending line selected before the manual lines load) is the panel's error, inline with Try again: `useLine` sets `throwOnError: false`, because a side panel's read is part of the page and must not replace the BoQ page with "Not found" (the global 404 rule stays for reads that are the page). |
| DEC-370 | `/fix-gaps` G-054, B-08 | **CI's native suites run as parallel legs, the long two sharded by their tools; no docs-only path filter.** The `api` job is a matrix: `core` (`mvn verify` with the resilience switch), the scenarios in two Vitest shards, the browser smoke in two Playwright shards, each its own runner and database, each setting only its own switch; split by switch alone, the browser leg would still be about 40 min. Shards, not `BOQLET_SCENARIO_FILTER` lists, because a list must be kept in step with the files and a new file left off it would silently not run. A path filter that skips the legs for a push touching only `docs/` is declined: every push to `main` deploys (P51), the deploy's `needs:` would have to treat a skipped job as passed, and a mislabelled path (a doc the app or a test reads, such as `docs/review/baseline/`) would ship untested; the batches' docs-only pushes cost runner minutes, not correctness. | GAPS.md G-054 Resolution has the test mapping. Revisit the filter if docs-only pushes come to dominate the runner minutes, with an allow-list of paths no build or test reads. |
| DEC-371 | `/fix-gaps` G-108 (owner, 2026-12-04) | **Lane 2 may run the native harness, on its own ports.** The harness was lane 1's bottleneck: every gap that needs the browser smoke, a shared scenario or a `--repeat-each` acceptance run waited for lane 1. With G-108 the harness's app port is `BOQLET_JAVA_APP` (default 3100) and every other port is free-chosen, the build folder and logs are in the checkout, so a harness in lane 2's worktree on `http://localhost:3300` shares nothing with lane 1's. **Conditions:** distinct app ports (lane 1 keeps 3100, lane 2 uses 3300); lane 1's timing and perf work (the `@perf` specs, API perf, wall-clock acceptance numbers) is not measured while a lane-2 harness runs, since both load one machine; lane 2 still never rebuilds the local stack (`local:up`, `dev:app`, `local:demo`) or restarts Docker. | GAPS.md G-108; `.claude/commands/fix-gaps.md` (lanes). Revisit if the machine can't hold two harnesses (about 4 GB each). |
| DEC-380 | `/fix-gaps` G-120 (CI 47349513463) | **The D-45 cancel test holds the parse in the child itself; the worker keeps no test hook.** DEC-227's hook (`IFC_BOQ_TEST_PARSE_DELAY_S`, read in `worker._parse`) reached the child only where the child copies the parent's environment at start (spawn, Windows) or the test itself started the fork server; in the suite on Linux the fork server is started earlier, with the environment of that moment, so the parse ran unheld and the test raced a 3 s timer against the Duplex parse, which 4-vCPU runners win. Passing the hold in the envelope would put a test switch in the job contract the API sends; restarting the fork server per test needs `multiprocessing`'s private API. Instead the test runs the isolated job with a child-side target of its own (imported by name in the child under every start method) that replaces `parse_file` with a 60 s hold and reports a stage first, and cancels when that stage arrives, so the hold is certain and no timer races it. Production isn't affected: the worker never changes its environment after start. |
| DEC-381 | `/fix-gaps` G-058 (nightly 47415666574) | **A line detail's log reads take a shape whose index use doesn't depend on the statistics; indexing doesn't `ANALYZE`.** The element log reads the line's links on `run_line_elements_by_line`, then each element's measure entries on `run_log_measure_by_guid` (`CROSS JOIN LATERAL … OFFSET 0`, deduplicated with `DISTINCT ON`), and the line's own log is read unordered on `run_log_by_line` and sorted in Java (`PublicShares` too). The alternative the gap offered, `ANALYZE` of the run tables at the end of every indexing, adds a sampled scan of tables of millions of rows to every run (inside its transaction, or after the commit, leaving the same window), and races autovacuum and other runs' indexings as G-107's vacuum did; the query shape holds on any statistics, as V59's page read did for G-052. |
| DEC-382 | `/fix-gaps` G-059 (nightly 47415666574) | **Indexing keeps its one transaction and writes less per row: the element links lose their foreign key to a delete trigger on `runs`, a line's JSON and view are compressed with lz4, and each table is one streamed COPY; the nightly indexes Duplex-shaped lines.** Measured first where the 50,000-line Duplex run's 32 s went (the run's own lines in a Testcontainers harness: run_lines 22.0 s, links 9.8 s; database CPU per COPY variant from `/proc/<pid>/stat`, repeated, since wall clocks on the shared machine swung 2x): the links' foreign key to `runs` (V58) is a query per link, 9 of the links' 12 s of CPU; pglz of the 480 MB of line JSON and view about 3 of 13.4 s; and `PostgresCopy` sent a separate COPY per megabyte and waited for each, so the API's own work (views 2.6 s, the JSON text and quoting about 2 s) ran in series with the database's. V60 replaces the key by an `AFTER DELETE` trigger on `runs` (the key's one job was the cascade: `ensure` writes links only under the run's row lock, `Maintenance` deletes pruned runs' links itself) and sets lz4 on `line` and `view` (new rows; no rewrite); `PostgresCopy` streams one COPY per table. Result: 31.9 → 19.4 s (links 9.8 → 3.4 s, run_lines 22.0 → 15.9 s), V60 alone 24.6 s; the database backend is then busy for the whole indexing (20.1 s of CPU in 20.4 s), and rendering the views in parallel beforehand changed nothing (15.4 s). Not chosen: writing a run's lines over several connections, the only way to 10 s with this data, because each would commit on its own (rows visible to the org search and pruning before the run is indexed, partial rows after a failure, a lock-free reader seeing half a run); dropping the view (TF-179's page reads) or the generated `head`/`find`/`search` (G-052's reads; changing their expressions rewrites the table); server settings (`wal_compression`, unlogged tables). The target for real lines is D311; storing and sending each trace once is G-060. |
| DEC-391 | `/fix-gaps` G-060 | **Each run line's trace is stored once (the line's JSON); beside it a `summary` column (V61) holds the line as a `/lines` page sends it, and the view (V18) is no longer written. No contract change, no rewrite.** G-060 read the page as sending the view, trace included; it doesn't: since B-18 a page sends each trace summarised (formula, source line, each element's guid, quantity and model), built in SQL from the line's whole JSON on every read, and only `include=trace` (no reader in the app; `compare_baseline`, API clients) sent the view. So the view cost about half of the bytes an indexing writes for nothing the app reads, and every page decompressed each line's 4.8 KB to send 1.4 KB. The summary is rendered at indexing with the same mapper and placeholder as the view (TF-179) and is byte for byte the page the SQL summary gave (`RunLineStorageTest`; the harness compares a page of a run without summaries). `include=trace` writes the line read from its JSON, as it did for a line without a view. Old rows: a run indexed by an earlier image keeps its view and has no summary; its page is summarised from the line as before and `include=trace` sends its view: a read-time fallback rather than a migration, because filling the summaries would rewrite every stored line (the TOAST of `line` and the generated columns stay, but each row is written again) on deploy, for runs that read correctly as they are and leave the index when pruned or indexed again. A new column, not the view's: an earlier image (a rollback) reads `view` for `include=trace` and would send summaries as whole traces; with `summary` beside it, each image reads what it understands. Not chosen: trimming the page's summary further (element `quantity` or the per-element `model`): the contract promises both, the line schema requires an element's `quantity` (packages/types), the app's filters and viewer read `model`, and the API gzips the page (a repeated model id costs almost nothing on the wire); storing the trace apart from the line (every reader of `line`: detail, exports, diffs, shares, pricing, the edits import, would move). |
| DEC-372 | `/fix-gaps` G-006, D-55 | **Picking draws only the elements whose box the cursor's ray crosses; the 200k viewer's recolour and orbit frames without a GPU are a gap of their own (G-109).** The id-buffer pick (D196) drew every batch into the 1x1 target: without a GPU a full software vertex pass the main thread waits for (183–401 ms here, 422–907 ms on the runners at 200k). A box test per element (a few ms at 200k) and a copy of the few elements it finds keep the id buffer's exactness (section box, solid then ghosted, the triangles themselves) at 5–20 ms. Not chosen: an asynchronous read-back (PBO and fence) still does the full pass and makes the pick a frame late; an id buffer cached per camera pose is a full-size pass after every move; a CPU ray-triangle pick would repeat the section box and state rules outside the shaders. Recolour and orbit: measured 1.5–3.4 s a frame from software rasterising (4x MSAA and the outlines), a rendering budget the pick fix can't move; split so G-006 closes on what it named (the pick's time and miss) and G-109 carries the frames with its own figures. |
| DEC-373 | `/fix-gaps` G-109, D-55 | **Without a GPU the viewer draws each frame off screen and shows it once the browser has drawn it; there it also draws without multisampling and leaves the outlines out while the camera moves. With a GPU nothing changes.** Measured (a bench of `SceneView` with the spec's 200k boxes, software WebGL): `renderer.render` returns in 1–49 ms, yet the task lasts 1.2–3.1 s: at the frame's end the browser reads the canvas back for its software compositor and waits for the rasteriser. Making the frame cheaper does not reach 250 ms on the runners: no MSAA and no outlines 0.25–0.39 s here (the runners were 2–4x slower than this machine on the pick), half the pixel ratio 0.20–0.24 s (vertex-bound), back-face culling no gain. Drawn into a render target, fenced, the fence asked once an animation frame and the frame copied to the canvas when it signals: medians of 0 ms (no task over 50 ms) while recolouring or orbiting in three harness runs, the longest single task 169 ms, against 1.6–2.8 s drawn straight to the canvas in turns in the same run. A click made while a frame is being drawn is picked once it is shown: its read-back would wait for the rasteriser (that wait put the pick at 189–412 ms in the first turns; deferred, the pick takes 20–22 ms after waiting 151–331 ms, the page free meanwhile). Software is told by the unmasked renderer name (SwiftShader, llvmpipe, Basic Render Driver; `webgl.ts` `softwareWebGL`) or a context refused for a major performance caveat. Not chosen: lower quality while interacting with frames still drawn straight to the canvas, put back once idle (the frame that puts it back holds the page 2–3 s); three.js in a worker on an `OffscreenCanvas` (picking, controls and the state texture move with it, a much larger change); a runner-only budget (the page would still be held for seconds). The cost, without a GPU only: a frame shows 0.2–0.7 s after it is asked for here (1.4–1.9 s drawn straight to the canvas, which also held the page that long); jagged edges without MSAA; the translucent outlines blend in linear light in the sRGB target (up to 25/255 on outline pixels; faces within 1/255). | GAPS.md G-109 Resolution has the runs. Revisit if browsers give a software canvas without a synchronous read-back, or the viewer moves to a worker. |
| DEC-374 | `/fix-gaps` G-106, B-23, E-20 | **Amends DEC-333: the kernel's default threads are the process's usable CPUs (a container's quota), and the pilot's queue workers set 1 (D310).** Measured one more round set (rounds 6–7) within a 45-minute box on top of the previous agent's rounds 1–2, every parse in a fresh `--cpus 2 --memory 4g` container of the engine image: under the quota 1 thread used the fewest CPU seconds in all 8 sample-and-round pairs and the least memory, and its wall time was no worse in 3 of 4 rounds (round 1, the most loaded, 40 % slower). The machine was never quiet (lane 1 ran the native harness and builds throughout, and this lane's own scenario runs overlapped rounds 6–7), so wall times range 2–4x; CPU seconds were read before wall time, as they favour 1 thread in every pair. Why more threads burn CPU without speed under a quota (the cgroup throttled 130–1,060 s a parse) is not investigated: the kernel is a dependency. Kept the quota as the code's default rather than 1, because without a quota 4 threads parse S06 in 23 s against 84 s. A timing on a quiet Linux host with the same quota would firm the numbers up; no job exists for it and the pilot setting is an operator variable, so it is noted, not a gap. The engine layer of `compare-baseline`: at `BOQLET_KERNEL_THREADS=2` 34 runs (the previous agent's), at `=1` the 14 `-default` runs, 0 differences each. | DEC-333; D287; nfr.md. |
| DEC-375 | `/fix-gaps` G-056 | **The queue worker fails a job whose process exits without a result, by watching the process, not only the pipe; the parent's `send` is still closed right after the start.** G-056's planned fix kept `send` open until the child signalled it was running, on the reading that closing it early made the child's duplication fail. CPython's Windows `reduce_pipe_connection` duplicates the handle into the parent itself at pickling time (`DupHandle`, pid = the parent) and the child steals that copy, so closing the original after `start()` cannot touch it; and the first logged failure was a child's `spawn_main` duplicating *spawn's own* pipe handle, before any argument is unpickled. What made it a stall is that a child which dies before stealing its copy leaves the copy open in the worker: no EOF ever comes. So `_execute` now checks `child.exitcode` when the pipe is quiet (reading anything the child sent first), treats an `OSError` on the pipe like EOF, and fails a child that can't be started: every case is `engine_process_failed`, retryable, logged with the exit code. Which worker handle gets closed under two concurrent spawning slots (WinError 5) is not pinned down: 120 jobs in two threads with the real `_execute`, engine imports and cancels did not reproduce it, so no speculative serialisation of starts was added. Linux's forkserver behaves as before (its EOF path already worked). |
| DEC-390 | Dependabot #2 (CI 47418825092), maven group | **The OpenAPI generator goes to 7.28.0 with the other three bumps; the Java contract copy drops `DecisionInput.answer`'s `maxLength`, and `LineDetailJson` is removed.** Bisected: only the generator broke the build. 7.28.0 turns the untyped answer's `maxLength: 4000` into `@Size(max = 4000)` on `JsonNullable<Object>`, which Bean Validation can't apply to `Object` (HV000030), so every decisions save answered 500 (`ApiFoundationTest`:357, the shared scenarios, TF-173, E-40). The limit only ever applied to a text answer, and `Decisions.check` already enforces it (TF-174), so the pom's contract copy rewrites that one property to the untyped description before the general answer filter, instead of post-editing the generated class (that would break silently on the next template change) or mapping `UnexpectedTypeException` to 400 (it is a configuration error, not bad input: it would refuse every valid answer). 7.28.0 also generates `allOf` models' nullable fields as `JsonNullable` like their base: `LineDetail.quantity` keeps `null` by itself (checked with the app's Jackson settings), so the TF-189 mixin is dead and removed; `createShareLink` now writes `runId`, `expiresAt`, `lastViewedAt` and `revisionLabel` as `listShareLinks` does (a `null` is sent instead of left out; the contract allows null). The fields' `@Valid` the generator dropped are on lists of scalars, and the one model list (`ScimPatch.Operations`) is unused (SCIM reads `JsonNode`); every `@RequestBody` keeps `@Valid`. |

### 3.5 Spec-issue findings: which doc changes and how

The item that implements the change also edits the doc in the same commit; doc-only corrections are in B-17.

| Finding | Doc(s) | Change | Item |
|---|---|---|---|
| ENG-008 | `docs/domain/business-rules.md`, `docs/architecture/rules-language.md:225` | New BR: an element feeding two item rules of the same quantity family without a claim raises `double_count` | A-20 |
| ENG-010 | `packages/types/src/measured.ts`, `rules.ts`, `rules-language.md` | Units come from the registry; state which unit `minimum` uses (the output unit) | A-28 |
| ENG-017, FM-42 | `docs/architecture/frontend.md` | "Reads as" and slot rename go through the engine rpc | B-13 |
| ENG-019, FM-112 | `docs/domain/business-rules.md` BR-09 | Edits store the engine value at edit time; a moved basis raises `stale_override` | D-36 |
| ENG-020 | `docs/product/features/F03…F04`, `docs/architecture/engine.md` | Overlaps block by default (federation setting) | A-19 |
| ENG-022 | `packages/types/src/dictionary.ts:73`, `docs/product/guides/dictionaries.md` | "RE2 syntax", not ECMAScript | A-35 |
| ENG-032 | `docs/product/features/F05-questions-and-decisions.md` | Note that rule-dependent answers apply project-wide and the dialog shows the scope | C-17 |
| PRD-002, PRD-014, FM-64 | `F16-setup-wizard.md`, `docs/product/scope-and-acceptance.md` criterion 12 | Wizard previews on the sample created at org creation; criterion 12 runnable as written | C-34, C-35 |
| PRD-005 | `docs/product/roadmap.md`, `open-questions.md` Q12 | Export adapter plan; GAEB/ÖNORM after sourcing check | D-41 |
| PRD-007 | `docs/product/overview.md` O1/O3 | "Capability built; accuracy not yet validated against a professional BoQ" | B-17 |
| PRD-011 | `docs/product/features/F19-platform-admin.md` | "Orgs on a paid plan" defined by the plan's price, not the id `free` | D-21 |
| PRD-016 | `F15-i18n-units-locale.md` | Interim "metric output only" label | C-45 |
| PRD-017 | `docs/product/overview.md` "How we know it's working" | Which measures are instrumented and where | D-23 |
| PRD-019 | `docs/product/plans-and-limits.md`, Q18/Q26 | Record the pass mechanism and minutes as fair use (input to Q18/Q26) | D-16 |
| PRD-026, CAS-029 | `F12-exports.md`, `plans-and-limits.md` | Define the watermark: header/footer on printed sheets + share-page note | C-21 |
| PRD-028 | — (P22/P56 kept) | No change; reduced motion noted in design-guidelines | C-33 |
| CAS-005 | `F06-boq-sheet.md` | Pending-edits banner and the Excel guard | C-08 |
| CAS-009 | `F10-library.md` | Example presets hidden by default | C-42 |
| CAS-028 | `F18-share-links.md` §2 | Align with P54 Q52; add the show-edits option | C-27 |
| QS-014 | `rules-language.md` presets table | Proxies not billed by default | A-16 |
| QS-020 | `rules-language.md` presets table | Reveals belong to finishes | A-12 |
| QS-021 | `docs/testing/engine-validation.md:42` | Walls validated against faces, not volume ÷ thickness | B-03 |
| QS-023 | `docs/architecture/engine.md` measure table | Outer perimeter and opening perimeter are separate fields | A-13 |
| LEAD-002 | `F02-projects.md` §2, `F10-library.md` §4, BR-07 | Pinned versions + newer badge + move-to-latest | A-44 |
| LEAD-004 | `F18-share-links.md` §1, `F09-review-approve-issue.md` | Sharing defers to approval | A-46 |
| LEAD-005, LEAD-018 | `docs/domain/permissions.md` | Library editors read where-used, decisions (for promotion) and a library-filtered audit | D-26 |
| LEAD-009 | `F09-review-approve-issue.md` §4 | "Only chosen reviewers" option | D-28 |
| LEAD-011 | `plans-and-limits.md` | `seatRoles` entitlement | D-20 |
| LEAD-020, FM-39 | `screens.md` S12d, P54 Q44 note | Changes visible to viewers | C-14 |
| UX-007, UX-048 | `docs/product/known-limitations.md`, `design-guidelines.md` | Density switch tracked until C-06 ships | C-06 |
| UX-034 | `design-guidelines.md` | Kept as spec; implemented | C-37 |
| UX-045 | `design-guidelines.md:276` | Drop the stale "Still to supply: wordmark SVG" (P56) | B-17 |
| UX-047 | `docs/development/design-system.md:45-46`, `screens.md:73` | Mark components built / not built; search missing | B-17 |
| FM-08 | `plans-and-limits.md` "Definitions" | Checked on create and on ownership transfer | D-14 |
| FM-23, FM-49, FM-57, FM-68 | F04, F13, `plans-and-limits.md`, F18 | Per DEC-68, DEC-69, DEC-66, DEC-67 | B-17 |
| FM-38 | `F09-review-approve-issue.md` §6 | Action names as built + `edits.imported` | D-25 |

---

## 4. Phased plan

Item format: **Sources** (finding ids, VER ids, FM rows; report sections to read for detail) · **Problem** (verified
facts) · **Why it matters** · **Change and approach** · **Files** · **Acceptance** · **Tests** · **Effort** (S ≤ ½ day,
M ≤ 2 days, L > 2 days) · **Depends on** · **Risk**. Items are listed in work-package order; the package each
belongs to is in its heading. Every item ends with the CLAUDE.md after-task duties (changelog row,
known-limitations, the feature's status block, decisions) — not repeated per item.

### Phase A — correctness and safety

Wrong quantities, data loss, security and crashes. Engine packages first (DEC-74); every package that moves
numbers recaptures the baseline in its last commit.

#### A-01 · Area sources include `BaseQuantities.GrossArea`; never derive an area from a contradicted volume  (WP-A1)
- **Sources:** QS-001, PRD-001, CAS-001 · verify-engine §3 "QS-001 / PRD-001 / CAS-001" · 04 §3.1
- **Problem:** `engine/ifc_boq/data/quantity_sources.json` lists `Qto_*BaseQuantities.GrossArea` and `BaseQuantities.NetArea` but not `BaseQuantities.GrossArea`, so S09's stated 146.199 m² is never read and `measure.py:360-365` derives `area = volume / thickness` from the ×1000 reported volume → 146,199.06 m² "measured"; building values poisoned (`gross_volume` 443,773 m³).
- **Why it matters:** the first BoQ a new customer sees can be ×1000 on the main slab (critical; O3).
- **Change and approach:** add the generic `BaseQuantities.{GrossArea, GrossSideArea, NetSideArea…}` names that are missing (audit the table against the `Qto_*` names it already has); in `measure.py` only derive area from volume ÷ thickness when the volume is not itself contradicted by the geometry (after A-02), otherwise prefer the geometry's top area; log which source was used.
- **Files:** `engine/ifc_boq/data/quantity_sources.json`, `engine/ifc_boq/measure.py` (area adoption ~`:330-365`), `engine/tests/test_scope_recess_building.py` or a new `engine/tests/test_reported_quantities.py`.
- **Acceptance:** S09 "Slab, Floor-Grnd-Susp…" = 146.199 m² and "Slab, Simple floor" = 80.26 m² on the default config without any answer; S03/S05 slab areas unchanged; `verify-quantities` S09-slab-area turns FIXED.
- **Tests:** unit test with a synthetic element carrying only `BaseQuantities.GrossArea`; regression on S09 (parse cache) in a slow-marked test.
- **Effort:** S · **Depends on:** — · **Risk:** another exporter whose generic GrossArea is wrong; mitigated by A-03's area cross-check.

#### A-02 · Unit-scale guard: a reported quantity 10^±3 / 10^±6 off the closed mesh is an exporter unit error  (WP-A1)
- **Sources:** QS-001, PRD-001, CAS-001 · FM-117 · DEC-31 · 02 PRD-001 detail, 03 CAS-001
- **Problem:** a reported `GrossVolume` 1,000× the closed-mesh volume is adopted; the `contradiction` question is non-blocking and recommends "the volume stated in the file" (`measure.py:522-531`); the Excel shows plain "measured".
- **Why it matters:** the recommended answer keeps the wrong number; users taught to accept suggestions price a house ×1000.
- **Change and approach:** in `measure.py`, when a reported length/area/volume vs a **closed** mesh value has a ratio within 2 % of 10^±3 or 10^±6, use the geometry, keep the question (same deterministic id) with `suggestion: "geometry"` and the geometry option recommended, add a line note "file value looks like a unit error (×1000); geometry used", and a `unit_scale` detail in the log. Applies to volume, area and length.
- **Files:** `engine/ifc_boq/measure.py` (`:300-325`, `:515-535`), `packages/types/src/measured.ts` if a new note/detail code is added (then `npm run codegen`), `apps/app/messages/en/engine.json` (new message key), `engine/ifc_boq/export_xlsx.py` (note reaches the Excel).
- **Acceptance:** S09 default: "In-situ concrete, Simple floor" 13.24 m³, slab volumes 68.71 m³, building `gross_volume` plausible; both contradiction questions recommend geometry; `verify-quantities` S09-floor-volume FIXED; no change on S03/S05.
- **Tests:** unit tests for ratios 1000, 0.001, 1e6, 999 (not a unit error), open mesh (guard not applied); contract test that question ids are unchanged.
- **Effort:** M · **Depends on:** A-01 · **Risk:** a genuinely 1000× element with a broken mesh — guard requires a closed mesh.

#### A-03 · Slab area cross-check and quantity-set sanity (NetArea > GrossArea, thickness from the thin axis)  (WP-A1)
- **Sources:** QS-003, QS-013 (Pad 2 doubling) · FM-95 (area part) · verify-engine §3 "QS-003" (critical)
- **Problem:** Revit 2021 IFC4 writes `Qto_SlabBaseQuantities.NetArea` = total surface area (top+bottom+edges); the engine adopts NetArea first with no area check: every slab area in S07 ×2.22, S08 ×2.54; pile cap 44.08 m² vs 14.44; `Width` 3.8 m taken as thickness → edge formwork 57.76 m² vs 15.20.
- **Why it matters:** silent, plausible-looking ×2 on the most common authoring tool (critical).
- **Change and approach:** (1) treat `NetArea > GrossArea` (impossible by definition) as an invalid reported area; (2) add an **area contradiction** (reported area vs geometry top area or volume ÷ thickness, same thresholds as volume/thickness, A-04) with deterministic id `contradiction:area:{class}:{type}`; (3) for slabs, when the stated `Width` exceeds the plan dimensions or disagrees with the oriented-box thin axis beyond the threshold, prefer the thin axis and raise the existing thickness contradiction with geometry recommended.
- **Files:** `engine/ifc_boq/measure.py` (`:301-339`), `engine/ifc_boq/data/quantity_sources.json` (order note), `packages/types/src/engine.ts` (question kind detail if needed) + `npm run codegen`, `apps/app/messages/en/engine.json`, `docs/architecture/engine.md` (contradiction kinds).
- **Acceptance:** S07/S08 slab-area sums within 2 % of volume ÷ thickness (S07 ≈ 1,077 m², S08 ≈ 402 m²); pile cap 14.44 m², edge formwork 15.20 m²; `verify-quantities` S08-pilecap-area and S08-pilecap-edge-formwork FIXED; S03/S05 unchanged.
- **Tests:** unit tests for NetArea > GrossArea, Width > plan extent; regression on S08 pile cap `3OQjd9jwr1COqcP44Fm6DW`.
- **Effort:** M · **Depends on:** A-01 · **Risk:** new area questions add review noise on Revit models; they are non-blocking below the block threshold.

#### A-04 · Contradictions: a block threshold, a plausibility-based recommendation, thresholds as settings  (WP-A1)
- **Sources:** QS-002 · FM-87 · DEC-31, DEC-32 · verify-engine §3 "QS-002"
- **Problem:** every `contradiction` is `blocking: False` with `reported` recommended, regardless of size (`measure.py:522-531`); thresholds are constants (`measure.py:63-64`); a ×1000 or −95 % contradiction never blocks while 61 name questions do.
- **Why it matters:** "complete" can hide a gross error; priority inversion in the review queue.
- **Change and approach:** read `contradictionWarnPct` (today's constant) and a new `contradictionBlockPct` (default 50) from the resolution settings preset (`presets/settings/resolution.json`, type in `packages/types/src`); above the block threshold the question is blocking unless A-02 already explained it as a unit error; recommendation = geometry when the mesh is closed and the ratio is outside 0.5–2×, else today's rule. Name-question blocking is unchanged (DEC-32).
- **Files:** `engine/ifc_boq/measure.py`, `presets/settings/resolution.json`, `packages/types/src/*.ts` (settings type) + `npm run codegen`, `apps/app/src/features/library/*` resolution editor fields, `docs/architecture/engine.md`, `docs/product/known-limitations.md` (FM-87 row).
- **Acceptance:** S07 landing slab thickness (−95 %) and S08 pile-cap thickness questions are blocking with geometry recommended; S05 party-wall thickness (−16 % to −10 %) stays non-blocking; thresholds editable in the Library resolution editor and honoured by a run.
- **Tests:** unit tests at 49/50/51 %; preset check accepts/refuses bad values; scenario `questions.test.ts` asserts a blocking contradiction.
- **Effort:** M · **Depends on:** A-02, A-03 · **Risk:** more runs end `needs_input`; that is the intent for > 50 % differences.

#### A-05 · Partially measured lines and lines fed by an open contradiction are flagged  (WP-A2)
- **Sources:** QS-008, QS-001 (recommendation "flag the line") · verify-engine table QS-008
- **Problem:** S09 "Wall, Wall-Ext…" 44.13 m² (1 of 3 elements without value, ~31 % short) is source `measured`, not yellow in Excel; `flaggedLines` counts only fully empty lines (`rules.py:727-733`).
- **Why it matters:** a partial total reads as complete in the sheet and the export (rule 5).
- **Change and approach:** add a line state "partial" (n of m elements measured) and "depends on an open contradiction" to the result (types first), counted in `stats.flaggedLines` (or a new `partialLines`), shown as TO CONFIRM in the sheet and yellow in Excel with "n of m elements measured".
- **Files:** `packages/types/src/engine.ts` + `npm run codegen`, `engine/ifc_boq/rules.py` (`:720-745`), `engine/ifc_boq/pipeline.py` (stats), `engine/ifc_boq/export_xlsx.py` (fill + note), `apps/app/src/features/boq-sheet/*` (source tag), `apps/app/messages/en/boqs.json`, `services/api/.../boq/RunIndex.java` if a new column is indexed.
- **Acceptance:** S09 wall line flagged "2 of 3 measured" in sheet and Excel; lines with no missing data unchanged; `test_result_matches_the_typescript_contract` green.
- **Tests:** engine unit test (one element without value in a three-element line); export test for the fill; app unit test for the tag.
- **Effort:** M · **Depends on:** A-04 · **Risk:** result-shape change touches the stack ingest; keep the field optional.

#### A-06 · Quantity-changing decisions are counted and visible on the line  (WP-A2)
- **Sources:** QS-010 · verify-engine QS-010 · 04 §5 A7
- **Problem:** answering contradictions with `geometry` moves the party wall 71.67 → 76.60 m², but `stats.decisionsApplied = 0` (`pipeline.py:344,402` counts only raised questions), the line source stays `measured`, Excel "Decisions applied" says 0 (`export_xlsx.py:363`). The result does list `answeredQuestionIds` (TF-137).
- **Why it matters:** a reviewer can't see that a number rests on a person's answer (O3).
- **Change and approach:** count every decision used (`answers.used`) in `decisionsApplied`; attach `decisions: [{questionId, answer, by, at}]` to affected element entries in the line trace (by/at come from the job input Java already sends, or Java fills them at ingest); show "per decision" in the trace and the Calculation sheet.
- **Files:** `engine/ifc_boq/pipeline.py`, `engine/ifc_boq/measure.py` (record use), `engine/ifc_boq/trace_steps.py`, `engine/ifc_boq/export_xlsx.py`, `packages/types/src/engine.ts` + codegen, `services/api/.../boq/BoqInputs.java` (decision metadata in the job input), `apps/app/src/features/boq-sheet/line-detail.tsx`.
- **Acceptance:** Duplex with the two party-wall answers: `decisionsApplied` = 2, the party-wall line trace names both decisions with author and date, Excel Inputs "Decisions applied 2".
- **Tests:** engine unit test; scenario `questions.test.ts` asserts the count after answering.
- **Effort:** M · **Depends on:** — · **Risk:** decision metadata in the engine input is a contract change; keep it optional.

#### A-07 · Plausibility warnings on what an element is and how big it is  (WP-A2)
- **Sources:** QS-013, LEAD-016 · DEC-12 · 04 QS-013, 05 LEAD-016
- **Problem:** "Slab, Pad 2" 921 m² (topography exported as slab), steel piles as 6 m thick "slabs" with edge formwork, ×1000 slabs — all `measured`, no warning; review is the only safeguard.
- **Why it matters:** a lead can't rely on "complete" meaning "plausible".
- **Change and approach:** engine warnings (kind `implausible`) for: a slab thicker than it is wide or > 1.5 m; a slab named pad/pile/cap; a line area > footprint × storeys; a storey's slab area > 3× its footprint. Thresholds in the resolution settings (A-04). Warnings show in the Log, the review screen and the Excel Questions sheet; they offer "treat as IfcPile/IfcFooting" where a reclassification rule exists, otherwise "keep".
- **Files:** `engine/ifc_boq/pipeline.py` (warnings stage), `engine/ifc_boq/measure.py` (oriented box data), `presets/settings/resolution.json`, `packages/types/src/engine.ts` + codegen, `apps/app/messages/en/engine.json`, `apps/app/src/features/versions/review-tab.tsx`.
- **Acceptance:** S07: warnings on "Pad 2" and the 600 mm diameter piles; S05 and S03 no new warnings.
- **Tests:** engine unit tests per rule; baseline diff lists only the expected warnings.
- **Effort:** M · **Depends on:** A-03, A-04 · **Risk:** false positives on unusual but real elements — warnings, not blocks.

#### A-08 · Warn on an unhosted door or window in any model  (WP-A2)
- **Sources:** QS-018 · 04 §5 A8
- **Problem:** a window without `IfcRelFillsElement` is counted, no wall is reduced, `warnings: []`; `federation_unhosted` exists only for federation (`federation.py:497-528`).
- **Why it matters:** walls overstated by the window area, unnoticed.
- **Change and approach:** reuse the federation check for single models: warning `unhosted_opening` naming the element and the nearest wall (by bounding box).
- **Files:** `engine/ifc_boq/federation.py` / `engine/ifc_boq/pipeline.py`, `apps/app/messages/en/engine.json`.
- **Acceptance:** `fixtures/ifc/Ifc2x3_Duplex_Architecture_v2.ifc` raises one warning for `1FM6kRbt1Q98O7nMvcxWi0`; S05 v1 none.
- **Tests:** engine test on the v2 fixture.
- **Effort:** S · **Depends on:** — · **Risk:** low.

#### A-09 · Wall area from the measured faces; volume ÷ thickness becomes a cross-check  (WP-A3)
- **Sources:** QS-004 · DEC-34 · verify-engine §3 "QS-004" (medium) · 04 §3.2–3.3
- **Problem:** wall area = volume ÷ layer-set thickness (`measure.py:330-336`) understates walls whose body is not a full prism: Duplex party-wall line 71.67 vs faces 78.83 m² (−9.1 %), S07 SIP/partitions −11 to −16 %, S08 CL_W1 −5.5 %. The engine already computes `sides` (faces a/b).
- **Why it matters:** masonry, partitions and every finish derived from them are understated wherever walls are notched or partial.
- **Change and approach:** wall area = mean (or chosen side) of the measured face areas net of openings when the mesh is closed; volume ÷ thickness stays as a cross-check raising the existing thickness/volume contradiction above the warn threshold; prismatic walls give identical numbers. Update `HAND_BOQ` party-wall rows in `engine/tests/test_duplex.py` from a **hand** derivation of the faces (document it in the test and in `docs/testing/engine-validation.md`), with the reason in the commit (rule 7).
- **Files:** `engine/ifc_boq/measure.py`, `engine/tests/test_duplex.py`, `docs/testing/engine-validation.md:42`, `docs/architecture/engine.md`, `docs/review/tools/verify_quantities.py` (KNOWN → expectation).
- **Acceptance:** party-wall line 78.83 m² (± rounding); all OK rows of `verify-quantities` stay OK; S05-partywall-area / S05-partywall-line turn FIXED and their KNOWN entries are removed; Duplex test green with the updated `HAND_BOQ`.
- **Tests:** engine unit test on a notched wall; Duplex test; verify-quantities.
- **Effort:** M · **Depends on:** A-04 · **Risk:** curved walls (side selection by normal); keep volume ÷ thickness when faces are not found.

#### A-10 · Formwork to footings from the measured vertical faces  (WP-A3)
- **Sources:** QS-005 · verify-engine §3 "QS-005" (high)
- **Problem:** default `formwork_footings_formula = 2 * src.length * src.height` (`presets/rules/as-modelled.json:299-322`); ring footing 3.72 vs 15.15 m² (−75 %); pads −50 %; strip ends always omitted; formwork is on by default.
- **Why it matters:** substructure formwork systematically understated.
- **Change and approach:** add a measured field "vertical faces area" (sides and ends, less faces in contact with other concrete where detectable) in `measure.py`; add the slot choice "Vertical faces from the geometry" and make it the default in `as-modelled.json`; keep the old formulas as choices.
- **Files:** `engine/ifc_boq/measure.py`, `packages/types/src/measured.ts` (new field) + codegen, `presets/rules/as-modelled.json`, `presets/rules/standard-style-example.json` (if it overrides), `apps/app/messages/en/ruleSetEditor.json` (choice label), `docs/architecture/rules-language.md`.
- **Acceptance:** S04 ring footing ≈ 15.15 m²; Duplex strip footings include ends; `verify-quantities` S04-footing-formwork FIXED.
- **Tests:** engine unit test (pad, ring, strip); Duplex test updated if `HAND_BOQ` has formwork (reason in commit).
- **Effort:** M · **Depends on:** — · **Risk:** contact-face detection is approximate; document it.

#### A-11 · Finishes follow the wall opening rule and measure their own face  (WP-A3)
- **Sources:** QS-009 · verify-engine QS-009
- **Problem:** `paint_walls_formula = SUM(src.layers.area …)` uses the wall's net centreline area and ignores the firm's opening rule: demo-tweaked keeps 1 m² openings in walls (267.16 → 274.62) but paint stays 703.19 m².
- **Why it matters:** walls and finishes in one BoQ follow two different rules.
- **Change and approach:** finish rules use the `faces` breakdown with `side` (inner/outer face), and the same opening-threshold slot as the wall by default (a separate slot the firm may change).
- **Files:** `presets/rules/as-modelled.json` (paint and lining items, `:763-781`), `engine/ifc_boq/rules.py` (faces breakdown deductions), `docs/architecture/rules-language.md`.
- **Acceptance:** S05-tweaked paint changes with the opening rule; S05-default paint equals the sum of the relevant faces net of openings.
- **Tests:** engine unit test with a 0.8 m² and a 1.5 m² opening under a 1 m² threshold.
- **Effort:** M · **Depends on:** A-09 · **Risk:** finish totals move on every model; expected and documented.

#### A-12 · Reveals belong to finishes and are counted once per face  (WP-A3)
- **Sources:** QS-020, ENG-023 · DEC-22, DEC-35
- **Problem:** slot `wall_add_reveals` adds reveals to the **wall** item (`as-modelled.json:497-505`, used `:1089,1172`); with surface `both` each face adds the full `(2h+w) × depth` with depth = full thickness, then ×2 (`rules.py:286-293,362-366`).
- **Why it matters:** overstated structure, finishes without reveals, double reveals on two-sided finishes.
- **Change and approach:** move the reveals slot to the finish items; reveal depth per face = thickness ÷ faces (or the opening's depth on that face); `standard-style-example` turns it on for finishes instead of walls.
- **Files:** `presets/rules/as-modelled.json`, `presets/rules/standard-style-example.json`, `engine/ifc_boq/rules.py`, `docs/architecture/rules-language.md` (presets table).
- **Acceptance:** S05-standard / S07-standard wall areas drop by the reveal amount; finish lines gain reveals once.
- **Tests:** engine unit test for `both` vs one face.
- **Effort:** S · **Depends on:** A-11 · **Risk:** convention-dependent; the slot stays configurable.

#### A-13 · Slab-edge formwork: outer perimeter and opening perimeter as separate measured fields  (WP-A3)
- **Sources:** QS-023
- **Problem:** template choices "Outer edge" / "Outer edge and the edges of openings", while the geometric perimeter already includes opening edges (`measure.py:395-405`); choice 2 double counts, choice 1 isn't outer only.
- **Why it matters:** formwork choices don't do what they say.
- **Change and approach:** measure `perimeter_outer` and `perimeter_openings`; relabel the slot choices by them; reported `Perimeter` (exporter-dependent) maps to "total" with a note.
- **Files:** `engine/ifc_boq/measure.py`, `packages/types/src/measured.ts` + codegen, `presets/rules/as-modelled.json:274-286`, `docs/architecture/engine.md` (measure table).
- **Acceptance:** a slab with one opening: choice 1 = outer only, choice 2 = outer + opening edges.
- **Tests:** engine unit test.
- **Effort:** S · **Depends on:** — · **Risk:** low.

#### A-14 · In-situ concrete from a slab's concrete layers, not the whole build-up  (WP-A4)
- **Sources:** CAS-017 · DEC-25 · verify-engine CAS-017
- **Problem:** `slab-concrete` takes the whole `net_volume` when the element's "main material" (thickest solid layer, `measure.py:240-242`) is concrete-like: S09's 470 mm build-up (screed, insulation, 150 mm air, block, precast) becomes in-situ concrete.
- **Why it matters:** concrete overstated many times on layered floors.
- **Change and approach:** the slab-concrete item uses a layer breakdown filtered to concrete layers (`material under concrete`), falling back to the whole element only when there is no layer set; non-concrete layers stay available to their own items.
- **Files:** `presets/rules/as-modelled.json` (slab-concrete item), possibly `engine/ifc_boq/rules.py` (layer filter on a breakdown), `presets/rules/acme-house-rules.json` if it copies the item.
- **Acceptance:** S09 after names: in-situ concrete = precast/concrete layers only; S05 single-layer slabs unchanged.
- **Tests:** engine unit test with a mixed layer set.
- **Effort:** S · **Depends on:** — (uses the layer breakdown, which is consistent on real data; only the material breakdown is wrong) · **Risk:** depends on dictionary terms for layers (names); documented.

#### A-15 · Roof area from the closed mesh when there is no layer set  (WP-A4)
- **Sources:** CAS-018
- **Problem:** S09 main roof (closed Brep, 13.57 m³, plain material) gets no area ("quantity could not be determined", flagged).
- **Why it matters:** the biggest roof item is blank with no hint.
- **Change and approach:** derive thickness from the oriented box thin axis (as slabs do) and the developed area from the up-facing faces; record source `geometry`; the flag message suggests editing the quantity when still empty.
- **Files:** `engine/ifc_boq/measure.py`, `apps/app/messages/en/engine.json`.
- **Acceptance:** S09 roof line has an area within 2 % of the up-face area; flagged count −1.
- **Tests:** engine unit test on a closed box roof.
- **Effort:** S · **Depends on:** — · **Risk:** pitched multi-face roofs; use up-face true area (as `verify-quantities` `up_true`).

#### A-16 · Proxies are not billed by default; they become unmatched questions  (WP-A4)
- **Sources:** QS-014 · DEC-36
- **Problem:** `include_proxies: true` (`as-modelled.json:961-964`) bills people, trees, glasses, appliances ("Honey Locust 8 nr", "Fine China - Plate 8 nr"); S03 "sand bedding" (a volume) counted as 1 nr.
- **Why it matters:** noise in the BoQ; real work reduced to "nr".
- **Change and approach:** default `include_proxies: false`; proxies go to coverage → `unmatched:{class}:{type}` questions (grouped by type); the unmatched answer "measure with rule X" lets a firm bill one by count/area/volume.
- **Files:** `presets/rules/as-modelled.json`, `docs/architecture/rules-language.md` (presets table), `docs/product/guides/rules.md`.
- **Acceptance:** S07 "Unclassified object …" lines gone, replaced by unmatched questions; nothing silently dropped (coverage counts them).
- **Tests:** engine test on S07 cached parse (slow) or a synthetic proxy.
- **Effort:** S · **Depends on:** — · **Risk:** firms relying on proxies flip the slot back.

#### A-17 · Steel mass from the member's cut/body length  (WP-A4)
- **Sources:** QS-012 · FM-86 (section tables → D-03)
- **Problem:** W310X60 uses `PSet_Revit_Dimensions.Length` 7.523 (analytical) instead of cut length 7.4213 → +1.4 %.
- **Why it matters:** small systematic steel overstatement.
- **Change and approach:** length sources for mass prefer `PSet_Revit_Structural.Cut Length` / body extrusion length over analytical length (data order in `quantity_sources.json`); log the source.
- **Files:** `engine/ifc_boq/data/quantity_sources.json`, `engine/ifc_boq/measure.py:93-107`.
- **Acceptance:** S05 W310X60 = 0.44528 t; `verify-quantities` S05-beam-mass FIXED; Duplex `HAND_BOQ` steel updated with reason if it moves.
- **Tests:** verify-quantities; Duplex test.
- **Effort:** S · **Depends on:** — · **Risk:** low.

#### A-18 · Same-GlobalId copies that disagree raise a `duplicate_conflict` question  (WP-A5)
- **Sources:** QS-006 · DEC-37 · verify-engine §3 "QS-006"
- **Problem:** F01: `1cCK8nA61FduUezO75i8dB` 225 mm (arc) vs 250 mm (str) kept from arc; CL_W1 24.29 vs 45.25 m² kept from arc; 24 such cases, only `log.federation.duplicate`; the score (`federation.py:160-184`) falls to model order when both copies pass ownership.
- **Why it matters:** discipline clashes a QS must report are hidden; the winner isn't predictable.
- **Change and approach:** when copies differ in class, type, material, thickness or a quantity beyond the warn threshold, raise `duplicate_conflict:{guid}` (deterministic) showing both values; default (suggestion) = the owning discipline's copy per `presets/settings/federation.json`; equal copies stay silent as today.
- **Files:** `engine/ifc_boq/federation.py`, `packages/types/src/engine.ts` (question kind) + codegen, `apps/app/messages/en/engine.json`, `apps/app/src/features/questions/*` (render both values), `docs/architecture/engine.md`.
- **Acceptance:** F01 raises questions for the materially different duplicates; default keeps the structure copy for structure-owned concrete; F02 unchanged.
- **Tests:** `engine/tests/test_federation.py` with two synthetic copies; scenario `federation.test.ts`.
- **Effort:** M · **Depends on:** — · **Risk:** question volume on messy federations; group by type.

#### A-19 · Overlap questions block by default, so "complete" can't hide a double count  (WP-A5)
- **Sources:** ENG-020 · DEC-37 · verify-engine ENG-020 (medium)
- **Problem:** `federation.py:399` `blocking: False`, `suggestion: "both"` (both copies counted until answered); status `complete` needs only no blocking questions (`pipeline.py:303,376-377`).
- **Why it matters:** "complete" can mean a discipline's slabs counted twice.
- **Change and approach:** add `overlapBlocking` (default `true`) to the federation settings type and preset; overlap questions use it; the BoQ header shows "N to check" for non-blocking federation questions (C-20 wording).
- **Files:** `engine/ifc_boq/federation.py`, `presets/settings/federation.json`, `packages/types/src/*` + codegen, `apps/app/src/features/library/*` (federation editor), `docs/product/features/F04-boq-and-runs.md`.
- **Acceptance:** a federated run with an unanswered overlap is `needs_input`; with the setting off, as today.
- **Tests:** `test_federation.py`; scenario `federation.test.ts`.
- **Effort:** S · **Depends on:** — · **Risk:** more `needs_input` on federations; intended.

#### A-20 · `double_count` warning when an element feeds two item rules of the same family without a claim  (WP-A5)
- **Sources:** ENG-008 · DEC-33 · verify-engine ENG-008
- **Problem:** every enabled rule takes every matching element; only shared `claims` detect double counts (`rules.py:494-561`); two item rules can count the same 228 elements, `complete`, 0 warnings.
- **Why it matters:** double counting is the costliest BoQ error.
- **Change and approach:** after rules, for each element in ≥ 2 **item** lines of the same quantity family (not derived/finish rules) with no shared claim, emit a non-blocking warning `double_count` listing the rules (deterministic id); new BR in `docs/domain/business-rules.md`.
- **Files:** `engine/ifc_boq/rules.py`, `engine/ifc_boq/pipeline.py`, `apps/app/messages/en/engine.json`, `docs/domain/business-rules.md`, `docs/architecture/rules-language.md:225`.
- **Acceptance:** the ENG-008 repro (two catch-all item rules) warns; no warning on any shipped preset × sample in the baseline.
- **Tests:** engine unit test; baseline shows no new warnings for shipped presets.
- **Effort:** S · **Depends on:** — · **Risk:** family definition must exclude finishes/formwork (derived).

#### A-21 · Wall codes: `IsExternal` fallback and no real code as a catch-all  (WP-A5)
- **Sources:** QS-007 · DEC-10 · verify-engine QS-007 (medium)
- **Problem:** ACME map `internal-walls` = `{"tag":"wall"}` catch-all; `external-walls` needs `UNDER(element_type,"wall.external")`; S01, S07, S09 external walls (`is_external` True) coded D.02 Internal walls; `onUnmapped` never fires.
- **Why it matters:** facade cost in partitions; shipped maps teach a bad pattern.
- **Change and approach:** in shipped maps (`acme-cost-codes`, `demo-trades`, `uniclass2015-ef` where applicable) add `OR is_external` to external walls and send the catch-all to a "to be classified" code (or `onUnmapped: ask`); add a check warning when a wall code contradicts `IsExternal`.
- **Files:** `presets/classifications/acme-cost-codes/map.json`, `presets/classifications/demo-trades/*`, `engine/ifc_boq/classify.py` (contradiction warning), `docs/product/guides/classifications.md`.
- **Acceptance:** S01/S07/S09 external walls coded external; **every quantity identical** before/after (rule 6, verified by compare-baseline: only code/group cells differ).
- **Tests:** engine classification test; compare-baseline numbers unchanged.
- **Effort:** S · **Depends on:** — · **Risk:** none on numbers; codes change in baselines (expected).

#### A-22 · Non-ASCII string literals in expressions are decoded correctly  (WP-A6)
- **Sources:** ENG-001 · verify-engine §3 "ENG-001"
- **Problem:** `expr.py:145` `bytes(v[1:-1], "utf-8").decode("unicode_escape")` turns `"béton"` into `'bÃ©ton'`; `CONTAINS(name,"béton")` false on "Béton armé"; affects rule selectors/`expr`, map `where`, dictionary `when`, line keys, templates.
- **Why it matters:** silent mis-selection for any firm writing rules in its language (international product, rule 10).
- **Change and approach:** decode only an explicit escape table (`\"`, `\\`, `\n`, `\t`, `\uXXXX`) with a regex substitution; leave other characters untouched.
- **Files:** `engine/ifc_boq/expr.py`, `engine/tests/test_expr.py`.
- **Acceptance:** the three repros from 01 §3 give the expected results; all existing expr tests pass.
- **Tests:** property-based round trip of arbitrary Unicode literals (Hypothesis; B-02 extends).
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### A-23 · One step-rounding helper for FLOOR, CEIL, ROUND and rule rounding  (WP-A6)
- **Sources:** ENG-005
- **Problem:** `expr.py:249-255` `fn(x/step)*step`: `FLOOR(0.3,0.1)=0.2`, `FLOOR(4.35,0.05)=4.3`, `CEIL(0.3,0.1)=0.30000000000000004`, `ROUND(0.3,0.1)` float tail; `rules.py:429-438` does it right.
- **Why it matters:** slots that floor to a module lose a whole step; two implementations disagree.
- **Change and approach:** one helper (relative epsilon + `round(..., 10)`, or `Decimal`) used by `expr.py` and `RuleEngine.round_`.
- **Files:** `engine/ifc_boq/expr.py`, `engine/ifc_boq/rules.py`, `engine/tests/test_expr.py`.
- **Acceptance:** step values 0.01, 0.05, 0.1, 0.5 give exact results; rule rounding unchanged.
- **Tests:** table test + property test (`FLOOR(k*step, step) == k*step`).
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### A-24 · Breakdown `material` gives each material its own gross volume; parts sum to the element  (WP-A6)
- **Sources:** ENG-004 · FM-111 (invariant part; general invariants → B-01) · verify-engine §3 "ENG-004"
- **Problem:** material parts set `net_volume` and `thickness` but inherit the element's `gross_volume` (`rules.py:458-463`): Duplex walls material gross 1,094.15 m³ vs 239.76 (×4.6). Layer breakdown is consistent on real data (the report's layer sub-claim was an artefact).
- **Why it matters:** silent ×N over-count, offered in the rule editor and as rule-set default (`item-forms.tsx:105-107`).
- **Change and approach:** `gross_volume = gross_area × t` per material group (as for layers); assert in the engine that the parts' volumes sum to the element's within tolerance (log an error line and flag if not).
- **Files:** `engine/ifc_boq/rules.py`, `engine/tests/` (new breakdown test).
- **Acceptance:** Duplex walls material gross total = 239.76 m³ ± 0.1 %.
- **Tests:** a test per breakdown kind (element, layer, material, face, child) asserting sum of parts = whole.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### A-25 · Per-part `missing` questions have unique ids; data-caused ingest failures are not retryable  (WP-A6)
- **Sources:** ENG-003 · FM-111 (unique-id invariant; general → B-01)
- **Problem:** `rules.py:623` `missing:{rid}:{guid}` per part → 50 duplicate ids on the Duplex with a layer breakdown + `onMissing: ask`; `run_questions` PK fails the COPY (`V7__boqs_and_runs.sql:149`); `JobDispatcher.java:151` marks it `retryable: true`.
- **Why it matters:** the BoQ can't run until the rule changes; the error invites useless retries.
- **Change and approach:** ask once per element and apply the answer per part (keeps the documented id format `missing:{rule}:{guid}`, D19), dedupe in `pipeline.py`; Java maps a constraint violation during ingest to `retryable: false` with code `result_invalid`.
- **Files:** `engine/ifc_boq/rules.py`, `engine/ifc_boq/pipeline.py:273`, `services/api/.../worker/JobDispatcher.java`, `services/api/.../boq/RunIndex.java`.
- **Acceptance:** the ENG-003 rule runs and ingests; one question per element; a forced duplicate gives `retryable: false`.
- **Tests:** engine test (Duplex, layer + ask); `worker/JobDispatcherTest`.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### A-26 · Which name fields block is decided from the parsed expressions, not a regex over JSON  (WP-A6)
- **Sources:** ENG-009 · DEC-14, DEC-32
- **Problem:** `rules.py:104-111` `re.search(r'\bmaterial\b', json.dumps(rules))` — a label "Walls (any material)" makes every unknown material name blocking.
- **Why it matters:** needless blocking questions (custom sets).
- **Change and approach:** walk compiled expression ASTs (`compile_expr`) and selector `field`s to collect referenced variables.
- **Files:** `engine/ifc_boq/rules.py`, `engine/ifc_boq/expr.py` (AST visitor), `engine/tests/test_names.py`.
- **Acceptance:** the label repro gives `set()`; system presets give the same set as today (baseline: no blocking-flag changes, or each explained).
- **Tests:** unit tests.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### A-27 · Expression length and nesting caps; `RecursionError` becomes a user error  (WP-A6)
- **Sources:** ENG-013
- **Problem:** `"("*2000+"TRUE"+")"*2000` raises `RecursionError` (not caught, `expr.py:195-200`); `worker_http.py:92` maps only KeyError/TypeError/ValueError → `503 engine_unavailable`.
- **Why it matters:** a user error reads as an outage; alerts fire.
- **Change and approach:** cap length (e.g. 10,000 chars) and depth (e.g. 64) in the tokenizer/parser → `ExprError` with position; the rpc layer maps validation errors to 4xx; Java passes them through as `400 invalid_preset`.
- **Files:** `engine/ifc_boq/expr.py`, `engine/ifc_boq/worker_http.py`, `engine/ifc_boq/rpc.py`, `services/api/.../library/*` (rpc error mapping), `packages/api/openapi.yaml` only if a new error code is documented (then `npm run api:gen`).
- **Acceptance:** `POST /presets/check` with the repro → `400` with a problem location.
- **Tests:** engine unit test; Java test in `ErrorResponsesTest`.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### A-28 · One unit registry with dimensions; unknown or wrong-dimension units are refused  (WP-A7)
- **Sources:** ENG-010 · FM-115 · verify-engine ENG-010 (also `mm` on an area ×1000)
- **Problem:** `rules.py:427` `UNIT_FACTOR.get(unit, 1)` converts `cm`, `l`, `mm2`, `in`, `g` by 1; factor table not per dimension; `Unit` allows any string (`packages/types/src/measured.ts:13-20`); `minimum` compared in SI, rounding after conversion; 4+ unit tables.
- **Why it matters:** silent 100×/1000× errors for a rule author picking `cm` or `l`.
- **Change and approach:** types first: a unit registry in `packages/types/src` (id, dimension, factor to SI, label key) exported to JSON by `npm run codegen`; the engine loads it, `presets.check` refuses unknown units and wrong dimensions, `minimum` is stated (and compared) in the output unit; the doc says so.
- **Files:** `packages/types/src/measured.ts` (or a new `units.ts`) + codegen, `engine/ifc_boq/rules.py`, `engine/ifc_boq/presets.py`, `engine/ifc_boq/names.py:23`, `docs/architecture/rules-language.md`.
- **Acceptance:** a preset with `cm` on an area, `l` on a length or `furlong` is refused by `check`; shipped presets pass unchanged; baseline numbers unchanged.
- **Tests:** engine tests for conversion per dimension and for check problems; contract test green.
- **Effort:** M · **Depends on:** — · **Risk:** user presets with odd units start failing check — message names the unit and the allowed ones.

#### A-29 · Mass quantities and property-level units are converted  (WP-A7)
- **Sources:** ENG-021
- **Problem:** `parse.py:204-205` stores `IfcQuantityWeight` unscaled (no `MASSUNIT`); `prop_value` ignores `IfcPropertySingleValue.Unit`; plane angles unconverted.
- **Why it matters:** wrong steel tonnage on gram/pound models.
- **Change and approach:** `calculate_unit_scale(f, "MASSUNIT")`; honour a property's own `Unit`; convert plane angles to the documented unit.
- **Files:** `engine/ifc_boq/parse.py:129-131,170-176,204-205`, `engine/tests/` (small IFC fixture in grams or pounds).
- **Acceptance:** fixture mass in kg correct; baseline samples unchanged (all SI).
- **Tests:** fixture test.
- **Effort:** S · **Depends on:** A-28 · **Risk:** none.

#### A-30 · Excel edits import parses numbers with the org's number format  (WP-A7)
- **Sources:** ENG-018 · FM-114
- **Problem:** `boq_import.py:45-54` replaces "," with "." → "1,234" = 1.234 and "1.234" = 1.234; org `numberFormat` unused. Only text cells.
- **Why it matters:** a pasted quantity imported 1000× too small passes as valid.
- **Change and approach:** Java passes the org's `numberFormat` in the job input; the importer parses with it and refuses ambiguous strings (both separators, or a separator that is the thousands mark with ≠ 3 digits) with a per-row message; the review step shows the parsed value.
- **Files:** `engine/ifc_boq/sheets/boq_import.py`, `engine/ifc_boq/worker.py` (job input), `services/api/.../boq/*` (import job input), `apps/app/src/features/exports/edits-import.tsx` (parsed value column).
- **Acceptance:** "1,234" → 1234 under `1,234.5` format and refused/1.234 under `1.234,5`; numeric cells unaffected.
- **Tests:** `engine/tests/test_boq_import.py` table; scenario `edits-import.test.ts`.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### A-31 · Unnamed and duplicate property/quantity sets normalised; the CLI runs the same path as the worker  (WP-A8)
- **Sources:** ENG-011 · DEC-06 · 00-context §10 (S12, `presets/user`)
- **Problem:** `parse.py:217,219` keys sets by `d.Name`: S12's 30 unnamed `IfcElementQuantity` give key `None` → `measure.py:121` `TypeError` in-process (CLI, baseline engine S12 error); on the worker path JSON turns it into `"null"` and its quantities are silently **ignored** (verifier); same-name sets overwrite each other.
- **Why it matters:** CLI and product differ on the same file; values lost silently (rule 5).
- **Change and approach:** name unnamed sets `#<step id>`, merge or suffix duplicates (`BaseQuantities#2`), with a parse check entry `pset_renamed`; make the in-process path validate/round-trip the ParsedModel through its JSON schema so both paths are identical. Also make the CLI ignore `presets/user/` unless `IFC_BOQ_USER_PRESETS` is set (00-context §10).
- **Files:** `engine/ifc_boq/parse.py`, `engine/ifc_boq/measure.py:121`, `engine/ifc_boq/cli.py`, `engine/ifc_boq/presets.py` (user folder), `engine/tests/` (S12-like fixture).
- **Acceptance:** S12-default succeeds on the engine layer and equals the stack layer's lines; a parse check lists the renamed sets.
- **Tests:** fixture with an unnamed and two same-named sets; CLI vs worker-path equality test on S05.
- **Effort:** M · **Depends on:** — · **Risk:** the renamed sets' quantities now count where they were ignored — S12 stack lines may change (expected).

#### A-32 · Specific parse error codes for truncated files and files without a project  (WP-A8)
- **Sources:** ENG-012 · CAS-010 (engine part; UI → C-39)
- **Problem:** S13 fails `IndexError` at `parse.py:474` (`f.by_type("IfcProject")[0]`); the product says "Could not parse IFC model" (`worker.py:134-139`); the app's `corrupt_file` text exists but is never used.
- **Why it matters:** the user can't tell a truncated upload from a server fault.
- **Change and approach:** check `END-ISO-10303-21;`, an `IfcProject` and the entity count up front; return `truncated_file` / `no_project` / `not_ifc` with the parser's line number; map them in Java and the app (`models.json`, `errors.json`).
- **Files:** `engine/ifc_boq/parse.py`, `engine/ifc_boq/worker.py`, `services/api/.../model/*` (error code pass-through), `apps/app/messages/en/models.json`, `packages/api/openapi.yaml` (error code enum, if listed) + `npm run api:gen`.
- **Acceptance:** S13 → `truncated_file` with a byte/line position; S14 unchanged `not_ifc`.
- **Tests:** `engine/tests/test_worker.py` on S13-like truncation; `model/ParseJobErrorsTest`.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### A-33 · S10 resolves "0 of 0 distinct names": find why names never reach the names stage  (WP-A8)
- **Sources:** VER-006 · DEC-73 · verify-engine §1.8
- **Problem:** the 65 MB Schependomlaan model (Dutch materials) is `complete` with 0 questions and 0 names; PRD-006 assumed it was worse than English models.
- **Why it matters:** either names are lost before the stage (a silent drop, rule 5) or the model genuinely carries none; both need to be known.
- **Change and approach:** trace S10's materials/type names through `parse.py` → `names.py`; if a parse/selection bug drops them, fix it; if they are genuinely absent (e.g. materials on types only, or IFC2x3 constructs not read), read them; otherwise document.
- **Files:** `engine/ifc_boq/parse.py`, `engine/ifc_boq/names.py`, `engine/ifc_boq/pipeline.py`.
- **Acceptance:** a written explanation in the commit and `docs/testing/engine-validation.md`; if a bug: S10 lists its distinct names and raises name questions where the dictionary has no answer.
- **Tests:** a small IFC2x3 fixture reproducing the construct.
- **Effort:** M · **Depends on:** A-31 · **Risk:** S10 may become `needs_input` (expected if names now arrive).

#### A-34 · The Excel rule-chain label shows preset names/slugs, never a version id  (WP-A8)
- **Sources:** VER-007 · verify-product PRD-012 detail
- **Problem:** BoQ!A2 "Rules: Petra Design Studio rules (version-9d493c18-… -> petra-design-studio-rules)": the chain carries a version id where the parent's slug is expected.
- **Why it matters:** internal ids in a client document; suggests the chain is built from the wrong field.
- **Change and approach:** find where the chain label is built (`export_xlsx.py` / the run input Java builds) and use each preset's name (and version number) at every level.
- **Files:** `engine/ifc_boq/export_xlsx.py`, `services/api/.../boq/BoqInputs.java` (preset chain in the job input).
- **Acceptance:** an org preset based on As modelled reads "Rules: Petra rules v3 → As modelled v1".
- **Tests:** export test with a two-level chain.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### A-35 · User regexes run on RE2 with caps; draft previews need edit rights  (WP-A9)
- **Sources:** ENG-006, ENG-022 · FM-113 · DEC-65 · verify-engine §3 "ENG-006" (GIL freeze)
- **Problem:** `GET/POST /model-versions/{id}/names` needs only `view` and forwards `draftDictionaries` to the rpc engine (`Models.java:308-331`), which runs `re.search` unbounded (`names.py:84-89,130`; selector `matches` `rules.py:146-147`); `presets.check` only compiles. `re` holds the GIL: one pattern freezes the whole rpc process for every tenant. Dialect documented as ECMAScript but runs Python `re`.
- **Why it matters:** any viewer can stall the shared engine (high, security).
- **Change and approach:** add `google-re2` to `engine/requirements.txt`; compile user patterns with RE2 (`names.py`, `rules.py`, `presets.py`); refuse patterns RE2 rejects or > 500 chars at check; require `editPresets` (library editor) for `draftDictionaries` in `Models.names`; document "RE2 syntax" in `packages/types/src/dictionary.ts:73` (types first) and the dictionaries guide; translate named groups as today.
- **Files:** `engine/requirements.txt`, `engine/pyproject.toml`, `engine/ifc_boq/names.py`, `engine/ifc_boq/rules.py`, `engine/ifc_boq/presets.py`, `services/api/.../model/Models.java`, `packages/types/src/dictionary.ts` + codegen, `docs/product/guides/dictionaries.md`, `docs/architecture/security.md`.
- **Acceptance:** `(.|.)*X` on a 40-char name returns in < 10 ms; a viewer's `draftDictionaries` → 403; every shipped dictionary pattern compiles under RE2 and gives the same matches on the baseline (no differences).
- **Tests:** engine timing test (bounded); Java permission test; scenario `isolation.test.ts`/`permissions.test.ts` row.
- **Effort:** M · **Depends on:** — · **Risk:** wheel availability for Python 3.10–3.13 on Windows/Linux (check `pip install google-re2`); fallback: subprocess with hard timeout.

#### A-36 · Shared secret on the engine worker's HTTP `/jobs` and `/rpc`  (WP-A9)
- **Sources:** FM-74 (secret part; scoped storage → D-50) · DEC-64
- **Problem:** worker `/jobs` and `/rpc` have no authentication (`worker_http.py`); accepted for the pilot behind the network boundary (P54 Q47).
- **Why it matters:** with ENG-006 the engine is the weakest boundary.
- **Change and approach:** `BOQLET_WORKER_TOKEN` env; Java sends `Authorization: Bearer`; the worker refuses others with 401; constant-time compare; set in `ops/local/compose.yaml`, `ops/pilot/compose.yaml`, test harness.
- **Files:** `engine/ifc_boq/worker_http.py`, `services/api/.../worker/*` (HTTP client), `services/api/src/main/resources/application.yml`, `ops/local/compose.yaml`, `ops/pilot/compose.yaml`, `docs/development/environment.md`, `docs/architecture/security.md`.
- **Acceptance:** request without the token → 401; the local stack and `npm run local:check` work; NativeWorkerTest green.
- **Tests:** engine test of the guard; `NativeWorkerTest` runs with the token.
- **Effort:** S · **Depends on:** — · **Risk:** deploy ordering on the pilot (worker and API must get the secret together) — document in `docs/operations/pilot.md`.

#### A-37 · One generic 404 for any inaccessible resource  (WP-A9)
- **Sources:** ENG-014
- **Problem:** another org's BoQ answers "The project was not found."; a random id "The BoQ was not found." (runs, presets, revisions alike) — existence oracle.
- **Why it matters:** contradicts security.md's "same answer as nonexistent"; UUIDv7 ids are time-guessable.
- **Change and approach:** resolve scope in one query or map every access failure for a resource to the resource's own `not_found` message, independent of which join failed.
- **Files:** `services/api/.../project/ProjectAccess.java`, `boq/BoqAccess.java`, `library/*` access helpers.
- **Acceptance:** `docs/review/repro/eng/oracle.mjs`-style check: identical body for foreign and random ids on BoQ, run, revision, preset.
- **Tests:** scenario `isolation.test.ts` asserts identical messages.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### A-38 · A real Content-Security-Policy  (WP-A9)
- **Sources:** FM-73
- **Problem:** `apps/app/next.config.ts:41` sends only `frame-ancestors 'none'`.
- **Why it matters:** no XSS mitigation layer on an app that renders user-supplied names everywhere.
- **Change and approach:** nonce-based CSP via Next middleware (read the bundled Next.js docs first, `apps/app/AGENTS.md`): `default-src 'self'`, scripts with nonce + `strict-dynamic`, `connect-src 'self'` plus the S3 endpoint for signed URLs, `img-src 'self' data: blob:`, `worker-src blob:` for three.js if needed, `frame-ancestors 'none'`; report-only first on the pilot for one deploy, then enforce.
- **Files:** `apps/app/next.config.ts`, `apps/app/middleware.ts` (new), `docs/architecture/security.md`.
- **Acceptance:** no CSP violations in the browser smoke (`apps/app/e2e-java`) and on the share page, viewer and uploads.
- **Tests:** e2e-java check that the header is present and the console has no CSP errors.
- **Effort:** M · **Depends on:** — · **Risk:** blocked signed-URL uploads or the viewer — the smoke suite must cover both.

#### A-39 · Archived BoQs can't be shared through the API; the permission hint is correct  (WP-A9)
- **Sources:** ENG-024 · verify-backend ENG-024
- **Problem:** `ShareLinks.create` (`ShareLinks.java:83-84`) never checks archived; pinned and `latest_issued` links `201` on an archived BoQ; `permissions.share` stays `true`; the UI hides it itself (`boq-header.tsx:167`).
- **Why it matters:** API and UI disagree; archived content can be published.
- **Change and approach:** `checkOpen`/archived check in `ShareLinks.create` → `409 boq_archived`; `permissions.share` false when archived; the UI reads the permission.
- **Files:** `services/api/.../boq/ShareLinks.java`, `boq/BoqAccess.java` (permissions), `apps/app/src/features/boqs/boq-header.tsx`.
- **Acceptance:** create on an archived BoQ → 409; revoking existing links still works (P54 Q42).
- **Tests:** scenario `shares.test.ts` row.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### A-40 · Browser multipart upload for models over 100 MiB, with per-part retry and resume  (WP-A10)
- **Sources:** ENG-002 · FM-16 · verify-backend §3 "ENG-002"
- **Problem:** above 100 MiB Java presigns parts (`ObjectStorage.java:34-35,66-88`); `apps/app/src/features/models/upload.ts:29-35` PUTs the whole file to `upload.url` (= part 1, signed for 16 MiB) → `403 SignatureDoesNotMatch`, then completes with `{}` → `400 upload_parts_invalid`. Paid plans allow 300 MB.
- **Why it matters:** every model between 100 MiB and the plan limit fails (O1).
- **Change and approach:** implement the multipart client: PUT each `parts[i]` slice, collect ETags (S3 must expose `ETag` via CORS — check `ops/local` SeaweedFS and pilot config), retry each part 3× with backoff, send `parts` on complete, keep progress per part and allow resume within the URL lifetime (re-request URLs if expired); show progress and a retry state.
- **Files:** `apps/app/src/features/models/upload.ts`, `apps/app/src/features/models/upload-button.tsx`, `apps/app/src/api/hooks/models.ts`, `ops/local/compose.yaml` / S3 CORS config, `ops/pilot/*` (CORS `ExposeHeaders: ETag`), `apps/app/messages/en/models.json`.
- **Acceptance:** a generated 101 MiB file uploads and completes on the local stack (enterprise org); an interrupted upload resumes; < 100 MiB path unchanged.
- **Tests:** Vitest unit test of the part slicer/retry (mocked fetch); e2e-java test with a 101 MiB generated file (`BOQLET_BROWSER_SMOKE`), or a scenario test replaying the sequence (`docs/review/repro/verify-backend/s02-multipart.mjs` is the template).
- **Effort:** M · **Depends on:** — · **Risk:** S3 CORS on the pilot; test against SeaweedFS and document.

#### A-41 · The sheet's Excel never silently exports a stale run; export names carry the run  (WP-A10)
- **Sources:** CAS-002, CAS-027 · DEC-38 · verify-backend §3 "CAS-002"
- **Problem:** the sheet shows `effectiveLines` (run + overrides + manual, `sheet.tsx:187`) but its Excel button exports `run.id` (`sheet.tsx:121`); an edited 129.69 → 123.45 line exports 129.69; nothing says so. Two exports share one file name (`BoqExports.java:248-250`).
- **Why it matters:** the wrong number goes out in the most common hand-off (high).
- **Change and approach:** when the revision has pending inputs, the Excel button opens a dialog "N edits and M answers are not in the last run" with **Generate and export** (default: starts a run, then exports when it succeeds) and **Export the last run**; the workbook Cover states the run time and "excludes changes after …" when stale; file name gets `_run<HHMM>` (or run number).
- **Files:** `apps/app/src/features/boq-sheet/sheet.tsx`, `apps/app/src/features/exports/exports-tab.tsx`, `apps/app/src/api/hooks/exports.ts`, `services/api/.../boq/BoqExports.java` (file name), `engine/ifc_boq/export_xlsx.py` (Cover note when Java passes `pendingInputs`), `apps/app/messages/en/boqs.json`.
- **Acceptance:** repro from `docs/review/repro/verify-backend/s15-export-edits.mjs`: "Generate and export" yields 123.45; "Export the last run" yields 129.69 with the Cover note; two exports have different names.
- **Tests:** app unit test of the dialog state; scenario `boqs.test.ts`/`line-edits.test.ts` for the name and note.
- **Effort:** M · **Depends on:** — · **Risk:** none.

#### A-42 · Admin plan editor: the watermark feature is shown the right way round  (WP-A10)
- **Sources:** PRD-010
- **Problem:** `features/admin/plans.tsx:239-246` `checked={entry}` labelled "Excel without the watermark — Included" (`errors.json:11`) while Free has `exportWatermark: true` and `BoqExports.java:129` adds the watermark when enabled.
- **Why it matters:** an operator "removing a feature" removes the watermark from Free.
- **Change and approach:** label the key by its effect ("Watermark on exports") in the admin editor and the limit dialog, or invert the binding; one message key.
- **Files:** `apps/app/src/features/admin/plans.tsx`, `apps/app/messages/en/errors.json`, `apps/app/messages/en/admin.json`.
- **Acceptance:** Free shows "Watermark on exports: on".
- **Tests:** app unit test.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### A-43 · Publishing a stale library draft can't drop a promoted answer  (WP-A11)
- **Sources:** LEAD-001 · FM-41 (rebase part; full library depth → D-35) · verify-backend §3 "LEAD-001"
- **Problem:** a draft opened from v1; a promotion publishes v2 (`Library.publishDictionaryEntries`, `Library.java:295-322`) past the open draft; publishing the draft makes v3 without the promoted entry (`Library.java:240-262`, no base check); nothing warns. Same for the project dictionary (`Decisions.java:109-111`).
- **Why it matters:** breaks "nothing silently dropped"; undoes a governance action (high).
- **Change and approach:** store the draft's base version; on publish, if a newer version exists: for dictionaries, auto-merge additive entries from the newer versions (promotions are additive) and show what was merged; otherwise refuse `409 draft_stale` with a "rebase on latest" action (3-way: keep mine / take theirs per entry). Promotions also write into an open draft when one exists. The editor shows "a newer version was published since you started".
- **Files:** `services/api/.../library/Library.java`, `services/api/.../boq/Decisions.java`, a new Flyway migration (next free version, e.g. `V24__preset_draft_base.sql`; draft base version column), `packages/api/openapi.yaml` (`draft_stale`, rebase op) + `npm run api:gen`, `apps/app/src/features/library/*`, `apps/app/messages/en/library.json`.
- **Acceptance:** `docs/review/repro/verify-backend/s10-stale-draft.mjs` scenario: v3 contains both `lib-entry-1` and the promoted entry; a conflicting rule-set draft gets 409 and can be rebased.
- **Tests:** scenario `library-publish.test.ts` (stale dictionary draft, stale rule-set draft).
- **Effort:** M · **Depends on:** — · **Risk:** merge semantics for rule sets — refuse rather than merge.

#### A-44 · Project default presets: pickers, "newer version" badge, move to latest, archived-default warning  (WP-A11)
- **Sources:** LEAD-002 · FM-12, FM-13 · DEC-44 · verify-backend §3 "LEAD-002"
- **Problem:** project defaults are version ids stored at creation (`ProjectPresets.java:24-31`, `BoqInputs.java:33-52`); no picker in project settings (FM-12); a v2 of the firm rule set never reaches House A; BoQs show no "newer version"; no warning when a default is archived (FM-13).
- **Why it matters:** a firm-wide standard change silently splits live projects by start date (high).
- **Change and approach:** default pickers (rule set, classifications, dictionaries; version select with "latest" marker) at project creation and in project settings (`PATCH /projects/{id}` already accepts `defaults`); `newerVersionAvailable` on preset inputs of BoQs and project defaults (like models); "Use newer" per BoQ input and a bulk "Move working BoQs to the latest" in the preset's where-used; a warning badge when a default preset is archived. Pinning stays (BR-07).
- **Files:** `services/api/.../project/ProjectPresets.java`, `boq/BoqInputs.java`, `boq/BoqAccess.java`, `packages/api/openapi.yaml` (fields + bulk op) + `npm run api:gen`, `apps/app/app/(app)/[org]/projects/new/page.tsx`, `apps/app/app/(app)/[org]/projects/[projectId]/settings/page.tsx`, `apps/app/src/features/boqs/setup-tab.tsx`, `apps/app/src/features/library/*` (where used), `docs/product/features/F02-projects.md`, `F10-library.md`, `docs/domain/business-rules.md` BR-07, `apps/app/messages/en/projects.json` (fixes the PRD-024 "change them per project" promise).
- **Acceptance:** `s11-frozen.mjs` scenario: House A shows "v2 available"; moving it gives v2 to new BoQs; existing BoQs move only by explicit action; an archived default shows a warning.
- **Tests:** scenarios `projects.test.ts`, `library.test.ts`; app unit tests for the pickers.
- **Effort:** L · **Depends on:** — · **Risk:** contract change across three parts — one commit (contract-changes.md).

#### A-45 · One explicit default per preset kind; draft saves never change it  (WP-A11)
- **Sources:** LEAD-008 (default part; publish approval → D-27) · DEC-45 · verify-backend LEAD-008 (stronger)
- **Problem:** with two starred rule sets new projects get the one most recently *edited* (`ProjectPresets.java:25` `ORDER BY updated_at DESC`); saving a draft (`Library.java:236`) flips it.
- **Why it matters:** silent, order-dependent firm default.
- **Change and approach:** an explicit `org_default` per kind (radio "Default for new projects"), set by library editors, audited (`preset.default_set`); starring stays a favourite marker; migration picks today's effective default.
- **Files:** a new Flyway migration (next free version), `services/api/.../project/ProjectPresets.java`, `library/Library.java`, `packages/api/openapi.yaml` + `npm run api:gen`, `apps/app/src/features/library/*`, `docs/product/features/F10-library.md`, `F02-projects.md`.
- **Acceptance:** `s16-starred.mjs` scenario: saving a draft of another starred set doesn't change new projects' defaults.
- **Tests:** scenario `library.test.ts`.
- **Effort:** M · **Depends on:** A-44 · **Risk:** migration must reproduce today's choice.

#### A-46 · With approval required, people who can't approve share only saved versions  (WP-A11)
- **Sources:** LEAD-004 · DEC-42 · verify-backend §3 "LEAD-004"
- **Problem:** with `approvalRequired` + `fourEyes`, an estimator creates a pinned link to the working draft (`201`); the public API shows `revisionStatus: "draft"` and the unreviewed 999 edit with its engine value; `share` key granted to lead/estimator/approver regardless (`ProjectAccess.java:48`).
- **Why it matters:** the firm's deliberate control is bypassed in two clicks (high).
- **Change and approach:** when the org has `approvalRequired`, `ShareLinks.create` allows `pinned` to a working revision and `latest_working`-style modes only for lead/approver; others may pin saved (issued) versions or use `latest_issued`; new org setting `shareOnlySavedVersions` applies it to everyone; the share dialog explains the restriction. F18 §1 defers to F09.
- **Files:** `services/api/.../boq/ShareLinks.java`, `project/ProjectAccess.java`, org settings (`org/*`), `packages/api/openapi.yaml` + `npm run api:gen`, `apps/app/src/features/shares/share-dialog.tsx`, `apps/app/src/features/settings/general-settings.tsx`, `docs/product/features/F18-share-links.md`, `F09-review-approve-issue.md`, `docs/domain/permissions.md`.
- **Acceptance:** `s06-approval.mjs` scenario: estimator → 403 `approval_required_for_share` on a working pin; approver allowed; saved-version pin allowed.
- **Tests:** scenario `shares.test.ts`, `permissions.test.ts` rows.
- **Effort:** M · **Depends on:** — · **Risk:** existing working links stay valid (no retroactive revoke) — document.

### Phase B — architecture, refactor and test foundations

Remove duplicated logic, make boundaries explicit, and give the numbers independent tests. Phase B packages do not
change quantities; any baseline difference is a regression unless the item says otherwise.

#### B-01 · Engine result invariants checked on every result  (WP-B1)
- **Sources:** FM-111 · ENG-003, ENG-004, ENG-008 (follow-up) · 01 §4
- **Problem:** nothing asserts unique question ids, unique line keys, parts summing to the whole, or that the result matches its schema before it leaves the engine; ENG-003 surfaced only as a Postgres PK violation.
- **Why it matters:** contract violations become opaque ingest failures or silent wrong numbers.
- **Change and approach:** an `invariants.py` run at the end of `get_boq` (unique question ids and line keys; per-element breakdown sums within tolerance; every element in ≤ 1 item line of a family unless claimed or warned — A-20; stats consistent with lines); in tests and CI it raises, in production it logs an error entry and the worker reports `result_invalid` (non-retryable).
- **Files:** `engine/ifc_boq/invariants.py` (new), `engine/ifc_boq/pipeline.py`, `engine/ifc_boq/worker.py`, `engine/tests/conftest.py` (strict mode on).
- **Acceptance:** all engine tests and the full compare-baseline engine layer run with invariants on and pass.
- **Tests:** unit tests feeding broken results.
- **Effort:** M · **Depends on:** A-24, A-25, A-20 · **Risk:** an invariant that real models violate legitimately — log-only in production.

#### B-02 · Property-based tests for the evaluator and breakdowns; an adversarial IFC corpus in the engine tests  (WP-B1)
- **Sources:** ENG-027 · 01 ENG-027
- **Problem:** none of ENG-001…011 was covered; tests prove the authors' paths.
- **Why it matters:** regressions in numbers pass CI.
- **Change and approach:** add `hypothesis` (dev dependency) with properties for `expr.py` (Unicode literal round trip, step rounding, null semantics, parse/print idempotence) and for every breakdown kind (sum of parts = whole); add S11–S14-style malformed files (small, generated or licence-clean) under `engine/tests/fixtures/adversarial/` with expected outcomes (error code, no crash).
- **Files:** `engine/requirements-dev.txt` or `engine/pyproject.toml`, `engine/tests/test_expr.py`, `engine/tests/test_breakdowns.py` (new), `engine/tests/fixtures/adversarial/`.
- **Acceptance:** properties run in < 60 s; each adversarial file has an asserted outcome.
- **Tests:** themselves.
- **Effort:** M · **Depends on:** A-22, A-23, A-24, A-31, A-32 · **Risk:** none.

#### B-03 · Independent oracles: Duplex hand values from geometry, unit assertions, tests that can fail  (WP-B1)
- **Sources:** QS-021, ENG-027 · DEC-23, DEC-34
- **Problem:** `HAND_BOQ` walls use the engine's own method (`26.861 / 0.417`, `test_duplex.py:27-28`; `engine-validation.md:42`); the Duplex test ignores `unit` (`:75-76`); `test_certification_samples.py:80-84` passes when all totals are 0; `tests/scenarios/sheet.test.ts:221-222` cannot fail; `test_diff.py:27` compares to captured engine output.
- **Why it matters:** "reproduces the hand BoQ" reads as validation but is circular for walls.
- **Change and approach:** re-derive every Duplex wall row of `HAND_BOQ` from length × height − openings by hand (documented derivation next to each row; A-09 already did the party walls); assert units; make the certification test fail on zero totals; rewrite the tautological scenario assertion; give `test_diff.py` hand-built expected diffs.
- **Files:** `engine/tests/test_duplex.py`, `engine/tests/test_certification_samples.py`, `engine/tests/test_diff.py`, `tests/scenarios/sheet.test.ts`, `docs/testing/engine-validation.md`.
- **Acceptance:** each changed test fails when the engine output is perturbed by 1 % (mutation check by hand); Duplex test green.
- **Tests:** themselves.
- **Effort:** M · **Depends on:** A-09 · **Risk:** a hand value disagreeing with the engine reveals a real defect — then it becomes a new item, not a tolerance change.

#### B-04 · `verify-quantities` and a fast compare-baseline subset as CI gates  (WP-B1)
- **Sources:** QS-021, ENG-027 · 04 Appendix
- **Problem:** the review's independent checks live only in `docs/review/tools/`; CI never runs them.
- **Why it matters:** the quantity defects Phase A fixed can come back.
- **Change and approach:** move `verify_quantities.py` into `engine/tests/independent/` (keep the review wrapper calling it), run it in the `engine` CI job on the small samples that are licence-clean to fetch in CI (S01–S05, S09 via `fetch-samples.sh` with SHA checks, cached); add a CI step running `compare-baseline --layer engine --only S01-default S02-default S03-default S04-default S05-default S09-default` against `docs/review/baseline/`. `--strict` once all KNOWN rows are FIXED.
- **Files:** `.github/workflows/ci.yml`, `engine/tests/independent/` (new), `docs/review/tools/verify-quantities`, `docs/review/tools/compare_baseline.py`, `docs/testing/README.md`.
- **Acceptance:** CI fails when a check row fails or the subset differs.
- **Tests:** CI run.
- **Effort:** M · **Depends on:** B-03, A-02, A-03, A-09, A-10, A-17 (the items that turn the KNOWN rows FIXED) · **Risk:** sample download flakiness — cache by SHA.

#### B-05 · Shared contract and scenario suites runnable against the local stack  (WP-B2)
- **Sources:** FM-80 · ENG-028 · roadmap #1
- **Problem:** the contract/scenario suites run only inside `NativeWorkerTest` (they need `SuiteSupport`, test sources only); a developer can't run them against `npm run local:up`.
- **Why it matters:** every exit check in this plan needs them quickly.
- **Change and approach:** a `tests/support` target that provisions accounts through the local stack's admin/setup links (like `docs/review/repro/make-account.mjs`) and runs `npm run test:contract` / `test:scenarios` against `http://localhost:8080`; document `BOQLET_TARGET=local`; keep the Java harness path.
- **Files:** `tests/support/*`, `tests/run.mjs`, `tests/vitest.config.ts`, `scripts/local.mjs` (a `local:suites` command), `services/api/src/test/java/com/boqlet/suite/SuiteSupport.java`, `docs/testing/README.md`, `docs/development/commands.md`.
- **Acceptance:** `npm run local:up && npm run local:suites -- --filter permissions` passes locally.
- **Tests:** themselves.
- **Effort:** M · **Depends on:** — · **Risk:** shared state between runs — each run creates its own orgs.

#### B-06 · Browser coverage restored: Library editors, viewer, notifications, admin, wizard, axe and pseudo-locale  (WP-B2)
- **Sources:** FM-81, FM-110 (gate) · UX-042 (gate part; fixes → C-56) · 06 §4
- **Problem:** `apps/app/e2e-java` has 14 specs; no axe, no `en-XA`; the wizard covers the suggested path only; P53 removed 106 mock tests.
- **Why it matters:** UI regressions and a11y gates are unguarded; Phase C changes a lot of UI.
- **Change and approach:** add e2e-java specs for each area; an axe sweep over the 40 screens of `docs/review/repro/ux/crawl.mjs` with a "known violations" allow-list (shrunk by C-56); a pseudo-locale run (`en-XA`) checking no raw keys/overflow on core screens.
- **Files:** `apps/app/e2e-java/*.spec.ts`, `apps/app/package.json` (`@axe-core/playwright` dev dep), `docs/testing/README.md`.
- **Acceptance:** `BOQLET_BROWSER_SMOKE=1` run passes; the axe gate fails on a new serious/critical violation.
- **Tests:** themselves.
- **Effort:** L · **Depends on:** B-05 · **Risk:** suite time — keep under the smoke budget or add a nightly job.
- **Split (2026-11-25):** WP-B2 did the gates (the axe sweep with its known list and the `en-XA` check, `e2e-java/sweep.spec.ts`); the area specs are B-06b in WP-B2b.

#### B-07 · UI performance gate and the F08-AC4 timing  (WP-B2)
- **Sources:** FM-36 · ENG-007 (gate part) · nfr.md TS-002/TS-006
- **Problem:** no automated UI performance budget; F08-AC4 (change-report timing) not automated; search on 3,950 lines froze the page 3.3 s.
- **Why it matters:** performance regressions on large BoQs are invisible.
- **Change and approach:** an e2e-java perf spec on a generated large BoQ (per-element rule on S08) measuring first row, search input latency (long tasks), and change-report time; budgets in `docs/architecture/nfr.md`; nightly CI job (not a deploy gate).
- **Files:** `apps/app/e2e-java/perf.spec.ts` (new), `.github/workflows/ci.yml` (nightly), `docs/architecture/nfr.md`.
- **Acceptance:** budgets recorded; the job fails when exceeded.
- **Tests:** itself.
- **Effort:** M · **Depends on:** B-05 · **Risk:** noisy timings — use medians of 3.

#### B-08 · `NativeWorkerTest` tolerant of load  (WP-B2)
- **Sources:** ENG-028 · DEC-07 · 00-context §4
- **Problem:** under load `permissions.test.ts` P9 hit its 60 s test timeout and `browserSmokeAgainstJava` its overall limit (`NativeWorkerTest.java:441`); both passed on a quiet re-run.
- **Why it matters:** false reds block deploys (every green push deploys, P51); CI runners have 2 CPUs.
- **Change and approach:** per-test timeouts scaled by an env factor (`BOQLET_TEST_TIME_FACTOR`), the overall smoke limit derived from the number of specs, and a single automatic retry of a test that failed only by timeout (reported as flaky).
- **Files:** `services/api/src/test/java/com/boqlet/api/NativeWorkerTest.java`, `tests/vitest.config.ts`, `apps/app/playwright.java.config.ts`, `docs/testing/README.md`.
- **Acceptance:** a run with `stress-ng`-style background load (or 2 CPUs) passes; a genuine failure still fails.
- **Tests:** CI.
- **Effort:** S · **Depends on:** — · **Risk:** hiding real slowness — flaky reports are listed in the CI summary.

#### B-09 · CI gates and supply-chain scanning  (WP-B3)
- **Sources:** ENG-028 · FM-116
- **Problem:** deploy doesn't need the `local` job (`ci.yml:151`); actions pinned by tag; no Dependabot, CodeQL, pip-audit, npm audit; engine tested on Python 3.12 only (docs claim 3.10–3.13); perf suite never runs.
- **Why it matters:** CI is the only gate before the only environment (P51).
- **Change and approach:** deploy `needs` every job including `local`; pin actions by SHA; `.github/dependabot.yml` (npm, pip, maven, actions); CodeQL (JS/TS, Java, Python); `pip-audit -r engine/requirements.txt` and `npm audit --omit=dev` as failing steps; engine matrix 3.10 and 3.13 (3.12 stays the deploy one); `BOQLET_API_PERF` nightly.
- **Files:** `.github/workflows/ci.yml`, `.github/dependabot.yml` (new), `.github/workflows/codeql.yml` (new), `docs/testing/README.md#ci`.
- **Acceptance:** a PR with a vulnerable prod dependency fails; matrix green.
- **Tests:** CI.
- **Effort:** M · **Depends on:** — · **Risk:** longer CI — matrix jobs in parallel.

#### B-10 · Static analysis: ruff and mypy on the engine, Error Prone or SpotBugs on Java, stricter app TypeScript  (WP-B3)
- **Sources:** ENG-028
- **Problem:** no Python linter/type checker config; no Java static analysis; `noUncheckedIndexedAccess` off in `apps/app/tsconfig.json`.
- **Why it matters:** cheap defect prevention in the code that produces numbers.
- **Change and approach:** `ruff` + `mypy` (strict on `engine/ifc_boq`, with a baseline of ignores to burn down) in `npm run test:engine`; Error Prone in `services/api/pom.xml`; turn on `noUncheckedIndexedAccess` in the app and fix the fallout.
- **Files:** `engine/pyproject.toml`, `scripts/run-engine.mjs`, `services/api/pom.xml`, `apps/app/tsconfig.json`, app sources.
- **Acceptance:** `npm run test` and `mvn verify` run the new checks green.
- **Tests:** themselves.
- **Effort:** L · **Depends on:** — · **Risk:** large mechanical diff — split per tool if needed.

#### B-11 · Exported workbooks verified in LibreOffice in CI  (WP-B3)
- **Sources:** FM-45
- **Problem:** workbooks are checked with openpyxl only (F12-AC1 partial).
- **Why it matters:** formulas, protection and print setup may not survive a real spreadsheet app.
- **Change and approach:** a CI step converting exported workbooks (Duplex run, frozen version, change report) with `soffice --headless --convert-to pdf` and recalculating formulas (`--convert-to xlsx` round trip + openpyxl check of SUBTOTAL values); keep the manual Excel check in the release checklist.
- **Files:** `.github/workflows/ci.yml`, `engine/tests/test_export_xlsx.py` (LibreOffice-marked test), `docs/testing/README.md`.
- **Acceptance:** CI converts without errors; recalculated totals equal the engine totals.
- **Tests:** itself.
- **Effort:** S · **Depends on:** — · **Risk:** LibreOffice install time — cache.

#### B-12 · One definition of a group subtotal  (WP-B4)
- **Sources:** ENG-015 · verify-backend §3 "ENG-015" (low)
- **Problem:** subtotals in `boq-sheet/model.ts:158-173`, `RunReads.java:111-127`, `export_xlsx.py:169-177,215-225`; sheet and Excel agree on quantities, but Java's grouped `/lines?groupBy` gives `0` (not null) and counts excluded units; the sheet's line count includes excluded lines, Excel's doesn't.
- **Why it matters:** latent drift; API clients see different numbers.
- **Change and approach:** define the subtotal in `docs/domain/business-rules.md` (null when no line measured; excluded lines out of units, sums and counts); fix Java (`coalesce` removal, unit count over included lines) and the sheet's count; shared test vectors (JSON) used by Vitest, JUnit and pytest.
- **Files:** `apps/app/src/features/boq-sheet/model.ts`, `services/api/.../boq/RunReads.java`, `engine/ifc_boq/export_xlsx.py`, `fixtures/subtotals.json` (new), tests in all three.
- **Acceptance:** the three implementations pass the same vectors.
- **Tests:** the shared vectors.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### B-13 · Item-text preview and slot rename go through the engine  (WP-B4)
- **Sources:** ENG-017 · FM-42
- **Problem:** `library/classification/item-text.ts:35` (`[^{}]*` vs engine `templates.py:8` `[^{}]+`, `String(q)` vs `fmt(round(v,3))`); `library/shared/doc.ts:48` renames `p.<slot>` by regex across the document, including string literals, `from` unescaped; "Reads as" needs a preview run (FM-42 partial).
- **Why it matters:** preview differs from the result; a rename can corrupt formulas (rule 4).
- **Change and approach:** rpc ops `item-text-sample` (fills a template from a sample element or placeholders, no preview run) and `expr-rename` (AST-based); Java endpoints; the client calls them and drops its copies.
- **Files:** `engine/ifc_boq/rpc.py`, `engine/ifc_boq/templates.py`, `engine/ifc_boq/expr.py`, `services/api/.../library/*`, `packages/api/openapi.yaml` + `npm run api:gen`, `apps/app/src/features/library/classification/item-text.ts`, `item-text-box.tsx`, `library/shared/doc.ts`.
- **Acceptance:** "Reads as" shows engine-formatted text without a preview run; renaming slot `a` doesn't touch `"a"` inside a string literal.
- **Tests:** engine rpc tests; app unit tests.
- **Effort:** M · **Depends on:** A-22 · **Risk:** rpc latency in the editor — debounce.

#### B-14 · Reviewer eligibility comes from the API  (WP-B4)
- **Sources:** ENG-016 · DEC-27 · verify-backend ENG-016
- **Problem:** `version-dialogs.tsx:126` filters stored `lead`/`approver`; Java accepts the effective role (org owners/admins act as lead); org admins who aren't project members aren't in `/projects/{id}/members` at all.
- **Why it matters:** UI offers a different set than the server enforces.
- **Change and approach:** `GET /revisions/{id}/reviewer-candidates` (or `canReview` per member including org admins/owners) computed by `ProjectAccess`; the dialog uses it.
- **Files:** `services/api/.../project/ProjectAccess.java`, `boq/Boqs.java`, `packages/api/openapi.yaml` + `npm run api:gen`, `apps/app/src/features/versions/version-dialogs.tsx`.
- **Acceptance:** an org admin listed as project estimator, and one not in the project, appear as candidates.
- **Tests:** scenario `versions-roles.test.ts`.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### B-15 · One job-polling hook, one CSV writer, the app reads the unit registry  (WP-B4)
- **Sources:** ENG-030, ENG-010 (app part) · verify-backend ENG-030
- **Problem:** polling copied 4× (`api/hooks/diffs.ts:31-37`, `exports.ts:35-40`, `library.ts:172-177`, `exports/edits-import.tsx:34`) with different delays; two CSV writers (both BOM + formula-defusing, different quoting); unit tables in `edit-dialogs.tsx:55`, `library/shared/vocab.ts:108`, `messages/en/units.json`.
- **Why it matters:** fixes land in one copy only.
- **Change and approach:** `useJob(jobId)` hook; a `Csv` utility in Java used by `ExportController` and `AdminController`; the app imports the unit registry from `@ifc-boq/types` (A-28) for unit choices and labels.
- **Files:** `apps/app/src/api/hooks/*`, `apps/app/src/features/exports/edits-import.tsx`, `services/api/.../boq/ExportController.java`, `admin/AdminController.java`, `services/api/.../http/Csv.java` (new), `apps/app/src/features/boq-sheet/edit-dialogs.tsx`, `apps/app/src/features/library/shared/vocab.ts`.
- **Acceptance:** one implementation each; existing tests green.
- **Tests:** unit tests for `useJob` and `Csv`.
- **Effort:** S · **Depends on:** A-28 · **Risk:** none.

#### B-16 · Legacy OIDC/Keycloak path removed (owner to confirm)  (WP-B4)
- **Sources:** ENG-029 · DEC-62 · verify-backend ENG-029 (documented rollback path)
- **Problem:** `identity/OidcConfiguration.java`, `IdentityFilter.java`, `ProviderSessionRevocations.java`, `apps/app/src/auth/adapters/keycloak.tsx` (174 lines) and the `legacy-identity` compose profile stay as a rollback path (`docs/operations/auth-and-deploys.md:19`, `pilot.md:19,37`).
- **Why it matters:** a second auth path to secure and test; readers can't tell which is live.
- **Change and approach:** remove the code, the compose profile and the docs' rollback section, plus the provider-revocation scheduler; keep migration history. **If the owner declines** (DEC-62): keep it, add a test that boots it, and mark it "rollback only" in code and docs.
- **Files:** `services/api/.../identity/OidcConfiguration.java`, `IdentityFilter.java`, `ProviderSessionRevocations.java`, `apps/app/src/auth/adapters/keycloak.tsx`, `ops/pilot/compose.yaml:52-78`, `ops/local/compose.yaml`, `docs/operations/auth-and-deploys.md`, `docs/operations/pilot.md`, `docs/decisions.md` (record).
- **Acceptance:** build, tests and the local stack work without the OIDC path; ArchUnit green.
- **Tests:** existing auth tests.
- **Effort:** S · **Depends on:** — · **Risk:** removes a rollback path — owner confirmation is the gate.

#### B-17 · Spec corrections that need no code  (WP-B4)
- **Sources:** UX-047, UX-045 (guidelines part), PRD-007 · FM-23, FM-49, FM-57, FM-68 · DEC-66…DEC-69 · section 3.5
- **Problem:** design-system.md lists components that don't exist and screens.md claims search (UX-047); design-guidelines "Still to supply: wordmark SVG" stale since P56; overview marks O1/O3 "Built" while accuracy is unvalidated (PRD-007); F04 (FM-23), F13 (FM-49), plans-and-limits (FM-57), F18 (FM-68) disagree with the decided behaviour.
- **Why it matters:** agents build from these docs (CLAUDE.md: the code wins, fix the doc).
- **Change and approach:** edit the docs per section 3.5; mark each design-system component built / not built; delete the unused `apps/app/src/components/ui/select.tsx` or note it.
- **Files:** `docs/development/design-system.md:45-46`, `docs/product/screens.md:73`, `docs/development/design-guidelines.md:276`, `docs/product/overview.md`, `docs/product/features/F04-boq-and-runs.md`, `F13-notifications.md`, `F18-share-links.md`, `docs/product/plans-and-limits.md`.
- **Acceptance:** each listed doc says what the code does or what is decided.
- **Tests:** none (docs).
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### B-18 · The line list without traces; traces on demand; compression; a non-blocking search  (WP-B5)
- **Sources:** ENG-007 · verify-backend ENG-007
- **Problem:** `api/hooks/sheet.ts:16-31` loads every page of `/runs/{id}/lines` (20,000 per page) with `trace.{formula,params,elements,steps}` (Duplex 41 lines = 104 KB, S08 40 lines = 974 KB, 3,950 lines 3.33 MB); Java sends no `Content-Encoding`; search re-filters and re-colours the viewer synchronously (3.3 s long task).
- **Why it matters:** memory and time to first row grow with element count; a 200k-element model ≈ 50 MB of JSON.
- **Change and approach:** `/runs/{id}/lines` returns summaries (element count, ids for the viewer as a compact array or a separate `/runs/{id}/line-elements` stream) and the full trace via the existing `/lines/by-key` when a line is opened; `server.compression` for `application/json` (and check Traefik on the pilot); debounce search and use `useDeferredValue`; viewer recolour batched. Update `docs/review/tools/compare_baseline.py`'s stack fetch to request traces explicitly so the stack layer still compares them.
- **Files:** `services/api/.../boq/RunReads.java`, `packages/api/openapi.yaml` + `npm run api:gen`, `services/api/src/main/resources/application.yml`, `apps/app/src/api/hooks/sheet.ts`, `apps/app/src/features/boq-sheet/sheet.tsx`, `line-detail.tsx`, `apps/app/src/features/viewer/*`, `docs/review/tools/compare_baseline.py`.
- **Acceptance:** S08 per-element BoQ lines payload < 15 % of today; gzip on; typing in search never blocks > 100 ms (B-07 gate).
- **Tests:** contract test for the new shape; B-07 perf spec.
- **Effort:** M · **Depends on:** B-07 · **Risk:** the viewer needs element ids per line — provide them compactly.

#### B-19 · Server-side grouping and windowing above a threshold  (WP-B5c)
- **Sources:** FM-29
- **Problem:** the sheet groups in the browser; Java supports `groupBy`/`level` but no client uses it.
- **Why it matters:** F06 promises server grouping above 20,000 lines.
- **Change and approach:** above a line-count threshold the sheet requests grouped levels and pages within an expanded group; the subtotal definition from B-12 is used server-side.
- **Files:** `apps/app/src/api/hooks/sheet.ts`, `apps/app/src/features/boq-sheet/*`, `services/api/.../boq/RunReads.java`.
- **Acceptance:** a 25,000-line BoQ opens with groups collapsed and the first rows < 2 s on the dev machine.
- **Tests:** scenario `sheet.test.ts` for grouped pages; B-07 perf.
- **Effort:** L · **Depends on:** B-12, B-18 · **Risk:** edits and co-editing on windowed data — keep line edits keyed by line key.

#### B-20 · No N+1 queries in BoQ and revision views  (WP-B5b)
- **Sources:** ENG-031
- **Problem:** `BoqAccess.java:103-106` (view per BoQ), `:130-138` (query per model input), `:140` `runs.require`, `:153-157` `pending()` (reads every question id and rebuilds the snapshot), reviewers/comments lookups; `permissions()` calls `orgs.require` twice.
- **Why it matters:** slow lists on busy projects.
- **Change and approach:** batch-load newer versions and pending state per list; cache `pending` on the revision (invalidated by decisions/overrides/manual-item triggers).
- **Files:** `services/api/.../boq/BoqAccess.java`, `boq/Boqs.java`, a migration if a cached column is added.
- **Acceptance:** list of 50 BoQs issues a constant number of queries (test with a query counter).
- **Tests:** JUnit with a datasource proxy counter.
- **Effort:** M · **Depends on:** — · **Risk:** cache invalidation — derive from triggers.

#### B-21 · One 429 code with `Retry-After` everywhere  (WP-B5)
- **Sources:** FM-77
- **Problem:** `NativeCredentials.java:56,221` `auth_throttled` without `Retry-After`; `RateLimits.java:41-47` `rate_limited` with it.
- **Why it matters:** clients can't back off uniformly (api-conventions).
- **Change and approach:** `auth_throttled` keeps its code (contract stability) but sends `Retry-After`; document both in `docs/architecture/api-conventions.md` and the contract.
- **Files:** `services/api/.../identity/NativeCredentials.java`, `packages/api/openapi.yaml` + `npm run api:gen`, `docs/architecture/api-conventions.md`.
- **Acceptance:** throttled sign-in carries `Retry-After`.
- **Tests:** `NativeAuthTest`.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### B-22 · Parse memory bounded: meshes streamed to the sidecar, `too_complex` before OOM  (WP-B6b)
- **Sources:** ENG-025 · FM-82
- **Problem:** `parse.py:372` keeps every trimesh until the end; S07 (13.6 MB) peaks at 1.6 GB; pilot limits 4 GB queue / 2 GB interactive / 1.5 GB http.
- **Why it matters:** larger Revit IFC4 models can OOM-kill the worker without a clear error.
- **Change and approach:** compute per-element metrics as meshes are built, write meshes to `meshes.npz` incrementally and drop them; a memory budget check that fails the job with `too_complex` when the projected peak exceeds the worker limit; a CI memory test on S07 (cached).
- **Files:** `engine/ifc_boq/parse.py`, `engine/ifc_boq/geometry.py`, `engine/ifc_boq/worker.py`, `engine/tests/test_pilot_capacity.py`.
- **Acceptance:** S07 peak < 50 % of today; all baseline numbers unchanged within 1e-6.
- **Tests:** memory test (tracemalloc/RSS) on S07.
- **Effort:** L · **Depends on:** — · **Risk:** later stages that need meshes (federation overlaps, viewer export) must read the sidecar.

#### B-23 · Parse CPU: volume once, vectorised hull, cached property reads, parallel post-processing  (WP-B6b)
- **Sources:** ENG-026 · FM-82
- **Problem:** S06 profile: `run_geometry` 83.5 s of 106.6; trimesh mass properties 13.7 s, `fix_winding` 13 s, `oriented_box` 14.8 s (pure-Python hull 5.4 s), `pset_dict` 7 s; target ≤ 5 min for medium models (measured 9 min NBU MEP).
- **Why it matters:** O1 "in minutes"; processing minutes are billed.
- **Change and approach:** compute `volume` once per mesh; replace `_hull2d.half` with `scipy.spatial.ConvexHull`/trimesh; cache property reads per type; parallelise post-processing per element with a process pool sized by `nproc`.
- **Files:** `engine/ifc_boq/parse.py:334-386`, `engine/ifc_boq/geometry.py`.
- **Acceptance:** S06 parse ≤ 60 % of today on the same machine; baseline numbers unchanged within 1e-6.
- **Tests:** `test_mesh_repair.py`, compare-baseline.
- **Split (2026-11-27):** WP-B6 did the first part (trimesh's mass properties once per mesh, commit 643e625); the process pool and the S06 target are WP-B6b's (DEC-124).
- **Declined (2026-12-03, G-033):** the vectorised hull and the property-read cache, measured at under 1 % of S06's parse CPU (DEC-352).
- **Effort:** M · **Depends on:** B-22 · **Risk:** process-pool memory on 2-CPU pilot — cap workers.

#### B-24 · Spatial index for the overlap check  (WP-B6)
- **Sources:** FM-90
- **Problem:** `federation.py:126,371-379` sorts boxes by min x and sweeps: quadratic for long elements along x.
- **Why it matters:** large federations slow down.
- **Change and approach:** an R-tree / grid over boxes (`rtree` or a numpy grid); same overlap results.
- **Files:** `engine/ifc_boq/federation.py`, `engine/requirements.txt` (if `rtree`).
- **Acceptance:** F01 overlap set identical; a synthetic 50k-box case ≥ 10× faster.
- **Tests:** `test_federation.py` equality test.
- **Effort:** S · **Depends on:** — · **Risk:** none.

### Phase C — UX, design and flows

For casual users and power users. Mostly app code; items that touch the engine or the contract say so. Baseline
changes are limited to the export items in WP-C5 and the sample/preset items (stack layer unaffected unless noted).

#### C-01 · Full-height BoQ workspace: sticky top bar, one-line header, grid fills the rest  (WP-C1)
- **Sources:** UX-003, UX-026, UX-027 · DEC-16 · verify-frontend §3 "UX-003" (high)
- **Problem:** at 1440×900 the grid starts at y ≈ 595 px with 9 rows visible (465 px / 13 rows after collapsing); stacked: project title, project tabs, BoQ header, status line, BoQ tabs, banner, a 4-line note with its own "Add line", five filter selects, search/toolbar; the top bar is static (`components/shell/app-shell.tsx`), the grid `h-[max(24rem,calc(100dvh-24rem))]` (`sheet.tsx:1066`) scrolls inside a scrolling page; the toolbar reflows between BoQs and widths; the bulk bar pushes the grid down (497 → 559 px).
- **Why it matters:** a spreadsheet for people who read numbers all day shows less than a printed page.
- **Change and approach:** app layout `h-dvh` with `flex-1 min-h-0` grid; sticky top bar; one-line BoQ header (name · state · counts · actions) with tabs on the same row or directly under; the note becomes a dismissible one-line InfoBar (server-side preference, P54 Q55); filters become a filter bar with chips and a popover; fixed toolbar order (Undo · Add line · Excel · Model · Columns) collapsing into "⋯" below 1280 px; remove the note's duplicate "Add line"; bulk bar replaces the filter row or floats at the grid bottom with `aria-live` count.
- **Files:** `apps/app/src/components/shell/app-shell.tsx`, `apps/app/app/(app)/[org]/projects/[projectId]/boqs/[boqId]/page.tsx`, `apps/app/src/features/boqs/boq-header.tsx`, `apps/app/src/features/boq-sheet/sheet.tsx`, `apps/app/messages/en/boqs.json`.
- **Acceptance:** ≥ 20 rows visible at 1440×900 with the note collapsed; one scroll container; toolbar identical across BoQs; no layout shift when ticking a row.
- **Tests:** e2e-java layout spec (row count, single scroll container); app unit tests for the InfoBar preference.
- **Effort:** L · **Depends on:** — · **Risk:** regressions in focus and keyboard flow — C-04 follows in the same package.

#### C-02 · An always-visible status gutter replaces the hidden Source column  (WP-C1)
- **Sources:** UX-001, UX-044 · FM-104 (sheet part) · DEC-47
- **Problem:** `sheet.tsx:273` turns `source` off when the 3D split is on (TF-107), so DERIVED/MANUAL tags vanish (flagged lines show "—"); at 1024/768 the Source column is cut off.
- **Why it matters:** status the product promises to show (design-system principle 5) is hidden by default.
- **Change and approach:** an 18 px status gutter next to the line number (icon + tag, `aria-label`, tooltip with the word) reusable on the share page (C-26); Storey hides first when narrow; below 1280 hide Item/Storey by default, keep No., Description, Qty, Unit and the gutter.
- **Files:** `apps/app/src/features/boq-sheet/sheet.tsx`, a `StatusGutter` component (with C-54 `StatusTag`), `apps/app/messages/en/boqs.json`.
- **Acceptance:** with 3D on at 1440 and at 1024, every TO CONFIRM/DERIVED/MANUAL line shows its mark; axe clean.
- **Tests:** app unit test; e2e-java at 1024 and 1440.
- **Effort:** M · **Depends on:** C-01 · **Risk:** none.

#### C-03 · Line detail as a resizable drawer over the 3D pane; descriptions keep their width  (WP-C1)
- **Sources:** UX-008, CAS-031, QS-019 · DEC-16
- **Problem:** with detail open the description shrinks to ~14 characters (256 px; 160 px with 3D on); the detail makes the page 5,984 px tall; 3D on by default squeezes descriptions to ~12–20 characters.
- **Why it matters:** the description is the QS's main column; comparing a line with its explanation is the core check (O3).
- **Change and approach:** detail is a resizable right drawer with its own scroll that overlays the 3D pane (no third column); grid keeps ≥ 55 % width; the selected row's description wraps to 2 lines; the split ratio and "3D open" are remembered per user; first visit opens with a narrow 3D pane.
- **Files:** `apps/app/src/features/boq-sheet/line-detail.tsx`, `sheet.tsx`, `apps/app/src/features/viewer/model-viewer.tsx`.
- **Acceptance:** at 1440 with 3D and detail open, description column ≥ 320 px; page height = viewport.
- **Tests:** e2e-java widths.
- **Effort:** M · **Depends on:** C-01 · **Risk:** none.

#### C-04 · Keyboard: no focus jump on load, a "Skip to the sheet" link, visible separator focus, one Tab stop per toolbar  (WP-C1)
- **Sources:** UX-002, UX-024 · DEC-50 · verify-frontend §3 "UX-002" (dev-only today)
- **Problem:** `useRefocusWhenLost` (`lib/focus.ts:16-35`) guards with a `mounted` ref that StrictMode defeats (focus lands on "Generate again" in `next dev`); the treegrid is Tab stop 38; the resize separator has no focus ring (WCAG 2.4.7).
- **Why it matters:** keyboard users cross the whole chrome every visit; an accidental Enter could start a run.
- **Change and approach:** compare the previous dependency value instead of a mount flag and refocus only after user-initiated changes; second skip link "Skip to the sheet" plus `g s`/`g q` shortcuts listed on `?`; `focus-visible:ring-2 ring-ring` on the separator; filter row as `role="toolbar"` with roving tabindex.
- **Files:** `apps/app/src/lib/focus.ts`, `apps/app/src/features/boqs/boq-header.tsx`, `apps/app/src/features/boq-sheet/sheet.tsx`, `apps/app/src/components/shell/app-shell.tsx`.
- **Acceptance:** dev and prod: focus stays on body after load; the sheet is reachable in ≤ 3 Tab stops via the skip link; separator shows a ring.
- **Tests:** jsdom test of the hook under StrictMode (template `docs/review/repro/verify-frontend/strictmode-focus.cjs`); e2e-java keyboard spec.
- **Effort:** S · **Depends on:** C-01 · **Risk:** none.

#### C-05 · While the first run is in progress the sheet shows a skeleton, not "Generate the BoQ"  (WP-C1)
- **Sources:** UX-037
- **Problem:** `RunFigures` (`boqs/[boqId]/page.tsx:148-158`) shows `sheet.empty` whenever no run has stats, even during the first run.
- **Why it matters:** contradictory message on the very first BoQ.
- **Change and approach:** skeleton grid with "Generating… lines appear when the run finishes" while a run is active.
- **Files:** `apps/app/app/(app)/[org]/projects/[projectId]/boqs/[boqId]/page.tsx`, `apps/app/messages/en/boqs.json`.
- **Acceptance:** first run shows the skeleton; later runs keep the previous sheet.
- **Tests:** app unit test.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### C-06 · Sortable headers, density switch, column resize and a "Wrap text" (three-line clamp) toggle  (WP-C2)
- **Sources:** UX-007, UX-048 · FM-30 · DEC-46
- **Problem:** no `aria-sort` or sort handlers; `ROW = 32` fixed (`sheet.tsx:50`) while `--row-height-compact` 28 / `--row-height-comfortable` 36 exist unused; Columns menu toggles visibility only; item texts one line (F06 three-line clamp missing; density switch untracked).
- **Why it matters:** estimators look for the biggest quantities, unclassified or edited lines.
- **Change and approach:** sort within groups (grouped order stays default) with `aria-sort`; density segmented control in the Columns menu (persisted per user); drag-to-resize with double-click auto-fit (persisted per BoQ); "Wrap text" toggle using `line-clamp-3`, the virtualiser measuring row heights.
- **Files:** `apps/app/src/features/boq-sheet/sheet.tsx`, `model.ts`, `apps/app/app/globals.css` (tokens), `apps/app/messages/en/boqs.json`, `docs/product/known-limitations.md` (remove the clamp/density rows when done).
- **Acceptance:** sort by quantity within groups; density switch changes row height; wrapped rows virtualise correctly.
- **Tests:** app unit tests for sort comparator and persistence; e2e-java.
- **Effort:** M · **Depends on:** C-01 · **Risk:** variable row heights in the virtualiser — use `measureElement`.

#### C-07 · Group the sheet by storey or by "measured as" without a classification  (WP-C2)
- **Sources:** CAS-008 · DEC-58
- **Problem:** without a classification "Group by" offers only "No grouping" (`sheet.tsx:600-607`); the Excel is one "Unclassified" section.
- **Why it matters:** a flat 42-line list is not what a casual user sends; the good-looking grouping hides behind a Demo preset.
- **Change and approach:** built-in grouping options Storey and "Measured as" (rule label) in the sheet and the Excel export's `groupBy` (engine export groups by the same keys; classification never changes numbers); wizard step 2 offers "Use simple trade sections" (C-35).
- **Files:** `apps/app/src/features/boq-sheet/sheet.tsx`, `model.ts`, `engine/ifc_boq/export_xlsx.py` (groupBy storey/rule), `packages/api/openapi.yaml` (`groupBy` values) + `npm run api:gen`.
- **Acceptance:** an unclassified BoQ groups by storey in sheet and Excel with subtotals (B-12 definition).
- **Tests:** export test; app unit test.
- **Effort:** M · **Depends on:** B-12 · **Risk:** none.

#### C-08 · Pending edits and answers: a clear "apply" state, never a mystery  (WP-C2)
- **Sources:** CAS-005 · DEC-38
- **Problem:** after an edit the header says "Inputs changed since this run… Generate again"; Save version turns dashed; new lines say "NEXT RUN"; regenerations took 6–47 s.
- **Why it matters:** spreadsheet-minded users don't expect to regenerate (root of CAS-002).
- **Change and approach:** one banner "3 edits, 1 answer not applied yet — Apply now (regenerate)" with the list on hover/expand; Save version's disabled reason visible next to it (C-52); edits already show their value in the sheet (as today). F06 documents the flow.
- **Files:** `apps/app/src/features/boqs/boq-header.tsx`, `apps/app/src/features/boq-sheet/sheet.tsx`, `apps/app/messages/en/boqs.json`, `docs/product/features/F06-boq-sheet.md`.
- **Acceptance:** after an edit the banner names what is pending; one click regenerates; Save version explains why it waits.
- **Tests:** app unit tests.
- **Effort:** S · **Depends on:** A-41 · **Risk:** none.

#### C-09 · Command palette and global search (⌘K / Ctrl+K)  (WP-C2)
- **Sources:** UX-021 · FM-31 · DEC-75
- **Problem:** no global search or command palette; screens.md lists search; tracked as FE-034.
- **Why it matters:** with many projects, BoQs and presets everything is click-through.
- **Change and approach:** shadcn Command (cmdk) on ⌘K/Ctrl+K and a top-bar search field: projects, BoQs, models, presets, settings pages; actions in context ("Generate again", "Export Excel", "Go to questions"); a Java search endpoint over names the user can see (membership-filtered).
- **Files:** `apps/app/src/components/shell/*`, `apps/app/src/components/ui/command.tsx` (new, via `npm run ui:add -w @ifc-boq/app`), `services/api/.../org/*` (search), `packages/api/openapi.yaml` + `npm run api:gen`.
- **Acceptance:** ⌘K finds a BoQ by name across projects; results respect membership (isolation test).
- **Tests:** scenario `isolation.test.ts` row for search; e2e-java.
- **Effort:** M · **Depends on:** — · **Risk:** leaking names across tenants — reuse `ProjectAccess` filters.

#### C-10 · "How it is calculated" shows each element's measured inputs and where they came from  (WP-C3)
- **Sources:** QS-011 · verify-engine QS-011
- **Problem:** line detail shows "[area] area (main) = 11" per element (`line-detail.tsx:273-285`); the measure log holds the substance ("volume 4.587 m3 from PSet_Revit_Dimensions.Volume … / 0.417 = 11 m2") but measure-stage entries carry only `guid`, so `RunReads.java:140` (by `lineKey`) never selects them.
- **Why it matters:** a QS can't see whether a number came from the file or the geometry — exactly what QS-001/003/004 needed.
- **Change and approach:** per element: each input's source (set.property or geometry), value, the geometry value when different, the decision that chose it (A-06); link the element's measure-stage log entries (select by guid).
- **Files:** `apps/app/src/features/boq-sheet/line-detail.tsx`, `services/api/.../boq/RunReads.java`, `engine/ifc_boq/measure.py` (structured provenance per input), `packages/types/src/engine.ts` + codegen.
- **Acceptance:** Duplex foundation wall detail shows "volume 4.587 m³ from PSet_Revit_Dimensions.Volume · thickness 0.417 from layer set"; the measure log entries for its elements are listed.
- **Tests:** engine test for provenance fields; app unit test.
- **Effort:** M · **Depends on:** A-06, B-18 · **Risk:** trace size — provenance is fetched with the line (by key), not in the list.

#### C-11 · Line-detail numbers rounded and with units  (WP-C3)
- **Sources:** UX-031
- **Problem:** element shares "5.250625", total "12.483345" without unit; log entries "m2" vs sheet "m²".
- **Why it matters:** the explanation looks less trustworthy than the sheet.
- **Change and approach:** format shares with the line's unit and 3 decimals; render units in log text through one `unitLabel()` (registry, A-28).
- **Files:** `apps/app/src/features/boq-sheet/line-detail.tsx`, `apps/app/src/i18n/engine-message.ts`.
- **Acceptance:** no unformatted numbers in line detail.
- **Tests:** app unit test.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### C-12 · Change summary counts what it hides  (WP-C3)
- **Sources:** CAS-024
- **Problem:** "Lines changed 2" lists one; the other is under the default 1 % threshold (`changes/model.ts:3,45`; `changes-tab.tsx:155`).
- **Why it matters:** looks like a bug.
- **Change and approach:** "2 changed (1 under 1 % hidden — show)".
- **Files:** `apps/app/src/features/changes/changes-tab.tsx`, `apps/app/messages/en/boqs.json`.
- **Acceptance:** counts reconcile.
- **Tests:** `changes/model.test.ts`.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### C-13 · The review screen shows who made each edit and when  (WP-C3)
- **Sources:** LEAD-021
- **Problem:** `review-tab.tsx:102-112` renders key, value, reason only; `LineOverride.createdBy` is in `GET /boqs/{id}/overrides`.
- **Why it matters:** reviewers query the submitter about someone else's edit.
- **Change and approach:** author name and time per edit.
- **Files:** `apps/app/src/features/versions/review-tab.tsx`.
- **Acceptance:** each edit shows author and time.
- **Tests:** app unit test.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### C-14 · The Changes tab for everyone who can view the BoQ (refines P54 Q44 — owner to confirm)  (WP-C3)
- **Sources:** LEAD-020 · FM-39 · DEC-60
- **Problem:** `boqs/[boqId]/page.tsx:61-64` hides Changes without `seeAudit`/`editBoqs`; the API allows viewers (`POST /runs/{id}/compare` → 202).
- **Why it matters:** read-only managers most want to see what changed.
- **Change and approach:** show Changes read-only to viewers; update `screens.md` S12d and note the refinement in `docs/decisions.md`. If the owner declines: document "editors only" and close.
- **Files:** `apps/app/app/(app)/[org]/projects/[projectId]/boqs/[boqId]/page.tsx`, `docs/product/screens.md`, `docs/domain/permissions.md`.
- **Acceptance:** viewer sees the Changes tab and the report.
- **Tests:** scenario `versions-roles.test.ts`; e2e-java viewer.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### C-15 · Questions in plain words, with their effect  (WP-C4)
- **Sources:** CAS-013, UX-030
- **Problem:** "3 × IfcWall 'Party Wall …': the thickness stated in the file and the geometry disagree by ‑16 % to ‑10 % (e.g. 0.55 m from material layer set vs 0.493 m measured)", "PSet_Revit_Dimensions.Volume", negative percentages, "Used 171 times. — 171 elements", both SUGGESTED and RECOMMENDED, pre-selected radio counted as unanswered (P54 Q60 says a click accepts it), "Not used by the current rules" — then why ask.
- **Why it matters:** questions are the main human-in-the-loop task; users guess "recommended".
- **Change and approach:** message templates: "The file says 0.55 m thick; the geometry measures 0.49 m (−10 %). Which should we use?"; list the affected lines and the size of the change (from the engine's what-if per option where cheap, else the line names); one label "Suggested"; pset names in a Details disclosure; one count; questions with no effect move to an "FYI" group collapsed by default.
- **Files:** `apps/app/src/features/questions/questions-tab.tsx`, `apps/app/src/i18n/engine-message.ts`, `apps/app/messages/en/questions.json`, `engine.json`, `engine/ifc_boq/measure.py` (affected line keys per question).
- **Acceptance:** contradiction questions read as above; "Not used" questions are under FYI.
- **Tests:** app unit tests for message rendering; pseudo-locale run.
- **Effort:** M · **Depends on:** A-04 · **Risk:** none.

#### C-16 · Name questions can always be answered: synonyms, "Not relevant", suggestions from IFC data  (WP-C4)
- **Sources:** CAS-004, QS-022, PRD-006 (answerability part) · FM-98 · DEC-14, DEC-32 · verify-engine CAS-004 (parent terms exist; search finds nothing)
- **Problem:** term search has no synonyms ("damp", "laminat", "bitumen" → no match although `membrane`, `finish`, `air_gap` exist); blocking name questions have no "Leave it" (`questions-tab.tsx:262-265`); placeholder names ("Air", "Default") block; S07 61 blocking names; abbreviations (Ext, Int, Ptn) not recognised.
- **Why it matters:** hours of answering before "complete"; wrong guesses persist in the dictionary.
- **Change and approach:** term search over labels, synonyms and translations per locale (dictionary type gets `aliases` per term, types first); "Not relevant for this BoQ" answer mapping to an explicit `unspecified` term (non-blocking, logged, never silent); placeholder names default to `unspecified` with an FYI question; suggestions pre-filled from IFC data (IsExternal, class, material category) and the top 3 term matches as chips; seed dictionary gains common abbreviations and the missing everyday terms (damp-proof course/membrane, laminate, vinyl, bitumen, render, screed…).
- **Files:** `packages/types/src/dictionary.ts` + codegen, `presets/dictionaries/global-seed.json`, `engine/ifc_boq/names.py`, `apps/app/src/features/questions/*`, `apps/app/messages/en/questions.json`, `docs/product/guides/dictionaries.md`.
- **Acceptance:** S09 names answerable without guessing; "Air" non-blocking by default; S07 blocking name count drops (record the new number).
- **Tests:** engine names tests (aliases, abbreviations, placeholders); app unit tests.
- **Effort:** L · **Depends on:** A-26 · **Risk:** seed changes move baseline question counts (expected; list them).

#### C-17 · Answer dialog: who answered before, which BoQs it affects, and a notice when replacing a colleague's answer  (WP-C4)
- **Sources:** LEAD-007, ENG-032 · DEC-43
- **Problem:** overwriting another estimator's answer gives no warning; `dryRun` returns only reopened revisions; the "not applied" banner names nobody; decisions apply project-wide to every BoQ (as F05 specifies).
- **Why it matters:** silent tug-of-war; surprising cross-BoQ effects.
- **Change and approach:** when the existing decision is someone else's: "Erin answered aluminium on 23 Nov — replace?"; show "applies to N BoQs in this project" from the dry run; notify the BoQs' estimators (`decision.replaced`); banner names who changed what. F05 notes the scope.
- **Files:** `services/api/.../boq/Decisions.java` (dry run: previous decision, affected BoQs; notification), `packages/api/openapi.yaml` + `npm run api:gen`, `apps/app/src/features/questions/*`, `apps/app/messages/en/questions.json`, `notifications.json`, `docs/product/features/F05-questions-and-decisions.md`.
- **Acceptance:** `s13-overwrite.mjs` scenario: warning shown, previous author notified.
- **Tests:** scenario `questions.test.ts`.
- **Effort:** M · **Depends on:** — · **Risk:** none.

#### C-18 · Decisions page in human sentences  (WP-C4)
- **Sources:** UX-028
- **Problem:** Question column `contradiction:volume:IfcWall:Party Wall…`, Answer `reported`.
- **Why it matters:** the audit trail of the firm's answers is unreadable.
- **Change and approach:** reuse the Questions tab's sentence and option labels (store the question's message code/params with the decision or re-render from the latest run); `label-caps` headers; CSV keeps ids plus a readable column.
- **Files:** `apps/app/src/features/decisions/decisions-table.tsx`, `services/api/.../boq/Decisions.java` (message params), `apps/app/messages/en/questions.json`.
- **Acceptance:** decisions read like the questions; CSV has both.
- **Tests:** app unit test.
- **Effort:** S · **Depends on:** C-15 · **Risk:** none.

#### C-19 · Questions filtered and grouped by model  (WP-C4)
- **Sources:** FM-25
- **Problem:** `questions-tab.tsx:50` filters by state and kind only.
- **Why it matters:** federated projects split questions by discipline.
- **Change and approach:** a Model chip filter and "group by model"; question → model from element GUIDs (engine adds `modelIds` per question).
- **Files:** `engine/ifc_boq/pipeline.py`, `packages/types/src/engine.ts` + codegen, `apps/app/src/features/questions/questions-tab.tsx`.
- **Acceptance:** F01 questions filter by S07/S08.
- **Tests:** app unit test; engine test.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### C-20 · One status line: "complete", what's left to check, and accurate badge text  (WP-C4)
- **Sources:** PRD-015, CAS-023 · DEC-24 · verify-product PRD-015 (low)
- **Problem:** "41 lines · 3 to confirm … ✓ COMPLETE" next to "QUESTIONS 2"; the tab badge counts all open questions (colour distinguishes blocking) but its sr-only text says "questions to answer" for non-blocking ones.
- **Why it matters:** users can't tell done from not done.
- **Change and approach:** status reads "Complete · 3 lines need a quantity · 2 optional questions" (or "No blocking questions" wording per BR-10); badge sr-only text distinguishes blocking from optional.
- **Files:** `apps/app/src/features/boqs/boq-header.tsx`, `apps/app/app/(app)/[org]/projects/[projectId]/boqs/[boqId]/page.tsx:108-113`, `apps/app/messages/en/boqs.json`.
- **Acceptance:** status line and badge text agree; screen reader announces blocking vs optional.
- **Tests:** app unit test.
- **Effort:** S · **Depends on:** A-19 · **Risk:** none.

#### C-21 · A print-ready workbook and a watermark that means something  (WP-C5)
- **Sources:** CAS-003 (print part; PDF → D-40), QS-016 (print part), PRD-026, CAS-029 · DEC-17
- **Problem:** no sheet has orientation, fit-to-page, print titles, print area or footer; BoQ columns ≈ 184 characters wide; the printout is 6 portrait pages with quantities on a different page; the Free watermark is one deletable cell (`export_xlsx.py:259-260`, Cover!A19).
- **Why it matters:** every send-out needs manual page setup; the watermark is no upgrade lever.
- **Change and approach:** BoQ sheet landscape, fit to 1 page wide, print titles = header row, print area = visible columns, footer "project · BoQ · version · page x of y"; Calculation/Lines similar; with `exportWatermark` the header/footer carries "Made with boqlet (Free plan)" on every printed page and the share page shows a small note (F12 / plans-and-limits define it).
- **Files:** `engine/ifc_boq/export_xlsx.py`, `engine/tests/test_export_xlsx.py`, `docs/product/features/F12-exports.md`, `docs/product/plans-and-limits.md`, `apps/app/src/features/shares/public-share.tsx`.
- **Acceptance:** openpyxl reads the page setup; LibreOffice (B-11) prints the Duplex BoQ on 2 landscape pages with repeated headers.
- **Tests:** export test for page setup; B-11 check.
- **Effort:** S · **Depends on:** — · **Risk:** Cover!A19 cell removal changes `xlsx-cells` in Free-plan exports (none in the baseline — engine layer has no plan).

#### C-22 · "Issue" and "Working" export profiles  (WP-C5)
- **Sources:** PRD-012, CAS-015 · FM-120 · DEC-40 · verify-product PRD-012 (line key already hidden)
- **Problem:** the workbook a client receives shows BoQ!A2 with the version-UUID chain (VER-007), visible Log (220–650 rows), Questions (codes like `inconsistent_winding`), Inputs (sha256, ids), Calculation; Cover has no firm or client, a raw ISO timestamp, "Locale en"; one export profile in the API (`openapi.yaml:1366-1375`).
- **Why it matters:** firms strip it by hand before every tender.
- **Change and approach:** contract first: `profile: issue | working` on the export request; `issue` = Cover (firm name, client, project, BoQ, version, readable date in the org's format) + BoQ (+ optional Calculation), no Log/Questions/Inputs, no internal ids in row 2; hidden line-key column and `_boqlet` stay (round trip); defaults per DEC-40; the Exports tab and share dialog offer both.
- **Files:** `packages/api/openapi.yaml` + `npm run api:gen`, `services/api/.../boq/BoqExports.java`, `boq/ExportController.java`, `engine/ifc_boq/export_xlsx.py`, `engine/ifc_boq/worker.py`, `apps/app/src/features/exports/exports-tab.tsx`, `apps/app/src/features/shares/share-dialog.tsx`, `apps/app/messages/en/boqs.json`.
- **Acceptance:** an issue workbook has 2–3 visible sheets and imports back through the edits import; working unchanged.
- **Tests:** export tests per profile; scenario `edits-import.test.ts` with an issue workbook.
- **Effort:** M · **Depends on:** C-21, A-34 · **Risk:** contract change — Java, app and engine in one commit.

#### C-23 · Item numbers in Ref as numbers; shipped classifications carry example item texts  (WP-C5)
- **Sources:** QS-016 (Ref/No./item texts part)
- **Problem:** Ref repeats the group code on every line ("A.01"); the item number is in J "No." as text (`export_xlsx.py:207-208` `data_type = "s"`); no shipped code list has item texts (`grep -c itemText` → 0), so descriptions read "Wall, <Revit type>, 417 mm".
- **Why it matters:** a bill needs item numbers to refer to and texts a contractor can price.
- **Change and approach:** Ref = position/item number (numeric where it is a number, text for dotted codes), group code on group rows only; add illustrative (non-licensed, own-words) item texts to `demo-trades` and `acme-cost-codes` (rule 8: no standard text).
- **Files:** `engine/ifc_boq/export_xlsx.py`, `presets/classifications/demo-trades/*`, `presets/classifications/acme-cost-codes/*`, `engine/tests/test_export_xlsx.py`, `engine/tests/test_item_texts.py`.
- **Acceptance:** S05-house BoQ has numeric positions and item texts; the Duplex test unaffected (quantities).
- **Tests:** export and item-text tests.
- **Effort:** S · **Depends on:** — · **Risk:** baseline xlsx cells and line descriptions change in configs using these classifications (expected).

#### C-24 · Split lines get distinguishing descriptions  (WP-C5)
- **Sources:** CAS-025, QS-016 (duplicate descriptions) · verify-engine CAS-025 (S05-standard 6 groups; S07 Timber Clad pair differing in hidden `is_external`)
- **Problem:** two "Edge formwork to slabs" lines (8.78 / 6.11 m²); four "Paint to plasterboard wall surfaces" in S05-standard; S07 two "Wall, Wall - Timber Clad, 202 mm" lines differing only in a hidden key.
- **Why it matters:** duplicate texts can't be priced apart; look like duplicates.
- **Change and approach:** when two lines of one rule share a description, append the distinguishing line-key parts in words (slab type, storey, side, "external"/"internal") through the item-text template; deterministic, no line-key change.
- **Files:** `engine/ifc_boq/rules.py` (description disambiguation), `engine/ifc_boq/templates.py`, `presets/rules/as-modelled.json` (label parts), `engine/tests/`.
- **Acceptance:** no two lines in any baseline run share a description within a rule.
- **Tests:** engine test; compare-baseline lists only description changes.
- **Effort:** S · **Depends on:** C-23 · **Risk:** descriptions change in the baseline (expected; line keys and quantities identical).

#### C-25 · Share page line detail: readable setting names, model names, correct element counts  (WP-C6)
- **Sources:** UX-009, UX-046, VER-001, VER-002 · DEC-28
- **Problem:** `public-share.tsx:248-256` passes `slots={{}}` (settings shown as `wall_unit`, `wall_recess_mode`) and an empty `modelNames` (elements as `01a2079c`); the formula shows raw syntax; share 3D says "Model 1" and "0 elements of this line" for a line with 3.
- **Why it matters:** clients see developer identifiers; trust in the traceable number drops.
- **Change and approach:** the public API returns slot labels and model names for the shared run (no internal ids); reuse the in-app `settingLabel()`; formula in readable form only (as-written behind a disclosure, or omitted for public); fix the element count wiring in the share viewer.
- **Files:** `apps/app/src/features/shares/public-share.tsx`, `services/api/.../boq/PublicShares.java`, `packages/api/openapi.yaml` + `npm run api:gen`, `apps/app/src/features/viewer/*`.
- **Acceptance:** share line detail matches in-app labels; element list shows model names; 3D shows the right count.
- **Tests:** `public-share.test.tsx`; scenario `shares.test.ts`.
- **Effort:** M · **Depends on:** — · **Risk:** never expose internal ids — test asserts no UUIDs in the payload.

#### C-26 · Share sheet: line numbers, status marks with a legend, phone-safe cells, virtualised  (WP-C6)
- **Sources:** UX-010, CAS-016 · FM-67, FM-104 (share part) · DEC-71
- **Problem:** share page shows Description/Unit/Quantity only — flagged lines "—" without explanation, no item numbers; on a phone an edited line's quantity cell (`whitespace-nowrap` from `ui/table.tsx:85`) pushes quantities off-screen; plain table (not virtualised).
- **Why it matters:** clients can't tell unmeasured from zero or refer to a line; large BoQs slow.
- **Change and approach:** No. column and the status gutter (C-02) with a one-line legend; `whitespace-normal` on the quantity cell; virtualise above 500 lines.
- **Files:** `apps/app/src/features/shares/public-share.tsx`, `apps/app/src/components/ui/table.tsx` (cell override).
- **Acceptance:** 390 px edited share shows quantities; flagged lines say "to confirm".
- **Tests:** `public-share.test.tsx`; e2e-java at 390 and 1280.
- **Effort:** S · **Depends on:** C-02 · **Risk:** none.

#### C-27 · Share page header per the guidelines; watermark kept off the detail; "show edits" option  (WP-C6)
- **Sources:** UX-045, CAS-028 · DEC-26, DEC-41
- **Problem:** plain mono header (guidelines: wordmark, colour block, display title); the WORKING watermark runs under the line-detail text; edits always show "Edited (measured: 44.91)" (P54 Q52), no choice; F18 §2 contradicts P54 Q52.
- **Why it matters:** first impression for the client; contractors may not want to show the measured value.
- **Change and approach:** header with `Poster` + `Wordmark` + display title; watermark confined to the table at lower opacity or a "WORKING VERSION" banner; share dialog option "Show edit marks and the measured value" (default on, P54 Q52), stored on the link; F18 §2 corrected.
- **Files:** `apps/app/src/features/shares/public-share.tsx`, `share-dialog.tsx`, `services/api/.../boq/ShareLinks.java`, `PublicShares.java`, a Flyway migration (link option), `packages/api/openapi.yaml` + `npm run api:gen`, `docs/product/features/F18-share-links.md`.
- **Acceptance:** a link with the option off shows plain quantities; header matches the guidelines.
- **Tests:** scenario `shares.test.ts`; `public-share.test.tsx`.
- **Effort:** M · **Depends on:** C-25 · **Risk:** none.

#### C-28 · Setting a password signs you in; validation is inline  (WP-C7)
- **Sources:** PRD-022, CAS-019, UX-032 · DEC-20
- **Problem:** after "Set your password" the user lands on an empty sign-in (no confirmation, email not prefilled; setup links don't carry `email`, `native.tsx:165`); the 15-character rule is enforced by the browser bubble (form not `noValidate`).
- **Why it matters:** a "did it work?" moment and an unstyled, unlocalised error in the first minute.
- **Change and approach:** the set-password endpoint returns a session (respecting P22 takeover) and redirects to onboarding/invite; `noValidate` with inline "12 / 15 characters" validation; the sign-up page shows which email the link is for.
- **Files:** `services/api/.../identity/NativeAuthController.java`, `apps/app/src/auth/adapters/native.tsx`, `native-links.tsx`, `apps/app/app/(public)/sign-up/*`, `apps/app/messages/en/auth.json`, `packages/api/openapi.yaml` + `npm run api:gen`.
- **Acceptance:** sign-up → onboarding without a second sign-in; inline validation localised.
- **Tests:** `NativeAuthTest`; e2e-java `sign-up.spec.ts`.
- **Effort:** S · **Depends on:** — · **Risk:** session takeover rules (P22) must still apply.

#### C-29 · Onboarding: country and currency pickers; "web address" derived from the name  (WP-C7)
- **Sources:** CAS-007, CAS-020, PRD-023 · DEC-20
- **Problem:** free-text `maxLength={3}` currency and `maxLength={2}` country (`onboarding/page.tsx:95,98`): "Ireland" → IR (Iran), "Au" → AU; ADDRESS prefilled "000" (`orgs/slug.ts:15`) reads as a postal address.
- **Why it matters:** wrong defaults unnoticed.
- **Change and approach:** searchable pickers with names (Intl display names) for country and currency; "Web address (boqlet.com/…)" derived silently from the name, editable behind "Change".
- **Files:** `apps/app/app/(app)/onboarding/page.tsx`, `apps/app/src/features/orgs/*`, `apps/app/messages/en/orgs.json`.
- **Acceptance:** typing "Ireland" selects IE; empty name gives no "000".
- **Tests:** app unit tests.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### C-30 · Invite colleagues during onboarding (or don't promise it)  (WP-C7)
- **Sources:** PRD-024, CAS-021, UX-033 · FM-05 · DEC-20
- **Problem:** "You can invite colleagues next" (`orgs.json:15`) but the next screen is the wizard; FL-1 step 3 specifies the step.
- **Why it matters:** broken promise on the first screen; team plans live on invitations.
- **Change and approach:** optional "Invite colleagues" step after org creation when the plan has > 1 seat (emails + org role, skip); on 1-seat plans the sentence says "You can invite colleagues from Settings › Members when your plan allows".
- **Files:** `apps/app/app/(app)/onboarding/page.tsx`, `apps/app/src/features/orgs/*`, `apps/app/messages/en/orgs.json`.
- **Acceptance:** Team-plan org can invite in onboarding; Free copy honest.
- **Tests:** e2e-java `orgs.spec.ts`.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### C-31 · Joining from an invitation in one step  (WP-C7)
- **Sources:** LEAD-012
- **Problem:** invitation link → "Sign in to accept" (primary) → small "Set up your invited account" link → set password → sign in again → invitation → Accept (five screens); the email doesn't name inviter, role or product (`EmailDelivery.java:120`; `invite/[token]/page.tsx:86-94`).
- **Why it matters:** new starters get stuck or reset a password they never had.
- **Change and approach:** for an address without an account the main button is "Create your account": name + password + accept in one step; email names inviter, org, role and one line about boqlet.
- **Files:** `apps/app/app/(public)/invite/[token]/page.tsx`, `apps/app/src/auth/adapters/native.tsx`, `services/api/.../org/Invitations.java`, `mail/EmailDelivery.java`, `packages/api/openapi.yaml` + `npm run api:gen`.
- **Acceptance:** invitation → member of the org in 1 screen; email content as specified.
- **Tests:** e2e-java invite flow; scenario `orgs.test.ts`.
- **Effort:** M · **Depends on:** C-28 · **Risk:** none.

#### C-32 · New members see who to ask, not "Create your first project"; an org setting for who may create projects  (WP-C7)
- **Sources:** LEAD-013 · DEC-72
- **Problem:** `[org]/page.tsx:79-95` shows the owner's empty state to anyone with no visible projects; any member can create projects.
- **Why it matters:** stray projects that count against `activeProjects`.
- **Change and approach:** member empty state "You haven't been added to a project yet — ask {admins}" (+ private sample for training); org setting `projectCreation: everyone | leads_and_admins` (default everyone); `permissions.md` updated.
- **Files:** `apps/app/app/(app)/[org]/page.tsx`, `services/api/.../project/Projects.java`, org settings, `packages/api/openapi.yaml` + `npm run api:gen`, `apps/app/src/features/settings/general-settings.tsx`, `docs/domain/permissions.md`.
- **Acceptance:** an invited estimator sees the member empty state; with the setting restricted, `POST /projects` → 403 for members.
- **Tests:** scenario `projects.test.ts`, `permissions.test.ts`.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### C-33 · The sign-in splash honours reduced motion  (WP-C7)
- **Sources:** PRD-028 · DEC-52
- **Problem:** a 5.3 s logo animation after each sign-in (`splash.tsx:10-13`); skippable by click/key; P22 single session and P56 splash are settled.
- **Why it matters:** friction and motion sensitivity.
- **Change and approach:** skip the animation (show the logo statically for ≤ 300 ms) under `prefers-reduced-motion: reduce`; nothing else changes.
- **Files:** `apps/app/src/components/shell/splash.tsx`, `splash.module.css`, `splash.test.tsx`.
- **Acceptance:** with reduced motion the splash takes ≤ 300 ms.
- **Tests:** `splash.test.tsx`.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### C-42 · Example presets hidden from customers; "Examples" and "Advanced" in the Library  (WP-C8)
- **Sources:** PRD-009, CAS-009, UX-036 · FM-121 · DEC-15, DEC-57
- **Problem:** every fresh org lists "ACME Ltd house rules", "Demo: as modelled, two slots changed", "Demo: small custom rule set", "ACME cost codes", "Demo: trade sections", "Duplex project answers" as system presets (`V5__Seed_system_presets.java:28,71` seeds `presets/**` by glob); Federation and Resolution sit beside the core three.
- **Why it matters:** looks unfinished; invites building on fake standards.
- **Change and approach:** a Flyway migration marks these presets `example` (ids unchanged); pickers, the wizard and BoQ dialogs hide examples unless "Show examples" is ticked; the Library lists them under a collapsed "Examples"; "Duplex project answers" is attached only to the sample project; Federation/Resolution under "Advanced" (`library/kinds.tsx:5`). Engine and CLI unchanged.
- **Files:** `services/api/src/main/java/db/migration/` or `src/main/resources/db/migration/` (new migration), `services/api/.../library/Library.java`, `boq/BoqInputs.java` (still accepts them — LEAD-015 policy is D-29), `apps/app/src/features/library/*`, `apps/app/src/features/setup/*`, `docs/product/features/F10-library.md`.
- **Acceptance:** fresh-org pickers show only As modelled (rule set), Uniclass 2015 (classification map), the global seed (dictionary) and the firm's own presets; `standard-style-example`, `acme-*`, `demo-*` and `project-duplex` appear only with "Show examples".
- **Tests:** scenario `library.test.ts`; e2e-java wizard.
- **Effort:** S · **Depends on:** — · **Risk:** stack baseline unaffected (fresh org defaults unchanged).

#### C-34 · The sample Duplex exists from org creation and is offered everywhere; its decisions are honest  (WP-C8)
- **Sources:** PRD-014, QS-017 · FM-11 (gap), FM-64 (part) · DEC-39, DEC-59
- **Problem:** "Try with a sample project" only on an empty dashboard (`[org]/page.tsx:85-99`); the wizard can't use it (gate hides the dashboard); criterion 12 ("on the sample Duplex") can't run; `SampleProjects.java:68-71` seeds two `contradiction … reported` decisions in the user's name.
- **Why it matters:** the best learning asset disappears; the audit credits people with decisions they never made.
- **Change and approach:** create the sample (not counted, `EntitlementService.java:147`) when the org is created; offer "Explore the sample" in the projects list, the Library preview picker and the wizard; seeded decisions attributed to a system actor "boqlet sample", and the party-wall contradiction left open with a note.
- **Files:** `services/api/.../project/SampleProjects.java`, `org/Orgs.java`, `apps/app/app/(app)/[org]/page.tsx`, `apps/app/src/features/projects/*`, `apps/app/src/features/library/*` (preview picker), `docs/product/scope-and-acceptance.md` (criterion 12 note).
- **Acceptance:** a fresh org has the sample before the wizard; decisions show the system actor; the sample shows the party-wall question.
- **Tests:** scenario `projects.test.ts`, `setup.test.ts`.
- **Effort:** M · **Depends on:** — · **Risk:** a sample parse job per new org (usage events with zero billed minutes, P54 Q62).

#### C-35 · Wizard: one click for the suggested setup, choices only, no embedded editors  (WP-C8)
- **Sources:** PRD-002, CAS-006, UX-004, UX-035 · FM-62 · DEC-13, DEC-39 · verify-product PRD-002 (fast path 28 s)
- **Problem:** the required wizard runs before any model exists ("Pick a project…" empty), lists ACME/Demo presets, shows formula textareas with Names/fx/code buttons and "1.05 = 5 %", embeds full classification and dictionary editors, offers a face choice that changes nothing; publishing the suggested path uses Free's single company-preset slot for an As-modelled clone.
- **Why it matters:** first impression is a configuration exercise; P18 assumed value the build can't deliver.
- **Change and approach:** start screen: "Use the suggested setup and start" (publishes in one click) or "Make it ours" (the steps); preview defaults to the sample (C-34); choices only, formulas behind a closed "Advanced" disclosure; percentages as `%` inputs; steps 2–3 become summary cards ("Use simple trade sections", "Import your code list…", "Teach names later") linking to the Library; hide no-effect questions; system examples hidden (C-42). An unchanged As-modelled publish doesn't consume a company-preset slot (the org default points at the system preset).
- **Files:** `apps/app/src/features/setup/*`, `apps/app/app/(app)/[org]/setup/*`, `apps/app/messages/en/setup.json`, `services/api/.../billing/EntitlementService.java` (slot rule), `docs/product/features/F16-setup-wizard.md`.
- **Acceptance:** new org → working dashboard in one click; engaged path previews on the sample; no formula visible unless Advanced is opened.
- **Tests:** e2e-java `accounts.spec.ts` (both paths); scenario `setup.test.ts`.
- **Effort:** M · **Depends on:** C-34, C-42 · **Risk:** P18 stays — the gate remains for those who don't click.

#### C-36 · Wizard as specified: names worth asking, suggested codes, "in progress by", "start separately"  (WP-C8b)
- **Sources:** FM-63, FM-64 · F16 status
- **Problem:** no "Suggest codes", names not filtered to those worth asking, no "setup in progress by {name}", no "Start separately"; v1-12 (first setup < 15 min) unverified.
- **Why it matters:** the wizard's engaged path is the 15-minute promise.
- **Change and approach:** names step lists only names that change a line on the preview model (from the run's name questions); "Suggest codes" maps the preview's lines to the chosen code list via the engine; a lock shows who is in setup; "Start separately" clones the draft. Run the v1-12 person check and record the time.
- **Files:** `apps/app/src/features/setup/*`, `engine/ifc_boq/rpc.py` (suggest codes), `services/api/.../library/*`, `docs/product/features/F16-setup-wizard.md`, `docs/product/scope-and-acceptance.md`.
- **Acceptance:** criterion 12 runs as written on the sample; timing recorded.
- **Tests:** e2e-java engaged path.
- **Effort:** L · **Depends on:** C-35 · **Risk:** scope — split "Suggest codes" into its own item if large.

#### C-36b · Wizard step 2: which item for which line, "Suggest codes"  (WP-C8c)
- **Sources:** FM-63 · F16 §2 · split from C-36 (DEC-171)
- **Problem:** step 2 is a summary card leading to the Library: no table of the switched-on items, no "Suggest codes", no item texts under the chosen codes.
- **Why it matters:** the engaged path's item numbers are the second third of the 15-minute promise.
- **Change and approach:** F16 §2 as written: one row per switched-on item (with elements in the preview model first, their counts), a code picker per row from the classification draft's code list, "Suggest codes" through an engine RPC that matches each row's label to the codes' short names (the user accepts or picks), one map rule per row (`match: {ruleId}`), the item text under each code filled from a sample line. Classification only: no quantity moves (rule 6).
- **Files:** `apps/app/src/features/setup/*`, `engine/ifc_boq/rpc.py`, `docs/product/features/F16-setup-wizard.md`.
- **Acceptance:** on the Duplex with an imported code list, "Suggest codes" proposes a code for most rows; accepted rows give the preview's lines their codes and texts.
- **Tests:** engine RPC test; e2e-java engaged path.
- **Effort:** M · **Depends on:** C-36 · **Risk:** none.

#### C-58b · The rest of the microcopy pass: the preset name, glossary tooltips  (WP-C12b)
- **Sources:** split from C-58 (WP-C12)
- **Problem:** As modelled is still named "As modelled (master template)"; "setting", "rule set" and "dictionary" have no glossary tooltip.
- **Change and approach:** rename the preset (a new version; every As modelled run echoes the name, so a recapture); a `Term` with the C-52 Tooltip on those words in the Library and the wizard.
- **Files:** `presets/rules/as-modelled.json`, `apps/app/src/features/library/*`, `apps/app/messages/en/*.json`.
- **Acceptance:** no "master template" in the app; the three words explain themselves on hover and focus.
- **Tests:** app unit test; baseline recapture.
- **Effort:** S · **Depends on:** C-52 · **Risk:** none.

#### C-37 · Wizard and sign-in in the poster language  (WP-C8)
- **Sources:** UX-034 · `docs/development/design-guidelines.md` (owner-confirmed, P41)
- **Problem:** the wizard is a plain working screen ("SCREEN 1 OF 10" + a 4-item side nav = two progress models); sign-in a bare centred form; the guidelines specify per-step shapes, "NO. 02 — HOW YOU MEASURE", a dimension-line progress and a poster beside the sign-in form. Onboarding already does it.
- **Why it matters:** expressive moments feel unfinished.
- **Change and approach:** reuse the onboarding frame (`Poster`, display title, `DimensionRule`) for the wizard header and sign-in; one progress model on one dimension line.
- **Files:** `apps/app/src/features/setup/setup-wizard.tsx`, `apps/app/app/(public)/sign-in/*`, existing `Poster`/`DimensionRule` components.
- **Acceptance:** wizard and sign-in match the guidelines' description.
- **Tests:** visual check; axe clean.
- **Effort:** S · **Depends on:** C-35 · **Risk:** none.

#### C-38 · One drop zone: drop IFC files, get models and versions; `.ifczip` accepted  (WP-C9)
- **Sources:** UX-012, PRD-025, CAS-022 · FM-17 · DEC-20
- **Problem:** an always-open "Model name / Discipline / Add model" form, then a second "Upload IFC" click; no drop zone (design-system lists one); `upload-button.tsx:60` `accept=".ifc"` and `upload.ts:7` `\.ifc$` while Java and the worker handle `.ifczip` (K5); the project overview empty state has no buttons.
- **Why it matters:** extra steps on the critical path.
- **Change and approach:** a drop zone per project ("Drop IFC files here or choose…"): each file creates a model named from the file (discipline detected, as today) and its first version; multiple files at once for federated sets; dropping onto an existing model row uploads a new version; `.ifc,.ifczip`; "Add empty model" in a secondary menu; empty-state CTA buttons.
- **Files:** `apps/app/src/features/models/upload-button.tsx`, `upload.ts`, `apps/app/src/features/models/*`, `apps/app/app/(app)/[org]/projects/[projectId]/*`, `apps/app/messages/en/models.json`, `projects.json`.
- **Acceptance:** drop two files → two models parsing; `.ifczip` uploads.
- **Tests:** app unit tests; e2e-java `main-flow.spec.ts`.
- **Effort:** M · **Depends on:** A-40 · **Risk:** none.

#### C-39 · Failed uploads have a reason and a next step; failed versions are visible and removable  (WP-C9)
- **Sources:** UX-011, CAS-010 · FM-19 (remove part; full list → D-32) · DEC-51
- **Problem:** FAILED pages show one sentence and no action; S13 says "could not be processed" (the specific `corrupt_file` text exists, A-32 provides the code); S14's longer hint isn't shown; failed versions use numbers and stay forever; the models list says "No version uploaded yet" after two failures; Needs you keeps "A parse job failed".
- **Why it matters:** users can't tell their file from the app, and can't clean up.
- **Change and approach:** error state with the specific reason and hint (codes from A-32) and actions "Upload a different file" (primary) and "Remove this version" (`DELETE /model-versions/{id}`, exists); models list row "v2 failed — file damaged"; failed versions labelled "failed attempt"; dismiss from Needs you; client-side STEP header sniff before upload.
- **Files:** `apps/app/src/features/models/*`, `apps/app/app/(app)/[org]/projects/[projectId]/models/*`, `apps/app/messages/en/models.json`, `errors.json`, `services/api/.../org/Attention.java` (dismiss).
- **Acceptance:** S13/S14 uploads show specific reasons with both actions; removing a failed version works.
- **Tests:** e2e-java `states.spec.ts`; scenario `model-lifecycle.test.ts`.
- **Effort:** M · **Depends on:** A-32 · **Risk:** none.

#### C-40 · File sizes and the size limit said plainly  (WP-C9)
- **Sources:** CAS-011, VER-004
- **Problem:** "Your plan's limit is reached: Model file size (MB), 62.06393051147461 of 50" in a toast, bell and email (`Models.java:165` unrounded MiB; `LimitAlerts.java:87`; `use-notification-text.ts:14`, `limit-dialog.tsx:59`); 65.1 MB on disk shown as 62.06 (MiB) against "50 MB"; a 74-byte file shows "SIZE 0 MB".
- **Why it matters:** looks broken; wrong idea ("limit reached" vs "file too big").
- **Change and approach:** one MB definition (decimal, as the plan table) everywhere; round to 1 decimal; message "This file is 65.1 MB; your plan allows files up to 50 MB" inline next to the upload; sizes < 0.1 MB shown in KB.
- **Files:** `services/api/.../model/Models.java`, `billing/LimitAlerts.java`, `apps/app/src/features/notifications/use-notification-text.ts`, `apps/app/src/components/errors/limit-dialog.tsx`, `apps/app/messages/en/notifications.json`, `models.json`.
- **Acceptance:** S10 on Free gives the message above; S14 shows "74 B".
- **Tests:** scenario `limits.test.ts`; app unit tests.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### C-41 · Model page: one plain summary, then the technical checks  (WP-C9)
- **Sources:** CAS-014, UX-040
- **Problem:** IFC class names (IfcFurnishingElement 61…), WARNING "Faces point inconsistently 57 elements", "Placeholder values 787", "Elements overlap 38 · 76 elements" (two numbers); READY and "View in 3D" each on their own row; header shows the setting "DETECT FROM THE FILE" instead of the detected discipline.
- **Why it matters:** worry without action.
- **Change and approach:** one summary line ("Usable: 3 checks may affect quantities — show") from the checks' quantity impact; plain class names (i18n map) with IFC name secondary; checks under "Technical checks"; labelled counts ("38 pairs · 76 elements"); one header row (title · READY · View in 3D · Generate a BoQ); "Structure (detected)".
- **Files:** `apps/app/src/features/models/*`, `apps/app/messages/en/models.json`, `engine/ifc_boq/` model summary (impact flag per check, if not present).
- **Acceptance:** Duplex version page shows the summary first.
- **Tests:** app unit tests.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### C-43 · Billing page: "Free" for free, every enforced limit, units  (WP-C10)
- **Sources:** PRD-027, UX-039, CAS-012 (display part) · DEC-21
- **Problem:** `billing-settings.tsx:84-88` shows "Price on request" for every plan including Free (no prices seeded, P57 — admin data); `LISTED` (`:20`) shows 8 of 11 entitlement keys; limit bars "{used} of {max}" without unit (`settings.json:107`); cells wrap ("No / limit").
- **Why it matters:** looks like a bug on a page about money.
- **Change and approach:** "Free" for a zero/no-price default plan; show every enforced limit (from `EntitlementCatalogue`); units on bars; `whitespace-nowrap`; one primary "Choose" on the recommended plan (C-53).
- **Files:** `apps/app/src/features/settings/billing-settings.tsx`, `apps/app/messages/en/settings.json`.
- **Acceptance:** Free card says "Free"; 11 limits listed.
- **Tests:** app unit test.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### C-44 · Limits shown before the wall: quota next to actions, reasons, archive in the dialog  (WP-C10)
- **Sources:** PRD-013
- **Problem:** the Free members page shows the invite form at Seats 1 of 1 (fails with 402); the project form can be filled before `402 activeProjects`; the limit dialog offers no "archive a project" or comparison; "Manage billing" calls a portal that echoes the return URL (`BillingController.java:59-69`).
- **Why it matters:** users do work, then hit a wall.
- **Change and approach:** quota next to the action ("1 of 1 projects"), disabled with the reason (C-52); limit dialog offers "Archive a project" (frees the slot, plans-and-limits) and the plan comparison; hide "Manage billing" until the provider interface reports a portal (D-15 stub says none).
- **Files:** `apps/app/src/features/settings/members-settings.tsx`, `apps/app/app/(app)/[org]/projects/new/page.tsx`, `apps/app/src/components/errors/limit-dialog.tsx`, `apps/app/src/features/settings/billing-settings.tsx`, `apps/app/src/api/hooks/billing.ts`.
- **Acceptance:** at the seat limit the invite form is disabled with the reason; the limit dialog offers archive.
- **Tests:** app unit tests; scenario `limits.test.ts`.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### C-45 · Imperial says "output is metric for now"  (WP-C10)
- **Sources:** PRD-016 · FM-14, FM-61 (interim; output → D-09) · DEC-56
- **Problem:** imperial is offered at onboarding, project creation, settings and the rule-set editor (`onboarding/page.tsx:104-108`, `projects/new/page.tsx:90-92`, `general-settings.tsx:100-102`, `overview.tsx:66`) and does nothing (`worker.py:198-201` copies it to `meta.unitSystem`).
- **Why it matters:** the user's choice is silently ignored.
- **Change and approach:** helper text "Quantities are output in metric for now" next to every unit-system choice; F15 status updated.
- **Files:** the four files above, `apps/app/messages/en/*.json`, `docs/product/features/F15-i18n-units-locale.md`.
- **Acceptance:** every imperial option carries the note.
- **Tests:** app unit test.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### C-46 · A suspended org sees a read-only banner and no write buttons  (WP-C10)
- **Sources:** FM-71
- **Problem:** writes return `409 org_suspended`, but customer pages have no suspended state; buttons stay.
- **Why it matters:** users click and fail.
- **Change and approach:** the org payload's `status` drives a banner and a `useCanWrite()` hook that hides/disables write actions with the reason.
- **Files:** `apps/app/src/components/shell/app-shell.tsx`, `apps/app/src/api/hooks/me.ts`, write-action components.
- **Acceptance:** a suspended org shows the banner and no enabled write actions.
- **Tests:** e2e-java with an admin-suspended org.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### C-47 · Breadcrumbs and specific page titles  (WP-C11)
- **Sources:** UX-020, VER-003
- **Problem:** no breadcrumbs inside a project; titles "Verify FE · boqlet" on New project and every Library editor; model and model-version pages have the bare title "boqlet".
- **Why it matters:** hard to tell where you are; tabs indistinguishable (WCAG 2.4.2 good practice).
- **Change and approach:** Breadcrumb under the top bar on project routes ("Duplex (sample) › Models › Duplex architecture › v1"); `generateMetadata` titles per route ("v1 · Duplex architecture · Duplex (sample)", "ACME cost codes · Library", "New project").
- **Files:** `apps/app/app/(app)/[org]/**/page.tsx` / `layout.tsx` (metadata), `apps/app/src/components/ui/breadcrumb.tsx` (new), `apps/app/src/components/shell/*`.
- **Acceptance:** every route has a distinct title; project routes show breadcrumbs.
- **Tests:** e2e-java title crawl.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### C-48 · Account and Notifications inside the app shell  (WP-C11)
- **Sources:** UX-022 · verify-frontend UX-022 (low)
- **Problem:** `/account` and `/notifications` lack the left nav; `/notifications` has no `main` (axe `landmark-one-main`, `region` ×4).
- **Why it matters:** dead-end pages.
- **Change and approach:** render both inside the org shell (last org), with `<main>`; notification rows already link to their subject.
- **Files:** `apps/app/app/(app)/account/page.tsx`, `apps/app/app/(app)/notifications/page.tsx`, shell layout.
- **Acceptance:** both pages have the nav; axe clean.
- **Tests:** axe gate (B-06).
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### C-49 · Notifications and emails say what happened to what; the model-ready email is sent  (WP-C11)
- **Sources:** CAS-026, UX-023, LEAD-019, VER-005 · FM-50 · DEC-19
- **Problem:** "A job failed", "A job finished" with no file or project; emails "Processing failed. Open in boqlet: <link>" and generic subjects (`EmailDelivery.java:195-208`); a limit notice timestamped "in 2 seconds"; unread dot in brand purple; toast action grey; `model_version.ready` is sent with `category = null` so no email ever goes out (`worker/Jobs.java:360-380`, `realtime/Notifications.java:46-48`); F13 asks for it after > 2 min parses.
- **Why it matters:** with 20+ projects people can't triage without opening each.
- **Change and approach:** templates name the subject and reason ("Garage v2 (S13-truncated.ifc) could not be read: file damaged — Duplex on Elm St"); subjects carry project · BoQ · version; review emails include the submitter's message and open-question count; give `model_version.ready` a category and send the email when the parse took > 2 min; fix the future timestamp (server time skew → clamp); ink unread dot; toast action `outline`.
- **Files:** `services/api/.../mail/EmailDelivery.java`, `realtime/Notifications.java`, `worker/Jobs.java`, `apps/app/src/features/notifications/*`, `apps/app/messages/en/notifications.json`, `docs/product/features/F13-notifications.md`.
- **Acceptance:** MailHog shows specific subjects; a 3-minute parse sends a ready email; bell entries name file and project.
- **Tests:** JUnit for the category path; scenario `events.test.ts`/notifications; app unit tests.
- **Effort:** M · **Depends on:** — · **Risk:** email volume — respect category preferences.

#### C-50 · Dashboard: project cards with BoQ state; "Needs you" links named by their subject  (WP-C11)
- **Sources:** UX-018, LEAD-023, UX-038 · DEC-30
- **Problem:** card labels collide ("QUESTIONSIN REVIEW", `project-card.tsx:38-50`), "Questions" counts blocking only (0 while the BoQ has 2 open); no confirmed/working counts (F02 §5); every Needs-you control is "Open" (WCAG 2.4.9).
- **Why it matters:** the landing page contradicts the BoQ tab; a lead can't see what's done.
- **Change and approach:** label/value rows; "Questions 2 (0 blocking)"; BoQs confirmed/working and last saved label; the row title is the link ("Structure BoQ needs answers").
- **Files:** `apps/app/src/features/projects/project-card.tsx`, `apps/app/app/(app)/[org]/page.tsx`, `services/api/.../project/*` (counts), `packages/api/openapi.yaml` + `npm run api:gen` if counts are added.
- **Acceptance:** no label collision at any width; counts match the BoQ tabs.
- **Tests:** app unit tests; axe.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### C-51 · Project activity names its subject  (WP-C11)
- **Sources:** UX-041
- **Problem:** "Answered a question" ×2 with no subject (`projects.json:128`); timestamps wrap.
- **Why it matters:** activity can't be used to find what changed.
- **Change and approach:** include and link the subject ("Answered 'Party Wall – thickness' in Duplex quantities"), relative time with absolute tooltip, `whitespace-nowrap`.
- **Files:** `apps/app/src/features/projects/*`, `apps/app/messages/en/projects.json`, `services/api/.../audit/*` (subject in the activity payload).
- **Acceptance:** each activity row names and links its subject.
- **Tests:** app unit tests.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### C-52 · A Tooltip component and visible reasons for disabled actions  (WP-C12)
- **Sources:** UX-013, UX-014 · DEC-30, DEC-48
- **Problem:** 155 `title=` tooltips, no Tooltip component (`components/ui/` has 12 files); dashed disabled buttons with nothing nearby ("Create project", "Add model", "Create and generate" with a placeholder that looks filled, "Create", "Preview", "Four eyes").
- **Why it matters:** hover-only hints; users don't know what's missing.
- **Change and approach:** add the shadcn/Base UI Tooltip (hover + focus, Esc, WCAG 1.4.13) and use it for icon buttons, truncated cells and edit markers; visible helper text next to disabled primaries; inline validation (`aria-invalid` + `aria-describedby`) and required markers; placeholders that don't look like values.
- **Files:** `apps/app/src/components/ui/tooltip.tsx` (new), forms across `apps/app/src/features/*`, `docs/development/design-system.md`.
- **Acceptance:** every disabled primary has a visible reason; `title=` count < 20 (legitimate long names).
- **Tests:** axe; app unit tests on key forms.
- **Effort:** M · **Depends on:** — · **Risk:** none.

#### C-53 · One primary per screen; one checkbox look; inputs at control height  (WP-C12)
- **Sources:** UX-015, UX-016, UX-017 · DEC-49
- **Problem:** two or three purple buttons on the empty dashboard, billing ("Choose" ×3) and Exports; 35 of 43 native checkboxes/radios unstyled (browser blue reads as the status blue); inputs `h-7 bg-input/20 md:text-xs` (28 px, grey fill reads disabled) next to 32 px buttons.
- **Why it matters:** "purple = next step" weakens; misaligned toolbars.
- **Change and approach:** hide the header button while the empty card shows; plan "Choose" `outline` except the recommended; "Export Excel" `outline`; global `accent-color: var(--foreground)` (or Checkbox/RadioGroup components); inputs `h-8 text-[13px] bg-background`.
- **Files:** `apps/app/app/(app)/[org]/page.tsx`, `apps/app/src/features/settings/billing-settings.tsx`, `apps/app/src/features/exports/exports-tab.tsx`, `apps/app/app/globals.css`, `apps/app/src/components/ui/input.tsx`.
- **Acceptance:** one primary per screen on the audited screens; uniform controls.
- **Tests:** visual check; e2e-java screenshot diff (optional).
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### C-54 · One `StatusTag` with one vocabulary  (WP-C12)
- **Sources:** UX-019
- **Problem:** BLOCKING uses the filled-ink tag reserved for Confirmed (`questions-tab.tsx:220`); share WORKING outlined in orange.
- **Why it matters:** one status, several looks.
- **Change and approach:** `<StatusTag kind=…>` with a single map (BLOCKING → orange fill, ink text; WORKING → ink outline; Confirmed → filled ink); used by the sheet gutter (C-02), questions, share page.
- **Files:** `apps/app/src/components/ui/status-tag.tsx` (new), call sites.
- **Acceptance:** every status tag comes from the component.
- **Tests:** app unit test of the map.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### C-55 · Viewer colours from the design tokens; a dark-mode viewer  (WP-C12)
- **Sources:** UX-005, UX-006
- **Problem:** `viewer/links.ts:84-90` measured green `0x9fc29a`, Tableau `PALETTE`, unmatched red `0xd9534f`; `scene-view.ts:31-40` selection blue/orange; `scene-view.ts:76` `setClearColor(0xf2f0ea)`; dark mode toolbar icons invisible (transparent outline buttons over the light canvas).
- **Why it matters:** the most-seen colour breaks the brand ("no green"); dark-mode users lose controls (WCAG 1.4.11).
- **Change and approach:** `viewerPalette()` reads CSS tokens at runtime (coverage → `--data-ink-mid`/`--data-ink-pale`/`--status-attention`/`--data-blue-pale`; selection → `--highlight`; code groups → the guidelines' 15-step data palette); clear colour from `--background`/`--card`, re-applied on theme change (`next-themes`); toolbar buttons with `text-foreground` and outline tokens.
- **Files:** `apps/app/src/features/viewer/links.ts`, `scene-view.ts`, `model-viewer.tsx`, `apps/app/app/globals.css`.
- **Acceptance:** no hard-coded colours in `features/viewer`; dark mode toolbar contrast ≥ 3:1.
- **Tests:** `links.test.ts` for the palette mapping.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### C-56 · Axe findings fixed and the 390 px chrome made to fit  (WP-C12b)
- **Sources:** UX-042, UX-043 · FM-104, FM-110 · DEC-71
- **Problem:** serious `scrollable-region-focusable` in the dictionary editor; `landmark-unique` on 15 scans; `heading-order` (BoQ title `h2`, detail `h4`, share page); `page-has-heading-one` (dashboard); `landmark-one-main`/`region` (Notifications); `empty-table-header` ×6; at 390 px dashboard scrollWidth 454–493 (theme and avatar clipped).
- **Why it matters:** nfr.md gate "no serious/critical"; screen-reader navigation; emailed links opened on phones.
- **Change and approach:** `tabIndex={0}` + `role="region"` + `aria-label` on the scroll container; label each `aside`/`nav`; headings h1 → h2 → h3; dashboard `h1` (visually hidden); `sr-only` text in icon/checkbox headers; below 640 px hide the org name, move theme into the avatar menu, stack Needs-you rows. Shrink the B-06 allow-list to empty.
- **Files:** `apps/app/src/features/library/dictionary/*`, `apps/app/src/components/shell/*`, `apps/app/app/(app)/[org]/page.tsx`, table components, `apps/app/src/features/shares/public-share.tsx`.
- **Acceptance:** the B-06 axe sweep reports 0 serious/critical and an empty allow-list; no horizontal scroll at 390 px on dashboard/sheet/questions/library.
- **Tests:** B-06 gate.
- **Effort:** M · **Depends on:** B-06 · **Risk:** none.

#### C-57 · Long lists virtualised: Log, Decisions, Activity, Audit  (WP-C12b)
- **Sources:** UX-025
- **Problem:** the Duplex Log page is 13,034 px, S08 Log 10,254 px; only the sheet uses `useVirtualizer`.
- **Why it matters:** the Log is the audit tool and should be fast.
- **Change and approach:** TanStack Virtual list with sticky header, "N of M entries" and sticky filters.
- **Files:** `apps/app/src/features/boq-sheet/log-tab.tsx`, `apps/app/src/features/decisions/decisions-table.tsx`, `apps/app/src/features/audit/*`, `apps/app/src/features/projects/*` (activity).
- **Acceptance:** Log page height = viewport; scroll smooth on S08.
- **Tests:** app unit tests.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### C-58 · One microcopy pass over Library, wizard and sheet  (WP-C12)
- **Sources:** UX-029
- **Problem:** raw slugs ("Based on: standard-style-example"), "two slots changed", "master template", sheet filter "FAMILY" (means quantity family), "Leave it", "Move to a ACME cost codes section", "Address", "Clone" vs "Make a copy".
- **Why it matters:** each small, together they make an engineer's tool (design-system principle 4).
- **Change and approach:** preset names instead of slugs; "Family" → "Measured as"; "Leave it" → "Dismiss"; one verb "Make a copy"; ICU `select` for articles; glossary tooltips for "slot", "rule set", "dictionary" (C-52 Tooltip).
- **Files:** `apps/app/messages/en/*.json`, `apps/app/src/features/library/*`, `apps/app/src/features/boq-sheet/*`.
- **Acceptance:** none of the listed strings remain.
- **Tests:** pseudo-locale run (B-06).
- **Effort:** S · **Depends on:** C-52 · **Risk:** none.

#### C-59 · Presence avatars tell people apart  (WP-C12)
- **Sources:** LEAD-022 · verify-frontend LEAD-022 (names exist in `title` and `sr-only`)
- **Problem:** Erin Estimator and Ezra Estimator both "EE".
- **Why it matters:** unclear who else is editing in a large team.
- **Change and approach:** a stable per-user colour from the data palette plus a Tooltip with the name (C-52); disambiguate initials (first name + surname letter) when they collide.
- **Files:** `apps/app/src/features/boqs/presence.tsx`.
- **Acceptance:** two "EE" users render distinguishably.
- **Tests:** app unit test.
- **Effort:** S · **Depends on:** C-52 · **Risk:** none.

### Phase D — planned-but-missing features and features the reviews found necessary

Every feature-matrix row with status missing, partial, diverges or spec questionable that no A/B/C item covers is
here (coverage table, section 7). Subscription and quota logic is built behind a payment-provider interface with a
stub (DEC-04). The pricing module comes last (DEC-03). Large items may be split by the session that takes them
(execution rule 5).

#### D-01 · Accuracy validated against professional BoQs  (WP-D1b)
- **Sources:** PRD-007 · FM-83 · DEC-76 · 04 §4, 05 "Realistic time saved"
- **Problem:** the only reference is the Duplex hand BoQ (walls circular until B-03); `known-limitations.md:18` calls accuracy on real projects "the biggest open question"; O1/O3 marked "Built".
- **Why it matters:** selling the outcome before proving it; first pilots become the QA.
- **Change and approach:** a validation harness `engine/tests/reference/` that runs 2–3 reference projects (models + a QS's BoQ as answer key, obtained from pilot firms with permission; kept out of the repo if not licence-clean, fetched by SHA like the review samples) and produces a per-family accuracy table (walls, slabs, openings, formwork, steel, finishes) in `docs/testing/engine-validation.md`; differences explained per line; gate marketing claims on it (overview wording, B-17).
- **Files:** `engine/tests/reference/` (new), `docs/testing/engine-validation.md`, `docs/product/known-limitations.md`, `docs/product/overview.md`.
- **Acceptance:** at least two projects compared, each family within a stated tolerance or listed as a known gap with an item.
- **Tests:** the harness (manual/nightly, not a deploy gate).
- **Effort:** L · **Depends on:** A-09, A-10, A-14, B-03 · **Risk:** depends on obtaining reference BoQs (owner/pilot firms); until then the item is blocked, not skipped.

#### D-02 · Concrete frame items: columns and beams in m³ with formwork and a rebar estimate  (WP-D1)
- **Sources:** QS-015 · verify-engine QS-015 (m³ via "Other members measured by: Volume", one switch for timber and concrete)
- **Problem:** non-steel beams/columns go to `linear-other` by length (S08 "IfcColumn, 450 x 450mm 3.0 m"); no item gives concrete volume, formwork or rebar for frames.
- **Why it matters:** in-situ frames are a main cost item.
- **Change and approach:** `columns-concrete` / `beams-concrete` items (m³) keyed on `material under concrete`, derived formwork from vertical faces (A-10's field) and a rebar estimate slot (kg/m³), with slots in `as-modelled.json`; timber keeps the length/volume switch.
- **Files:** `presets/rules/as-modelled.json`, `presets/rules/standard-style-example.json`, `engine/ifc_boq/measure.py` (faces for members), `docs/architecture/rules-language.md`.
- **Acceptance:** S08 450×450 column = 0.6075 m³ with formwork 5.4 m²; S02 column (if concrete) in m³.
- **Tests:** engine test; verify-quantities gets an S08 column-volume check.
- **Effort:** M · **Depends on:** A-10 · **Risk:** baseline lines move from linear-other to the new items (expected).

#### D-03 · Steel section tables as data (UB/UC/IPE/HE/PFC/CHS/SHS)  (WP-D1)
- **Sources:** FM-86 · QS-012 (section part)
- **Problem:** kg/m only from metric W names (`measure.py:93-107`); "AS 200UB25.4" goes through volume × 7850.
- **Why it matters:** most non-US steel mass is approximate.
- **Change and approach:** `engine/ifc_boq/data/sections.json` (family, designation pattern, kg/m) from public, non-licensed sources (manufacturer tables, own computation from dimensions; no standard text, rule 8); a generic "kg/m in the designation" parser; dictionary terms for section families.
- **Files:** `engine/ifc_boq/data/sections.json` (new), `engine/ifc_boq/measure.py`, `docs/domain/sourcing-and-licensing.md` (source note).
- **Acceptance:** S08 UB members use 25.4 kg/m; unknown sections fall back with a note.
- **Tests:** engine table tests.
- **Effort:** M · **Depends on:** A-17 · **Risk:** licensing of tables — compute from dimensions where in doubt.

#### D-04 · More contradiction kinds (IsExternal, material) and `classification_conflict` answers that act  (WP-D1)
- **Sources:** FM-95 (rest; area part → A-03) · QS-007 (contradiction warning extended)
- **Problem:** `measure.py` asks thickness and volume (area after A-03); no IsExternal/material contradictions; `classification_conflict` answers don't act.
- **Why it matters:** would have caught QS-007-type issues.
- **Change and approach:** contradictions between IsExternal and the dictionary term (`wall.external`), between material layer names and the type name's material; `classification_conflict` answers choose the code (stored as a decision; classification only, rule 6).
- **Files:** `engine/ifc_boq/measure.py`, `engine/ifc_boq/classify.py`, `packages/types/src/engine.ts` + codegen, `apps/app/messages/en/engine.json`.
- **Acceptance:** S01/S09 external walls with an internal term raise one question; answering changes only codes.
- **Tests:** engine tests; rule-6 check (quantities identical).
- **Effort:** M · **Depends on:** A-03, A-21 · **Risk:** question noise — deterministic ids, grouped by type.

#### D-05 · Building gross volume from the envelope  (WP-D1)
- **Sources:** FM-92 · QS-001 (poisoned building values), 04 §4
- **Problem:** `building.gross_volume` = slab area × storey height (`rules-language.md:204-209`); per-100 m³ items and cost/m³ benchmarks rely on it.
- **Why it matters:** wrong benchmarks; S09 showed 443,773 m³.
- **Change and approach:** compute from the union of external elements' bounding envelope per storey (or the IfcSpace volumes when complete), with the old method as fallback and the method logged.
- **Files:** `engine/ifc_boq/measure.py` / `pipeline.py` (building values), `docs/architecture/rules-language.md`.
- **Acceptance:** Duplex gross volume within 5 % of a hand estimate; method in the log.
- **Tests:** engine test.
- **Effort:** M · **Depends on:** A-02 · **Risk:** building-derived lines move in the baseline (expected).

#### D-06 · Names at scale: per-language seeds and a bSDD lookup  (WP-D2)
- **Sources:** PRD-006, QS-022 (scale part) · FM-27 · DEC-14
- **Problem:** `global-seed.json` has 56 terms / 68 entries; S07 61 blocking names; "most needs-input results on real files are a name" (known-limitations); no decided approach for local languages (Q8).
- **Why it matters:** "minutes, not days" depends on it.
- **Change and approach:** per-language seed dictionaries (en, de, nl, fr, sr…; own words, no licensed lists) as system presets; an optional bSDD lookup (buildingSMART's public API) behind an rpc op that proposes terms with the bSDD class as evidence, user confirms; record the approach as an answer to Q8.
- **Files:** `presets/dictionaries/*.json`, `engine/ifc_boq/names.py`, `engine/ifc_boq/rpc.py`, `services/api/.../model/Models.java` (lookup endpoint), `packages/api/openapi.yaml` + `npm run api:gen`, `docs/product/open-questions.md`.
- **Acceptance:** S07 blocking names reduced by ≥ 50 % with the English seed; a Dutch model's names resolve with the nl seed.
- **Tests:** `test_names.py` with `messy_names.json`; corpus run.
- **Effort:** L · **Depends on:** C-16, A-33 · **Risk:** outbound calls to bSDD — opt-in per org, cached, no project data sent beyond the name.
- **Split (2026-11-29):** WP-D2 did the seeds: the English vocabulary in the global seed, `seed-nl`, `seed-de`, `seed-fr`, `seed-sr`, and a new project's locale choosing its seed (D147, DEC-191…DEC-194). The bSDD lookup is D-06b in WP-D2b.

#### D-06b · A bSDD lookup that proposes terms, confirmed by a person  (WP-D2b)
- **Sources:** PRD-006 · FM-27 · DEC-14, DEC-191 (the bSDD part of D-06)
- **Problem:** after the seeds (D-06) a name no seed knows is a question with only the term index's candidates; buildingSMART's public data dictionary (bSDD) is not consulted.
- **Why it matters:** the long tail of names in languages and vocabularies no seed covers.
- **Change and approach:** an org setting (off by default) lets Java look a name up in bSDD's public search (only the name is sent; results cached per name); an engine rpc op maps the bSDD classes found to terms (the term index scoring the class names), and the question offers them with the bSDD class and URI as evidence; nothing applies without a click; the answer is a user decision; Q8 updated.
- **Files:** `engine/ifc_boq/names.py`, `engine/ifc_boq/rpc.py`, `services/api/.../model/Models.java` (lookup endpoint), org settings, `packages/api/openapi.yaml` + `npm run api:gen`, `apps/app/src/features/questions/*`, `docs/architecture/security.md` (data sent), `docs/product/open-questions.md`.
- **Acceptance:** with the setting on, a name question offers bSDD-backed proposals with their class; with it off, no outbound call is made (test); nothing applies without a click.
- **Tests:** rpc op with recorded bSDD responses; Java endpoint with a stub client (setting off: no call); a scenario answering a proposal.
- **Effort:** M · **Depends on:** D-06 · **Risk:** outbound calls to bSDD — opt-in per org, cached, no project data sent beyond the name; bSDD's API terms checked before enabling.

#### D-07 · AI name suggestions with confirmation  (WP-D2b)
- **Sources:** FM-26
- **Problem:** dictionary type has AI settings (`dictionary.ts:159-165`), nothing implemented.
- **Why it matters:** the long tail of names after seeds and bSDD.
- **Change and approach:** an optional provider-agnostic suggester (org opt-in; model provider configured by the operator) proposing a term with a confidence and a reason; never auto-applied; answers logged as user decisions; no project data beyond names.
- **Files:** `engine/ifc_boq/names.py` (suggester interface), `services/api/.../library/*`, `apps/app/src/features/questions/*`, `docs/architecture/security.md` (data sent).
- **Acceptance:** suggestions appear as chips; nothing applies without a click.
- **Tests:** suggester interface with a fake provider.
- **Effort:** M · **Depends on:** D-06 · **Risk:** data-protection review before enabling on the pilot.

#### D-08 · UI languages beyond English; emails follow the UI locale; engine log messages translatable  (WP-D2c)
- **Sources:** FM-59, FM-49, FM-60 · DEC-69
- **Problem:** catalogues `en`, `en-XA` only; emails English and Serbian while the UI is English; no `log.*` keys in `messages/en/engine.json`.
- **Why it matters:** international product (P35); consistency.
- **Change and approach:** a second UI language end to end (pick by pilot demand; translations as data in `apps/app/messages/<lang>`); email language = user's UI locale; engine log entries get codes + params and `log.*` keys.
- **Files:** `apps/app/messages/*`, `services/api/.../mail/EmailDelivery.java`, `engine/ifc_boq/log.py`, `apps/app/src/i18n/engine-message.ts`, `docs/product/features/F13-notifications.md`, `F15-i18n-units-locale.md`.
- **Acceptance:** pseudo-locale shows no raw engine log text; a second locale passes the B-06 run.
- **Tests:** pseudo-locale e2e; engine log code test.
- **Effort:** L · **Depends on:** B-06 · **Risk:** translation quality — owner review.

#### D-09 · Imperial output  (WP-D2c)
- **Sources:** FM-14, FM-61, PRD-016 · DEC-56
- **Problem:** the project unit system is stored and ignored (`worker.py:198-201`).
- **Why it matters:** US/part of UK/ME buyers.
- **Change and approach:** with the unit registry (A-28), output units per org/project unit system (ft, ft², ft³, yd³, lb/ton), rounding steps per unit, Excel and share page in the chosen units; engine computes in SI and converts at output only.
- **Files:** `engine/ifc_boq/rules.py`, `export_xlsx.py`, `packages/types/src/*` + codegen, `apps/app/src/features/boq-sheet/*`, `docs/product/features/F15-i18n-units-locale.md`.
- **Acceptance:** a Duplex BoQ in imperial equals the metric one converted; C-45 note removed.
- **Tests:** engine conversion tests; a scenario test.
- **Effort:** M · **Depends on:** A-28 · **Risk:** rounding differences — documented.

#### D-10 · Terms and privacy pages, acceptance at sign-up  (WP-D3)
- **Sources:** PRD-018 (legal part) · FM-04
- **Problem:** no terms or privacy route in `app/(public)`; no acceptance in sign-up.
- **Why it matters:** legal blocker the day public sign-up opens (P57 makes that a switch).
- **Change and approach:** `/terms`, `/privacy` rendering owner-supplied Markdown (placeholder until supplied); acceptance checkbox with version stored per user (`terms_version`, timestamp); re-acceptance on change; the admin "open public sign-up" switch warns while the texts are placeholders.
- **Files:** `apps/app/app/(public)/terms/page.tsx`, `privacy/page.tsx` (new), sign-up forms, `services/api/.../identity/*`, a Flyway migration, `packages/api/openapi.yaml` + `npm run api:gen`.
- **Acceptance:** sign-up refuses without acceptance; acceptance audited.
- **Tests:** `NativeAuthTest`; e2e-java `sign-up.spec.ts`.
- **Effort:** S · **Depends on:** — · **Risk:** texts are the owner's — never invent legal text.

#### D-11 · In-product help, a short guide and a support contact  (WP-D3)
- **Sources:** PRD-018 · FM-119
- **Problem:** no `mailto:` or support address, no help keys; "contact us" is plain text (`errors.json:63`).
- **Why it matters:** a stuck self-serve user has nowhere to go.
- **Change and approach:** a Help menu in the shell (guide, "How boqlet measures", support email from a platform setting), contextual help links on Questions and Billing; the guide is in-app Markdown from `docs/product/guides/` adapted for users.
- **Files:** `apps/app/src/components/shell/*`, `apps/app/app/(app)/help/*` (new), platform settings (`admin/*`), `apps/app/messages/en/shell.json`.
- **Acceptance:** support address reachable from every page; checkout error links to it.
- **Tests:** e2e-java.
- **Effort:** M · **Depends on:** — · **Risk:** none.

#### D-12 · Bot protection measured on the server  (WP-D3)
- **Sources:** FM-03
- **Problem:** hidden field + 3 s minimum fill time measured by the client (`native-links.tsx:122` → `NativeAuthController.java:53-56`) + throttling.
- **Why it matters:** trivially bypassed once public sign-up opens.
- **Change and approach:** server-issued signed form token with issue time (fill time measured server-side); optional proof-of-work or a pluggable captcha provider interface (stub by default; P57 "upgrade later").
- **Files:** `services/api/.../identity/NativeAuthController.java`, `apps/app/src/auth/adapters/native-links.tsx`, `packages/api/openapi.yaml` + `npm run api:gen`.
- **Acceptance:** a sign-up with a forged `elapsedMs` is refused.
- **Tests:** `NativeAuthTest`.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### D-13 · Sessions: the takeover prompt names the place; configurable idle expiry  (WP-D3)
- **Sources:** FM-06, FM-07
- **Problem:** `Sessions.java` selects `place` but nothing writes it; idle expiry hard-coded `interval '12 hours'` (`Sessions.java:36,102,116`).
- **Why it matters:** the P22 prompt promises "where the account is open"; orgs want shorter expiry.
- **Change and approach:** write a coarse place (browser + OS from User-Agent; no IP geolocation) at sign-in; idle expiry from a platform setting with an org override within bounds.
- **Files:** `services/api/.../identity/Sessions.java`, `NativeAuthController.java`, admin settings, org settings, `packages/api/openapi.yaml` + `npm run api:gen`.
- **Acceptance:** takeover prompt shows "Chrome on Windows"; expiry follows the setting.
- **Tests:** `AccountSecurityTest`.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### D-14 · `ownedOrgsPerUser` enforced on ownership transfer  (WP-D3)
- **Sources:** FM-08 · DEC-70
- **Problem:** `checkOwnedOrgs` only on org create (`Orgs.java:63`); role change to owner (`:162-175`) doesn't check; F01 and plans-and-limits disagree.
- **Why it matters:** the limit is bypassed by transfer.
- **Change and approach:** check on promotion to owner and on transfer; `402 limit_reached`; align `plans-and-limits.md`.
- **Files:** `services/api/.../org/Orgs.java`, `docs/product/plans-and-limits.md`.
- **Acceptance:** transferring ownership to a Free user who owns an org → 402.
- **Tests:** scenario `limits.test.ts`.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### D-15 · `PaymentProvider` interface with a stub; checkout, portal and webhooks go through it  (WP-D4)
- **Sources:** FM-52, FM-76 (webhook audit part) · DEC-04 · PRD-003
- **Problem:** `BillingController.java:52-75`: checkout `409 checkout_unavailable`, portal echoes the return URL, webhook `400 unsupported_provider`; no failed-webhook audit.
- **Why it matters:** every subscription feature needs one seam; real provider integration is out of scope.
- **Change and approach:** `billing/PaymentProvider` (createCheckout, portalUrl, parseWebhook, cancel) with `StubPaymentProvider` (records intents, "manual billing" portal page, signed test webhooks for local/CI); provider chosen by config; webhook failures audited and counted for the admin health tile (D-57); no real provider code.
- **Files:** `services/api/.../billing/*` (new interface + stub), `BillingController.java`, `application.yml`, `packages/api/openapi.yaml` (if responses change) + `npm run api:gen`, `docs/architecture/backend.md`, `docs/product/features/F14-entitlements-and-billing.md`.
- **Acceptance:** with the stub, "Choose" records an intent and shows the manual-billing message with a contact; a signed stub webhook changes a subscription; an invalid one is audited.
- **Tests:** JUnit for the stub; scenario `billing.test.ts`.
- **Effort:** M · **Depends on:** — · **Risk:** none (no provider).

#### D-16 · Trials and passes from plan configuration, with an expiry job  (WP-D4)
- **Sources:** PRD-004, PRD-003, PRD-019, CAS-012 (pass part) · FM-53 · DEC-55
- **Problem:** a trial is `trial_ends_at` + status only (`AdminOrganisations.java:120-147`); plan unchanged; no scheduler expires it; no way to express a time-boxed single-project pass.
- **Why it matters:** buyers can't evaluate team features; manual trials leak.
- **Change and approach:** plan config `trialPlanId`, `trialDays` (sign-up starts the trial if set); a subscription can have `endsAt` with `fallbackPlanId`; a daily `@Scheduled` job ends trials/passes, notifies 7 and 1 days before, and applies D-17's downgrade; admin can grant a pass (plan + end date).
- **Files:** `services/api/.../billing/*`, `admin/AdminOrganisations.java`, a Flyway migration, `packages/api/openapi.yaml` + `npm run api:gen`, `apps/app/src/features/admin/*`, `apps/app/src/features/settings/billing-settings.tsx`, `docs/product/plans-and-limits.md`.
- **Acceptance:** an org on a 14-day Team trial falls back to Free on day 15 with notices; a pass expires the same way.
- **Tests:** scenario `plans.test.ts` with a clock override.
- **Effort:** M · **Depends on:** D-15 · **Risk:** time zones — UTC dates.

#### D-17 · Downgrade handling: excess becomes read-only, invites blocked, users told  (WP-D4b)
- **Sources:** PRD-004 · FM-54
- **Problem:** orgs already sit over their limits (Free with 2/1 seats); plans-and-limits specifies read-only excess projects and no new invites; not built.
- **Why it matters:** predictable downgrade behaviour to communicate.
- **Change and approach:** on a lower plan: oldest-active projects beyond `activeProjects` become read-only (archive-like, reversible), invites blocked while over seats, banners naming what to do; no deletion (P57).
- **Files:** `services/api/.../billing/EntitlementService.java`, `project/Projects.java`, `apps/app/src/components/shell/*` (banner), `docs/product/plans-and-limits.md`.
- **Acceptance:** downgrade of an org with 3 projects to a 1-project plan leaves 1 writable, 2 read-only, all data intact.
- **Tests:** scenario `limits.test.ts`.
- **Effort:** M · **Depends on:** D-16 · **Risk:** which projects stay writable — let the owner choose within a grace period.

#### D-18 · Plan versions (grandfathering)  (WP-D4b)
- **Sources:** FM-56
- **Problem:** a plan change applies to every org at once (P57).
- **Why it matters:** price and limit changes can't respect existing customers' terms.
- **Change and approach:** plans get versions; a subscription points at a plan version; admin edits create a new version with "apply to existing orgs: now / at renewal / never" (default now, as P57 today).
- **Files:** `services/api/.../billing/*`, a Flyway migration, `apps/app/src/features/admin/plans.tsx`, `docs/product/plans-and-limits.md`, `docs/decisions.md` (refines P57).
- **Acceptance:** an org on plan v1 keeps v1 limits when v2 is published with "never".
- **Tests:** scenario `plans.test.ts`.
- **Effort:** M · **Depends on:** D-15 · **Risk:** migration of current plans to v1.

#### D-19 · An upgrade request that reaches the operator  (WP-D4)
- **Sources:** PRD-003, CAS-012 · FM-118
- **Problem:** `createCheckout` throws before writing anything; "contact us" has no link; the operator never sees the intent (unlike `limit_events`).
- **Why it matters:** upgrade intent is lost.
- **Change and approach:** "Request this plan" records an `upgrade_request` (org, plan, user, message), emails the operator address, shows in the admin org page and a list; the user sees "requested on …".
- **Files:** `services/api/.../billing/*`, `admin/*`, `mail/EmailDelivery.java`, a Flyway migration, `packages/api/openapi.yaml` + `npm run api:gen`, `apps/app/src/features/settings/billing-settings.tsx`, `apps/app/src/features/admin/*`.
- **Acceptance:** a Free owner's request appears in `/admin`.
- **Tests:** scenario `billing.test.ts`.
- **Effort:** S · **Depends on:** D-15 · **Risk:** none.

#### D-20 · Seats counted by role (reviewer/viewer seats as plan data)  (WP-D5)
- **Sources:** LEAD-011 · DEC-55
- **Problem:** `EntitlementService.seats` (`:139-144`) counts every membership and pending invitation; viewers and approvers cost as estimators; Team 25 seats.
- **Why it matters:** a 20–30 estimator team needs 30–40 seats.
- **Change and approach:** new entitlement `seatRoles` (which org/project roles count; default all, as today) in `EntitlementCatalogue`; admin plan editor exposes it; billing page explains.
- **Files:** `services/api/.../billing/EntitlementCatalogue.java`, `EntitlementService.java`, `apps/app/src/features/admin/plans.tsx`, `docs/product/plans-and-limits.md`.
- **Acceptance:** a plan with `seatRoles` excluding viewers lets a viewer join beyond the seat count.
- **Tests:** scenario `limits.test.ts`.
- **Effort:** S · **Depends on:** — · **Risk:** project-role-only viewers — define "viewer seat" as an org member whose highest project role is viewer.

#### D-21 · Admin revenue and "orgs on a paid plan"  (WP-D5)
- **Sources:** PRD-011 · FM-55
- **Problem:** `AdminReports.java:73-85`: "Paying organisations" = `plan_id <> 'free' AND status = 'active'` (excludes trials, breaks if another plan is default); revenue always empty.
- **Why it matters:** operator metrics mislabelled.
- **Change and approach:** "Orgs on a priced plan" from plan price > 0 (and trials separately); revenue = sum of active subscriptions' plan prices per period (shown, not charged, P57); comped status.
- **Files:** `services/api/.../admin/AdminReports.java`, `apps/app/src/features/admin/overview.tsx`, `docs/product/features/F19-platform-admin.md`.
- **Acceptance:** tiles reflect configured prices; trials listed separately.
- **Tests:** scenario `admin.test.ts`.
- **Effort:** S · **Depends on:** D-15 · **Risk:** none.

#### D-22 · Usage over time, per member, as CSV; minutes defined as processing time  (WP-D5)
- **Sources:** LEAD-017 · FM-57 · DEC-66
- **Problem:** `UsageResponse` = month, byProject, byKind; the page passes no month (`usage-settings.tsx:15`) although the API accepts `?month=`; no per-person view or export; minutes are engine `durationMs` while plans-and-limits says wall-clock.
- **Why it matters:** leads can't see adoption or plan seats.
- **Change and approach:** 12-month history chart and month picker; per-member breakdown (runs, edits, saved versions); CSV; plans-and-limits states minutes = processing time.
- **Files:** `services/api/.../billing/*` (usage), `packages/api/openapi.yaml` + `npm run api:gen`, `apps/app/src/features/settings/usage-settings.tsx`, `docs/product/plans-and-limits.md`.
- **Acceptance:** usage page shows 12 months and per-member rows; CSV downloads.
- **Tests:** scenario `billing.test.ts`; `usage-settings.test.ts`.
- **Effort:** M · **Depends on:** — · **Risk:** none.

#### D-23 · Pilot success measures instrumented; funnel in minutes  (WP-D5)
- **Sources:** PRD-017 · FM-84
- **Problem:** of six measures in `overview.md` three are "No"; funnel medians in hours (`AdminReports.java:121-129`, `funnel.tsx:20-21`) show "0 h".
- **Why it matters:** the pilot can't answer Q1/Q2.
- **Change and approach:** per run: % lines measured vs flagged, questions per model version, time from upload to first saved version, regeneration per revision; aggregated in the admin console (metadata only, P27); funnel in minutes.
- **Files:** `services/api/.../admin/AdminReports.java`, `apps/app/src/features/admin/funnel.tsx`, `docs/product/overview.md` ("How we know").
- **Acceptance:** each overview measure has a source or is marked as a person check.
- **Tests:** scenario `admin.test.ts`.
- **Effort:** M · **Depends on:** — · **Risk:** none.

#### D-24 · Consistent answers across projects: conflicts shown, non-name answers promotable as proposals  (WP-D6)
- **Sources:** LEAD-003 · DEC-43
- **Problem:** two estimators answered the same S09 names differently (House A 68,713.56 m³ concrete line, House B none); `promote` accepts name answers only (`Decisions.java:141` `not_promotable`).
- **Why it matters:** the same model gives different BoQs to different people.
- **Change and approach:** when answering, show "this name was answered differently in project X"; an org report of conflicting answers (same question id, different answers); estimators can *propose* promotion of any answer; library editors accept name answers into the org dictionary and contradiction preferences into resolution settings.
- **Files:** `services/api/.../boq/Decisions.java`, `library/*`, `packages/api/openapi.yaml` + `npm run api:gen`, `apps/app/src/features/questions/*`, `apps/app/src/features/library/*`.
- **Acceptance:** the House A/B repro shows the conflict in both projects and in the org report.
- **Tests:** scenario `questions.test.ts`.
- **Effort:** M · **Depends on:** A-43 · **Risk:** cross-project reads — only for users who can see both, or anonymised counts.

#### D-25 · An audit that says what changed: before/after values, answer history, `edits.imported`  (WP-D6)
- **Sources:** LEAD-006 · FM-38
- **Problem:** `decision.set {kind, questionId}`, `line.edited {lineKey}`, `preset.published {kind}`, `revision.submitted {reviewers:1}`; decisions list/CSV read `superseded_at IS NULL` only (`Decisions.java:189`); action names differ from F09 §6; no `edits.imported`.
- **Why it matters:** "who changed this quantity from what to what, and why" can't be answered.
- **Change and approach:** before/after in `decision.set/cleared`, `line.edited`, `manual_line.*`, `preset.published` (version, note); a per-question history endpoint and Decisions page drawer; CSV includes superseded rows; `edits.imported` event; F09 §6 updated to the code's names.
- **Files:** `services/api/.../audit/*`, `boq/Decisions.java`, `boq/Adjustments.java`, `library/Library.java`, `packages/api/openapi.yaml` + `npm run api:gen`, `apps/app/src/features/decisions/*`, `docs/product/features/F09-review-approve-issue.md`.
- **Acceptance:** the overwrite repro shows both answers and who gave them; audit rows carry before/after.
- **Tests:** scenario `audit.test.ts`.
- **Effort:** M · **Depends on:** — · **Risk:** audit retention (P54 Q45) unchanged.

#### D-26 · Library editors see where their presets are used, can promote, and read the library audit  (WP-D6)
- **Sources:** LEAD-005, LEAD-018
- **Problem:** library editors see 0 projects; `GET /presets/{id}/usage` returns `[]` for them (`Library.java:71-85` filters by membership); 404 on decisions, so no promotion; org audit 403 (`required: admin`); CSV shows entity ids.
- **Why it matters:** the standards owner can't judge impact or do the promotion F05 assigns.
- **Change and approach:** `library_editor` gets read access to where-used (names), project decisions (for promotion) and a library-filtered audit; an org-wide "answers worth promoting" list; CSV gains entity names; `permissions.md` updated.
- **Files:** `services/api/.../library/Library.java`, `boq/Decisions.java`, `audit/*`, `org/OrgAccess*`, `docs/domain/permissions.md`, `apps/app/src/features/library/preset-usage.tsx`.
- **Acceptance:** `s12-libvis.mjs` scenario: library editor sees usage 2 and can promote.
- **Tests:** scenario `permissions.test.ts` rows.
- **Effort:** M · **Depends on:** D-24 · **Risk:** wider visibility — read-only, audited.

#### D-27 · Optional approval for library publishes  (WP-D6)
- **Sources:** LEAD-008 (governance part)
- **Problem:** one library editor publishes and defaults the firm's rule set with no review; promotions publish immediately.
- **Why it matters:** one person can change how the whole firm measures.
- **Change and approach:** org setting "Library changes need approval": publish becomes "submit for approval" reusing the review flow (reviewer ≠ author); promotions become proposals (D-24) under the setting.
- **Files:** `services/api/.../library/Library.java`, org settings, `packages/api/openapi.yaml` + `npm run api:gen`, `apps/app/src/features/library/publish-dialog.tsx`.
- **Acceptance:** with the setting on, publish needs a second person.
- **Tests:** scenario `library-publish.test.ts`.
- **Effort:** M · **Depends on:** A-45, D-24 · **Risk:** none.

#### D-28 · Approval policy: only the chosen reviewers, notices to them, strict four-eyes  (WP-D7)
- **Sources:** LEAD-009 · DEC-61 · verify-backend LEAD-009
- **Problem:** an org admin not chosen approved and saved (`200`, `200`); the chosen reviewer gets `version.saved` but no notice of the approval; four-eyes checks only submitter ≠ approver.
- **Why it matters:** a firm can't require a named checker.
- **Change and approach:** org option "Only chosen reviewers may approve"; notify chosen reviewers when someone else approves; option "approver ≠ saver"; F09 §4 extended.
- **Files:** `services/api/.../boq/Boqs.java`, `project/ProjectAccess.java`, org settings, `realtime/Notifications.java`, `packages/api/openapi.yaml` + `npm run api:gen`, `docs/product/features/F09-review-approve-issue.md`.
- **Acceptance:** with the option on, the admin gets 403; notices delivered.
- **Tests:** scenario `versions-roles.test.ts`.
- **Effort:** S · **Depends on:** B-14, A-46 · **Risk:** none.

#### D-29 · Org policy of allowed presets; "differs from the project default" marks  (WP-D7)
- **Sources:** LEAD-015
- **Problem:** `BoqInputs.validate` (`BoqInputs.java:59-90`) accepts any published system or org preset; estimators can switch a BoQ to ACME/demo presets.
- **Why it matters:** BoQs drift off the firm standard by mistake.
- **Change and approach:** org setting: allowed presets per kind (`firm presets only` / list); BoQ inputs outside the project defaults get a "differs from default" badge.
- **Files:** `services/api/.../boq/BoqInputs.java`, org settings, `packages/api/openapi.yaml` + `npm run api:gen`, `apps/app/src/features/boqs/setup-tab.tsx`.
- **Acceptance:** with "firm presets only", choosing a system example → 409 with a reason.
- **Tests:** scenario `boqs.test.ts`.
- **Effort:** S · **Depends on:** A-44, C-42 · **Risk:** none.

#### D-30 · A team dashboard and opt-in project-wide "Needs you"  (WP-D7)
- **Sources:** LEAD-010 · verify-product LEAD-010
- **Problem:** `org/Attention.java:24-79` restricts every branch to the user; the owner's attention was `[]` while a review waited.
- **Why it matters:** a lead of 20–30 has nowhere to see the department's state.
- **Change and approach:** `/{org}/team` for owners/admins (and leads opting in): open reviews with age, blocking questions per project, BoQs not regenerated after a new model version, recent confirmations, filters by person/project.
- **Files:** `services/api/.../org/Attention.java` (team query), `packages/api/openapi.yaml` + `npm run api:gen`, `apps/app/app/(app)/[org]/team/page.tsx` (new).
- **Acceptance:** the lead sees every open review in the org.
- **Tests:** scenario `orgs.test.ts`.
- **Effort:** M · **Depends on:** — · **Risk:** none.

#### D-31 · Teams, bulk staffing and copying members  (WP-D7b)
- **Sources:** LEAD-014 · FM-101
- **Problem:** `POST /projects/{id}/members` takes one `{userId, role}`; invitations `{email, role}` only; no groups.
- **Why it matters:** staffing and offboarding 20–30 people is manual and error-prone.
- **Change and approach:** org teams with a default project role; add a team or many people to a project; "copy members from project X"; choose projects when inviting; bulk remove on offboarding. Custom roles stay out (later).
- **Files:** `services/api/.../org/*`, `project/*`, a Flyway migration, `packages/api/openapi.yaml` + `npm run api:gen`, `apps/app/app/(app)/[org]/projects/[projectId]/settings/page.tsx`, `apps/app/src/features/settings/members-settings.tsx`.
- **Acceptance:** adding a team adds all its members with the team's role.
- **Tests:** scenario `projects.test.ts`.
- **Effort:** L · **Depends on:** — · **Risk:** permission edge cases — team role is a default, project role wins.

#### D-32 · Model version list: used by, notes, compare summaries, delete  (WP-D8)
- **Sources:** FM-19 (rest; failed-version removal → C-39)
- **Problem:** the version page shows the note; no "used by", no compare, the app never calls `DELETE /model-versions/{id}` for good versions.
- **Why it matters:** housekeeping across many projects.
- **Change and approach:** version rows with used-by BoQs, note edit, select two → compare input-check summaries, delete unused versions.
- **Files:** `apps/app/src/features/models/*`, `services/api/.../model/Models.java` (used-by), `packages/api/openapi.yaml` + `npm run api:gen`.
- **Acceptance:** an unused version can be deleted; a used one shows where.
- **Tests:** scenario `model-versions.test.ts`.
- **Effort:** M · **Depends on:** C-39 · **Risk:** none.

#### D-33 · Open an earlier run read-only  (WP-D8)
- **Sources:** FM-22
- **Problem:** the sheet renders only the current run; the Versions tab lists runs without "open".
- **Why it matters:** "what did we send last Tuesday?" without saving a version every time.
- **Change and approach:** route `…/boqs/{id}/runs/{runId}` rendering the sheet read-only with a banner; row click in Versions.
- **Files:** `apps/app/app/(app)/[org]/projects/[projectId]/boqs/[boqId]/runs/[runId]/page.tsx` (new), `apps/app/src/features/versions/*`.
- **Acceptance:** an older run opens read-only with its lines (index rebuilt on demand, K6).
- **Tests:** e2e-java.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### D-34 · Scope rules per model editable  (WP-D8)
- **Sources:** FM-18
- **Problem:** the Setup tab shows "Whole model / N rules" as static text (`setup-tab.tsx:186-187`); D44 specifies include/exclude filters.
- **Why it matters:** federation needs per-model scope.
- **Change and approach:** "Edit scope" opens a selector builder (reusing the rule-set selector UI) in a drawer; stored on the BoQ input; the engine already honours scope.
- **Files:** `apps/app/src/features/boqs/setup-tab.tsx`, `apps/app/src/features/library/rule-set/*` (selector builder), `services/api/.../boq/BoqInputs.java`.
- **Acceptance:** excluding a class from one model changes the run's coverage accordingly.
- **Tests:** scenario `federation.test.ts`.
- **Effort:** M · **Depends on:** — · **Risk:** none.

#### D-35 · Library depth: rebase on latest, unarchive, rename ids across documents, structured version diff, "keep other columns" on import  (WP-D8)
- **Sources:** FM-41 (rest; stale-draft protection → A-43)
- **Problem:** none of these exist (no rebase or unarchive-preset operation in `openapi.yaml`).
- **Why it matters:** library editors need to see what changed before publishing.
- **Change and approach:** manual rebase (A-43's machinery), unarchive op, id rename across a preset's documents through the engine AST (B-13), a structured diff view (rules/codes/entries) building on `library/json-diff.ts`, import option to keep unmapped columns.
- **Files:** `services/api/.../library/Library.java`, `packages/api/openapi.yaml` + `npm run api:gen`, `apps/app/src/features/library/*`, `engine/ifc_boq/codelist_import.py`.
- **Acceptance:** each sub-feature usable from the Library.
- **Tests:** scenario `library.test.ts`, `codelists.test.ts`.
- **Effort:** L · **Depends on:** A-43, B-13 · **Risk:** split per sub-feature if large.

#### D-36 · Stale-edit detection: an edited line whose engine quantity moved is flagged in the sheet  (WP-D8)
- **Sources:** ENG-019 · FM-112 · verify-engine ENG-019 (change report already shows it)
- **Problem:** overrides store the current engine quantity (`overrides.py:25-28`); the change report and line detail show the engine value moving, but the sheet has no flag and the value at edit time isn't kept.
- **Why it matters:** a 512 m² override stays when the model grows to 600 m².
- **Change and approach:** store `engineQuantityAtEdit` on the override (types first); when the new engine value differs beyond a tolerance, a non-blocking `stale_override` question and an edit-marker state in the sheet; BR-09 updated.
- **Files:** `packages/types/src/*` + codegen, `engine/ifc_boq/overrides.py`, `services/api/.../boq/Adjustments.java`, a Flyway migration, `apps/app/src/features/boq-sheet/*`, `docs/domain/business-rules.md`.
- **Acceptance:** Duplex v1 edit, v2 with a changed wall → question + marker.
- **Tests:** `test_overrides.py`; scenario `line-edits.test.ts`.
- **Effort:** M · **Depends on:** — · **Risk:** none.

#### D-35b · Library depth II: rebase a "Based on it" clone on the latest original; rename ids across documents  (WP-D8b)
- **Sources:** FM-41 (rest) · split from D-35 (DEC-216)
- **Problem:** a "Based on it" clone (a patch on an original preset) is rebased only when the original publishes and the clone has an open draft (TF-140); a clone pinned to an older original version has no "rebase on latest" of its own. An item, derived-rule or term id can't be renamed with its references (derived rules' sources, map rules' `ruleId`, `remove`, question setups, dictionary entries' terms) in one step.
- **Why it matters:** library editors keep office patches on a system preset that moves on; ids are the keys line edits and decisions hang on.
- **Change and approach:** a "Rebase on version n" action on a clone (A-43's machinery: keep mine / take theirs per conflicting entry, a new draft extending the latest original); an id rename through an engine RPC that parses every reference (as `renamePresetParam`, B-13), across the preset's documents, with a list of what it changed and a warning that line edits and decisions keyed by the old id stop matching.
- **Files:** `services/api/.../library/Library.java`, `engine/ifc_boq/rpc.py`, `packages/api/openapi.yaml` + `npm run api:gen`, `apps/app/src/features/library/*`.
- **Acceptance:** a clone of As modelled pinned to an older version is rebased on the latest from its page; renaming an item id updates every reference and the preset still checks clean.
- **Tests:** scenario `library.test.ts`; engine RPC test.
- **Effort:** M · **Depends on:** D-35 · **Risk:** an id rename orphans line edits keyed by the old id (say so in the dialog).

#### D-37 · Measurement aids for work not in the model: lines from other lines, block import, item templates  (WP-D9)
- **Sources:** PRD-008 · FM-123 (partial) · verify-product PRD-008
- **Problem:** derived rules and manual-line formulas over `building.*` and answers exist; missing: manual-line formulas over other lines, a CSV/Excel block import outside the round trip, firm item templates; no 2D/PDF.
- **Why it matters:** design-stage tender BoQs include much non-modelled work.
- **Change and approach:** manual-line formula context gains `line("key")`/`lines(code)` (evaluated by the engine, rule 4); "Import lines" from CSV/xlsx into manual lines with a mapping step; item templates per firm (a classification's item texts + default unit/kind) offered in Add line; PDF takeoff stays out (later).
- **Files:** `engine/ifc_boq/expr.py` (functions), `engine/ifc_boq/rules.py`, `packages/types/src/rules.ts` + codegen, `engine/ifc_boq/sheets/boq_import.py`, `apps/app/src/features/boq-sheet/edit-dialogs.tsx`, `services/api/.../boq/*`.
- **Acceptance:** a manual line "10 % of line X" updates when X changes; a CSV of 20 lines imports.
- **Tests:** engine expr tests; scenario `line-edits.test.ts`.
- **Effort:** L · **Depends on:** A-30 · **Risk:** dependency cycles between lines — the engine refuses cycles.

#### D-38 · Client template / previous-BoQ import  (WP-D9)
- **Sources:** FM-47
- **Problem:** only preset templates and the edits round trip exist.
- **Why it matters:** QS-led firms work to client templates.
- **Change and approach:** import a client's BoQ workbook as a classification (codes, item texts, order) with a column-mapping step (reusing code-list import), so lines map to the client's structure.
- **Files:** `engine/ifc_boq/codelist_import.py`, `apps/app/src/features/library/classification/code-import.tsx`.
- **Acceptance:** a sample client workbook becomes a classification used by a BoQ.
- **Tests:** `test_codelist_import.py`.
- **Effort:** M · **Depends on:** — · **Risk:** none.

#### D-39 · Setup wizard "start from your last BoQ"  (WP-D9)
- **Sources:** FM-103 · Q23
- **Problem:** after v1 per P16; not built.
- **Why it matters:** repeat project types.
- **Change and approach:** wizard option to start from a saved BoQ's presets and answers (as org drafts).
- **Files:** `apps/app/src/features/setup/*`, `services/api/.../library/*`.
- **Acceptance:** a second-project wizard can copy the first BoQ's setup.
- **Tests:** scenario `setup.test.ts`.
- **Effort:** S · **Depends on:** C-35 · **Risk:** none.

#### D-40 · Export formats I: a format adapter with CSV, PDF and a dimension sheet  (WP-D10)
- **Sources:** CAS-003 (PDF), QS-016 (CSV, dimension sheet), PRD-005 · FM-46 · DEC-53
- **Problem:** `exportRun` `format: enum [xlsx]` (`openapi.yaml:1374`); no PDF of any kind; no CSV of the BoQ; no dimension-sheet export for a second QS's check.
- **Why it matters:** casual users send PDFs; QSs check dimension sheets.
- **Change and approach:** an exporter interface in the engine (`export_<format>.py`); `csv` (BoQ lines), `pdf` (issue profile, rendered from the same layout as C-21/C-22 via a headless renderer or ReportLab), `dimsheet` (per element timesing/dims/squaring from the trace); contract enum extended.
- **Files:** `engine/ifc_boq/export_*.py`, `engine/requirements.txt`, `packages/api/openapi.yaml` + `npm run api:gen`, `services/api/.../boq/BoqExports.java`, `apps/app/src/features/exports/exports-tab.tsx`.
- **Acceptance:** Duplex PDF on landscape pages with headers; CSV opens in Excel with correct decimals per org format.
- **Tests:** export tests per format.
- **Effort:** L · **Depends on:** C-22 · **Risk:** PDF engine weight in the worker image.

#### D-41 · Export formats II: GAEB DA XML, ÖNORM A 2063, IfcCostSchedule (after a sourcing check)  (WP-D10)
- **Sources:** PRD-005 · FM-46 · DEC-53
- **Problem:** no national tender exchange formats; Q12 open.
- **Why it matters:** DE/AT public tenders can require GAEB files.
- **Change and approach:** first a sourcing check per format recorded in `docs/domain/sourcing-and-licensing.md` (schema use only; no licensed texts, tables or code lists; rule 8); then adapters on D-40's interface; IfcCostSchedule via ifcopenshell.
- **Files:** `engine/ifc_boq/export_gaeb.py`, `export_onorm.py`, `export_ifc_cost.py` (new), `docs/domain/sourcing-and-licensing.md`, `docs/product/open-questions.md` (Q12).
- **Acceptance:** a GAEB file validates against the public schema; nothing licensed in the repo.
- **Tests:** schema validation tests (schema fetched at test time if its licence forbids committing it).
- **Effort:** L · **Depends on:** D-40 · **Risk:** licensing — stop and record if a format can't be implemented without licensed material.

#### D-41b · Export formats III: GAEB DA XML and ÖNORM A 2063 (owner: Q12 and licence terms)  (WP-D10b)
- **Sources:** PRD-005 · FM-46 · split from D-41 (DEC-223)
- **Problem:** D-41's sourcing check (`docs/domain/sourcing-and-licensing.md`) found GAEB's terms for a sold product unverified and ÖNORM A 2063 a paid standard; whether DACH firms need either at launch is Q12.
- **Why it matters:** DE/AT public tenders can require GAEB files.
- **Change and approach:** once the owner answers Q12 and has the terms (or a licence), adapters on D-40's interface (`export_formats.FORMATS`), schema use only, nothing licensed in the repo (rule 8).
- **Files:** `engine/ifc_boq/export_gaeb.py`, `export_onorm.py` (new), `docs/domain/sourcing-and-licensing.md`, Q12.
- **Acceptance:** a GAEB file validates against the public schema; nothing licensed in the repo.
- **Tests:** schema validation tests (schema fetched at test time if its licence forbids committing it).
- **Effort:** M · **Depends on:** D-40, the owner's Q12 and licence terms · **Risk:** licensing.

#### D-42 · Faces and rooms: recesses from geometry, openings placed on faces, per-face embedded intersection, 2nd-level space boundaries  (WP-D11)
- **Sources:** FM-85, FM-91, FM-93 · QS-009 (follow-up)
- **Problem:** recess only when typed (`measure.py:143-148`); openings shared in proportion across faces; space boundaries topology only (`parse.py:773-783`).
- **Why it matters:** chases, niches and which face an opening is on drive finishes and reveals.
- **Change and approach:** detect recesses as void features in the wall body; place each opening on the faces it cuts; per-face embedded intersection; read `IfcRelSpaceBoundary` 2nd-level geometry when present.
- **Files:** `engine/ifc_boq/measure.py`, `engine/ifc_boq/geometry.py`, `engine/ifc_boq/parse.py`.
- **Acceptance:** finish areas per face match a hand check on a fixture with a niche and a one-sided opening.
- **Tests:** `test_faces_rooms.py`, `test_scope_recess_building.py`.
- **Effort:** L · **Depends on:** A-09, A-11 · **Risk:** geometry robustness — fall back to today's method with a log entry.

#### D-42b · Faces II: per-face embedded intersection, 2nd-level space boundaries  (WP-D11b)
- **Sources:** FM-93 · QS-009 (follow-up) · split from D-42 (DEC-224)
- **Problem:** an element embedded in a wall (a column showing through one face) does not reduce that face; rooms take their faces from mesh contact, not from `IfcRelSpaceBoundary` 2nd-level geometry where a model has it.
- **Why it matters:** finishes on walls with columns, and rooms bounded at wall centre lines by some tools.
- **Change and approach:** intersect each embedded element with the host's faces (the part of its body that reaches a face, on that face's plane) and take it off that face; read `IfcRelSpaceBoundary2ndLevel` connection surfaces (polygons on planes) as room contacts when present, mesh contact otherwise.
- **Files:** `engine/ifc_boq/geometry.py`, `parse.py`, `measure.py`; a hand-written fixture with 2nd-level boundaries and a column through one face.
- **Acceptance:** a column showing on one face of a wall reduces only that face by its footprint; a model with 2nd-level boundaries gives room faces equal to the boundary areas.
- **Tests:** engine tests on the hand-written fixtures.
- **Effort:** M · **Depends on:** D-42 · **Risk:** geometry robustness — fall back to today's method with a log entry.

#### D-43 · Infrastructure parts get a location; terrain and planting measured by area/volume  (WP-D11)
- **Sources:** FM-88, FM-89
- **Problem:** IfcBridgePart/IfcRoadPart lines get no location (`parse.py:56-58`); `IfcGeographicElement` counted `nr` (`families.json:38`).
- **Why it matters:** infrastructure and landscape quantities.
- **Change and approach:** facility parts as location levels; geographic elements measured by area/volume with a rule item (off by default).
- **Files:** `engine/ifc_boq/parse.py`, `engine/ifc_boq/data/families.json`, `presets/rules/as-modelled.json`.
- **Acceptance:** an IFC4.3 fixture (S04) shows locations; S07 "Pad 2" can be measured as terrain area.
- **Tests:** engine tests.
- **Effort:** M · **Depends on:** A-07 · **Risk:** none.

#### D-44 · Tool coverage: ArchiCAD quantity names verified; design options and renovation phases from more tools  (WP-D11)
- **Sources:** FM-94, FM-97
- **Problem:** ArchiCAD names in `quantity_sources.json` are guesses; design options measured but unused; phases from Revit/IFC Status only.
- **Why it matters:** IFC from any tool (overview strength).
- **Change and approach:** verify ArchiCAD (and Allplan/Tekla) names against corpus files (`fixtures/corpus`, catalogue); options: an option filter on BoQ inputs; phases from ArchiCAD renovation status and Allplan.
- **Files:** `engine/ifc_boq/data/quantity_sources.json`, `engine/ifc_boq/measure.py:66-68`, `docs/testing/ifc-corpus-catalogue.md`.
- **Acceptance:** ArchiCAD corpus files adopt reported quantities that match geometry.
- **Tests:** corpus run (`npm run corpus`).
- **Effort:** M · **Depends on:** — · **Risk:** none.

#### D-45 · Cancellation inside long native calls  (WP-D11)
- **Sources:** FM-96
- **Problem:** `JobCancelled` checked between stages only (`worker.py:41,132,400`).
- **Why it matters:** a cancelled big parse keeps a worker busy.
- **Change and approach:** run the geometry iterator in a child process that the worker kills on cancel; partial results discarded.
- **Files:** `engine/ifc_boq/worker.py`, `engine/ifc_boq/parse.py`.
- **Acceptance:** cancelling S06 mid-geometry frees the worker within 5 s.
- **Tests:** `test_worker.py`.
- **Effort:** M · **Depends on:** B-22 · **Risk:** memory doubling — stream (B-22) first.

#### D-46 · IDS input checks per preset  (WP-D11)
- **Sources:** FM-99
- **Problem:** v1 "out"; firms want model requirements checked against their rules.
- **Why it matters:** better models, fewer questions.
- **Change and approach:** a preset may carry an IDS file; the input-check report evaluates it with ifcopenshell's IDS support and lists failures with "Show in 3D".
- **Files:** `engine/ifc_boq/` (ids check), `packages/types/src/*` + codegen, `apps/app/src/features/models/*`.
- **Acceptance:** an IDS requiring `IsExternal` on walls reports missing ones.
- **Tests:** engine test with a small IDS.
- **Effort:** M · **Depends on:** — · **Risk:** none.

#### D-47 · MFA for users and platform admins  (WP-D12)
- **Sources:** FM-10 (MFA part)
- **Problem:** no TOTP or WebAuthn (TF-048).
- **Why it matters:** platform admins see every org's metadata; enterprises require MFA.
- **Change and approach:** TOTP (and WebAuthn later) with recovery codes; mandatory for platform admins, org setting to require for members.
- **Files:** `services/api/.../identity/*`, a Flyway migration, `packages/api/openapi.yaml` + `npm run api:gen`, `apps/app/src/auth/*`, `apps/app/app/(app)/account/page.tsx`.
- **Acceptance:** admin sign-in requires a second factor.
- **Tests:** `NativeAuthTest`, `AccountSecurityTest`.
- **Effort:** M · **Depends on:** — · **Risk:** lockout — recovery path for the operator.

#### D-48 · Per-org data export and account deletion  (WP-D12)
- **Sources:** FM-75
- **Problem:** `/me` has get/patch only; no org export.
- **Why it matters:** leaver handling, exit planning, data protection.
- **Change and approach:** org export job (presets, projects, models' files, BoQs, decisions, audit) to a zip; account deletion that anonymises audit references ("deleted user").
- **Files:** `services/api/.../org/*`, `identity/*`, `maintenance/*`, `packages/api/openapi.yaml` + `npm run api:gen`.
- **Acceptance:** export downloads; a deleted user shows as "deleted user" everywhere.
- **Tests:** scenario tests.
- **Effort:** M · **Depends on:** — · **Risk:** export size — job with signed URL.

#### D-49 · Audit rows for failed permission checks  (WP-D12)
- **Sources:** FM-76 (permission part; webhooks → D-15)
- **Problem:** the 55 refused calls of the IDOR sweep left no audit trace.
- **Why it matters:** detecting probing.
- **Change and approach:** rate-limited audit of denied access (actor, route, resource type; no foreign ids leaked to the actor); admin health counter.
- **Files:** `services/api/.../project/ProjectAccess.java`, `audit/*`.
- **Acceptance:** a cross-org 404 writes one audit row per minute per actor/route.
- **Tests:** scenario `isolation.test.ts`.
- **Effort:** S · **Depends on:** A-37 · **Risk:** audit volume — sampling.

#### D-50 · Scoped storage identity for workers  (WP-D12)
- **Sources:** FM-74 (rest) · DEC-64
- **Problem:** engine workers hold the full storage key (P54 Q47 accepted for the pilot).
- **Why it matters:** a compromised worker reads every tenant's files.
- **Change and approach:** per-job presigned URLs (Java passes signed GET/PUT URLs for exactly the job's objects) instead of a storage key in the worker.
- **Files:** `services/api/.../worker/*`, `storage/ObjectStorage.java`, `engine/ifc_boq/storage.py`, `ops/pilot/compose.yaml`.
- **Acceptance:** the worker container has no storage credentials; jobs still run.
- **Tests:** `NativeWorkerTest`.
- **Effort:** M · **Depends on:** A-36 · **Risk:** URL expiry on long jobs — refresh endpoint.

#### D-51 · Enterprise SSO and SCIM  (WP-D12)
- **Sources:** FM-10 (SSO part) · overview O8 (SSO "out of v1", planned here)
- **Problem:** `OidcConfiguration.java` is one optional platform-wide issuer, not per-org SSO; no SCIM.
- **Why it matters:** departments of 25+ get asked for SSO by IT.
- **Change and approach:** per-org OIDC/SAML connections (verified domain), JIT provisioning, SCIM 2.0 users/groups mapped to teams (D-31); P22 single session still applies.
- **Files:** `services/api/.../identity/*`, `org/*`, a Flyway migration, `packages/api/openapi.yaml` + `npm run api:gen`.
- **Acceptance:** an org signs in through a test IdP; SCIM deprovisioning removes membership.
- **Tests:** JUnit with a mock IdP.
- **Effort:** L · **Depends on:** D-47, B-16; its SCIM part also on the teams of WP-D7b (DEC-213) · **Risk:** large; split SSO and SCIM.

#### D-52 · Coordinate alignment between federated models  (WP-D13)
- **Sources:** FM-20 · Q11
- **Problem:** federation only warns (`federation_coordinates`).
- **Why it matters:** misaligned discipline models break overlap and duplicate checks.
- **Change and approach:** detect offsets from shared GlobalIds / grid / survey points; propose a transform as a question; apply to geometry comparisons (never to the model, D18).
- **Files:** `engine/ifc_boq/federation.py`, `packages/types/src/*` + codegen.
- **Acceptance:** a fixture with a 10 m offset is aligned after answering.
- **Tests:** `test_federation.py`.
- **Effort:** L · **Depends on:** A-18, A-19 · **Risk:** none.

#### D-53 · Pull models from CDEs (ACC, Trimble Connect)  (WP-D13b)
- **Sources:** FM-100
- **Problem:** every model version needs download + upload.
- **Why it matters:** "a new version takes minutes".
- **Change and approach:** a CDE connector interface (OAuth per org) with ACC first: pick a file, import as a version, optional watch for new versions; stays an optional module-like adapter.
- **Files:** `services/api/.../model/*` (connector), `apps/app/src/features/models/*`, `docs/architecture/modules.md`.
- **Acceptance:** an ACC sandbox file imports as a version.
- **Tests:** connector contract tests with a fake CDE.
- **Effort:** L · **Depends on:** C-38 · **Risk:** vendor API terms.
- **Status (2026-12-01):** split to WP-D13b and skipped: it needs the owner's ACC app registration and sandbox (DEC-242).

#### D-54 · Viewer filter bar shared with the sheet: class, type, material, "changed since"  (WP-D13)
- **Sources:** FM-33
- **Problem:** the viewer has colour mode + storey only (`model-viewer.tsx`); design-system specifies a shared filter bar.
- **Why it matters:** sheet and 3D tell the same story only with shared filters.
- **Change and approach:** one `FilterBar` (C-01 chips) bound to both panes; filters by IFC class, type, material term, changed since a revision.
- **Files:** `apps/app/src/features/viewer/*`, `apps/app/src/features/boq-sheet/*`.
- **Acceptance:** filtering by material in 3D filters the sheet and vice versa.
- **Tests:** app unit tests; e2e-java.
- **Effort:** M · **Depends on:** C-01, C-55 · **Risk:** none.

#### D-55 · Viewer at scale: merged meshes, id-buffer picking, large "Show in 3D"  (WP-D13)
- **Sources:** FM-34
- **Problem:** per-mesh picking (`scene-view.ts`); "Show in 3D" from a question > 300 GlobalIds unsupported.
- **Why it matters:** > 200k-element models.
- **Change and approach:** merged geometry per material with an id buffer for picking; batched highlighting; large selections streamed.
- **Files:** `apps/app/src/features/viewer/scene-view.ts`, `links.ts`, `webgl.ts`.
- **Acceptance:** a 200k-element model stays interactive (B-07 budget).
- **Tests:** B-07 perf spec.
- **Effort:** L · **Depends on:** B-18 · **Risk:** none.

#### D-56 · Pilot operations: off-host backups, alert destination, error tracking, traces  (WP-D14b)
- **Sources:** FM-79
- **Problem:** known-limitations "Operations": backups not installed with an off-host copy; no alert destination, error tracking or trace store.
- **Why it matters:** the only environment holds customer data (P51).
- **Change and approach:** install the backup timer with an off-host copy (encrypted), restore drill documented; alert destination (email/webhook) for `AlertMonitor`; self-hosted or provider-neutral error tracking and OpenTelemetry traces behind config.
- **Files:** `ops/pilot/*`, `docs/operations/pilot.md`, `services/api/.../maintenance/*`.
- **Acceptance:** a restore drill from the off-host copy succeeds; a forced error appears in the tracker.
- **Tests:** `BackupRestoreTest` extended; manual drill.
- **Effort:** M · **Depends on:** — · **Risk:** needs operator access to the pilot host.

#### D-57 · Admin console: ops links, webhook failures and bounces tracked, support inbox and announcements  (WP-D14)
- **Sources:** FM-70 (partial), FM-102
- **Problem:** health tiles for webhook failures and email bounces show "Not tracked" (`health.tsx:21-34`); no ops links; no support inbox or announcements (F19 "Later").
- **Why it matters:** operating a growing pilot.
- **Change and approach:** feed the two tiles (D-15 webhook failures, SMTP bounce handling in `EmailDelivery`); ops dashboard links from platform settings; support messages from D-11's form into an admin inbox; announcements shown in the app shell.
- **Files:** `services/api/.../admin/*`, `mail/EmailDelivery.java`, `apps/app/src/features/admin/health.tsx`, `apps/app/app/(admin)/admin/*`.
- **Acceptance:** tiles show numbers; a support message reaches the inbox.
- **Tests:** scenario `admin.test.ts`.
- **Effort:** M · **Depends on:** D-15, D-11 · **Risk:** none.

#### D-58 · A staging environment (overturns P51 — owner to confirm)  (WP-D14b)
- **Sources:** FM-78 · DEC-63
- **Problem:** booqlet.com is the only environment and every green push deploys there (P51).
- **Why it matters:** risky changes (CSP, auth, migrations) are first exercised on the pilot.
- **Change and approach:** **do not start until the owner confirms.** Then: a second compose stack from `ops/pilot` with its own data, deploy from `main` to staging first and promote by tag.
- **Files:** `ops/pilot/*`, `.github/workflows/ci.yml`, `docs/operations/*`, `docs/decisions.md`.
- **Acceptance:** a push deploys to staging; production deploys on promotion.
- **Tests:** CI.
- **Effort:** M · **Depends on:** D-56 · **Risk:** cost and process change — owner decision.

#### D-59 · On-premise packaging  (WP-D14b)
- **Sources:** FM-109 · P09
- **Problem:** cloud only ("later").
- **Why it matters:** some firms can't put models in a vendor cloud.
- **Change and approach:** a documented single-host package (compose + Helm chart) with the same images, licence/entitlement file instead of the admin console's plans, update procedure.
- **Files:** `ops/onprem/*` (new), `docs/operations/*`.
- **Acceptance:** a clean VM installs and runs `local:check`-equivalent.
- **Tests:** a CI job building the package.
- **Effort:** L · **Depends on:** D-56 · **Risk:** support burden — owner decision on offering it.

#### D-60 · Pricing module, slice 1: a firm rate library keyed by item code  (WP-D15)
- **Sources:** PRD-021, PRD-020 · FM-122 · DEC-03, DEC-54
- **Problem:** no rates in the product; the Excel Rate column is the only workaround; the design-stage cost check needs rates.
- **Why it matters:** the most frequent design-firm BoQ use is a cost plan.
- **Change and approach:** inside the optional pricing module (own API file `packages/pricing-api/openapi-pricing.yaml`, own schema, own backend module, own frontend package; P36): a firm rate list (code → rate, unit, currency, valid from), a Pricing tab showing amounts per line and section totals, rates written into the Excel Rate column; plan entitlement and platform flag; the core never imports it (ArchUnit rule).
- **Files:** `packages/pricing-api/openapi-pricing.yaml`, `services/api/.../extension/*` (extension points), a new pricing backend module, a new frontend package under `packages/`, `docs/architecture/modules.md`, `docs/product/features/F20-pricebooks-and-pricing.md`.
- **Acceptance:** with the module on, a BoQ shows priced totals; with it off (or removed), the core builds and every core test passes.
- **Tests:** module tests; ArchUnit "core never depends on pricing".
- **Effort:** L · **Depends on:** C-22, C-23 · **Risk:** creeping core dependencies — ArchUnit gate.

#### D-61 · Pricing module: pricebooks and the firm's estimate (F20)  (WP-D15)
- **Sources:** FM-72 · PRD-020
- **Problem:** contract only (P48).
- **Why it matters:** O10.
- **Change and approach:** implement F20 on slice 1's foundation: pricebooks per firm, manual matching of items to lines, estimates per BoQ version.
- **Files:** pricing module (backend, frontend), `packages/pricing-api/openapi-pricing.yaml`, `docs/product/features/F20-pricebooks-and-pricing.md`.
- **Acceptance:** F20 acceptance criteria met.
- **Tests:** module scenario tests.
- **Effort:** L · **Depends on:** D-60 · **Risk:** scope — split by F20 section.

#### D-62 · Pricing module: vendors (F17), including the admin vendors section  (WP-D16)
- **Sources:** FM-65, FM-70 (vendors part)
- **Problem:** contract only (P48).
- **Why it matters:** O10.
- **Change and approach:** vendor accounts linked by invitation (P21/P28), vendor pricebooks shared per firm; admin console vendors section.
- **Files:** pricing module, `apps/app/app/(admin)/admin/*`, `docs/product/features/F17-vendors.md`.
- **Acceptance:** F17 acceptance criteria met.
- **Tests:** module scenario tests.
- **Effort:** L · **Depends on:** D-61 · **Risk:** a third access kind — security review.

#### D-63 · Pricing module: offer requests (F11)  (WP-D16)
- **Sources:** FM-43 · PRD-020
- **Problem:** contract only (P48); no formal tendering (P34).
- **Why it matters:** O10.
- **Change and approach:** send the whole BoQ or a part to vendors; offers filled from their pricebooks; side-by-side comparison; no packages, sealed bids or award (P34).
- **Files:** pricing module, `docs/product/features/F11-offer-requests.md`.
- **Acceptance:** F11 acceptance criteria met.
- **Tests:** module scenario tests.
- **Effort:** L · **Depends on:** D-62 · **Risk:** none beyond scope.

### Phase E — consolidation of what the work found

Phases A–D are the review's plan. Executing them finds new problems, logged in PROGRESS.md's "New items
discovered" (N-01 onwards, execution rule 4) with a *proposed* package. Some of those packages are already done
when the item is found, and none of the proposals is in a package's Items list, so no session picks them up.
Phase E runs after the last Phase D package (owner's decision, 2026-11-27: one consolidation at the end, even if
some screens are then worked on twice) and turns the whole log into packages.

#### E-01 · Consolidate the new items into packages; settle the open decisions  (WP-E1)
- **Sources:** every row of PROGRESS.md "New items discovered" (N-01…N-41 at the time of writing, and every row added by Phases C and D); the items marked "owner to confirm" (B-16 / N-32, C-14, D-58) and every item left `blocked` or done with a documented fallback because an owner decision was missing
- **Problem:** the new items live only in a log; their proposed packages are often done (N-02 → WP-A3, N-09 → WP-A5, N-04/N-21 → WP-B3, N-05/N-28/N-29 → WP-B4) or were done without them; decisions left to the owner and operator steps (N-18, N-19, N-27, N-30, N-32, N-35) stay open indefinitely.
- **Why it matters:** rule 4 says new issues become items in a later package; without this step they become silent scope drops instead (CLAUDE.md rule 5 in spirit: nothing is silently dropped).
- **Change and approach:** two parts, in this order.
  1. **Settle the open decisions, by the session's own judgement.** List every open decision (an "owner to confirm" item, an `open (owner)` N row, a `blocked` item, a fallback taken in place of a decision). **Do not ask the owner** (owner's instruction, 2026-11-27): decide each one from `docs/product/overview.md` (outcomes, principles, non-goals), `docs/decisions.md` and the code, and record it in `docs/decisions.md` (a new D row, or the existing one amended) with the reasoning and the alternative not taken, and as a judgement call in section 3.6. A decision to make a change becomes an item in part 2; a decision against closes the item with the decision's id. Steps only someone with access to the pilot host or the repository's GitHub settings can perform (N-19, N-27, N-30 style) are not questions either: write them as a checklist in `docs/operations/pilot.md` and mark the N row `→ operator checklist`.
  2. **Consolidate.** For every N row still `open` (and every part-1 outcome that needs work): check it against the code as it is then; close what later work already fixed (with the commit); merge duplicates (e.g. N-12 + N-15); write each remaining one as an `E-nn` item in section 4 with the standard fields (Sources = its N ids); group them into new packages `WP-E2`, `WP-E3`… in section 5 after WP-E1, by area (engine changes that move numbers in their own package or packages, ordered for the baseline as DEC-74 does; then backend/API, app, docs and tooling), each with prerequisites, touches, entry/exit checks and expected baseline changes; add their rows to PROGRESS.md as `todo`; mark each N row `→ E-nn` (or `closed`, `fixed in …`, `declined (Pnn/Dnn)`).
  New rows found while executing the E packages are logged as before; when the last E package is done and open rows remain, a new consolidation item (E-nn, same two parts) is appended as the next package (E-45, WP-E11, added 2026-12-01 at the owner's request).
- **Files:** `docs/review/BLUEPRINT.md` (sections 4, 5, 7 if a finding mapping changes), `docs/review/PROGRESS.md`, `docs/decisions.md`, `docs/product/known-limitations.md`, `docs/changelog.md`.
- **Acceptance:** every N row has a final status (`→ E-nn`, closed, fixed, declined, operator checklist); every open decision is decided and recorded with its reasoning; `check-blueprint.py` OK with the new items and packages; the next package in section 5's order is the first new E package.
- **Tests:** `docs/review/tools/check-blueprint.py`; no code changes in this item.
- **Effort:** M · **Depends on:** — · **Risk:** a decision the owner would have made differently; mitigated by recording the reasoning and the alternative, so it can be reversed by a later item.

The items below are E-01's consolidation (WP-E1, 2026-12-01): every N row still open on the code as it was then,
merged where rows share a cause or a fix, each with its N ids as Sources. Rows closed, fixed, declined or moved
to the operator checklist are in PROGRESS.md's "New items discovered" with their final status.

#### E-02 · A reported `Gross*` area is the element's gross area; net is gross less openings  (WP-E2)
- **Sources:** N-02
- **Problem:** `measure.py` adopts a reported area as the element's **net** area whatever its name (around lines 748–751) and then sets `gross_area = net + open_area` (around 817), so an element with hosted openings and only a `Gross*` quantity gets gross = gross + openings. Only the cross-check knows the source was gross.
- **Why it matters:** a slab's or wall's gross area is overstated by its openings; no sample has such an element, so no check catches it.
- **Change and approach:** when the adopted source is a `Gross*` quantity, gross = the reported value and net = reported − `open_area`; the cross-check compares the measured sides with net and loses its `+ open_area` branch.
- **Files:** `engine/ifc_boq/measure.py`, an engine measure test.
- **Acceptance:** a synthetic slab with `GrossArea` 100 m² and a 4 m² opening measures gross 100, net 96 and raises no contradiction; compare-baseline shows no quantity difference (no sample has the case).
- **Tests:** a unit test on a synthetic element; invariants in strict mode.
- **Effort:** S · **Depends on:** — · **Risk:** a tool that writes a net value into a `Gross*` field; the cross-check then flags it.

#### E-03 · Footing formwork loses the faces that touch another model's elements  (WP-E2)
- **Sources:** N-09
- **Problem:** `verticalFaces` contact is computed within one file (`parse.py`, around 1253); `federation.py` recomputes room and side contacts across models but not a footing's faces, so a footing against another model's wall or slab keeps that face in its formwork.
- **Why it matters:** federated projects (structure and architecture in separate files, F01) overstate footing formwork.
- **Change and approach:** in federation, recompute footing vertical-face contact against the other models' meshes from the mesh sidecar, as side contacts are (after D-52's alignment); the trace names the contact.
- **Files:** `engine/ifc_boq/federation.py`, `geometry.py`, engine federation tests.
- **Acceptance:** a two-model fixture (a footing in one, a wall touching one face in the other) loses that face's formwork in the federated run and keeps it in the single-model run; F01's differences recorded per footing.
- **Tests:** a federation test on synthetic meshes; compare-baseline on F01.
- **Effort:** M · **Depends on:** — · **Risk:** contact tolerance between two models' placements.

#### E-04 · ArchiCAD's English quantity set read and cross-checked (S10)  (WP-E2)
- **Sources:** N-16
- **Problem:** S10's quantities (Net Volume, Area, Thickness, Length) sit in a set read back as `ArchiCADQuantities[IfcElementQuantity/ArchiCAD BIM Quantities]`; `quantity_sources.json` names only the exact `ArchiCADQuantities`, so they are neither used nor cross-checked. D-44 verified ArchiCAD's German names on S11; the English ones were never verified.
- **Why it matters:** an ArchiCAD model's stated quantities are ignored, and the contradiction check never runs on them.
- **Change and approach:** verify S10's English names against the geometry as D-44 did (keep only names equal to the base quantities and the geometry); then match the set by a glob without a literal `[` (`ArchiCADQuantities*`; fnmatch reads `[` as a character class) or drop the bracket suffix when the set is read.
- **Files:** `engine/ifc_boq/data/quantity_sources.json` (or `parse.py`), engine tests, `docs/architecture/engine.md`.
- **Acceptance:** S10's walls and slabs list the ArchiCAD values as sources; values within the contradiction threshold are adopted, the rest are questions; S10's differences recorded per class.
- **Tests:** a test of the set-name match; compare-baseline on S10.
- **Effort:** S–M · **Depends on:** — · **Risk:** S10's numbers move: their own baseline review.

#### E-05 · Members whose material is a bare `metal` are asked, not billed by length  (WP-E2)
- **Sources:** N-70
- **Problem:** S08's `88.9x5.0CHS`, `356mm` and `30mm` beams resolve to the generic `metal` (no density), so they stay "other members" by length and D-03's dimensions are not used; the `SC15012` light-gauge joists resolve to aluminium.
- **Why it matters:** steel members are billed by mass; a generic material silently keeps them by length.
- **Change and approach:** an element whose material term has no density, under a rule that needs mass, raises a material question (grouped by type) instead of falling back; find why `SC15012` resolves to aluminium and fix the seed entry if it is a collision (seed data, not Python keyed on names, rule 3).
- **Files:** `engine/ifc_boq/measure.py`, `names.py`, `presets/dictionaries/global-seed.json`, engine tests.
- **Acceptance:** S08's three beam types raise one question each; answering "steel" bills them by mass; `SC15012` resolves to its real material or is asked.
- **Tests:** engine tests on S08-like elements; compare-baseline on S08.
- **Effort:** M · **Depends on:** — · **Risk:** S08's lines move: their own baseline review.

#### E-06 · Building measures: the envelope per height band, one slab outline per storey  (WP-E3)
- **Sources:** N-69
- **Problem:** the envelope method applies only where the external walls close at every height (the Duplex); S07 and S09 keep the slab method, which sums every floor slab's plan area on a storey (finish slabs included), and `gross_floor_area` and `footprint_area` double count likewise (S05's footprint 307 m² for 157).
- **Why it matters:** building volume, floor area and footprint are the bases of per-m² figures and are visibly wrong on most samples.
- **Change and approach:** per height band, the walls' envelope where it closes and the union of slab outlines where it does not; one outline per storey (a union, not a sum) for floor area, footprint and volume.
- **Files:** `engine/ifc_boq/measure.py` (`envelope_volume`, `building_measures`), `geometry.py`, engine tests, `docs/architecture/engine.md`.
- **Acceptance:** S05's footprint ≈ 157 m²; the Duplex's values unchanged, or changed with a hand derivation in `HAND_BOQ`; S07 and S09 floor areas within a stated tolerance of a hand outline; differences recorded.
- **Tests:** engine tests on synthetic storeys (stacked slabs, an open band); Duplex; compare-baseline.
- **Effort:** L · **Depends on:** — · **Risk:** Duplex numbers (rule 7).

#### E-07 · Imperial output: exact factors, and the display unit on every list of lines  (WP-E3)
- **Sources:** N-83, N-81
- **Problem:** the unit registry's factors carry 9 significant digits (ft² 10.7639104, in 39.37007874), so 100 m² shows as 1,076.39104 ft², and the same factors scale imperial models' stated quantities. In an imperial project the Changes tab, questions' affected lines and the viewer's line lists show the measured unit: `LineSnapshot`, `AffectedLine` and the viewer's lines carry no `display`.
- **Why it matters:** imperial output (D-09) must be exact and the same in every view.
- **Change and approach:** exact factors built from 0.3048 and 0.0254 in `packages/types/src/units.ts` (codegen writes `units.json`); the engine adds `display` to `AffectedLine`, the diff's `LineSnapshot` and the viewer's lines; the app shows it.
- **Files:** `packages/types/src/units.ts`, `engine.ts`, `diff.ts` (+ codegen), `engine/ifc_boq/diff.py`, the questions' affected lines, `apps/app/src/features/boq-changes`, questions and viewer.
- **Acceptance:** 100 m² is 1/0.3048² × 100 ft² exactly and shows to the org's decimals; an imperial Duplex shows ft, ft² and ft³ in Changes, questions and the viewer; metric runs unchanged.
- **Tests:** `test_imperial.py`; app unit tests; compare-baseline (imperial models' stated quantities move in the last digits).
- **Effort:** M · **Depends on:** — · **Risk:** last-digit moves on imperial models.

#### E-08 · Fewer questions and warnings with one cause; groups answered at once  (WP-E4)
- **Sources:** N-03, N-06, N-12, N-15
- **Problem:** one element raises two blocking contradictions with one cause (S07's landing: thickness, and an area derived from that thickness); a model with no openings gets an `unhosted_opening` warning per door and window (S10: 464); proxies without a type are grouped by a name that carries the element number (S10: 86 questions, one per object); F01 asks 8 identical `duplicate_conflict` questions for one pile type.
- **Why it matters:** noise buries the questions that matter and multiplies the person's work.
- **Change and approach:** an area derived from a contradicted thickness is not asked on its own (it follows the thickness answer, or names that question as its cause); one warning per model when the model has no `IfcOpeningElement`; unmatched proxies without a type grouped by ObjectType, else one question per class (no stripping of a tool's numbering: rule 3); the Questions tab groups questions by class, type and the fields that differ, and answers a group at once (ids stay per element, rule 9).
- **Files:** `engine/ifc_boq/measure.py`, `plausibility.py`, `rules.py`, `packages/types/src` (if a cause field is added), `apps/app/src/features/questions`, the engine-message catalogue.
- **Acceptance:** S07's landing asks one blocking question; S10 has one unhosted warning; S10's proxy questions ≤ its proxy classes and ObjectTypes; F01's piles answered in one action; ids deterministic.
- **Tests:** engine tests per case; an app unit test for the grouping; compare-baseline (questions and warnings only).
- **Effort:** M · **Depends on:** — · **Risk:** answers stored under the old proxy ids no longer match (none known on the pilot).

#### E-09 · Line keys carry what the classification map reads  (WP-E4)
- **Sources:** N-11, N-14
- **Problem:** As modelled's `paint-walls` has an empty line key while demo-trades' map reads `element_type` (`mixed_line` on F01-house, S05 and S07); standard-style's `wall-layers` key lacks `is_external` while ACME's wall rules read it (`mixed_line` on S07-house, F01-house).
- **Why it matters:** a mixed line is coded by its most common value, so part of its quantity carries the wrong code.
- **Change and approach:** `element_type` in `paint-walls`' line key, `is_external` in `wall-layers`'; preset versions bumped.
- **Files:** `presets/rules/as-modelled.json`, `presets/rules/standard-style-example.json`, engine tests.
- **Acceptance:** no `mixed_line` on those two rules in the runs named; each item's total unchanged (lines split).
- **Tests:** compare-baseline (lines split, sums equal); `verify-quantities`.
- **Effort:** S · **Depends on:** — · **Risk:** none beyond split lines.

#### E-10 · The trace names every decision and source behind a line  (WP-E4)
- **Sources:** N-08, N-13, N-49
- **Problem:** name (`unknown_name`) and `unmatched` answers are counted in `decisionsApplied` but not named on the trace elements they moved; a line fed by an open `duplicate_conflict` is not "to confirm"; values measured in `measure_rooms`, `roll_up_parts` and federation re-sums have a provenance but no `MeasuredSource`, and formulas over face lists name no inputs.
- **Why it matters:** every number traceable (P25); a confirmed BoQ must not hide an open conflict.
- **Change and approach:** add unmatched and name decision ids to the element's decisions; give the kept copy the `duplicate_conflict` question id so A-05 marks its lines; record sources in `measure_rooms` and `roll_up_parts` (`parts` with the children, faces for rooms) and a `faces` input.
- **Files:** `engine/ifc_boq/rules.py`, `names.py`, `federation.py`, `measure.py`, `packages/types/src` (if a basis is added), `docs/product/known-limitations.md` ("Decisions on the trace", "Measured inputs").
- **Acceptance:** a Duplex line moved by a name answer names it on its elements; F01's pile lines are to confirm while their conflict is open; a room's floor area names its faces; both known-limitations rows removed.
- **Tests:** engine tests; invariants; compare-baseline (trace fields and to-confirm flags, no quantity).
- **Effort:** M · **Depends on:** — · **Risk:** trace size.

#### E-11 · IsExternal checked on openings and slabs  (WP-E4)
- **Sources:** N-73
- **Problem:** IsExternal is compared with the type only on walls (`measure.py`, around 1011); doors, windows and slabs flagged against their host or type are not asked.
- **Why it matters:** codes follow IsExternal (A-21), so a wrong flag codes an external window as internal.
- **Change and approach:** an opening compared with its host wall's flag, a slab with its type term; a question as for walls (grouped per type, E-08); codes only (rule 6).
- **Files:** `engine/ifc_boq/measure.py`, engine tests.
- **Acceptance:** a synthetic window in an external wall flagged internal raises the question; no quantity changes; sample differences (questions only) recorded.
- **Tests:** engine tests; compare-baseline.
- **Effort:** M · **Depends on:** E-08 · **Risk:** noise on models that leave IsExternal at its default.

#### E-12 · The change report: real causes, a name per pair of runs, print setup  (WP-E4)
- **Sources:** N-25, N-22, N-54
- **Problem:** `diff._override_keys` compares `_edit(None)` with `_edit(line)` (`{}`), so every added or removed line also gets `override_changed` (a strict xfail in `test_diff.py`); the change report's Excel name names neither run; its workbook has no page setup (only the BoQ workbook got C-21's).
- **Why it matters:** a change report is sent to clients; a wrong cause and two files with one name mislead.
- **Change and approach:** `_edit` treats a missing line as no edit and the xfail flips; `Diffs.java` names both runs with A-41's run-time format (`_changes_run<from>-<to>`); `sheets/diff_export.py` reuses `export_xlsx`'s page setup.
- **Files:** `engine/ifc_boq/diff.py`, `engine/tests/test_diff.py`, `sheets/diff_export.py`, `export_xlsx.py`, `services/api/.../boq/Diffs.java`, `BoqExports.java`.
- **Acceptance:** added and removed lines carry only their real cause; two change reports of one version on one day have different names; the change report prints landscape, fit to width, header repeated (LibreOffice check).
- **Tests:** `test_diff.py` (xfail removed), the LibreOffice workbook test, a Java unit test on the name.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### E-13 · Names block only where they can change a quantity; build-ups as answers  (WP-E5)
- **Sources:** N-51, N-76
- **Problem:** many blocking names are not vocabulary (S03's object names, S07's furniture materials: 51 blocking names) and block because rules read `material` or `element_type`, although their elements are unmatched or counted by number; S10's 14 remaining blocking names are build-ups named as a material (`IFC_dakplaat_geisoleerd_Rc=4,00`), which no single material term fits.
- **Why it matters:** blocking questions stop a BoQ; each one that cannot change a number is wasted work.
- **Change and approach:** a name blocks only for elements a measuring rule measures by a quantity the name can change; the others are asked without blocking (DEC-32 kept: an answer can still create a line); a build-up answer (or term) that keeps the element's own layers.
- **Files:** `engine/ifc_boq/names.py`, `rules.py`, `packages/types/src/dictionary.ts` and decisions, `apps/app/src/features/questions`, engine tests.
- **Acceptance:** S07's blocking names fall to those on measured elements (count recorded); S03's object names do not block; an S10 build-up answered as a build-up measures its layers.
- **Tests:** engine tests including DEC-32's case; compare-baseline (blocking flags and questions).
- **Effort:** L · **Depends on:** — · **Risk:** a name that should block stops blocking.

#### E-14 · Term labels in every seed language, and in descriptions  (WP-E5)
- **Sources:** N-77, N-56
- **Problem:** of the global seed's 80 terms, 29 have a `de` label, 17 `nl`, 14 `sr`, 7 `fr`, so the term index offers few candidates in those languages; descriptions print term ids ("masonry.block, 193 mm (normal height), wall.party").
- **Why it matters:** a BoQ is read by people, in their language.
- **Change and approach:** `labels.<lang>` for every term in each language seed's locale (own words, rule 8), checked by a test; term-valued fields rendered by label (the project's locale, falling back to `label`) in description templates and key words; line keys stay ids.
- **Files:** `presets/dictionaries/global-seed.json`, `engine/ifc_boq/rules.py`, `templates.py`, `engine/tests/test_names.py`.
- **Acceptance:** every term has a label per seed locale (test); Duplex descriptions read words, not ids; candidates in the S10-nl and S11-de questions recorded.
- **Tests:** the label test; compare-baseline (descriptions of every run).
- **Effort:** M · **Depends on:** — · **Risk:** every run's descriptions change (recapture).

#### E-15 · Structured parameters for log and trace texts  (WP-E5)
- **Sources:** N-50, N-82
- **Problem:** `log.quantity.element` and `log.measure.adopted` carry English text with engine rounding in their params (`calculation`, `quantities`); the trace element note is English; four log codes (`log.invariants.violation`, `log.federation.missing_owner`, `.duplicate_conflict`, `.room_contact`) and parts of five others fall back to English because their params lack the names, values or units the message states.
- **Why it matters:** the line detail and the log are where a reviewer checks a number; in Serbian they are half English and in the engine's number format.
- **Change and approach:** structured params (as steps have) for those codes and the trace note; numbers formatted by the app; catalogue texts in every locale; `LOGS_ON_FALLBACK` empty.
- **Files:** `engine/ifc_boq/rules.py`, `measure.py`, `invariants.py`, `federation.py`, `packages/types/src/engine.ts`, `messages.ts`, `apps/app/src/lib/engine-message.ts` (+ test), `apps/app/messages/*`.
- **Acceptance:** no code on the fallback list; in `sr` the element note and the log read Serbian in the firm's number format.
- **Tests:** `engine-message.test.ts`; engine tests; compare-baseline (log params).
- **Effort:** M–L · **Depends on:** — · **Risk:** log params in the baseline.

#### E-16 · Richer example item texts  (WP-E5)
- **Sources:** N-57
- **Problem:** the example code lists' item texts are one generic sentence per code, so a line under a broad code (D.02, partitions and linings) gets the same work text for different builds.
- **Why it matters:** the examples show firms what an item text can do.
- **Change and approach:** texts with fields (`{expr: COALESCE(fire_rating, "…")}`, thickness) in the example code lists (the fallback exists: `COALESCE` in `expr.py`, `{expr: …}` in `templates.py`); first check that an unknown field gives no value rather than an error.
- **Files:** `presets/classifications/*/codelist.json`, a template test.
- **Acceptance:** two partition builds under D.02 read differently; no line shows `{x}` or "None"; wording illustrative (rule 8).
- **Tests:** a template test; compare-baseline (item texts).
- **Effort:** S–M · **Depends on:** — · **Risk:** item texts in the baseline.

#### E-17 · Storeys in building order  (WP-E5)
- **Sources:** N-47
- **Problem:** storey sections are ordered by name ("Ground floor" and "Basement" fall alphabetically) because lines carry storey names, not elevations (DEC-135).
- **Why it matters:** a BoQ by storey reads bottom to top.
- **Change and approach:** `BoqLine.location` carries the storey's elevation (or order); the sheet, the Excel, PDF and CSV and B-19's server grouping sort by it.
- **Files:** `packages/types/src/engine.ts` (+ codegen), `engine/ifc_boq/rules.py`, `export_xlsx.py`, `export_formats.py`, `apps/app/src/features/boq-sheet/model.ts`, `services/api/.../RunReads.java`.
- **Acceptance:** S07's storeys run basement to roof in the sheet, the Excel and the server-grouped sheet.
- **Tests:** engine and app unit tests; compare-baseline (line shape, section order).
- **Effort:** M · **Depends on:** — · **Risk:** line shape in the baseline.

#### E-18 · A firm's contradiction preferences in its resolution settings  (WP-E6)
- **Sources:** N-92
- **Problem:** a firm's answer to a contradiction ("use the geometry for Floor-Grnd-Susp") is offered in each project (D-24) but never applied by itself: the resolution settings have no slot for it (DEC-208).
- **Why it matters:** the same answer typed in every project is the work F06 exists to save.
- **Change and approach:** a `contradictionPreferences` slot (by question, or by class and quantity) that `measure.py` applies when a project has no decision, logged and shown as "per the firm's resolution settings"; accepting a proposal (D-24) can write it; a project answer wins.
- **Files:** `packages/types/src` (resolution settings, + codegen), `engine/ifc_boq/measure.py`, `presets.py` (check), `services/api` and `apps/app` D-24 flow.
- **Acceptance:** a project without an answer takes the firm's preference and its line names it; a project answer overrides it; empty by default, so the baseline is unchanged.
- **Tests:** engine tests; a scenario for the proposal path; compare-baseline (0 differences).
- **Effort:** M–L · **Depends on:** — · **Risk:** a preference applied where the firm did not mean it; it is shown on every line it moves.

#### E-19 · Federation settings drafts checked before publishing  (WP-E6)
- **Sources:** N-01
- **Problem:** `Library.java`'s CHECKS has no FEDERATION and `presets.check` has no federation branch, so a bad draft is caught only when a run's worker validates it.
- **Why it matters:** a published preset that breaks every run that uses it.
- **Change and approach:** a federation branch in `presets.check` (the schema mapping exists) and FEDERATION in CHECKS, as A-04 did for resolution.
- **Files:** `engine/ifc_boq/presets.py`, `services/api/.../library/Library.java`, a scenario.
- **Acceptance:** publishing an invalid federation draft is refused with the engine's message.
- **Tests:** an engine test; a scenario.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### E-20 · Parse: in-model intersections paired by box; the kernel's threads as a setting  (WP-E6)
- **Sources:** N-38, N-41
- **Problem:** the in-model intersection check (`parse.py`, behind `intersections` and `embedded`) sweeps along x, quadratic for many long elements sharing an x range; the geometry kernel bounds parse memory and time (S07 peaks at 1.2–1.6 GB in it) and runs with `cpu_count()` threads.
- **Why it matters:** parse time and worker memory on large models.
- **Change and approach:** move `federation.box_pairs` to `geometry.py` (parse must not import federation) and use it in parse, with a test that it finds the sweep's pairs; the kernel's thread count as a worker setting, measured on S06 and S07, the default chosen and recorded in `docs/architecture/nfr.md`.
- **Files:** `engine/ifc_boq/parse.py`, `federation.py`, `geometry.py`, the worker's settings, `docs/development/environment.md`, `nfr.md`.
- **Acceptance:** the same pairs on every sample (test); S07's peak and S06's time recorded at two thread counts.
- **Tests:** the equality test; compare-baseline (0 differences).
- **Effort:** M · **Depends on:** — · **Risk:** none for numbers (same pairs).

#### E-21 · Client code lists: their own order, and units in the editor  (WP-E6)
- **Sources:** N-97, N-98
- **Problem:** a client code list keeps the file's order, but the sheet, the Excel and position numbers list codes in code order (2.9 before 2.10; DEC-220 reports it, does not enforce it); `Code.unit` is set by an import only, and the Library's code table neither shows nor edits it.
- **Why it matters:** a client's numbering is the client's.
- **Change and approach:** an optional `CodeList.order` ("code" or "list") honoured by the engine's sort, `export_xlsx` sections, the sheet's groups and B-19's server grouping; a unit cell (registry units) in the code table.
- **Files:** `packages/types/src/classification.ts` (+ codegen), `engine/ifc_boq/classify.py`, `export_xlsx.py`, `export_formats.py`, `apps/app/src/features/boq-sheet/model.ts`, `services/api/.../RunReads.java`, `apps/app/src/features/library/classification/class-table.tsx`.
- **Acceptance:** a list imported in file order keeps it everywhere with `order: list`; the default unchanged; a code's unit editable in the Library.
- **Tests:** engine, app and Java unit tests; compare-baseline (0 differences).
- **Effort:** M · **Depends on:** — · **Risk:** one more ordering path to keep consistent in four places.

#### E-22 · The PDF in any script, with Cover and Calculation pages  (WP-E6)
- **Sources:** N-99
- **Problem:** the PDF uses the built-in Helvetica, so text outside Latin-1 (Serbian Cyrillic, Greek, CJK) prints as boxes; it has the bill only.
- **Why it matters:** an international product (P35) prints every language.
- **Change and approach:** embed Noto Sans (OFL, its licence beside it) and register it with ReportLab; Cover and Calculation pages for the issue profile.
- **Files:** `engine/ifc_boq/export_formats.py`, an engine fonts folder, package data.
- **Acceptance:** Cyrillic and Greek lines print as text; the issue profile's PDF has Cover, BoQ and Calculation pages.
- **Tests:** a PDF text-extraction test.
- **Effort:** M · **Depends on:** — · **Risk:** the worker image grows by the font.

#### E-23 · The dictionary's unused `flags` field leaves the editor  (WP-E6)
- **Sources:** N-17
- **Problem:** the dictionary editor offers `flags` on regex entries and extractors, but the engine never read it: case follows `caseSensitive` (entries) or is ignored (extractors).
- **Why it matters:** a field that does nothing misleads the person filling it in.
- **Change and approach:** remove it from the editor and the messages; keep it in the type as deprecated and ignored, so stored dictionaries still validate (mapping `i` to RE2's case option would add nothing).
- **Files:** `packages/types/src/dictionary.ts` (+ codegen), `apps/app/src/features/library/dictionary/dictionary-editor.tsx`, `apps/app/messages/*`.
- **Acceptance:** no Flags field in the editor; a dictionary with `flags` still loads and runs.
- **Tests:** app unit test; the contract test.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### E-24 · The legacy OIDC/Keycloak sign-in path removed  (WP-E7)
- **Sources:** N-32
- **Problem:** the rollback-only Keycloak path (`identity/OidcConfiguration`, `IdentityFilter`'s bearer path, `ProviderSessionRevocations`, the app's `auth/adapters/keycloak.tsx`, the `legacy-identity` Compose profile, `ops/pilot/boqlet-realm.json`) stays in every image although `auth-and-deploys.md` says a rollback across the native-auth migrations is not realistic; the Java harness (`ApiFoundationTest.Tokens`, `SuiteSupport`, `NativeWorkerTest`), the shared suites' non-local target (`tests/support/env.ts`) and `e2e-java/accounts.spec.ts` still sign in with bearer tokens through it.
- **Why it matters:** a second authentication surface to keep secure that protects nothing (D209, which amends D110).
- **Change and approach:** first move the harness and the suites to native sign-in (the setup-link route `env.ts` already uses for `BOQLET_TARGET=local`), as its own commit; then remove the path, the adapter, the profile and the realm file, and the Keycloak rollback from `auth-and-deploys.md` and `pilot.md` (the `auth.booqlet.com` route goes on the operator checklist). Enterprise sign-in (`identity/sso/*`, D192) stays.
- **Files:** `services/api/.../identity/*`, `SecurityConfiguration.java`, `ApiFoundationTest.java`, `NativeWorkerTest.java`, `com/boqlet/suite/SuiteSupport.java`, `tests/support/env.ts`, `apps/app/e2e-java/accounts.spec.ts`, `apps/app/src/auth/*`, `ops/pilot/compose.yaml`, `ops/pilot/boqlet-realm.json`, `docs/operations/auth-and-deploys.md`, `pilot.md`, `docs/architecture/security.md`.
- **Acceptance:** a request with only a bearer token is 401; every Java test, shared suite and browser spec signs in natively; `mvn verify` with the CI variables green; ArchUnit and the enterprise sign-in tests green.
- **Tests:** `mvn verify`; `npm run local:suites`.
- **Effort:** L · **Depends on:** — · **Risk:** the harness move touches every Java suite: done first, green on its own.

#### E-25 · An admin closes a plan request with a reason  (WP-E7)
- **Sources:** N-89
- **Problem:** a plan request is handled only by changing the org's plan; an operator who declines has no way to close it, so it stays open on the admin overview and the owner's billing page.
- **Why it matters:** requests nobody will act on look pending forever.
- **Change and approach:** an admin "Close request" with a reason (contract first, a migration), audited; the owner's billing page shows it closed, with the reason, and a new request can be made.
- **Files:** `packages/api/openapi.yaml`, `services/api/.../billing/PlanRequests.java`, the admin controller, a migration, `apps/app/src/features/admin`, the billing page, messages.
- **Acceptance:** a closed request leaves the overview, the owner sees why, and can ask again.
- **Tests:** a scenario; Java unit tests; the admin browser spec.
- **Effort:** M · **Depends on:** — · **Risk:** none.

#### E-26 · Archived model versions; the model list in one query  (WP-E7)
- **Sources:** N-94, N-66
- **Problem:** a model version a BoQ uses can't be deleted and F03 §8's "archived (hidden from pickers)" is not built, so old versions stay in every picker; `Models.list` reads each model's latest version and newest attempt with one query each.
- **Why it matters:** pickers fill with versions nobody should pick; a federated project with dozens of models lists slowly.
- **Change and approach:** an `archived` flag on model versions, an archive and unarchive action, pickers skip archived versions while BoQs keep them; the list reads both in one query (`DISTINCT ON (model_id)` over non-deleted versions).
- **Files:** `packages/api/openapi.yaml`, a migration, `services/api/.../model/Models.java`, `apps/app/src/features/models`, the version pickers, messages.
- **Acceptance:** an archived version is in no picker and its BoQs still open; the model list makes a fixed number of queries whatever the number of models (test).
- **Tests:** a scenario; a Java query-count test, as B-20's.
- **Effort:** M · **Depends on:** — · **Risk:** none.

#### E-27 · An interrupted upload resumes after a reload  (WP-E7)
- **Sources:** N-20
- **Problem:** the parts sent and their ETags live in the tab's memory, so after a reload the file goes up again as a new version (the old upload expires after 24 h).
- **Why it matters:** large models on poor connections.
- **Change and approach:** a read of the parts storage holds (`ListParts`, in `renewModelUpload` or a new read, contract first); the person re-chooses the file, its size and name are matched, and only the missing parts are sent.
- **Files:** `packages/api/openapi.yaml`, the Java upload service, `apps/app/src/features/models` upload code, messages.
- **Acceptance:** an upload stopped half way and the page reloaded completes by sending only the remaining parts.
- **Tests:** a Java test against SeaweedFS; an app unit test; a browser spec if practical.
- **Effort:** M · **Depends on:** — · **Risk:** a different file with the same name and size (the ETags of the parts compared).

#### E-28 · The public share: no version ids, and storey and rule groupings  (WP-E7)
- **Sources:** N-60, N-48
- **Problem:** the public share exposes the shared model version UUIDs (`modelVersionIds`, `models[].versionId`, the traces' `elements[].model`) because the public scene and geometry endpoints are keyed by them; share links and the share page take only classification ids, so a shared unclassified BoQ can't be grouped by storey.
- **Why it matters:** a public page should expose nothing beyond what it shows (DEC-153); an unclassified BoQ is read by storey.
- **Change and approach:** key the public viewer endpoints by model ordinal and map the traces' `model` to it, then tighten the scenario to no UUID at all; accept and offer `~storey` / `~rule` in share links, the share page and the share Excel (as `BoqExports`).
- **Files:** `packages/api/openapi.yaml`, `services/api/.../share/PublicShares.java`, `ShareLinks.java`, `apps/app/src/features/shares/*`, the share scenario.
- **Acceptance:** the public share's responses contain no UUID; a share link grouped by storey shows storey sections on the page and in its Excel.
- **Tests:** the share scenario; app unit tests.
- **Effort:** M · **Depends on:** — · **Risk:** old share links keep working (ordinals resolved per token).

#### E-29 · bSDD lookup and name suggestions behind a platform switch  (WP-E7)
- **Sources:** N-84
- **Problem:** any org admin can switch `bsddLookup` (and `aiNameSuggestions`, once a suggester is configured) on in Settings → General, so the owner's check of bSDD's terms and the suggester's data protection is not enforced.
- **Why it matters:** sending a firm's element names to a third party is the platform's decision before it is the firm's (D210).
- **Change and approach:** platform settings per feature, off by default; the org toggles are disabled with a note while not allowed; `NameProposalService` checks both; `BOQLET_BSDD_URL`, `BOQLET_NAME_SUGGESTER_URL` and `BOQLET_NAME_SUGGESTER_TOKEN` documented in `docs/development/environment.md`.
- **Files:** `packages/api/openapi.yaml`, `services/api/.../NameProposalService.java`, platform settings, `apps/app/src/features/settings/general-settings.tsx`, the admin console, messages, `environment.md`.
- **Acceptance:** with the platform switch off, the org toggle is disabled and the API refuses lookups; on, it behaves as now.
- **Tests:** a scenario; an app unit test.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### E-30 · Edits and built-in groupings on the server-grouped sheet  (WP-E8)
- **Sources:** N-40, N-44
- **Problem:** the server-grouped sheet (above 20,000 lines) is read-only: no inline edits, moves, manual lines, positions column or shared 3D filter, and only classification grouping (`RunReads.groups`); the Changes tab and the edits import still load every line of such a run.
- **Why it matters:** the largest projects get the weakest sheet.
- **Change and approach:** edits on windowed data keyed by line key, live updates per open group; `~storey` / `~rule` in `/lines?groupBy` (SQL over location and rule id); paged Changes and edits import.
- **Files:** `packages/api/openapi.yaml`, `services/api/.../RunReads.java`, the edits import, `apps/app/src/features/boq-sheet/large-sheet.tsx`, the Changes tab.
- **Acceptance:** above the threshold a person edits a quantity, adds a manual line and groups by storey; Changes and the edits import page through a 50,000-line run within B-19's budgets.
- **Tests:** the large-sheet browser spec; the perf spec; scenarios.
- **Effort:** L · **Depends on:** — · **Risk:** consistency of edits on windowed data.

#### E-31 · Elements and lines in the command palette's search  (WP-E8)
- **Sources:** N-46
- **Problem:** the command palette searches names of projects, BoQs, models and presets only (`SearchHit.kind`), not elements (GlobalId, name), line texts or codes.
- **Why it matters:** estimators look for an element or a code.
- **Change and approach:** element and line hits in `GET /orgs/{orgId}/search`, server-side and membership-filtered; the palette opens the line or selects the element.
- **Files:** `packages/api/openapi.yaml`, the Java org search, `apps/app/src/features/command-palette`.
- **Acceptance:** a GlobalId or a code finds its line in a BoQ the person can see, and nothing in one they can't.
- **Tests:** the isolation scenario extended; an app unit test.
- **Effort:** M–L · **Depends on:** — · **Risk:** query cost on large runs (index).

#### E-32 · The scope dialog previews what each rule selects  (WP-E8)
- **Sources:** N-95
- **Problem:** the scope dialog shows no preview of what a selector picks in the model; a typo is caught only by the engine check on save.
- **Why it matters:** scoping a BoQ blind invites silent omissions.
- **Change and approach:** counts by class of the elements each scope rule selects, from the version's parse, through an engine RPC (the engine evaluates, rule 4).
- **Files:** `engine/ifc_boq` (the RPC), `services/api`, `packages/api/openapi.yaml`, `apps/app/src/features/boqs/scope-dialog.tsx`.
- **Acceptance:** each scope rule shows its counts as it is typed; a selector that picks nothing says so.
- **Tests:** an engine test; a scenario; an app unit test.
- **Effort:** L · **Depends on:** — · **Risk:** RPC latency on large parses (cached per version).

#### E-33 · The BoQ workspace: search under 100 ms, room in the bundle  (WP-E8)
- **Sources:** N-37, N-87
- **Problem:** typing in a 4,000-line sheet's search still blocks about 100–130 ms (B-18's target 100 ms; never profiled), the line list is 34 % of its old size uncompressed; the workspace route is at 397 of its 400 KiB budget with the Questions tab imported statically.
- **Why it matters:** the sheet is where the product is used; the budget blocks the next feature there.
- **Change and approach:** profile the render per key (production build, source maps) and split or memoise what re-renders; the Questions tab (and other non-default tabs) behind a dynamic import.
- **Files:** `apps/app/src/features/boq-sheet/sheet.tsx`, `model.ts`, `apps/app/app/(app)/[org]/projects/[projectId]/boqs/[boqId]/page.tsx`, `docs/architecture/frontend.md`, `nfr.md`.
- **Acceptance:** search under 100 ms median in the perf spec; the route at least 30 KiB under its budget.
- **Tests:** the UI perf gate; `bundle:check`.
- **Effort:** M · **Depends on:** — · **Risk:** none.

#### E-34 · Accessibility: column widths by keyboard, grid roles, a read-only Library, a steady axe sweep  (WP-E9)
- **Sources:** N-45, N-67, N-68, N-36
- **Problem:** column resize is pointer-only; the virtual Log, Audit and Decisions lists are `div` rows without table roles; a read-only preset is a `<fieldset disabled>`, which axe reports as a false `scrollable-region-focusable` (on the allow-list, DEC-185); the axe sweep once failed on a button mid-transition.
- **Why it matters:** keyboard and screen-reader users; a flaky gate gets ignored.
- **Change and approach:** a "Column widths" control in the Columns menu (or arrow keys on a focused header); `role="table"`, `aria-rowcount`, `aria-rowindex`, `columnheader` and `cell` in `VirtualRows`; a read-only context that disables the Library's controls one by one, the fieldset and the allow-list entry removed; the sweep scans with reduced motion (or after `document.getAnimations()` is empty).
- **Files:** `apps/app/src/features/boq-sheet/sheet.tsx`, `components/virtual-rows.tsx`, `features/library/preset-editor.tsx`, the UI controls, `e2e-java/sweep.spec.ts`, `axe-known.json`.
- **Acceptance:** a column widened by keyboard; a screen reader announces column names in the virtual lists; `axe-known.json` empty; the sweep green ten runs in a row.
- **Tests:** app unit tests; the sweep spec.
- **Effort:** M–L · **Depends on:** — · **Risk:** none.

#### E-35 · Forms: inline, localised validation; short lists shown in full  (WP-E9)
- **Sources:** N-61, N-62
- **Problem:** sign-in, the code step, the reset link, onboarding and the invite step rely on the browser's `required` bubble (unstyled, in the browser's language); `SearchPicker` lists at most 50 items even with an empty query, so the country picker can't be scrolled past Cameroon.
- **Why it matters:** first impressions, and a picker that hides most of its options.
- **Change and approach:** `noValidate` with inline messages from the catalogue on every auth and onboarding form (as C-28's set-password form); no cap for static lists under a few hundred items, or a windowed list.
- **Files:** `apps/app/src/auth/native.tsx`, `native-links.tsx`, `onboarding/page.tsx`, `components/search-picker.tsx`, `apps/app/messages/*/auth.json`.
- **Acceptance:** each form shows its own words in the UI language on an empty submit; the country picker scrolls to Zimbabwe.
- **Tests:** app unit tests; the auth browser spec.
- **Effort:** M · **Depends on:** — · **Risk:** none.

#### E-36 · Presets: pickers when a project is created, a language-seed hint, per-entry dictionary rebase, one line for newer versions  (WP-E9)
- **Sources:** N-23, N-75, N-24, N-42
- **Problem:** project creation takes the org's default presets without pickers (DEC-109); only a new project gets its locale's language seed (DEC-193), and nothing in the BoQ setup or on a name question says that a seed for the names' language exists; a dictionary rebase settles every conflict one way although the API takes a choice per entry; "newer version published" takes one row per preset (≈ 85 px at 1440×900 for three).
- **Why it matters:** setup choices belong where the project starts; a rebase is entry by entry; the grid deserves the space.
- **Change and approach:** rule set, classification and dictionary pickers in the creation form, prefilled from "Default for new projects" (A-45); a hint in the BoQ setup's dictionary picker and on a name question when a system seed for the project's or the names' language is not chosen; the dictionary rebase reuses D-35b's per-entry `ConflictRow`; one line with the count and a "Review" disclosure.
- **Files:** `apps/app/app/(app)/[org]/projects/new/page.tsx`, the BoQ setup's dictionary picker, `features/questions`, `features/library/preset-page.tsx`, `parent-rebase.tsx`, `newer-presets.tsx`, `boqs/new-preset-versions.tsx`, messages.
- **Acceptance:** a project created with non-default presets uses them; a BoQ with Dutch names and no `seed-nl` shows the hint; a dictionary rebase keeps one entry and takes another; three newer versions take one line.
- **Tests:** app unit tests; the Library browser spec.
- **Effort:** M · **Depends on:** — · **Risk:** none.

#### E-37 · Small app fixes: one debounce hook, excluded lines on the share sheet, browser and system on sessions  (WP-E9)
- **Sources:** N-34, N-59, N-80
- **Problem:** four local debounce copies (`orgs-table.tsx`, `names-tab.tsx`, `item-texts.ts`, `command-palette.tsx`; the shared `lib/use-debounced.ts` was deleted); the share sheet lists an excluded line like any other, without a number or a mark; the admin's user detail shows only a session's device label, not the browser and system the API now sends.
- **Why it matters:** one behaviour per pattern; a client must see that a line is excluded; the operator needs to recognise a session.
- **Change and approach:** one `lib/use-debounced.ts` used in the four places; an "Excluded" mark and a legend entry on the share sheet; browser and system in the admin user detail.
- **Files:** the four files and the new hook, `apps/app/src/features/shares/share-table.tsx`, `features/admin/users.tsx`, messages.
- **Acceptance:** no other debounce implementation (grep); an excluded line is marked on the share page; sessions read "Chrome on Windows".
- **Tests:** app unit tests.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### E-38 · Invitations: a role per project; who staffed whom  (WP-E9)
- **Sources:** N-96
- **Problem:** the invite form gives one project role to every project it names (the API takes one per project); nothing shows which team staffed a member (by design, a team's later changes don't follow, D177).
- **Why it matters:** staffing a firm's projects in one step needs the right role per project.
- **Change and approach:** a role select per project in the invite form; "added via team X" in the project's members list (a provenance column, a migration).
- **Files:** `apps/app/src/features/settings/members-settings.tsx`, the project members list, a migration, `services/api` project members, `packages/api/openapi.yaml`, messages.
- **Acceptance:** an invitation to two projects with two roles gives those roles; a member added by a team shows it.
- **Tests:** a scenario; app unit tests.
- **Effort:** M · **Depends on:** — · **Risk:** none.

#### E-39 · A favicon from the owner's logo; the pseudo-locale only in development  (WP-E9)
- **Sources:** N-35, N-85
- **Problem:** the app has no favicon (design-guidelines "Still to supply"); the account language select offers "Pseudo-locale (layout testing)" (`en-XA`) to every user.
- **Why it matters:** a tab without an icon looks unfinished; a test locale is not a language.
- **Change and approach:** `app/icon.svg` (and `apple-icon`) drawn from the owner's logo mark in `docs/brand` (P56), colours from the design tokens; `en-XA` offered only in development and tests (it stays for the B-06 sweep).
- **Files:** `apps/app/app/icon.svg`, `apple-icon.png`, `apps/app/src/i18n/config.ts`, `app/(app)/account/page.tsx`, `docs/development/design-guidelines.md`.
- **Acceptance:** the tab shows the icon in light and dark; a production build's language select lists English and Serbian only; the pseudo-locale sweep still runs.
- **Tests:** an app unit test; the sweep spec.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### E-40 · Browser specs: the replace warning, the export profiles  (WP-E9)
- **Sources:** N-53, N-55
- **Problem:** the warning when an answer replaces someone else's (two people, the dialog, the notification under the bell) and the Exports tab's profiles (working, to send, with calculation) with the share dialog's Excel choice have engine, Java and scenario tests but no browser spec.
- **Why it matters:** both are flows where the UI is the behaviour.
- **Change and approach:** two `e2e-java` specs: two sessions answering one question; export "to send" from the Exports tab, open the file, see Cover and BoQ only.
- **Files:** `apps/app/e2e-java/*`.
- **Acceptance:** both specs green in the browser smoke.
- **Tests:** the specs.
- **Effort:** M · **Depends on:** — · **Risk:** two-session timing.

#### E-41 · Tooling and docs: compare-baseline past 400 differences, a path-free Duplex import, two notes  (WP-E10)
- **Sources:** N-04, N-86, N-21, N-05
- **Problem:** `compare_baseline.py` stops listing a run's differences at 400 without saying how many more; `pytest engine/tests` from the repository root fails `test_invariants.py` (`No module named 'tests.test_duplex'`); `next dev` keeps the message catalogues it started with (raw keys until a restart) and `local-setup.md` doesn't say so; CLAUDE.md and `docs/README.md` give decision ranges ("P01–P53, D01–D96") that are stale again.
- **Why it matters:** tools that hide differences or fail by working directory waste review time; stale counts mislead.
- **Change and approach:** the count beyond the cap and a per-run summary of lines and questions added, removed and changed; `pythonpath` in the engine's pytest settings (or the shared helper in a conftest); a troubleshooting line in `local-setup.md`; the ranges replaced by the series names.
- **Files:** `docs/review/tools/compare_baseline.py`, `engine/pyproject.toml`, `docs/development/local-setup.md`, `CLAUDE.md`, `docs/README.md`.
- **Acceptance:** a run with 500 differences says "and 100 more" and gives the summary; `pytest engine/tests` passes from the root; no range of ids in either map.
- **Tests:** the tool's own run; pytest from both folders.
- **Effort:** S · **Depends on:** — · **Risk:** none.

#### E-42 · Strict mypy: the engine's baseline burned down  (WP-E10)
- **Sources:** N-28
- **Problem:** mypy's strict baseline overrides 35 modules (1,244 errors at B-10, about 100 beyond missing annotations: Optional narrowing, reused names, a `dict` typed where a list of models is also passed).
- **Why it matters:** the type checker sees nothing in most of the engine.
- **Change and approach:** module by module, starting with `expr`, `units`, `invariants` and the small ones; each module leaves the override list when clean; behaviour unchanged.
- **Files:** `engine/ifc_boq/*`, `engine/pyproject.toml`.
- **Acceptance:** the override list holds at most the geometry-kernel modules, each with a reason.
- **Tests:** mypy; the engine tests; compare-baseline (0 differences).
- **Effort:** L · **Depends on:** — · **Risk:** a typing fix that changes behaviour (the baseline catches it).

#### E-43 · Error Prone's warnings fixed and gated  (WP-E10)
- **Sources:** N-29
- **Problem:** about 25 Error Prone warnings are printed and not gated (`FutureReturnValueIgnored` ×8 in the dispatcher and realtime, `OperatorPrecedence`, an unused parameter in `Decisions.java`, `JavaTimeDefaultTimeZone` in tests).
- **Why it matters:** warnings nobody gates come back.
- **Change and approach:** fix each, or suppress it with a reason; then the chosen checks become errors (`-Xep:<Check>:ERROR`).
- **Files:** `services/api/pom.xml`, the classes named.
- **Acceptance:** the build prints no Error Prone warning; a new `FutureReturnValueIgnored` fails it.
- **Tests:** `mvn verify`.
- **Effort:** M · **Depends on:** — · **Risk:** none.

#### E-44 · The nightly API budget measured on GitHub's runners  (WP-E10)
- **Sources:** N-39
- **Problem:** the nightly "API performance budgets" job failed once on a 50,000-line run's ingestion (98,981 ms against 10 s) and passed on the same commit another night: the budget swings with the runner.
- **Why it matters:** a gate that fails at random is ignored.
- **Change and approach:** record the ingestion time over a week of nightlies; set the budget above the spread, or profile `RunIndex` if the time is real.
- **Files:** `services/api/.../NativeWorkerTest.java`, `.github/workflows/nightly.yml`, `docs/architecture/nfr.md`.
- **Acceptance:** seven nightlies in a row green, with the spread recorded in nfr.md.
- **Tests:** the nightly job.
- **Effort:** M · **Depends on:** — · **Risk:** none.

#### E-24b · The Java OIDC path removed once the test harness signs in natively  (WP-E7b)
- **Sources:** N-110 · split from E-24 (DEC-285, D245)
- **Problem:** `OidcConfiguration`, `IdentityFilter`'s bearer path, `ProviderSessionRevocations`, `BOQLET_OIDC_*` and `BOQLET_PILOT_EMAILS` stay because `ApiFoundationTest.Tokens`, `NativeWorkerTest`, `SuiteSupport`, the suites' non-local target (`tests/support/env.ts`, `java-sessions.ts`) and `e2e-java/accounts.spec.ts` sign in through it.
- **Why it matters:** D209: one sign-in path; an unused bearer path is attack surface.
- **Change and approach:** move the harness to native sign-in (setup link and `/auth/sign-in`, a native session per "browser"), green under `mvn verify` with the CI variables on its own; then remove the path, its variables and docs; a test that a bearer-only request is `401`.
- **Files:** `services/api/src/test/java/...` (the harness), `tests/support/*`, `apps/app/e2e-java/accounts.spec.ts`, `services/api/.../auth/*`, `docs/development/environment.md`, `docs/architecture/security.md`.
- **Acceptance:** no OIDC class or variable left; every suite green; a bearer-only request is `401`.
- **Tests:** `mvn verify` with the CI variables; the new 401 test.
- **Effort:** M · **Depends on:** E-24 · **Risk:** the harness move touches every Java suite.

#### E-30b · The server-grouped sheet II: moves, bulk ticks, positions, the 3D filter; paged Changes and edits import  (WP-E8b)
- **Sources:** N-120 · split from E-30 (DEC-293, D253)
- **Problem:** above 20,000 lines the sheet has no moves, bulk ticks, positions column or shared 3D filter and edits only quantity, exclusion, restores and manual lines; the Changes tab and the Excel edits import still load every line of such a run.
- **Why it matters:** a firm with a large federated BoQ must work on it like on a small one (B-19's budgets).
- **Change and approach:** windowed moves and bulk actions by line key; positions from `BoqExports.numbers` per page; the shared filter through `/lines` filters; description, unit and code edits in the large sheet; paged diff lines and viewer lines in Changes; a paged edits import.
- **Files:** `apps/app/src/features/boq-sheet/large-sheet.tsx`, `features/changes/*`, `services/api/.../boq/RunReads.java`, `Diffs.java`, `BoqImports`, `packages/api/openapi.yaml`.
- **Acceptance:** on a 50,000-line run every sheet action works within B-19's budgets; Changes and the edits import never load all lines.
- **Tests:** `perf.spec.ts` @perf; scenarios `sheet.test.ts`, `diffs`; app unit tests.
- **Effort:** L · **Depends on:** E-30 · **Risk:** windowed bulk actions on lines not loaded.

#### E-42b · Strict mypy on the geometry kernel  (WP-E10b)
- **Sources:** N-144 · split from E-42 (DEC-312, D271)
- **Problem:** `parse`, `measure` and `geometry` keep a mypy baseline (about 440 strict errors), mostly untyped ifcopenshell, trimesh and numpy use.
- **Why it matters:** the modules that compute every number are the least checked.
- **Change and approach:** stubs or Protocols for the ifcopenshell, trimesh and numpy calls the kernel uses, then burn down module by module; annotations only, no behaviour change (compare-baseline 0 differences).
- **Files:** `engine/ifc_boq/parse.py`, `measure.py`, `geometry.py`, `engine/stubs/*`, `engine/pyproject.toml`.
- **Acceptance:** no mypy baseline left; full compare-baseline 0 differences.
- **Tests:** mypy in `npm run test`; compare-baseline.
- **Effort:** L · **Depends on:** E-42 · **Risk:** a type fix that changes behaviour (listed, not made).

#### E-45 · Consolidate the new items found in Phase E; settle the open decisions  (WP-E11)
- **Sources:** every row of PROGRESS.md "New items discovered" still `open` after E-01's consolidation (N-103…N-147 at the time of writing: N-103, N-104, N-105, N-111, N-112, N-113, N-114, N-121, N-122, N-123, N-130, N-131, N-132, N-133, N-134, N-140, N-141, N-142, N-143, N-145, N-146, N-147) and every row the remaining E packages add; every item of those packages left `blocked`, split and not taken, or done with a documented fallback because a decision was missing
- **Problem:** executing WP-E2…WP-E10b logs new rows (racy specs, typed gaps, a slab IsExternal check that needs a seed term, an unexplained nightly timing, compiler noise …); E-01 turned the log into packages once, so rows logged after it have no package and no session picks them up.
- **Why it matters:** rule 4 (new issues become items in a later package) and CLAUDE.md rule 5 in spirit: without a second consolidation the Phase E rows become silent scope drops.
- **Change and approach:** E-01's two parts again, on the rows logged since it (owner's request, 2026-12-01; E-01 already foresaw "a new consolidation item … appended as the next package").
  1. **Settle the open decisions by the session's own judgement** (no questions to the owner): every `open (owner)` row, every `blocked` or not-taken split item of the E packages, every fallback taken in place of a decision; recorded in `docs/decisions.md` (a new D row or the existing one amended, with the reasoning and the alternative) and as a judgement call in section 3.6. Steps only someone with access to the pilot host or the repository's settings can do go to the operator checklist in `docs/operations/pilot.md` (`→ operator checklist`).
  2. **Consolidate.** Check every row still `open` against the code as it is then; close what later work fixed (with the commit); merge rows that share a cause or a fix; write each remaining one as an `E-nn` item (E-46 onwards) in section 4 with the standard fields (Sources = its N ids); group them into new packages `WP-E12`, `WP-E13`… in section 5 after WP-E11, by area (engine changes that move numbers first and alone, ordered for the baseline as DEC-74 does; then those that recapture without moving numbers; then backend/API, app, docs and tooling, which may share one exit check, DEC-196); add their rows to PROGRESS.md as `todo`; mark each N row `→ E-nn` (or `closed`, `fixed in …`, `declined (Pnn/Dnn)`, `→ operator checklist`).
  Rows logged while executing WP-E12… are logged as before; when the last of those packages is done and open rows remain, the next consolidation item (same two parts) is appended as the last package again, so the log always ends in a package.
  **Stopping rule** (owner's decision, 2026-12-01, so "done" stops moving): this consolidation and every later one packages only rows that affect correctness (a wrong or untraceable number, a lost decision), security or privacy, data loss, or a main flow (sign-up, upload, run, questions, edit, save, export, share). Every other row is closed as `→ known limitation` (a row in `docs/product/known-limitations.md`) or `→ roadmap` (`docs/product/roadmap.md`), with the reason. A consolidation that finds no row to package closes the review's log and says so in PROGRESS.md; no further consolidation package is appended after it.
- **Files:** `docs/review/BLUEPRINT.md` (sections 3.6, 4, 5), `docs/review/PROGRESS.md`, `docs/decisions.md`, `docs/operations/pilot.md` (operator checklist), `docs/product/known-limitations.md`, `docs/changelog.md`.
- **Acceptance:** every N row has a final status (`→ E-nn`, closed, fixed, declined, operator checklist, `→ known limitation`, `→ roadmap`); only rows that pass the stopping rule became items; every open decision is decided and recorded with its reasoning; `check-blueprint.py` OK with the new items and packages; the next package in section 5's order is the first new one (or, with nothing left to do, the review's log is closed and PROGRESS.md says so).
- **Tests:** `docs/review/tools/check-blueprint.py`; no code changes in this item.
- **Effort:** M · **Depends on:** — · **Risk:** a decision the owner would have made differently; mitigated by recording the reasoning and the alternative, so a later item can reverse it.

#### E-46 · Questions the firm's settings answered are listed, and a project can change them  (WP-E12)
- **Sources:** N-149
- **Problem:** E-18 applies a firm's `contradictionPreferences` where a project has not answered, and drops the question; the Questions tab cannot list it, so a project that wants the other value can only post a decision through the API.
- **Why it matters:** an answer the engine applied for a project must be one the project can overturn (questions are a main flow; a decision no one can change is a lost decision).
- **Change and approach:** the result lists the questions the settings answered (`BoqResult.settingsAnswered`: the question as it would have been asked, with the answer; absent when empty, so the baseline does not move); Java stores and serves them with the run's questions; the Questions tab shows them under "Answered by the firm's settings" with the answer and "Change", which posts a project decision on that id; How it is calculated links to it. The preferences form and the proposal path stay on the roadmap.
- **Files:** `packages/types/src/engine.ts` (+ codegen), `engine/ifc_boq/pipeline.py`, `packages/api/openapi.yaml` (+ api:gen), the run ingestion and questions read in `services/api`, `apps/app/src/features/questions`, `apps/app/src/features/boq-sheet/how-calculated.tsx`, `apps/app/messages/*`, `docs/product/known-limitations.md`.
- **Acceptance:** a run with a preference lists the question under "Answered by the firm's settings"; "Change" posts a decision and the next run uses the project's answer (the trace's source is the decision); without preferences the result has no new key and compare-baseline is unchanged.
- **Tests:** engine (listed, and absent when empty; the contract test); a Java ingestion/read test; an app unit test; a scenario on the decision path.
- **Effort:** M · **Depends on:** — · **Risk:** a second list of questions to keep consistent with the first.

#### E-47 · TF-159 waits for the save before reading the overrides  (WP-E12)
- **Sources:** N-147
- **Problem:** `resilience.spec.ts` (TF-159) reads `/boqs/{id}/overrides` as soon as the sheet shows the edited 77.5, before the save has landed; it failed once ("Received: undefined").
- **Why it matters:** the browser gate on a keyboard edit's save (a main flow) must fail only when a save is lost, never on a race; a flaky gate either blocks deploys or gets retried until it hides a real loss.
- **Change and approach:** wait for the overrides POST's 2xx response (`page.waitForResponse`) or poll the API (`expect.poll`) before asserting; the same for TF-183's read after the retry click.
- **Files:** `apps/app/e2e-java/resilience.spec.ts`.
- **Acceptance:** TF-159 passes 10 of 10 with `--repeat-each=10` against the native harness.
- **Tests:** the spec itself.
- **Effort:** S · **Depends on:** — · **Risk:** none.

### Deferred / out of scope

| What | Why | Rows |
|---|---|---|
| **Real billing-provider integration** (Paddle, Stripe or any provider: checkout pages, card handling, invoices, the provider's webhooks) | Out of scope of this plan (DEC-04, BE-D7, P08: manual billing for pilots; P57: prices shown, not charged). D-15 builds the `PaymentProvider` seam and a stub, so a later provider is one implementation. | FM-52 (provider part) |
| **Formal tendering, construction phase, BCF** | Non-goal (P34 no formal tendering, P32 lifecycle ends at a confirmed BoQ, P06 BCF out). | FM-107 |
| **A price database supplied by boqlet** | Non-goal (P33: prices come only from firms' or vendors' own pricebooks). | FM-108 |
| 2D/PDF takeoff tool | Not planned in this blueprint (PRD-008 "later a PDF measure tool or integration"); D-37 covers the in-product aids. Revisit after the pilot. | (part of FM-123) |
| Custom roles | FM-101 "out of v1"; D-31 builds teams, custom roles wait for demand. | (part of FM-101) |

---

## 5. Work packages

Each package is one focused session (roughly 1–3 days). Every item belongs to exactly one package. Packages are
listed in execution order: a session takes **the first package in this order whose prerequisites are done**
(PROGRESS.md). Prerequisites list only real dependencies; for engine packages that move numbers they also encode
the baseline order (DEC-74), so baseline differences stay attributable.

### 5.0 Standard checks (referenced by every package)

**Standard entry check** (run before the first item; all must pass, otherwise record the failure in PROGRESS.md
and fix it first as a separate commit, or stop if it isn't yours to fix):

```bash
git status                      # clean working tree on main
npm install                     # if package files changed since the last session
npm run test                    # typecheck, lint, app unit tests, engine tests incl. Duplex
bash docs/review/tools/fetch-samples.sh --verify   # samples present (download without --verify)
docs/review/tools/verify-quantities                # expect only the OK/KNOWN rows recorded in PROGRESS.md
docs/review/tools/compare-baseline --layer engine --parse-cache   # expect 0 differences (or only those logged)
```

**Standard exit check** (all must pass before the package is marked done):

1. `npm run test` green; `npm run build:app` green; `npm run bundle:check -w @ifc-boq/app` green (a CI gate, DEC-197).
2. Contract changed (`packages/api/openapi.yaml`): `npm run api:gen`, `npm run api:check`, `npm run api:lint`
   green, Java and app updated in the same commit (`docs/development/contract-changes.md`).
   Engine contract changed (`packages/types/src`): `npm run codegen`; `test_result_matches_the_typescript_contract` green.
3. Java changed: `mvn -B -ntp -f services/api/pom.xml verify` with the CI variables from `docs/testing/README.md`
   (`BOQLET_NATIVE_WORKER_PYTHON`, `BOQLET_NATIVE_NODE`, `BOQLET_NATIVE_SCENARIOS=1`, `BOQLET_BROWSER_SMOKE=1`,
   `BOQLET_NATIVE_QUEUE_TEST=1`, `BOQLET_NATIVE_RESILIENCE=1`, `IFC_BOQ_PYTHON`, AWS test keys) on a quiet
   machine. A timeout-only failure is re-run once targeted (DEC-07) before it counts as red.
4. The package's acceptance criteria met (each item's **Acceptance**).
5. `docs/review/tools/compare-baseline` — **the full default run** (engine layer ~30 min, stack layer ~20 min
   with `npm run local:up` done **after** the last engine/API change, because the stack layer tests the images
   `local:up` built last) — and `docs/review/tools/verify-quantities`. Every difference is either listed under
   the package's **expected baseline changes** (record it in PROGRESS.md's baseline log with the item id) or is
   a regression to fix. Intended changes: recapture in the same commit (`docs/review/tools/compare-baseline
   --capture`, both layers when the stack is up) and update `verify_quantities.py` expectations (KNOWN → expected
   value) when a row turns FIXED.
6. CLAUDE.md after-task duties per item: `docs/changelog.md` row, `docs/product/known-limitations.md`, the
   feature's status block, `docs/decisions.md` when a decision was made.

**Check economy** (DEC-196, the owner, 2026-11-30; applies to every package from WP-D3 on). A check exists to
catch what a change can break; a check the change cannot affect is **recorded, not run** (the command that proves
it and its output go in the package's PROGRESS.md notes). Nothing here lowers what a check must find.

1. **Entry check**: skipped when the previous package's exit check passed on the commit this package starts from
   (no commit since); record "entry = exit of WP-xx at `<commit>`". Otherwise run it as above.
2. **Engine layer of compare-baseline** (the entry's `--parse-cache` run and the exit's full run): only when an
   engine input changed since the last full engine run: `engine/`, `presets/`, `packages/types/`,
   `docs/review/baseline/`, the engine part of `docs/review/tools/compare_baseline.py`, the samples. The proof:
   `git diff --stat <commit of the last full engine run>..HEAD -- engine presets packages/types docs/review/baseline docs/review/tools/compare_baseline.py`
   empty, or touching only the stack part of `compare_baseline.py` (say which lines). `verify-quantities` always
   runs (≈ 10 s with the parse cache).
3. **Stack layer of compare-baseline**: when `services/api`, the worker, the export, `ops/local`, the account flow
   the tool uses, or an engine input changed; always after `npm run local:up`.
4. **`mvn verify` with the CI variables**: when `services/api` or `packages/api/openapi.yaml` changed since the
   last green full run. An app-only change runs its browser specs instead (`-Dtest=NativeWorkerTest` with
   `BOQLET_BROWSER_SMOKE_FILTER`) and its scenario files (`npm run local:suites -- --filter …`) when it calls
   the API differently.
5. **Batching**: consecutive packages whose expected baseline changes are "none" (or only new runs) may share one
   exit check. Per item: the checks it touches (its Java test classes, `npm run local:suites -- --filter <its
   scenario files>`, the browser specs it changes, unit tests, typecheck and lint). At the end of the batch: one
   full exit check (rules 2–4 applied to the whole batch's diff). A batched package stays `in progress` with
   "exit batched with WP-xx" until that check is green, then every package of the batch is marked `done`. A
   package that moves quantities or recaptures the baseline is never batched (differences must stay
   attributable, DEC-74): the batch closes before it and it gets its own exit check. From WP-E5 on, the remaining Phase E packages share one
   exit check at the end, attribution kept by per-item `--only` compares (DEC-325, the owner, 2026-12-01).
6. Never run a long check beside `mvn verify` (DEC-07): a timeout under load costs more than it saves.

Baseline notation: engine runs are `<sample>-<config>` (configs `default`, `house`, `standard`, `tweaked`,
`duplexproject`, `noclass`, and from WP-D2 `nl` / `de` for S10-nl and S11-de, the language seeds; F01 = S07+S08, F02 = S05+S06); stack runs are `stack:<run>`. "No baseline change"
means compare-baseline must report 0 differences.

### Phase A packages

#### WP-A1 · Reported quantities vs geometry (the ×1000 and ×2 slab errors)
- **Items:** A-01, A-02, A-03, A-04
- **Requires:** —
- **Touches:** `engine/ifc_boq/measure.py`, `engine/ifc_boq/data/quantity_sources.json`, `presets/settings/resolution.json`, `packages/types/src`, `apps/app/messages/en/engine.json`, Library resolution editor.
- **Entry check:** standard; plus `docs/review/tools/compare-baseline --layer engine --only S09-default S08-default --parse-cache` reproduces the baseline (S09 slab 146,199.06 m²).
- **Exit check:** standard; `verify-quantities` S09-slab-area, S09-floor-volume, S08-pilecap-area, S08-pilecap-edge-formwork are FIXED and their KNOWN entries replaced by the independent values.
- **Expected baseline changes:** S09-default/house/standard/tweaked: slab area lines ÷1000 (146,199.06 → 146.20; 80,262.86 → 80.26), "In-situ concrete, Simple floor" 13,243.37 → 13.24 m³, building values (gross_floor_area, footprint_area, gross_volume) and every line derived from them; the two S09 contradiction questions recommend `geometry` (same ids) and may become blocking only if not explained as unit errors. S07-*/S08-default/F01-*: every slab area falls to ≈ volume ÷ thickness (S07 sum ≈ 1,077 m², S08 ≈ 402 m²), edge formwork and slab-area-derived lines (hardcore, screed, finishes) follow, new `contradiction:area:*` questions, thickness contradictions above 50 % become blocking. S03, S05, S06, F02 unchanged except possible new non-blocking area questions where NetArea > GrossArea (explain each). stack:S09-default, stack:S08-default, stack:F01-default move the same way.

#### WP-A2 · Flags, decisions and plausibility
- **Items:** A-05, A-06, A-07, A-08
- **Requires:** WP-A1
- **Touches:** `engine/ifc_boq/rules.py`, `pipeline.py`, `measure.py`, `trace_steps.py`, `export_xlsx.py`, `federation.py`, `packages/types/src/engine.ts`, `services/api/.../boq/BoqInputs.java`, `RunIndex.java`, sheet and review tab.
- **Entry check:** standard.
- **Exit check:** standard (types and Java changed: codegen and `mvn verify`).
- **Expected baseline changes:** S09-*: "Wall, Wall-Ext…" becomes flagged/partial ("2 of 3 measured"), `flaggedLines` (or the new partial count) rises; other runs: any line with partially missing elements becomes flagged (list them); new fields in every result (optional fields from A-05/A-06 — the compare tool reports them as additions; recapture). S07-*/F01-*: `implausible` warnings on "Pad 2" and the 600 mm piles; S05/S03 none. `fixtures/ifc/Ifc2x3_Duplex_Architecture_v2.ifc` (not a baseline run) gets `unhosted_opening`. Excel: yellow fills on partial lines.

#### WP-A3 · Measurement defaults: walls, finishes, reveals, formwork
- **Items:** A-09, A-10, A-11, A-12, A-13
- **Requires:** WP-A2
- **Touches:** `engine/ifc_boq/measure.py`, `rules.py`, `presets/rules/as-modelled.json`, `standard-style-example.json`, `packages/types/src/measured.ts`, `engine/tests/test_duplex.py` (`HAND_BOQ`), `docs/testing/engine-validation.md`, `docs/architecture/rules-language.md`.
- **Entry check:** standard; Duplex test green before touching `HAND_BOQ`.
- **Exit check:** standard; `HAND_BOQ` changes carry hand derivations and the reason in the commit (rule 7); `verify-quantities` S05-partywall-area, S05-partywall-line, S04-footing-formwork FIXED and updated.
- **Expected baseline changes:** S05-* (all six configs), F02-default: party-wall line 71.67 → ≈ 78.83 m²; paint/lining lines change (faces, opening rule; S05-tweaked paint now differs from default); footing formwork includes ends; slab-edge formwork per the new perimeter fields. S05-standard, S03-standard, S07-standard, S09-standard: wall areas lose reveals, finish lines gain them once. S04-default: "Formwork to sides of foundations" 3.72 → ≈ 15.15 m². S07-*, S08-default, F01-*: walls with non-prismatic bodies +5 … +16 %, footing/pile-cap formwork changes. stack runs follow (S04, S05, S05-house, S07, S08, F01).

#### WP-A4 · Measurement defaults: slabs, roofs, proxies, steel
- **Items:** A-14, A-15, A-16, A-17
- **Requires:** WP-A3
- **Touches:** `presets/rules/as-modelled.json`, `acme-house-rules.json`, `engine/ifc_boq/measure.py`, `rules.py`, `data/quantity_sources.json`, `test_duplex.py`.
- **Entry check:** standard.
- **Exit check:** standard; `verify-quantities` S05-beam-mass FIXED and updated.
- **Expected baseline changes:** slab-concrete lines change wherever slabs have multi-layer sets with non-concrete layers (S07-*, S08-default, F01-*, S09-* once names resolve; S05 single-layer slabs unchanged — confirm). S09-*: roof line gets an area (flagged count −1). S07-*, S03-*, F01-*: "Unclassified object …" proxy lines disappear, `unmatched:*` questions appear (count them; coverage counts unchanged). S05-* and F02-default: W310X60 mass 0.45138 → 0.44528 t and other cut-length steel; S08-default steel lines.

#### WP-A5 · Federation, double counts and wall codes
- **Items:** A-18, A-19, A-20, A-21
- **Requires:** WP-A4
- **Touches:** `engine/ifc_boq/federation.py`, `rules.py`, `pipeline.py`, `classify.py`, `presets/settings/federation.json`, `presets/classifications/*`, `packages/types/src`, question UI, `docs/domain/business-rules.md`.
- **Entry check:** standard.
- **Exit check:** standard; for A-21 the compare-baseline report shows **only code/group/description-of-group differences and no quantity difference** (rule 6) — check it explicitly.
- **Expected baseline changes:** F01-default/house: new `duplicate_conflict:*` questions for materially different same-GlobalId copies, kept copies switch to the owning discipline (structure for concrete slabs/walls) so the affected areas/volumes change; overlap questions become blocking (blocking count up; status already needs_input). F02-default: unchanged (no overlaps/duplicates) — any change is a regression. No `double_count` warning on any shipped preset (a new one is a finding to explain). Codes: S01-default, S07-*, S09-*, F01-*, S08-default external walls move from D.02 to D.01 (ACME) / the trade equivalent; catch-all walls go to the "to be classified" code; S05 unchanged except catch-alls. stack: codes change only where a classification is used (stack default has none → stack unaffected except stack:F01-default federation questions).

#### WP-A6 · Expression language and rule-engine correctness
- **Items:** A-22, A-23, A-24, A-25, A-26, A-27
- **Requires:** —
- **Touches:** `engine/ifc_boq/expr.py`, `rules.py`, `pipeline.py`, `worker_http.py`, `rpc.py`, `services/api/.../worker/JobDispatcher.java`, `RunIndex.java`, error mapping.
- **Entry check:** standard.
- **Exit check:** standard (Java changed: `mvn verify`).
- **Expected baseline changes:** none expected (no shipped preset uses non-ASCII literals, FLOOR/CEIL steps, material breakdowns or `onMissing: ask` with parts). A-23 may remove float tails below the 1e-6 tolerance (not reported). A-26: blocking flags of name questions must be identical on all runs; any difference is explained per question or treated as a regression.

#### WP-A7 · Units and numbers
- **Items:** A-28, A-29, A-30
- **Requires:** —
- **Touches:** `packages/types/src` (unit registry), `engine/ifc_boq/rules.py`, `presets.py`, `names.py`, `parse.py`, `sheets/boq_import.py`, `worker.py`, import job input in Java, `edits-import.tsx`.
- **Entry check:** standard.
- **Exit check:** standard; every shipped preset passes `presets.check` with the registry.
- **Expected baseline changes:** none (shipped presets use registry units; samples are SI). Any numeric difference is a regression.

#### WP-A8 · Parser robustness and CLI/worker parity
- **Items:** A-31, A-32, A-33, A-34
- **Requires:** WP-A5
- **Touches:** `engine/ifc_boq/parse.py`, `measure.py`, `cli.py`, `presets.py`, `names.py`, `worker.py`, `export_xlsx.py`, Java parse-error pass-through, `apps/app/messages/en/models.json`.
- **Entry check:** standard; plus `compare-baseline --layer engine --only S12-default` (error) and `--only S12-default --parse-cache` (succeeds) reproduce DEC-06.
- **Exit check:** standard; S12-default gives the same lines on both layers.
- **Expected baseline changes:** S12-default (engine) error → result; stack:S12-default may change if the renamed unnamed sets' quantities are now adopted (list the lines). S13-default (engine) `IndexError` → structured `truncated_file`; stack:S13-default parse error code `parse_error` → `truncated_file`. S10-default: if A-33 finds a defect, distinct names and name questions appear and the status may become needs_input (record the counts); stack:S10-default the same. xlsx BoQ!A2 rule-chain text changes where an org preset chain is used (stack layer org presets only; the engine layer uses system presets — expect no change there).

#### WP-A9 · Security hardening
- **Items:** A-35, A-36, A-37, A-38, A-39
- **Requires:** —
- **Touches:** `engine/requirements.txt`, `engine/pyproject.toml`, `engine/ifc_boq/names.py`, `rules.py`, `presets.py`, `worker_http.py`, `services/api/.../model/Models.java`, `project/ProjectAccess.java`, `boq/BoqAccess.java`, `boq/ShareLinks.java`, `apps/app/next.config.ts`, `apps/app/middleware.ts`, `ops/local/compose.yaml`, `ops/pilot/compose.yaml`, `docs/architecture/security.md`.
- **Entry check:** standard; `pip install google-re2` works in `engine/.venv` (otherwise switch A-35 to the subprocess-with-timeout fallback and record it).
- **Exit check:** standard (Java changed: `mvn verify`); browser smoke shows no CSP violations; worker refuses unauthenticated calls; the pilot deploy note for `BOQLET_WORKER_TOKEN` is in `docs/operations/pilot.md` **before** pushing.
- **Expected baseline changes:** none (RE2 must give identical matches for shipped patterns). Run `npm run local:up` before the stack layer (the worker now needs the token).

#### WP-A10 · Hand-off correctness: uploads, the sheet's Excel, the watermark switch
- **Items:** A-40, A-41, A-42
- **Requires:** —
- **Touches:** `apps/app/src/features/models/upload.ts`, `upload-button.tsx`, `apps/app/src/api/hooks/*`, S3 CORS (`ops/local`, `ops/pilot`), `apps/app/src/features/boq-sheet/sheet.tsx`, `exports/exports-tab.tsx`, `services/api/.../boq/BoqExports.java`, `engine/ifc_boq/export_xlsx.py`, `features/admin/plans.tsx`.
- **Entry check:** standard; `npm run local:up`.
- **Exit check:** standard; a 101 MiB generated file uploads on the local stack through the browser; the CAS-002 repro exports the edited value via "Generate and export".
- **Expected baseline changes:** none (exports in the stack layer come from the run; the Cover note appears only with pending inputs, which the baseline never has). File names are not compared.

#### WP-A11 · Library and approval controls
- **Items:** A-43, A-44, A-45, A-46
- **Requires:** —
- **Touches:** `services/api/.../library/Library.java`, `boq/Decisions.java`, `project/ProjectPresets.java`, `boq/BoqInputs.java`, `boq/BoqAccess.java`, `boq/ShareLinks.java`, `project/ProjectAccess.java`, Flyway migrations, `packages/api/openapi.yaml`, Library UI, project creation/settings, Setup tab, share dialog, F02/F09/F10/F18, `permissions.md`.
- **Entry check:** standard; `npm run local:up`; `npm run local:suites -- --filter library` if B-05 is done (else via `mvn verify` filter).
- **Exit check:** standard (contract + Java + migrations); the four verify-backend repros (`s10-stale-draft`, `s11-frozen`, `s16-starred`, `s06-approval` in `docs/review/repro/verify-backend/`) behave as the acceptance criteria say (scenario tests encode them).
- **Expected baseline changes:** none (fresh-org defaults unchanged; the stack layer creates its BoQs from defaults).

### Phase B packages

#### WP-B1 · Engine invariants and independent oracles
- **Items:** B-01, B-02, B-03, B-04
- **Requires:** WP-A6, WP-A8
- **Touches:** `engine/ifc_boq/invariants.py`, `pipeline.py`, `worker.py`, `engine/tests/*` (Duplex, certification, diff, expr, breakdowns, adversarial), `tests/scenarios/sheet.test.ts`, `.github/workflows/ci.yml`, `docs/review/tools/*`, `docs/testing/*`.
- **Entry check:** standard; `verify-quantities` shows 0 KNOWN rows except any still open (record which).
- **Exit check:** standard; invariants on in the full compare-baseline engine run; CI runs the independent checks.
- **Expected baseline changes:** none. If B-03's independent hand values disagree with the engine, do not change the engine here — record a new item (execution rule 4).

#### WP-B2 · Shared suites and browser coverage on the local stack
- **Items:** B-05, B-06, B-07, B-08
- **Requires:** —
- **Touches:** `tests/support/*`, `tests/run.mjs`, `scripts/local.mjs`, `services/api/src/test/java/com/boqlet/suite/SuiteSupport.java`, `NativeWorkerTest.java`, `apps/app/e2e-java/*`, `apps/app/playwright.java.config.ts`, `apps/app/package.json`, `.github/workflows/ci.yml`, `docs/testing/README.md`, `docs/architecture/nfr.md`.
- **Entry check:** standard; `npm run local:up`.
- **Exit check:** standard; `npm run local:suites` passes against the local stack; the axe gate runs with its allow-list; `mvn verify` green under the load factor.
- **Expected baseline changes:** none.

#### WP-B3 · CI gates and tooling
- **Items:** B-09, B-10, B-11
- **Requires:** —
- **Touches:** `.github/workflows/*`, `.github/dependabot.yml`, `engine/pyproject.toml`, `scripts/run-engine.mjs`, `services/api/pom.xml`, `apps/app/tsconfig.json`, app sources (index-access fixes), `engine/tests/test_export_xlsx.py`.
- **Entry check:** standard.
- **Exit check:** standard; a dry CI run (push to `main` only when green) shows every new job passing; B-10 may be split per tool (execution rule 5).
- **Expected baseline changes:** none (ruff/mypy fixes must not change behaviour; compare-baseline proves it).

#### WP-B4 · One source of truth, legacy auth, spec corrections
- **Items:** B-12, B-13, B-14, B-15, B-16, B-17
- **Requires:** WP-A6, WP-A7
- **Touches:** `apps/app/src/features/boq-sheet/model.ts`, `services/api/.../boq/RunReads.java`, `engine/ifc_boq/export_xlsx.py`, `fixtures/subtotals.json`, `engine/ifc_boq/rpc.py`, `templates.py`, `expr.py`, Library item-text and doc utilities, `version-dialogs.tsx`, `ProjectAccess.java`, API hooks, `ExportController.java`, `AdminController.java`, identity (OIDC removal), `ops/*`, docs listed in B-17.
- **Entry check:** standard; owner confirmation for B-16 recorded in `docs/decisions.md` (if absent, do the "declined" variant).
- **Exit check:** standard (contract + Java).
- **Expected baseline changes:** none (B-12 changes only Java's grouped view and the sheet's count; the baseline has no excluded lines).

#### WP-B5 · Sheet payload, server-side grouping, query and API hygiene
- **Items:** B-18, B-21 (the grouping and query items were split to WP-B5b, DEC-123)
- **Requires:** WP-B2, WP-B4
- **Touches:** `services/api/.../boq/RunReads.java`, `BoqAccess.java`, `Boqs.java`, `identity/NativeCredentials.java`, `application.yml`, `packages/api/openapi.yaml`, `apps/app/src/api/hooks/sheet.ts`, sheet, line detail, viewer, `docs/review/tools/compare_baseline.py` (stack fetch).
- **Entry check:** standard; `npm run local:up`.
- **Exit check:** standard; B-07 perf spec within budget.
- **Expected baseline changes:** stack layer: `lines.json.gz` shape changes (no traces in the list). Update `compare_baseline.py` to fetch traces through `/lines/by-key` (or the new include parameter) **in the same commit** so lines compare as before; after that, 0 differences. Engine layer: none.

#### WP-B6 · Parse performance
- **Items:** B-24 (the memory and CPU items were split to WP-B6b, DEC-124)
- **Requires:** WP-A8
- **Touches:** `engine/ifc_boq/parse.py`, `geometry.py`, `worker.py`, `federation.py`, `engine/requirements.txt`, `engine/tests/test_pilot_capacity.py`.
- **Entry check:** standard; record S06/S07 parse seconds and peak MB from a quiet run (meta.json) as the "before".
- **Exit check:** standard; peak memory and parse time targets in B-22/B-23 met on the same machine.
- **Expected baseline changes:** none within 1e-6 (numbers); `meta.json` timings/memory change but are not compared — record before/after in PROGRESS.md.

#### WP-B2b · Browser specs for the Library editors, viewer, notifications, admin and wizard (split from WP-B2)
- **Items:** B-06b, the area specs of the browser-coverage item (WP-B2 did its axe and pseudo-locale gates; the item's text is in section 4 under WP-B2)
- **Requires:** —
- **Touches:** `apps/app/e2e-java/*.spec.ts` (new: library editors, viewer with WebGL, notifications, admin console, setup wizard paths beyond the suggested one), `apps/app/e2e-java/helpers.ts`, `docs/testing/README.md`, `docs/product/known-limitations.md`.
- **Entry check:** standard; `npm run local:up`; the browser smoke green (`BOQLET_BROWSER_SMOKE=1`, `mvn verify` targeted).
- **Exit check:** standard; `BOQLET_BROWSER_SMOKE=1` run passes with the new specs (inside B-08's per-spec budget); the outcome coverage map in `docs/testing/README.md` names them.
- **Expected baseline changes:** none.

#### WP-B5b · Server-side grouping and no N+1 queries (split from WP-B5)
- **Items:** B-20 (the grouping and windowing item was split to WP-B5c, DEC-125; its text is in section 4)
- **Requires:** WP-B2, WP-B4, WP-B5
- **Touches:** `services/api/.../boq/RunReads.java`, `BoqAccess.java`, `Boqs.java`, a migration if a cached column is added, `apps/app/src/api/hooks/sheet.ts`, `apps/app/src/features/boq-sheet/*`, `tests/scenarios/sheet.test.ts`, `apps/app/e2e-java/perf.spec.ts`.
- **Entry check:** standard; `npm run local:up`.
- **Exit check:** standard (Java changed); B-07 perf spec within budget, its first-row gate tightened to 2 s when B-19 meets it; the query-count test of B-20.
- **Expected baseline changes:** none (the stack layer fetches full lines with `include=trace`, WP-B5).
#### WP-B5c · Server-side grouping and windowing (split from WP-B5b)
- **Items:** B-19 (its text is in section 4)
- **Requires:** WP-B5b
- **Touches:** `apps/app/src/api/hooks/sheet.ts`, `apps/app/src/features/boq-sheet/*` (sheet, model, positions, edits, co-editing), `services/api/.../boq/RunReads.java`, `tests/scenarios/sheet.test.ts`, `apps/app/e2e-java/perf.spec.ts`.
- **Entry check:** standard; `npm run local:up`; the B-07 perf spec within its gates.
- **Exit check:** standard (contract and Java if they change); a 25,000-line BoQ (the harness's `/_test/runs/{id}/inflate`) opens with groups collapsed and the first rows < 2 s; the perf spec's first-row gate tightened to 2 s; edits and co-editing on a windowed sheet keep working (browser smoke).
- **Expected baseline changes:** none.

#### WP-B6b · Parse memory and CPU (split from WP-B6)
- **Items:** B-22, B-23 (the CPU item's first part landed in WP-B6; their text is in section 4)
- **Requires:** WP-A8, WP-B6
- **Touches:** `engine/ifc_boq/parse.py`, `geometry.py`, `worker.py`, `federation.py`, `engine/tests/test_pilot_capacity.py`.
- **Entry check:** standard; record S06/S07 parse seconds and peak MB from a quiet run as the "before" (WP-B6: S06 38.5 s / 565 MB, S07 37.3 s / 1,595 MB, run 20261127-103744).
- **Exit check:** standard; B-22's peak memory target met; B-23's S06 time against the kernel's own time (DEC-124: on the owner's machine the geometry kernel alone iterates S06 in 25.6 s, so ≤ 60 % of 38.5 s needs the kernel faster too).
- **Expected baseline changes:** none within 1e-6; record timings and memory before/after in PROGRESS.md.

### Phase C packages


#### WP-C1 · BoQ workspace layout and keyboard
- **Items:** C-01, C-02, C-03, C-04, C-05
- **Requires:** —
- **Touches:** `apps/app/src/components/shell/app-shell.tsx`, BoQ page, `boq-header.tsx`, `boq-sheet/sheet.tsx`, `line-detail.tsx`, `viewer/model-viewer.tsx`, `lib/focus.ts`, `messages/en/boqs.json`.
- **Entry check:** standard; `npm run local:demo` for manual checks at 1440×900 and 1024.
- **Exit check:** standard; e2e-java layout/keyboard specs; ≥ 20 rows visible at 1440×900.
- **Expected baseline changes:** none (UI only).

#### WP-C2 · Sheet power features
- **Items:** C-06, C-07, C-08, C-09
- **Requires:** WP-C1, WP-B4, WP-A10
- **Touches:** sheet and model, `globals.css`, `export_xlsx.py` (groupBy), `packages/api/openapi.yaml`, BoQ header, shell (command palette), a Java search endpoint.
- **Entry check:** standard.
- **Exit check:** standard (contract + Java for C-07/C-09).
- **Expected baseline changes:** none (new groupBy values are opt-in; default exports unchanged).

#### WP-C3 · Traceability, review and change report
- **Items:** C-10, C-11, C-12, C-13, C-14
- **Requires:** WP-A2, WP-B5
- **Touches:** `line-detail.tsx`, `RunReads.java`, `engine/ifc_boq/measure.py` (provenance), `packages/types/src/engine.ts`, `changes-tab.tsx`, `review-tab.tsx`, BoQ page tabs, `screens.md`, `permissions.md`.
- **Entry check:** standard; owner answer on DEC-60 recorded (else C-14 does the "declined" variant).
- **Exit check:** standard (types changed: codegen).
- **Expected baseline changes:** every result gains per-input provenance fields in element traces (additions; recapture both layers); no numeric difference.

#### WP-C4 · Questions and decisions
- **Items:** C-15, C-16, C-17, C-18, C-19, C-20
- **Requires:** WP-A5, WP-A6
- **Touches:** questions feature, decisions table, `engine-message.ts`, `messages/en/questions.json`, `engine.json`, `packages/types/src/dictionary.ts`, `presets/dictionaries/global-seed.json`, `engine/ifc_boq/names.py`, `measure.py`, `pipeline.py`, `boq/Decisions.java`, `packages/api/openapi.yaml`, BoQ header.
- **Entry check:** standard.
- **Exit check:** standard (types, contract, Java).
- **Expected baseline changes:** C-16 seed and placeholder changes: name-question counts drop on S03-*, S07-*, S09-*, F01-* (record before/after per run); runs whose only blocking questions were placeholder names may become `complete` (list them); quantities may move where an answer-dependent term now resolves by default (e.g. S09 "Air" → `unspecified`: check the concrete line stays absent, CAS-017/A-14). C-15/C-19 add fields (affected lines, model ids) to questions (additions; recapture).

#### WP-C5 · An Excel the firm can send
- **Items:** C-21, C-22, C-23, C-24
- **Requires:** WP-A8, WP-B3
- **Touches:** `engine/ifc_boq/export_xlsx.py`, `rules.py`, `templates.py`, `worker.py`, `presets/classifications/*`, `presets/rules/as-modelled.json`, `services/api/.../boq/BoqExports.java`, `ExportController.java`, `packages/api/openapi.yaml`, exports tab, share dialog, F12, plans-and-limits.
- **Entry check:** standard.
- **Exit check:** standard (contract + Java); LibreOffice check (B-11) prints the Duplex BoQ on landscape pages.
- **Expected baseline changes:** `xlsx-cells` change in every run: Ref column becomes item/position numbers, "No." numeric (C-23), item texts appear for `demo-trades`/`acme-cost-codes` configs (S05-house, S05-standard, S07-house, S07-standard, S09-house, S03-house…), and line descriptions change where a rule produced duplicate descriptions (C-24: S05-default "Edge formwork to slabs" ×2, S05-standard six groups, S07 "Wall - Timber Clad, 202 mm" pair) — line keys and quantities identical (check). Working-profile sheets otherwise unchanged; Cover!A19 watermark cell moves to the header/footer only for watermark plans (none in the baseline).

#### WP-C6 · The public share page
- **Items:** C-25, C-26, C-27
- **Requires:** WP-C1
- **Touches:** `apps/app/src/features/shares/*`, `components/ui/table.tsx`, `services/api/.../boq/PublicShares.java`, `ShareLinks.java`, a Flyway migration, `packages/api/openapi.yaml`, viewer, F18.
- **Entry check:** standard; `npm run local:demo` and a share link on the Duplex.
- **Exit check:** standard (contract + Java); no internal ids in public payloads (test).
- **Expected baseline changes:** none (the baseline doesn't capture public shares).

#### WP-C7 · Sign-up, onboarding and invitations
- **Items:** C-28, C-29, C-30, C-31, C-32, C-33
- **Requires:** —
- **Touches:** `identity/NativeAuthController.java`, `org/Invitations.java`, `mail/EmailDelivery.java`, `project/Projects.java`, auth adapters, public sign-up and invite pages, onboarding, org dashboard, settings, splash, `permissions.md`, `packages/api/openapi.yaml`.
- **Entry check:** standard; `npm run local:up`; MailHog at http://localhost:8025.
- **Exit check:** standard (contract + Java); a fresh `npm run local:user` link reaches onboarding without a second sign-in; an invitation joins in one screen.
- **Expected baseline changes:** none (the stack tool's account creation goes through setup links; if C-28 changes the set-password response, update `compare_baseline.py`'s sign-up step in the same commit and re-run the stack layer: 0 differences).

#### WP-C8 · Setup wizard, sample project and example presets
- **Items:** C-42, C-34, C-35, C-37 (the wizard-as-specified item was split to WP-C8b, with the % inputs)
- **Requires:** —
- **Touches:** `project/SampleProjects.java`, `org/Orgs.java`, `billing/EntitlementService.java`, `library/Library.java`, a Flyway migration (example flag), setup feature and route, Library feature, dashboard, F10, F16, scope-and-acceptance.
- **Entry check:** standard; `npm run local:up`.
- **Exit check:** standard (Java + migration); a new org reaches a working dashboard in one click; criterion 12 run and timed.
- **Expected baseline changes:** stack layer: a fresh org now also gets the sample project and its parse job — the tool's runs are unaffected but org setup takes longer; if the sample changes the org's model dedupe (same Duplex SHA as S05, BR-08), stack:S05-default parse may be served from the sample's parse (faster, same lines): 0 line differences expected. Engine layer: none.

#### WP-C9 · Models and uploads
- **Items:** C-38, C-39, C-40, C-41
- **Requires:** WP-A8, WP-A10
- **Touches:** models feature, upload, project models routes, `org/Attention.java`, `model/Models.java`, `billing/LimitAlerts.java`, notifications text, limit dialog, `messages/en/models.json`, `errors.json`.
- **Entry check:** standard; `npm run local:up`.
- **Exit check:** standard (Java); S13/S14 uploads show specific reasons and both actions.
- **Expected baseline changes:** none.

#### WP-C10 · Billing copy, limits, units note, suspended orgs
- **Items:** C-43, C-44, C-45, C-46
- **Requires:** —
- **Touches:** settings (billing, members), project creation, limit dialog, onboarding/project/settings/rule-set unit choices, shell, `api/hooks/me.ts`, `billing.ts`, F15.
- **Entry check:** standard.
- **Exit check:** standard.
- **Expected baseline changes:** none.

#### WP-C11 · Navigation, notifications and dashboard
- **Items:** C-47, C-48, C-49, C-50, C-51
- **Requires:** —
- **Touches:** route metadata, breadcrumb component, shell, account and notifications pages, `mail/EmailDelivery.java`, `realtime/Notifications.java`, `worker/Jobs.java`, notifications feature, project card, org dashboard, activity feed, audit payloads, F13.
- **Entry check:** standard; MailHog.
- **Exit check:** standard (Java); a > 2 min parse (or a forced one) sends the model-ready email.
- **Expected baseline changes:** none.

#### WP-C12 · Design system and accessibility
- **Items:** C-52, C-53, C-54, C-55, C-58, C-59 (the axe, long-list and preset-name parts split to WP-C12b)
- **Requires:** WP-B2
- **Touches:** `components/ui/*` (tooltip, status-tag, input), `app/globals.css`, viewer palette, dictionary editor, shell, dashboard, tables, share page, Log/Decisions/Audit/Activity lists, `messages/en/*.json`, presence, design-system.md.
- **Entry check:** standard; B-06 axe gate runs.
- **Exit check:** standard; axe allow-list empty; 0 serious/critical; no horizontal scroll at 390 px on the audited screens.
- **Expected baseline changes:** none.

#### WP-C8b · Wizard as specified, percentages as % inputs (split from WP-C8)
- **Items:** C-36, and N-64 with N-65 (factor answers as % inputs, the part of the wizard item's "choices only" left over; the text is in section 4 and in PROGRESS.md's new items; N-65 is the stale face-choice help in the same preset)
- **Requires:** WP-C8 (the choice screen, the summary cards and the sample as the preview model)
- **Touches:** `apps/app/src/features/setup/*`, `engine/ifc_boq/rpc.py` (suggest codes), `services/api/.../library/*`, `packages/types/src/rules.ts` and the factor slots of `presets/rules/as-modelled.json` (N-64), `docs/product/features/F16-setup-wizard.md`, `docs/product/scope-and-acceptance.md`.
- **Entry check:** standard; `npm run local:up`.
- **Exit check:** standard (Java if the lock is stored; engine contract for N-64); criterion 12 run as written on the sample and timed (a person new to the app); the names step lists only names that change a line on the preview model.
- **Expected baseline changes:** N-64 adds a display field to two As modelled slots, which every result echoes in its rule set: every run on As modelled or a preset that extends it (engine and stack) gains that field and the reworded question texts; no line, quantity or status moves. C-36: none.

#### WP-C8c · Wizard step 2: which item for which line, "Suggest codes" (split from WP-C8b)
- **Items:** C-36b (step 2's table of the step-1 items that are switched on, ordered by elements in the preview model, one map rule per row, "Suggest codes" proposing a code per row from the chosen code list by the engine, item texts under each chosen code)
- **Requires:** WP-C8b
- **Touches:** `apps/app/src/features/setup/*`, `engine/ifc_boq/rpc.py` (suggest codes), `services/api/.../library/*` (an RPC route if the engine call needs one), `docs/product/features/F16-setup-wizard.md`.
- **Entry check:** standard; `npm run local:up`.
- **Exit check:** standard (engine; Java if a route is added); the items step proposes a code for most switched-on items of the Duplex from an imported code list; no quantity moves (rule 6).
- **Expected baseline changes:** none.

#### WP-C12b · Axe and the 390 px chrome, long lists, the rest of the microcopy (split from WP-C12)
- **Items:** C-56, C-57, C-58b (the rest of the microcopy item: As modelled's "(master template)" name, a preset text every run echoes, and the glossary tooltips for "setting", "rule set", "dictionary")
- **Requires:** WP-C12
- **Touches:** `apps/app/e2e-java/axe-known.json`, the screens it lists, the shell below 640 px, `features/boq-sheet/log-tab.tsx`, `features/decisions/*`, `features/projects/activity-list.tsx`, `features/audit/*`, `presets/rules/as-modelled.json` (name), `apps/app/messages/en/*.json`.
- **Entry check:** standard; `npm run local:up`.
- **Exit check:** standard; the axe sweep (`@sweep`) with an empty allow-list; no horizontal scroll at 390 px on the dashboard, sheet, questions and Library.
- **Expected baseline changes:** C-58b's preset name: every run on As modelled (its name in meta, BoQ!A2 and the Inputs sheet); C-56, C-57: none.

### Phase D packages

#### WP-D1 · Accuracy validation and measuring depth I
- **Items:** D-02, D-03, D-04, D-05 (the accuracy validation split to WP-D1b: blocked on reference BoQs, DEC-186)
- **Requires:** WP-B1
- **Touches:** `engine/tests/reference/`, `docs/testing/engine-validation.md`, `presets/rules/*`, `engine/ifc_boq/measure.py`, `classify.py`, `pipeline.py`, `data/sections.json`, `packages/types/src`.
- **Entry check:** standard; reference BoQs available (D-01 is blocked, not skipped, without them — mark it blocked and continue with D-02…D-05).
- **Exit check:** standard; accuracy table written.
- **Expected baseline changes:** D-02: concrete columns/beams move from `linear-other` lines to new concrete-frame lines with m³, formwork and rebar (S08-default, S07-*, F01-*, S02-default if its column is concrete; S05 steel unaffected). D-03: S08 UB/UC mass lines change. D-04: new IsExternal/material contradiction questions (S01, S07, S09; counts recorded); codes only. D-05: building `gross_volume` changes in every run, and every line using it.

#### WP-D2 · Names at scale and languages
- **Items:** D-06 (the language seeds; its bSDD lookup, AI suggestions, UI languages and imperial output split to WP-D2b and WP-D2c, DEC-191)
- **Requires:** WP-C4, WP-B2, WP-A7, WP-A8
- **Touches:** `presets/dictionaries/*`, `engine/ifc_boq/names.py`, `rpc.py`, `log.py`, `rules.py`, `export_xlsx.py`, `model/Models.java`, `mail/EmailDelivery.java`, `apps/app/messages/*`, i18n, sheet, `packages/types/src`, F13, F15.
- **Entry check:** standard.
- **Exit check:** standard (types, contract, Java); pseudo-locale and the second locale pass B-06.
- **Expected baseline changes:** D-06: name questions drop on S03/S07/S09/F01 with the extended seeds (record counts; runs may become `complete`); quantities move only where a resolved name changes a rule match (list lines). D-08: log entries gain codes (result additions). D-09: none (baseline is metric).

#### WP-D3 · Accounts: legal, help, sessions
- **Items:** D-10, D-11, D-12, D-13, D-14
- **Requires:** —
- **Touches:** public routes (terms, privacy, help), sign-up, shell, identity (`NativeAuthController.java`, `Sessions.java`), `org/Orgs.java`, admin and org settings, migrations, `packages/api/openapi.yaml`, plans-and-limits.
- **Entry check:** standard; owner-supplied terms/privacy texts (placeholders allowed; never invent legal text).
- **Exit check:** standard (contract + Java + migrations).
- **Expected baseline changes:** none (if sign-up now requires acceptance, update `compare_baseline.py`'s account step in the same commit; 0 differences after).

#### WP-D4 · Billing core behind a payment-provider interface (stub)
- **Items:** D-15, D-16, D-19 (downgrade handling and plan versions split to WP-D4b, DEC-202)
- **Requires:** —
- **Touches:** `services/api/.../billing/*`, `admin/AdminOrganisations.java`, `project/Projects.java`, `mail/EmailDelivery.java`, migrations, `packages/api/openapi.yaml`, admin plans and org pages, billing settings, shell banner, plans-and-limits, F14.
- **Entry check:** standard; `npm run local:up`.
- **Exit check:** standard (contract + Java + migrations); scenario tests with a clock override for trials and passes; **no real provider code** (DEC-04).
- **Expected baseline changes:** none (enterprise-plan orgs in the stack tool).

#### WP-D5 · Seats, revenue, usage and pilot measures
- **Items:** D-20, D-21, D-22, D-23
- **Requires:** WP-D4
- **Touches:** `billing/EntitlementCatalogue.java`, `EntitlementService.java`, `admin/AdminReports.java`, usage endpoints, admin overview and funnel, usage settings, `packages/api/openapi.yaml`, plans-and-limits, overview "How we know", F19.
- **Entry check:** standard.
- **Exit check:** standard (contract + Java).
- **Expected baseline changes:** none.

#### WP-D6 · Team governance I: answers, audit, library visibility, publish approval
- **Items:** D-24, D-25, D-26, D-27
- **Requires:** WP-A11
- **Touches:** `boq/Decisions.java`, `boq/Adjustments.java`, `library/Library.java`, `audit/*`, org access, org settings, `packages/api/openapi.yaml`, questions, decisions, Library (usage, publish dialog), `permissions.md`, F09.
- **Entry check:** standard; `npm run local:up`.
- **Exit check:** standard (contract + Java); the LEAD-003/005/006 repros pass as scenario tests.
- **Expected baseline changes:** none.

#### WP-D7 · Team governance II: approval policy, preset policy, team view, staffing
- **Items:** D-28, D-29, D-30
- **Requires:** WP-A11, WP-B4, WP-C8
- **Touches:** `boq/Boqs.java`, `project/ProjectAccess.java`, `boq/BoqInputs.java`, `org/Attention.java`, org/project membership, migrations, `realtime/Notifications.java`, `packages/api/openapi.yaml`, Setup tab, team page, project settings, members settings, F09.
- **Entry check:** standard.
- **Exit check:** standard (contract + Java + migrations).
- **Expected baseline changes:** none.

#### WP-D8 · Models, runs and library depth
- **Items:** D-32, D-33, D-34, D-35 (unarchive, structured diff, keep other columns; the clone rebase and id rename split to WP-D8b, DEC-216), D-36
- **Requires:** WP-C9, WP-A11, WP-B4
- **Touches:** models feature, `model/Models.java`, new run route, versions feature, Setup tab scope editor, `boq/BoqInputs.java`, `library/Library.java`, `engine/ifc_boq/codelist_import.py`, `overrides.py`, `boq/Adjustments.java`, `packages/types/src`, `packages/api/openapi.yaml`, BR-09.
- **Entry check:** standard.
- **Exit check:** standard (types, contract, Java). D-35 may be split (rule 5).
- **Expected baseline changes:** D-36 adds an optional field to overrides (no override in the baseline → none).

#### WP-D9 · Work beyond the model
- **Items:** D-37, D-38, D-39
- **Requires:** WP-A7, WP-C8
- **Touches:** `engine/ifc_boq/expr.py`, `rules.py`, `sheets/boq_import.py`, `codelist_import.py`, `packages/types/src/rules.ts`, Add-line dialog, code import, setup.
- **Entry check:** standard.
- **Exit check:** standard (types).
- **Expected baseline changes:** none (new expression functions unused by shipped presets).

#### WP-D10 · Export formats
- **Items:** D-40, D-41 (IfcCostSchedule; GAEB and ÖNORM split to WP-D10b, skipped, DEC-223)
- **Requires:** WP-C5
- **Touches:** `engine/ifc_boq/export_*.py`, `engine/requirements.txt`, `boq/BoqExports.java`, `packages/api/openapi.yaml`, exports tab, `docs/domain/sourcing-and-licensing.md`, Q12.
- **Entry check:** standard; for D-41 the sourcing check recorded first.
- **Exit check:** standard (contract + Java); no licensed material in the repo (rule 8).
- **Expected baseline changes:** none (xlsx unchanged; new formats are new outputs).

#### WP-D11 · Engine measuring depth II
- **Items:** D-42 (per-face embedded intersection and 2nd-level space boundaries split to WP-D11b, DEC-224), D-43, D-44, D-45, D-46
- **Requires:** WP-B6b, WP-D1
- **Touches:** `engine/ifc_boq/measure.py`, `geometry.py`, `parse.py`, `worker.py`, `data/families.json`, `data/quantity_sources.json`, `presets/rules/as-modelled.json`, `packages/types/src`, models feature (IDS).
- **Entry check:** standard.
- **Exit check:** standard (types); `test_duplex.py` green (update `HAND_BOQ` only with hand-derived reasons).
- **Expected baseline changes:** D-42: finish lines per face change where openings sit on one face or walls have niches (S05-*, S07-*, F01-*, F02-default; record); D-43: S04-default lines gain locations; S07 terrain line only if the rule item is enabled (off by default → none); D-44: ArchiCAD reported quantities adopted where verified (S11-default, S12-default are ArchiCAD/Solibri-optimised: list changes); D-45/D-46: none.

#### WP-D12 · Security features
- **Items:** D-47, D-48, D-49, D-50, D-51
- **Requires:** WP-A9, WP-D7, WP-B4
- **Touches:** `services/api/.../identity/*`, `org/*`, `audit/*`, `maintenance/*`, `worker/*`, `storage/ObjectStorage.java`, `engine/ifc_boq/storage.py`, migrations, `packages/api/openapi.yaml`, account page, auth adapters, `ops/pilot/compose.yaml`.
- **Entry check:** standard; `npm run local:up`.
- **Exit check:** standard (contract + Java + migrations); NativeWorkerTest green with the worker holding no storage keys. D-51 may be split (SSO, SCIM).
- **Expected baseline changes:** none (if sign-in changes for the stack tool's accounts, update `compare_baseline.py`; 0 differences after).

#### WP-D13 · Federation alignment, CDE pull, viewer depth
- **Items:** D-52, D-54, D-55 (the CDE pull split to WP-D13b, skipped: owner, DEC-242)
- **Requires:** WP-A5, WP-B5, WP-C1, WP-C9, WP-C12
- **Touches:** `engine/ifc_boq/federation.py`, `packages/types/src`, `model/*` (CDE connector), models feature, viewer, sheet filter bar, `docs/architecture/modules.md`.
- **Entry check:** standard.
- **Exit check:** standard (types, contract, Java); B-07 perf budget met for the viewer.
- **Expected baseline changes:** D-52: F01 may gain an alignment question if an offset is detected (S07/S08 share coordinates — expect none; explain any).

#### WP-D14 · Platform operations
- **Items:** D-57 (pilot operations, staging and on-premise split to WP-D14b, skipped: owner, DEC-243)
- **Requires:** WP-D3, WP-D4
- **Touches:** `ops/pilot/*`, `ops/onprem/*`, `.github/workflows/ci.yml`, `services/api/.../admin/*`, `maintenance/*`, `mail/EmailDelivery.java`, admin health, admin routes, `docs/operations/*`.
- **Entry check:** standard; operator access for D-56; owner confirmation for D-58 (DEC-63) and an owner decision to offer D-59 — without them those items stay **blocked**.
- **Exit check:** standard (Java); restore drill documented.
- **Expected baseline changes:** none.

#### WP-D15 · Pricing module I: rate library, pricebooks and estimates
- **Items:** D-60, D-61
- **Requires:** WP-C5, WP-D14
- **Touches:** `packages/pricing-api/openapi-pricing.yaml`, `services/api/.../extension/*`, a new pricing backend module and schema, a new frontend package, `docs/architecture/modules.md`, F20.
- **Entry check:** standard; ArchUnit `CoreArchitectureTest` green.
- **Exit check:** standard (both contracts: `npm run api:lint` covers `openapi-pricing.yaml`); the core builds and passes every test with the module removed (P36). D-61 may be split by F20 section.
- **Expected baseline changes:** none (module off in the baseline).

#### WP-D16 · Pricing module II: vendors and offer requests
- **Items:** D-62, D-63
- **Requires:** WP-D15
- **Touches:** pricing module (backend, frontend, contract), admin routes, F11, F17.
- **Entry check:** standard; ArchUnit green.
- **Exit check:** standard; core passes with the module removed; security review of the vendor access kind recorded.
- **Expected baseline changes:** none.

#### WP-D1b · Accuracy validation against professional BoQs (split from WP-D1)
- **Items:** D-01
- **Requires:** WP-D1; the owner's reference projects (models with a QS's BoQ, with permission; open question Q36)
- **Touches:** `engine/tests/reference/` (new), `docs/testing/engine-validation.md`, `docs/product/known-limitations.md`, `docs/product/overview.md`.
- **Entry check:** standard; at least two reference projects available (fetched by SHA like the review samples if not licence-clean). Without them the package stays blocked.
- **Exit check:** standard; the accuracy table per family written, each family within a stated tolerance or listed as a known gap with an item.
- **Expected baseline changes:** none (the harness is manual/nightly, not part of the baseline).

#### WP-D2b · Name proposals: bSDD lookup and AI suggestions (split from WP-D2)
- **Items:** D-06b, D-07
- **Requires:** WP-D2
- **Touches:** `engine/ifc_boq/names.py`, `rpc.py`, `services/api/.../model/Models.java`, `services/api/.../library/*`, org settings, `packages/api/openapi.yaml`, `packages/types/src/dictionary.ts`, `apps/app/src/features/questions/*`, `docs/architecture/security.md`, `docs/product/open-questions.md` (Q8).
- **Entry check:** standard.
- **Exit check:** standard (contract, Java); with both settings off no outbound call is made (tests); a proposal is never applied without a click.
- **Expected baseline changes:** none (both off by default; the baseline makes no outbound call).

#### WP-D2c · UI languages and imperial output (split from WP-D2)
- **Items:** D-08, D-09
- **Requires:** WP-D2, WP-B2, WP-A7
- **Touches:** `apps/app/messages/*`, i18n, `services/api/.../mail/EmailDelivery.java`, `engine/ifc_boq/log.py`, `rules.py`, `export_xlsx.py`, `packages/types/src`, the sheet, the share page, Java's server-side subtotals (B-19), F13, F15.
- **Entry check:** standard.
- **Exit check:** standard (types, contract, Java); pseudo-locale and the second locale pass B-06; a Duplex BoQ in imperial equals the metric one converted.
- **Expected baseline changes:** D-08: none in quantities (log entries already carry codes and params; any message text change is recorded). D-09: none (the baseline is metric); imperial runs are new.
- **Note (WP-D2, DEC-191):** line keys carry the rule's unit and edits, minimums, rounding steps and derived lines are stated in it, so D-09 converts after them (a display unit beside the line's own) rather than changing the unit lines are computed in.

#### WP-D4b · Downgrade handling and plan versions (split from WP-D4)
- **Items:** D-17, D-18
- **Requires:** WP-D4
- **Touches:** `services/api/.../billing/*` (a `SubscriptionTerms.PlanChangeListener` for D-17: trial and pass ends, admin plan changes and webhooks already call it), `project/ProjectAccess.java`, `boq/BoqAccess.java`, `boq/Decisions.java`, `boq/PresetMoves.java` (the read-only checks, today keyed on `archived`), the project permissions, `admin/PlanAdministration.java`, migrations, `packages/api/openapi.yaml`, the shell banner, `apps/app/src/features/admin/plans.tsx`, plans-and-limits, F14.
- **Entry check:** standard; `npm run local:up`.
- **Exit check:** standard (contract + Java + migrations); the D-17 and D-18 acceptance as scenario tests (`limits.test.ts`, `plans.test.ts`).
- **Expected baseline changes:** none (enterprise-plan orgs in the stack tool).

#### WP-D7b · Teams, bulk staffing and copying members (split from WP-D7)
- **Items:** D-31
- **Requires:** WP-A11, WP-B4, WP-C8
- **Touches:** `services/api/.../org/*` (teams), `project/Projects.java` and `project/ProjectAccess.java` (members: add a team or many people, copy from a project, bulk remove; keep WP-D5's seat checks before and after every grant, `org_seats`), `org/Invitations.java` (projects chosen when inviting), a Flyway migration (the next free number after V42), `packages/api/openapi.yaml`, project settings' members, `apps/app/src/features/settings/members-settings.tsx`, `docs/domain/permissions.md` and `tests/scenarios/permissions.test.ts` (who manages teams), F01, F02.
- **Entry check:** standard.
- **Exit check:** standard (contract + Java + migrations); "adding a team adds all its members with the team's role" as a scenario test (`projects.test.ts`); the permission matrix green.
- **Expected baseline changes:** none.

#### WP-D8b · Library depth II: rebase a clone, rename ids (split from WP-D8)
- **Items:** D-35b
- **Requires:** WP-D8
- **Touches:** `services/api/.../library/Library.java`, `engine/ifc_boq/rpc.py`, `packages/api/openapi.yaml`, `apps/app/src/features/library/*`.
- **Entry check:** standard.
- **Exit check:** standard (contract + Java + engine RPC).
- **Expected baseline changes:** none.

#### WP-D10b · GAEB DA XML and ÖNORM A 2063 (split from WP-D10)
- **Items:** D-41b
- **Requires:** WP-D10; the owner's answer to Q12 and the formats' licence terms
- **Touches:** `engine/ifc_boq/export_*.py`, `docs/domain/sourcing-and-licensing.md`, `docs/product/open-questions.md`.
- **Entry check:** standard; the owner's Q12 answer and terms recorded first.
- **Exit check:** standard (contract + Java); no licensed material in the repo (rule 8).
- **Expected baseline changes:** none.

#### WP-D11b · Faces II: embedded elements per face, 2nd-level space boundaries (split from WP-D11)
- **Items:** D-42b
- **Requires:** WP-D11
- **Touches:** `engine/ifc_boq/geometry.py`, `parse.py`, `measure.py`.
- **Entry check:** standard.
- **Exit check:** standard; `test_duplex.py` green (update `HAND_BOQ` only with hand-derived reasons).
- **Expected baseline changes:** finish faces of walls with embedded columns (S05-*, S07-*, F01-*; record); room faces where a sample has 2nd-level boundaries.

#### WP-D13b · Pull models from CDEs (split from WP-D13)
- **Items:** D-53
- **Requires:** WP-D13; the owner's ACC (and Trimble Connect) app registration and a sandbox account
- **Touches:** `services/api/.../model/*` (connector), `apps/app/src/features/models/*`, `docs/architecture/modules.md`.
- **Entry check:** standard; the vendor app credentials and the sandbox recorded first (never in the repo).
- **Exit check:** standard (contract + Java).
- **Expected baseline changes:** none.

#### WP-D14b · Pilot operations, staging, on-premise (split from WP-D14)
- **Items:** D-56, D-58, D-59
- **Requires:** WP-D14; operator access to the pilot host and an off-host backup destination and error tracker (D-56); the owner's decision on staging (D-58, overturns P51) and on offering on-premise (D-59)
- **Touches:** `ops/pilot/*`, `docs/operations/*`, `services/api/.../maintenance/*`.
- **Entry check:** the owner's decisions and access recorded first.
- **Exit check:** standard; a restore drill from the off-host copy (D-56).
- **Expected baseline changes:** none.

### Phase E packages

#### WP-E1 · Consolidate the new items; settle the open decisions
- **Items:** E-01
- **Requires:** — (runs last on purpose: take it only when no package before it in this order can still be taken, i.e. each is `done`, `blocked`, `skipped`, or `todo` with a prerequisite that is `blocked` (directly or through another such package); it is listed last for that reason, not because of an item dependency)
- **Touches:** `docs/review/BLUEPRINT.md`, `docs/review/PROGRESS.md`, `docs/decisions.md`, `docs/product/known-limitations.md`, `docs/changelog.md`.
- **Entry check:** no package before WP-E1 can still be taken (each is `done`, `blocked`, `skipped`, or `todo` behind a `blocked` prerequisite). Part 1 treats every such blocked or stuck package as an open decision: decide what unblocks it, or record what is missing (an input only the owner has, such as D-01's reference BoQs) and plan the rest of it as E items. No stack or baseline run needed. No questions to the owner: every decision is the session's own (E-01 part 1).
- **Exit check:** `docs/review/tools/check-blueprint.py` OK; every N row in PROGRESS.md has a final status; the new packages WP-E2… are in section 5 and PROGRESS.md.
- **Expected baseline changes:** none (no code).

#### WP-E2 · Engine quantities I: gross areas, federated footing faces, ArchiCAD's set, bare metal
- **Items:** E-02, E-03, E-04, E-05
- **Requires:** WP-E1
- **Touches:** `engine/ifc_boq/measure.py`, `federation.py`, `geometry.py`, `names.py`, `data/quantity_sources.json`, `presets/dictionaries/global-seed.json`, engine tests.
- **Entry check:** standard (samples present; the last full engine compare is WP-D11b's).
- **Exit check:** standard, full compare-baseline (engine and stack layers) and `verify-quantities --strict`; never batched (it moves quantities, DEC-74).
- **Expected baseline changes:** S10 (E-04: ArchiCAD values as sources, adopted or questioned), S08 (E-05: three beam types asked, then by mass), F01 (E-03: footing formwork where a footing touches the other model); E-02 none (no sample has the case). Recapture in the commit of the item that moves them.

#### WP-E3 · Engine quantities II: building measures and imperial output
- **Items:** E-06, E-07
- **Requires:** WP-E2
- **Touches:** `engine/ifc_boq/measure.py`, `geometry.py`, `diff.py`, `packages/types/src/units.ts`, `engine.ts`, `diff.ts` (+ codegen), `apps/app` Changes, questions and viewer, `HAND_BOQ` if the Duplex moves.
- **Entry check:** entry = exit of WP-E2 when no commit since (DEC-196); otherwise standard.
- **Exit check:** standard, full compare-baseline and `verify-quantities --strict`; the engine contract test; app unit tests; never batched.
- **Expected baseline changes:** building measures (volume, floor area, footprint) on S05, S07, S09 and any run with the slab method (E-06); imperial models' stated quantities in the last digits and `display` on affected lines and snapshots (E-07).

#### WP-E4 · Engine: questions, line keys, traces and the change report
- **Items:** E-08, E-09, E-10, E-11, E-12
- **Requires:** WP-E3
- **Touches:** `engine/ifc_boq/measure.py`, `plausibility.py`, `rules.py`, `names.py`, `federation.py`, `diff.py`, `sheets/diff_export.py`, `presets/rules/as-modelled.json`, `standard-style-example.json`, `apps/app/src/features/questions`, `services/api/.../Diffs.java`.
- **Entry check:** entry = exit of WP-E3 when no commit since; otherwise standard.
- **Exit check:** standard; full compare-baseline (every quantity total unchanged: differences are questions, warnings, split lines and trace fields) and `verify-quantities --strict`; `mvn verify` (E-12's Java change); never batched (it recaptures).
- **Expected baseline changes:** questions and warnings on S07, S10, F01 (E-08, E-11); paint-walls and wall-layers lines split with equal sums (E-09); trace decisions, sources and to-confirm flags (E-10); change-report causes for added and removed lines (E-12). No quantity total moves.

#### WP-E5 · Engine: names, words and storey order
- **Items:** E-13, E-14, E-15, E-16, E-17
- **Requires:** WP-E4
- **Touches:** `engine/ifc_boq/names.py`, `rules.py`, `templates.py`, `measure.py`, `invariants.py`, `federation.py`, `export_xlsx.py`, `export_formats.py`, `presets/dictionaries/global-seed.json`, `presets/classifications/*`, `packages/types/src` (+ codegen), `apps/app` questions, engine messages, the sheet's groups, `services/api/.../RunReads.java`.
- **Entry check:** entry = exit of WP-E4 when no commit since; otherwise standard.
- **Exit check:** standard; full compare-baseline and `verify-quantities --strict`; `mvn verify` (E-17's grouping); never batched (it recaptures).
- **Expected baseline changes:** blocking flags and questions on S03, S07, S10 (E-13); descriptions of every run and candidates in the language-seed runs (E-14); log params and trace notes (E-15); example item texts (E-16); `location` and storey order (E-17). No quantity moves.

#### WP-E6 · Engine and Library: settings, checks, parse, code lists, the PDF
- **Items:** E-18, E-19, E-20, E-21, E-22, E-23
- **Requires:** WP-E5
- **Touches:** `packages/types/src` (+ codegen), `engine/ifc_boq/measure.py`, `presets.py`, `parse.py`, `geometry.py`, `classify.py`, `export_xlsx.py`, `export_formats.py`, `services/api` (Library checks, D-24 flow, grouping), `apps/app` Library editors and the sheet.
- **Entry check:** entry = exit of WP-E5 when no commit since; otherwise standard.
- **Exit check:** standard (with check economy); compare-baseline full run must show 0 differences (every new setting defaults to today's behaviour); `mvn verify` (Java changes).
- **Expected baseline changes:** none (E-18's preferences and E-21's order default to today's behaviour; E-20 finds the same pairs).

#### WP-E7 · Backend: legacy sign-in removed, plan requests, model versions, uploads, the public share, name lookups
- **Items:** E-24, E-25, E-26, E-27, E-28, E-29
- **Requires:** WP-E1
- **Touches:** `services/api` (identity, billing, model, share, names), `packages/api/openapi.yaml`, migrations, `tests/support/env.ts`, `apps/app` (auth, admin, billing, models, shares, settings), `ops/pilot/*`, `docs/operations/*`, `docs/architecture/security.md`.
- **Entry check:** standard; for E-24, `mvn verify` green before the harness moves.
- **Exit check:** standard; contract (`api:gen`, `api:check`, `api:lint`); `mvn verify` with the CI variables; the stack layer of compare-baseline after `npm run local:up`; may share an exit check with WP-E8…WP-E10 (no baseline change, DEC-196 rule 5).
- **Expected baseline changes:** none (E-28 changes the public share's responses, which the baseline does not record).

#### WP-E8 · Large sheets, search and previews
- **Items:** E-30, E-31, E-32, E-33
- **Requires:** WP-E1
- **Touches:** `services/api` (RunReads, search, the edits import), `packages/api/openapi.yaml`, `engine/ifc_boq` (the scope preview RPC), `apps/app` (large sheet, Changes, command palette, scope dialog, the workspace route).
- **Entry check:** standard (or the shared exit of the batch before).
- **Exit check:** standard; the UI perf gate and the large-sheet perf spec; `bundle:check`; `mvn verify`; compare-baseline engine layer only if E-32's RPC touched an engine input the baseline reads.
- **Expected baseline changes:** none.

#### WP-E9 · App: accessibility, forms, presets, small fixes, browser specs
- **Items:** E-34, E-35, E-36, E-37, E-38, E-39, E-40
- **Requires:** WP-E1
- **Touches:** `apps/app` (sheet, virtual rows, Library, auth and onboarding forms, search picker, project creation, presets, shares, admin, members, i18n config, icons), `apps/app/e2e-java`, `services/api` project members (E-38), a migration (E-38), `packages/api/openapi.yaml` (E-38).
- **Entry check:** standard (or the shared exit of the batch before).
- **Exit check:** standard; the browser smoke (sweep, Library, auth, shares) and E-40's specs; `mvn verify` for E-38's Java change; engine layer recorded, not run (no engine input).
- **Expected baseline changes:** none.

#### WP-E10 · Tooling and static analysis
- **Items:** E-41, E-42, E-43, E-44
- **Requires:** WP-E1
- **Touches:** `docs/review/tools/compare_baseline.py`, `engine/pyproject.toml`, `engine/ifc_boq/*` (typing only), `services/api/pom.xml` and the classes Error Prone names, `NativeWorkerTest.java`, `.github/workflows/nightly.yml`, `CLAUDE.md`, `docs/README.md`, `docs/development/local-setup.md`, `docs/architecture/nfr.md`.
- **Entry check:** standard (or the shared exit of the batch before).
- **Exit check:** standard; compare-baseline full run with 0 differences (E-42 must not change behaviour); `mvn verify`; E-44's acceptance is seven nightlies after the push (recorded when seen, the package may close before with the budget set from the measured spread).
- **Expected baseline changes:** none.


#### WP-E7b · The Java OIDC path removed (split from WP-E7)
- **Items:** E-24b
- **Requires:** WP-E7
- **Touches:** `services/api` (auth, the test harness), `tests/support`, `apps/app/e2e-java/accounts.spec.ts`, docs.
- **Entry check:** standard.
- **Exit check:** standard; `mvn verify` with the CI variables; the stack layer after `local:up`.
- **Expected baseline changes:** none.

#### WP-E8b · The server-grouped sheet II (split from WP-E8)
- **Items:** E-30b
- **Requires:** WP-E8
- **Touches:** `apps/app/src/features/boq-sheet`, `features/changes`, `services/api/.../boq`, `packages/api/openapi.yaml`.
- **Entry check:** standard.
- **Exit check:** standard; the UI perf gate and the large-sheet perf spec; `bundle:check`; `mvn verify`.
- **Expected baseline changes:** none.

#### WP-E10b · Strict mypy on the geometry kernel (split from WP-E10)
- **Items:** E-42b
- **Requires:** WP-E10
- **Touches:** `engine/ifc_boq/parse.py`, `measure.py`, `geometry.py`, `engine/pyproject.toml`.
- **Entry check:** standard.
- **Exit check:** standard; full compare-baseline 0 differences (annotations only).
- **Expected baseline changes:** none.


#### WP-E11 · Consolidate the Phase E items; settle the open decisions
- **Items:** E-45
- **Requires:** — (runs last on purpose, as WP-E1 did: take it only when no package before it in this order can still be taken, i.e. each is `done`, `blocked`, `skipped`, or `todo` with a prerequisite that is `blocked` (directly or through another such package); it is listed last for that reason, not because of an item dependency)
- **Touches:** `docs/review/BLUEPRINT.md`, `docs/review/PROGRESS.md`, `docs/decisions.md`, `docs/operations/pilot.md`, `docs/product/known-limitations.md`, `docs/changelog.md`.
- **Entry check:** no package before WP-E11 can still be taken. Part 1 treats every blocked or stuck package as an open decision: decide what unblocks it, or record what is missing (an input only the owner has) and plan the rest as new E items. No stack or baseline run needed. No questions to the owner: every decision is the session's own (E-45 part 1).
- **Exit check:** `docs/review/tools/check-blueprint.py` OK; every N row in PROGRESS.md has a final status; the new packages WP-E12… are in section 5 and PROGRESS.md.
- **Expected baseline changes:** none (no code).

#### WP-E12 · Questions answered by the firm's settings; a steady save gate
- **Items:** E-46, E-47
- **Requires:** WP-E11
- **Touches:** `packages/types/src` (+ codegen), `engine/ifc_boq/pipeline.py`, `packages/api/openapi.yaml` (+ api:gen), `services/api` (run ingestion, questions), `apps/app` (questions, how it is calculated, `e2e-java/resilience.spec.ts`).
- **Entry check:** standard (with check economy).
- **Exit check:** standard; compare-baseline 0 differences (no preferences in any review run); `mvn verify` with the CI variables (Java and contract changes); TF-159 `--repeat-each=10`. Shares the Phase E end check (DEC-325).
- **Expected baseline changes:** none.

---

## 6. Execution instructions for every follow-up session

### 6.1 The procedure

1. **Read `docs/review/BLUEPRINT.md` and `docs/review/PROGRESS.md`, and pick the next package whose
   prerequisites are done**: the first package in section 5's order whose status is `todo` and whose
   prerequisites are all `done`. Mark it `in progress` in PROGRESS.md (with the date) before starting.
2. **Run its entry check, then work through its items, committing once per item** (on `main`, CLAUDE.md;
   message `WP-xx A-nn: <title>` plus the reason when numbers change on purpose, rule 7). Each item's commit
   includes its tests, its doc changes (section 3.5) and the CLAUDE.md after-task duties.
3. **Run the exit check**: run `docs/review/tools/compare-baseline` and `docs/review/tools/verify-quantities`,
   and record each baseline difference in PROGRESS.md's "Baseline differences log" as **intended** (with the
   item id) or treat it as a **regression** and fix it. When a package intentionally changes output, update
   the baseline in the same commit as the change that causes it (`docs/review/tools/compare-baseline
   --capture`, plus the stack layer when the stack is up) and note it; update `verify_quantities.py` when a
   KNOWN row turns FIXED.
4. **Mark the package done in PROGRESS.md** with notes, decisions and anything newly discovered. **New issues
   become new items in a later package** ("New items discovered" in PROGRESS.md, with an id like `N-01` and a
   proposed package), **never silent scope changes**.
5. **If a package turns out too large**, finish a coherent subset, split the rest into a new package (e.g.
   `WP-C2b`, prerequisites = the original's), record the split in PROGRESS.md and in BLUEPRINT.md's package list (section 5)
   (append, don't renumber).

Pushing: every green push to `main` deploys to booqlet.com (P51). Push only after the exit check is green; never
push red. If a package needs an owner decision that isn't recorded (items marked "owner to confirm"), do the
documented fallback or mark the item `blocked` and continue with the rest of the package.

### 6.2 Practical notes

- **Stack**: `npm run local:up` starts the backend in Docker (Java :8080, S3 :8333, MailHog :8025, Postgres
  :55432); `npm run local:demo` adds the app on :3000 with a demo account and prints its credentials;
  `npm run local:check` is a 10 s end-to-end smoke; `npm run local:user -- <email>` makes a one-hour sign-up link,
  `npm run local:admin -- <email>` a platform admin. **The stack layer of compare-baseline tests the images
  `npm run local:up` built last: after any engine or API change run `npm run local:up` before the stack layer.**
- **Samples**: `bash docs/review/tools/fetch-samples.sh` downloads S01–S12 from pinned URLs and derives S13–S14
  (SHA-256 checked; `--verify` offline). They are git-ignored (`docs/review/.gitignore`) and never committed.
- **compare-baseline**: the engine layer takes ~30 min (mostly S06), the stack layer ~20 min. While iterating
  use `--parse-cache` (reuses JSON-round-tripped parses; note it follows the worker path, DEC-06) and `--only
  <run ids>`; the exit check is the **full default run** (`docs/review/tools/compare-baseline`, both layers).
  Exit codes: 0 no differences, 1 differences (listed and written to `docs/review/_scratch/compare/<stamp>/
  differences.txt`), 3 a layer could not run. Timings are never compared.
- **verify-quantities**: ~4 min cold, ~10 s with the parse cache. On unchanged code: 22 OK / 8 KNOWN, exit 0.
  `--strict` fails on FIXED rows (use it after updating expectations).
- **State on the unchanged code** (end of the review): compare-baseline 0 differences in 47 runs;
  verify-quantities 22 OK / 8 KNOWN, exit 0. The 8 KNOWN rows are S04-footing-formwork, S05-beam-mass,
  S05-partywall-area, S05-partywall-line, S08-pilecap-area, S08-pilecap-edge-formwork, S09-slab-area,
  S09-floor-volume; Phase A turns each FIXED (WP-A1, WP-A3, WP-A4).
- **Check economy** (DEC-196, §5.0): skip what a change cannot affect and record why; batch consecutive
  packages with no expected baseline change behind one full exit check.
- **Java suites are timing-sensitive under load** (DEC-07): run `mvn verify` on a quiet machine (no parallel
  compare-baseline or dev server compiling); re-run a timeout-only failure once, targeted
  (`-Dtest=NativeWorkerTest`, `BOQLET_SCENARIO_FILTER=…`, `BOQLET_BROWSER_SMOKE_FILTER=…`) before calling it red.
- **Headless browser**: Playwright is at the repo root; use `waitUntil: "domcontentloaded"`, never
  `networkidle` (SSE keeps the network busy); first compile in `next dev` takes 10–60 s.
- **CLAUDE.md after-task duties** (every item): a row in `docs/changelog.md`; update
  `docs/product/known-limitations.md` and the feature's status block when a limitation or gap changes; record
  decisions in `docs/decisions.md` (the DEC entries here that a package implements become P/D entries there
  when they change product behaviour). Types first (`packages/types/src` → `npm run codegen`), contract first
  (`packages/api/openapi.yaml` → `npm run api:gen`, Java and app in one commit). Keep the Duplex acceptance test
  green; update `HAND_BOQ` only with a hand derivation and the reason in the commit.
- **Read before writing Next.js code**: `apps/app/AGENTS.md` (the bundled Next.js docs).
- **Detail**: each item cites the report and verify sections; the scripts that reproduced a finding are under
  `docs/review/_scratch/<reviewer>/` (git-ignored, local to the review machine — if absent, the item's
  acceptance criteria are self-contained).

---

## 7. Coverage

Generated from the items' **Sources** lines by the review's consolidator; checked by `docs/review/tools/check-blueprint.py` (run it after editing this file). Verdict and final severity are the verifiers'.

### 7.1 Findings → items

| Finding | Title (short) | Verdict | Final severity | Items |
|---|---|---|---|---|
| ENG-001 | Every non-ASCII string literal in an expression is decoded wrongly (`"béton"` becomes `"bÃ | verified | high | A-22 |
| ENG-002 | Browser uploads above 100 MiB cannot work (FM-16) | verified | high | A-40 |
| ENG-003 | One element broken into several parts with `onMissing: "ask"` raises duplicate question id | adjusted | medium | A-25, B-01 |
| ENG-004 | Breakdown `material` gives every material group the whole element's `gross_volume` | adjusted | high | A-24, B-01 |
| ENG-005 | `FLOOR(x, step)` and `CEIL(x, step)` have floating-point errors that `ROUND` and the rule | verified | medium | A-23 |
| ENG-006 | User regexes run unbounded: any project viewer can hang the shared engine (ReDoS) | verified | high | A-35 |
| ENG-007 | The sheet downloads every line with its full element trace; the payload grows with the ele | verified | medium | B-07, B-18 |
| ENG-008 | Two rules that match the same element both count it, with no question or warning, unless t | verified | medium | A-20, B-01 |
| ENG-009 | Which questions block is decided by a regex over the rule set's JSON text, including label | adjusted | low | A-26 |
| ENG-010 | Unknown or custom units silently convert by a factor of 1; dimensions are not checked; `mi | verified | medium | A-28, B-15 |
| ENG-011 | A property set or quantity set with a null `Name` crashes the CLI, but is silently renamed | adjusted | medium | A-31 |
| ENG-012 | A truncated IFC fails with an uninformative message | verified | low | A-32 |
| ENG-013 | A deeply nested expression raises `RecursionError`, which reaches users as `503 engine_una | verified | low | A-27 |
| ENG-014 | Different 404 messages reveal whether another org's object exists | verified | low | A-37 |
| ENG-015 | Group subtotals are computed in three places, and they disagree | adjusted | low | B-12 |
| ENG-016 | The reviewer picker filters on the stored project role; Java checks the effective role | verified | low | B-14 |
| ENG-017 | The client keeps re-implementations of engine text and expression logic (item-text "Reads | verified | low | B-13 |
| ENG-018 | Importing edits from Excel reads `"1,234"` as 1.234 | verified | medium | A-30 |
| ENG-019 | A line edit is never flagged when the engine's quantity under it changes in a new model ve | adjusted | low | D-36 |
| ENG-020 | Federation overlaps (possible double counts) and unmatched elements are non-blocking; a ru | adjusted | medium | A-19 |
| ENG-021 | Mass quantities and property-level units are not converted | verified | low | A-29 |
| ENG-022 | Dictionary regexes are documented as ECMAScript but run on Python `re` | verified | low | A-35 |
| ENG-023 | `addReveals` with surface `both` counts the reveals twice | verified | low | A-12 |
| ENG-024 | Share links can be created on an archived BoQ | verified | low | A-39 |
| ENG-025 | Parse memory grows with geometry, not file size; every mesh is held until the end of the p | verified | medium | B-22 |
| ENG-026 | Parse CPU is spent largely in Python post-processing, not the kernel | verified | low | B-23 |
| ENG-027 | Test oracles are weak in several places, and none of ENG-001…011 is covered | verified | medium | B-02, B-03, B-04 |
| ENG-028 | CI and tooling gaps | verified | medium | B-05, B-08, B-09, B-10 |
| ENG-029 | Legacy OIDC/Keycloak code and deployment remain after native sign-in (P50) | adjusted | low | B-16 |
| ENG-030 | Small duplicated helpers drift: CSV escaping, job polling, unit maps | adjusted | low | B-15 |
| ENG-031 | Revision and BoQ views run N+1 queries | verified | low | B-20 |
| ENG-032 | Decisions are project-wide, so an answer given while working on one BoQ changes every BoQ | verified | low | C-17 |
| PRD-001 | First BoQ from a public Revit sample shows quantities 1000× too large, labelled "measured" | verified | critical | A-01, A-02 |
| PRD-002 | Required setup wizard gives no value on first run (no model, no sample, one-click no-op) a | adjusted | medium | C-35 |
| PRD-003 | Free is the only self-serve entry and cannot sell the product: 1 seat, no approval, no tri | verified | high | D-15, D-16, D-19 |
| PRD-004 | Trial and downgrade logic not built: a "trial" is only a date and status label; nothing re | adjusted | medium | D-16, D-17 |
| PRD-005 | Primary market is design-led DACH/CEE, but the only output is Excel: no GAEB / ÖNORM, no s | adjusted | medium | D-40, D-41 |
| PRD-006 | Names are the main blocker and the vocabulary is tiny: 56 terms, common English Revit name | adjusted | high | C-16, D-06 |
| PRD-007 | Accuracy never validated against a professional BoQ while the product claims O1/O3 "Built" | verified | high | B-17, D-01 |
| PRD-008 | No takeoff for what is not modelled (2D/PDF), so firms still need a second tool | adjusted | medium | D-37 |
| PRD-009 | Developer demo presets shown to real customers ("ACME Ltd house rules", "Demo: small custo | verified | medium | C-42 |
| PRD-010 | Admin plan editor shows the watermark feature inverted: "Excel without the watermark — Inc | verified | medium | A-42 |
| PRD-011 | "Paying organisations" counts any org not on the plan id `free`, with no payment and no pr | adjusted | low | D-21 |
| PRD-012 | The Excel handed to clients mixes internal working: line keys, rule-set version UUID chain | adjusted | medium | A-34, C-22 |
| PRD-013 | Limits UX is reactive: forms that always fail on Free, no alternatives in the limit dialog | verified | medium | C-44 |
| PRD-014 | Sample project only on an empty dashboard, only after the wizard, never as the wizard's mo | verified | medium | C-34 |
| PRD-015 | Question noise and misleading completion: "COMPLETE" with 4 unquantified lines and open co | adjusted | low | C-20 |
| PRD-016 | Imperial is offered in onboarding and project creation but does nothing | verified | medium | C-45, D-09 |
| PRD-017 | The pilot cannot answer its own questions: success measures mostly not instrumented | verified | medium | D-23 |
| PRD-018 | No in-product help, documentation, support contact, terms or privacy pages | verified | medium | D-10, D-11 |
| PRD-019 | Pricing model not fit for the market evidence in the docs: pay-per-project entry point dro | adjusted | low | D-16 |
| PRD-020 | Scope ahead of validation: pricing module, vendors, offer requests, four-eyes approval and | adjusted | low | D-60, D-61, D-63 |
| PRD-021 | No rates at all in the core: the design-stage "cost check" job is unsupported until the wh | verified | medium | D-60 |
| PRD-022 | After setting a password the user must sign in again | verified | low | C-28 |
| PRD-023 | Onboarding form: address prefilled "000", currency and country are free-text boxes; "Au" w | verified | low | C-29 |
| PRD-024 | Copy promises what isn't built: "You can invite colleagues next" and "You can change them | verified | low | C-30 |
| PRD-025 | Small first-run friction: model is created then uploaded (two steps); project overview emp | verified | low | C-38 |
| PRD-026 | Free-plan watermark is one deletable cell ("Made with boqlet" in Cover!A19) | verified | low | C-21 |
| PRD-027 | Billing page shows "Price on request" even for Free, and lists only some limits | verified | low | C-43 |
| PRD-028 | Single active session plus a 5.3 s logo splash after each sign-in add friction to a daily | verified | low | C-33 |
| CAS-001 | IFC4 sample house: ground-floor slab 146,199 m² and concrete 13,243 m³ (×1000), and the | verified | critical | A-01, A-02 |
| CAS-002 | "Excel" on the sheet silently exports the last run, not what the sheet shows: my edits w | verified | high | A-41 |
| CAS-003 | No PDF, and the Excel prints badly: 6 portrait pages, descriptions and quantities on dif | adjusted | medium | C-21, D-40 |
| CAS-004 | Blocking "What is this material?" questions with a tiny vocabulary: "Damp-proofing", "La | adjusted | medium | C-16 |
| CAS-005 | Edits and answers do nothing until "Generate again"; "Save version" is disabled meanwhil | verified | medium | C-08 |
| CAS-006 | Mandatory setup wizard before I can upload anything; jargon; its preview needs a model I | verified | medium | C-35 |
| CAS-007 | Country and currency fields silently truncate: "Ireland" became "IR" (Iran) | adjusted | low | C-29 |
| CAS-008 | Without a classification the BoQ is one flat list; "Group by" offers only "No grouping" | verified | medium | C-07 |
| CAS-009 | "Demo:" and "ACME Ltd" presets shown to a real customer | verified | medium | C-42 |
| CAS-010 | Truncated file gets a vague error; no next step after any failure; failed versions are i | adjusted | medium | A-32, C-39 |
| CAS-011 | File-size limit message: "Model file size (MB), 62.06393051147461 of 50" in a disappeari | verified | medium | C-40 |
| CAS-012 | No price anywhere: every plan, including Free, says "Price on request"; upgrading leads | verified | medium | C-43, D-16, D-19 |
| CAS-013 | Questions are written for BIM experts | verified | medium | C-15 |
| CAS-014 | Model page full of unexplained technical checks and IFC class names | verified | medium | C-41 |
| CAS-015 | Excel is an audit workbook, not something to send a client | verified | medium | C-22 |
| CAS-016 | Share page on a phone hides the quantity column | adjusted | low | C-26 |
| CAS-017 | "In-situ concrete" line counts the whole 470 mm floor build-up (screed, insulation, bloc | verified | medium | A-14 |
| CAS-018 | Main roof has no quantity and no hint how to fix it | verified | medium | A-15 |
| CAS-019 | After setting the password I'm sent to an empty sign-in page | verified | low | C-28 |
| CAS-020 | Onboarding "ADDRESS" means a web address, prefilled "000" | verified | low | C-29 |
| CAS-021 | Onboarding promises "You can invite colleagues next" but there is no invite step | verified | low | C-30 |
| CAS-022 | Two steps to upload: first "Add model" with a name and discipline, then "Upload IFC" | verified | low | C-38 |
| CAS-023 | Mixed status signals: "COMPLETE" next to "3 to confirm" and "4 questions to answer" | verified | low | C-20 |
| CAS-024 | Change summary says "Lines changed 2" but lists one | verified | low | C-12 |
| CAS-025 | Two lines with the same description "Edge formwork to slabs" and different quantities | verified | low | C-24 |
| CAS-026 | Notifications and emails say what happened but not to what | verified | low | C-49 |
| CAS-027 | Exports list shows the same file name twice; only the time differs | verified | low | A-41 |
| CAS-028 | Share page shows the client my edits and the measured value ("Edited (measured: 44.91)") | verified | low | C-27 |
| CAS-029 | The Free "watermark" is one small "Made with boqlet" line on the Cover sheet | verified | low | C-21 |
| CAS-030 | Add-line dialog: Unit and Kind selects have no accessible label | rejected | — | rejected: the Unit and Kind selects are labelled implicitly by a wrapping <label>; ARIA names present, axe clean (verify-frontend §3) |
| CAS-031 | 3D panel open by default squeezes descriptions to ~20 characters at 1440 px | verified | low | C-03 |
| CAS-032 | Some clicks in the questions list take up to ~30 s to register | rejected | — | rejected: not reproducible (335 ms on an idle stack); shared-load / dev-compile artefact (verify-frontend §3) |
| QS-001 | A reported volume 1,000× the geometry is adopted; slab area derived from it is ×1000 | verified | critical | A-01, A-02, A-05, D-05 |
| QS-002 | Quantity contradictions never block and always recommend the file's value; naming question | verified | high | A-04 |
| QS-003 | Pile caps (IfcSlab BASESLAB) take area and thickness from erroneous Revit quantity sets; t | adjusted | critical | A-03 |
| QS-004 | Wall area = volume ÷ layer-set thickness understates walls whose body is not a full prism | adjusted | medium | A-09 |
| QS-005 | Formwork to footings = 2 × longest extent × height; wrong for any non-straight footing | verified | high | A-10 |
| QS-006 | Federation silently resolves the same GlobalId with different type, thickness or area in t | verified | high | A-18 |
| QS-007 | Walls not recognised by the dictionary are coded "Internal walls", even when `IsExternal = | adjusted | medium | A-21, D-04 |
| QS-008 | A line missing some elements' values is not flagged; only a note says so | verified | medium | A-05 |
| QS-009 | Paint (layer areas) ignores the wall opening rule and is a centreline area | verified | medium | A-11, D-42 |
| QS-010 | Decisions that change quantities are invisible on the line and in the run statistics | verified | medium | A-06 |
| QS-011 | "How it is calculated" omits each element's measured inputs and their provenance | verified | medium | C-10 |
| QS-012 | Steel mass uses Revit's analytical "Length", not the member's cut length | verified | low | A-17, D-03 |
| QS-013 | No plausibility checks on what an element "is" | verified | medium | A-03, A-07 |
| QS-014 | Proxies are counted as BoQ items by default: people, trees, plates, glasses, appliances | verified | medium | A-16 |
| QS-015 | Concrete columns and beams are measured only by length; there is no concrete-frame item | adjusted | medium | D-02 |
| QS-016 | The Excel BoQ falls short of a professional bill | verified | medium | C-21, C-23, C-24, D-40 |
| QS-017 | The sample project seeds decisions in the user's name and pre-answers the party-wall contr | verified | medium | C-34 |
| QS-018 | A window without a host opening is counted with no warning; no wall is reduced | verified | low | A-08 |
| QS-019 | Descriptions are truncated to about 12 characters while the 3D viewer is open | verified | low | C-03 |
| QS-020 | "Add reveals back" adds reveals to the **wall** area | verified | low | A-12 |
| QS-021 | The Duplex acceptance test is not an independent check of the wall method | verified | medium | B-03, B-04 |
| QS-022 | Naming questions dominate the review queue | verified | medium | C-16, D-06 |
| QS-023 | Slab-edge formwork options are labelled "outer edge" while the geometric perimeter already | verified | low | A-13 |
| LEAD-001 | A promoted answer is silently dropped when a library draft opened before the promotion i | verified | high | A-43 |
| LEAD-002 | A published org rule set never reaches existing projects; projects are frozen to the pre | verified | high | A-44 |
| LEAD-003 | The same model gives different BoQs to different estimators: answers are per project, an | adjusted | medium | D-24 |
| LEAD-004 | With approval and four-eyes on, an estimator can still give a client an unreviewed worki | adjusted (category) | high | A-46 |
| LEAD-005 | The library editor can't see their presets' usage, preview on firm projects, or promote | verified | medium | D-26 |
| LEAD-006 | The audit records that something changed, not what changed | verified | medium | D-25 |
| LEAD-007 | Overwriting a colleague's answer has no warning and no notice | verified | medium | C-17 |
| LEAD-008 | No four-eyes on the firm's standards; starring silently sets defaults for every new proj | verified (stronger) | medium | A-45, D-27 |
| LEAD-009 | Choosing reviewers changes who is notified, not who may approve; org admins approve subm | adjusted | medium | D-28 |
| LEAD-010 | No team or portfolio oversight: "Needs you" is personal, and the lead sees nothing | verified | medium | D-30 |
| LEAD-011 | Cost can't be justified: prices are "on request", and read-only and approver seats cost | verified | medium | D-20 |
| LEAD-012 | Joining from an invitation takes five screens, and the main button misleads a new person | verified | medium | C-31 |
| LEAD-013 | New members land on "Start your first project" in an org whose projects they can't see | verified | medium | C-32 |
| LEAD-014 | Staffing projects is one person at a time | verified | medium | D-31 |
| LEAD-015 | Estimators can switch a BoQ to any system or demo preset; no org policy keeps work on th | verified | medium | D-29 |
| LEAD-016 | Absurd quantities raise no warning; review is the only safeguard | verified | medium | A-07 |
| LEAD-017 | Usage shows only this month, by project; nothing by person or over time | verified | low | D-22 |
| LEAD-018 | Library editors can't read the org audit; the CSV shows ids, not names | verified | low | D-26 |
| LEAD-019 | Notification emails are generic | verified | low | C-49 |
| LEAD-020 | Viewers can't see the change report | verified | low | C-14 |
| LEAD-021 | The review screen doesn't say who made each line edit | verified | low | C-13 |
| LEAD-022 | Presence avatars are initials only (two "EE"s) | adjusted | low | C-59 |
| LEAD-023 | Project cards don't show BoQ state; labels run together | verified | low | C-50 |
| UX-001 | The Source column (TO CONFIRM / DERIVED / MANUAL) is hidden by default whenever the 3D p | adjusted | medium | C-02 |
| UX-002 | Keyboard focus jumps to "Generate again" on every BoQ workspace load | adjusted | low | C-04 |
| UX-003 | The sheet gets about a third of the screen: grid starts at y≈595 px of 900 at 1440, and | verified | high | C-01 |
| UX-004 | The setup wizard shows raw formula editors and rule-engine concepts to first-time users | adjusted | medium | C-35 |
| UX-005 | 3D viewer colours break the guidelines: green for "measured", a Tableau palette (incl. g | adjusted | medium | C-55 |
| UX-006 | Dark mode: the viewer stays a light block and its toolbar icons disappear | verified | medium | C-55 |
| UX-007 | No column sorting, no density switch, no column resizing in the sheet | verified | medium | C-06 |
| UX-008 | Opening line detail squeezes the sheet to ~14 characters of description | verified | medium | C-03 |
| UX-009 | Share page shows clients raw internal setting keys and formula syntax | verified | medium | C-25 |
| UX-010 | Share page hides flags and item numbers: a client sees "—" with no explanation | verified | medium | C-26 |
| UX-011 | A failed upload is a dead end, and failed versions consume version numbers | verified | medium | C-39 |
| UX-012 | Models page: an always-open "Add model" form, a two-step add-then-upload, and no drop zo | verified | medium | C-38 |
| UX-013 | Disabled primary buttons give no reason | verified | medium | C-52 |
| UX-014 | Tooltips are `title=` attributes (155 of them); there is no Tooltip component | adjusted | low | C-52 |
| UX-015 | More than one primary (purple) button per screen | verified | low | C-53 |
| UX-016 | Checkboxes and radios come in three looks: browser blue, purple, ink | verified | low | C-53 |
| UX-017 | Inputs are 28 px with a grey fill and 12 px text; buttons are 32 px. Fields read as disa | verified | low | C-53 |
| UX-018 | Dashboard card: "QUESTIONS" and "IN REVIEW" run together ("QUESTIONSIN REVIEW"), and "Qu | verified | medium | C-50 |
| UX-019 | Status vocabulary drift: BLOCKING uses the filled-ink tag reserved for "Confirmed"; the | verified | low | C-54 |
| UX-020 | No breadcrumbs inside a project, and several page titles are generic | verified | medium | C-47 |
| UX-021 | No global search or command palette** (FM-31) | verified | medium | C-09 |
| UX-022 | /account and /notifications sit outside the app shell (no nav, no `main`) | adjusted | low | C-48 |
| UX-023 | Notifications and toasts are vague | verified | low | C-49 |
| UX-024 | Keyboard: 37 Tab stops before the sheet; the resize handle has no visible focus | verified | medium | C-04 |
| UX-025 | Long lists aren't virtualised or paged visibly: Log is 10–13k px tall | verified | low | C-57 |
| UX-026 | The sheet toolbar reflows between BoQs and widths; "Add line" appears twice | verified | low | C-01 |
| UX-027 | The bulk-selection bar pushes the grid down instead of overlaying | verified | low | C-01 |
| UX-028 | Decisions page shows internal question ids and enum values | verified | medium | C-18 |
| UX-029 | Jargon and raw identifiers across Library, wizard and sheet | verified | low | C-58 |
| UX-030 | Question text exposes IFC internals and negative percentages | verified | low | C-15 |
| UX-031 | Line-detail numbers are unrounded and unit-less in places | verified | low | C-11 |
| UX-032 | Sign-up: the 15-character rule is enforced by the native browser bubble; afterwards the | verified | low | C-28 |
| UX-033 | Onboarding promises an invite step that doesn't exist | verified | low | C-30 |
| UX-034 | Setup wizard and sign-in don't use the poster language the guidelines specify | verified | low | C-37 |
| UX-035 | Wizard offers choices that do nothing | verified | low | C-35 |
| UX-036 | Demo presets clutter every new firm's Library | verified | low | C-42 |
| UX-037 | During a run the Sheet tab says "Generate the BoQ to see its lines." | verified | low | C-05 |
| UX-038 | "Needs you" actions are all named "Open" | verified | low | C-50 |
| UX-039 | Billing copy: the Free plan is "Price on request" | verified | low | C-43 |
| UX-040 | Model version page layout and ambiguous counts | verified | low | C-41 |
| UX-041 | Project activity entries are vague and their timestamps wrap | verified | low | C-51 |
| UX-042 | axe results** (80 scans; numbers are violations × nodes) | verified | medium | B-06, C-56 |
| UX-043 | At 390 px the org chrome overflows horizontally | verified | low | C-56 |
| UX-044 | At 1024 (and 768) the sheet's Source column is cut off and the toolbar takes three rows | verified | low | C-02 |
| UX-045 | The share page header doesn't follow the guidelines' expressive spec; the watermark runs | verified | low | B-17, C-27 |
| UX-046 | The model list in Setup, the viewer and the share 3D use generic or raw names | verified | low | C-25 |
| UX-047 | spec-issue: design-system.md lists components that don't exist; screens.md claims chrome | verified | low | B-17 |
| UX-048 | spec-issue: the guidelines ask for a density switch and three-line text clamp that the d | adjusted | low | C-06 |
| VER-001 | Share line detail lists element models as raw version-id prefixes (verify-frontend) | new (verifier) | — | C-25 |
| VER-002 | Share 3D says "0 elements of this line" for a line with 3 elements (verify-frontend) | new (verifier) | — | C-25 |
| VER-003 | Model and model-version pages have the bare title "boqlet" (verify-frontend) | new (verifier) | — | C-47 |
| VER-004 | A 74-byte file shows "SIZE 0 MB" (verify-frontend) | new (verifier) | — | C-40 |
| VER-005 | model_version.ready sends no email (category null); FM-50 missing (verify-product) | new (verifier) | — | C-49 |
| VER-006 | S10 resolves "0 of 0 distinct names" (verify-engine) | new (verifier) | — | A-33 |
| VER-007 | Excel rule-chain label carries a version id where the slug is expected (verify-product) | new (verifier) | — | A-34 |

### 7.2 Feature matrix → items

Status is 00-context's, with the verifiers' corrections (FM-19, FM-70, FM-123 partial; FM-50 missing).

| FM | Feature (short) | Status | Items / disposition |
|---|---|---|---|
| FM-01 | Native email+password sign-in, one active session, takeover | built | built — no item |
| FM-02 | Public sign-up (platform setting, off by default) and self-service password res… | built | built — no item |
| FM-03 | Bot protection for public sign-up (captcha / proof of work) | partial | D-12 |
| FM-04 | Terms / privacy acceptance at sign-up; terms pages | missing | D-10 |
| FM-05 | Invite colleagues during onboarding (FL-1 step 3) | missing | C-30 |
| FM-06 | Takeover prompt names where the other session is | missing | D-13 |
| FM-07 | Configurable idle session expiry | missing | D-13 |
| FM-08 | `ownedOrgsPerUser` enforced on ownership transfer | diverges | D-14 |
| FM-09 | Orgs, invitations, roles, multi-org membership, members' last activity | built | built — no item |
| FM-10 | MFA (users and platform admins), enterprise SSO/SCIM | missing | D-47, D-51 |
| FM-11 | Projects: create, settings, members, archive, dashboard "Needs you", sample pro… | built | C-34 |
| FM-12 | Default-preset pickers at project creation and in project settings | missing | A-44 |
| FM-13 | Warning when a project's default preset is archived | missing | A-44 |
| FM-14 | Project unit system (metric/imperial) changes output | missing | C-45, D-09 |
| FM-15 | Models and versions, browser upload to signed URL, parse job with live progress… | built | built — no item |
| FM-16 | Uploads > 100 MB (multipart) with progress and resume | missing (likely broken) | A-40 |
| FM-17 | `.ifczip` upload | diverges | C-38 |
| FM-18 | Scope rules per model / BoQ editable | missing | D-34 |
| FM-19 | Version list: used by, note, compare two versions' summaries, delete | partial | C-39, D-32 |
| FM-20 | Coordinate alignment between federated models | missing | D-52 |
| FM-21 | BoQs, inputs (model versions + presets), runs as jobs, needs-input state, run h… | built | built — no item |
| FM-22 | Open an earlier run read-only | missing | D-33 |
| FM-23 | "Generate a BoQ" offered in the model-ready notification | diverges | B-17 |
| FM-24 | Questions: answer, bulk answer, dismiss; decisions page with CSV; promote to th… | built | built — no item |
| FM-25 | Questions filtered by model | missing | C-19 |
| FM-26 | AI name suggestions | missing | D-07 |
| FM-27 | Local-language names at scale (per-language seeds, bSDD, AI) | missing / spec questionable | D-06 |
| FM-28 | BoQ sheet: virtualised, grouping by code system, subtotals, filters, line detai… | built | built — no item |
| FM-29 | Server-side grouping above 20,000 lines | missing | B-19 |
| FM-30 | Three-line clamp for item texts | missing | C-06 |
| FM-31 | Global search | missing | C-09 |
| FM-32 | 3D viewer: highlight, element→lines, colour modes, section box, storey filter, … | built | built — no item |
| FM-33 | Viewer filter bar: IFC class, type, material, "changed since" | missing | D-54 |
| FM-34 | Viewer at scale: merged-mesh / id-buffer picking > 200k elements; "Show in 3D" … | missing | D-55 |
| FM-35 | Change report between runs/revisions (lines and elements) with Excel | built | built — no item |
| FM-36 | F08-AC4 timing automated | missing | B-07 |
| FM-37 | Working version, save version (locked), confirm/reopen, optional review+approva… | built | built — no item |
| FM-38 | Audit action names as specified (F09 §6); `edits.imported` event | diverges | D-25 |
| FM-39 | Changes tab for viewers | diverges | C-14 |
| FM-40 | Library: rule sets, classifications, dictionaries, resolution; drafts, versions… | built | built — no item |
| FM-41 | Library: manual "rebase on latest", unarchive, rename ids across documents, str… | missing | A-43, D-35, D-35b |
| FM-42 | Item text "Reads as" sample without a preview run | partial | B-13 |
| FM-43 | Pricing module: offer requests and offers | missing (deferred P48) | D-63 |
| FM-44 | Excel exports: run, frozen saved version, change report; edits import | built | built — no item |
| FM-45 | Workbooks verified in Excel / LibreOffice | partial | B-11 |
| FM-46 | Other export formats: GAEB, ÖNORM A 2063, CSV, IfcCostSchedule; PDF | missing | D-40, D-41 |
| FM-47 | Client template / previous-BoQ import | missing | D-38 |
| FM-48 | Notifications: in-app bell (SSE) + SMTP email, preferences per category | built | built — no item |
| FM-49 | Email language follows the UI | diverges / spec questionable | B-17, D-08 |
| FM-50 | `model_version.ready` email after > 2 min parse | missing | C-49 |
| FM-51 | Plans and entitlements configured by the platform admin; limit checks `402 limi… | built | built — no item |
| FM-52 | Billing provider adapter (interface + provider), checkout, portal, webhooks | missing (real provider out of review scope; interface + stub in scope) | D-15; deferred: billing provider (real provider integration out of scope, DEC-04) |
| FM-53 | Trial driven by plan config (`trialPlanId`/`trialDays`), expiry job drops to Fr… | missing | D-16 |
| FM-54 | Downgrade handling (excess projects read-only) | missing | D-17 |
| FM-55 | Admin revenue figures | missing | D-21 |
| FM-56 | Plan versions / grandfathering | missing | D-18 |
| FM-57 | Usage minutes = wall-clock | diverges | B-17, D-22 |
| FM-58 | i18n: every UI string via next-intl, pseudo-locale, org number/date formats, un… | built | built — no item |
| FM-59 | Languages other than English | missing | D-08 |
| FM-60 | Engine log entries / answer options / some warnings translatable | partial | D-08 |
| FM-61 | Imperial output | missing | C-45, D-09 |
| FM-62 | Setup wizard (required first run, suggested answers, preview, publish all) | built (simplified) | C-35 |
| FM-63 | Wizard as specified: "Suggest codes", names filtered to those worth asking, sam… | missing | C-36 |
| FM-64 | First setup in < 15 min by a new person (v1-12) | partial (unverified) | C-34, C-36 |
| FM-65 | Vendors (pricing module) | missing (deferred P48) | D-62 |
| FM-66 | Public share links: revoke, expiry, follow latest, noindex, line detail, 3D | built | built — no item |
| FM-67 | Public share sheet virtualised | missing | C-26 |
| FM-68 | Share rate limit as specified (60/min) | diverges | B-17 |
| FM-69 | Admin console: overview, orgs, users, plans, settings, funnel, health; metadata… | built | built — no item |
| FM-70 | Admin: vendors section, ops dashboard links, webhook failures and email bounces… | partial | D-57, D-62 |
| FM-71 | Suspended org: write buttons hidden | partial | C-46 |
| FM-72 | Pricebooks and the firm's estimate | missing (deferred P48) | D-61 |
| FM-73 | Full Content-Security-Policy | missing | A-38 |
| FM-74 | Scoped storage identity for workers; shared secret on worker HTTP/rpc | missing (accepted for pilot) | A-36, D-50 |
| FM-75 | Per-org data export; account deletion with "deleted user" audit references | missing | D-48 |
| FM-76 | Audit rows for failed permission checks and failed billing webhooks | missing | D-15, D-49 |
| FM-77 | `Retry-After` on `auth_throttled`; one 429 code | diverges | B-21 |
| FM-78 | Staging environment | missing | D-58 |
| FM-79 | Pilot ops: backups installed with off-host copy, alert destination, error track… | missing | D-56 |
| FM-80 | Shared contract/scenario suites runnable against the local stack | missing | B-05 |
| FM-81 | Browser coverage restored after P53: Library editors, viewer, notifications, ad… | missing | B-06 |
| FM-82 | Medium-model parse ≤ 5 min | missing | B-22, B-23 |
| FM-83 | Accuracy validated against a professional BoQ | missing | D-01 |
| FM-84 | Pilot success measures instrumented | partial | D-23 |
| FM-85 | Engine: recess detection from geometry | missing | D-42 |
| FM-86 | Engine: steel section table (kg/m beyond metric W shapes) | missing | A-17, D-03 |
| FM-87 | Engine: contradiction thresholds as settings | missing | A-04 |
| FM-88 | Engine: location for infrastructure parts (IfcBridgePart / IfcRoadPart) | missing | D-43 |
| FM-89 | Engine: terrain / planting measured by area/volume | missing | D-43 |
| FM-90 | Engine: spatial index for the overlap check | missing | B-24 |
| FM-91 | Engine: per-face embedded intersection | missing | D-42 |
| FM-92 | Engine: building gross volume from envelope | missing | D-05 |
| FM-93 | Engine: opening placement on faces; `IfcRelSpaceBoundary` 2nd-level geometry | missing | D-42 |
| FM-94 | Engine: ArchiCAD quantity names verified | partial | D-44 |
| FM-95 | Engine: more contradiction kinds (areas, IsExternal, materials); `classificatio… | missing | A-03, D-04 |
| FM-96 | Engine: cancellation inside long native calls | partial | D-45 |
| FM-97 | Engine: design options handled; renovation phases from more tools | partial | D-44 |
| FM-98 | Engine: placeholder material names ("Default") handled without a blocking quest… | missing | C-16 |
| FM-99 | IDS input checks per preset | missing | D-46 |
| FM-100 | Pulling models from CDEs (ACC, Trimble Connect) | missing | D-53 |
| FM-101 | Teams (groups with roles), custom roles | missing | D-31 |
| FM-102 | Admin support inbox and announcements | missing | D-57 |
| FM-103 | Setup wizard "start from your last BoQ" | missing | D-39 |
| FM-104 | Read-only views usable ≥ 768 px; mobile beyond read-only | partial | C-02, C-26, C-56 |
| FM-105 | Federation (several discipline models, ownership, same-GlobalId merge, overlaps) | built | built — no item |
| FM-106 | Revisions: answers and edits carried across model versions | built | built — no item |
| FM-107 | Formal tendering, construction phase, BCF | non-goal | non-goal: formal tendering, construction phase and BCF are excluded (P34, P32, P06) |
| FM-108 | Price database supplied by boqlet | non-goal | non-goal: boqlet supplies no price database (P33) |
| FM-109 | On-premise packaging | missing (later) | D-59 |
| FM-110 | WCAG 2.2 AA (shell, forms, sheet, share page) | partial (unverified) | B-06, C-56 |
| FM-111 | Engine result invariants (unique question ids and line keys; parts sum to the w… | missing | A-24, A-25, B-01 |
| FM-112 | Stale-edit detection on line overrides across model versions | missing | D-36 |
| FM-113 | Safe regex engine and timeouts for user patterns | missing | A-35 |
| FM-114 | Locale-aware number parsing on Excel import | missing | A-30 |
| FM-115 | Unit registry with dimensions (one source for engine and app) | missing | A-28 |
| FM-116 | Dependency and security scanning in CI | missing | B-09 |
| FM-117 | Unit-scale / magnitude sanity check that blocks, geometry recommended | missing | A-02 |
| FM-118 | Self-serve upgrade request / contact path that reaches the operator | missing | D-19 |
| FM-119 | In-product help, docs and support contact | missing | D-11 |
| FM-120 | Client "issue" export profile vs working export | missing | C-22 |
| FM-121 | System presets cleaned of ACME/Demo fixtures | diverges | C-42 |
| FM-122 | Simple firm rate library (no vendors) | missing | D-60 |
| FM-123 | Measurement aids for non-modelled work (lines from other lines, CSV block impor… | partial | D-37 |
