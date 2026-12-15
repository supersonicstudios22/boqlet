---
title: Gross vs net wall area from IFC: how openings change the number
description: What GrossSideArea and NetSideArea mean, how IFC links openings to walls, why exporters disagree, and a worked example of opening deduction choices.
date: 2026-12-15
key: gross-vs-net-wall-area-ifc
tags: [ifc, quantities, walls, openings]
---

Ask three people for the area of the same wall and you can get three answers, all defensible. One measured the gross area and ignored the windows. One deducted every opening. One deducted only the large ones. Add a second face that is longer than the first, and the spread grows.

An IFC file does not settle this for you. It carries the geometry, the openings and, if the exporter wrote them, a few pre-computed areas. Which of those numbers belongs in your bill of quantities depends on the measurement rules your firm or your client uses. This article explains what IFC actually gives you, where the differences come from, and how to check a wall area yourself.

## What the IFC base quantities give you

When base quantities are exported, an IFC4 wall carries an `IfcElementQuantity` named `Qto_WallBaseQuantities`. In IFC2x3 files the same values usually sit in a set simply named `BaseQuantities`. The quantities defined for walls are:

| Quantity | Meaning (paraphrased from the IFC definitions) |
|---|---|
| `Length` | Nominal length of the wall along its path |
| `Width` | Nominal thickness |
| `Height` | Nominal height |
| `GrossFootprintArea` | Area in plan, ignoring openings and other modifications |
| `NetFootprintArea` | Area in plan, taking modifications into account |
| `GrossSideArea` | Area in elevation of the wall's middle plane, ignoring openings |
| `NetSideArea` | Area in elevation of the middle plane, with openings and other modifications taken off |
| `GrossVolume` / `NetVolume` | Volume without and with openings and modifications |
| `GrossWeight` / `NetWeight` | Weight, where the exporter knows the density |

Two points are easy to miss. First, the side areas are defined on the **middle plane** of the wall, not on either face. Second, the IFC documentation treats base quantities as measurement-method-neutral: they are raw material for a takeoff, not the answer to any particular set of measurement rules.

For the other quantity sets and how far to trust them, see [IFC base quantities explained](/blog/ifc-base-quantities-explained).

## How openings are linked to walls

The difference between gross and net is the openings, and IFC models them explicitly:

- An **`IfcOpeningElement`** is a void: a solid shape that is subtracted from its host.
- **`IfcRelVoidsElement`** connects the host wall (or slab) to the opening that cuts it. From the wall you reach its openings through the wall's `HasOpenings` relationships.
- **`IfcRelFillsElement`** connects an opening to the door or window that fills it. From the opening you reach its filling through `HasFillings`.

So a window in a wall is three objects: the wall, an opening that voids it, and the window that fills the opening. An opening with no filling is an empty hole, such as a duct penetration or a pass-through. In IFC4 an opening can also be marked as a **recess** (predefined type `RECESS`), a niche that does not go all the way through; IFC2x3 exports sometimes mark it with an object type instead.

This structure is what makes rule-based deduction possible. A takeoff can list every opening in a wall, look at its size and filling, and decide per opening whether to deduct it.

## Why exporters disagree

The same wall can arrive with different `NetSideArea` values from different tools, or from the same tool with different settings. The usual reasons:

- **Which plane.** The IFC definition says middle plane, but at a corner the outer face is longer than the inner face. An exporter that measures one face, or the wall's reference line, gives a different number.
- **Joins.** Where two walls meet, only one of them can own the corner. Whether a wall's length runs to the centreline of the crossing wall, to its face or through the corner depends on how the authoring tool resolved the join.
- **Which openings count.** Through openings, recesses, openings that cut the edge of a wall, and voids created by geometry operations rather than opening objects are treated differently from tool to tool.
- **Height.** Walls attached to a sloping roof or stopping under a beam have no single height, so `Height` x `Length` no longer equals the gross area.
- **Simplified geometry.** In views that write finished, triangulated shapes, the openings are already cut. If the exporter does not also write the opening objects and their relationships, gross area can no longer be recovered from the file.
- **Plain errors.** A missing value, a stale value, or a unit error that makes an area a thousand times too large. They are rare per element, and common enough per project to be worth checking.

None of this makes the exported numbers useless. It means they are evidence, to be compared with the geometry, not facts to copy into a bill.

## The choices firms make

Measurement rules differ by country, client and firm, and they are not in the IFC file. When it comes to openings in walls, the choices that come up again and again are:

