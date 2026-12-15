---
title: How to export Revit to IFC so your quantities survive
description: The Revit IFC export settings that decide what a takeoff can measure, from exporter and IFC version to base quantities, phases, rooms and class mapping.
date: 2026-12-15
key: revit-ifc-export-for-quantities
tags: [ifc, revit, export, quantities]
---

A Revit model can hold everything a quantity takeoff needs and still produce an IFC file that measures badly. Walls arrive without areas, furniture turns into anonymous proxies, a structural column shows up twice, and rooms are missing because nobody gave them a height. Almost all of this is decided in the export setup, not in the model.

Below are the settings that matter for quantities, in the order you meet them, and a checklist at the end. Option names move between Revit releases and exporter versions, so where a label varies we describe what to look for rather than quote it.

## Built-in exporter or the open-source one

Revit ships with an IFC exporter. Autodesk also publishes the exporter as an open-source project; installing a newer release of it takes over the export dialog. Those releases come out between Revit versions, so fixes to classes, property sets and quantities can reach you sooner.

What matters for quantities is less which one you pick than that everyone on the project uses the **same exporter version** and the **same saved setup**:

- Two exporter versions can produce different classes, property sets and numbers for the same wall.
- Save your configuration as a named setup and keep it in your project template.
- Tell the recipient which Revit and exporter versions you used. The IFC header also records the application that wrote the file.

## IFC version and model view definition

The IFC version (schema) and the model view definition (MVD) together decide which geometry and data the file may contain. The common choices in recent Revit versions:

| Choice | Geometry | Typical use | What to watch for quantities |
|---|---|---|---|
| IFC2x3 Coordination View 2.0 | Extrusions, solids, openings as separate voiding objects | Coordination, still the most widely supported | Base quantities are often in a set named `BaseQuantities` rather than a `Qto_` name |
| IFC4 Reference View | Mostly triangulated meshes and simple extrusions; openings already cut | Viewing, clash detection, referencing | Geometry is a finished shape, not a parametric one; check that material layers still come through |
| IFC4 Design Transfer View | Richer parametric geometry | Handing a model on for further editing | Not every receiving tool reads it well; test before relying on it |

There is no universally right answer. Many firms still use IFC2x3 Coordination View 2.0 for quantity work because every tool reads it. IFC4 Reference View works for a takeoff as long as base quantities, property sets and opening relationships come through, which you confirm by opening the result. Pick one per project and keep it, so version 2 of the model compares with version 1.

## Export base quantities

This is the single most important switch. In the export setup, on the tab that controls property sets, there is an option to **export base quantities**. With it on, the exporter writes an `IfcElementQuantity` for each element it can measure:

- In IFC4 these are the standard sets such as `Qto_WallBaseQuantities`, `Qto_SlabBaseQuantities` and `Qto_SpaceBaseQuantities`.
- In IFC2x3 files the common convention is a set simply named `BaseQuantities`.

The exporter computes these values itself, at export time. They are not Revit's schedule values, and not every class gets a full set; depending on the version and MVD the option may also behave differently. For what each set should contain and how far to trust it, see [IFC base quantities explained](/blog/ifc-base-quantities-explained).

Without base quantities, a takeoff tool has to measure from geometry alone. That works for clean solids, but it loses information the authoring tool knew, such as how wall joins were resolved.

## Property sets worth exporting

Quantities tell you how much; properties tell you what it is. On the same tab you will find options to export:

- **IFC common property sets** (`Pset_WallCommon`, `Pset_SlabCommon` and so on). These carry `IsExternal` and `LoadBearing`, which measurement rules often depend on. Keep this on, and fill in the corresponding Revit parameters.
- **Revit property sets**. These copy Revit's parameters into sets named after the parameter groups (for example `PSet_Revit_Dimensions`): a second source for lengths, areas and volumes, plus phase information, at the cost of a larger file.
- **User-defined property sets** and **parameter mapping**: the clean way to deliver your own shared parameters, such as a work package code, in named property sets.
- **Schedules as property sets**: convenient, but the set names follow your schedule names and change when a schedule is renamed.

Material information matters as much as any quantity. Wall, floor and roof types with proper compound structures export as material layer sets, with one layer per material and its thickness. A wall modelled as one generic layer called "Default" cannot be split into brickwork, insulation and plaster later.

## Phases, visibility and what ends up in the file

Several settings decide which elements are exported at all:

- **Phase to export.** Choose the phase you are pricing. For renovation work, confirm that existing and demolished elements carry their phase parameters, so the takeoff can treat them separately.
- **Export only elements visible in view.** With this on, the view's filters and hidden categories limit the export: useful for leaving out site context, dangerous when someone left a category hidden.
- **Design options.** Check which option ends up in the file. Pricing two roof options in one takeoff counts both.
- **Linked models.** Recent versions can export links as separate files or include them. Decide deliberately; see the duplicate problem below.

