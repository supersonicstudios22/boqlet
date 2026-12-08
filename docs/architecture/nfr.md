# Non-functional requirements (v1 targets)

Targets are for the reference files (fixtures and corpus, docs/testing/ifc-corpus-catalogue.md). Size
classes as in docs/archive/platform-design-2026-10.md. There is no staging environment (P51):
the measurements of TS-002 (2026-11-21) ran on the owner's Windows machine, never on the pilot,
whose worker has two CPUs (engine times there are longer). API figures came from Java with
Postgres, SeaweedFS and the real worker through Testcontainers (`NativeWorkerTest`); UI figures
came from a production build of the app against the mock API of that time. The mock and its UI
performance specs were removed (P53), so the UI rows below can't be re-measured until those specs
are ported to the Java browser suite. How to repeat the rest: `docs/testing/README.md` "Performance".

## Model processing

| Model | Example | Parse (first upload) | Run (cached parse) | Measured (TS-002, 2026-11-21) |
|---|---|---|---|---|
| Small: < 1k elements, < 20 MB | Duplex (2.4 MB, 218 elements) | ≤ 30 s | ≤ 5 s | parse 3.3 s, run 0.6 s ✓ |
| Medium: 10k–50k elements, 50–300 MB | corpus medium files (NBU Medical Clinic MEP) | ≤ 5 min | ≤ 60 s | NBU Medical Clinic MEP (207 MB, 16,012 elements): **parse 9.0 min ✗** (11.0 before TS-002's mesh repair fix; the geometry kernel alone takes 7 min here), run 21 s ✓ |
| Large: 200k+ elements, > 300 MB | Enterprise only | ≤ 30 min (large pool) | ≤ 5 min | not measured (no such model in the corpus) |
| Federated pair (the reference pair: NBU Medical Clinic architecture + structure, 18 + 19 MB; the NBU office pair, 15 MB and 1,303 elements, is a small pair and not comparable) | ~2.5 min before TS-002 | ≤ 3 min both parses in parallel | ≤ 60 s | parse 48 s in parallel, run 23 s ✓ |

- Max upload size: per plan, absolute v1 cap 1 GB per version.
- Queue wait (p95) for interactive runs: ≤ 10 s on the standard pool at expected load.
- Engine memory: a medium run fits in 16 GB (meshes of all models are held during
  federation, docs/product/known-limitations.md). Large runs go to the large pool.
- The geometry kernel's threads (`BOQLET_KERNEL_THREADS`, review E-20), measured 2026-12-01 on a 12-CPU Windows
  machine, a fresh process per parse (peak working set):

  | Sample | 12 threads (default: every CPU) | 2 threads |
  |---|---|---|
  | S07 (Revit, 1.2–1.6 GB parse) | 54–62 s, 1,589 MB | 100–104 s, 1,222 MB (−23 %) |
  | S06 (the largest by time) | 60–61 s, 554 MB | 113–151 s, 418 MB (−25 %) |

  Fewer threads cut the peak by about a quarter and nearly double the time on a machine with CPUs to spare.

  Under the pilot queue worker's limits (G-106, 2026-12-04: the engine image in Docker, `--cpus 2 --memory 4g`, a
  fresh container per parse, four rounds interleaved on a 12-CPU Windows machine that other work was loading; CPU
  is the process's user + system seconds, every thread; median and range):

  | Sample | Threads | CPU | Wall | Peak RSS |
  |---|---|---|---|---|
  | S06 | 1 | 94 s (54–213) | 95 s (54–213) | 404 MB |
  | S06 | 2 | 231 s (137–289) | 120 s (71–149) | 467 MB |
  | S06 | 4 | 184 s (105–281) | 95 s (55–145) | 557 MB |
  | S06 | 8 | 229 s (118–317) | 119 s (61–165) | 655 MB |
  | S07 | 1 | 119 s (43–191) | 118 s (43–191) | 1,000 MB |
  | S07 | 2 | 232 s (123–249) | 120 s (63–127) | 1,687 MB |
  | S07 | 4 | 242 s (161–279) | 124 s (82–143) | 1,909 MB |
  | S07 | 8 | 179 s (111–248) | 93 s (57–128) | 2,430 MB |

  Under a 2-CPU quota every setting above 1 thread uses both CPUs throughout (CPU ≈ 1.93 × wall, the cgroup
  throttled for 130–1,060 s a parse) and the wall time does not fall: 1 thread used the fewest CPU seconds in each
  of the 8 sample-and-round pairs (35–85 % of 2 threads') and the least memory, and was as fast or faster in 3 of
  4 rounds (round 1, the most loaded, was 40 % slower). The ranges are wide because the machine was never quiet.
  Without a quota (two rounds) threads still pay for time: S06 84 s at 1, 23 s at 4, 22 s at 12 (CPU 84, 113,
  183 s). Hence the defaults (D310): unset means the CPUs the process may use (a container's quota, rounded up,
  not the host's CPUs), and the pilot's queue workers set 1 (`ENGINE_QUEUE_KERNEL_THREADS`,
  `ops/pilot/compose.yaml`). `BOQLET_PARSE_MEMORY_MB` still fails a parse cleanly before the container's limit.

## API and UI

| Item | Target | Measured (TS-002, 2026-11-21) |
|---|---|---|
| CRUD API latency | p95 ≤ 300 ms | Java p95 30–159 ms (GET me, projects, project, BoQ; PATCH project) ✓ |
| Lines page (500 lines) | p95 ≤ 500 ms | Java p95 304 ms ✓. Since G-060 a page sends each line's stored summary (V61) instead of summarising its JSON per read: a 500-line page of a 50,000-line Duplex copy 134 → 53 ms (local stack, median of 9, same bytes, 2026-12-05) |
| Run ingestion (50k lines) (nightly `apiPerformanceAgainstJava`, median of 3 since review E-44; Duplex-shaped lines since G-059) | ≤ 25 s for 50,000 Duplex-shaped lines (D311; ≤ 10 s until G-059, on a run of mostly manual lines without elements); the nightly gates the median at 30 s (`BOQLET_INGEST_BUDGET_MS`, a regression gate above the measured spread) and the slowest run at 60 s (`BOQLET_INGEST_MAX_MS`, G-107) | Java 3.4 s ✓ on the review machine. GitHub's `ubuntu-latest` runners, one ingestion a night (2026-11-26 to 11-30): 5,678 / 7,021 / 6,546 / 7,088 ms, and 98,981 ms on 11-27; 47257459057 (12-04) 7,761 / **111,625** / 6,802 ms. The 99–112 s stalls (G-107): an autovacuum of `run_lines` landing while a run's element links were written left statistics without the run, and the links' foreign key to `run_lines` then checked each of the 33,900 links on the (run_id, sort_index) index, reading the whole run (95 s of 106 s, reproduced locally). V58 keys the links to `runs` instead; each test run now vacuums `run_lines` at that moment: 134,279 ms before V58, 6,388 / 5,846 / 5,981 ms after (review machine, loaded, 2026-12-04). Each nightly writes every run's time, its split (reading the result, indexing, lock and commit), whether the vacuum landed and the runner's CPU count to its summary; an indexing over 10 s logs its per-table split (`RunIndex`). The spread after seven nightlies is recorded here (E-44). **G-059 (2026-12-04): real lines.** The run above repeated the perf run's result, 92 % manual lines without elements (33,900 links); the Duplex run the UI job inflates to 50,000 lines (385,164 links, each line's whole trace: about 480 MB of line JSON and view) took 43,091 ms on CI (run_lines 29,588, links 13,458) and 33–43 s on the review machine. Where it went (database CPU per COPY variant): the links' foreign key 9 of their 12 s, pglz about 3 of 13.4 s, and a COPY per megabyte that ran the API's row writing in series with the database. After V60 (the links' key replaced by a delete trigger on `runs`, lz4 for the line and its view) and a streamed COPY per table (DEC-382): a Testcontainers harness on the run's own lines 31.9 → 19.4 s median of 5 (links 9.8 → 3.4 s, run_lines 22.0 → 15.9 s; the database backend busy for the whole of it), and the gate, now on the Duplex lines, 36,475 ms [36,563 / 36,475 / 35,671] before → 22,012 ms [20,893 / 22,012 / 22,469] after (the result's read 1.0–2.4 s included; review machine under another agent's Maven load, 2026-12-04). The 10 s target is out of reach for such lines with one writer (D311). **G-060 (2026-12-05): each trace stored once.** The view (the whole line again) is no longer written; beside the line's JSON, its page summary (V61, DEC-391). Text written for the gate's 50,000 lines 427.5 → 285.4 MB, the gate 22,745 ms [24,215 / 21,567 / 22,745] → 20,345 ms [20,345 / 21,095 / 19,850] (`run_lines` 16.2–18.0 → 13.3–14.2 s; review machine, the native harness in turns, factor 2); on the local stack's 50,000-line Duplex copy 465.9 → 319.8 MB of text, 152.8 → 124.5 MB stored compressed. |
| First contentful paint (app shell, warm) | ≤ 1.5 s | 428 ms (worst of 5) ✓ |
| BoQ sheet: 20k lines | smooth scroll (virtualised); group switch ≤ 300 ms client-side | 60 fps, p95 frame 16.7 ms; switch 52 ms ✓ |
| Viewer: Duplex interactive | ≤ 3 s warm | 460–630 ms ✓ |
| Viewer: 50k elements | ≤ 15 s to interactive; picking ≤ 100 ms | 4.3–4.9 s cold for the 16,012-element MEP model (59 MB GLB; 15.9 s before outlines were built after the first frame); picking 30 ms there, 6–10 ms on the Duplex ✓ (no 50k model in the corpus) |
| Viewer: 200k elements (review D-55, nightly `e2e-java/perf.spec.ts` `@perf-viewer`: a synthetic 200,000-box model served in place of the Duplex model's geometry) | ≤ 60 s cold to every element drawn; picking ≤ 100 ms (median of 3); no task > 250 ms while changing the colour mode or orbiting (medians of 3). The CPU side of a repaint, visibility, box select and framing at 200k elements is also timed in `features/viewer/batches.test.ts` | 2026-12-04, review G-006, the harness on the review machine (software WebGL as on CI's runners, production build, time factor 2): cold 8.5 s ✓; picking 16 / 11 / 13 ms, every click a hit ✓ (the old pick, drawing every batch for the pixel, 183–215 ms on a hit and 297–401 ms on a miss in turns with the new one; the nightlies 422–907 ms on GitHub's runners); recolour 1.5–1.9 s and orbit 2.3–2.6 s longest task ✗: one frame of software rasterising 200k boxes with 4x MSAA and the edge outlines (without both 0.25–0.29 s), G-109. Review G-109 (DEC-373), the same harness, in turns with frames drawn straight to the canvas: without a GPU each frame is drawn off screen and shown once drawn, so recolour longest task 0 / 76 / 0, 0 / 65 / 0 and 0 / 84 / 0 ms, orbit 0 / 0 / 0, 0 / 55 / 0 and 169 / 0 / 0 ms ✓ (straight to the canvas 1.6–1.9 s and 2.5–2.8 s); the recoloured frame shows 0.2–0.7 s after the change (1.4–1.9 s before, the page held meanwhile); picking 22 / 20 / 20 ms ✓, each click picked once the previous click's frame was shown (151–331 ms later, the page free meanwhile). With a GPU (the review machine's integrated one) the path is unchanged and no task reached 50 ms while recolouring or orbiting. The unit benchmark on a machine at 100 % CPU from a parallel run: a new selection's repaint 8–17 ms, a new colour mode and filter scope 100–130 ms, merging 200k boxes into 7 batches (21 draw calls) about 1 s in 7 tasks |
| BoQ sheet, 4,000 lines (review B-07, nightly `e2e-java/perf.spec.ts`, production build, median of 3) | target: first row ≤ 2 s, no task > 100 ms while typing in search (B-18/B-19); gated today at 4 s (a regression gate above today's spread, DEC-114) and at the 100 ms target for the search (review E-33: the 3D view beside the sheet follows the search once typing pauses); the 100 ms counts the key presses up to that pause, and the 3D view's one repaint after it is gated as a viewer frame at 250 ms (review G-005, DEC-353) | 2026-11-25, owner's Windows machine, three runs: first row 2.18 / 2.18 / 2.79 s; longest task while typing 99 / 93 / 137 ms (before E-33; the 100 ms gate's first run is the WP-E8 exit check). Review G-005 (2026-12-04, the harness on the review machine, production build): every long task the old measure caught was the 3D view's first ghosted frame after the pause (building the ghost pass: 91 / 98 / 108 ms; the nightlies' 146–219 ms on GitHub's runners); the keys stayed under 50 ms. After the fix (the ghost pass drawn once when idle after load, the grid filtered in a deferred render): typing 0 / 0 / 0 ms (no task over 50 ms), the repaint 79 / 62 / 63 ms; with the CPU throttled 2x (about the runner), typing in 10 runs: no task over 50 ms (without the deferred render 145 / 84 / 58 ms in 3 of 10); 3x: 79 / 81 ms in 2 of 10 (without it 54–89 ms in all 10). The gap to the target on the runner is read from the nightly (left to CI). The page read itself (review G-060, 2026-12-05, local stack, the Duplex run copied to 4,000 lines, in turns): `GET /lines?limit=20000` 794–849 ms → 158–176 ms median of 7, three rounds, the same 6,580,820 bytes of JSON (611,667 gzipped): each line's stored summary sent as it is instead of each line's JSON summarised in SQL and written again in Java (on the 12-04 nightly the read was 1.2–1.4 s of the 2.8 s first row, G-055) |
| BoQ sheet, 25,000 lines, server-grouped (review B-19, `e2e-java/perf.spec.ts` with `BOQLET_PERF_LARGE_LINES=25000`; the nightly runs 50,000 since D303; production build, median of 3) | first rows (the collapsed groups) ≤ 2 s | 2026-11-27, owner's Windows machine: 0.99 / 1.01 / 0.96 s after the line page was chosen once (1.60 s before); the groups query 0.53–0.68 s (3.7 s before it read each line once) ✓ |
| BoQ sheet, server-grouped, actions (review E-30b, G-004; nightly `e2e-java/perf.spec.ts` at 25,000 lines until D303, D296; 50,000 below) | a group tick, the shared filter, the change report's first lines (paged) each ≤ 2 s; the group's box ticked at once | 2026-12-02, owner's Windows machine under other agents' load, production build, before → after G-004 at 25,000 lines: the box ticked when its keys came back 2.8–3.4 s → at once (47–82 ms with Playwright's click; the first tick's bulk bar 0.9–2.4 s, an untick 22–59 ms); `/lines/keys` for a group 0.61 s → 0.54–0.57 s (at 50,000: 2.9–4.4 s → 0.63–0.71 s); the change report's first lines (Changes tab, median of 3, run in turns with the old build) 2.08 s / 1.34 s → 1.18 s / 1.71 s, its longest task while rendering them 230–410 ms → ≤ 116 ms; a search's groups and total one read of the lines instead of two (1.5 s + 1.9–2.0 s of SQL → 1.9–2.0 s). In the harness (`BOQLET_BROWSER_PERF=1`, the same loaded machine, medians of 3): change report's first lines 1,275 ms, first rows 2,588 ms, a group ticked to its bulk bar 1,074 ms, a search 1,984 ms. Not yet measured on GitHub's runner: the nightly (left to CI) |
| BoQ sheet, 50,000 lines, server-grouped (E-30b's size; nightly `e2e-java/perf.spec.ts`, the default since D303) | B-19's 2 s for every action (G-052) | 2026-12-04, after G-052 (V59's `head` and `find`, a page read one position at a time), native harness, production build, the review machine under another agent's CPU measurement (the change report, whose code G-052 did not touch, took 2,220–2,303 ms against G-004's 964 ms: about 2.3x slower than G-004's figures), before → after in turns on the same machine, medians of 3: first rows (the groups) 4,126 ms → 2,153 ms, then 1,661 ms (1,611–2,690) with the page fix ✓ (the groups' request 2.8–3.1 s → 0.62–0.64 s); a group ticked to its bulk bar 3,081 → 227 ms ✓; the shared filter by search 7,766 → 435 ms ✓; a group's first 500 lines' request 4,953 ms → 687 ms ✓ (2,739 ms with the heads alone: as a join, the page of a run the statistics did not know yet read the whole run per line of the page). SQL alone (local stack, PostgreSQL 16, the 50,000-line run): the groups 4.1–6.0 s → 0.22–0.55 s, a search's groups 4.7–11.6 s → 0.6–1.3 s, the position numbers 3.9–8.1 s → 0.09–0.11 s, a section's page 3.3–4.3 s → 0.04–0.07 s. Before (2026-12-02, after G-004): first rows 3.0–3.5 s ✗, a search 2.5–3.7 s ✗, a group's first lines 2.9 s ✗: each grouped read decompressed every line's stored JSON (≈ 4.6 KB). After G-053 (2026-12-04, the same harness, the inflated run's `stats.lines` now 50,000, so the BoQ header no longer reads every line beside the measurements: before, `/lines?limit=20000` three times, 9.7 + 7.7 + 4.3 s): the change report's first lines 1,739 ms (1,515–1,910; 2,276 ms in the run before the fix) ✓, first rows 2,113 ms (1,626–2,395; noisy machine), a tick 222 ms ✓, a search 295 ms ✓. The change report's first lines at 50,000 are a chain that does not grow with the run (DEC-358): the page's boot about 0.55 s, then session, project, BoQ and revisions, compare, the report's first 100 lines, each request 0.02–0.21 s; on GitHub's runner at 25,000 (before G-052) 1,660 ms and 2,314 ms on two nights. Not yet measured on GitHub's runner: the nightly (left to CI) |
| Line detail (`GET /runs/{id}/lines/by-key`), a fresh 50,000-line run (review G-058; nightly `e2e-java/perf.spec.ts`, the first detail after the inflate) | ≤ 300 ms (the API's reads); the perf gate holds it to B-19's 2 s, page to panel | Nightly 47415666574 (2026-12-04, before): 43,259 and 43,983 ms, a third 49 ms; CI's database knew no large run, so the element log ran as the run's 261 measure entries each scanning the run's 385,164 links (`run_line_elements_by_guid` on the run alone). Reproduced on PostgreSQL 16 with such statistics: 37,351 ms (96 million rows, 59.5 million buffers). After G-058's lateral read (DEC-381), the same statistics: element log 0.05–8.9 ms (one index lookup per element of the line), line log 0.05 ms, custom and generic plans; harness at 50,000 lines (review machine, production build): `/lines/by-key` 68 / 47 / 36 ms right after the inflate, page to panel 1,093 ms (2026-12-04). CI's figure: the next nightly |
| Excel of a 25,000-line BoQ (QA BUG-047, D324; `test_the_frozen_excel_of_a_25000_line_version_is_written_within_its_budget` holds the saved version's file to 30 s of CPU, times `BOQLET_TEST_TIME_FACTOR`) | a saved version's file ≤ 30 s; the working workbook with every sheet ≤ 2 min (the browser's wait for an export) | 2026-12-08, owner's Windows machine, the engine alone: the saved version's file 6.9 s (281 s before), the working workbook 45 s (392 s before); through the local stack 9.8 s and 49 s, and a Generate pressed as the saved version's file started waited 9.8 s (`QA-S-187-export-wait.mjs`) ✓ |
| Change report, uncached Duplex v1 → v2 (F08-AC4; nightly, median of 3) | ≤ 3 s | 2026-11-25: 590 ms ✓ (the deploy-gate scenario no longer times it: a loaded 2-CPU runner measured 4.9–5.3 s, DEC-07) |
| Live update latency (job finished → UI) | ≤ 2 s | 49 ms, event to refetched data (measured on the mock, removed by P53) ✓ |
| (Pricing module) vendor request page load (500 lines) | ≤ 2 s | module not built (P48) |
| Live edit visible to other users of the BoQ (P31) | ≤ 1 s | asserted ≤ 1 s by the mock-era `e2e/co-editing.spec.ts` F06-AC10 ✓ (deleted in P53; `apps/app/e2e-java/live.spec.ts` checks co-editing on Java) |

## Capacity (v1 planning numbers)

- 200 orgs, 2,000 users, 5,000 vendors (pricing module).
- 50 concurrent active users, 10 concurrent parse jobs, 30 runs/min peak.
- Storage: ~5 GB per active project per year (versions + artifacts + results).

## Availability and recovery

- 99.5% monthly for web + API (business hours matter most; maintenance windows announced).
- Jobs survive worker crashes (heartbeat re-queue). No job is lost on deploy.
- RPO 1 h, RTO 4 h.

## Browser support

Latest two versions of Chrome, Edge, Firefox, Safari. Desktop first (≥ 1280 px). Read-only
views (saved BoQ version, share page, vendor request page) usable at ≥ 768 px. Vendor pricing works at ≥ 1024 px. WebGL2
required for the viewer (fallback message otherwise).

## Accessibility

WCAG 2.2 AA for the app shell, forms, sheet, share page and vendor pages: keyboard reachable, visible
focus, labels, contrast, no colour-only signals (flags in comparison and coverage use icons or
patterns as well). The 3D viewer is exempt but has keyboard shortcuts and a non-3D element list.

## Quality gates

- Duplex acceptance test green in the engine and through the full stack (v1 criterion 1).
- Contract and scenario suites green against Java (`NativeWorkerTest`, CI's `api` job;
  docs/testing/README.md). Java is the only implementation since P53.
- No `serious`/`critical` axe violations on the main screens: `apps/app/e2e-java/sweep.spec.ts` (review
  B-06) sweeps 38 screens (WCAG 2.0–2.2 A/AA tags) in the deploy smoke; a violation not in
  `e2e-java/axe-known.json` fails it (one known on 2026-11-25: `scrollable-region-focusable` in the
  dictionary editor, C-56). The same spec checks the pseudo-locale `en-XA` on 12 core screens: no message
  key shown, no missing message, no horizontal overflow at 1440 px.
