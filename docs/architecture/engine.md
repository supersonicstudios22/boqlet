# Engine

The Python package `engine/ifc_boq`. It runs as the Java backend's worker (job contract:
[jobs and worker](jobs-and-worker.md)) and from the command line. Public surface (keep it this
small; the worker, the CLI and the corpus run all wrap exactly these):

```python
from ifc_boq.parse import parse_file                 # IFC path -> (ParsedModel dict, parser)
from ifc_boq.pipeline import get_boq                 # -> BoqResult dict
from ifc_boq.export_xlsx import export               # BoqResult + meta -> xlsx bytes

result = get_boq(parsed, rules, classifications=[(code_list, cmap), ...],
                 dictionaries=[global, company, project], resolution=settings,
                 decisions=[...], rule_library={id: rule_set},  # library only needed for patches
                 federation=settings,      # several models: parsed = [{id, parsed, ...}, ...]
                 progress=callback,        # stage progress for the worker
                 manual_items=[...])       # the BoQ's manual lines (F06)
```

Line edits arrive as decisions with ids `override:{lineKey}` (`overrides.from_decisions`); an edit
whose line no longer exists becomes an `orphan_override` question.

## Engine versus backend

The Java backend owns users, projects, storage and jobs. Everything that decides something is
engine code: plain functions over the contract types in `packages/types`, data in and data out,
no HTTP, no file paths, no storage. The engine may move to Java later, so keep it easy to
translate (no Python-only tricks where a plain loop would do). Formulas are evaluated only here
(`expr.py`); a rule editor previews through a `preview` job, never a second evaluator.

## Modules

