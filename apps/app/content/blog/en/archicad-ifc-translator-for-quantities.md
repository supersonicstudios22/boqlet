---
title: Archicad IFC translator settings for quantity takeoff: a checklist
description: The Archicad IFC translator settings that decide what a takeoff can measure, from filters and geometry to quantities, classification, zones and openings.
date: 2026-12-15
key: archicad-ifc-translator-for-quantities
tags: [ifc, archicad, export, quantities]
---

Archicad does not export IFC with one fixed set of rules. Every export runs through a **translator**, a saved bundle of settings that decides which elements leave the model, which IFC class each becomes, how its geometry is written and which properties and quantities travel with it. Two offices exporting the same model with different translators can hand over files that measure very differently.

This checklist covers the translator settings that matter when the IFC file is going to be measured for a bill of quantities. Archicad has reorganised the translator dialog several times, so section names below describe what to look for in recent versions rather than quote exact labels.

## Start from a translator you own

Archicad ships with several predefined export translators. Do not edit them in place and do not rely on whichever one was last used:

- Open the IFC translators dialog (reached from the IFC or interoperability commands, depending on version), duplicate the shipped translator closest to your purpose, and give the copy a clear name, for example "Quantities export".
- Keep it in your office template so every project starts with it. In a shared project, make sure everyone exports with the same translator.
- Change one thing at a time and test. A translator that is changed between model versions makes version 2 hard to compare with version 1.

## Schema and exchange definition

The translator sets the IFC schema (IFC2x3 or IFC4) and the exchange definition, also called the model view definition (MVD): typically Coordination View 2.0 for IFC2x3, and Reference View or Design Transfer View for IFC4.

- **IFC2x3 Coordination View 2.0** is still the most widely read. Geometry stays as extrusions and solids, with openings as separate objects.
- **IFC4 Reference View** simplifies geometry to finished shapes, mostly triangulated, with openings already cut. That is fine for measuring volumes and faces, but check that material layers and opening relationships still arrive.
- **IFC4 Design Transfer View** keeps richer, editable geometry. Use it only if your receiving tools read it well.

Choose once per project. What matters for quantities is not the schema name but whether quantities, layers, classes and openings come through, which you confirm by opening the result.

## Model filter: what leaves the model

Several settings decide which elements are exported:

- **Which elements.** In recent versions the save dialog asks whether to export the entire project, only visible elements, or a selection. "Visible" follows layer settings, so elements on a hidden layer are silently missing. For quantity work, either export the entire project or check the layer combination first.
- **Element types.** The translator can leave whole element types out. Make sure nothing you price, such as coverings, objects or morphs used as building elements, is filtered away.
- **Partial structure display.** Archicad can show a composite or profile as the entire model or reduced (core only, without finishes and similar options). The export can follow this. For a full BoQ you want the entire structure; a file prepared for structural coordination may deliberately hold load-bearing cores only. Know which one you received.
- **Renovation status.** For refurbishment projects, check that existing, new and demolished elements are all exported and carry their renovation status, so the takeoff can separate demolition from new work.

## Geometry conversion

How geometry is written affects every measured area and volume.

### Composites and complex profiles

A composite wall or slab exports as one element with a material layer set: an ordered list of layers, each with its building material and thickness. That is exactly what a takeoff needs to split one wall into brickwork, insulation and plaster lines. Keep composites as composites wherever you can.

A complex profile has no single layer direction, so it cannot be described as a layer set. In recent versions the translator has an option to explode composites and complex profiles into parts, one per building material. Parts make materials measurable one by one, but they also mean the takeoff must measure the parent or the parts, never both. Decide per project and tell the person measuring.

### Junctions and intersections

Archicad resolves junctions between walls, slabs and beams by building material priority. The exported geometry generally reflects those cuts, so volumes take the joins into account. Elements cut with solid element operations are usually exported with the result baked into their geometry: the volume is reduced, but there is no separate opening object that a rule could deduct or ignore.

### Curtain walls, stairs, railings and roofs

These export as assemblies: a curtain wall as panels and frame members, a stair as flights and landings, a roof as an `IfcRoof` that may contain slabs. Each assembly can be measured as a whole or through its parts. Check which parts carry geometry and quantities in your translator's output.

## Element quantities

The translator can write **IFC base quantities**: in IFC4, standard sets such as `Qto_WallBaseQuantities` and `Qto_SlabBaseQuantities`, and in IFC2x3 files usually a set named `BaseQuantities`. Look for the option among the translator's data conversion or quantity settings, and turn it on.

Archicad can also write its own quantity set, which in files we have seen is named `ArchiCADQuantities`. Two cautions:

