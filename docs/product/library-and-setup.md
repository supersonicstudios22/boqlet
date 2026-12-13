# Library and setup

A firm owns three kinds of data, kept in its **Library** and shared by every project: **rule sets** (how to
measure), **classifications** (how to code and group the lines) and **dictionaries** (what the names in its models
mean). They are versioned, previewable on a real model and editable without code; they are the product's main
differentiator (D11–D17, D23). The **setup wizard** gets a new org from nothing to a first set of all three in
minutes, through the same editors.

How the data itself works (the rule language, formulas, name resolution, layers, map rules) is in
[rules and libraries](../architecture/rules-and-libraries.md); this page is what a user can do with it.

| | Rule set | Classification | Dictionary |
|---|---|---|---|
| Engine document | `RuleSet` or `RuleSetPatch` (`rules.ts`) | `{codeList: CodeList, map: ClassificationMap}` (`classification.ts`) | `Dictionary` (`dictionary.ts`) |
| Changes numbers | yes | never (BR-02) | only through the rules that select by its terms |
| Typical start | a patch on the system "As modelled" | an imported code list, then one code per BoQ item | the names of a model (Names in the model) |
| Layers | system / org / project | system / org / project | system (global) / org (company) / project |

Also editable, as advanced kinds: **federation settings** (discipline ownership; JSON only) and **resolution
settings** (contradiction thresholds as fields, the rest JSON). The engine checks both before publishing
(schema, `storeyTolerance` ≥ 0, `duplicateOverlap` in (0, 1], selector regexes; A-04, E-19). The resolution
thresholds (Ask above 10 %, Block above 50 %) and the `plausibility` keys are described in
[decisions](../decisions.md) (D73) and [known limitations](known-limitations.md#engine).

## F10 Library

The firm's measuring knowledge as data it owns, with layers, versions, permissions and a preview on a project's
model. Code: `apps/app/src/features/library`, `services/api/src/main/java/com/boqlet/api/library`.

1. **Library home** (`/{org}/library`): a tab per kind; a table of presets with name, layer badge, based on,
   latest version, draft (with its problem count), last edited by and at, and how many BoQs use it. System presets
   are read-only. Filter by layer; "Show archived". The shipped demonstration presets are marked `example` and
   listed apart under "Examples"; pickers offer them only after "Show examples"; Federation and Resolution sit
   under "Advanced" (C-42, D132). Project-layer presets are in the project's own Library tab
   (`/{org}/projects/{p}/library`). **Guided setup** opens the setup wizard ([F16](#f16-setup-wizard)).
2. **Create:** kind, name and a start (empty, a copy of a version, a patch on a rule-set version, an imported code
   list, or an Excel template, §14). Checks `libraryOrgPresets` (`402`; [plans](plans-and-limits.md)). Creates a
   preset with a draft.
   - **Clone** (P19) in every preset's header. For a rule set: **Independent copy** (a full copy, unaffected by
     the original) or **Based on it** (a patch storing only the differences). Publishing the original gives each
     "Based on it" clone a draft that extends the new version at once, for its editors to check and publish
     (Q58, TF-140). A clone still on an older version of its original (a system preset updated since, or the
     automatic draft discarded) shows "Based on {name} version n; version m is out" with **Rebase on version m**:
     each thing both changed is listed, to keep the clone's or take the original's, before the draft is made
     (`GET`/`POST /presets/{id}/parent-rebase`, D-35b). This also covers a parent version that was archived
     (archived is not deleted; it still flattens). Classifications and dictionaries are copied. The clone opens
     as a draft named "{name} (copy)".
   - **Guided mode** (P24): a new rule set or classification opens on the wizard's step for that kind (F16 steps
     1 and 2), one question at a time with the live preview, then "Open in the full editor". It can be reopened
     on any draft.
   - **Client BoQ as a code list** (D-38, D179): a client's BoQ workbook imports as a code list: item numbers as
     codes, the item text as title (its first line) and item text, a unit column read as registry units
     (`Code.unit`, offered by Add line). The import says when the file's order is not the codes' order (the BoQ
     lists codes in code order).
3. **Edit draft:** the editors per kind (`library/rule-set`, `classification`, `dictionary`; see
   [Using the editors](#using-the-editors)). Drafts **autosave** (`PUT /presets/{id}/draft`, 1 s after the last
   change) with an ETag: a parallel save gives `409 draft_conflict` and a reload-or-overwrite dialog (no live
   co-editing). Every save runs the engine check (`POST /presets/check`) and returns `problems[]`, shown inline.
   **Rename everywhere** (D-35b, D198) on an own item, calculated or manual item of a rule set, or on a
   dictionary term, renames the id with every reference the engine finds (rpc `rename-id`): derived rules'
   sources, `remove`, `LINES`/`LINE` in formulas, in the rule set and those based on it; a term's children,
   entries, and the firm's rule sets and maps that select or code by it. The dialog lists each preset first and
   warns that line edits, answers and decisions keyed by the old id stop matching; the changes are drafts
   (`POST /presets/{id}/rename-id`). A slot rename and an item text's "Reads as" go through the engine too (B-13).
4. **Publish:** only with zero problems and a change note; makes immutable version n+1. Projects pinned to a
   version stay pinned; "latest" pickers move to it for new revisions only (BR-07). A draft remembers the version
   it started from (A-43, D104). If a newer version was published meanwhile (a promoted name answer publishes a
   dictionary at once), a **dictionary** draft takes that version's changes where it left them alone and says
   what it kept; an entry both sides changed differently is listed with both values, to keep or take
   (`GET /presets/{id}/draft/rebase`, E-36). A **rule set** or other kind is refused with `409 draft_stale` until
   the editor rebases: "Keep my draft" (on top of the newer version) or "Start again from version n"
   (`POST /presets/{id}/draft/rebase`). The editor shows "Version n was published after this draft started". A
   promotion also writes its entry into an open draft. With **Library changes need approval** on (Settings ›
   General), a company preset is submitted and another owner, admin or library editor approves it (which
   publishes it) or sends it back; a promotion becomes a proposal someone else accepts (D-27, D170;
   `POST /presets/{id}/submit`, `approve`, `return`).
5. **Versions:** history (number, note, by, at); view any version read-only; compare two: the rules, codes,
   entries, terms and slots added, changed and removed and the settings that differ, with the JSON diff under it
   (D-35, D175); **Restore as draft**.
6. **Preview** (every kind): pick a project and model version(s) → `POST /presets/{presetId}/preview
   {draft: true | versionId, modelVersionIds[], otherInputs?}` → a `preview` job → BoQ lines and questions in a
   compact sheet beside the editor, with what changed against the published version (EN-005). The other inputs
   may be the caller's own current drafts (TF-133); "Follow my changes" re-runs within 3 s of a save (TF-134).
   Access to the project is enough (Q43). Nothing is stored; a preview counts as processing (BR-62). Slot
   answers are checked against their slots (TF-135).
7. **Names in a model** (dictionary editor): pick a model version → `POST /model-versions/{id}/names` with the
   draft's dictionary layers → raw names, counts, resolved term, method, "worth asking". Assigning a term adds an
   entry to the draft.
8. **Code-list import** (classification editor, `classification/code-import.tsx`): upload xlsx/csv/tsv →
   `POST /codelists/read` (sheets, rows, column guesses) → map the columns → `POST /codelists/build` → codes,
   problems and stats into the draft. The `description` column is labelled **Item text**; the engine guesses it
   from headers like "description", "opis", "Langtext" (`codelist_import.py`). Other columns can be kept as the
   codes' `extra` (D-35).
9. **Where used:** `GET /presets/{presetId}/usage` → BoQ revisions (project by name, BoQ, revision, status,
   version used), across every project for a library editor (D-26, D169). When working BoQs use an older
   version: **Move working BoQs to version n** (`POST /presets/{presetId}/move-to-latest`, A-44), optionally with
   the projects' defaults; each moves as an edit of its inputs would (pending, not regenerated); saved versions
   never move; BoQs in review, ones the caller can't edit and archived projects are listed as skipped. A library
   editor also promotes answers from any project ("Answers across projects") and reads the Library's part of the
   org audit (Settings › Audit; the CSV names each entity).
10. **Archive:** hides a preset from pickers; runs and saved versions keep their snapshots; it stops being a
    default for new projects. **Unarchive** from its page (`POST /presets/{id}/unarchive`); its star and default
    stay cleared.
11. **Default for new projects** (A-45, D107): a library editor ticks it on a published company rule set (one per
    org: ticking another replaces it), classification or dictionary (several allowed); new projects start from
    their latest versions ([F02 §2](features-accounts-and-admin.md#f02-projects)). Audited
    (`preset.default_set`, `preset.default_cleared`). **Star** is a favourite marker only.
12. **Permissions** ([permissions](../domain/permissions.md)): org presets are edited by library editors, admins
    and owners; members view and pick them. Project presets: the project's lead and estimators. A member without
    library rights sees no edit actions; the API answers `403`.
12. **Licensing guardrails** (BR-53, D30–D31): no upload of standards documents for extraction; "based on" is free
    text; the UI never says "compliant". A one-time notice before the first rule set explains "bring your own
    licence". A firm may import item texts it holds a licence for; system presets ship none
    ([standards and licensing](../domain/standards-and-licensing.md)).
13. **Item texts** (P14, BR-11): the written description of a BoQ item, the thing that is priced ("Laying
    external walls {thickness} cm thick in hollow clay blocks…"). It is the code's `description` in the code list,
    written once and reused on every project.
    - **Code list tab:** under each code's short name an **Item text** box with the insert buttons and "Reads as"
      of the rule-set line text. Blanks use the line-text syntax (`{name}`, `{thickness*1000}`, `{expr: …}`) and
      are filled by the engine only (BR-01). "Reads as" needs no preview run (B-13); a sample with a model's
      values needs one.
    - **Codes per line tab:** under each row, the chosen code's item text filled from the preview's first
      matching line.
    - **Check:** a blank the engine does not know is a problem. A blank one line has no value for is not; the run
      leaves it visible and warns (EN-010). A code without an item text keeps the rule set's line text.
14. **Excel templates** (P24): every rule set, classification and dictionary downloads as a workbook
    (`GET /presets/{presetId}/template.xlsx`), is edited in Excel and uploaded back.
    - **Rule set:** "Settings" (one row per question: section, question, explanation, unit, the answer in a
      yellow column with a dropdown of allowed answers, the default), a read-only "BoQ items" sheet (what each
      item measures and which answers it uses), "Read me".
    - **Classification:** "Codes" (code, short name, parent, item text) and "Codes per line" (BoQ item → code,
      with a dropdown).
    - **Dictionary:** "Names" (name or pattern, match kind, meaning with a dropdown of terms).
    - "Download empty template" on Create.
    - **Upload back** (`POST /presets/{presetId}/template-import`): the engine reads the file (read-only,
      data-only; [security](../architecture/security.md)) and returns the proposed draft, the changes against
      the current draft ("12 answers changed, 3 codes added…") and problems by sheet, row and column. Nothing is
      saved until the user applies it; rows the engine can't read are listed, never dropped.

API: `openapi.yaml` paths `/orgs/{orgId}/presets`, `/presets/{presetId}/…`, `/preset-versions/{id}`,
`/presets/check`, `/codelists/read|build`, `/model-versions/{versionId}/names`, `/orgs/{orgId}/terms`.

Not built: see [known limitations](known-limitations.md#product-app-java-backend-worker) (Library).

**Acceptance** (cited as F10-AC1…):

- AC1 A library editor copies "As modelled" as a patch, changes three Settings, previews on the Duplex and sees the
  changed lines beside the editor.
- AC2 Publishing with problems is impossible; publishing creates version n+1 and older versions are read-only.
- AC3 A BoQ version saved with preset version 1 still shows version-1 numbers after version 2 is published.
- AC4 Importing an xlsx code list with 3 levels builds the hierarchy and reports duplicates.
- AC5 Importing an xlsx with an "Opis" column fills the item texts; an item text with `{thickness}` reads with the
  preview model's value, and the published classification's lines carry the filled text in the sheet and the Excel.
- AC6 A member without library rights can view and pick org presets but sees no edit actions; the API returns
  `403` on edits.
- AC7 Cloning "As modelled" as "Based on it" stores only changed answers and a later system version shows up in
  the clone; "Independent copy" does not change.
- AC8 A rule set downloaded as Excel, with three answers changed and uploaded back, shows exactly those three
  changes for review; a wrong answer is reported with its sheet, row and column.

## F16 Setup wizard

The short path to a firm's first rule set, classification and company dictionary, as ordinary Library presets,
on a model the user can see. "As modelled" alone measures with no market's conventions (walls in m², every
opening deducted, no excavation, no reinforcement estimate) and no codes or item texts; the full Library asks a
lot before the first useful result. The wizard adds no engine behaviour: it puts the existing editors in order,
asks the essential questions with suggested answers and shows each answer's effect.
Code: `apps/app/app/(app)/[org]/setup`, `apps/app/src/features/setup`.

1. **On first start, required** (P18, FL-1, Q57): right after creating the org the owner goes into the wizard, and
   until it is finished every org page except the settings and the wizard leads to it (`setup-gate.tsx`,
   TF-139). Members invited later never run it; meanwhile they work with the system presets and see "Your firm's
   setup isn't finished yet". Who runs it: owner, admin, library editor.
2. **From the Library home** (F10 §1): **Guided setup**, always available. Running it again makes new drafts and
   never overwrites published versions.
3. **On a BoQ generated with system presets only:** a dismissible one-line hint in the sheet, "These numbers use
   the neutral 'As modelled' rules. Set up your firm's rules →" (`system-rules-hint.tsx`).

**Layout.** One screen (`/{org}/setup`): the step, and beside it a preview of the chosen model's BoQ lines under
the current answers, changed lines highlighted (the F10 §6 preview). Each step has a "NO. 0n — STEP" label, a
display title and a shape, and one progress line that step 1's screens move too (C-37). Plain words only: no
"slot", "patch", "classification map" or IFC class names on screen.

**Step 0, start.** A choice first (C-35, D134):
- **Use the suggested setup and start** finishes in one click: nothing is copied into the Library (no company
  preset is used), new projects keep As modelled and the global seed.
- **Make it ours** opens the steps. Pick a model to try it on (optional; it starts on the person's sample project
  when they imported one, C-34, P70, else offers "Import a sample project"; examples are not offered, C-42), the rule set to start from ("As modelled" by default, or any system or org
  rule set; no market is built in, P35), and the names of the three drafts it creates: a rule-set patch, a
  classification and a company dictionary. On Free (`libraryOrgPresets` 1 per kind) this fits exactly; a kind the
  org already has is continued in a new draft of that preset instead (no `402`).
- **Start from a BoQ you made** (D-39, D180): `POST /orgs/{orgId}/setup/from-boq` makes the three drafts from
  that BoQ's inputs (the rule set as a patch of its version, the classification and dictionary as copies; a kind
  the org has is continued) and adds its project's name answers to the dictionary draft. Nothing is published.

**Step 1, how you measure.** The screens are derived from the starting rule set's data, never from a list in the
frontend (P42, CLAUDE.md rule 3), so a new switch or a re-marked slot changes the wizard with no frontend change:
- **1a, what your BoQ includes:** every top-level yes/no slot that is the `enabled` value of at least one item,
  calculated item or by-hand item becomes a checkbox on one checklist, grouped by the rule set's sections,
  labelled with the slot's `label` and `question`, preselected with the starting answer. Slots marked
  `setup: "skip"` are left out (in As modelled: `include_proxies`, `include_non_physical`, `measure_terrain`).
- **1b, details for what you switched on:** each switch turned on gets a screen with its follow-ups (`dependsOn`):
  working space and formula for excavation, kg per m³ for reinforcement estimates, and so on. A number follow-up
  whose current value is 0 has no suggestion and must be filled in (0 kg/m³ is never meant).
- **1c, how the main items are measured:** slots marked `setup: "<step id>"`, one screen per entry of
  `setupSteps`, in order, follow-ups underneath. As modelled's steps: `walls` (`wall_unit`, `wall_surface`),
  `wall-openings` (`wall_opening_mode`), `slab-openings` (`slab_opening_mode`), `roofs` (`roof_surface`),
  `windows-doors` (`window_measure`, `door_measure`) and `layout` (`lines_by_storey`).

Screens use the Settings tab's controls with formulas behind a closed "Formulas (n)"; slots no rule reads are not
asked. Each answer shows its effect in the preview ("Walls, Exterior - Brick on Block: 267.16 m² → 112.40 m³").
"All settings…" opens the same draft's full Settings tab. A rule set without `setupSteps` still gets 1a and 1b,
and 1c lists its sections with links to the full editor; a patch inherits its parent's markers and may change
them. Project-scope slots (renovation scope, demolition) are not asked.

**Step 2, item numbers and texts** (C-36b). One row per BoQ item the step-1 answers switch on (`enabled` true or
unset): those with lines in the preview first, with their line count, the rest under a closed "Not in this model".
Each row takes an item number from the classification draft's code list; **Suggest codes** (the Library's matcher
on the row's label) is accepted one by one or all at once; the wizard writes one map rule per row
(`match: {ruleId}` → code), and the map's `onUnmapped` is `"flag"`, so rows left without a code show under
"Unclassified" without questions. Under a chosen code, the preview's filled item text. Without a code list the step
leads to the Library ("Import your code list…").

**Step 3, names.** With a model only: the names that change a line on the preview model (the preview's name
questions a rule reads whose elements feed a line, `PreviewResult.names`), with suggested terms as one-click
answers into the company-dictionary draft. "Skip" leaves them as questions on the first BoQ.

**Step 4, review and publish.** A plain-words summary built from the editors' story sentences, the engine check of
each draft with links to the step that fixes a problem, and a reminder that the BoQ contains only what the models
contain (work not modelled is added as manual lines, P15). **Publish all** publishes the drafts with the note
"Initial setup", stars them and marks them default for new projects (F10 §11); an unchanged rule-set patch is
archived instead of published, so new projects keep As modelled. It is refused while Library approval is on
(`409 library_approval_required`). "Apply to project X" sets the preview project's defaults (no revision changes,
BR-07), offered only to someone who may edit that project (D319). A failure after publishing is shown and Publish
all can be pressed again.

**Leaving and resuming.** Progress is in `Org.setup` (status, step, preview model, the three draft ids;
`GET`/`PUT /orgs/{orgId}/setup`). The drafts are ordinary autosaved Library drafts; coming back opens the step the
user left; finishing sets `completedAt`. There is no "dismiss": the fastest way out is the suggested answers. A
second admin sees "Setup in progress by {name}" with **Open** (the same drafts, F10 ETag rules) or **Start
separately** (copies of the three drafts, whose starter they become; C-36, D138). Steps 2 and 3 preview with the
wizard's drafts (TF-133) within 3 s of an answer (TF-134) and show item texts (TF-136). Past the processing limit
(`402` on preview) the wizard keeps working without the preview and says why (BR-61).

Not built: see [known limitations](known-limitations.md#product-app-java-backend-worker) (setup wizard); reading
an old BoQ workbook to suggest the code list, item texts and answers is on the [roadmap](roadmap.md) (Q23).

**Acceptance** (cited as F16-AC1…):

- AC1 A new owner finishes the wizard on the sample Duplex in under 15 minutes (checked with a person new to the
  app), with walls in m³, an item list with item texts and the Duplex names answered.
- AC2 Every setup answer changes the preview within 3 s on the Duplex, with the changed lines highlighted.
- AC3 After "Publish all", a new project's BoQ uses the three presets with no further choices, and its Excel shows
  the item numbers and filled item texts.
- AC4 Leaving at step 2 and coming back the next day reopens step 2 with step 1's answers kept.
- AC5 A Free-plan org finishes the wizard without hitting `libraryOrgPresets`.
- AC6 A new owner cannot reach the dashboard, projects or Library before finishing (settings stay open); "Use the
  suggested answers" on every step finishes in under three minutes.
- AC7 Changing which slots are `setup` in the system rule set, or adding an item-switching yes/no slot, changes
  the wizard's screens with no frontend change.
- AC8 Starting from "As modelled", the wizard shows the checklist of its item switches (less the `setup: "skip"`
  slots), a detail screen only for switches turned on, and one measuring screen per `setupSteps` entry.
- AC9 Turning on reinforcement estimates cannot be finished without kg per m³ for slabs, walls and footings.

## Ease of use (P72)

What the [ease-of-use plan](ease-of-use-plan.md) changed, on every editor; the words follow DEC-414 (*Measuring
rules*, *Item lists*, *Names*, *Meaning*, *Owner: built in / your firm / this project*, *Built on*):

- **Library home**: a "Your firm's standard" strip (measuring rules, item list, names: what each decides, its state,
  one next action); columns **Owner** and **Reference**; a rule set built on another shows "Built on {parent} vn".
  A new rule set starts built on As modelled (DEC-421); on a built-in rule set's row the action is **Start your
  rules from this**, "Independent copy" in the row menu.
- **Preset page**: one draft strip ("Draft · saved · n problems · Publish version n"); check problems in words with
  a link to their place (DEC-420, `features/library/problems.ts`); "Update to version n" instead of rebase; the
  preview starts on the person's last model or their sample.
- **No code on the everyday path** (DEC-417): line texts and item texts edit as words and value pills
  (`library/shared/template-editor.tsx`, "Show as stored" for the raw text; Insert also offers "Your name for the
  type (from Names)"); "From a question" instead of the slot toggle; "Also split by", band edges and element kinds as
  pickers; regex last ("advanced: a pattern"); meanings picked and shown by their words, ids under "Technical names";
  a map rule's priority as "This rule wins over the table / The table wins".
- **Names in the model**: **Name it…** makes a meaning from the typed words and assigns the name in one step.
- **Deep links** (DEC-418, `features/library/links.ts`): `?question=`, `?item=&part=`, `?code=`, `?name=`,
  `?meaning=`, `?tab=`; the sheet's "Where this line comes from" and the BoQ's Inputs tab use them.
- **Wizard**: "Start now with neutral rules" (DEC-416), the three names folded, the item list imported in place on
  step 2, "Finish setup" on step 4.

## Using the editors

How the three editors read to a user. Each preset's page has **Edit**, **Versions** and **Where used**, and a menu
with Edit details, Star, Make a copy / Clone, Archive, Download as Excel and Upload from Excel (F10). A system
preset is never changed: **Make a copy** puts an editable copy in the company Library.

### Rule sets

A rule set decides which elements become which lines, in which unit, what is deducted and how lines are split.
Nobody writes one from scratch: **As modelled** has every item, and everything a measurement standard decides is a
**question** with a neutral answer; a firm's rule set is As modelled plus its answers.

| Tab | For |
|---|---|
| **Your answers** (Settings) | The questions, by section; the "In this BoQ" checklist first; formula questions show their ready-made answers, the formula only with "Custom formula" or "Show the formula" (DEC-417). "In this BoQ / Not in it" lists the optional items the answers switch; follow-ups sit indented under their question; formula questions offer ready-made answers with the formula shown and editable ("Custom formula"); "Used by" links the items an answer feeds; a changed answer shows **your answer** and **use default**; **Only my answers** |
| **BoQ items** | Every item in three groups: **From the model**, **Calculated from other items** (formwork, paint, estimates), **Entered by hand** (site setup, provisional sums). A sentence on top says what the item does; then four steps: what is measured, how, how lines are split, what each line says; **More options** for the rest. A field takes a fixed value or a question's answer (the **slot** button). Inherited items: **Change in this set**, **Leave out of this set**, **Back to inherited** |
| **Advanced** | About and defaults ("based on", never a compliance claim), **Left out of this BoQ**, **Questions setup** (sections, every part of a question, **+ New question**), JSON |

Formulas read with names in brackets (`([Length] + 2 * [Working space]) * [Height]`); **Names** lists what a
formula can use, **fx** the syntax. Change an item only when no question covers what is needed.

First rule set: Library › **New rule set** › start from **Changes on a rule set** › As modelled; answer the
Settings sections from the firm's own rulebook; preview; fix problems; **Publish version 1**; pick it in a BoQ's
**Setup** and **Generate**. To work to a standard, answer the sections it covers from a licensed copy and write it
in "based on"; never paste a standard's text ([standards and licensing](../domain/standards-and-licensing.md)).

When something looks wrong:
- **The draft lists problems**: a misspelled name in a formula, an item reading from one that no longer exists, an
  answer out of range, a question in a missing section. Each names its place.
- **Questions after generating**: "not measured by any rule" means no item takes those elements; a double-count
  question means two items claim the same ones; name questions belong to dictionaries.
- **A flagged line**: a value was missing on some element; the item's "When a value is missing" decides.
- **An unexpected number**: open the line: formula with values, answers used, every element with its share; the
  BoQ's Log explains each step.

### Classifications

A classification puts a **code** on every BoQ line (`D.01 External walls`) and never changes a quantity (BR-02).
It is a **code list** (the codes and their tree: an official list, the firm's cost codes, a client's chapters) and
a **map** (which line gets which code, mostly one code per BoQ item). A BoQ can carry several; the sheet groups by
the first (**Group by** switches it), and the Excel nests sections and subtotals by its full code path (TF-054),
with a code and title column per classification on the Lines sheet.

| Tab | For |
|---|---|
| **Which item each line gets** (codes per line) | One row per BoQ item of a chosen rule set (items of rule sets based on As modelled are shared). **Code** (red if not in the list), **Split by** inside / outside, material or element type, "same code as its source line" for calculated items, **Suggest codes**. Under each row, what else decides its code, in the engine's order; rules for any line are listed once above the table |
| **Items** (code list) | The tree (parents from a separator or per code), **+ child**, item texts (F10 §13), **Import from Excel or CSV** (sheet, header row, code/title/description columns, hierarchy from codes, a parent column or a level column, extra columns kept, add or replace), **About this list** (publisher, levels, licence) |
| **Advanced** | **Rules by condition** (which lines, which code or a lookup, priority: table rows 5, split rows 6, so 7 wins), where codes come from (the project's answer, the map, optionally a code already on the IFC elements), what happens when nothing gives a code, JSON |

The explanation at the top counts how many kinds of line always get a code, only in some cases, and none. It is
worked out without a model (conditions are shown, not checked); **Preview** or a generated BoQ shows actual codes.
Licensed lists (OmniClass, MasterFormat, UniFormat) are never pasted in; Uniclass is fetched on the user's machine
(`npm run import:uniclass`).

When something looks wrong:
- **Lines under "Unclassified"**: no rule gave a code. Pick one in the table or set a default; with "is asked
  about", each line is a question whose answer applies to later runs (Project › Decisions).
- **A wrong code**: read what is under the item's row; a rule by condition of higher priority may win.
- **Two equal rules disagree** (a classification conflict question): answer it or change a priority.
- **"Mixed line"**: a rule looks at a value that differs within one line; split the line by that value in the rule set.
- **"The code contradicts the model"**: a rule's check failed (a party wall coded internal that the IFC marks
  external); the line keeps its code.
- **"Code not in the code list"**, and draft problems: duplicate codes, a missing parent, a map pointing at another
  list, an unreadable condition.

### Dictionaries

Names in models are free text ("BETON MB30", "Gipsana ploča", "Z-25"). A dictionary says what they **mean**, as
**terms** with ids like `concrete.in_situ`, so the same rule set works on any office's models in any language. It
measures nothing itself. It can also read values out of names (a thickness in "Wall 25cm", a strength class in
"C30/37"). The most specific layer wins (project answer, project, company, global); how names are matched and
resolved is in [rules and libraries](../architecture/rules-and-libraries.md). A firm never edits the global
dictionary: it adds the name to a company dictionary, which is asked first.

| Tab | For |
|---|---|
| **Names in the model** | The usual way to fill one: pick a processed model version; materials and type names with counts, meaning, which dictionary says so and how it matched. Not understood first; **worth answering** marks those a BoQ would ask about. Pick a meaning per row, or select several and give one meaning, optionally **as every name starting with "…"** or **only on** some kinds of element. "Suggestion" matches the name's words to the terms |
| **Name rules** (entries) | Every entry, with a sentence on top: which names (material, type name, property…), is exactly / starts with / contains / matches a pattern (RE2, at most 500 characters), case and accents, **Only when**, the meaning |
| **Meanings** | The terms it defines as a tree: name, what it is, **A kind of** (a rule on "kind of concrete" also takes screed), id, translations, values, links (bSDD URI), retired |
| **Advanced** | **Values read from names** (a pattern with named parts, what each part gives, overwrite or not), about (layer, languages), JSON |

First dictionary: upload a model; Library › **New dictionary**; Names in the model; pick meanings; publish; add it
under **Dictionaries** in the BoQ's Setup.

In a BoQ, a name nothing explains is an "unknown name" question; it blocks only when the current rules or
classifications use that kind of name. The answer is a project decision; it can go into the project dictionary,
and a library editor can **Promote…** it to the company dictionary. Up to three fitting terms are offered (by
label, translations and `aliases`, and the elements' IFC data); **Not relevant** answers with `unspecified`. An org
can also opt in to proposals from bSDD and from an operator-run name suggester (`BOQLET_NAME_SUGGESTER_URL`) once
the platform admin allows each source (D-06b, D-07, E-29, D154, D210): offered with a reason and confidence, never
applied without a click.

When something looks wrong:
- **A name means the wrong thing**: its row's **Known from** names the dictionary; give it the right meaning in a
  more specific layer, or change it there.
- **"Unknown meaning"** on an entry: it points at a term no dictionary defines; pick one or add it under Meanings.
- **A pattern matches too much**: patterns come after exact names and "starts with"; anchor it or add **Only when**.
- **A value read from a name is ignored**: the model's geometry already gives it, and wins unless the reader
  overwrites.
- **Draft problems**: an entry id used twice, a condition the engine cannot read.
