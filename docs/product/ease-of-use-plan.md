# Ease of use: plan for the UI

**Status: built (P72, 2026-12-13)**, decisions DEC-414–DEC-421; what was left out or is approximate is in
[known limitations](known-limitations.md) (Ease of use). Written as the proposal below. The owner's verdict after using the pilot: boqlet already has what
firms need, but the learning curve is steep. The Library is the hardest part: what rule sets, classifications
and dictionaries do, where a thing is set, and the regexes, formulas and dotted ids (`concrete.in_situ`,
`wall_opening_mode`) that show on screen. This page is the analysis and the plan. It **adds and removes no
feature**. It changes words, order, defaults, what is open by default, entry points and explanations. The one
addition is a first-run guide for the happy path, which the owner asked for.

Where the analysis comes from: a read-only review of every signed-in screen against its code and its English
strings (`apps/app/messages/en`), in five areas. The app was not run with a person; section 9 says how to check
the result. File paths are relative to `apps/app/` unless they start with another top folder.

## 1. Who it is for

Two people, both new to boqlet:

- **The estimator** at a 10-person design firm. They know BoQs and Revit or ArchiCAD, but not IFC internals,
  JSON, regexes or formula syntax. They have 30 minutes and want a first BoQ of their own model that reads like
  their firm's.
