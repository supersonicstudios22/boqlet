---
title: We looked at hundreds of public IFC files from dozens of authoring tools. Here is what breaks quantities.
description: What 309 public IFC files from 28 named applications taught us about exports that break quantities, from invalid files and old schemas to unknown names.
date: 2026-12-15
key: ifc-export-quality-across-authoring-tools
tags: [ifc, export, data-quality, quantities]
---

Every take-off tool claims to read "any IFC". The honest question is what happens after the file opens. To find out, we catalogued the public IFC files we could find in several open repositories, read each file's header, and ran our quantity engine on as many as we could. This article sums up that catalogue: what we looked at, what "tested" means, and the problems that came up again and again.

All numbers below come from our corpus catalogue as it stood at its last update (12 October 2026). They are counts of files, not judgements of any tool or any project.

## What we looked at

The catalogue lists files from five public repositories: the buildingSMART certification data sets, the buildingSMART IFC 4.x specification examples, the OpenIFC Model Repository, models collected by the EU DURAARK project, and an archived data set of a real housing project. It also lists links from a public index whose downloads no longer work.

| Step | Files |
|---|---:|
| Entries in the catalogue | 449 |
| Download link dead | 17 |
| Not readable (STEP syntax errors) | 5 |
| Schema older than IFC2x3 | 47 |
| Tagged from the header only, not run | 71 |
| **Run through the engine** | **309** |

Of the 71 files we only tagged, 40 repeated a tool, version, schema and discipline we had already run, 7 were 4D snapshots of a model we had run, and the rest were too large for that pass. In all, 30 files over 60 MB, the largest 288 MB, were not run. The largest file we did run was 60 MB; the most elements in one file was 11,451.

### What "tested" means here

This matters, so we say it plainly. A file counts as **tested** when the engine parsed it, generated a bill of quantities from it with example presets, and both outputs were well formed against our data contracts. Tested means *the engine runs on it and the output is well formed*. It does **not** mean the quantities were checked. Quantities have been checked against independent measurement only on a few reference files, such as a public sample duplex and the buildingSMART samples, not on this corpus.

The 309 tested files split into two statuses:

- **Complete** (142 files): no question was left that blocks the BoQ.
- **Needs input** (167 files): the engine worked, but at least one blocking question was open, usually a material name the dictionary did not know.

There were no engine errors and no timeouts in that pass.

## Tools, schemas and age

The 309 tested files carry 30 different tool labels in their headers: 28 named applications, plus files whose header names no recognisable tool (20 files) and the hand-written specification examples (46 files). They range from design tools such as Archicad, Revit, Tekla Structures, Allplan and Vectorworks to MEP tools, converters and test applications.

| Schema | Tested files |
|---|---:|
| IFC2x3 | 222 |
| IFC4 | 31 |
| IFC4.3 | 56 |

The IFC4.3 count flatters the corpus: 46 of those 56 are hand-written specification examples, and the other 10 are one certification scene exported by one tool. We have no IFC4.3 file from a real project.

The corpus is also old. Of the 251 tested files with a readable export date, 190 were exported before 2017, 31 between 2017 and 2024, and 30 are the 2026 certification scene. Public IFC files tend to be the ones somebody shared years ago. Keep that in mind when you read the lessons below: newer exporters fix some of these problems, and some are about how models are built, not about the exporter.

## Lesson 1: some files are not usable IFC at all

Five files could not be read at all because of STEP syntax errors. Elsewhere in the catalogue we met a version-control pointer saved in place of the model, and files whose names claimed one authoring tool while the header named another.

What to do: never trust a file name. The header (the first lines of the file) states the schema and, usually, the application and version that wrote it. boqlet checks the first bytes and the header when a file arrives, and a file that is not IFC, uses an unsupported schema, or cannot be read fails with a plain reason instead of producing an empty BoQ.

## Lesson 2: old schemas are still in circulation

47 files use schemas older than IFC2x3: 23 IFC 2.0, 8 IFC2x and 16 IFC2x2. Our reader, like the open-source library it is built on, reads IFC2x3, IFC4 and IFC4.3 only.

You are unlikely to receive IFC2x2 on a new project, but archives and refurbishment jobs bring them back. The fix is on the sending side: open the source model in a current tool and export again.

## Lesson 3: the engine ran, the names did not

This is the biggest single finding. 167 of the 309 tested files ended in "needs input", and **161 of them were blocked by material names the dictionary did not recognise**. The other 6 were blocked by values a rule needed and the file did not contain. Across the 167 files there were 1,209 blocking questions, about seven per file.

Leave out the hand-written specification examples and the certification scene, and look only at files from real projects: 154 of 228 needed input.

The names fell into a few groups:

