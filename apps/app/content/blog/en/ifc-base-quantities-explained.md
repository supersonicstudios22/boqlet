---
title: IFC base quantities explained: what Qto sets contain and when to trust them
description: What the Qto base quantity sets hold for walls, slabs, beams, columns, doors, windows, coverings and spaces, and when to trust them over geometry.
date: 2026-12-15
key: ifc-base-quantities-explained
tags: [ifc, quantities, base-quantities, qto]
---

Open the properties of a wall in an IFC viewer and you may find a group called `Qto_WallBaseQuantities` with a length, a height, a few areas and a volume. It is tempting to copy those numbers straight into a bill of quantities. Sometimes that is exactly right. Sometimes the set is missing, half empty, or wrong by a factor of a thousand.

This article explains what base quantities are, what the sets contain for the classes a takeoff uses most, and how to decide when to trust them and when to measure the geometry instead.

## What base quantities are

IFC separates two kinds of element data:

- **Property sets** (`IfcPropertySet`) describe what an element is: `IsExternal`, `LoadBearing`, fire rating, a manufacturer.
- **Quantity sets** (`IfcElementQuantity`) describe how much of it there is: lengths, areas, volumes, counts, weights.

Both are attached to an element through `IfcRelDefinesByProperties`. Each value in a quantity set is a typed quantity: `IfcQuantityLength`, `IfcQuantityArea`, `IfcQuantityVolume`, `IfcQuantityCount`, `IfcQuantityWeight` or `IfcQuantityTime`. Values use the project's units unless a quantity names its own.

**Base quantities** are the standard quantity sets that buildingSMART defines for each class. In IFC4 they are named `Qto_<Class>BaseQuantities`, for example `Qto_WallBaseQuantities` or `Qto_SpaceBaseQuantities`. In IFC2x3 files the common convention is a set simply named `BaseQuantities`, with the same idea and similar quantity names.

Two properties of base quantities matter more than any single value:

1. **They are computed by the exporter.** The authoring tool writes them at export time, from its own model. The IFC file does not compute anything; a viewer only displays what was written.
2. **They are method-neutral.** The IFC documentation defines them independently of any measurement method. A `NetSideArea` is not "the wall area under your rules"; it is a raw measure your rules may or may not use.

Authoring tools may also write their own quantity sets alongside or instead of the standard ones, such as Revit parameter groups exported as property sets, or Archicad's own quantity set with names in the installation's language. Those can be useful, but each tool defines them its own way.

## What the common sets contain

The quantities below are those defined in the IFC4 sets. Exporters write some, all or none of them.

| Class | Quantity set | Typical quantities | What to watch |
|---|---|---|---|
| `IfcWall` | `Qto_WallBaseQuantities` | Length, Width, Height, GrossSideArea, NetSideArea, GrossFootprintArea, NetFootprintArea, GrossVolume, NetVolume | Side areas are on the middle plane, not a face; joins decide length |
| `IfcSlab` | `Qto_SlabBaseQuantities` | Width (usually the thickness), Perimeter, GrossArea, NetArea, GrossVolume, NetVolume | Which surface the area is; whether perimeter includes opening edges |
| `IfcBeam` | `Qto_BeamBaseQuantities` | Length, CrossSectionArea, OuterSurfaceArea, GrossSurfaceArea, NetSurfaceArea, GrossVolume, NetVolume, weights | Cut length versus analytical length; weight needs a density |
| `IfcColumn` | `Qto_ColumnBaseQuantities` | Same as beams | Height of the body versus the distance between levels |
| `IfcDoor` | `Qto_DoorBaseQuantities` | Width, Height, Perimeter, Area | Nominal size versus the opening it fills |
| `IfcWindow` | `Qto_WindowBaseQuantities` | Width, Height, Perimeter, Area | Same as doors |
| `IfcCovering` | `Qto_CoveringBaseQuantities` | Width (thickness), GrossArea, NetArea | Many finishes are not modelled as coverings at all |
| `IfcSpace` | `Qto_SpaceBaseQuantities` | Height, GrossFloorArea, NetFloorArea, GrossWallArea, NetWallArea, GrossCeilingArea, NetCeilingArea, GrossPerimeter, NetPerimeter, GrossVolume, NetVolume | Which boundary the room is measured to |

### Walls

Wall quantities are the best supported and the most argued about. The side areas are defined on the wall's middle plane, so neither face's area is in the set. At corners, the authoring tool's join decides which wall owns the overlap, and that moves both length and volume. Openings make the difference between gross and net, and exporters do not all agree on which openings count. The details and a worked example are in [gross vs net wall area from IFC](/blog/gross-vs-net-wall-area-ifc).