A good habit is a dedicated 3D view for IFC export, rather than whatever view was open.

## Split walls and columns by level

Recent exporter versions offer an option to split walls and columns (and in some versions ducts) by level. With it off, a wall that runs through three storeys is one element assigned to one storey. With it on, it becomes three elements, one per level.

For quantities, splitting is usually what you want: BoQs are often priced storey by storey. Two cautions:

- The split elements get their own GlobalIds. If you switch the option between model versions, every affected wall looks deleted and re-created, which ruins any comparison between versions.
- Splitting follows the levels the exporter treats as building storeys (in Revit, levels marked as building stories). A reference level that is not a storey does not split anything, so check the level setup first.

## Rooms and spaces

Rooms export as `IfcSpace`, which is where floor finishes, ceilings, skirting and wall finishes by room come from. For them to arrive in a usable state:

- Rooms need a real height (upper limit and offset), or the space body comes out flat or missing.
- When exporting from a 3D view, look for the option to include rooms in 3D-view exports; without it, rooms may be left out.
- The space boundaries setting (none, 1st level, 2nd level) controls whether the file records which wall face bounds which room. Second-level boundaries are the most detailed, and the most expensive to export on large models.
- Revit's room area follows the project's area and volume computation setting (at wall finish, wall centre, wall core and so on). The area the exporter writes for a space can therefore differ from the area of the room's solid. Know which one your BoQ uses.

## IFC classes and classification

Every element needs the right IFC class: a wall must be `IfcWall`, a ceiling `IfcCovering`, a roof `IfcRoof` or `IfcSlab`. Revit decides this from the category and from overrides:

- The **category mapping** table maps each Revit category to an IFC class. In recent versions it is reached from the IFC export options. Categories set to "not exported" vanish silently.
- A parameter named `IfcExportAs` on a family or type overrides the class, with `IfcExportType` for the predefined type. This is how a Generic Model family becomes an `IfcFooting` instead of a proxy.
- Classification codes can be exported as `IfcClassificationReference`. The exporter offers classification settings on the property sets tab, and recent versions read a code parameter you fill in per type. A classification reference is useful for grouping, but it should never be the only thing that tells the takeoff what an element is.

## Common failures

### Quantities missing

The base quantities option was off, the exporter does not write a set for that class, or the element has no solid geometry the exporter can measure (a 2D-only family, a void-only family). Re-export with the option on and check a few elements of each class in a viewer before you send the file.

### Everything is a proxy

Generic Models, in-place families and categories missing from the mapping export as `IfcBuildingElementProxy`. A proxy has geometry but no meaning: the takeoff can count or measure it, but cannot know whether it is a footing or a kitchen unit. Map the category or set `IfcExportAs` on the type.

### Elements counted twice across models

The architect models structural columns and slabs as placeholders; the structural engineer models the real ones. Both are exported, and every column now exists twice, under different GlobalIds, so nothing marks them as the same object. Agree which discipline owns which elements, and either leave placeholders out or make sure the takeoff knows which model wins. If an export includes a linked model that is also delivered on its own, the same objects arrive twice with the same GlobalIds.

### Openings not where you expect

Doors and windows normally create an opening in their host wall. Wall-hosted families without a cut, in-place voids and openings drawn as separate solids do not always produce an `IfcOpeningElement`. Net areas then disagree with what you see. See [gross vs net wall area from IFC](/blog/gross-vs-net-wall-area-ifc).

## Checklist

1. Same Revit and exporter version for the whole team; saved, named export setup.
2. IFC version and MVD chosen per project and kept for every model version.
3. Export base quantities: on.
4. IFC common property sets: on; `IsExternal` and `LoadBearing` filled in on types.
5. Compound structures for walls, floors and roofs with real materials.
6. Phase to export set to the design phase being priced.
7. A dedicated export view; visibility filters and hidden categories checked.
8. Split walls and columns by level: decided once, never switched mid-project.
9. Rooms with real heights; rooms included in the export; space boundaries set as needed.
10. Category mapping reviewed; no important category exported as a proxy or not exported.
11. Ownership of duplicated elements agreed between disciplines; linked models exported once.
12. Spot check: open the file, select one wall, slab, door, room; confirm the quantity sets and properties are there.

## Where this leads

A clean export is half the work; the other half is reading it critically. boqlet reads the `Qto_` sets first, then the generic `BaseQuantities` and Revit's own sets, compares each value with the element's geometry and asks you when they disagree, so a wrong export surfaces as a question rather than a quiet error. More on reading IFC for quantities is in the [blog](/blog).