- **Local-language names.** Dutch, German and Norwegian material names made up most of what was left, together with names in other scripts.
- **Placeholders.** At least 62 files had a placeholder among their blocking names: "Default", "Undefined/Undefined", `<Unnamed>`, "Name of the material used for the wall", or the local word for "empty".
- **Office codes and product names.** Layer names with a firm's numbering, a manufacturer's product name, a colour, or a render material such as "Matte".

None of this is a bug in the file in the strict sense. IFC standardises the class of an element, not the words in its name. But a take-off cannot price "Default", and a tool that quietly maps an unknown name to the nearest guess produces numbers nobody can defend. We treat an unknown name as a question, answered once and remembered, and we added dictionaries for several languages on top of the English one. In the current engine, names the dictionary recognises as placeholders, such as "Default", are still asked about but do not block the BoQ.

## Lesson 4: elements without materials or geometry

The engine's input check runs on every file before anything is measured. In the tested files it found:

| Check | Files | Elements |
|---|---:|---:|
| Element has no material | 65 | 11,156 |
| Element has no body geometry | 77 | 8,575 |

An element without a material can still be counted and often measured, but any rule that selects by material (concrete, masonry, timber) cannot place it. An element without geometry can only be measured from quantities the exporter wrote, and if there are none, the line stays flagged.

Elements without materials often come from steel connections, generic objects and families that were never given a material. Elements without geometry are often placeholders, assemblies whose parts live in another discipline's model, or annotation objects exported as building elements.

## Lesson 5: do not trust a single number

The check also compares what the authoring tool states with what the geometry says:

| Check | Files | Elements |
|---|---:|---:|
| Stated volume differs from the geometry by more than 1 % | 50 | 10,742 |
| Mesh had inconsistent face winding (repaired before measuring) | 66 | 188 |
| Mesh not closed (geometric volume unreliable) | 115 | 390 |

Not every difference is an error. A stated volume is usually join-aware, while raw geometry counts the overlap where two walls meet, so small differences are expected. But the reference duplex showed what large ones look like: a party wall whose mesh had inconsistent winding measured 433 m³ raw and 25.83 m³ once repaired. Another public sample we test with states every slab volume a thousand times too large, a unit error in the export.

That is why boqlet keeps both numbers. The stated value is used when it is plausible; the geometry is used when the stated value is clearly off; a difference beyond the firm's threshold becomes a question; and every adopted value records where it came from.

## Lesson 6: proxies, flattened data and missing quantity sets

The catalogue does not count these per file, but they came up often enough to name:

- **Proxies.** Infrastructure exported to IFC2x3 or IFC4 arrives as generic proxies inside a "building", because those schemas have no road or rail classes. Only IFC4.3 carries them. Many building models also export furniture, fixtures and site objects as proxies.
- **Flattened exports.** One 4D tool exported a design model with no materials, no types, and every property set squashed into one set. The engine now reads such a set back into the sets it names, but no take-off can recover a type that was never written.
- **No quantity sets.** Some files, including the reference duplex, carry no IFC base quantities at all, only the authoring tool's own property values. The engine then measures from geometry and uses the tool's values as a cross-check. For more on what base quantities contain, see [IFC base quantities explained](/blog/ifc-base-quantities-explained).

## What this corpus does not tell you

- **Accuracy.** No file in the corpus comes with a professional BoQ. Running cleanly is not the same as measuring correctly.
- **Recent tool versions.** Nothing from the newest releases of the main design tools, nothing from open-source native-IFC tools.
- **Big models.** Files over 60 MB were not run in this pass.
- **Federation at scale.** Architecture and structure were combined on two real pairs only; no MEP model has been federated.

We publish the limits because they decide how far you can lean on the results.

## A short checklist for your next export

1. Export IFC2x3 or IFC4 from a current tool version, and use the same setup for every version of the model.
2. Open the file in a viewer before sending it, and read the header: schema, application, version.
3. Give every element a material, and replace placeholders such as "Default" before export.
4. Keep material and type names consistent within the project, in whatever language the office works in.
5. Turn on base quantities if your exporter offers them.
6. Avoid proxies where a proper IFC class exists.

The tool-specific settings are covered in [exporting Revit to IFC for quantities](/blog/revit-ifc-export-for-quantities) and [the Archicad IFC translator for quantities](/blog/archicad-ifc-translator-for-quantities).

## Closing

The pattern across 309 files is consistent: reading the file is rarely the hard part. The hard part is what the file leaves unsaid, such as an unknown material, a missing value, or two numbers that disagree. boqlet is built around that: it reports what it found, asks what it cannot decide, and remembers the answer for the next model version. More on how it works is in the [blog](/blog), and plans are on the [pricing page](/pricing).
