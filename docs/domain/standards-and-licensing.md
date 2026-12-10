# Standards, sources and licensing

Parsing and geometry are solved problems. What a BoQ also needs is **knowledge**: measurement rules,
code lists, vocabularies, item wording and proof of accuracy. This page says which of that knowledge
boqlet has, where each kind can come from, what licences allow, and how much of the rule template
each of the world's measurement standards decides.

It holds **names, scope and status only**. No text, tables, values or code lists from any standard
are reproduced here or anywhere in the repo (CLAUDE.md rule 8, BR-53). Editions and terms were checked
in October and November 2026 and age; nothing here is legal advice.

## The six knowledge gaps

| # | Gap | Controls | Who fills it | State today |
|---|---|---|---|---|
| 1 | Measurement rulebooks | How quantities are calculated (changes numbers) | A domain expert (QS) turning a standard's prose into slot values and rules; the firm, for its own practice | The rule-set type and the master template `as-modelled`; illustrative presets only (`presets/rules/`); no standard encoded (P35). Firms build their own with the setup wizard and the Library (F16, F10) |
| 2 | Classification systems | Codes and labels (never numbers, BR-02) | Download and load existing lists; firms load their own | Code-list type and importer, an invented company list (`acme-cost-codes`), a demo trade list (`demo-trades`), a Uniclass 2015 EF map whose code list the user downloads (below) |
| 3 | Naming dictionary | Recognising what each element is | Seeded from public sources, grown by users | Layered dictionaries (project, company, global): `global-seed`, language seeds (`seed-de`, `seed-fr`, `seed-nl`, `seed-sr`), company and project examples (`presets/dictionaries/`); answers promoted to the company layer |
| 4 | Item library | Turning a recognised element into a BoQ line with standard wording | Seeded per standard, extended by firms, imported from client templates | Item numbers and item texts on a classification's codes (P14); a client's BoQ workbook imports as a code list (D179); an exported BoQ edited in Excel imports back (F12). No GAEB (D207); measured quantities are not put into a client's own items ([known limitations](../product/known-limitations.md)) |
| 5 | Missing or broken model data | Whether the input supports the output | Mostly the engine; partly the user | Verification checks and the adoption policy (`measure.py`), questions for what needs a decision, an IDS input check per rule set (`ids_check.py`). What is not in the model at all (no reinforcement, no MEP) needs another model, a manual line or is out of scope |
| 6 | Answer key | Proof the output is correct | Developers, against professionally measured projects | The Duplex hand BoQ (`engine/tests/test_duplex.py`), the buildingSMART certification samples and the public samples; no professional BoQ compared yet ([engine validation](../testing/engine-validation.md)) |

Gaps 3 and 4 never close fully: new names and new client templates keep appearing, so the product
asks and remembers instead of guessing (BR-03). Gap 6 is development-time only; in production, users
correcting the same quantity again and again signal a faulty rule.

## Measurement standards and the rule template

### How to read coverage

The master template (`presets/rules/as-modelled.json`) asks its questions in 13 sections: general,
earthworks and substructure, concrete/formwork/reinforcement, walls, openings and deductions, floors
and slabs, roofs, stairs and railings, finishes, steel and other members, services (MEP), preliminaries
and sums, and what is included. A standard **covers** a section when it decides the answers there
(units, deductions, what is included). Most standards cover only part of a BoQ; some cover none of
what the rules do, and some cover more than the template can hold.

### Six kinds of standard

| Kind | What it covers of the template | Examples (region) |
|---|---|---|
| **A. Whole building works** | All 13 sections, usually more (next table) | NRM2 (UK, Commonwealth, Middle East; SMM7 is its legacy predecessor), POMI (Gulf), ANZSMM 2018 (Australia, New Zealand), HKSMM4R (Hong Kong), Malaysian SMM2, Singapore SMM2 / CEMS, ASAQS (South Africa), BESMM4R (Nigeria), CIQS method (Canada), the MLIT public building standard (Japan), GB/T 50854-2024 (China), GESN technical parts (Russia, parts of the CIS) |
| **B. Split by trade** | One part per trade, each deciding only its own sections; coverage is the parts a firm holds | VOB/C: DIN 18299 + trade ATVs (Germany), ÖNORM B 22xx with LB-HB (Austria), SIA 118 + NPK (Switzerland), IS 1200 (India), NS 3420 (Norway), AMA + MER (Sweden), KNR (Poland) |
| **C. Civil and infrastructure** | Earthworks and some concrete; otherwise roads, drainage and bridges the template does not ask about | CESMM4 (UK, international), MMHW (UK highways), US state DOT specifications, CROW RAW (Netherlands), GB/T 50857-2024 (China) |
| **D. Elemental / cost planning** | Grouping and a few elemental quantities; closer to a classification than to rules, so they belong mostly in classifications | NRM1 (UK), ICMS 3 (international), UniFormat (North America), DIN 276 (Germany) |
| **E. Floor area** | Only how room and building areas are measured: room-based quantities and area KPIs, not element measuring | IPMS, RICS property measurement, DIN 277, NEN 2580, BOMA |
| **F. No single national method** | Rules live in price books, contracts or firm practice; coverage varies by source | USA buildings (firm practice, organised by MasterFormat), France (tender documents), Italy (regional price lists), Spain (regional price bases), former Yugoslavia (legacy GN norms mixed with tender documents) |

