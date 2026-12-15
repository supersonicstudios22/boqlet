---
title: What a BIM model must contain before it becomes a bill of quantities
description: Classes, materials, storeys, quantity sets, openings and discipline models. What a model needs before a take-off can trust it, with a checklist for export.
date: 2026-12-15
key: model-readiness-for-boq
tags: [bim, ifc, model-quality, quantities, checklist]
---

A bill of quantities produced from a model can only be as good as the model. Software can measure geometry precisely, but it cannot tell what a wall is made of if nobody said, or which storey a slab belongs to if it was never assigned, or whether a structural column is also in the architect's model.

This article goes through what a model needs to contain before it is used for quantities, in the order a take-off reads it, and ends with a checklist to run before every export. It applies whatever you call the document at the end, whatever measurement practice your market follows and whatever authoring tool you use.

## Why a model that looks right can still measure badly

A model built for drawings and visualisation is judged by how it looks. A model used for quantities is judged by what it says about each element: what it is, what it is made of, where it is, and how big it is. Two models can look identical on screen and produce very different BoQs.

A take-off from a model reads, for each element:

- its **class**: wall, slab, door, beam;
- its **type and name**: which kind of wall;
- its **materials and layers**, with thicknesses;
- its **location**: building and storey;
- its **quantities**, stated by the authoring tool or measured from the geometry;
- its **relationships**: which openings it hosts, which assembly it belongs to.

Each section below covers one of these.

## Classes and types

The IFC class is the only part of an element's identity that is standardised. A wall exported as a wall can be measured as a wall in any tool; a wall exported as a generic proxy object is just "something".

- **Model with the right category or tool.** Use the wall tool for walls and the slab tool for slabs. A slab modelled with a wall tool, or a beam modelled as a generic object, exports with the wrong class.
- **Map custom objects to proper classes.** Most authoring tools let you choose the IFC class for a custom family or object on export. Use it, especially for anything you expect to see in the BoQ.
- **Keep proxies for what really has no class.** Furniture, entourage and site props can stay generic if they are not priced. Everything else should have a class.
- **Use types consistently.** Elements of the same build-up should share one type. A BoQ usually groups lines by type, so twelve slightly different copies of the same partition become twelve lines.

## Materials and names

Names are free text in IFC, which makes them the most fragile part of a model for quantities. In a run of over 300 public IFC files, unknown material names were the most common reason a BoQ could not be completed. See [what hundreds of public IFC files taught us](/blog/ifc-export-quality-across-authoring-tools).

- **Assign a material to every element that has one.** Walls, slabs, roofs, columns, beams and footings in particular. Elements without materials cannot be selected by material, so they cannot be priced as concrete, masonry or timber.
- **Use material layer sets for layered elements**, with real thicknesses, so each layer can be measured separately: masonry, insulation, lining.
- **Replace placeholders before export.** "Default", "Undefined", "Generic" and empty names say nothing. A take-off tool that is honest will ask about each one.
- **Keep one name for one material.** "Concrete" and "Concrete - Cast in Situ" in the same model are two names for the same thing, and someone has to say so.
- **Follow an office naming convention**, in whatever language the office works in. Consistency matters more than the language. A convention that puts the material and the thickness in the type name helps both people and software.
- **Strength classes and section names help.** A concrete grade in a material name implies concrete; a steel section designation lets mass be calculated from the section.

## Storeys and location

Professionals price floor by floor, so every element needs a place.

- Assign every element to a **storey**. Elements without one end up in a "no storey" group.
- Keep **storey names and elevations consistent** across discipline models. When models are combined, storeys at the same level are merged, and a name used at two levels causes confusion.
- Model **rooms or spaces** in the architectural model if finishes are to be measured per room. Rooms need a height and a closed boundary to have a volume and wall areas.

## Quantity sets and properties

IFC defines standard quantity sets, often called base quantities: length, area, volume and more per element. Many exporters can write them, but it is often an option that is off by default. See [IFC base quantities explained](/blog/ifc-base-quantities-explained) for what they contain.

- **Export base quantities if your tool offers them.** They give the take-off a second, join-aware number to set against the geometry.
- **Fill the common properties.** Flags such as IsExternal and LoadBearing in the standard property sets let rules separate external from internal walls and structural from non-structural elements.
- **Mark phase or status** for renovation work, so new, existing and demolished elements can be measured separately.
- **Do not rely on one number.** A model can state a volume that does not match its own geometry, especially at joins or after an export problem. A good take-off compares both and asks when they disagree.

