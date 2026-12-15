# Known limitations

What the product can't do yet, what is known to be approximate, and what is known to be missing in
the tests. This is the one place for "not built" and "differs": the feature pages
([features-boq.md](features-boq.md), [features-accounts-and-admin.md](features-accounts-and-admin.md),
[library-and-setup.md](library-and-setup.md), [plans-and-limits.md](plans-and-limits.md),
[pricing-module.md](pricing-module.md)) describe what is built and link here.
What to do next: [roadmap.md](roadmap.md). What was done: [../changelog.md](../changelog.md).

**Keep this page current** (project rule): when you fix a limitation, delete or shrink its row and
add a line to the changelog. When you notice a new limitation while working, add it here before you
finish, even if nobody asked.

## Engine

| Area | Limitation | Consequence | Where to fix |
|---|---|---|---|
| Worker cancellation | A parse runs in a process of its own that a cancel terminates (review D-45; the queue worker always did); other job types (run, preview, diff, export) are cancelled at their checkpoints | A run cancelled during a long rule pass finishes that pass first | `engine/ifc_boq/worker.py` (EN-009) |
| Validation | Quantities checked only for the Duplex (hand-made BoQ) and the buildingSMART samples; no professional BoQ to compare with; the NBU federations were checked by inspection | Accuracy on real projects unknown: **the biggest open question** | Reference projects with IFC + professional BoQ ([roadmap.md](roadmap.md)) |
| Test coverage | 309 files from 30 tools run without engine errors ([corpus catalogue](../testing/ifc-corpus-catalogue.md)); missing: IFC4.3 from real tools, Bonsai / FreeCAD, Revit 2022+, Archicad 24+, files over 60 MB, ifcXML. Federation run only on two Revit 2011 architecture + structure pairs; no MEP model federated | Other tools and big files will surface new quirks | Corpus (`npm run corpus`, [../testing/engine-validation.md](../testing/engine-validation.md)) |
| Multi-language names | Language seeds exist for Dutch, German, French and Serbian (review D-06, D147), beside the English global seed; a project gets its locale's seed, other projects add one in the BoQ setup. Other languages (Norwegian `tegl`, `gipsplate` in DURAARK: a few in the global seed) and names that are no vocabulary (S10's `IFC_dakkapel_zijwang`, S07's `Juice`, `CL_W1`) still ask. An org can opt in to proposals from bSDD and from a name suggester the operator configures (review D-06b, D-07), once the platform admin allows each source (review E-29, D210): only offered, never applied. A bSDD class proposes a term only when its name (or its IFC entity) is literally one of the term's names, so many names get no bSDD proposal | A name the seeds don't know is a question; on the review's Dutch sample 14 of 111 names still block | More language seeds by pilot demand; bSDD's API terms checked and a suggester service set up before enabling them on the pilot |
| AI name suggestions | A provider-agnostic name suggester the operator runs (`BOQLET_NAME_SUGGESTER_URL`) proposes terms on request, with a confidence and a reason, behind an org opt-in (review D-07). No suggester ships with boqlet; the dictionary type's `resolution.ai` thresholds (auto-accept) stay unused: nothing is applied without a click | Unknown names stay questions until someone picks an answer | A reference suggester service (e.g. on a hosted model) when the owner chooses a provider and the data-protection review is done |
| Infrastructure location | Elements in an IFC4.3 IfcFacilityPart (bridge, road, railway, marine part) are located by it (review D-43): the Storey column, filter and grouping show the part; IFC2x3 / IFC4 infrastructure has no parts to read | An IFC4 bridge exported as a building is grouped by its storeys | `storey`-like field for the nearest spatial container |
| Terrain and planting | As modelled counts IfcGeographicElement (nr) unless "Terrain and planting by area" is on (review D-43): then its plan area (the surface looking up, projected); no volume (cut and fill). A Revit building pad (an IfcSlab of Revit family `Pad`) is a floor slab until the switch is on, then terrain by its plan area (G-013, D295); a pad from another tool, or under a localised Revit family name, stays a slab (with A-07's "the name says 'pad'" warning) unless a firm's patch names its family in the three items | A grass area is "1 nr" and a site pad a floor slab until the switch is on | Site-works rule set: area / volume by predefined type or material |
| IFC2x3 / IFC4 infrastructure | Exported as proxies and IfcBuilding | Only counted as unknown objects | Dictionary or rules on ObjectType ("sleeper", "rail"); nothing to do in the engine |
| Lines the reader changes | A line the reader leaves out fails the version (`corrupt_file`): damaged by bytes that are not text (BUG-062, BUG-121), or text that is not in the model read from the file (a class the schema doesn't have, a line the reader stops at, a name two lines share: BUG-131, D323). Not checked: a line that is read with fewer values than its class has (IfcOpenShell keeps the instance and writes the rest to its log) | Such an instance is in the model with empty attributes; what is measured from them is flagged as any missing value is, but nothing names the line | `parse.py`: read IfcOpenShell's log after opening and name such lines as a check on the model |
| Copies of the "Unknown objects" rule from before class selectors took subtypes | A company or project rule set that holds its own full copy of As modelled's "Unknown objects" rule from before 7 Dec 2026 (BUG-038) names `["IfcBuildingElementProxy", "IfcBuiltElement"]`, which now reads as every built element (QA BUG-127, D316). Nothing rewrites stored rule sets: published versions don't change, and the data can't say which reading its author meant | With "Count unknown objects" on, such a rule set also counts every wall, slab and door as an unclassified object (a `double_count` warning only where the other rule counts too). With it off (the default) nothing changes | The firm edits the rule and publishes: "Exactly these kinds, not their subtypes" under the rule's kinds of element in the Library's editor (`"exact": true` on the class selector; the same box is on a class condition, in a rule and in a model's scope), or drops `IfcBuiltElement`. An operator finds the versions with `SELECT p.layer, o.slug AS org, p.slug AS rule_set, v.number, v.status, v.id = p.latest_published_version_id AS latest, v.id FROM preset_versions v JOIN presets p ON p.id = v.preset_id LEFT JOIN orgs o ON o.id = p.org_id WHERE p.kind = 'rule_set' AND jsonb_path_exists(v.doc, '$.** ? (exists(@.ifcClass)) ? (!(exists(@.exact ? (@ == true)))) ? (@.ifcClass[*] == "IfcBuiltElement" \|\| @.ifcClass[*] == "IfcBuildingElement" \|\| @.ifcClass[*] == "IfcElement" \|\| @.ifcClass[*] == "IfcProduct")') ORDER BY 1, 2, 3, 4;` (read-only; a row with `latest` true is what new BoQs take) |
| Footing formwork | `vertical_face_area` (A-10) leaves out the faces standing against another footing, wall, slab, column, pile or beam of the same model, whatever its material (the parser does not resolve materials), sampled on a 0.2 m lattice (a contact narrower than that is approximate); in a federation a footing against another model's taken element loses that face too (E-03, from both models' meshes; without the mesh sidecar it is not detected); a parse from before A-10 falls back to 2 x (length + width) x height | Formwork may be slightly short where a footing abuts a non-concrete solid, or slightly long against another model's structure | `geometry.vertical_faces`; contact across models in `federation.py` |
| Building gross volume and floor area | The envelope (D-05) needs external walls (IsExternal or a `wall.external` type) and the mesh sidecar; a height band the walls leave open takes the floor slab outline of the storey it is in (E-06), and only without either the slab method stays. A storey's floor area is the walls' outline where they close it (to their outer faces), else the union of its floor slabs' outlines (screeds and finish slabs counted once, external slabs such as terraces left out). Only the building counts (G-104, D302): slabs the dictionary names `building_pad`, `pile` or `pile_cap` (by their type name, else their Revit family name), a roof's slabs, walls named `wall.foundation` or `wall.retaining`, and storeys of roof voids (`space.roof_void`) are left out; a curtain wall without its own body encloses by its parts. Which names those are is the global seed's entries (English Revit names and a few other languages); a firm adds its own. The roof space above the walls of a pitched roof is not counted; a storey whose walls are open and whose slabs are missing has no floor area; a footprint is the largest storey's, so a split-level ground floor gives one of its levels | `building.*` benchmarks are approximate where the walls are open, and wrong where an ordinary floor slab outside the building has no name or flag that says so: against hand outlines ([engine.md](../architecture/engine.md#building-floor-areas-against-hand-outlines-review-e-06-g-029-g-104)) S09's gross floor area is 85.18 m2 for 85.60 and S07's 434 m2 for 364 (a lower terrace slab, "Floor:Insitu Concrete 225mm", counted on Level 1); a landscape wall with an unknown type name (S07's `CL_W1`, asked) counts until it is answered | A roof-space volume; a slab outside the walls' outline at another storey left out |
| Concrete frames | Concrete columns and beams (D-02) are chosen by their resolved material (`UNDER(material, "concrete")`): a column without a material, or one the dictionary does not resolve, stays an "other member" by length (S02); concrete `IfcMember`s too. Their formwork leaves out faces against concrete or masonry elements of the same model only (another model's slab or wall is not seen); the soffit of a beam is every face looking down, so a downstand's step counts | A frame modelled without materials is billed by length; formwork may be slightly long where a beam meets another model's structure | Material questions for frame members; contacts across models in `federation.py` |
| Wall finishes | Paint to plasterboard (A-11) is measured per face from the face's outermost layer; when a wall's layer-set direction or placement cannot be read and its first and last layers differ, the last layer is put on side a (noted on the element); a finish inside the build-up (a layer that is not outermost) is not a face finish. An element of one material (no layer set) carries it on both faces. As an item, paint does not follow an edited wall line, and the room-faces choice of the old `paint_walls_formula` slot is gone (room finishes are the `room-*` items); a firm's saved patch that set that slot still runs, its value ignored. Reveals (A-12, `finish_add_reveals`) are added at half the opening's depth on each finished face: the frame position is not read, so a frame flush with one face is not modelled; room finishes (`room-walls`, a formula) do not add reveals | Paint may sit on the wrong face of an oddly exported wall (the area differs only where the faces differ) | `measure.face_layers`; a reveal / finish slot per room type |
| Wall area | A wall is measured by its faces (mean of both sides, openings cut) only when its mesh is a closed, clear plate standing up whose oriented box is at most 1.5x its thickness thick (A-09); curved or bent walls, open meshes and walls without measured sides keep net volume / thickness, which understates a body that is not a full prism. Layer volumes (and material groups, A-24) stay layer area x layer thickness, so on a notched wall they add up to more than its volume; beyond 2 % the log says so (`log.quantity.parts_volume`) | Curved walls with a notch or partial body are understated; a layer breakdown in m3 of a notched wall is slightly over its volume | `measure.py` (faces of curved walls by curvature, not by normal); layer volumes as a share of the element's volume |
| Faces and rooms | Built: real wall sides, faces per room from geometric contact (0.1 m), rooms measured with net wall area and skirting, also across federated models (needs the mesh sidecar). Openings are placed on the faces they cut (review D-42): a niche (an opening body reaching one face, or none) is a recess, found from the geometry. A column, beam or member showing through a face of a wall or slab comes off that face only, and off the room face it lies in (D-42b). A model's physical 2nd-level space boundaries (polygonal) are its rooms' faces (D-42b). Limits: on a side, the openings are shared over its rooms in proportion; across federated models an embedded element does not reduce the faces (only the `embedded` deduction); a 2nd-level boundary with curved edges is not read (the room keeps its mesh contact, logged); without 2nd-level boundaries, rooms bounded at wall centre lines by a tool are missed by the 0.1 m tolerance; slab top / bottom keep the main area | | Cross-model per-face intersection; curved boundary edges |
| Roofs without layers | A roof body without a layer set (A-15) is its faces looking up (normal z > 0.05): an upstand's or parapet's top and any step in the roof count too, and a roof whose parse predates A-15 stays an empty flagged line until the model is uploaded again | Roof area slightly over on roofs with upstands; old parses unchanged | Re-parse on upgrade, or the up faces split by the roof's main planes |
| Slab concrete | In-situ concrete (A-14) is chosen by the layers' dictionary terms: a concrete layer the dictionary does not resolve is not counted (it raises a name question), and a layer named like concrete but resolved otherwise is not either; a multi-layer slab's layers are area x layer thickness, so a thickened edge or a drop panel is missed (a single-layer slab keeps its volume) | Concrete understated where layer names are unknown or the build-up is not prismatic | Layer volumes from the mesh (A-24 owns breakdown volumes) |
| Slab perimeters | `perimeter_openings` (A-13) is each opening's plan box, 2 x (width + height): a round or slanted opening's edge is overstated (a 1 m round hole counts 4 m, not 3.14 m); an opening reaching the slab's outer edge (a notch) is counted as a hole; a reported `Perimeter` is assumed to include the opening edges, so for an exporter that reports the outer edge only, the outer edge is understated by the openings' edges. A firm's saved patch with the old formula `(perimeter + SUM(openings.perimeter)) * thickness` keeps counting the openings twice | Edge formwork off by the difference on slabs with round openings or notches | Opening outline from the mesh (parse), or a per-exporter note in the quantity sources |
| Footprint / developed area | Only where measured; developed falls back to net area | Sloped roofs and stairs approximated | `measure.py` |
| Deductions | `embedded` works (from solid intersections, also across models) but only where parse's overlap check ran (on by default; the corpus runs had it off), only linear elements in planar ones, and columns (IfcColumn only) in rooms. Recesses only when the IFC marks them (RECESS, ObjectType "Recess"); a void shallower than its host is not detected as a recess | A footing through a slab is not "embedded"; unmarked niches count as through-openings | Recess detection from geometry (depth < host thickness, no filling) if exporters do not mark them |
| Embedded area | Area taken out of a face = shared volume / host thickness, which assumes the element passes through the whole thickness | A downstand beam half inside a slab deducts half its width from the slab face | Per-face intersection (clip the element's section on each face) if a rulebook needs it |
| Plausibility | `implausible` warnings (A-07) cover slabs only (thicker than wide or than 1.5 m, named like piles, pads or caps), floor-slab lines above footprint × storeys and storeys above 3 × the footprint; the name words are a short multilingual list a firm extends in the resolution settings; no "treat as IfcPile / IfcFooting" action (the rule language has no reclassification rule) | A pile cap exported as a slab is still priced as a slab until someone acts on the warning | A reclassification answer (`unmatched`-style) and checks for other classes (walls thicker than long, columns longer than the storey) |
| Measure entries in a line's detail | A line's detail lists the first 200 measure entries of its elements; the Log tab has the rest | A line of thousands of elements shows only part of its measure log beside it | Page the entries in the line detail |
| Contradiction thresholds | Asking (10%) and blocking (50%) are resolution settings (`contradictionWarnPct`, `contradictionBlockPct`, D73); the 5 mm thickness floor, the 0.5–2× plausibility band and the 2% unit-error band are constants in `measure.py`. Geometric thickness and area come from clear plates only (volume / mean side area); other shapes are not cross-checked. The pilot's system resolution preset (seeded once by V5) has no explicit thresholds and takes the defaults | Revit stud walls with joins raise several optional questions per project (NBU: 2-7); a difference above 50% now blocks | Review with a QS which differences matter |
| Steel | Nominal kg/m (D-03) from the designation when it states the mass (W, UB/UC/WB/WC, UK-style depth x width x mass), else from the IFC profile's dimensions, else from a hollow section's or angle's dimensions in its name (corner and root radii approximated, about 1-3 %); no section table is bundled, so IPE, HE and channels named without a mass and modelled as free-form outlines (most Revit exports) fall back to volume x density; a section of an unresolved material or a generic "metal" without a density is not computed; a member whose material says only "metal" is asked which metal (never blocking, review E-05) and stays "other members" until answered | IPE/HE/PFC mass from the body's volume, usually within a few % but the joins are counted | A firm-supplied section table in a preset |
| ArchiCAD quantity names | ArchiCAD writes its quantity names in its UI language; the German ones that match the IFC quantities and the geometry are read (review D-44: Netto-Volumen, Dicke, Wanddicke, Länge der Wand in der Achse); of the English ones Net Volume and Volume are read, also from a set Synchro flattened (`ArchiCADQuantities[IfcElementQuantity/...]`, review E-04 on S10); English Area (the plan area) is not a source, Length is unverified, and a flattened set's lengths (in mm, their unit lost) are not read; other languages not listed. S10's flattened `BaseQuantities[...]` set is not read (N-103) | An ArchiCAD export without BaseQuantities in another language falls back to geometry | Add names to `quantity_sources.json` as exports are checked |
| Questions | Contradictions cover volume, thickness, (on clear plates) area, a wall's IsExternal against its dictionary type, and a type name's material against the element's own (D-04: the material is compared by its root, concrete / timber / metal…, and only where the type name resolves as a material; parts of an aggregate are not asked). Not covered: IsExternal on slabs (N-146; doors and windows against their wall since E-11); overlaps inside one file stay parse checks | A door flagged external in an internal wall is coded as the map says | More contradiction kinds in `measure.py` |
| Federation | Built (`federation.py`, `alignment.py`): ownership, scope, same-GlobalId merge (copies that disagree are asked, `duplicate_conflict`, D86; an aggregate's copies compare names only, and lines fed by an open one are not marked to confirm), storeys, overlap questions, aggregates re-summed, fillings / rooms / embedded linked across models. Models that disagree on coordinates are measured from the elements both contain under one GlobalId, else from both models' map conversions, and asked (`alignment`, D194); answered, they are compared aligned (never moved). **Grids are not read**, so models with no shared GlobalId and no map conversion on both are compared as modelled (a `federation_coordinates` warning when they don't meet at all); the turn is about the vertical only, no scale; the viewer shows the models as modelled | Models offset without a shared object or georeferencing are not aligned; in 3D an aligned pair still shows apart | Read `IfcGrid` axes in the parser as a third evidence; the viewer applies the answered transform |
| Federation details | A door is matched to another model's opening by boxes (half of the smaller); if the other model's wall has no opening, only a warning (the wall stays uncut, its area not reduced). Ownership defaults are a first guess: on the NBU sets the structure models also hold roofs, stairs, ramps and some slabs the architecture model does not, reported as `federation_hole` warnings | Possible wrong area on uncut walls; ownership warnings a user must read | Review the default ownership table with real project teams |
| Large models | Each job is one synchronous pass; all meshes of every model are held in memory during a federated run; nothing over ~200 MB tried. **A medium model parses in 9 minutes, not 5** (NFR target): the NBU Medical Clinic MEP model (207 MB, 16,012 elements); the geometry kernel alone (ifcopenshell building solids from 4.7 million faceted triangles) takes 7 min on 12 cores, so 5 min cannot be reached without changing the kernel. Left to try: another geometry library or kernel settings; a faster JSON-schema check of the parsed model (about 2 min single-core). **Memory** (review B-22, 2026-11-27): the peak is the geometry kernel's, inside a shape (S07: 1,577 MB with 12 kernel threads, 1,293 MB with 4, 1,196 MB with 2), while the meshes the parser keeps are about 90 MB; streaming them out would not lower it. A parse past `BOQLET_PARSE_MEMORY_MB` now fails as `too_complex` instead of being killed, but a single shape that spikes past the container limit between two checks is still killed. The pilot's worker has two CPUs, so there it takes far longer | Slow first parse of big models | `parse.py`, `geometry.py`; spatial index; load meshes per need |
| Item library / client templates | Item texts on classification codes (P14), Excel edits import and a client's BoQ workbook imported as a code list (item numbers, texts, units; D-38, D179) are built; the two example code lists (`acme-cost-codes`, `demo-trades`) carry illustrative item texts that wrap the line's description (review C-23); no GAEB; measured quantities are not put into a client's own items (an item library, [roadmap](roadmap.md)) | | New input or rule-set extension |
| Export | Excel, CSV, PDF, dimension sheet, IFC4 cost schedule (review D-40, D-41) | | GAEB, ÖNORM A 2063 (not at launch, D207) |
| Renovation and design options | Renovation: as-modelled's `renovation_scope` / `measure_demolition` (rule-set `scope`, `scope: "out"` items); status read from Revit phasing, ArchiCAD's renovation status (review D-44, `data/status_sources.json`) or IFC `Status`; Allplan's and other tools' not mapped (no sample). Design options: no sample carries them; a model's scope (D-34) leaves an option out with a selector on its property | | Map more phase properties as they are met; design options: presets + selectors |
| Units | Imperial output by conversion after measuring (review D-09, D156); no imperial presets or descriptions. Line units come from one registry (D93); a unit outside it (a firm's own label such as "pcs") is refused by the preset check, and the app's own unit tables are not yet read from it (B-15) | | Presets; B-15 |
| Rounding of derived lines | Uses the rule's rounding or the defaults | Fine; noted for QS review | |

## Product (app, Java backend, worker)

**Ease of use** (P72, [ease-of-use plan](ease-of-use-plan.md))
- **Rename for every BoQ** (DEC-415): offered only when the line's text comes from its BoQ item's line text, its
  elements share one type name and that name is in the line key; after **Merge them into one line** the merged lines
  can't be renamed that way again. The new meaning sits under the element kind's meaning only where the
  dictionaries define one (the global seed has none for doors); its name rule is limited to the item's element kind
  only when the item selects a plain IFC class. No browser spec drives the dialog.
- **Readable editors** (DEC-417): line texts and item texts show a part the editor doesn't recognise as a "formula"
  pill; "skip when empty" is offered for text values only (the engine joins text to text, not to a number in mm).
  Two meanings with the same words and category still show their ids in a picker to tell them apart.
- **Not done from the plan:** "Your answers" keeps the rule set's own section order (walls, openings and slabs are not
  moved first); the kind pickers show no element counts from the preview model (the preview has no counts per kind);
  the element-kind chips under "Only when" list every kind, not the model's own first; the large sheet (over 20 000
  lines) has no "Edit the quantity" in the line detail.
- **Readable check problems** (DEC-420): a draft checked before them shows the engine's English until its next save;
  `schema`, `formula_syntax`, `rule_set_unreadable`, `ids_unreadable` and `item_text_syntax` still carry the
  engine's own detail; problems about map rules, setup steps and the "built on" chain have no link; a refused
  publish (`409 draft_has_problems`) lists the English messages.
- **Questions**: settings questions (`settings_*`) keep the engine's text as their lead; a double-count question's
  options are matched to its rules by position.
- **First-run guide** (DEC-419): tips stay out of automated browsers unless a spec turns them on
  (`localStorage["boqlet.guideTips"] = "on"`), so no browser spec checks them yet; the checklist's "Make a line read
  your way" ticks on a rename or a published item list, not on other line edits.

**Sample projects** (P70, [sample-projects.md](sample-projects.md))
- **KIT's permission is informal**: the three KIT models ship on ifcwiki.org's "for unrestricted use"; a written
  confirmation that this covers a commercial product hasn't been asked for yet (DEC-410). Unlisting one is a line in
  `samples/catalogue.json`.
- **The credit is shown in the app only**: in the import dialog and on the sample project's overview, not in its
  exports or share links.
- **Fetching needs the source online**: a sample whose source is down fails after five tries and says so; the person
  archives the project (projects can't be deleted) and imports again later. A file cached once (`system/samples/`) no longer needs the source.
- **No MEP sample**: the clinic's MEP models aren't offered (DEC-409).

**Accounts and billing**
- **A deleted account's name in copies made before the deletion** (review D-48): views resolve people from
  `users` and show "Deleted user", and saved versions' frozen line edits and the setup starter are rewritten, but
  copies without the person's id keep the old name: the decision authors in the traces of runs made before the
  deletion (a new run shows "Deleted user"), notification texts other people already received, workbooks and
  exports already written, and names inside audit events' `data`. The name "Deleted user" is the API's and isn't
  translated.
- **Org data export** (review D-48): one export at a time per org and per API instance; the zip is written to the
  instance's temporary disk first (as large as the org's models); no notification when it is ready (the settings
  page shows it); runs' line indexes, diffs, share links and the org's notification history are not in it; the zip
  is kept 7 days.
- **Public sign-up has basic bot protection only** (P57): a hidden field, a minimum fill time of
  3 s measured by the server from a signed form token (review D-12) and throttling (20 sign-up or
  reset requests per address and 3 per email in 15 minutes). A human check (Turnstile or Friendly
  Captcha, P73) is built but off until the operator sets `BOQLET_HUMAN_CHECK` and its keys; while the provider
  can't be reached, sign-up and the contact form let requests through under 3 per hour per address and audit it. Sign-up is off until the platform admin opens it (Settings in the
  console).
- **Help is a short in-app guide and a support email** (review D-11): `/help` (with Getting started, How a line is
  made and the Library, DEC-419), `/help/how-to` (eight recipes) and `/help/measuring`
  in English (the guide follows the UI locale once there are more), contextual links on Questions and
  Billing, and the support address the platform admin sets (until it is set, pages say to ask the boqlet
  team). No in-app chat, ticketing or searchable help centre.
- **The legal texts are drafts no lawyer has reviewed** (P73): terms, privacy notice, DPA, subprocessors, trust and
  imprint (`apps/app/content/legal`) fill the operator's details from `BOQLET_LEGAL_*`; a missing one shows
  `[name not set]`. They state EU hosting, hourly off-host encrypted backups and restore tests, which are not true on
  the pilot yet (backups are not installed), so the site shows them only with `BOQLET_LEGAL_TEXTS=live`; until then
  the legal pages say the text is being prepared. The DPA is in English and German only; the translations say the English text prevails. Acceptance
  is recorded only once a platform admin publishes a version (Settings in the console, "Insert the default text";
  review D-10); until then sign-up records version 0 and the console warns before sign-up is opened. Accounts made before D-10 have no recorded acceptance;
  they are asked once version 1 is published.
- **Plan prices are charged only once Paddle is configured** (P73): until `BOQLET_BILLING_PROVIDER=paddle` and its
  `BOQLET_PADDLE_*` values are set, billing stays manual (below). The site and the billing page show list prices in
  one currency; Paddle's per-country prices change only what is charged. A change of a plan's
  terms is a version applied now, at renewal or never (review D-18); "at renewal" needs a billing
  period end, which only the payment provider sets, so with manual billing it waits like "never" until
  the admin moves the org. Name, description and visibility changes reach every org at once. An older
  image (rollback) reads the current version's terms for every org while it runs.
- `ownedOrgsPerUser` (Free: one owned org per person, P57) counts orgs on one plan; an org override
  can't lift it (it is checked against the plan, review D-14).
- **The pilot measures are approximations from metadata** (review D-23): "medium project" is not told
  apart (every project counts); a new model version's "next saved version" is the next one in its
  project, whatever it was saved for; the share of lines counts every finished run in the period
  (reruns too); the setup-wizard time is a person check, not measured.
- **Admin revenue is the configured prices, not money received** (review D-21): the overview's revenue
  is the plan prices per month of the orgs on a priced plan (trials apart); payments are in Paddle's dashboard, and an
  org given a priced plan for free (comped) counts like one billed by hand, since no flag tells them apart.
- **Seats by role are two switches, viewers and approvers** (review D-20): an org admin or library
  editor always uses a seat, a member uses one once any project role isn't free, and the billing and
  members pages show one seat count (no separate count of the members who use none). Turning a switch
  off can leave an org over its seats; nothing is taken away, only new seats are refused.
- **The Paddle adapter is tested against a mock only** (P73): `PaddlePaymentProvider` has not run against Paddle's
  sandbox or live; the CSP origins it allows on `/checkout` are the commonly documented ones, unverified. Paddle's
  state arrives only by webhook (Paddle retries; no sync or reconciliation job); orgs moved from Professional to
  Studio by V65 have no audit rows. Without Paddle the stub stays: "Request this plan" records a request for the
  boqlet team (review D-19), there is no billing portal, and only signed stub webhooks change a subscription.
  Trials and passes end by an hourly job (review D-16), so an org may keep its plan up to an hour past the
  end; trials set before V36 keep their date as a label until the admin sets it again.
- **A downgrade picks the read-only projects by last activity** (review D-17): the most recently active
  stay writable, the others are archived by the plan at once (no grace period); the owner then swaps by
  archiving one and making another writable. They are listed with the active projects, marked, and count
  in the admin console as archived. Over its seats, an org keeps its members; only new seats are refused.
- The session takeover question names the other session's browser and system from its User-Agent
  ("Chrome on Windows"), not a town: there is no IP geolocation (review D-13).
- Ownership moves by "make someone owner" (owner only); there is no separate transfer action.
- **New reserved slugs** (P73: the site's languages, `site`, `pricing`, `blog`, `contact`, `checkout`, `ifc-check`,
  `unsubscribe`): an org that already had one of them would be unreachable; the pilot's orgs were not checked.
- Emails are plain text (no HTML templates), in English, Serbian, German and Croatian (the person's language).
  Getting-started emails (F13) are off until `BOQLET_ONBOARDING_EMAILS=true`, go only to orgs created after V67,
  and track no opens or clicks; some mailbox providers honour the one-click unsubscribe only with DKIM on the
  sending domain. Contact form messages reach the operator in English.
- `syncSubscription` (pulling state from the provider) is not built and F14-AC2 (switching provider needs no
  frontend change) is untested.

**Public site** (P58, P73: `/{lang}` in English, German, Serbian, Croatian, Italian, Spanish and French)
- **The translations are AI-made and not reviewed by native speakers**: the site's pages, the blog, the legal texts
  and the German and Croatian app catalogues. Italian, Spanish and French cover the site only; the app's own
  languages are English, Serbian, German and Croatian.
- Bosnian and Montenegrin browsers land on the Serbian site, while emails for those languages are written in
  Croatian (ijekavian); neither has its own catalogue.
- **Detection by country needs an edge header the pilot doesn't have yet**: Traefik sends no country, so `/`,
  `/pricing`, `/blog`, `/contact`, `/terms` and `/privacy` redirect by the browser's languages until a CDN or a GeoIP
  middleware sets one (`BOQLET_COUNTRY_HEADER`). A `/{lang}` URL is always served as it is.
- A page not written in a language answers in English with its canonical on the English page; the blog index
  below 3 posts of its own fills with English posts marked "(English)". The blog has 9 articles per language; their
  figures come from the corpus run of 2026-10-12.
- The closing action reads public sign-up in the browser (`GET /auth/sign-up`): while it is closed the page offers
  the contact form; a server render and a visit without JavaScript always show the closed wording, and an open
  sign-up shows its wording a moment after load.
- The public IFC readiness check (`/{lang}/ifc-check`) is off until `BOQLET_READINESS_CHECK=true`; one file of at
  most 50 MB, 3 checks per hour per address, deleted after an hour.
- Web analytics run only when `BOQLET_ANALYTICS_*` names a Plausible-compatible script; there is no funnel view
  beyond sign-up attribution (`utm_*`, `ref`) in the admin console.
- A browser whose session ended while it was closed still carries the signed-in hint, so its next
  visit to `/` opens the sign-in page instead of the landing page. That visit clears the hint.
- The Lighthouse mobile performance target (95) is not confirmed: it measured 75–82 under load; measure on a quiet
  machine, and if still short, look at the hero text's render delay (fonts and hydration).
- **The signed-out pages have one fixed light look** (P66): the landing page, sign-in pages, legal texts and share
  links never follow the system's dark mode or the saved theme; an e2e test fails if they differ pixel for pixel.
  Since P67 the app has one look too, and since P68 no poster shapes remain (the project cards show plan drawings).
- The page's facts are copied by hand from the repo: the sample wall line (267.16 m² from 340.575 m²
  less 73.413 m², from the sample model, which the page doesn't name) and "30 authoring tools"
  (`apps/app/messages/en/landing.json`). Change them when the engine or the corpus changes.

- **Email bounces are those refused at send time** (review D-57): the health page counts the emails the SMTP
  server refused for good while boqlet sent them (a 5xx reply, an address that can't be one; not retried).
  A bounce or complaint the receiving server reports later arrives as an email at the `SMTP_FROM` address and is
  not read by boqlet; check that mailbox. Support messages are answered by email (no threads in the console);
  announcements go to everyone signed in, in one language (no targeting by plan, no translation per locale).

**Models, BoQs, sheet, viewer**
- **IDS input checks read part of IDS 1.0** (review D-46): entity, attribute (Name, Description, ObjectType, Tag,
  GlobalId), property and material facets with simple values and restrictions; `classification` and `partOf` are
  named as not checked. The check runs with each BoQ run (it needs the rule set), not on the model page.
- **No GAEB DA XML or ÖNORM A 2063 export** (review D-41; not at launch, D207): GAEB is built when a DACH firm
  needs it for a tender and its terms for a sold product are confirmed, ÖNORM only with a licence
  ([sourcing](../domain/standards-and-licensing.md)); a DACH tender gets the workbook, CSV, PDF or the IFC4 cost
  schedule. The PDF prints Latin, Greek and Cyrillic text (Noto Sans, review E-22); other scripts (Chinese,
  Japanese, Korean, Arabic, Hebrew, Indic, Georgian, ...) still print as boxes, as the font has no glyphs for them; its
  labels ("Bill of Quantities", "Ref", "Subtotal", ...) are in English, as the workbook's. The IFC cost schedule
  carries no rates and no links to the model's elements (they are in other files).
- **A client's BoQ keeps its codes, texts and units, and with "As listed" its order** (review D-38, E-21): a code
  list lists codes in code order (2.9 before 2.10) unless its order is "As listed" (`order: "list"`), which the
  engine's line order, position numbers, the Excel/PDF/CSV sections, the sheet's groups and the server-grouped sheet
  follow; the import still says when the file's order differs, and does not set "As listed" itself. A code's unit
  is edited in the Library's code table; it is shown, not used to measure (the line keeps its rule's unit). A
  description spread over several rows without a code keeps only its first row (the others are counted as skipped).
- **Work not in the models is entered, not measured** (review D-37): manual lines take a number, a formula over
  `building.*` and other lines (`line("key")`, `LINES("rule", "unit")`), a CSV/Excel block ("Import lines") and a
  code's item text and unit as a template. `LINES` sums a rule's lines, not a classification code's (codes are
  given after the lines are measured, and a code may read a quantity); there is no 2D/PDF takeoff (a second tool
  still measures drawings), and an imported block is not linked to its file (importing it again adds the rows
  that changed as new lines, the unchanged ones keep their ids).
- An upload interrupted in another page resumes only when the person chooses the same file again on the
  version page (review E-27); a file under 100 MiB (one PUT) is then sent whole again, and a store whose part
  ETags are not MD5s gets every part again.
- Scope rules are edited per model (the default for new BoQs) and per BoQ (review D-34); the scope dialog
  counts what each rule selects by class in the version (review E-32), with names as the project's dictionaries
  resolve them (not a BoQ's own dictionaries or name answers) and before ownership and the other models decide the
  rest (the next run's model report counts what was left out). The first count on a large model waits for the
  engine to measure it (then cached; a parse that takes longer than the API's 15 s rpc timeout gets no preview). A model can be removed (archived) from its
  page (TF-080); a version no BoQ uses can be removed from its page or the versions table (review C-39,
  D-32); a used one can't be deleted (`409 version_in_use` with what uses it, TF-032) but can be archived
  (E-26), except the model's latest (`409 version_latest`; F03 §8). Comparing two versions compares their input-check counts, not elements (the element diff is
  a BoQ's change report).
- The version page's summary ("3 checks may affect quantities", review C-41) sorts checks by their code
  (`features/models/check-impact.ts`), not by whether this BoQ's rules read the elements: an overlap of
  two objects no rule measures still counts.
- Imperial projects (review D-09, D156) show and export quantities converted from the measured unit, also in the Changes tab, questions' affected lines and the viewer (E-07), and a question's own quantities come converted from the engine (`params.display`, BUG-065; the engine's English fallback text and the calculation log stay in the measured unit); the factors are exact (built from 0.3048 m, 0.0254 m and 0.45359237 kg). Rates and amounts in an imperial workbook are per shown unit. No imperial presets or descriptions: a rule written in m² stays an m² rule.
- The command palette (⌘K, review C-09) searches names of projects, BoQs, models and presets, and (review
  E-31) the lines of each BoQ's current run by description, code or code title and its elements by the start of
  a GlobalId (8 characters or more); not element names (they live in the models' scene index, not the database),
  not earlier runs or saved versions, and a run only once it has been read (opening the BoQ indexes it). An earlier run opens read-only (review D-33) only among the working
  version's runs; a move-only edit of that run shows no edit mark.
- Picking in the palette the line the open sheet's `?line=` already names, after closing its detail, opens
  nothing: the URL does not change (QA BUG-139 made the sheet follow a changed `?line=`).
- The sheet loads every line and groups in the browser up to 20,000 lines; above that it opens
  grouped on the server (by a classification, storey or "measured as"), where every sheet action works by line key
  (review E-30, E-30b: moves, bulk ticks, positions, cell edits, the shared filter); the Changes tab pages such a
  report and the Excel edits import reads only the lines it lists. Still open above 20,000 lines: the IFC class,
  type and "only these lines" filters are named as not applied (the database has no element classes); positions
  and the Edited / Excluded filters are the run's (edits saved since show at the next run); the family and material
  menus are empty (no server listing); a bulk edit of more than 20,000 lines is several requests, not one; the
  paged Changes viewer colours by change only and its element list still loads every changed element; the edits
  import asks a reason per proposal. At 50,000 lines the first rows, a tick, a
  search, a group's lines and the change report's first lines are measured within B-19's 2 s on the review machine
  and gated at that size by the nightly (G-052, G-053, D303; the figures in [the quality targets](../architecture/overview.md)); not yet
  confirmed on GitHub's runner, where the change report's first lines took 1.7-2.3 s at 25,000 (a chain of requests
  that does not grow with the run, DEC-358).
  The viewer parses a model's glTF on the main thread (one long task while a large model loads); its 200k-element
  budget is checked only by the nightly `@perf-viewer` spec (a synthetic model; review D-55). Without a GPU (software
  WebGL: virtual machines, remote desktops, CI's runners) the page stays responsive, but a large model's frames show
  late (about 0.2–0.7 s at 200k elements on the review machine), without anti-aliasing, and without outlines while the
  camera moves (review G-109, DEC-373). The shared filter's
  material is the term a line is keyed by: a line whose rule does not key by material has none, because the scene
  index carries no material per element (review D-54); "changed since" compares with saved versions only (the
  Changes tab compares with earlier runs and other BoQs too).
- Library: publishing an original gives each "Based on it" clone a draft on the new version at once
  (Q58, TF-140), checked but without a list of what both changed; "Rebase on version n" (review D-35b) lists
  those conflicts for a clone whose current document is on an older version. A dictionary draft's own A-43 conflicts are listed and chosen
  entry by entry since review E-36. "Rename everywhere" (review D-35b) does not rewrite
  line edits, answers or decisions keyed by the old id (they stop matching; the dialog says so), only
  lists the classification maps that code by an item id, and for a term reaches the presets of the org
  the caller may edit (a project dictionary's term: that project's presets). An un-archived preset is
  not a default or a favourite again until someone marks it.
- The creation form's preset pickers (review E-36) start from the org's defaults and the seed of the org's
  default language; the language a project's names are in is not detected: the BoQ setup and the name
  questions list the language seeds not chosen, and a person adds one. "Move working BoQs to version n"
  skips versions in review rather than withdraw them.
- The public share page is a grouped table with search only (no filters); below 768 px only the quantity cell
  wraps and the padding narrows (DEC-71).
- Share links to a version that is not saved, made before approval (or "Share only saved versions")
  was switched on, keep working and can still be edited; nothing revokes them (review A-46, D105).
- Setup wizard is simpler than F16: step 2's item texts are shown as the preview fills them but
  edited only in the Library, and its codes come from a list imported there (no import in the
  wizard). "Start separately" copies the drafts, so
  on a plan with one company preset per kind (Free) it is refused with the limit dialog. Reading an old BoQ
  workbook to suggest the code list, item texts and step-1 answers is not built (Q23, [roadmap](roadmap.md)).
- "Library changes need approval" (review D-27): a dictionary draft submitted for approval that a promotion or an
  accepted proposal changes (its entries are added to the open draft) goes back to an unsubmitted draft, and its
  submitter is not told; they submit it again. The approver sees the draft and its note, not a diff against the
  latest version (the Versions tab compares). The setup wizard's "Publish all" is refused while the setting is on
  (`library_approval_required`); submit each preset from the Library instead.
- The firm's answer to a question that is not a name (a contradiction, a missing value) is offered in every
  project that is asked it ("Use the firm's answer", review D-24, DEC-208). A firm can also make a contradiction
  answer standing in its resolution settings (`contradictionPreferences`, review E-18, by question id or by
  quantity and class): it is applied where the project has not answered, named on the line as the firm's settings
  (How it is calculated links to the question, review G-012), and the question is not asked. Such preferences are edited in the resolution editor's JSON (no form) and accepting a
  proposal does not write one (roadmap, N-149); the Questions tab lists the questions they answered under "Answered by
  your firm's resolution settings", where a project's own answer replaces the firm's (review E-46; from the next run
  it is listed with the project's answered questions, G-105). A firm's answer is
  replaced by accepting another proposal; there is no "withdraw". Other projects' answers count only active,
  non-sample projects.
- The org's preset policy (review D-29) checks new choices only: BoQs and project defaults chosen before it keep
  their presets (marked "not allowed for new choices" in the Setup tab), and nothing lists them for the owner to
  move. A new project's automatic defaults (the global seed dictionary, "As modelled" when no rule set is a default)
  are not checked. The list names presets, not versions; a project-only preset is "the firm's own" but can't be listed.
- The team view (review D-30) is read when the page opens (no live update) and has no workload figures (BoQs or
  hours per person) or age thresholds; "not regenerated" means the working version uses an older model version, not
  that the inputs changed since the last run.
- Teams (review D-31) staff a project when they are added: a later change to a team doesn't follow into the projects
  it staffed (D177); the project's members list says which team added someone ("Added via", review E-38). No
  custom roles.

**Browser console**
- **Safari logs "Fetch API cannot load …?_rsc=… due to access control checks" when a page is left** (QA BUG-105):
  the framework's link prefetches (Next.js fetches each visible navigation link's `?_rsc=` payload) are cancelled
  by a reload or a typed URL, and WebKit reports a cancelled fetch as a page error; Chromium and Firefox stay
  silent. The requests are the framework's, not the app's, so the app can't catch them; turning the prefetch off
  would slow every navigation. Nothing is lost: the next page loads its own data. To drop when a Next.js release
  catches it.
- **A signed-out visit to an app URL logs one 401** (QA BUG-053, P62): `GET /sessions/current` answers "nobody"
  with 401, which browsers log as a failed request, before the visitor is sent to sign-in; the same once for a
  browser whose signed-in hint outlived its session, and a 409 on sign-in when the account is open elsewhere (the
  takeover question). The public pages no longer ask without a hint. Removing the rest needs the API to answer
  those questions with a 2xx.

**i18n**
- The Log tab renders every engine log code from the catalogue (review D-08, E-15): measured values come as
  structured inputs, written in the reader's language and the firm's number format, and an element's note in
  the line detail is a code (`noteCode`). Still English: a rule-set problem (the `rule_set` warning and
  `log.match.rule_set_problem`), the parse and measure notes the engine passes as text (`log.measure.room`,
  `.aggregate`, `.formwork_faces`, `.building`), a count element's calculation and the Log tab of runs made
  before E-15; the answer options of engine questions, line notes and the Excel workbook's own text.
  In an export, a line's edit note and the Calculation's steps take the firm's decimal mark (QA BUG-080); an
  element's own explanation there (a formula's values, "source quantity edited to …") and the workbook's Log
  sheet keep the decimal point, as the run wrote them.
- **Four UI languages: English, Serbian (Latin script), German and Croatian** (review D-08, P73). The Serbian,
  German and Croatian catalogues were machine-assisted and need a native review ([the Serbian glossary](../development/design.md));
  dictionary terms, rule descriptions and code titles are data and stay as written. Emails exist in the same four
  languages (Bosnian and Montenegrin read Croatian) and follow the recipient's UI language (an invitation: the
  invitee's, else the inviter's). More languages are a catalogue folder each, by pilot demand.

**Security**
- User regexes run on RE2 (D97): `\b`, `\w` and `\d` know only A-Z and 0-9, so a pattern for a
  word in a non-Latin script uses `\pL`; Latin-script names are also tried without accents and match as
  before. An extractor's or entry's `flags` field is deprecated and ignored (case follows `caseSensitive`;
  an extractor ignores case); the editor no longer offers it, and stored dictionaries with it still load (E-23).
- The Content-Security-Policy (D101) is report-only in a production build until the pilot has run
  one deploy without `csp.violation` lines and the operator sets `WEB_CSP=enforce`
  (`docs/operations/pilot.md`); styles may be inline (`style-src 'unsafe-inline'`). The `private-headers`
  Traefik middleware the pilot's routes name is defined outside this repo.
- **Engine workers (P54 Q47, TF-045; review D-50, D191):** the engine containers hold no storage key; each job
  and storage rpc reaches only its own objects through signed URLs (`docs/architecture/security.md`). On the
  pilot the key comes off the engines once the operator installs the new Compose file
  (`docs/operations/pilot.md` "Worker storage access"); until then they still have it, though new images use
  only the URLs. The HTTP worker's shared secret (`BOQLET_WORKER_TOKEN`) still turns on only once the operator
  has set `WORKER_TOKEN`. A compromised worker can still use the URLs of the jobs it is given until they
  expire (the job's limit + 15 minutes; a queued job's up to an hour more).
- Two-step sign-in is an authenticator app (TOTP) with recovery codes (review D-47): no WebAuthn or passkeys yet; the
  local stack and the Java suite run with the platform-admin requirement off (`BOQLET_PLATFORM_ADMIN_MFA=false`).
- Not built (TF-048): SAML (enterprise sign-in is OpenID Connect, review D-51). `auth_throttled` (sign-in, set-password) answers without
  `Retry-After`, and the 429 codes differ (`rate_limited` elsewhere) (TF-047).
- Enterprise sign-in and provisioning (review D-51, D192, D193), what it doesn't do yet (D-51b): one OIDC connection per org
  (no multi-tenant "common" issuers, no on-premise provider on a private address: the API refuses internal hosts); a name or
  address change at the provider doesn't follow to the account (SSO writes the name once, at account creation; SCIM
  refuses an address change with `400 mutability`); SCIM has no bulk, sorting, ETags or filters beyond `eq` on
  `userName`/`externalId`/`displayName`, no `groups` on a User, and no rate limit per token; a team made by SCIM starts
  with the project role `viewer`; "Require SSO" locks a domain out if its provider breaks until an owner outside the
  domain or the operator turns it off ([pilot.md](../operations/pilot.md)); the URL guard resolves the host before the
  call and the HTTP client resolves it again (DNS rebinding between the two isn't prevented); no browser spec drives a
  real provider (the Java test does, with an in-process one).

**Operations** ([../operations/pilot.md](../operations/pilot.md))
- **No staging environment** (P51, D204): the pilot at booqlet.com is the only deployed environment and
  every green push to `main` deploys to it; risky changes are tried on the local native stack and in CI
  first. Revisit when a firm outside the invited pilot works on boqlet. No on-premise package (D205).
- **Steps only the operator or the owner can take** (the worker token on the host, CSP enforcement, the
  backup timer with an off-host copy, repository security settings, the legal texts, bSDD's terms, a
  native review of Serbian, the viewer on a GPU, the timed first setup) are one list: `pilot.md`
  "Operator checklist" (D208).
- Enrolling the first real owner and email delivery to outside addresses are not qualified yet.
  Alerts go to a webhook and an email and errors to Sentry only once `BOQLET_ALERT_*` and `BOQLET_SENTRY_DSN*` are
  set (P73; none is set on the pilot yet, and the engine needs outbound access to Sentry); repeated alerts are
  deduplicated in memory per instance, and the webhook's body is Slack-shaped. No exported
  trace store (needs a collector); `ops/pilot/backup.sh` is written and its restore is tested in
  CI, but it is not installed on the host and has no off-host destination (`BACKUP_REMOTE`).
- Local Windows runs of the native queue worker: with two slots, a spawned job process now and then
  can't take its handles from the worker (`WinError 5` in `DuplicateHandle`); why is not known. Since
  G-056 that job fails `engine_process_failed` and is retried, and the worker takes the next job
  (before, the slot waited out the 30-minute limit and later uploads stayed queued). Linux (CI, the
  pilot) starts job processes from a fork server and hasn't shown it.
- **A job that is being worked on keeps the engine's slot until it ends, also an Excel** (QA BUG-047, BUG-134, D324). The
  Excel written when a version is saved queues behind every run and parse, but one that has started is not
  interrupted: a parse or, where there is one slot (the local stack, the HTTP transport), a Generate that arrives
  meanwhile waits for the rest of it. Measured at 25,000 lines on the local stack: 10 s behind a saved version's file, 49 s
  behind a working workbook with every sheet (about 30 s of those are openpyxl writing 2.2 million cells; a streaming
  writer or a slot of their own for exports would be the next step). An export somebody asked for keeps its place
  ahead of parses, so a few of them in a row still hold an upload back by their own time.
- **Runs and previews have their own queue worker (`queue-interactive`, TF-180) only once an operator
  rolls out the new `ops/pilot/compose.yaml` on the host** ([../operations/pilot.md](../operations/pilot.md));
  until then a run waits behind a parse on the pilot. Locally the HTTP worker has one process, so a
  run can still wait behind a parse there.
- Usage minutes are the engine's own job time (`durationMs`), not the wall-clock of the job's
  process (its start-up is left out, TF-009; DEC-66), as `plans-and-limits.md` and the usage page say.
  Per member (review D-22), a job's minutes go to the person who started it: a parse to the uploader,
  a run to whoever pressed Generate; the CSV is the month per member only (no per-project or per-day rows).
- There is no demo without a backend: running the app needs Docker ([../development/local-setup.md](../development/local-setup.md)).

**Pricing module** (WP-D15, WP-D16): built as an optional module, on with the platform flag
`BOQLET_MODULES_PRICING_ENABLED=true` (and the app built with `MODULE_PRICING=1`) and per org with the plan
entitlement `pricingModule`: the rate list by item code (D-60), pricebooks, "Pick a price", remembered matches, the
Pricing tab's estimate with tax and frozen versions, the priced working workbook (D-61, F20); vendors linked by
invitation, their own pricebooks and the one list each firm sees, the vendor area `/vendor`, the admin console's
Vendors section (D-62, F17); offer requests, offers, "Send update", the comparison and "Use these rates", the request
workbook and its import (D-63, F11). Not built: exchange rates in the firm's estimate (one currency per estimate, the
project's; a vendor converts a list in another currency into the request's with an exchange rate of their own);
bulk edits, the editor's trade filter and a virtualised editor; the priced BoQ's "Price sources" sheet;
`template.xlsx` (the pricebook download is CSV); offer request attachments; the comparison's Excel export; the
sheet's "sent to N vendors" badges; "deadline in 24 h" notifications; inviting a new vendor from the send dialog
(the API takes it); the plan limits `openOfferRequests` and `vendorsPerRequest` (at most 50 vendors per request); an
undeliverable vendor invitation is not shown. The send dialog's item-text classification, currency and
sending a saved version are API-only (`textSystem`, `currency`, `revisionId`), and elements picked in the 3D view
are not wired to "Request offers"; "Use these rates" takes all of a vendor's lines or one line, not a section; a
vendor invited inline is not told about the request when they accept; the vendor directory sits in org settings ›
Pricing, not a page of its own; matches pointing nowhere have no view of their own (they are listed first among
remembered matches); submitted offers are not batched into one notification. A vendor creates the account from the invitation only with native
sign-in (with an identity provider they sign up there first). A working workbook exported by a lead, estimator or
approver carries the firm's rates and is listed for the whole project (viewers included). CI builds and tests the
core with the module removed on every change (`core-only`, G-037), and the nightly runs the module's own suite with
the module on (`module-suite`: `tests/modules` against the local stack; it passed once by hand in the review's
shared exit check, 49 tests); a pricebook batch over 1 MiB is sent in parts by the app (each part all or nothing). The module's email
category `offers` shows in a person's email preferences by its key (no label in the core's catalogue).

**Technical UI** (P64, [rework plan](../design/rework/plan.md))
- **Two looks remain outside the shell:** the pricing module's vendor area keeps its own header with the classic
  theme switch and user menu, and the 404 shown inside the shell (`NotFoundView`) keeps its large title.
- **Disabled menu items carry no reason:** an item in a ⋯ menu (e.g. a decisions export with nothing to export)
  can't show the tooltip a disabled button shows; the page itself says why.
- **The rule-set editor has two tab rows** (the shell's Edit / Versions / Where used, then the editor's own).

**Smaller gaps** (E-45, DEC-337)
- **Building measures of a model whose storeys are wrong** (N-104): S10's storeys hold elements of several levels, so its
  floor area per storey is too high; the `implausible` warnings say so and no shipped preset reads `building.*`.
- **Slabs are not checked for IsExternal** (N-146): no seed term says a slab is external, and no shipped preset keys a
  slab on `is_external` (DEC-317).
- **The bSDD and suggestion switches** (N-111): an org created with them on while the platform does not allow them
  keeps the setting, inert (every lookup checks the platform switch).
- **A share link's grouping** (N-113): the API accepts any `groupBy`; an unknown one shows the link ungrouped
  (the app offers valid values only; quantities unaffected).
- **A resumed upload re-sends a part under 100 MiB** (N-114) instead of resuming inside it; there is no browser
  spec for the resume after a reload.
- **The scope dialog's preview** (N-123) resolves names with the project's dictionaries, not the BoQ's own; the run
  itself uses the BoQ's.

## Tests

The known test gaps (performance on the runner, the local stack's missing test clock, browser coverage, the checks
done by hand) are listed in [../testing/README.md](../testing/README.md#known-test-gaps). Not listed there:

- No browser spec drives the Library's dictionary and resolution editors, preview runs from the editors, the admin
  plan editor and overrides, or the wizard's items and names steps with real answers.
- **The API ingestion budget's seven nightlies are not recorded yet** (G-027, E-44): four green medians (5.9–7.8 s
  against 15 s, 2026-12-01 to 12-04) were read; three more from the nightlies since 2026-12-05 are to be read and the
  seven recorded in [../architecture/overview.md](../architecture/overview.md#quality-targets).
- **The 4,000-line sheet's first row is close to its gate** (G-055, B-07, DEC-114): 2.2–2.7 s up to 2026-12-01, then
  3.6–3.8 s on the nightly against the 4 s gate. The slip is the server's read of the 4,000 lines (`GET
  /runs/{id}/lines`, 0.8–1.2 s, then 1.8–2.6 s in the API access log), not the sheet's render; it does not reproduce on
  a Windows machine, and no change in that range explains a 2x read by itself.
- `PATCH /manual-items/{id}` and project member GET/PATCH have no suite test; F08-AC4 (change report under 3 s, cached
  diff under 500 ms) has no automated test.