A client's tender template (any country) can override any of them; that is the item library and
template import (gap 4), not a standard.

### Beyond the template: what standards decide that the rules cannot yet

A standard being "kind A" does not mean the template can hold all of it. Patterns met while checking:

| Pattern | In the rules today |
|---|---|
| Small openings, holes or items "deemed included" below a size | Yes: deduction mode `over_threshold` with a threshold slot |
| Cladding or finishes measured without deducting openings | Yes: deduction mode `none` |
| Units from building geometry, e.g. per 100 m3 of building volume (GESN) | Yes: `building.gross_volume` and other whole-building values in formulas (derived values are approximate) |
| Area between the inner faces of walls, excluding columns (room-based floors) | Yes: room floor area, columns standing in the room deducted when answered |
| Recesses (niches, chases) treated differently from openings | Yes: their own opening kind and deduction |
| Existing and demolished work in renovation | Yes: the rule set's scope, demolition items |
| Item description structure and standard wording | Partly: item texts with blanks live on a classification's codes and are filled per line (P14); standard wording itself is the item library gap (gap 4) |
| Labours and ancillary work deemed included in the main item | Only as description text; no separate concept |
| Separate standards for building services (China, Japan, Malaysia) | MEP is one template section; a services-specific rule set would extend it |
| Measurement tied to price-book items (KNR, GESN, regional price lists) | No: needs the item library / template import |

Each "No" or "Partly" is a candidate feature of the rule language
([rules-and-libraries.md](../architecture/rules-and-libraries.md)) or of the item library, never a
special case per standard (CLAUDE.md rule 3).

### What this means for presets

- The repo ships **no preset per standard** and no empty placeholders: an empty "NRM2" preset would
  run the neutral defaults under a standard's name (D32).
- A firm that works to a standard builds a rule set on `as-modelled` and records it in `meta.basedOn`
  (free text, e.g. "Based on our reading of NRM2"; never a compliance claim). For a kind B standard it
  answers only the sections its trade parts cover.
- No standard is built in (P35, P42): firms build their own rule set with the setup wizard and the
  Library. If one is ever shipped, D33 favours NRM 1/2.

## Where rulebooks and code lists come from

| Item | Publisher (site) | Access | Licence note |
|---|---|---|---|
| NRM 1, 2, 3 | RICS (rics.org) | Free PDFs; Excel templates under RICS terms of use | Copyrighted; building NRM into a commercial product needs RICS's written approval |
| CESMM4 Revised | ICE (ice.org.uk) | Paid book | Terms not verified |
| VOB/C, DIN 276, DIN 277 | DIN Media (dinmedia.de) | Paid, single-user PDFs; network licence for several users | Strict, see below |
| ÖNORM B 22xx, A 2063 | Austrian Standards (austrian-standards.at) | Paid | Terms not verified |
| LB-HB | Austrian ministry (BMWET) | Free to use | Copyrighted by the ministry, not free of rights |
| SIA 118, NPK | SIA, CRB (crb.ch) | Paid | Sold to software vendors as a data product |
| STLB-Bau | Germany, tied to VOB/C | Paid data product | Licensed to software vendors |
| CIQS method | CIQS (ciqs.org) | Via CIQS | |
| Uniclass 2015 | NBS (uniclass.thenbs.com) | Free; quarterly updates, API | Redistribution terms unchecked, so the list is downloaded, not committed |
| ICMS 3 | ICMS Coalition (icms-coalition.org) | Free | |
| CCI | CCIC and national portals | Free | CC BY 4.0: usable with attribution |
| CoClass | Svensk Byggtjänst | Check terms | |
| bSDD, IFC, IDS | buildingSMART (search.bsdd.buildingsmart.org) | Free, API | |
| OmniClass, MasterFormat, UniFormat | CSI (csiresources.org) | Paid firm subscription | Any use in software needs a CSI licence |
| UniFormat II | ASTM (E1557) | Paid | |