How quantities are read also depends on how the measurement treats openings and faces; [gross versus net wall area](/blog/gross-vs-net-wall-area-ifc) covers that in detail.

## Openings

Deductions for doors and windows depend on the model knowing which wall each one sits in.

- **Host doors and windows in their walls**, so the exporter writes the opening and its filling. A window placed next to a wall rather than in it leaves the wall uncut, and no area is deducted.
- **Cut openings with the opening tool**, not by splitting walls around a gap. A split wall is two walls and an unmodelled lintel.
- **Mark recesses and niches** as recesses where your tool allows it, so they are not counted as through-openings.

## Assemblies

Some elements are made of parts: a roof made of slabs, a stair made of flights and landings, a curtain wall made of panels and mullions. A BoQ measures either the whole or the parts, never both.

- Use the authoring tool's assembly objects for stairs, roofs and curtain walls, so the IFC records which parts belong together.
- Make sure the parts have materials and geometry. An assembly with no body of its own can still be measured through its parts, but only if they are there.

## Discipline models and double counting

Real projects have one model per discipline: architecture, structure, building services. They overlap on purpose: the architect models structural walls and slabs to draw them, and the engineer models them again to design them. A BoQ that adds both counts the concrete twice.

To combine discipline models without double counting:

- **Agree who owns what.** Load-bearing walls, slabs, columns and foundations usually belong to structure; partitions, finishes, doors and windows to architecture. Write it down for the project.
- **Use shared coordinates.** Models that do not sit in the same place cannot be compared. Shared elements with the same identity, or matching georeferencing, are what lets software line models up.
- **Keep element identity stable.** If the same element appears in two models, the same GlobalId is the strongest evidence that it is one element. Copying elements between files creates new ids.
- **Exclude what you will not price** from each model (furniture from the architectural model, say), or let the take-off apply a scope per model.

In boqlet each model in a project has a discipline. When models are combined, elements with the same GlobalId are taken once, each discipline takes what it owns, and where two models put an element of the same class in the same place, the engine asks which model to keep instead of guessing. Where two models disagree on coordinates, the engine works out the offset from shared elements or georeferencing and asks before comparing them aligned. The models themselves are never changed.

## What is not modelled is not in the BoQ

Even a perfect model leaves out work: preliminaries, site setup, often screeds, plaster, skirtings and external works. A model-based BoQ contains what the models contain. The rest comes from rules that derive it (formwork from concrete, paint from plasterboard) or from lines added by hand. A good tool says so plainly instead of implying completeness.

## Pre-export checklist

Run through this before every model version that will be used for quantities:

1. Elements use the right tools and categories, and custom objects are mapped to proper IFC classes.
2. Generic proxies are limited to things that will not be priced.
3. Every structural and envelope element has a material; layered elements have layer sets with real thicknesses.
4. No placeholder names such as "Default" or "Generic" remain on elements that will be priced.
5. Type and material names follow the office convention, and each material has one name.
6. Every element is assigned to a storey, and storey names and levels match the other discipline models.
7. Rooms or spaces are placed and bounded where finishes will be measured per room.
8. Doors and windows are hosted in their walls; openings are cut, not left as gaps.
9. IsExternal, LoadBearing and phase or status are filled where they matter.
10. Base quantities are switched on in the export setup, if the tool offers them.
11. Shared coordinates are set, and every discipline exports in the same coordinate system.
12. Design options are resolved, or only one option is exported.
13. The export setup, schema and tool version are the same as for the previous model version.
14. The exported file has been opened in a viewer and spot-checked before it is sent.

The tool-specific settings are covered in [exporting Revit to IFC for quantities](/blog/revit-ifc-export-for-quantities) and [the Archicad IFC translator for quantities](/blog/archicad-ifc-translator-for-quantities).

## Closing

None of this is extra work invented for the take-off. A model with proper classes, materials, storeys and openings is a better model for coordination, drawings and facility management too. boqlet reads whatever a model provides, reports what it is missing in an input check before any BoQ is made, and asks about the rest. More on the approach is on the [blog](/blog), and the [plans](/pricing) show what each includes.