- **Deduct every opening**, so the quantity matches the material actually built.
- **Deduct nothing**, for items where the work around an opening costs as much as the area saved.
- **Deduct only openings above a size threshold**, in full. Small openings are ignored because forming them costs about as much as the material they save.
- **Deduct only the part of each opening above a threshold**, a variant of the above.
- **Deduct all openings if together they exceed a threshold** in that wall.
- **Measure each face separately** for finishes such as plaster, render and paint, and the centreline or mean of both faces for the wall itself.
- **Add reveals** (the sides of the opening) to finishes, at the wall's depth or part of it.

The thresholds in the example below are illustrative. Use whatever your own rules or your client's rules say, and write the rule down next to the quantity.

## A worked example

Take one external wall:

- Centreline length 8.00 m, height 3.00 m, thickness 0.25 m.
- At both ends it meets a perpendicular wall, turning the same way, so the outer face is 8.25 m long and the inner face 7.75 m.
- Openings: one door 1.00 x 2.10 m (2.10 m²), two windows 1.20 x 1.50 m (1.80 m² each), one unfilled duct opening 0.30 x 0.30 m (0.09 m²). Total 5.79 m².

Gross side area on the middle plane is 8.00 x 3.00 = **24.00 m²**. The faces are 24.75 m² outside and 23.25 m² inside; their mean is again 24.00 m².

Now apply different opening rules to the middle-plane area:

| Rule (illustrative) | Deducted | Wall area |
|---|---|---|
| Deduct nothing | 0.00 m² | 24.00 m² |
| Deduct every opening | 5.79 m² | 18.21 m² |
| Deduct openings over 0.5 m², in full | 5.70 m² | 18.30 m² |
| Deduct only the part of each opening above 0.5 m² | 4.20 m² | 19.80 m² |
| Deduct openings over 2.0 m², in full | 2.10 m² | 21.90 m² |

The part-above-threshold row works like this: the door contributes 2.10 − 0.50 = 1.60 m², each window 1.80 − 0.50 = 1.30 m², and the duct nothing, so 1.60 + 2.60 = 4.20 m².

The same wall's finishes, measured per face with every opening deducted:

| Face | Gross | Openings | Net |
|---|---|---|---|
| Outer face (render) | 24.75 m² | 5.79 m² | 18.96 m² |
| Inner face (plaster) | 23.25 m² | 5.79 m² | 17.46 m² |

And the volume: 24.00 x 0.25 = 6.00 m³ gross, 18.21 x 0.25 ≈ 4.55 m³ net, before considering which wall owns the corners.

From one wall, the "area" ranges from 17.46 to 24.75 m² depending on face and rule. An exporter's `NetSideArea` will be one of these numbers, or something close to one. Your BoQ needs the one that matches your rules.

## How to check a wall area in the model

When a number looks wrong, check it against the model rather than trust either side:

1. **Read the quantity set.** Most IFC viewers show property and quantity sets for a selected element. Note `Length`, `Height`, `Width`, `GrossSideArea`, `NetSideArea` and `NetVolume`.
2. **Check gross against length and height.** For a rectangular wall, `Length` x `Height` should be close to `GrossSideArea`. A large difference points to a sloping top, a join, or a different plane.
3. **List the openings.** Follow the wall's openings and their fillings. Add up the opening sizes. Note that a door's own width and height are often its nominal size, not the size of the opening it fills, so use the opening's dimensions where you can.
4. **Check net against gross.** `GrossSideArea` minus the openings should match `NetSideArea`. If it does not, look for recesses, voids without opening objects, or openings that cut the wall's edge.
5. **Cross-check with volume.** `NetVolume` / `Width` should be close to `NetSideArea` for a straight wall of constant thickness.

For many walls at once, a short script does the same. With the open-source IfcOpenShell library for Python:

```python
import ifcopenshell
import ifcopenshell.util.element as element

model = ifcopenshell.open("model.ifc")
for wall in model.by_type("IfcWall"):
    qtos = element.get_psets(wall, qtos_only=True)
    q = qtos.get("Qto_WallBaseQuantities") or qtos.get("BaseQuantities") or {}
    openings = [rel.RelatedOpeningElement for rel in wall.HasOpenings]
    print(wall.GlobalId, wall.Name, q.get("GrossSideArea"), q.get("NetSideArea"), len(openings))
```

Sort the output by the difference between gross and net, and look at the extremes first.

## Where this leads

boqlet measures a straight wall's area from its two faces with the openings cut, cross-checks it against volume and thickness, and keeps every opening linked to its wall, so the deduction rule is a setting your firm chooses rather than whatever the exporter decided. Each BoQ line shows its formula, the values used and the walls behind it. If that is the kind of takeoff you want, see the [plans](/pricing).