| Module | Owns | Must not |
|---|---|---|
| `parse.py` | Reading IFC, geometry, verification checks; output = `ParsedModel` + mesh sidecar | Apply dictionaries or choose quantities |
| `geometry.py` | Mesh measurements (room surfaces, element sides, room contacts, shared volume), mesh repair, mesh sidecar format | Read IFC or decide anything |
| `names.py` | Dictionary resolution, extractors, term hierarchy | Know about rules |
| `measure.py` | Adoption policy: which number to trust per element | Know about rules |
| `rules.py` | Executing a rule set over measured elements | Measure geometry or read IFC |
| `classify.py` | Codes per line per system | Change quantities |
| `federation.py` | Combining several models' measured elements: storeys, same GlobalId, ownership, overlaps, aggregates, links across models (fillings, rooms, embedded) | Read files or know about rules |
| `alignment.py` | Federated models that disagree on coordinates (review D-52): the transform between two models from shared GlobalIds or map conversions, the `alignment` question, and moved comparison views of a model | Move the model or change a quantity (D18) |
| `overrides.py` | Line edits (quantity, text, unit, section, order, exclude) applied to the run's lines; `orphan_override` and `stale_override` (review D-36) questions | Change how anything is measured |
| `templates.py` | Brace templates (`{thickness}`) in rule descriptions and classification item texts (P14) | |
| `trace_steps.py` | Structured steps of each line's quantity ("How it is calculated", EN-013) | |
| `pipeline.py` | Order of stages, coverage, questions, stats; `names_in_model` | Contain stage logic |
| `invariants.py` | What every result must satisfy before it leaves the engine (review B-01): unique question ids and line keys (hard: the worker answers `result_invalid`); `stats` agree with the lines, an item line is the sum of its elements within its rounding, unclaimed double counts carry their warning (soft: a `log.invariants.violation` warning; raised in strict mode, `IFC_BOQ_STRICT_INVARIANTS=1`, which the engine tests set) | Fix a result |
| `expr.py`, `log.py` | The safe expression evaluator; the calculation log | |
| `user_regex.py` | The one place that runs a pattern a firm wrote (dictionary entries, value readers, `matches` selectors): RE2 (`google-re2`), linear in the text, at most 500 characters, named groups translated (review A-35) | Use Python's `re` on user patterns |
| `units.py` | The unit registry, loaded from `data/units.json` (written by `npm run codegen` from `packages/types/src/units.ts`): converting line values, checking preset units, reading unit hints in names (review A-28) | |
| `plausibility.py` | Run warnings about what an element is and how big it is (`implausible`, `unhosted_opening`; [below](#plausibility-warnings-plausibilitypy)) | Change a number or block |
| `ids_check.py` | IDS input checks (review D-46): a rule set's Information Delivery Specification (`RuleSet.inputRequirements.ids`, IDS 1.0 XML) checked against each model's parsed elements; failures become `ids` warnings with their elements. Facets `entity`, `attribute`, `property`, `material`; `classification` and `partOf` are reported as not checked | Block a run |
| `diff.py` | Change report between two runs and their model versions, by line key and GlobalId (F08) | |
| `preview.py` | Comparing a preset preview's lines with the current lines by key (F10) | |
| `scope_preview.py` | The scope dialog's preview (review E-32): per selector of a draft model scope, the measured elements it selects by IFC class (`rules.select`, as federation applies the scope); measured parses cached per parse and dictionaries | Change how a scope is applied (that is `federation.py`) |
| `export_formats.py`, `export_ifc_cost.py` | The BoQ's other formats from one layout (the workbook's rows as data): CSV, PDF, dimension sheet, IFC4 cost schedule ([below](#other-export-formats-export_formatspy)) | Measure or round again |
| `export_xlsx.py`, `sheets/` | Excel: the BoQ workbook; `boq_import.py` (edits imported back from Excel), `line_import.py` ("Import lines", review D-37: a block of lines from CSV or Excel becomes manual lines through a column mapping; quantities read in the firm's number format, unreadable rows reported, never imported as 0), `diff_export.py` (change report workbook), `templates.py` (preset Excel templates, P24), `cell_style.py` (a cell style set once per combination, not per cell: large workbooks, QA BUG-047), `xlsx_guard.py` (every user workbook opens through it: zip-bomb caps before openpyxl reads anything) | |
| `codelist_import.py` | Code lists from CSV / TSV / Excel (read the table, then build codes from a column mapping) | |
| `id_rename.py` | "Rename everywhere" (review D-35b): an item or calculated item id, or a dictionary term id, with its references across the preset documents given, rewriting only whole string arguments in parsed expressions; map references are reported. Saves nothing | |
| `presets.py`, `paths.py` | Loading, flattening and validating presets against the schemas; where files live (env overrides) | |
| `service.py`, `worker.py`, `worker_http.py`, `worker_queue.py`, `rpc.py`, `storage.py`, `cli.py`, `corpus.py`, `catalogue.py` | Wiring: preset ids to a run; the job contract (`parse`, `run`, `preview`, `diff`, `export_xlsx`, `import_boq_edits`); the HTTP transport (`POST /jobs/{kind}`, `POST /rpc/{op}`, `GET /health`); the Postgres queue consumer (`boqlet-worker`); quick calls (`check`, `names`, `name-proposals`, `scope-preview`, `codelist-read`, `codelist-build`, `lines-read`, `lines-build`, `expr-check`, `item-text-sample`, `rename-param`, `rename-id`, `template-export`, `template-import`); file or S3 artifact storage; the terminal; the corpus run; the corpus catalogue | Contain engine logic |

Which transport runs where (local stack, pilot) is in [jobs and worker](jobs-and-worker.md).

## Stages

| # | Stage (log name) | Module | In | Out |
|---|---|---|---|---|
| 1 | parse | `parse.py` (+ `geometry.py`) | IFC file | `ParsedModel` + `geometry.glb` + `meshes.npz` (mesh sidecar), verification checks. Slow; cached by file hash. |
| 2 | names | `names.py` | raw names + dictionaries + name decisions | term per (field, raw text); extracted values |
| 3 | measure | `measure.py` | ParsedModel + resolver, per model | `MeasuredElement[]` with one adopted number per quantity and its provenance |
| 3b | match (federation) | `federation.py`, `alignment.py` | every model's measured elements + boxes (+ meshes), FederationSettings, scopes | one combined `MeasuredElement[]` linked across models, `ModelReport[]`, `alignment`, `overlap` and `duplicate_conflict` questions, warnings |
| 4 | match / quantity | `rules.py` `run_items` | elements + flattened rule set + decisions | item lines with traces |
| 5 | derived | `rules.py` `run_derived` | item lines | derived lines |
| 6 | manual | `rules.py` `run_manual` | rule set | manual lines |
| 7 | coverage | `pipeline.py` | matched / excluded / covered sets | `unmatched` questions |
| 8 | names that matter | `pipeline.py` | unresolved names + fields the rules reference | `unknown_name` questions (blocking only if needed) |
| 9 | classify | `classify.py` | lines + each (code list, map) + code decisions | codes per line per system; `unclassified` / conflict questions; warnings |
| 10 | decision, summary | `pipeline.py` | decisions, questions | answered questions removed, status, stats, sorted lines |

Lines are sorted by the first classification's code path, then by rule order, then description.

### 1. Parse (`parse.py`)

ifcopenshell reads the file; `ifcopenshell.geom` meshes every element with openings cut
(world coordinates, parallel iterator). The geometry libraries run at pinned versions
(`engine/requirements.lock`, review G-051): a kernel release can move a quantity, so it comes in only by
[an upgrade that reruns the baseline](../development/workflow.md#upgrading-an-engine-dependency). Geometry is requested in file units and scaled with
the parser's own unit factor: the kernel can miss a unit assignment and return millimetres as
metres (ISO sample `wall-with-opening-and-window`: a 6 m2 wall came out as 5,000,000,000 m2).
Each mesh goes into trimesh for volume, area, bounding box and watertightness; inconsistent face
winding is repaired before measuring (this is what fixed the Duplex party wall: 433 m3 raw,
25.83 m3 repaired). `closed` is true when the mesh is watertight, or when its only open edges
are T-junctions (every boundary loop has ~zero vector area), which tessellated exports produce;
an open pipe end or a missing face is a loop with real area. The oriented bounding box
(`obbExtents`, `obbAxes`; numpy only: the better of the minimum-area plan rectangle with the
vertical extent and the principal axes) is taken on the largest disjoint body (`bodyCount`),
so measuring does not depend on world axes. Classification references on a type are inherited
by its occurrences. Pairwise solid intersections
(trimesh booleans on the manifold3d engine, for walls, slabs, footings, beams, columns,
members, coverings, plates, piles, roofs; a sweep along x so only pairs whose boxes overlap are
intersected; minimum 0.001 m3) catch double counting, and each element keeps what it shares with
others (`intersections`), which measure turns into `embedded`. The sweep is one-dimensional: a
tall, narrow model still compares many pairs (N-38). Federation's overlap check between models uses a
uniform grid over the boxes instead (`federation.box_pairs`, review B-24). Material,
type, profile, layer set, property and quantity set extraction keeps everything raw. Checks are
grouped and summarised (`CheckCode`). The parser makes no decisions.

Faces and rooms (`faces_and_rooms`): for walls, slabs, coverings and plates the mesh faces are split by
direction along the oriented box's thin axis into side a (along the axis; up for slabs) and side b;
for each room solid whose surface lies on a side within 0.1 m and faces it, the contact area is the
room's triangles clipped to the element's extent (`contacts`). Where the model has physical 2nd-level space
boundaries (`IfcRelSpaceBoundary2ndLevel`, or the plain class named "2ndLevel" / described "2a" / "2b", as IFC2x3
exporters write them) with a polygonal connection surface (a curve-bounded plane of polylines or composite curves, or
faces of poly loops), a room's contact with the element is the boundaries' area on their plane less their inner
boundaries (the openings), on the side the plane lies nearer along the thin axis, a boundary at the centre line on its
room's side (`source: "boundary"`, D-42b); a boundary that cannot be read leaves that room its mesh contact
(`boundaryFallback`, logged by measure). Columns, beams, members and piles whose body reaches a face of the element
(along the thin axis, as an opening's `faces`) record the area their section takes on that face, just inside it,
intersected with the element's own faces there, and the part of it on each room's contact (`embeddedFaces`, D-42b; a
failed intersection: `embeddedFacesFailed`, the face stays whole). Room solids get floor, ceiling and wall
areas, floor outline perimeter and height (`room`). Footings, and columns and beams with a solid section (both sides at least 0.15 m, the body
filling 70 % of its box: not a joist, a rolled section or a tube, which keep their box), get the area of their faces standing up and the part of it
against or inside another closed footing, wall, slab, column, pile or beam (`verticalFaces`: points on a fixed
lattice 0.2 m apart, 2 cm outside the face, tested by winding number); beams also their faces looking down
(`downFaces`, the soffit); for columns and beams the contact is listed per touching element (`with`, D-02). Roofs with a closed body get the true and plan
area of their faces looking up (`upFaces`, normal z > 0.05). Geometry only; decisions are in measure.

The mesh measurements live in `geometry.py` (room surfaces, element sides, side contacts, embedded faces, shared
volume), so federation can run the same code across files. Every mesh is also saved, in world
coordinates and float64, as the **mesh sidecar** `meshes.npz` beside `parsed.json` (`save_meshes` /
`load_meshes`); the ParsedModel carries measurements, not meshes. `get_boq` takes the sidecar per
model (`meshes`); without it, work that needs two models' meshes together is skipped and logged.

Run standalone: `python -m ifc_boq.parse model.ifc out_dir [--schema ...] [--no-overlaps]`.

### 2. Names (`names.py`)

`Resolver` resolves raw text per field (material, layer_material, type_name, name, object_type,
ifc_class, predefined_type, system, space_name, props.*) to a **term**. Order: decision layer
(this run's answers to `unknown_name` questions) -> project -> company -> global; within a layer
exact -> startsWith -> regex -> contains. Matching folds case and accents (`đ` -> `dj`). Entries
can carry a `when` condition over the element context (so "CT" can mean different things on
ceilings and slabs). Dictionary patterns run on RE2 (`user_regex.py`); `(?<name>...)` groups are accepted.
Extractors pull values out of names (Revit "Family:Type:Id", thicknesses like "25 cm",
strength classes, steel profiles, pipe sizes). Results are cached per (field, raw, context).
`under(term, root)` answers term-hierarchy questions for rules and maps. Details: [rules and libraries](rules-and-libraries.md#dictionaries-and-name-resolution).

### 3. Measure (`measure.py`): the adoption policy

This is where the engine decides **which number to trust**. It never looks at rules. Constants
live at the top of the file; the list of reported-quantity sources is data
(`data/quantity_sources.json`: IFC `Qto_*BaseQuantities` first, then their generic `BaseQuantities` twins, then
authoring-tool sets such as `PSet_Revit_Dimensions`; ArchiCAD's German names checked on S11 (D-44), its English
volumes on S10 under `ArchiCADQuantities*`, the glob also matching a set Synchro flattened (E-04, D215); English
Length is unchecked).

| Quantity | Policy | Why |
|---|---|---|
| volume | reported if present, else geometry, but only from a **closed** mesh (watertight, or closed with T-junctions). If both exist and differ by more than 1%, the reported value is still used and a warning is logged; beyond `contradictionWarnPct` (resolution settings, default 10%) a `contradiction` question asks per class and type whether to use the geometry; while unanswered the geometry is used when the stated value is outside 0.5–2× a closed mesh's (D73). **Unit errors** (D71): a stated volume, area or length within 2% of 10^±3 or 10^±6 times a closed mesh's value (area: a clear plate's mean side; length: the oriented box) is an exporter unit error: the geometry is used, the question recommends it, the element records `unit_scale` and its lines carry a note | Reported values are join-aware; geometry double counts at junctions (Duplex party wall stub: geometry +42%). Tessellated exports leave T-junctions; their volume is exact. S09 states every slab volume ×1000 |
| thickness | material layer set total, else reported, else smallest extent of the **oriented** bounding box (of the largest body). A stated thickness more than `contradictionWarnPct` (and 5 mm) away from the geometry's (volume / mean side area, clear plates only) raises a `contradiction` question. A horizontal plate's stated quantity (`Qto_*.Width`, not its layer set) gives way to the geometry while unanswered (D72) | World-axis extents gave a rotated bridge wall a thickness of 10.39 m. Duplex party wall: layers 0.55 m, geometry 0.46-0.50 m |
| wall area | the mean of its two measured faces (openings cut by the parser) when its mesh is a clear plate standing up whose oriented box is at most 1.5x its thickness thick; else net volume / thickness (curved or bent walls, open meshes, no sides); else reported area. Volume / thickness is the cross-check: more than 10% off raises the thickness `contradiction` | Revit's Area disagreed with Volume on 7 Duplex walls; volume / thickness understated walls whose body is not a full prism: Duplex party walls 71.67 vs faces 78.83 m2, S07 partitions -11 to -16 % (A-09) |
| other areas | reported, else net volume / thickness (but never from a reported volume the geometry contradicts: then the mean side area of a clear plate), else for an open surface model (road markings) the one-sided mesh area. A net area larger than the gross one of the same set is impossible and skipped. A reported area more than 10% from a clear plate's mean side area (plus its openings for a `Gross*` source) raises an area `contradiction`; outside 0.5–2× the geometry is used while unanswered (D72). A `Gross*` source kept is the gross area and the net area is it less the hosted openings (review E-02, D213) | S09: the area of a slab whose stated volume is ×1000 came out ×1000 (QS-001). Revit 2021 IFC4 writes the whole surface as `NetArea`: every S07/S08 slab ×2.2–2.5 (QS-003) |
| gross area / volume | net + the openings hosted by the element (a stated `Gross*` area kept as it is, E-02) | Gives rules both starting points |
| length | reported (a Revit member's Cut Length before its analytical Length, A-17), else the oriented box: columns and piles along the most vertical axis, other linear elements the longest extent, others the longest horizontal extent | World axes measured rotated girders 12% short and gave columns a plan width |
| vertical face area | footings: the faces standing up less the part against another solid (parse `verticalFaces`; in a federation also another model's taken closed solids, recomputed from the mesh sidecar, E-03), else 2 x (length + width) x height. Columns and beams: the faces standing up less the part against a **concrete or masonry** element (cast against it; a timber joist or steel beam fixed later leaves the face formed), else the oriented box's two plan extents x 2 x its vertical extent (D-02) | Formwork to footings was 2 x length x height: S04 ring footing 3.72 vs 15.15 m2, strip ends omitted (A-10); concrete frames had no formwork (D-02) |
| soffit area | beams: the faces looking down less the part on a concrete or masonry element (parse `downFaces`), else the box's plan extents | Formwork to a beam's soffit (D-02) |
| roof without layers | an IfcRoof with its own closed body and no layer set: area = the true area of the faces looking up (parse `upFaces`), footprint = their plan projection, thickness = volume / area | S09's main roof (closed Brep, plain material) had no area at all (CAS-018, A-15) |
| perimeter | reported, else for a closed slab-like prism P = (S - 2V/t) / t (includes opening edges) | Slab edge formwork had no perimeter outside Revit |
| perimeter outer / openings | `perimeter_openings` = 2 x (width + height) of each opening through the element (plan size; recesses left out), `perimeter_outer` = perimeter less that; a reported `Perimeter` (exporter-dependent) is taken as the total, noted; a perimeter not longer than its openings' edges is taken as the outer edge | The edge formwork choices "outer edge" and "outer edge and the edges of openings" both used the total, so the second counted the openings twice (A-13) |
| aggregates | an element without its own body (IfcRoof made of slabs, IfcElementAssembly) takes the sum of its parts' adopted volumes (only if every part with a body has one) and of its planar parts' areas, nested assemblies bottom up | The certification roof had no geometry of its own |
| class | IFC2x3 generic distribution occurrences take the class their type names (IfcFlowSegment + IfcDuctSegmentType -> IfcDuctSegment); `ifc_class_raw` keeps the original | IFC2x3 has no IfcDuctSegment; rules and IFC4 files use the specific class |
| family | nearest class listed in `families.ts`, walking the schema's supertypes (IfcAirTerminal -> IfcFlowTerminal) | |
| discipline | "mep" for distribution elements, else the model's guess | MEP items in an architecture or infrastructure file were never counted |
| height | door/window OverallHeight, else reported, else vertical extent | |
| faces | walls, slabs, coverings, plates: from geometry (parse `sides`, `contacts`): per side, one face per room lying on it (the room's contact area; openings shared in proportion; a contact from a 2nd-level space boundary is the room's net face, its gross that over the side's net share, D-42b) plus the part no room covers. What embedded columns and beams take on a face (`embeddedFaces`) is off that face and off the room contact it lies in, never off the other face (D-42b; the element's own area is unchanged, an `embedded` deduction from a face skips them) (a sliver under 5 % is spread over the room faces, so a side's faces add up to the side, A-11). Each face names its outermost material layer (`layer_material`): IFC stacks the layer set from the reference line along its usage direction, so the first layer is on the face looking against it (placement axes and `DirectionSense`; unknown: the last layer is put on side a, noted). Walls: sides a / b; slabs: top / bottom. Without geometry: each side = main area | `side_a`, `side_b`, `larger`, `smaller`, `mean`, `both` use the real wall sides; slab `top` / `bottom` stay the adopted main area (a slab mesh's top includes the area under walls) |
| rooms (IfcSpace) | measured elements of family `space`: floor, ceiling and wall area, perimeter, height from `Qto_SpaceBaseQuantities`, else the room solid; net wall area = wall area less the openings in bounding elements near the room; skirting = perimeter less door widths; room type from the dictionary (`space_name`) | Revit's room `Area` is not used: it follows a Revit setting and was ~9% above the room solids on the Duplex (whose solids match Revit's own volumes) |
| layers | one per material layer: area = main net area, volume = area x thickness, material resolved to a term | |
| embedded | a planar element sharing solid volume with a linear one (column through a slab, beam in a wall; parse `intersections`, or across models in federation): `embedded[]` with the shared volume and volume / thickness as area. A room shares volume with the columns standing in it (parse: room solid x column solid): area = volume / room height. Elements the modeller cut out share nothing. Each one in a host whose faces are its measured sides lists the faces it shows on (`faces`, D-42b: already off them) | `embedded` deductions; Duplex: beams through six exterior walls |
| openings | door / window by filling; `recess` when the IFC marks it (RECESS, or ObjectType "Recess"), else void. Recesses stay out of gross / net areas (an area derived from volume adds the recess volume back) and out of room openings | `recesses` deductions |
| steel mass per metre | `data/sections.json` (D-03): the kg/m the designation states (W310X60 -> 60, W12X26 -> 26 lb/ft, 200UB25.4, UB 305x165x40), else the IFC profile's own dimensions (I, channel, tee, angle, C, hollow, solid) x the metal's density, else the dimensions a hollow section's or angle's name states (CHS 88.9x5.0, SHS 100x100x5, L127X127X9.5; corners approximated). No section table is bundled (rule 8): IPE 200 or 200PFC without dimensions fall back to volume x density, and the line's note says why | Geometry was 3.5-4.7% over Revit on Duplex beams; S08's 200UB25.4 members were volume x density (145.4 vs 149.0 kg on one beam) |
| main material | thickest non-air layer, resolved to a term | |
| status | Revit phasing (Phase Created / Demolished), else the IFC `Status` of the common property set (NEW, EXISTING, DEMOLISH, TEMPORARY), else new | Rule-set `scope` (renovation), `demolition` items |
| building (after federation) | `building_measures`: the IFC building's `Qto_BuildingBaseQuantities`, else derived from all elements (a storey's floor area: the external walls' outline where they close it 1 m above the storey's level, else the union of its floor slabs' outlines, external slabs left out, never a sum, E-06; the gross volume: the walls' outline per height band, the storey's slab outline in a band the walls leave open, D-05 and E-06; only the building, G-104: a slab whose dictionary term, from its type name or else its family name, is `building_pad`, `pile` or `pile_cap` is no floor, nor a slab of an IfcRoof; walls the dictionary names `wall.foundation` or `wall.retaining` enclose nothing; a curtain wall without a body of its own encloses by its parts; a storey whose spaces are all `space.roof_void` has no floor area and the void no net floor area; storey heights, room areas and volumes, element solid extents) | `building.*` in formulas; `BoqResult.building` |
| family_name | from the Revit "Family:Type:Id" extractor | Lets rules split windows by family |

Every adopted value records its provenance (`reported`, `geometry`, `derived`, `user`), and the
measure stage logs one detail line per element explaining the choice.

### 3b. Federation (`federation.py`)

`get_boq` takes one ParsedModel or a list `[{id, parsed, meshes?, discipline?, scope?}]`; one model is a
federation of one (D43, D44). Each model is measured on its own (cached parse,
model id and discipline on every element), then `combine()` builds one element set before rules:

| Step | What happens |
|---|---|
| storeys | levels within `storeyTolerance` across models are one level; an architecture model's name wins, else the most common; a name used at two levels is a warning |
| coordinates | each model against the models before it (`alignment.py`, review D-52): the elements both contain under one GlobalId (placement origins, else box centres; half within 5 cm: they agree; else a turn about the vertical from the placement x axes, kept only when it moves an element by more than 5 cm, and a shift, the median; at least 3 and half of them must fit it), else both models' `IfcMapConversion` (same CRS and scale). A transform is asked as `alignment:{a}\|{b}` (model keys sorted) with the measurement in its params; answered `align`, the later model's boxes, meshes, opening and room boxes (and the axes rooms are found along) are moved into the earlier one's frame for every step below, never the model or its quantities (D18); a model that agrees with an aligned one follows it. Models whose boxes still do not overlap at all: a `federation_coordinates` warning. Grids are not read |
| same GlobalId | kept once: the copy with a measurable body, then the copy of the discipline that owns the object judged on every copy (a wall one copy calls load-bearing concrete is structure's), then the one its own model owns, then the first (D86). Copies that differ in class, type, material, or thickness / volume / area / length beyond `contradictionWarnPct` raise `duplicate_conflict:{guid}` with every copy's values (blocking beyond `contradictionBlockPct`); an aggregate compares names only, its parts are compared on their own. Parts of a dropped copy are measured on their own (the structural roof's girders under the architectural roof's GlobalId) |
| ownership | taken if the model's discipline owns it (`presets/settings/federation.json`: `owns` selectors, or `rest`) or `scope.include` selects it; `scope.exclude` always drops it. Not owned: left to the owning model if it has an element of the same IFC class that overlaps it by `duplicateOverlap`, else taken here with a `federation_hole` warning (none for a part of an aggregate its own model owns: a curtain wall's mullions, a stair's stringers). A discipline not in the settings owns everything |
| overlaps | taken elements of one IFC class from different models that overlap: one `overlap` question per model pair and class, id `overlap:{a}\|{b}:{IfcClass}` with model keys = discipline (or discipline/file name). Answer: the model to keep, or `both`. Unanswered: both kept, `federation_overlap` warning, and the question blocks unless `overlapBlocking` is false (D87) |
| aggregates | an aggregate whose parts were left to another model, excluded or dropped loses them, and its rolled-up volume and area are summed again from the parts kept; with no part left it is left to the other models |
| fillings | a door or window whose host is not taken (left to the structural model, or never hosted) fills the unfilled opening of another model's taken element whose box holds it (half of the smaller box); the opening becomes a door / window opening. No opening in its place: `federation_unhosted` warning |
| rooms | rooms of one model lying on walls and slabs of another (same contact test as parse): those elements get faces with the room; every room's `bounded_by`, openings, net wall area and skirting are recomputed from the elements actually taken. Needs meshes |
| embedded | columns and beams of one model sharing solid volume with walls and slabs of another become `embedded` there (with `model`); embedded elements not taken are removed. Needs meshes |

"Overlap" is the share of the smaller solid inside the other, from the meshes when both models have
the sidecar and both solids are closed (crossing diagonal braces are not duplicates), else the share
of the smaller bounding box. The log says how many pairs each test decided.

The result lists every model in `BoqResult.models` (taken, left to others, duplicates, excluded,
taken without owner); trace elements carry their model id. The selector evaluator is shared with
the rules (`rules.select`). Settings are passed in by the caller; the engine never loads presets.

### 4-6. Rules (`rules.py`)

`flatten(target, library)` resolves an `extends` chain: params merge by name, items / derived /
manual override by id, `remove` drops ids; the chain is recorded (`meta.chain` on the
snapshot). `integrity(rules)` reports problems independent of any model (e.g. a derived rule
whose source item was removed). `referenced_fields` lists which element fields the rules and
maps read (used to decide which unknown names matter).

`RuleEngine.run_items()`:

1. Applies `unmatched` decisions: elements answered "exclude" are excluded; elements assigned
   a rule id are forced into that rule.
2. Pass 1: every rule's selector against every element.
3. Pass 2, per enabled rule: skip excluded elements; skip **aggregate parts** whose parent is
   measured by an enabled rule (it takes the parent, `partFilter` included, and gets a value
   for it) unless the rule says `parts: "include"`; apply `partFilter`; add forced elements;
   record `claims`. A parent that rules take but cannot measure (a roof with no body and no
   planar parts) is measured **through its parts** instead of becoming a flagged line that
   hides them; the log says so and coverage counts it as covered. An aggregate whose parts are
   all measured or excluded is covered too.
4. For each element, `parts_of` applies the breakdown (element, layer, face, material, child),
   then `add_part` evaluates the `QuantitySpec`, handles missing values (`onMissing`: flag,
   skip, ask -> `missing_data` question, `{default}`; a numeric decision for
   `missing:{rule}:{guid}` supplies the value), applies `factor`, element `minimum`, unit
   conversion from SI, element rounding, computes line keys and bands, and appends to the line
   with a trace entry and a log detail.
5. Elements matched by a disabled rule are counted as excluded. Two or more rules claiming the
   same claim name on elements raise one `double_claim` question per claim and set of rules
   (before any line is made); the answer names the rule that keeps them, or "both".
6. After the lines (and a person's line edits), an element in the item lines of two or more rules
   measuring it in the same family (count, length, area, volume, mass, from the line unit), where a
   pair of those rules does not both declare `claims`, gives one non-blocking `double_count` warning
   per family and set of rules (BR-13, D88): rules that both declare claims say what each measures;
   derived and manual lines and excluded lines are not counted.

A line that has a quantity but needs a look gets `toConfirm` (A-05): `{measured, elements}` when some of its
elements had no value, `questions` when an element's quantity rests on an open `contradiction` (measure marks
such elements `contradictions`; an aggregate measured from its parts inherits its parts'). A derived line
follows its source lines; a person's quantity edit confirms a line. `stats.flaggedLines` counts these lines
with the lines without a quantity; the sheet shows them "To confirm" and the Excel in yellow with the reason.

Each trace element names the **decisions** that decided how it was measured (A-06): the `contradiction`
answers measure applied (`MeasuredElement.decisions`) and a `missing_data` value, with `by` / `at` when the job
input's `Decision` carries `decidedBy` / `decidedAt` (Java sends the author's name and the time).
`stats.decisionsApplied` counts every decision the run used (`answeredQuestionIds`) plus the edited lines.

`finalize_lines()` flags lines where no element had a value, applies line minimum and line
rounding, records the most common value of mixable fields (material, element_type, storey,
ifc_class, is_external...) for classification and notes which are mixed, and sets the line's
location (one storey, or the list).

`run_derived()`: for each enabled derived rule and each source line of its `from` items, either
per **line** (`src.qty`, `src.<field>`, `keys`) or per **element** (`src.<measured field>`),
filtered by `where`, evaluates `quantity`, applies `factor` and `onMissing`. Grouping:
`lineKey` absent = one derived line per source line; present = group by those fields; `[]` = a
single line. Derived lines remember their `sourceLine` (used by `fromSource` codes).

`run_manual()`: one line per enabled manual item; no quantity = flagged line ("quantity to be
entered"); amounts recorded in notes.

`describe_spec` writes the human-readable formula shown in traces, e.g.
`IF thickness >= p.masonry_volume_from THEN volume (gross) - openings[all] ELSE area (main, gross) - openings[all]`.

## The expression language (`expr.py`)

One small, safe language used by rules (`formula`, `when.if`, `where`, `partFilter`,
`lineKey` expressions, template placeholders), dictionaries (`when`) and classification maps
(`where`). Parsed to an AST once (cached), evaluated by a tree walker. No `eval`.

```
literals     12  0.5  "text"  true  false  null
operators    + - * /  ( )  = != > >= < <=  AND OR NOT
functions    IF(c,a,b) MIN(a,..) MAX(a,..) ROUND(x,step) CEIL(x,step) FLOOR(x,step)
             ABS(x) SQRT(x) PI() COALESCE(a,..) UNDER(term,"root") CONTAINS(text,"x") LOWER(x)
             LABEL(x)  readable words from an identifier: LABEL("IfcPipeSegment") = "Pipe segment"
             LINE("line key") LINES("rule id"[, "unit"])  other lines' quantities: only in a manual
             line's formula (review D-37); null everywhere else
variables    net_area, thickness, src.length, p.opening_threshold, keys.type_name,
             props["Pset_WallCommon.FireRating"]
aggregates   SUM | COUNT | AVG | MIN | MAX over a list, optional WHERE per item:
             SUM(openings.area WHERE area > p.min_opening)
             COUNT(openings WHERE kind = "door")
             SUM(src.layers.area WHERE UNDER(material, "board.plasterboard"))
collections  openings, layers, faces, children (and src.* versions in derived rules)
```

Semantics: unknown variables are `null`; arithmetic with `null` gives `null`; comparisons with
`null` are false except `= null` / `!= null`; AND / OR treat `null` as false. Inside `WHERE`,
the item's fields shadow the outer context (`area` is the opening's area) while `p.x` still
reaches parameters. `explain()` returns the expression with values substituted
(`2 * src.length * src.height` -> `2 * 17.383 * 0.3 = 10.43`); that text is what users see in
traces and the log.

To add a function: add it to `default_functions()` in `expr.py`, document it in the `Expr`
comment in `packages/types/src/rules.ts` and here, add a case to `engine/tests/test_expr.py`.

### Plausibility warnings (`plausibility.py`)

After the rules, the pipeline checks what an element is and how big it is (A-07). These are `implausible`
warnings: they never change a number and never block. Per element type: an `IfcSlab` thicker than its plan width
(a pile exported as a slab) or than `plausibility.maxSlabThickness` (1.5 m), and a slab whose name or type has one
of `plausibility.slabNameWords` as a whole word (default: pile, pad, cap in several languages). Both look only
at slabs a planar item rule measures (`Engine.measured_as("planar")`, by the rule's declared `family`; a rule that
declares none counts): a Revit pad the terrain item takes is not priced as a slab, so it raises neither (G-050). Per line: a line of
floor slabs with more m² than footprint × storeys. Per storey: floor slabs over `storeySlabAreaFactor` (3) × the
footprint. The settings are the resolution settings' `plausibility` block. In any model (A-08), a door or window
that fills no opening and is not part of an aggregate raises `unhosted_opening`, naming the nearest wall by
bounding box: no wall is reduced by it (federation's `federation_unhosted` covers a host left to another model).

## Questions and decisions

| Kind | Raised by | Id | Blocking | Answer type | Effect of the answer |
|---|---|---|---|---|---|
| `unknown_name` | pipeline (names nobody resolved) | `name:{field}:{raw}` | only if `unresolved = "ask"` and the field is referenced by the rules or maps (read from their parsed expressions, selector and band fields, lookups, breakdowns and description templates; labels, ids and string literals do not count, A-26), and `askFor` allows it | term (filtered by category); `candidates` (up to 3 fitting terms, `names.TermIndex`); `unspecified` = "Not relevant". A name the global seed resolves to `unspecified` (a placeholder) is still asked, never blocking, `suggestion: "unspecified"` (C-16). A name a global-seed entry matches below confidence 1 (the seed's `rx-metal-member`: a beam's, column's or member's material that says only "metal") is used meanwhile and asked, never blocking, `suggestion` = that term, `params.general` (E-05). A name none of whose elements feeds an item rule's line measured by more than a count (unmatched elements such as S03's proxies, counted ones such as S07's furniture) is asked without blocking, `params.unmeasured` (E-13; an answer still acts, DEC-32). `build_up` (global seed 0.6.0) answers a name that is a composite of several layers (S10's `IFC_dakplaat_geisoleerd_Rc=4,00`): the element is measured whole, its own layers keep their materials | becomes a decision-layer dictionary entry; the name resolves on every later run |
| `missing_data` | rules, `onMissing: "ask"` | `missing:{ruleId}:{guid}`, one per rule and element: a breakdown's parts share it (`occurrences` counts them, A-25) | yes | number (in the line unit) | value used for that element (each of its parts without a value), marked user-supplied |
| `unmatched` | pipeline coverage | `unmatched:{ifc_class}:{type_name}` | no | rule id or `exclude` | elements forced into that rule, or excluded |
| `unclassified` | classify, `onUnmapped: "ask"` | `unclassified:{system}:{lineKey}` | no | code from that list | code applied with source `decision` |
| `classification_conflict` | classify, `onConflict: "ask"` | `classconflict:{system}:{lineKey}` | no | code | the code applied with source `decision` (D-04; unanswered, the first rule wins) |
| `double_claim` | rules, two or more rules claim the same thing (`claims`) on elements | `double_claim:{claim}:{rule ids sorted, \|-joined}` | no | choice: a rule id, or `both` | only that rule measures those elements; `both` keeps all (unanswered: all kept, `double_claim` warning) |
| `contradiction` | measure, reported volume, area (clear plates) or stated thickness vs geometry beyond `contradictionWarnPct` (default 10%); a stated volume, area or length that is a unit error (D71) | `contradiction:{volume\|thickness\|area\|length}:{ifc_class}:{type_name}` | when an element differs by more than `contradictionBlockPct` (default 50%), unless it is a unit error (D73) | choice: `reported` or `geometry`; `suggestion` (and the recommended option) is what is used unanswered: the geometry for a unit error, an implausible area (outside 0.5–2×) or a horizontal plate's stated thickness quantity (D72), a volume or thickness outside 0.5–2× (D73), else the stated value | the geometry's value is adopted (provenance `geometry`) for those elements, or the stated one confirmed. A contradiction no project decision answers takes the firm's `contradictionPreferences` (resolution settings: by question id, else quantity and class, else quantity; review E-18): applied like an answer, named on the trace with `source: "settings"`, logged `log.decision.preference_applied`, and listed again as `question.settings_answered` (never blocking, `settingsAnswer` = the firm's answer, review E-46): a project's answer replaces it; a run that applied that answer no longer asks it, and the API lists it from the decision's stored question as the project's (`question.settings_for_project`, no `settingsAnswer`, the same id and params; `Decisions.forProject`, G-105) |
| `contradiction` (IsExternal, D-04) | measure, a wall whose dictionary type says external (`wall.external`) or internal (`wall.internal`, `wall.partition`, `wall.lining`) while its `Pset_WallCommon.IsExternal` says the other | `contradiction:external:IfcWall:{type_name}`, code `question.contradiction_external` | no | choice: `name` (suggested: the type decides, as the shipped maps do) or `property` | codes only (rule 6): classify reads the answer through the element's `code_contradictions`: `name` makes IsExternal follow the type, `property` lets IsExternal decide (the type read as a plain `wall`); no line is `toConfirm` |
| `contradiction` (material, D-04) | measure, an element (not a part of an aggregate) whose type name resolves as a material whose root (concrete, timber, metal…) none of its own materials share | `contradiction:material:{ifc_class}:{type_name}`, code `question.contradiction_material` | no | choice: `layers` (suggested: its own material) or `name` | `name`: the type name's material is the element's material (rules select on it); the lines it feeds are `toConfirm` while open |
| `overlap` | federation, same IFC class from two models in one place | `overlap:{model a}\|{model b}:{ifc_class}` | yes, unless the federation settings' `overlapBlocking` is false (D87) | choice: a model key, or `both` | elements of the other model dropped |
| `duplicate_conflict` | federation, copies of one GlobalId in several models that differ in class, type, material, or thickness / volume / area / length beyond `contradictionWarnPct` (D86) | `duplicate_conflict:{guid}` | when a quantity differs by more than `contradictionBlockPct` | choice: a model key (the copy to measure); `suggestion` = the copy used unanswered (the owning discipline's) | that model's copy is measured; the trace names the decision |
| `alignment` | federation, two models that disagree on coordinates: shared GlobalIds or map conversions give a shift (and a turn about the vertical when it is clearly needed); params: `reference`, `model`, `method`, `dx`/`dy`/`dz` (m), `rotation` (°), `pairs`, `agree`, `residual`, `examples` (D194), `affected` (the elements taken or left to their owner's model differently once aligned; they are the question's `guids`, so `affectedLines` lists the lines that change, BUG-037) | `alignment:{model a}\|{model b}` (keys sorted; not the offset, so an answer holds for the next version) | yes, unless `overlapBlocking` is false | choice: `align` (recommended) or `keep`; `suggestion` = `keep` (compared as modelled) | `align`: the model is compared in the other's frame (overlaps, ownership, openings, rooms, embedded): no element's own quantity changes, but an element the other model owns and has in its place is then taken once, so lines can change |
| `orphan_override` | overrides, a line edit whose line is not in this run; it names the line as the sheet did (`params.description`: the edit's description, else its `descriptionAtEdit`, else the key; QA BUG-076) | `orphan:{lineKey}` | no | choice: `dismiss` | the edit is dropped (BR-09) |
| `stale_override` | overrides, a quantity edit whose engine quantity moved more than 0.5 % from `engineQuantityAtEdit` (review D-36); the line's `overridden.stale` | `stale_override:{lineKey}:{engine quantity now}` | no | choice: `keep` | the edit stays; asked again only when the engine value moves again (BR-09) |

A result never holds two questions with one id (the pipeline merges a repeat into the first, BR-04; the API's
`run_questions` key would refuse it, and a result it refuses fails as `result_invalid`, not retried).
Ids are built from content so the same situation produces the same id on every run and every
new model version; that is what lets stored decisions re-apply (D19). A decision with
`answer: null` dismisses a question. Status is `needs_input` only while a blocking question is
open (D20).

## Calculation log (`log.py`)

`CalcLog` collects ordered entries `{seq, stage, level, message, ruleId?, lineKey?, guid?, data?}`.
Levels: `info` (one per step or line), `detail` (one per element or name), `warning`.
Stages: parse, names, measure, match, quantity, derived, manual, classify, decision, summary.
Write messages for a user checking a number, not as a debug dump: say what was chosen and why,
with the numbers. The UI filters by stage, line and text; Excel gets a Log sheet.

## Excel export (`export_xlsx.py`)

| Sheet | Content |
|---|---|
| Cover | (when project, BoQ, version label or watermark are given) project, bill, version, status (WORKING for the working version), model, grouping, who saved it and when, locale, number format, the "Made with boqlet" watermark |
| BoQ | Priced-bill layout grouped by the first classification: Ref, Description, Unit, Qty, Rate (yellow input), Amount (formula), subtotals per group and a total, all live formulas. Flagged lines highlighted. |
| Excluded lines | (when any) lines excluded by an edit, with the reason |
| Calculation | Every line with its formula, parameters and each element's contribution |
| Lines | Flat table of all lines with codes in every system (for filters and pivots) |
| Log | The calculation log |
| Questions | Open questions, warnings, verification checks |
| Inputs | Model, rule set chain and parameter values, dictionaries, classifications, decisions |

With a BoQ id the BoQ sheet also carries a hidden line-key column, so an edited workbook can be
imported back (`sheets/boq_import.py`, job `import_boq_edits`, F12). CI's `workbooks` job (review B-11) opens
the run, saved-version and change-report workbooks in LibreOffice headless and compares the
recalculated amounts and subtotals with the engine's (`tests/test_export_libreoffice.py`, marker
`libreoffice`). Opening them in Excel is still by hand ([known limitations](../product/known-limitations.md)).

## Other export formats (`export_formats.py`)

`FORMATS` maps `exportRun.format` to a renderer: `xlsx` (above), `csv`, `pdf`, `dimsheet` and `ifc`
(`export_ifc_cost.py`). Each reads `layout()`, the BoQ sheet's rows as data, so sections, positions, shown units and
subtotals are the workbook's (review D-40, D-41).

The **PDF** (ReportLab, landscape A4) has the pages of the workbook of its profile (review E-22): a Cover page with
the Cover sheet's rows (`cover_details`), the bill, and the Calculation pages (`calculation_rows`, the Calculation
sheet's rows) where the workbook has that sheet (`has_cover`, `has_calculation`: issue with `calculation`, working
always, a public share only with line detail). Every page but the Cover has a header (firm, client, project, BoQ,
version, date, grouping) and "page n of m"; the Calculation pages repeat its column titles. Text is set in **Noto
Sans** regular and bold (`ifc_boq/data/fonts`, unhinted TTF from the notofonts `NotoSans-v2.015` release, SIL Open
Font License 1.1 in `OFL.txt` beside them; package data, so the worker image has them), embedded as a subset:
Latin, Greek and Cyrillic print as text; CJK, Arabic, Hebrew, Indic and other scripts have no glyphs in it
([known limitations](../product/known-limitations.md)). `tests/test_export_formats.py` reads the PDF's text back
through each font's ToUnicode table.

## Command line (`cli.py`)

```bash
npm run boq -- model.ifc [more.ifc ...] [--disciplines architecture structure ...] \
   [--rules as-modelled] [--dict global-seed acme-company] \
   [--class acme-cost-codes demo-trades] [--decisions answers.json] \
   [--out boq.xlsx] [--json result.json] [--save-parsed parsed.json] [--quiet]
```

Accepts one or more IFC files, or `parsed.json` files saved earlier (much faster; `meshes.npz`
beside them). Several files are federated into one BoQ; `--disciplines` gives each file's
discipline in order. Preset arguments take ids or paths; the defaults are `as-modelled`,
`global-seed` and `acme-cost-codes` (`presets.DEFAULTS`). Prints the BoQ table and a summary;
exits with code 2 when the result needs input.

`npm run corpus -- <folder> [--rules id] [--out dir] [--no-overlaps]` (`corpus.py`) runs every
IFC under a folder, validates both outputs against the schemas and prints one row per file
(measured, unmatched, excluded, flagged, blocking questions, parse checks). With `--out` it
keeps parsed.json, result.json and summary.json per file to compare runs after an engine change.

## Tests (`engine/tests`)

| File | Covers |
|---|---|
| `test_expr.py` | Values of many expressions (operators, null semantics, functions, aggregates with WHERE, an opening-deduction formula), `explain()` substitution, proof that Python `eval` is never reachable |
| `test_presets.py` | Schemas exist; every preset loads and validates; every rule set flattens with a clean integrity check; maps only emit codes that exist; dictionary entries point to defined terms |
| `test_names.py` | 26 messy multilingual names (`messy_names.json`) resolve to the right terms, including "CT" meaning different things on coverings and slabs and staying unknown on walls; the decision layer wins over dictionaries; extractors |
| `test_certification_samples.py` | buildingSMART samples and a hand-written IFC: unit scaling (mm the kernel misses, inch), one scene giving the same numbers in IFC2x3 / IFC4 / IFC4.3, walls agree with `Qto_WallBaseQuantities`, roof from its slabs, parent measured through its parts, T-junction volumes trusted and real holes rejected, rotated wall / sloped beam / rotated slab perimeter / two-body wall from the oriented box, IFC2x3 MEP class from type, discipline guess, marker objects excluded, library-style material names, type-level classification |
| `test_duplex.py` | Acceptance: as-modelled reproduces the hand-made BoQ (`HAND_BOQ`, counts); every line explained; every line coded; party wall internal by dictionary type; slot change changes numbers (demo-tweaked); custom rules and classification (demo-custom + demo-trades); unmatched decision assigns a rule; other presets run; unknown material blocks until answered; contract tests for BoqResult and ParsedModel |
| `test_federation.py`, `test_federation_links.py` | Several models in one run: ownership, scopes, same GlobalId, overlap questions and answers; doors to another model's openings, rooms to walls, columns through slabs, contradiction and double-claim questions |
| `test_federation_alignment.py` | Review D-52: a copy 10 m off (shared GlobalIds) is asked and, answered `align`, gives the single-model BoQ; `keep` is today's behaviour; map conversions align meshes, openings, rooms and embedded elements of a model moved 10 m or turned a quarter; the estimate (turn, shift, no evidence, small turns left out) and the views |
| `test_faces_rooms.py` | Wall sides, faces per room, rooms with net wall area and skirting |
| `test_measurement_defaults.py` | Review WP-A3: walls by their faces (notched, prismatic, curved and open fallbacks), footings' vertical faces (pad, ring, strip against its neighbours), paint per face by the opening rule, reveals once per face, slab perimeters outer and openings |
| `test_scope_recess_building.py` | Model scopes, recess deductions, derived `building.*` values |
| `test_overrides.py` | Line edits applied to a run; `orphan_override`; `stale_override` (review D-36) |
| `test_diff.py` | Change report on the Duplex revision; 40k lines in under 5 s |
| `test_item_texts.py`, `test_preset_templates.py` | Item texts on codes (P14); preset Excel templates round trip (P24) |
| `test_codelist_import.py` | Code lists from spreadsheets |
| `test_mesh_repair.py`, `test_model_summary.py` | numpy mesh repair; the model summary the worker writes |
| `test_worker.py`, `test_worker_logging.py` | The HTTP worker on the Duplex; unsafe storage keys refused; worker JSON logs |
| `test_signed_storage.py` | Review D-50: parse, run and export through signed URLs only (a local stand-in for S3; the HTTP worker's child process, its own process and a queue worker's child) on a worker without storage credentials; a key outside the URLs refused (`storage_denied`); the storage rpcs; retries and URL checks |
| `test_invariants.py` | Review B-01: the result invariants on broken results fed by hand, and on the Duplex |
| `test_properties.py` | Review B-02: Hypothesis properties (a few seconds): any text as a literal reads back, FLOOR / CEIL / ROUND bracket the value on the step, null arithmetic and ordering, printed numbers read back, layer / material / face / child parts add up to the element |
| `test_adversarial.py` | Review B-02: the malformed-file corpus `fixtures/adversarial/` (made by `make.py`): not STEP, empty, binary, cut short and fragment files give their parse error code; odd property sets and elements without geometry give the lines in `expected.json` |

`conftest.py` parses the Duplex once per session (about 5 s) and turns the result invariants strict
(`IFC_BOQ_STRICT_INVARIANTS=1`, review B-01): every `get_boq` in a test raises on a violation
(`test_invariants.py` feeds broken results); so does `tests/regression/tools/compare-baseline` for its engine layer (G-034), so a
violation is that run's error there, never a log line a `--capture` could keep. `npm run test:engine` runs them
all; how they fit the other suites: [docs/testing/README.md](../testing/README.md).

## Measured on the Duplex (2.4 MB, 218 elements)

| Step | Time / result |
|---|---|
| First parse (geometry, verification) | about 5 s, then cached by file hash |
| Each run (names, measure, rules, classify, log) | under 0.2 s |
| Output (as modelled + ACME codes) | 41 lines (3 flagged manual items); 150 of 218 elements measured, 7 covered by their parent (roof slab, stair flights), 61 furniture items excluded because the furniture rule is disabled by a slot; 0 unmatched; about 620 log entries |

Performance targets for larger models and what was measured: [quality targets](overview.md#quality-targets).

## Building floor areas against hand outlines (review E-06, G-029, G-104)

The derived `building` values (D217, D302) checked against outlines read by hand from the models: floor slab profiles
and wall points from their STEP entities (`tests/regression/tools/hand_outlines.py [--filled] <sample> <ids>`, no engine
code, no geometry kernel) and wall coordinates. **Tolerance: 0.5 % of the hand value per storey** (the outlines are
the same polygons; the engine's come from the tessellated top faces). The Duplex: 156.64 m2 per storey, the walls'
outline, ≈ 157 m2 by hand (E-06). `verify-quantities` checks the totals (its `building` rows, G-104).

| Sample, storey | Hand outline (m2) | Engine (m2) | Within 0.5 % | Why not |
|---|---|---|---|---|
| S09 Ground Floor | 85.60: the outer faces of the three external walls (#1229, #1752, #2327) and the curtain wall's members on the west and south-west (x −7.750 … 6.410, y −1.261 / −1.391 … 4.699) | 85.18: the walls' and the curtain wall's parts' outline (G-104) | yes (−0.49 %) | — (the curtain wall has no body of its own; its parts close the outline) |
| S09 Roof (2.5 m) | none: the floor of the roof void (#78145 under the space "Roof", 2.5–3.5 m) | none | yes | — (the seed names the space `space.roof_void`: no floor area, not in `net_floor_area`) |
| S07 Level 1 Living Rm. (−0.55 m) | 92.22 (#62956 ∪ #63942) | 92.22 | yes | — |
| S07 Level 1 (0 m) | 144.37 (#3442 ∪ #43794, the house's floors) | 214.45 | no (+49 %) | The storey's slabs include #64549, "Floor:Insitu Concrete 225mm" (70.08 m2), a lower terrace 0.6 m below the level, outside the house; it is an ordinary floor slab in the model (not external, no site name) and the walls do not close Level 1, so it counts. A firm names the type (a dictionary entry to `building_pad`) or flags it IsExternal |
| S07 Level 2 (3 m) | 127.47: the outer outline of the walls #3665, #36662, #36910, #63748, #19028 (their IfcPolygonalFaceSet points, `--filled`; they touch at their corners). Its floor slabs #20630 ∪ #63864 cover 109.49 inside them | 127.47 | yes | — (the landscape retaining walls are left out of the outline) |
| S07 Ceiling (2.7 m) | none (a reference level: a stair landing and a roof's slab) | none | yes | — (a slab of an IfcRoof is no floor) |
| S07 Foundation (−0.8 m) | none (pile caps and piles) | none | yes | — (pile caps and piles exported as IfcSlab: their family names resolve to `pile` / `pile_cap`) |

So S07's gross floor area is 434.14 m2 by the engine and 364.06 m2 by hand (Level 1, Living Rm., Level 2; the
difference is the terrace slab), its footprint (the largest storey) 214.45 against 144.37, and S09's gross floor area
85.18 against 85.60 (one storey). Footprint is the largest storey's area: on a
split-level ground floor (S07's Level 1 and Living Rm.) that is one of the two levels, not their union (236.46).

## Extending: where things go

| You want to | Change |
|---|---|
| Support a new authoring tool's quantity set | `data/quantity_sources.json` (data, not code) |
| Fix an exporter quirk (bad geometry, odd property) | `parse.py` (repair or check) or `measure.py` (adoption), plus a test with a fixture file |
| Add a measured field | `measured.ts` + `MeasuredField`, `npm run codegen`, compute it in `measure.py` |
| Add a quantity kind, surface, deduction mode or breakdown | `rules.ts`, codegen, `rules.py` (`quantity`, `surface_values`, `deductions`, `parts_of`), `describe_spec`, [rules and libraries](rules-and-libraries.md) |
| Add a question kind | `engine.ts` `QuestionKind`, raise it with a deterministic id and a message `code`, apply its decision, add the answer control in `apps/app/src/features/questions/answer-control.tsx` and the message to the app's `engine` catalogue (F15) |
| Add a job type or a quick call | `worker.py` (`JOB_TYPES`) or `rpc.py` (`OPERATIONS`), the contract in [jobs and worker](jobs-and-worker.md), and the Java caller |
| Add an export format | a new module beside `export_xlsx.py` taking `BoqResult` |
| Change which number is trusted | `measure.py` only. Never in a rule set. |

Never special-case a preset id in Python. If a rule set cannot express something, extend the
rule type.