- **The office standards lead** at the same firm. They know how the firm measures ("walls in m³, openings over
  0.5 m² deducted") and have the firm's item list in Excel. They have to put both into the Library.

Every change below is judged by one question: can this person do it without asking anyone and without typing
syntax?

## 2. What makes it hard (the findings)

Ranked by how much each one blocks the two people. These are causes; section 4 onward has the changes.

| # | Finding | Where | Weight |
|---|---|---|---|
| F1 | **Nothing leads from a line to where it is decided.** A line's text, code and unit come from a rule set, a classification, a dictionary or an edit, and the sheet never says which. The only deep link into the Library is a rule-set question (`?question=`, `boq-sheet/how-calculated.tsx:217`). The BoQ's Setup tab doesn't link to the presets it uses (`setup-tab.tsx`). | sheet, line detail, Setup tab | high |
| F2 | **One thing has many names.** Rule set: "rules", "rule set", "How you measure", "presets". Classification: "item list", "Item numbers and texts", "code list", "Classifications", "Teach codes". Dictionary: "names dictionary", "company dictionary", "Names", "layer". Also "Based on" carries three meanings, "Measured as" three, "Item / Item code / Section / code" one. The wizard uses plain words and the Library doesn't. | everywhere | high |
| F3 | **Ids and syntax are shown as if they were words.** <ul><li>Term ids `concrete.in_situ` in the dictionary editor, the classification's "Split by" options ("Door T2 (new_term)") and pickers that store and show the id (`names-tab.tsx:116`).</li><li>Question ids ("Stored as `wall_opening_mode`").</li><li>Map-rule ids and priority numbers 5/6/7.</li><li>Hints that are code: `IF(p.lines_by_storey, storey, "")`, `3.5, p.high`, `Pset_WallCommon.FireRating`, `UNDER(material, "concrete")`.</li><li>Engine check problems in raw engine English ("slot wall_opening_mode: answer 2 is outside the allowed range", `engine/ifc_boq/presets.py:296-430`).</li></ul> | Library editors | high |
| F4 | **Formulas and templates are typed, even when a choice exists.** <ul><li>A formula question shows its formula box even when a ready-made answer is picked.</li><li>A rule's line text is one text box with the stored template, e.g. Doors: `Door{expr: IF(family_name = NULL, "", " " + family_name)}…`.</li><li>"Reads as" doesn't understand that form (the `GLUED` pattern, `rule-set/item-story.tsx:37`), so it shows the formula too.</li><li>Classification "rules by condition" need a formula and a priority number.</li></ul> | rule set, classification | high |
| F5 | **Regex sits among the everyday choices.** "matches a pattern (regular expression)" is one of four equal match kinds in the dictionary, and "matches regex" is a comparison in item conditions. The everyday need (all names starting with "…", only on walls) has a plain form that is less visible. | dictionary, rule set | medium |
| F6 | **The Library has no path through it.** The home is a table of presets with layers. Nothing says that a firm needs one of each kind, in what order, or what "done" looks like. The empty state names the wizard without linking to it. Create defaults to **Empty** for a rule set, which leads to a dead end ("no questions yet"). "Make a copy" on As modelled makes an independent copy, which never receives later updates, while the docs recommend "Changes on". | Library home, Create | high |
| F7 | **Everything is open at once.** <ul><li>As modelled has 71 questions in 13 sections and 51 items. The persona meets all of them.</li><li>The line detail has up to 13 open sections.</li><li>The BoQ workspace has 9 tabs in build order (`boqs/[boqId]/page.tsx:44`): Setup is 7th, Log 6th.</li><li>New project shows presets, layers and version pins to someone who needs none of them.</li></ul> | many | medium |
| F8 | **The first run is in the wrong order.** Setup is required before the first project (P18). So "Make it ours" can only preview on a sample, never on the firm's own model, and the landing page promises a different order (upload → choose how you measure). | onboarding, wizard | medium (owner decision) |
| F9 | **Questions use engine words.** <ul><li>Raw `IfcBuildingElementProxy` (friendly names exist in `models.json report.classes`).</li><li>"claimed by 2 rules", "map rules … with priority 7".</li><li>"Term".</li><li>No answer says what it will do, although the guide promises it.</li></ul> | Questions tab | medium |
| F10 | **Help explains the parts, not the tasks.** `/help` has no section on the Library or on "how do I make a line read differently". "Help with this page" exists only on Questions and Billing. | help | medium |

### Worked example: "Door 2 Door CI30 double" should read "Door T2"

This is the owner's case. It shows F1 to F4 together. Today there are four routes:

1. **Overwrite the description in the sheet.** It takes ten seconds and is kept across model versions, but only
   in this BoQ.
2. **Dictionary.** In Meanings, add a meaning (it starts as category *material* with id `new_term`), name it
   "Door T2", and change its category to *kind of element*. Then, in Names in the model, show "all names" (door
   names are hidden as "rarely need a meaning"), and pick the meaning in a field that shows ids.
   **The line still reads the same**, because the Doors line text prints the model's family and type names, not
   meanings. It also takes route 3 or 4.
3. **Rule set.** Make a patch on As modelled, open BoQ items › Doors › Change in this set, and in Line text
   replace the template by hand with `Door {element_type}`. "What it is" is not one of the Insert buttons
   (`rule-set/item-forms.tsx:205`). A door type with no meaning then prints "Door -", unless you write
   `{expr: COALESCE(element_type, type_name)}`.
4. **Classification.** Add a code "Door T2", write its item text, then in Codes per line split Doors by element
   type (which needs route 2's meaning anyway). The alternative is a condition `keys.type_name = "Door CI30 double"`
   with priority 7.

Everything needed exists. Finding it and typing it is the problem. Section 5.3 turns this into one dialog over
the same data.

## 3. Principles for the changes

1. **Start from where the person is.** Every Library setting that shapes a line is reachable from that line.
2. **One word per thing**, the same in the wizard, the Library, the BoQ and the help (section 4).
3. **Words first, code on request.** Ids, templates, formulas, regexes and JSON stay available behind a
   "Show as stored" or "Advanced" toggle that is closed by default. The stored data doesn't change.
4. **Choose before you type.** Where a list exists (meanings, element kinds, questions, ready-made formulas), the
   control is a list. Typing is the fallback.
5. **Show the next step.** Each Library screen says what it is for in one sentence, and what comes after it.
6. **Nothing hidden that matters** (design principle 7): folding something away is fine; making it unreachable is
   not.

None of this touches the engine's rules (CLAUDE.md rules 1–11). Frontend readers that show stored syntax as words
are read-only, and the engine still evaluates everything (rule 4).

## 4. One vocabulary

The screen word comes first. The technical word appears once in parentheses on a screen's first use, and in
Advanced. The data model's names don't change.

| Concept | On screen | Not on screen any more (except Advanced) |
|---|---|---|
| Rule set | **Measuring rules** (rule set) | preset, patch, extends |
| Classification | **Item list** (classification): item numbers, groups and item texts | code list, map, "Teach codes" |
| Dictionary | **Names** (dictionary): what the names in your models mean | layer, term, entry |
| Term | **Meaning** | term, `id` |
| Dictionary entry | **Name rule** ("'Beton C25' means Concrete") | entry |
| Slot / parameter | **Question** and **your answer**; the Settings tab is "Your answers" | slot, setting, `p.` |
| Rule item | **BoQ item**: *from the model*, *calculated*, *entered by hand* (the same three everywhere, also in Versions › Compare) | item rule, derived, manual items, lines from other lines |
| Layer | **Owner**: *built in* / *your firm* / *this project* | layer, system, org, organisation, company |
| Patch / "Based on it" | **Built on {name}** | patch, clone, based on (parent) |
| `basedOn` free text | **Reference** (e.g. the rulebook it follows) | based on |
| Rebase | **Update to version n** | rebase, "on top of" |
| Revision | **BoQ version** | revision |
| Code (on a line) | **Item** (number + text) | section (except for groups), code |
| `family` (quantity family) | **Quantity type** | measured as |
| Group by rule | **By BoQ item** | measured as |
| Line text of a rule | **Line text** | measured as |
| Decision | **Answer** (project page "Answers") | decision |
| Promote / accept | **Use in all projects…** / **Make it the firm's answer…** | promote |

The work: change the strings in `apps/app/messages/en/*.json` and `sr`, change two component labels, and update
`docs/development/design.md` (UI text) and the Serbian glossary with this table.

## 5. The Library (the focus)

### 5.1 Finding things: the Library home and entry points

| Change | Detail | Files |
|---|---|---|
| **"Your firm's standard" strip** on the Library home | Three rows: *Measuring rules*, *Item list*, *Names*. Each row has one sentence on what it decides ("Changes the numbers" / "Never changes a number" / "Lets rules understand any model's names"), its state from existing data (none yet / draft with n problems / version n, default for new projects) and **one next action** (Set up · Open · Fix 2 problems · Publish). Below it, the table as today. | `library/library-list.tsx`, `app/(app)/[org]/library/page.tsx` |
| Rail label | Library gets a sub-label or hint: "Measuring rules, item list, names". The rail stays collapsed by default (built: opening it on a first visit took 180 px from the sheet; collapsed, the tooltip shows the label and the hint). | `components/shell/rail.tsx`, `shell.json` |
| Empty Library | Buttons for **Guided setup** and **New …** instead of a sentence. | `library.json home.empty` |
| **Deep links into the editors** | Add `?item={ruleId}` (rule set › BoQ items › that item, step 4 for `&part=text`), `?code={code}` (classification › Code list › that code's item text), `?name={raw}` and `?meaning={termId}` (dictionary). This is routing only: the editors already open on `?question=` and `?tab=`. | `library/preset-page.tsx:468`, `preset-editor.tsx:29`, the three editors |
| **BoQ Setup tab links** | Each chosen preset gets "Open" (and "Change how lines are measured / coded / named →"). Version pins, ordering arrows, per-model scope and discipline fold into "Details". | `boqs/setup-tab.tsx` |
| Project "Library" | Renamed **Project changes**, with one sentence: "Most projects need none; name answers from Questions land here." | `projects.json header.sections`, `library.json home.projectIntro` |
| Search | The command palette finds BoQ items, codes, meanings and questions by label, opening the deep links above. The palette exists; this only adds these to it. | `components/shell/command-palette*` |

### 5.2 Understanding what each part does

| Change | Detail |
|---|---|
| **One sentence per editor, with an example** | Measuring rules: "Which elements become which BoQ items, how they're measured and what each line says. Start from *As modelled* and change only what your rulebook says differently." Item list: "Gives every line an item number and the text you print. Never changes a quantity." Names: "Says what the names in your models mean, so 'Beton C25' is measured as concrete and 'Door CI30 double' can read 'Door T2'." The current story paragraphs (precedence order, layers, the four code sources) move into a closed "How it decides" fold. |
| **A "How a line is made" picture** | The same four-step strip in the help page, the Library home and the line detail: *model element → Names (what is it?) → Measuring rules (which line, how much, what it says) → Item list (which item number and text) → your edits*. One line traced through it. |
| **Create defaults** | A new measuring-rules preset starts **built on As modelled**, latest version, labelled "recommended: you only answer what differs". "A full independent copy" comes second and "Blank (experts)" last. Notes and Reference fold into "Details". On the As modelled row, "Make a copy" becomes **"Start your rules from this"** (patch); "Independent copy" moves to the row menu. |
| **Settings tab order** | The "In this BoQ / Not in it" checklist comes first (the wizard's step 1a already builds it from the same data). Then the sections that change the most numbers (walls, openings, slabs), then the rest. "Only my answers" stays. |
| **Draft state in one strip** | "Draft · saved · 2 problems · Publish version 4", instead of the toolbar line, the status-bar text and the problems box. |
| **Readable check problems** | The engine's preset check gives each problem a code and its parameters (as the run messages already do, C01–C04). The app writes it in words and links it ("The answer to 'Openings deducted' is above the highest allowed (1) → open the question"). This is a small engine and contract change; it doesn't change what is checked. |
| **The Excel workbook as a first-class route** | "Prefer Excel? Download the questions" in the Settings intro and on Create, saying where you upload it back. It is the most familiar route for the standards lead and is hard to find today. |
| **Preview on by default** | Preselect the sample project or the last model used, and turn on "Follow my changes". When there is no model: "Pick a model to watch your lines change as you answer." |

### 5.3 The line → Library bridge: "Where this line comes from"

This one change answers F1 and the door case. It is a compact block at the top of the line detail
(`boq-sheet/line-detail.tsx`), one row per part, built from data the line already carries (`ruleId`,
`codes[system]` with its source, `edit.fields`):

| Part | Says | Change it (existing capabilities) |
|---|---|---|
| **Text** | "From the BoQ item *Doors* (its line text, with the model's family and type name)", or "Item text of 30.1 in *Firm items*", or "Edited in this BoQ" | **Rename…** opens one dialog with three scopes, each saying what it affects: <br>• *Only in this BoQ*: the existing description overwrite.<br>• *Every BoQ: this door type*: creates or picks a meaning labelled "Door T2" in the firm's Names for the type name (the existing Names-in-the-model assignment and "+ New meaning", category from the field), and makes sure the BoQ item's line text or the code's item text prints the meaning where there is one and the type name otherwise. This is a draft change shown before it is saved, published as usual.<br>• *Every line of this item number*: opens that code's item text (`?code=`). |
| **Item** | "30.1 Internal doors, set by the BoQ item" / "by the rule *Doors by fire rating*" (its label, not its id) / "your answer" / "from the model" | **Move to another item** (the existing edit) · **Change for every BoQ** (`?code=` or the map rule, `?item=`) |
| **Unit** | "m², from the BoQ item *Walls*" | **Change here** (the existing edit) · **Change in the rules** (`?item=…&part=how`) |
| **Quantity** | the source in words and "How it is calculated" (exists) | the existing question links; **Edit the quantity** (exists) |

The "Every BoQ" scope writes nothing new to the data model: a dictionary entry, a meaning and a line-text or
item-text blank are what route 2 + 3 do by hand today. Two things need an owner decision before they are built
(section 10, Q1):

- the template the dialog writes: `{expr: COALESCE(element_type, type_name)}`;
- what happens when two model types get the same meaning. Today they stay two lines, because the line key holds
  the type name; merging them is a measuring change.

Also in the line detail:
- Fold "As written", "How its elements were measured" and the log into one closed "For checking" section. Keep
  Elements open.
- Fix the heading's inconsistency: after a description overwrite the sheet shows the overwrite but the heading
  still shows the item text (`line-detail.tsx:89`).

In the sheet:
- **Text origin on the Description cell**: a small mark, with its hint, for edited text and item texts. This
  explains why changing Group by changes every description (`boq-sheet/model.ts:132`).

### 5.4 No regexes on the everyday path

| Where | Change |
|---|---|
| Dictionary › Name rules › match kind | Order and labels: **is exactly** · **starts with** · **contains** · *advanced: a pattern (for experts)*. The pattern's example and RE2 hint show only when the advanced kind is chosen. |
| Dictionary › Names in the model | The existing multi-select with "as every name starting with …" and "only on" becomes the visible way to make one rule for many names, with a sentence above the table. |
| Dictionary › "Only when" | Element kinds as chips (like Names in the model's "only on"). The formula field moves behind "Write a condition". |
| Rule set › Narrow it down › comparisons | "matches a pattern (advanced)" goes last; element kind as the ClassPicker chips step 1 already uses, not a typed `IfcWall, IfcSlab`. |
| Advanced › Values read from names | Stays as is: it is the one place a pattern is the right tool, and it is already in Advanced. Add a one-line example in words above the pattern. |

### 5.5 No inline formulas where a choice exists

| Where | Change |
|---|---|
| **Formula questions** (Settings) | Show the ready-made answers only, with the formula as a muted readable sentence under the choice. The formula box opens with "Custom formula" or "Show the formula". |
| **Line text** (BoQ items, step 4) | The editor shows the readable form: words and value pills ("Door · *Family name, when filled in* · *Type name, when filled in* · *Storey, when 'Lines per storey' is yes*"), built from the existing template split (`templatePieces`). **Insert** adds a pill; a pill's menu sets "skip when empty" and the separator. The stored template is behind "Show as stored". Insert also offers **"What it is (from your Names)"** (`element_type`) and **"Kind of space"** (`space_type`), which the engine already prints as labels (E-14). The read-back learns the `IF(x = NULL, "", sep + x)` and `IF(p.q, sep + x, "")` forms. |
| **Item texts** (Item list › Code list) | The same pill editor in a proportional font. A "Show item texts" column toggle (off: one row per code) and a filter "codes without an item text". |
| **"Also split by"** | Chips of fields plus "only when *question* is yes", instead of the hint `IF(p.lines_by_storey, storey, "")`. |
| **Bands** | Edges as numbers or a pick list of number questions, not `p.high`. |
| **Item list › Rules by condition** | The form leaves first (BoQ items · tag · entered by hand), the formula condition last as "(formula)". Priority as a choice: **"This rule wins over the table" / "The table wins"** (writes 7 or 4, the same data). |
| **The "setting" toggle on item fields** | Renamed **"From a question"**, shown on hover or focus. When linked: "Follows *Lines per storey* (now yes)", as a link to that question. |
| **Formula fields** (where a formula is the only way) | "fx" becomes **Syntax help** and "code" becomes **Show as stored**. In Names, list answers and measured values first and fold lists and `WHERE` fields under "Advanced names". |
| **Manual lines** | "A number" is the default; "10 % of another line" through the existing line picker; the syntax help is closed. |

### 5.6 No dotted ids on screen

| Where | Change |
|---|---|
| Meanings | Show label and category; **Id** moves to "Technical names" and is made from the label (`slug(label)`, unique), which `new_term` already does in its own way. "+ New meaning" takes its category from context (a type name gives *kind of element*). |
| Meaning pickers (dictionary, Split by, Questions' "Search terms") | Pick and show labels; resolve to the id (`byLabel` exists). "Door T2 (new_term)" becomes "Door T2 · kind of element". The picker is labelled "Choose what it is…". |
| "A kind of" (broader) | A label picker, not a typed id. |
| Questions (rule set) | No "Stored as" hint outside Advanced. In Questions setup: "Stored as", "Stored name" and the preset Id fold under "Technical names", made from the label by default. |
| Rule and map-rule ids in text | Labels everywhere: Codes per line (`rule "t-x"`, `{id} → {code}`), the line detail's "map rule {id}", "Left out of this set: {ids}", the patch note's parent (`as-modelled` while loading → wait for the name). |
| Measurement family chips | Pass their labels (they fall back to `linear`, `planar` today). |

### 5.7 The setup wizard (the Library's front door)

- **Start screen:**
  - *Use the suggested setup* becomes **"Start now with neutral rules"**. Its bullets say what that means in
    plain words ("quantities as your model gives them, no item numbers yet, unknown names become questions").
  - *Make it ours* says it takes about 15 minutes and previews on a sample.
  - A line under both: "Most firms start now and tailor later from Library › Guided setup, on their own model."
- **"Make it ours" form:** the three name fields fold into "Names of what this creates (optional)". "Start from"
  shows As modelled as recommended, with the others folded.
- **Step 2 on an empty org:** instead of leaving the wizard for the classification editor, open the existing code
  import dialog in place (`classification/code-import.tsx` is a component), or say "opens the Library" on the
  button. "Teach codes later" becomes "Skip: no item numbers for now".
- **Step 4:** **"Finish setup"** instead of "Publish all", and "These become your firm's standard for new
  projects" instead of "presets".
- **Fixed now:** importing a sample from the wizard stays in the wizard (section 11).

## 6. The rest of the app (supporting changes)

Smaller and mostly wording. They follow the same principles and the vocabulary of section 4.

| Area | Changes |
|---|---|
| **New project** | Collapse "Library presets" into one line: "Measured with *As modelled* · Items: none · Names: 2 dictionaries · Change…". Code, client and address under "More details". |
| **Create a BoQ** | **Create and generate** is the primary everywhere (the BoQs list today creates without generating and lands on Setup). The name is prefilled ("{models} – {date}"). Rule set and item lists fold under "Measuring setup (project defaults) · Change", with one hint each; the dictionaries are shown read-only. |
| **BoQ workspace tabs** | Order: **Sheet · Questions · Inputs (was Setup) · Viewer · Exports**, then **Changes · Versions · Log** after a divider (Review stays first while in review). One verb, "Generate again" (not also "Regenerate"). Hints on Save version ("a locked copy you can send; work goes on") and Confirm ("final; read-only until reopened"). |
| **Run progress** | "Reading names", "Putting the models together", "Measuring into lines", "Adding item numbers". |
| **Questions** | <ul><li>Friendly element kinds instead of `Ifc*`.</li><li>Each kind leads with the decision ("Counted twice: 4 slabs fall under both *Slabs* and *Floors*. Which line should hold them?"); percentages and priorities go under Details.</li><li>Each option says its result.</li><li>Per row, the answer plus one other action; Dismiss and "Use in all projects…" go in the row menu.</li><li>Once answers wait, "Apply n answers (generate again)" stays visible.</li><li>"Info" becomes "Optional".</li></ul> |
| **Models** | After an upload: "{model} is ready · Generate a BoQ →" on its row. The input check leads with the outcome; technical checks are folded. |
| **Sheet** | "Measured as" is split into *By BoQ item* (group), *Quantity type* (column) and *Line text* (detail). A legend for the source marks (the share page has one; reuse it). An edit pencil on editable cells. |
| **Changes, Versions, Exports** | Plain legend for line matching. Versions gets a one-sentence explanation ("Generate = recalculate; Save version = freeze to send; Confirm = done"). Import edits gets its own heading. "Deleted" becomes "Excluded" in the import review. |
| **Dashboard** | While the firm has no own project, the "Start your first project" card comes before "Needs you". In the sample dialog, FZK Haus is marked "Recommended first". |

## 7. The first-run guide

Of the options (a forced tour, videos, a help centre, a checklist with short in-place steps), this plan
recommends **a checklist plus short in-place steps**. A long forced tour is skipped and forgotten; a checklist
shows where the person is and survives a closed tab.

**7.1 "Getting started" checklist** (a panel on the dashboard and the project overview, per person, until
dismissed; reopened from Help). Each step is ticked from existing data, not from clicks:

1. Upload a model, or import a sample (a project with a ready model version).
2. Generate a BoQ (a run exists).
3. Answer the blocking questions (none left on that BoQ).
4. Open a line and see how it is calculated (a line detail opened: the one flag stored per person).
5. Rename a line or give it an item number (a line edit or a published Item list).
6. Export Excel or save a version (an export or a saved version).
7. *For the standards lead:* set up your firm's standard (the Library strip of 5.1 is all "version n").

**7.2 In-place steps** (coach marks): one to three short notes the first time a person opens a screen. Each note
points at one control, can be dismissed, has "Don't show tips" and is never shown again once read. Steps:

| Screen | Points at | Says |
|---|---|---|
| Project overview | Upload IFC files | One file per discipline; reading takes a few minutes. |
| BoQ header | the primary button | It always shows the next step. |
| Questions | the first blocking question, then "Generate again" | boqlet asks instead of guessing; answers are kept for every new model version and apply when you generate again. |
| Sheet | the first line; then the Description cell | Open a line to see how it was calculated. Double-click to change it here. |
| Line detail | "Where this line comes from" | The text, item and unit each say where they come from, and where to change them for every BoQ. |
| Library home | the three-row strip | Your firm's standard in three parts; start with the first. |
| Measuring rules | a question card and Preview | Answer only what differs from the default; watch the lines change. |
| Item list | Import from Excel, then Suggest codes | Bring your item list; suggestions fill the rest. |
| Names | Names in the model › a row's meaning | Say what a name means once; every project understands it. |

**7.3 Help:**
- a "How a line is made" page (the picture of 5.2 with the door example);
- a **How do I…** page of short recipes, each with its route and its deep link: rename a line; measure walls in
  m³; deduct openings over 0.5 m²; bring my item list; give lines item numbers; teach a name; add work that
  isn't modelled; share with a client;
- "Help with this page" on the wizard, New project, the BoQ Inputs tab and each Library editor.

**Build:** a small `Guide` component in `components/` (anchors by `data-guide` attributes, a step store per
person in the existing user preferences, `prefers-reduced-motion` respected, the design's hint rules). The texts
go in a `guide` message namespace in `en` and `sr`. The progress of 7.1 comes from existing queries.

## 8. Order of work

Each phase is usable on its own and deploys on green.

| Phase | Content | Size (rough) |
|---|---|---|
| **1. Words** | The vocabulary of section 4; ids hidden where a label exists (5.6, frontend only); regex moved last (5.4); question texts (6); the small wording fixes. Strings and labels only. | 3–4 days |
| **2. Find it** | Library home strip, deep links, Setup-tab links, rail label, Create defaults (5.1, 5.2). | 3–4 days |
| **3. Where this line comes from** | The line-detail block and the scoped Rename (5.3), after the owner's answer to Q1. | 4–6 days |
| **4. No syntax** | Formula questions closed by default; pill editor for line texts and item texts; the condition and priority choices; label pickers (5.5, 5.6). | 6–8 days |
| **5. First-run guide** | Checklist, in-place steps, help pages (7). | 4–5 days |
| **6. Flow** | Wizard start and steps (5.7), New project and Create a BoQ, tab order, readable check problems (6). | 4–5 days |

## 9. How we know it worked

- The pilot measure "a person new to the app finishes the setup wizard on the Duplex in < 15 minutes"
  (overview) is checked with a person, before phase 1 and after phase 4.
- Three tasks timed with a person new to the app, with no help: *make the door line read "Door T2" in every
  BoQ*; *measure walls in m³*; *give every line an item number from an Excel list*. Today each needs someone to
  explain the Library.
- A check that no screen outside Advanced shows a term id, a `{expr:`, `p.` or a regex (a browser spec over the
  editors with the As modelled preset).
- The checklist's completion per step, read from the existing funnel (metadata only).

## 10. Open questions for the owner

- **Q1 The "every BoQ" rename (5.3).**
  - Is writing a meaning plus a line text that prints it (with the type name as fallback) the right reusable
    route?
  - Two model types with the same meaning stay two lines: is that fine, or should the rename offer "merge them"
    (a change to how lines are split)?
- **Q2 The setup gate (F8, P18, Q57).** Keep the required wizard before the first project, or require only the
  start choice (one click) and offer "Make it ours" once the firm has a model of its own? The second fits the
  landing page's order and lets the preview use the firm's model.
- **Q3 Vocabulary.**
  - Is "Measuring rules / Item list / Names" right for both markets? QS firms say "bill items" and "description".
  - The Serbian terms need the same choice.

## 11. Found along the way

- **Fixed:** "Import a sample project" in the setup wizard opened the new project, and the setup gate sent the
  person back to the wizard's first screen. The wizard now keeps the person in place, says the sample is being
  read, and uses it as the preview model once ready (`useImportSample` `stay`, `setup-wizard.tsx`).
- `rule-set/rule-set-editor.tsx:47`: the element counts per kind in BoQ items are hard-coded off (`counts`
  `undefined`), although the strings and the preview data exist.
- "Reads as" doesn't read As modelled's own line-text form (`item-story.tsx:37`, F4).
- The line detail's heading keeps the item text after a description overwrite (5.3).
- Strings: "+ own code for a element type" (`classificationEditor table.addValue`), `setup.items.intro` unused.
- Docs: [features-boq.md](features-boq.md) F06 §2 still describes the "status gutter"; overview FL-1 says
  onboarding offers a sample, but `/onboarding` doesn't.
