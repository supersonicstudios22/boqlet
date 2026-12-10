# Domain primer

For developers who have never priced a building: what a BoQ is, the domain terms, the platform's
own terms and their code names, and the ideas the engine is built on.

## What a BoQ is

A **Bill of Quantities** is a list of construction work items. Each row has a reference, a
description, a unit and a quantity. Contractors add unit rates; rate x quantity = amount;
amounts sum to a price. BoQs are the backbone of tenders and construction contracts, which is
why they must be traceable and why a qualified person signs them off.

| Ref | Description | Unit | Qty | Rate | Amount |
|---|---|---|---|---|---|
| B.01 | In-situ concrete strip footings 900 x 300 | m3 | 16.53 | (contractor) | = qty x rate |

The column set is close to universal. What varies is which rows exist, how they are measured,
how they are coded and grouped, and the wording.

## Glossary

### Domain terms

| Term | Meaning |
|---|---|
| BoQ (Bill of Quantities) | List of work items with description, unit and quantity; priced by adding rates. Regional names include "predmjer" (ex-Yugoslav, quantities only), "predračun" (priced), "troškovnik" (Croatian, priced), "Leistungsverzeichnis" (German). |
| QS (Quantity Surveyor) | The professional who measures and prices construction work. Signs the BoQ. |
| IFC (Industry Foundation Classes) | Open ISO standard (ISO 16739) for exchanging building models between BIM tools. Versions in use: IFC2x3, IFC4, IFC4.3 (infrastructure). |
| BIM | Building Information Modelling: designing buildings as 3D models with data on every element. |
| Authoring tool | Software a model is made in: Revit, Archicad, Tekla Structures, Allplan, Vectorworks, BricsCAD, Bonsai (BlenderBIM), FreeCAD. Plain AutoCAD is not a meaningful IFC source. |
| Element | One object in the model (wall, slab, door, beam), identified by a permanent GlobalId (GUID). |
| IFC class | The standardised type of an element: IfcWall, IfcSlab, IfcDoor. Names, by contrast, are free text. |
| Property set (Pset) | Named group of properties. `Pset_*Common` are standard (IsExternal, LoadBearing); `PSet_Revit_*` are tool-specific. |
| Quantity set / BaseQuantities | Standard IFC quantities (length, area, volume). Often missing in older exports, as in the Duplex. |
| Material layer set | Ordered layers of a wall, slab or roof with thicknesses, e.g. brick 92 mm, cavity 25 mm, insulation 50 mm. |
| Aggregation | A parent made of parts: IfcRoof containing an IfcSlab, IfcStair containing flights and stringers. Measure the parent or the parts, never both. |
| Opening | A void cut into a host (wall, slab), usually filled by a door or window. |
| Measurement rulebook / method of measurement | Rules for how quantities are calculated: units, deductions, inclusions, rounding. Examples: NRM2 (UK), VOB/C (Germany), CESMM4 (UK civil). **Changes the numbers.** |
| Classification system | Codes and names for buckets of items: Uniclass, OmniClass, MasterFormat, DIN 276, a company's own codes. **Never changes the numbers.** |
| Elemental grouping | BoQ organised by building part (substructure, frame, roof, walls). Used for cost planning (NRM1, UniFormat). |
| Trade / work-section grouping | BoQ organised by trade package (concrete works, masonry, painting). Used for tendering because sections map to subcontractors (NRM2, MasterFormat). |
| Naming dictionary | Maps messy names (BETON, C25/30, office codes) to one meaning (concrete). |
| Item library | Maps a recognised element to a standard BoQ line: description, unit, which quantity. |
| Preset | A bundle of dozens of settings representing one rulebook or one company's conventions, adjustable by the user. |
| Measured quantity | Taken from the model and verified against geometry. |
| Derived quantity (proxy) | Calculated from other data with a visible formula: formwork from wall area, reinforcement from concrete volume x kg/m3, paint from plasterboard area. |
| Flagged item | A line whose quantity cannot be determined. Kept in the BoQ, quantity blank, reason stated. Never dropped. |
| Preliminaries | Site running costs not tied to any element: fencing, site office, scaffolding, cranes, temporary power and water, site manager, insurance. Often 10-15% of a project. |
| Provisional sum | A placeholder amount for work not yet designed ("kitchen fit-out: 20,000"). Replaced by measured items later. |
| Lump sum | One fixed price for a package with no measured quantities ("lift supplied and installed"). |
| Daywork | Work paid by time and materials rather than measured quantity. |
| Formwork | Temporary moulds holding concrete while it sets; usually measured as m2 of contact area. |
| Federated model | A project split into one model per discipline (architecture, structure, MEP), combined only for viewing and checking. The norm on real projects. |
| Discipline | Architecture, structure, MEP (mechanical, electrical, plumbing), etc. Each usually owns its own model. |
| Space / room | IfcSpace. Rooms usually exist only in the architectural model. |
| Space boundary | IfcRelSpaceBoundary: which element face bounds which room. Often missing from exports. |
| NIA | Net internal area: sum of usable room floor areas. |
| IDS | buildingSMART Information Delivery Specification: machine-readable statement of what an IFC must contain. |
| bSDD | buildingSMART Data Dictionary: free multilingual dictionary of building concepts, with an API. |
| BCF | BIM Collaboration Format: standard for sending model issues back to designers. |
| GAEB / ÖNORM A 2063 | German / Austrian file formats for exchanging BoQs between programs. Tenders in Germany arrive as GAEB files. |
| Answer key | Reference projects with a professionally hand-measured BoQ, used to prove the engine's accuracy. |

