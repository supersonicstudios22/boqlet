---
title: BoQ revisions without retyping, comparing two model versions line by line
description: Why the second bill of quantities costs more than the first, what a line-by-line change report should show, and how stable element ids keep decisions alive.
date: 2026-12-15
key: boq-revisions-after-design-change
tags: [boq, revisions, change-report, ifc, globalid]
---

The first bill of quantities on a project gets the attention. The second one is where the time goes. Design moves on, a new model arrives, and somebody has to work out what changed, re-measure it, re-apply every judgement made last time, and explain the differences to the client. With a new model every few weeks during design, that can happen many times before tender.

This article looks at why revisions are expensive, what a good change report shows, how decisions can survive a new model version, and where stable element identity helps and where it lets you down.

## Why the second BoQ is the expensive one

A first take-off is slow but straightforward: measure everything, decide everything once. A revision is harder for three reasons.

1. **You have to find the change before you can measure it.** Designers rarely send a precise list of what moved. "Updated layouts on levels 2 and 3" is not a list.
2. **Every earlier judgement has to be made again.** Which material an unknown layer name meant, which wall the structural engineer owns, which line the client asked to exclude. If those decisions lived in someone's head or in a spreadsheet beside the take-off, they are retyped or forgotten.
3. **Someone will ask why the total moved.** A client or cost manager wants to see where an extra 14 m² of facade came from, not just that the number is different.

A tool that regenerates the BoQ from the new model solves only the first half of point 1. The rest needs the old and new versions compared, and the decisions kept outside the model.

## What a line-by-line change report should show

A useful change report answers four questions for every line: is it new, gone, changed or unchanged; by how much; why; and which elements are behind it.

### The summary

At the top, the counts:

- lines added, removed, changed and unchanged;
- elements added, removed and changed, per model;
- questions that are new and questions that were resolved;
- inputs that differ between the two runs (a new model version, a different rule set version, a new classification);
- how many small changes a threshold is hiding.

That last point matters. A new export often moves hundreds of lines by a fraction of a percent: rounding, a re-joined wall, a slightly different mesh. A threshold (boqlet uses 1 % by default, with one click to show everything) keeps the report readable without pretending those changes did not happen.

### The lines table

Grouped the same way as the BoQ, each line shows the change type, the quantity before and after, the difference and the percentage, and the cause. The causes boqlet records are:

| Cause | Meaning |
|---|---|
| Elements added | New elements now feed this line |
| Elements removed | Elements that fed this line are gone |
| Elements changed | The same elements, measured differently (size, material, type) |
| Rules changed | The measuring rules changed between the runs |
| Decision changed | An answer to a question changed |
| Line edit changed | A person's edit to the line changed |

A line can have several causes. The point is that "+14.24 m²" never stands alone.

### The elements table

Behind the lines sits a list of elements: GlobalId, model, change type, which fields changed, and which lines each one affects. In the 3D view the same information shows as colour: added, changed, and removed elements shown as ghosts from the earlier version. Clicking a changed element lists its lines from both runs with before, after and the difference.

## A worked example

An illustrative revision of a small residential building. Version A was saved for a cost check; the architect then moved a partition, enlarged two windows, added a door and two rooflights. The change report against version A might read:

| Line | Unit | Change | Version A | Now | Δ | Δ % | Causes |
|---|---|---|---:|---:|---:|---:|---|
| External wall, brick on block | m² | changed | 267.16 | 263.86 | −3.30 | −1.2 % | Elements changed |
| Internal partition, 100 mm | m² | changed | 412.60 | 398.10 | −14.50 | −3.5 % | Elements removed, elements changed |
| Paint to plasterboard | m² | changed | 712.68 | 683.68 | −29.00 | −4.1 % | Elements removed, elements changed |
| Doors, single flush, 900 mm | nr | changed | 14 | 15 | +1 | +7.1 % | Elements added |
| Rooflight, 600 × 600 mm | nr | added | | 2 | +2 | | Elements added |

A few things to read from it:

- The window count did not change, so no window line is listed. The two enlarged windows appear in the elements table as changed, and the wall line shows their effect: the larger openings came off the wall area.
- The paint line moved twice as much as the partition line, because paint is measured on both faces.
- The rooflight line is new. If version A had a manual allowance for rooflights, you now have two lines for the same thing, and the report is where you spot it.
- Every line that did not change is counted in the summary as unchanged, not repeated in the table.

Every number links back to the elements, so the conversation with the client is about two windows and one partition, not about a total.

## Carrying decisions across versions

The second half of a revision's cost is decisions. A good tool keeps them beside the model, never inside it, and applies them again on every run.

In boqlet, each question the engine asks gets an id built from its content, not a random number. A material name question is keyed by the field and the name ("material: BETON C25"), an unmatched element question by its IFC class and type name, a missing value by the rule and the element's GlobalId. The same situation in a new model version produces the same id, so the stored answer applies again and the question is not asked twice. Only genuinely new questions appear.

The same goes for edits. A person's change to a line (a corrected quantity, a different description, a move to another section, an exclusion) is stored against the line's key, which is built from the rule that made it and the values it splits by. Edits carry over to the next working version, show as edits, and appear in the change report when their line changed.

Two safety nets stop carried edits from going stale silently:

- If the model moves a line's engine quantity by more than 0.5 % under a quantity edit, the edit is marked and you are asked whether to keep it or restore the measured value.
- If a line an edit belongs to no longer exists, the edit becomes a question instead of disappearing.

## Stable element identity, and its pitfalls

Matching elements between two model versions relies on the GlobalId, the permanent id every IFC element carries. When it works, it is the reason a change report can say "this wall got longer" rather than "one wall was deleted and another created".

It does not always work. A GlobalId can change when:

- an element is deleted and redrawn instead of edited;
- a wall is split into two, or two are joined into one;
- elements are copied from another file or another part of the model;
- a model is rebuilt, or exported from a detached copy;
- an exporter or export setting does not keep ids from one export to the next.

The result is a report full of "removed" and "added" elements for things that merely moved. boqlet watches for this: when more than half of a model's elements were removed and more than half of its new ones were added, the summary warns that the GlobalIds were probably regenerated by the authoring tool.

Two less obvious consequences are worth knowing:

1. **Missing values follow the element.** An answer to "this door has no width; what is it?" belongs to that door's GlobalId. If the id changes, the question comes back.
2. **Renaming a type is also a revision.** Lines are often split by type name, so renaming "Partition 100" to "Partition 100 mm" turns one line into a removed line and an added one, and its edits ask where they belong. Answers to name questions are keyed by the name, so they survive an id change but not a rename.

The practical rule for design teams: edit elements rather than redraw them, settle type names early, and keep the same export setup across versions.

## How a revision runs in boqlet

1. Upload the new IFC file as the next version of the same model.
2. Every BoQ built on the earlier version shows that a new version is available. Switch the working version to it.
3. Generate. Earlier answers and edits apply; only new questions are asked.
4. Open the Changes tab: the current run against the last saved version, with lines, elements and the 3D view in change colours.
5. Save the next version, which is locked from then on, and export the change report to Excel if the client wants it.

You can also compare any two runs of the same BoQ, or of another BoQ in the project, and get the same report.

## Closing

Revisions are where take-off time disappears, and where trust is won or lost. The work that makes them cheap is unglamorous: stable ids, decisions kept beside the model, and a report that says what changed, by how much and why. That is what boqlet does with every new model version. To see what is included, look at the [plans](/pricing), or read more on the [blog](/blog), starting with [what makes a bill of quantities traceable](/blog/traceable-bill-of-quantities).