**Uniclass in this repo.** `npm run import:uniclass` runs `engine/scripts/fetch_uniclass.py`, which
downloads the Elements/functions (EF) table from the community CSV mirror (github.com/buildig/uniclass-2015,
2022-01 data) and turns it into `presets/classifications/uniclass2015-ef/codelist.json` with
`engine/scripts/import_codelist.py`. That file is git-ignored; only the map (`map.json`) is committed.
For production, download the current table from NBS and pass it with `--csv`. `import_codelist.py`
turns any CSV with a code and a title column into a code list (`--preset uniclass`, or `--code-col`,
`--title-col`, `--separator` for a firm's own list); firms do the same in the Library.

## Licensing

### Three levels of rights

Buying a standard to **read** it (usually single-user) differs from **sharing** it inside a company
(network licence) and from **building it into a product** you sell (specific permission, often with
fees). A software product sits at the most restricted level.

| Publisher | Restrictions found |
|---|---|
| DIN (VOB/C, DIN 276, DIN 277) | Reproducing any part, in software too, needs DIN's permission. DIN's General Reproduction Conditions (January 2026) count almost any copying (transcribing, scanning, partial, with insignificant changes, translations); permissions are narrow, per reproduction and paid. DIN **reserves its content against text and data mining** and **prohibits using it to develop software, including training ML/AI systems**. With permission, a standard built into software must not be the main feature, must not imply endorsement, must not be extractable as a file, and needs an attribution note. German law applies. |
| CSI (MasterFormat, UniFormat, OmniClass) | Any firm using CSI numbers, titles or classifications in specs, templates, models or plugins needs a licence; organising cost information with MasterFormat for revenue is "Proprietary Use" with a separate agreement. |
| RICS (NRM) | The most relaxed of the paid group: templates may be used and customised for your own requirements; other use, a commercial product included, needs written approval. |
| CESMM4, ÖNORM, STLB-Bau, NPK, RSMeans, ECLASS | Not verified. Expect single-user purchase plus a separate data or software licence. |
| CCI, ICMS, Uniclass | Free (CCI under CC BY 4.0); Uniclass redistribution terms unchecked. |

### Learning from a standard vs copying it

| Use | Risk |
|---|---|
| Learning the rules and writing your own presets in your own structure and words | Low |
| Using individual coefficients or values (densities, ratios, thresholds) | Low |
| Saying "based on NRM2" | Low |
| Copying item descriptions or text verbatim | High (copyright protects expression) |
| Reproducing full code lists (e.g. MasterFormat numbers and titles) | High (that is what CSI licenses) |
| Systematically copying large coefficient or norm tables | Medium to high (the EU database right protects substantial extraction even of facts) |
| Any use against licence terms you accepted (e.g. DIN's software clause) | High (contract), even where copyright would allow it |
| Claiming "compliant" or "certified" | Medium (implies endorsement) |

Copyright protects how something is written, not ideas, methods or single facts; the contract you
accept when you buy can restrict more. Whether encoding a standard's rules as parameters counts as
reproduction is open per standard (for DIN, a German IP lawyer or DIN Legal). **Never feed DIN PDFs,
or any standard, into AI tools to extract rules.**

### The chosen position (D30-D34)

- **Bring your own licence** (D30). Ship no DIN, VOB or CSI content; ship a generic rule editor. A
  firm that owns VOB/C builds its own preset in its company account from its own copy. That preset
  stays **company-private**; no marketplace of standard-derived presets.
- **Never ingest a standard** (D31): no "upload your PDF and we extract the rules"; users type rules
  into the editor.
- **Terms of service**: users confirm they hold rights to what they enter; a takedown process.
- **Market factually** (D32): "supports custom measurement presets, e.g. for VOB/C", never
  "VOB-compliant" or "certified". UI copy follows the same rule (BR-53).
- **Friendly sources first** (D33): if presets are ever shipped, NRM 1/2 written in our own words,
  Uniclass (downloaded by the user), ICMS, CCI, bSDD.
- **German-speaking markets later** (D34): bring-your-own is friction where users expect VOB out of
  the box and incumbents ship it under licence. The middle ground is **GAEB import** of client
  tenders (the client supplies VOB-structured items); license or partner if Germany becomes a target.
- Whether a firm's own licence covers entering rules into a shared company system is the firm's
  licence question.

### Exchange formats

| Format | What it needs | Status |
|---|---|---|
| IfcCostSchedule / IfcCostItem (IFC4, ISO 16739) | The open buildingSMART schema through ifcopenshell; no standard's text, table or code list is written, only the firm's own lines and codes | Built (`engine/ifc_boq/export_ifc_cost.py`, export format `ifc`; D182) |
| GAEB DA XML | The GAEB schemas and rules; their terms for a sold product are not verified | Not built (D207: when a DACH firm needs it and the terms are confirmed in writing; Q12) |
| ÖNORM A 2063 | A paid Austrian standard whose text must not be copied or fed to AI tools | Not built (D207: only with a licence) |

### Steel sections

No section table is bundled (D144): UB/UC, IPE/HE, PFC and hollow-section tables are published in
standards. `engine/ifc_boq/data/sections.json` holds only designation *patterns* and how to read
them: the kg/m a designation states itself (`stated`: W310X60, 200UB25.4, UB 305x165x40), or the
mass computed from the dimensions in a hollow section's or angle's name (`chs`, `rhs`, `angle`) x
the material's density. Between the two, a parametric IFC profile's own dimensions give the area. A
section named without a mass and modelled without dimensions (IPE 200, 200PFC) falls back to
volume x density with a note. A firm that holds a table may add its sections to its own presets.

### How much DIN matters

In Germany VOB is practically unavoidable: public clients award under VOB/A, which brings VOB/B and
VOB/C into public contracts; private projects use it widely by choice; DIN 276 is the standard cost
structure for architects' cost planning. Outside Germany it is rarely a working standard: Austria
uses ÖNORM, Switzerland SIA/NPK, elsewhere it appears as a reference at most. While Germany is not an
early market, it can wait.
