"""
export_ifc_cost.py - the BoQ as an IFC4 IfcCostSchedule (review D-41), on D-40's export interface.

An unpriced bill of quantities (`UNPRICEDBILLOFQUANTITIES`) declared in its own IfcProject: one IfcCostItem per
section (nested as the BoQ's grouping nests, IfcRelNests in order) and per line, with its position number
(`Identification`), its text (`Name`) and its quantity as an IfcPhysicalSimpleQuantity in the project's SI units
(a converted value, never re-measured). A line to confirm has no quantity and says so. The schema is
buildingSMART's open IFC4 (no licensed content, rule 8); GlobalIds come from the BoQ and line keys, so the same run
writes the same file.
"""
from __future__ import annotations

import uuid
from typing import Any

import ifcopenshell
import ifcopenshell.guid

from .export_formats import layout
from .units import DIMENSION, PER_SI

NAMESPACE = uuid.UUID("0b0e5c2a-6f1d-4a3e-9d55-2f6a1c7e0b11")
QUANTITY = {"length": ("IfcQuantityLength", "LengthValue"), "area": ("IfcQuantityArea", "AreaValue"),
            "volume": ("IfcQuantityVolume", "VolumeValue"), "mass": ("IfcQuantityWeight", "WeightValue"),
            "count": ("IfcQuantityCount", "CountValue"), "lump": ("IfcQuantityCount", "CountValue"),
            "time": ("IfcQuantityTime", "TimeValue")}


def _guid(*parts: str) -> str:
    return str(ifcopenshell.guid.compress(uuid.uuid5(NAMESPACE, "\x1f".join(parts)).hex))


def export_ifc(result: dict[str, Any], meta: dict[str, Any]) -> bytes:
    lay = layout(result, {**meta, "profile": meta.get("profile") or "issue"})
    seed = str(meta.get("boqId") or meta.get("boq") or "boq")
    f = ifcopenshell.file(schema="IFC4")
    if meta.get("generatedAt"):     # the run's time, not the clock: the same run renders the same bytes
        f.header.file_name.time_stamp = str(meta["generatedAt"])[:19]
    units = f.create_entity("IfcUnitAssignment", Units=[
        f.create_entity("IfcSIUnit", UnitType="LENGTHUNIT", Name="METRE"),
        f.create_entity("IfcSIUnit", UnitType="AREAUNIT", Name="SQUARE_METRE"),
        f.create_entity("IfcSIUnit", UnitType="VOLUMEUNIT", Name="CUBIC_METRE"),
        f.create_entity("IfcSIUnit", UnitType="MASSUNIT", Prefix="KILO", Name="GRAM"),
        f.create_entity("IfcSIUnit", UnitType="TIMEUNIT", Name="SECOND"),
    ])
    project = f.create_entity("IfcProject", GlobalId=_guid(seed, "project"), Name=meta.get("project") or lay.title,
                              Description=meta.get("client") or None, UnitsInContext=units)
    schedule = f.create_entity("IfcCostSchedule", GlobalId=_guid(seed, "schedule"), Name=f"Bill of Quantities - {lay.title}",
                               PredefinedType="UNPRICEDBILLOFQUANTITIES", Status=meta.get("status") or None)
    f.create_entity("IfcRelDeclares", GlobalId=_guid(seed, "declares"), RelatingContext=project, RelatedDefinitions=[schedule])
    children: dict[int, list[Any]] = {}            # id(parent item or schedule) -> ordered children
    objects: dict[int, Any] = {id(schedule): schedule}
    stack: list[tuple[int, Any]] = []              # (depth, section item)
    trail: list[str] = []
    for row in lay.rows:
        if row.kind == "subtotal":
            continue
        while stack and stack[-1][0] >= row.depth and (row.kind == "section" or stack[-1][0] > row.depth):
            stack.pop()
            trail.pop()
        parent = stack[-1][1] if stack else schedule
        if row.kind == "section":
            trail.append(row.ref or row.description)
            item = f.create_entity("IfcCostItem", GlobalId=_guid(seed, "section", *trail), Identification=row.ref or None,
                                   Name=row.description, PredefinedType="NOTDEFINED")
            stack.append((row.depth, item))
        else:
            line = row.line
            item = f.create_entity("IfcCostItem", GlobalId=_guid(seed, "line", line["key"]), Identification=row.ref or None,
                                   Name=row.description[:255], Description=None if row.quantity is not None else "Quantity to confirm",
                                   PredefinedType="NOTDEFINED")
            # BUG-140: the measured quantity in its own unit, never the shown one: an imperial line's display is
            # rounded (D315), so converting it back would not be the measured value; the name keeps the shown unit
            quantity = _quantity(f, line["unit"], line["quantity"], row.unit)
            if quantity is not None:
                item.CostQuantities = [quantity]
        objects[id(item)] = item
        children.setdefault(id(parent), []).append(item)
    top = children.get(id(schedule), [])
    if top:
        f.create_entity("IfcRelAssignsToControl", GlobalId=_guid(seed, "control"), RelatingControl=schedule, RelatedObjects=top)
    for parent_id, items in children.items():
        if parent_id == id(schedule):
            continue
        parent = objects[parent_id]
        f.create_entity("IfcRelNests", GlobalId=_guid(seed, "nests", parent.GlobalId), RelatingObject=parent, RelatedObjects=items)
    return str(f.to_string()).encode("utf-8")  # type: ignore[no-untyped-call]


def _quantity(f: Any, unit: str, value: float | None, shown: str) -> Any:
    """The line's measured quantity (`value` in `unit`) in the file's SI units: m, m2, m3, kg, s; a count or a lump
    sum as a count. Its name says the unit the BoQ shows it in (`shown`: an imperial project's display unit)."""
    if value is None:
        return None
    dimension = DIMENSION.get(unit)
    if dimension not in QUANTITY:
        return None
    entity, attribute = QUANTITY[dimension]
    if dimension in ("count", "lump"):
        si: float = value
    elif dimension == "time":
        si = value * 3600 if unit == "h" else value
    else:
        si = value / PER_SI[unit]
    return f.create_entity(entity, Name=f"Quantity ({shown})", **{attribute: si})