### Platform terms

The product's own words. **Use these terms exactly in code, API and UI copy.** Code names are the
API schema (`packages/api/openapi.yaml`, the pricing module's `packages/pricing-api/`), the engine
types (`packages/types/src`) or a database table, as marked.

| Term | Meaning | Code name |
|---|---|---|
| Organisation (org, tenant) | The firm that owns projects, presets and seats. Billing unit. | `Org` |
| Member | A user who belongs to an org with an org role. Uses a seat. | `Membership` |
| Seat | A paid place for an org user. Vendors and public-link visitors don't use seats. | `Entitlements.seats` |
| Project | A building or job. Holds models, BoQs and decisions. | `Project` |
| Model | One discipline's model in a project (Architecture, Structure, MEP...). Has versions. | `Model` |
| Model version | One uploaded IFC file of a model (v1, v2...). Parsed once, immutable. | `ModelVersion` |
| Discipline | What a model covers; drives default ownership in federation. | `Model.discipline` |
| Scope rules | Per model include/exclude filters ("ignore furniture from this model"). | `Model.scope` (engine `ModelScope`) |
| Input check | The parse job's report on a model version: element counts, verification checks, problems. | `ModelVersion.summary` (`ModelSummary.checks`) |
| BoQ | A bill of quantities document in a project, built from chosen model versions and presets. Has revisions. | `Boq` |
| Revision | Internal name of a BoQ version: the working version (`draft`) or a saved version (`issued`, labelled A, B…). Review states only with approval on. A saved version is locked forever. | `BoqRevision` |
| Inputs | What a revision is generated from: model versions (with discipline and scope), rule set version, classification versions, dictionary versions. | `BoqRevision.inputs` |
| Run | One execution of the engine for a revision's inputs + decisions + adjustments. Immutable. The revision points at its current run. | `Run` |
| Snapshot | The exact, flattened preset documents a run used, stored with the run. Editing the Library never changes past runs. | table `runs.input_snapshot`; `Run.snapshotVersions` names the versions |
| Line | One BoQ row: description, unit, quantity, source, codes, location, trace. | engine `BoqLine` |
| Line key | A line's identity: rule id + split values. Stable across runs while the rule set is unchanged; used to match lines between revisions. | `BoqLine.key` |
| Source | Where a line's quantity comes from: measured, derived, manual, flagged. | `BoqLine.source` |
| Trace | Why a line has its number: formula, parameter values, each element's share. | `BoqLine.trace` |
| How it is calculated | The plain-words explanation of a line's number, step by step, from the trace. | `BoqLine.trace.steps` |
| Question | Something the engine needs a person to decide. Blocking or informative. Deterministic id. | engine `Question` |
| Decision | A stored answer to a question, at project level (or promoted to the org). Re-applied on every run. | `Decision` |
| Promote | Turn a project name answer into an entry in the org's company dictionary. Needs library-editor rights. | `POST /decisions/{decisionId}/promote` |
| Line edit (override) | A user change to one line: quantity, description, unit, section (code), position, or exclusion. Kept across runs and model versions, always shown as an edit. | `LineOverride` |
| Manual line | A BoQ line with no model behind it (preliminaries, provisional sums, lump sums), added in the sheet. | `ManualItem` (engine rule) |
| Adjustments | A BoQ's line edits and manual lines together. | API tag `adjustments` (`/boqs/{boqId}/overrides`, manual lines) |
| Item number | A code in a classification as the firm uses it in its BoQs ("05.03"). | `Code.code` |
| Item text | The written description of a BoQ item that is priced ("Laying external walls {thickness} cm thick…"). A template on a code, filled per line by the engine. Shown as the line's description when present. | `Code.description` → `LineCode.text` |
| Line text | The rule set's short label for a line ("Wall, Exterior - Brick on Block, 417 mm"). Shown when the line's code has no item text, and always in the line detail as "Measured as". | `BoqLine.description` |
| Position number | A line's own number inside its section (5.1, 5.2…), automatic, frozen in saved versions. | `RunLine.positionNo` |
| Working version | The BoQ's always-editable current state (a `draft` revision). | `BoqRevision.status = draft` |
| Saved version | A locked, labelled snapshot of a BoQ (A, B, C…); work continues in a new working version. | `BoqRevision.status = issued` |
| Confirmed BoQ | A BoQ marked as done: read-only until reopened. | `Boq.status = confirmed` |
| Change report | Difference between two runs: lines added / removed / changed, elements added / removed / changed, questions new / resolved. | `RunDiff` |
| Share link | A public, read-only, revocable link to a BoQ revision; opens without an account. | `ShareLink` |
| Library | The org's presets: rule sets, classifications, dictionaries (and federation/resolution settings). | UI area |
| Preset | One Library document with versions. Kind: `rule_set`, `classification`, `dictionary`, `federation`, `resolution`. | `Preset` |
| Preset version | An immutable published version of a preset, or the one mutable draft. | `PresetVersion` |
| Layer | Where a preset lives: `system` (shipped, read-only), `org`, `project`. | `Preset.layer` |
| Patch | A rule set that extends another and stores only the differences. | engine `RuleSetPatch` |
| Preview | Running a draft preset against a model version without storing a BoQ. | job type `preview` |
| Setup wizard | The guided first setup of an org's rule set, classification and company dictionary (F16). | `Org.setup` |
| Setup question | A rule-set question the setup wizard asks: every item-switching yes/no question (derived), their follow-ups, and the measuring questions a rule set marks for its setup screens. | `SlotPrompt.setup`, `RuleSet.setupSteps` |
| Session | One signed-in device of an account. Only one is active at a time. | `Session` |
| Platform admin | An operator of the product (not a customer) with the admin console. | `User.platformRole` |
| Job | A background unit of work (parse, run, preview, diff, export, import). Ends succeeded, failed or cancelled. | `Job` |
| Usage event | A record of metered work (parse, run, preview) for limits and billing. | table `usage_events` |
| Entitlement | A limit or feature flag the org's plan gives (seats, active projects, max file size...). | `Entitlements` |
| Audit event | Who did what, when, to which entity. Append-only. | `AuditEvent` |
| Pricing module | The optional, removable part with vendors, pricebooks, estimates and offer requests (P36). Built; switched on per platform and per org ([modules](../architecture/modules.md)). | `modules.pricing` in `GET /me` |
| Extension point | A place in the core where a module adds something (a tab, an action, a nav item) without the core knowing the module. | [modules](../architecture/modules.md) |
| Vendor | (Pricing module) A contractor or supplier account, linked to the orgs that invited it; keeps pricebooks and answers offer requests. Free, never a seat. | `VendorProfile` |
| Vendor link | (Pricing module) A vendor in one org's directory, with the price list the vendor shares with that org. | `VendorLink` |
| Pricebook | (Pricing module) A firm's or vendor's own list of priced items. | `Pricebook` |
| Estimate | (Pricing module) The firm's priced view of a BoQ, on the Pricing tab. | `Estimate` |
| Remembered match | (Pricing module) A person's pick of a pricebook item for a kind of line, reused next time. | `PriceMatch` |
| Offer request | (Pricing module) A BoQ or part sent to vendors for offers; lines frozen at sending. | `OfferRequest` |
| Offer | (Pricing module) A vendor's priced answer to an offer request: rate per line, notes, qualifications. | `Offer`, `OfferLine` |

## Why one IFC can give many different BoQs: the six knobs

Think of the IFC as raw facts and the BoQ as a report written under rules. Six independent
choices shape the report. Only the first three change numbers.

| # | Knob | What it decides | Changes numbers? | Where it lives here |
|---|---|---|---|---|
| 1 | Scope | What counts at all: furniture, formwork, scaffolding, demolition | Yes | Rule set (which items/derived/manual exist, `enabled` slots) |
| 2 | Breakdown | How finely things split: one line per wall type, or one per layer, per storey | Yes | Rule set (`breakdown`, `lineKey`, `bands`) |
| 3 | Measurement rules | Units, deductions, inclusions, rounding | Yes | Rule set (`quantity`, `deductions`, `rounding`, params) |
| 4 | Classification | Which code and label each line gets | No | Classification (code list + map) |
| 5 | Grouping | By building part, by trade, or by a client template's order | No | Pick which classification's hierarchy groups the sheet |
| 6 | Presentation | Language, wording, columns, currency, metric or imperial | No | Description templates, export |

A seventh step applies whatever the standard: **cleaning the input** (trusting the authoring
tool's numbers vs the geometry, overlaps, missing materials). It affects numbers but is data
repair, not a standard. In this repo that is `measure.py`'s adoption policy plus questions.

So: knobs 1-3 belong in the calculation; 4-6 are a switchable view over the same results.

### One wall, three setups

A wall 10 m x 3 m with one 0.6 m2 window (thresholds illustrative):

| Setup | What the BoQ shows |
|---|---|
| As modelled | 1 line: cavity wall, 29.4 m2 (window subtracted) |
| A detailed UK-style method | 4-5 lines (brick, insulation, block, plasterboard), each 30 m2, because openings under about 1 m2 are not deducted |
| A regional trade-section style (e.g. ex-Yugoslav practice) | Spread over trade sections: masonry block in m3 (about 5.8), facade brick, insulation, drywall and painting each in m2 in their own sections |

## Measurement standards

There are many; none can be deduced from an IFC, because IFC carries geometry and properties,
not measurement rules. A file only hints at its origin (Revit metric families, a US address,
GSA area properties, OmniClass codes).

Switching standards keeps the overall logic. Extraction, verification, overlap checks and
classification are standard-agnostic. What changes is the rules layer:

- deduction thresholds (below what size an opening is ignored);
- units per item (some practices measure thick masonry in m3 and thin in m2; NRM measures walls in m2);
- whether formwork is a separate item or included in the concrete;
- which face, centreline or dimension is measured;
- rounding, item descriptions and language.

Which standards exist, how much of the rule template each decides, and what their licences allow:
[standards-and-licensing.md](standards-and-licensing.md).

## Element names: defaults vs custom

Only the IFC class is standardised; names are free text. The Duplex names are mostly Revit
defaults (families `M_Single-Flush`, `M_Fixed`; wall types "Exterior - Brick on Block";
materials "Masonry - Concrete Block"), with a few customised ("Party Wall - CMU Residential
Unit Dimising Wall", typo included). Real projects carry office naming conventions, local
languages and internal codes. Matching rules on raw names is the fragile part of any
prototype; this engine matches on **dictionary terms** instead.

An element carries more evidence than its name: IFC class and predefined type, layer
structure and thicknesses, `Pset_*Common` flags, classification references already in the
file, material properties (a strength class like C25/30 implies concrete), position (below
grade), host. Resolution runs in layers: exact match, aliases and translations, context, and
finally a question to the user. An answer is saved so the question never repeats. Ambiguous
cases like "CT" (ceramic tile? cement screed? an internal code?) always go to review, never a
silent guess. See [rules-and-libraries.md](../architecture/rules-and-libraries.md).

## Grouping and formatting

Two philosophies dominate: **elemental** (by building part, for cost planning) and **trade /
work section** (by trade, for tendering). Firms customise numbering, detail level,
preliminaries, provisional sums and summary pages; public tenders often fix the format
exactly. Because each line can carry several codes at once (an elemental code and a trade
code), the same quantities pivot into either structure, or a client's template, without
recalculation.

## The four kinds of quantity

The agreed expectation: the engine cannot calculate what is not there. It derives proxies where
possible, flags the rest, and moves on; the user supplies the information or not.

| Source | Meaning | Example |
|---|---|---|
| Measured | From the model, verified against geometry | Wall area from its measured faces, checked against volume / thickness |
| Derived | From a proxy, formula shown | Formwork from wall area; reinforcement from concrete volume x kg/m3 |
| Manual | No model behind it: preliminaries, provisional sums, lump sums, dayworks | Site setup, 1 item |
| Flagged | Cannot be determined; line present, quantity blank, reason stated | Worktop length when only a count exists |

Conditions for this to be trustworthy: flagged items stay in the bill (a silently missing line
is the worst outcome); derived values are visibly marked with proxy and factor; proxy factors
are editable parameters, not hidden constants; accuracy is validated against professional BoQs
before it is claimed.

## Items with no model behind them

Every real BoQ has lines no IFC can produce. They come from the rule set or the user and sit
alongside model lines under the same grouping and totals (`LineSource = "manual"`).

| Type | Examples |
|---|---|
| Preliminaries (general items) | Fences, site office, toilets, containers, scaffolding, cranes, temporary power and water, site manager, security, insurance, permits, final cleaning |
| Provisional sums | "Kitchen fit-out: provisional sum 20,000"; "Landscaping: 15,000" |
| Lump sums | "Lift supplied and installed"; "Fire alarm system complete" |

## Two smaller pieces of logic

- **Renovation status.** Models mark elements new, existing or to be demolished (Revit phases).
  Renovation BoQs measure demolition separately and exclude existing elements. A filter (`status`
  field) plus a few demolition items, not a subsystem.
- **Design options.** Some models hold alternatives (two roof variants). Pick one or produce a
  BoQ per option; never count both.

## Location matters

Professionals price floor by floor, flat by flat, phase by phase. Every quantity should keep
site, building, storey, room, zone, unit and phase. Many finishes depend on the **room**, not
the element: bathroom walls tiled to a height and painted above; the two faces of one wall
finished differently because they face different rooms. That needs to know which face bounds
which room (`IfcRelSpaceBoundary`, often missing, so computed from geometry). The engine keeps
storey per line and computes each wall's faces and the rooms on them from geometry, so finishes
can be measured room by room ([rules-and-libraries.md](../architecture/rules-and-libraries.md)). A line's location is only its storey (or storeys); flats, zones and phases per line
are not built.