- The quantity names in that set follow the **language of the Archicad installation**. A German installation writes German names, an English one English names. Any rule or tool that looks for a quantity by name has to know which language it is reading.
- Archicad's own quantities follow Archicad's calculation settings. They are useful, but they are not the same thing as the IFC base quantities and may not use the same definitions.

For what each base quantity set contains and when to trust it, see [IFC base quantities explained](/blog/ifc-base-quantities-explained).

## Property mapping

Properties tell a takeoff what an element is. The translator's property mapping decides which Archicad properties and parameters go into which IFC property sets.

- **IsExternal and LoadBearing** in the common property sets (`Pset_WallCommon` and similar) are the two flags measurement rules use most. In Archicad they normally come from each element's position (exterior or interior) and structural function settings. Fill those in on your favourites so they are right from the start.
- **Office properties**, such as a work package or cost code you keep as an Archicad property, can be mapped into a named property set. That is cleaner than encoding them in element IDs or layer names.
- **Do not export everything.** Exporting every parameter of every object inflates the file and buries the properties that matter.

## Classification and type mapping

In recent Archicad versions, each element's **classification** drives its IFC class through the translator's type mapping. A slab classified as a roof can export as a roof element; an object classified as furniture exports as furniture.

- Objects and morphs that are not classified usually export as `IfcBuildingElementProxy`. A proxy has a body but no meaning: a takeoff can count or measure it, but cannot tell a footing from a kitchen unit.
- Classify every object and morph that represents real work, and check the type mapping table for anything that still falls through to a proxy.
- Classification codes themselves can travel as `IfcClassificationReference`. Useful for grouping, but the IFC class and properties should still describe the element on their own.

## Zones

Archicad zones export as `IfcSpace`, the basis for floor, ceiling and wall finishes per room.

- **Update zones** after walls move. Archicad does not always recalculate zone polygons automatically, and an outdated zone exports outdated areas.
- **Polygon method.** A zone drawn to the inner edge of walls is a net room; one drawn to the reference line is larger. Know which you used.
- **Height.** The zone's 3D body comes from its height and any trimming. A wrong height means wrong wall and ceiling areas.
- **Calculated areas.** Archicad's zone area can follow your project's zone calculation preferences, so the number in the zone stamp may differ from the area of the exported space body.

## Openings

Doors and windows placed in a wall or slab export as an `IfcDoor` or `IfcWindow` filling an `IfcOpeningElement` that voids the host (through `IfcRelFillsElement` and `IfcRelVoidsElement`). Empty openings made with the opening tool export as openings without a filling. Both are what a takeoff needs to work out gross and net areas.

Niches made with solid element operations, or modelled as cut geometry, usually do not produce an opening object at all. See [gross vs net wall area from IFC](/blog/gross-vs-net-wall-area-ifc) for why that matters.

## Common failures

| Symptom in the IFC | Likely cause | Fix |
|---|---|---|
| Elements missing | Hidden layer, filtered element type, partial structure display | Export entire project; check filters |
| Many proxies | Unclassified objects and morphs | Classify; review type mapping |
| No quantities on walls and slabs | Base quantities not exported | Turn on IFC base quantities |
| Quantity names in an unexpected language | Archicad's own quantity set follows the UI language | Rely on base quantities; tell the recipient the language |
| One material for a layered wall | Basic building material instead of a composite | Use composites |
| Room areas look wrong | Zones not updated, wrong height or polygon method | Update zones; check heights |
| Columns counted twice | Same element in the architectural and structural model | Agree ownership between disciplines |

## Checklist

1. A named, office-owned export translator, used by everyone on the project.
2. Schema and exchange definition chosen once per project.
3. Entire project exported, or layer visibility checked; no element type filtered out by accident.
4. Partial structure display: entire model, unless agreed otherwise.
5. Composites for layered elements; parts on or off, decided and communicated.
6. IFC base quantities: on.
7. Position and structural function set, so `IsExternal` and `LoadBearing` are right.
8. Every object and morph that is real work is classified; no unintended proxies.
9. Zones updated, with correct heights.
10. Openings exist where doors, windows and holes are; niches known.
11. Spot check: open the file, select a wall, slab, door and zone, and confirm classes, layers, properties and quantities.

## Where this leads

A good translator gives a takeoff clean evidence; it still has to be read critically. boqlet reads the IFC base quantities first and, where they are missing, some of the quantities Archicad writes in its own set, compares them with the element's geometry and asks when they disagree, so problems show up as questions you can answer. Plans are on the [pricing](/pricing) page.