### Slabs

The slab area should be a plan-like area of the slab. In practice it is one of the values most worth checking: in one Revit IFC4 export we tested, every slab's `NetArea` was its whole surface (top, bottom and edges), more than twice the plan area. Perimeter is useful for edge formwork, but it is not always clear whether it includes the edges of openings. Sloped and warped slabs make "area" ambiguous: true surface or plan projection.

### Beams and columns

Lengths are the main quantity for steel and timber, volumes for concrete. Authoring tools often hold two lengths for a beam: the physical (cut) length of the body and the analytical length between nodes. Exporters do not all put the same one into `Length`, so check which arrived. Weights appear only where the exporter knows the material's density, and a steel section's nominal mass per metre is not the same thing as volume times density. Columns split by level become one element per storey, each with its own length.

### Doors and windows

Width and height are usually the nominal size of the door or window. That is right for counting and describing units, but it is not always the size of the structural opening, which is what you deduct from a wall. For deductions, use the opening element's own dimensions where available (`Qto_OpeningElementBaseQuantities` in IFC4).

### Coverings

`IfcCovering` is meant for finishes: flooring, ceilings, cladding, wall linings. Many models do not use it. Floor finishes are often modelled as thin slabs, wall finishes as thin walls, and ceilings may be the only coverings in the file. The covering quantities are then only part of the finishes, and the rest must be found by material or type.

### Spaces

Space quantities drive floor, ceiling and wall finishes by room. The catch is the boundary: a room measured to the inside face of the walls, to their centreline or to the core gives different areas. In Revit, for example, the room area follows a project setting (at wall finish, centre, core and so on), so a reported space area may not match the space's own solid. Space height determines wall and ceiling areas, and a space without a proper height has no useful volume.

## Exporter-supplied versus geometry-computed

Every element with a body can also be measured from its geometry: the solid's volume, its faces, its bounding box. The two sources often disagree, for understandable reasons.

| Cause | Effect |
|---|---|
| Joins | The authoring tool knows which element owns a junction; overlapping solids in the file can count the same volume twice |
| Openings and recesses | Reported net values may or may not take recesses and edge cuts into account; geometry shows what was cut, without saying why |
| Layers | Reported values describe the whole element; per-layer quantities have to be computed |
| Geometry quality | Open or self-intersecting meshes give unreliable volumes; geometry measured along world axes misreads rotated elements |
| Units | A value written in the wrong unit can be off by a factor of 1,000 or 1,000,000; we have seen a file state every slab volume a thousand times too large |
| Definitions | Each exporter interprets the IFC definitions, sometimes differently from the next |
| Aggregates | A roof made of slabs, or a stair made of flights, may carry quantities on the parent, the parts, or both |

Neither source wins everywhere. Reported volumes are often more reliable at junctions because the authoring tool resolved them. Geometry is more reliable when the reported value is missing, implausible, or defined differently from what you need, for example a face area rather than a middle-plane area.

## When to trust them

A practical approach, element by element:

1. **Use the reported value when it exists and agrees with the geometry** within a tolerance you set. Agreement is the strongest evidence you will get.
2. **Prefer the geometry when the reported value is missing or impossible**: a net area larger than the gross, a ratio to the geometry close to 1,000, a door wider than the wall.
3. **Stop and decide when they disagree beyond the tolerance.** Look at the element. Is it a join, a recess, a sloping top, an exporter bug? Make the decision once per element type, not once per element, and record it.
4. **Never mix silently.** Whatever you use, note the source next to the quantity so someone reviewing it can follow the number back.

Quick checks that catch most problems:

- `NetVolume` / `Width` against `NetSideArea` for straight walls.
- `Length` x `Height` against `GrossSideArea`.
- Slab `NetArea` against the slab's plan outline.
- Totals per storey against a schedule exported from the authoring tool.
- A handful of elements of each class opened in a viewer before the whole model is measured.

For the export side, see [Revit IFC export settings for quantities](/blog/revit-ifc-export-for-quantities) and [Archicad IFC translator settings](/blog/archicad-ifc-translator-for-quantities).

## Where this leads

boqlet follows this approach: it reads the `Qto_` sets first, then the generic `BaseQuantities` and tool-specific sets, measures every element's geometry, and asks a question when the two disagree beyond a threshold your firm sets. Each adopted number records whether it came from the file, the geometry or a person's decision. More articles are in the [blog](/blog).
