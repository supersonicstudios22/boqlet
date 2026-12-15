---
title: Why a takeoff tool should ask instead of guess
description: Ambiguous elements, unknown names and missing values. Why silent guesses are expensive, and how questions become a model-quality report you answer once.
date: 2026-12-15
key: takeoff-tool-should-ask-not-guess
tags: [boq, quantities, questions, data-quality, ifc]
---

Every model-based take-off reaches elements it cannot decide on its own. A wall says it is 550 mm thick and measures 480. A layer is called "CT". A door has no width. A generic object sits in the model with no class and no material. The software has two options: pick something and carry on, or stop and ask.

Most tools pick something. It looks faster, and the BoQ comes out clean. This article argues for asking instead, and shows how to keep the questions few enough that people answer them.

## Where take-off software has to choose

Ambiguity in a model is not rare and not exotic. These are the cases that come up on almost every project.

### Two numbers for one thing

An element often carries its own size twice: once as a value the authoring tool wrote, once as its geometry. Usually they agree. When they do not, one of them is wrong, and the software cannot know which without looking closer.

On a public sample duplex we test with, a party wall's material layers add up to 0.55 m while its geometry measures between 0.46 and 0.50 m. In the same file, a wall stated as 25.83 m³ measured 433 m³ from its raw mesh, because the export had written its faces with inconsistent orientation. In another sample, every slab volume was stated a thousand times too large.

### Names nobody recognises

IFC standardises the class of an element (wall, slab, door), not its name. Material and type names are free text: office codes, product names, abbreviations, local languages, placeholders. "CT" might be ceramic tile, cement screed or an internal code. "Default" is not a material at all.

In our run of 309 public IFC files, 161 ended with a blocking question about an unknown material name. Names, not geometry, were the most common reason a BoQ could not be completed.

### Objects with no proper class

Generic proxy objects carry no meaning by class. They can be furniture, plant, a site object, a whole road shoulder exported from a schema that has no road classes, or a placeholder someone forgot. A tool that counts them all as "1 nr unknown object" is as wrong as one that drops them.

### Missing values

A rule needs a door's width to measure the frame and the model does not have it. A slab's edge needs a perimeter the exporter did not write. A window is not hosted in any wall, so no wall area is deducted for it.

### Two models, one element

When architecture and structure are combined, the same wall or slab often appears in both. Counting it twice is the classic federation error; silently deleting one copy is the opposite one.

## What a silent guess costs

A guess is not free. It moves the cost from the take-off to somewhere more expensive.

- **A missing line is the worst outcome in a tender.** If unclassified objects are dropped, the work they represent is not priced, and it surfaces later as a claim or a variation.
- **A wrong unit is invisible in a total.** A slab volume a thousand times too large might be obvious; a wall 20 % too thick is not, and it changes every quantity derived from it.
- **Nobody can defend a guess.** When a client asks why a number is what it is, "the software assumed" is not an answer.
- **Guesses repeat.** The same wrong assumption is made again on the next model version, and the one after.

Asking costs a few minutes once. Guessing costs nothing at first and something every time after.

## What asking looks like in boqlet

The engine never drops an element silently. Whatever it cannot decide becomes a question, and every question says what it is about, which elements it concerns and which BoQ lines those elements feed. "Show in 3D" isolates them in the viewer.

| Question | Example | How it is answered |
|---|---|---|
| Unknown name | Material "BETON C25" on 14 elements is in no dictionary | Pick what it means, or mark it "Not relevant" |
| Missing value | Door D-12 has no width and a rule needs it | Type the value, or flag the line |
| Unmatched | 23 chairs are measured by no rule | Assign a rule, or exclude them |
| Contradiction | A wall states 12.1 m³; its geometry measures 9.8 m³ | Use the stated value or the geometry; one is recommended |
| Overlap | Walls in the Architecture and Structure models occupy the same place | Keep one model's, or both |
| Double claim | Two rules measure the same slab for area | Choose which rule measures it |

Some questions block the BoQ until answered: a name a rule needs, a missing value the rule set says to ask for, a contradiction above the firm's limit. Others are informative and never block. A firm decides how far apart two numbers may be before it is asked (10 % by default) and before it must answer (50 % by default). While a contradiction is open, the line it feeds is marked to confirm, never presented as settled.

When a value cannot be found at all, the line stays in the BoQ with no quantity and a stated reason. A flagged line is visible and countable. A silent zero is neither.

## Questions are a model-quality report

A list of questions is also a list of what the model does not say. That makes it useful beyond the take-off:

- Unknown names show where the office naming convention is not followed, or where a placeholder slipped through.
- Missing values show which families or objects were never given the parameters the BoQ needs.
- Contradictions show elements whose stated quantities and geometry disagree, often a sign of a modelling or export problem.
- Unmatched objects show what was modelled as a proxy or never classified.

Before any BoQ is generated, the model's input check already reports elements without materials, without geometry, with unreliable meshes or without a storey, and shows which names the project's dictionaries will not resolve. In a design firm that owns the model, these lists go straight back to the modeller, who often fixes the cause faster in the authoring tool than anyone can answer the question. Where the model belongs to someone else, the questions are answered in the app instead, and the model is never changed.

## Remember the answer

A question worth asking once is not worth asking twice. The difference between a tool that asks and a tool that nags is memory.

In boqlet every answer is stored as a decision for the project and applied on every run, every BoQ in the project and every new model version. That works because questions have ids built from their content: a name question is identified by the field and the name, an unmatched question by the IFC class and type name. The same situation in the next model version produces the same id, so the stored answer applies and the question does not come back. A decision whose question no longer occurs is kept and marked as not used, not deleted.

Answers can travel further than one project:

- **Company dictionary.** A library editor can promote a name answer into the firm's dictionary, so "BETON C25" means concrete in every new project.
- **Firm answers.** A question shows how the firm's other projects answered it, with one click to use the firm's answer.
- **Firm preferences for contradictions.** A firm can set, per quantity and class, whether stated values or geometry win, so routine differences are settled by policy and still named in the trace.

The aim is that each new model version asks fewer questions than the one before. It is one of the measures we track in the pilot.

## Keeping the question count manageable

A tool that asks 400 questions has not solved anything. Several design choices keep the number down:

1. **Only ask what matters.** An unknown name is blocking only if a rule or a classification reads that field. A placeholder name the dictionary recognises is asked but never blocks.
2. **One cause, one question.** A stated area derived from a contradicted thickness follows the thickness question. Typeless proxies are one question per class, not one per object.
3. **Group alike questions.** Open questions of one kind with the same answer options are grouped and answered at once, while the stored decisions stay per element.
4. **Answer in bulk.** Ten unknown names can be answered in one go, with one regeneration.
5. **Informative questions stay out of the way.** Questions that change no number are collapsed under "For information".
6. **Seeded dictionaries.** An English dictionary and dictionaries for several other languages resolve common material and type names before anyone is asked.
7. **Do not block the work.** A version can be saved with blocking questions still open; it carries a badge that says how many.

## Closing

Asking is not a weakness in a take-off tool. It is the only honest response to a model that does not say enough, and with memory, grouping and firm-wide answers it costs less than the guessing it replaces. That is the principle boqlet is built on: nothing silently dropped, every decision logged and reused. For the other side of the same idea, read [what a traceable bill of quantities is](/blog/traceable-bill-of-quantities), or see the [plans](/pricing).
