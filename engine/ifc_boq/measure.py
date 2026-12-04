"""
measure.py - ParsedModel + dictionaries -> MeasuredElement[]  (packages/types/src/measured.ts)

This is where the engine decides WHICH number to trust for each element. It never
looks at rules. Rules only consume what is measured here.

Adoption policy (v0, constants below; documented in docs/architecture/engine.md):
  volume      reported (IFC BaseQuantities, then authoring-tool sets, see
              data/quantity_sources.json) when present, else geometry. If both exist and
              differ beyond TOLERANCE the reported value is still used (it is usually
              join-aware, see the Duplex party wall) and a warning is logged.
              Geometry volume is used only from a closed mesh (watertight, or closed with
              T-junctions, see parse.closed_surface).
  unit errors a stated volume, area or length within UNIT_SCALE_TOL of 10^±3 / 10^±6 times
              a closed mesh's value is an exporter unit error (D71): the geometry is used, the
              contradiction question recommends it, `unit_scale` records the factor.
  thickness   material layer set total, else reported, else smallest extent of the
              oriented bounding box (world axes would give a rotated wall's diagonal).
  contradictions  reported volume vs a closed mesh, a reported area vs a clear plate's sides, or a
              layer-set / reported thickness vs the geometry (volume over the mean side area),
              differing by more than contradictionWarnPct (resolution settings, default 10 %): a
              `contradiction` question asks, per class and type, which to use; above
              contradictionBlockPct (default 50 %) it blocks, unless a unit error (D73). Unanswered,
              the reported value is kept, except where it is implausible (outside 0.5-2x a closed
              mesh, D73) and for a horizontal plate's stated Width quantity (D72): there the geometry
              is used. A net area larger than its set's gross area is never read.
  wall area   the mean of its two measured faces (openings cut) when the mesh is a clear plate
              standing up, its box at most WALL_FACES_BOX x the thickness (A-09: a notched or
              partial body keeps its face area; volume / thickness is the cross-check, through the
              thickness contradiction), else net_volume / thickness (curved walls, open meshes, no
              sides), else reported area. Authoring-tool "Area" is often inconsistent: not used.
  other area  reported area, else net_volume / thickness (never from a reported volume the
              geometry contradicts: then a clear plate's mean side area), else for a roof with its
              own closed body and no layer set the faces looking up (A-15; plan = their projection,
              thickness = volume / area), else (open surface models such as road markings) the
              one-sided mesh area.
  gross       net + area of the openings hosted by the element.
  length      reported, else the oriented box: columns and piles along the most vertical
              axis, other linear elements the longest extent (sloped and rotated members),
              others the longest horizontal extent.
  perimeter   reported, else for a closed slab-like prism (S - 2V/t) / t; split (A-13) into
              perimeter_openings (2 x (width + height) of each opening through it) and
              perimeter_outer (the rest; a reported perimeter is taken as both together).
  vertical    footings, columns, beams: vertical_face_area = the closed mesh's faces standing up (sides
              and ends) less the part against another solid (parse `verticalFaces`), else the box:
              footings 2 x (length + width) x height (A-10), columns and beams 2 x (the two plan
              extents of the oriented box) x its vertical extent (D-02). Formwork to their sides.
  soffit      beams: soffit_area = the faces looking down less the part on another solid (parse
              `downFaces`), else the plan extents of the box (D-02: formwork to the soffit).
  aggregates  an element without its own body (a roof made of slabs) takes the sum of
              its parts' adopted volume and planar area.
  class       IFC2x3 generic distribution occurrences take the class their type names
              (IfcFlowSegment + IfcDuctSegmentType -> IfcDuctSegment).
  family      the nearest listed class up the schema's supertypes (families.ts).
  discipline  "mep" for distribution elements, else the model's discipline guess.
  height      door/window OverallHeight, else reported, else vertical geometry extent.
  faces       real sides from geometry with the rooms lying on them (side_faces), else
              side a and b (walls) / top and bottom (slabs) each = main area. A room's contact from a
              2nd-level space boundary when the model has one (its net face), else the room solid's; what
              embedded columns and beams take on a face comes off that face only (face_cut, D-42b).
  embedded    linear elements (columns, beams, members) sharing solid volume with a planar
              element (parse's overlap check): volume, and volume / thickness as area; `faces`: the
              measured faces it is already off (D-42b).
  layers      one per material layer: area = main net area, volume = area x thickness.
  steel mass  nominal kg/m: stated in the section's designation (W310X60, 200UB25.4, UB 305x165x40),
              else from the IFC profile's dimensions, else from the designation's dimensions (CHS, SHS,
              RHS, angles) x the metal's density (data/sections.json, section_mass(), D-03); otherwise
              rules use volume x density.
"""
from __future__ import annotations

import fnmatch
import json
import math
import os
import re
from collections import defaultdict
from collections.abc import Callable
from functools import cache
from typing import Any, TypeGuard, cast

import ifcopenshell.ifcopenshell_wrapper as ifc_schema

from .expr import fmt
from .geometry import CONTACT_TOL, thin_axis
from .log import CalcLog
from .names import UNSPECIFIED, Resolver

Json = dict[str, Any]

HERE = os.path.dirname(os.path.abspath(__file__))
FAMILIES = json.load(open(os.path.join(HERE, "data", "families.json"), encoding="utf-8"))["IFC_FAMILIES"]
SOURCES = json.load(open(os.path.join(HERE, "data", "quantity_sources.json"), encoding="utf-8"))
# review D-44: authoring tools' status properties (ArchiCAD's renovation status), as data
STATUS_SOURCES = json.load(open(os.path.join(HERE, "data", "status_sources.json"), encoding="utf-8"))["sources"]


def tool_status(el: Json) -> str | None:
    """An element's status from an authoring tool's own property (data/status_sources.json), else None."""
    for src in STATUS_SOURCES:
        value = ((el.get("psets") or {}).get(src["pset"]) or {}).get(src["property"])
        if value not in (None, ""):
            return str(src["values"].get(str(value).strip().lower(), "new"))
    return None
SECTIONS = json.load(open(os.path.join(HERE, "data", "sections.json"), encoding="utf-8"))["families"]
SECTION_PATTERNS = [(f, re.compile(f["pattern"], re.IGNORECASE)) for f in SECTIONS]
MATERIAL_SOURCES = json.load(open(os.path.join(HERE, "data", "material_sources.json"), encoding="utf-8"))["material"]
TOLERANCE = 0.01
CONTRADICTION = 0.10     # default contradictionWarnPct: reported vs geometry beyond this (and THICKNESS_MIN): ask
CONTRADICTION_BLOCK = 0.50   # default contradictionBlockPct: beyond this the question blocks (unless a unit error)
THICKNESS_MIN = 0.005    # m
WALL_FACES_BOX = 1.5     # a wall's faces are its area only when its oriented box is at most this x its thickness thick
# a stated value this many times the closed mesh's (within UNIT_SCALE_TOL) is an exporter unit error
# (mm3 or litres written as m3, mm2 as m2, mm as m): the geometry is used (DEC-31)
UNIT_SCALES = (1e3, 1e-3, 1e6, 1e-6)
UNIT_SCALE_TOL = 0.02
QUANTITY_UNIT = {"volume": "m3", "area": "m2", "length": "m", "thickness": "m"}
PLANAR_VERTICAL = ("IfcWall", "IfcCurtainWall", "IfcPlate")
LINEAR_VERTICAL = ("IfcColumn", "IfcPile")
VERTICAL_FACE_CLASSES = ("IfcFooting", "IfcColumn", "IfcBeam")   # formwork to their sides and ends: vertical_face_area (A-10, D-02)
ROOM_FIELDS = {"room_perimeter": "perimeter"}      # a room quantity kind -> the measured field it fills (E-10)
OPENING_FILLS = ("IfcDoor", "IfcWindow")       # elements that fill a wall's opening (E-11)
INTERNAL_WALL_TERMS = ("wall.internal", "wall.partition", "wall.lining")   # a type that says the wall is internal
SOFFIT_CLASSES = ("IfcBeam",)             # formwork to the faces looking down: soffit_area (D-02)
# a column's or beam's face against one of these is cast against it, not formed; against a timber joist or a
# steel beam fixed later, it is still formed (D-02)
FORMED_AGAINST = ("concrete", "masonry")
PHASE_MAP = {"new construction": "new", "new": "new", "existing": "existing"}
# IFC Pset_<Element>Common.Status (PEnum_ElementStatus); other values (OTHER, NOTKNOWN, UNSET) count as new
STATUS_MAP = {"NEW": "new", "EXISTING": "existing", "DEMOLISH": "demolish", "TEMPORARY": "temporary"}
ROOM_COLUMNS = ("IfcColumn",)   # standing in a room they take floor and ceiling area (beams do not)
# IFC2x3 distribution occurrences are generic; the specific class is on the type (IfcDuctSegmentType)
GENERIC_2X3 = {"IfcFlowSegment", "IfcFlowFitting", "IfcFlowTerminal", "IfcFlowController", "IfcFlowMovingDevice",
               "IfcFlowStorageDevice", "IfcFlowTreatmentDevice", "IfcEnergyConversionDevice",
               "IfcDistributionControlElement", "IfcDistributionFlowElement", "IfcDistributionElement"}


@cache
def ancestry(cls: str, schema: str = "IFC4X3_ADD2") -> tuple[str, ...]:
    """cls and its supertypes, nearest first. Looks in the model's schema, then IFC4.3
    (an IFC2x3 type can name an IFC4 class). Just (cls,) if no schema knows it."""
    for name in (schema, {"IFC4X3": "IFC4X3_ADD2"}.get(schema), "IFC4X3_ADD2"):
        if not name:
            continue
        try:
            d = ifc_schema.schema_by_name(name).declaration_by_name(cls)
        except Exception:
            continue
        out = []
        while d is not None:
            out.append(d.name())
            d = d.supertype()  # type: ignore[attr-defined]  # an element class names an entity, which has one
        return tuple(out)
    return (cls,)


def family_of(cls: str, schema: str = "IFC4X3_ADD2") -> str:
    return next((FAMILIES[c] for c in ancestry(cls, schema) if c in FAMILIES), "countable")


def formed_faces(m: Json, faces: Json, measured: Json, log: CalcLog) -> None:
    """A column's or beam's faces less the part against a concrete or masonry element (cast against it):
    the part against other materials (a timber joist, a steel beam fixed later) is still formed (D-02)."""
    bits = []
    for field, f in faces.items():
        cast = [w for w in f.get("with", ()) if under_any((measured.get(w["elementId"]) or {}).get("material"), FORMED_AGAINST)]
        less = min(f["area"], sum(w["area"] for w in cast))
        other = sum(w["area"] for w in f.get("with", ())) - less
        m[field] = max(0.0, f["area"] - less)
        word = "vertical faces" if field == "vertical_face_area" else "soffit"
        bits.append(f"{word} {fmt(round(f['area'], 3))} m2"
                    + (f" less {fmt(round(less, 3))} m2 against {len(cast)} concrete or masonry element(s)" if less else "")
                    + (f" ({fmt(round(other, 3))} m2 against other materials not deducted)" if other > 1e-9 else "")
                    + f" = {fmt(round(m[field], 3))} m2")
    log.detail("measure", f"{m.get('name') or m['guid']}: formwork faces: " + "; ".join(bits), guid=m["guid"],
               code="log.measure.formwork_faces", params=dict(name=m.get("name") or m["guid"], faces=bits))


def under_any(term: str | None, roots: tuple[str, ...]) -> bool:
    if not term:
        return False
    return any(term == r or term.startswith(r + ".") for r in roots)


def member_box(obb: list[float] | None, obb_axes: list[list[float]] | None) -> tuple[float, float, float] | None:
    """(plan extent 1, plan extent 2, vertical extent) of an oriented box: its most vertical axis is the
    height (a column's length, a beam's depth), the other two lie in plan. None without a box."""
    if not obb or not obb_axes or len(obb) != 3:
        return None
    up = max(range(3), key=lambda i: abs(obb_axes[i][2]))
    e1, e2 = (obb[i] for i in range(3) if i != up)
    return e1, e2, obb[up]


def nominal_mass_per_length(profile: str | None) -> float | None:
    """kg/m a section designation states itself (W310X60, 200UB25.4, UB 305x165x40); see section_mass."""
    found = section_mass(profile, None, None)
    return found[0] if found else None


LB_FT = 1.48816394     # kg/m per lb/ft
INCH = 25.4            # mm


def _num(s: str) -> float:
    """12, 7.9, .25, 3/8, 1 1/2 (inches)."""
    s = s.strip()
    if "/" in s:
        whole, _, frac = s.rpartition(" ")
        a, b = frac.split("/")
        return (float(whole) if whole.strip() else 0.0) + float(a) / float(b)
    return float(s)


def _groups(m: re.Match[str]) -> dict[str, str]:
    """A family pattern's named groups, an alternative's `<name>2` folded into `<name>`."""
    return {k.rstrip("2"): v for k, v in m.groupdict().items() if v is not None}


def section_mass(profile: str | None, profile_rec: Json | None, density: float | None) -> tuple[float, str] | None:
    """(kg/m, how) of a steel section (review D-03), in this order:
    1. the designation states it (W310X60, 200UB25.4, UB 305x165x40; W12X26 is lb/ft: an imperial W's depth is
       at most 44 in), data/sections.json method `stated`;
    2. the IFC profile's own dimensions (an I, channel, angle, tee, hollow or solid section) x density;
    3. the dimensions the designation states (CHS 88.9x5.0, SHS 100x100x5, L127X127X9.5) x density.
    2 and 3 need a density (the element's metal). No section table is bundled (rule 8): IPE 200 without the
    profile's dimensions finds nothing, and rules fall back to volume x density."""
    name = re.sub(r"\s+", " ", profile.strip()) if profile else ""
    hit = None
    for fam, rx in SECTION_PATTERNS if name else ():
        if m := rx.match(name):
            hit = fam, _groups(m)
            break
    if hit and hit[0]["method"] == "stated":
        fam, g = hit
        mass = float(g["mass"])
        if fam.get("imperialDepthMax") and float(g["depth"]) <= fam["imperialDepthMax"]:
            return mass * LB_FT, f"{fmt(mass)} lb/ft stated in the designation"
        return mass, "stated in the designation"
    if density and profile_rec and (area := profile_area(profile_rec)):
        return area * density, (f"from the profile's dimensions ({profile_rec['ifcClass']}): "
                                f"{fmt(round(area * 1e6, 1))} mm2 x {fmt(density)} kg/m3")
    if density and hit:
        fam, g = hit
        dims = {k: _num(v) for k, v in g.items()}
        inch = any("/" in v for v in g.values()) or (max(dims.values()) <= 30 and dims.get("t", 1) < 1)
        if inch:
            dims = {k: v * INCH for k, v in dims.items()}
        t = dims["t"]
        if fam["method"] == "chs":
            area, how = math.pi * t * (dims["d"] - t), "pi x t x (D - t)"
        elif fam["method"] == "rhs":
            # corners taken as cold-formed with an outer radius of 2 t (an approximation)
            area, how = 2 * t * (dims["h"] + dims["b"] - 2 * t) - (4 - math.pi) * 3 * t * t, "2 t (h + b - 2 t), corners of outer radius 2 t"
        else:
            area, how = t * (dims["h"] + dims["b"] - t), "t (h + b - t), root radius left out"
        if area > 0:
            return area * 1e-6 * density, (f"from the designation's dimensions{' (inches)' if inch else ''}: {how} = "
                                           f"{fmt(round(area, 1))} mm2 x {fmt(density)} kg/m3")
    return None


def profile_area(p: Json) -> float | None:
    """Cross-section area (m2) of a parametric IFC profile from its own dimensions (D-03), fillets included.
    None for a free-form profile or a missing dimension."""
    v, cls = p.get("params") or {}, p.get("ifcClass")
    try:
        if cls == "IfcIShapeProfileDef":
            b, h, tw, tf, r = v["OverallWidth"], v["OverallDepth"], v["WebThickness"], v["FlangeThickness"], v.get("FilletRadius", 0)
            return float(2 * b * tf + (h - 2 * tf) * tw + (4 - math.pi) * r * r)
        if cls == "IfcUShapeProfileDef":
            b, h, tw, tf, r = v["FlangeWidth"], v["Depth"], v["WebThickness"], v["FlangeThickness"], v.get("FilletRadius", 0)
            return float(2 * b * tf + (h - 2 * tf) * tw + (4 - math.pi) / 2 * r * r)
        if cls == "IfcTShapeProfileDef":
            b, h, tw, tf, r = v["FlangeWidth"], v["Depth"], v["WebThickness"], v["FlangeThickness"], v.get("FilletRadius", 0)
            return float(b * tf + (h - tf) * tw + (4 - math.pi) / 2 * r * r)
        if cls == "IfcLShapeProfileDef":
            h, t, r = v["Depth"], v["Thickness"], v.get("FilletRadius", 0)
            return float(t * (h + v.get("Width", h) - t) + (4 - math.pi) / 4 * r * r)
        if cls == "IfcCShapeProfileDef":
            h, b, t, g = v["Depth"], v["Width"], v["WallThickness"], v.get("Girth", 0)
            return float(t * (h + 2 * b + 2 * g - 4 * t))
        if cls == "IfcRectangleHollowProfileDef":
            x, y, t = v["XDim"], v["YDim"], v["WallThickness"]
            ro, ri = v.get("OuterFilletRadius", 0), v.get("InnerFilletRadius", 0)
            return float(x * y - (x - 2 * t) * (y - 2 * t) - (4 - math.pi) * (ro * ro - ri * ri))
        if cls == "IfcCircleHollowProfileDef":
            r, t = v["Radius"], v["WallThickness"]
            return float(math.pi * (r * r - (r - t) ** 2))
        if cls == "IfcRectangleProfileDef":
            return float(v["XDim"] * v["YDim"])
        if cls == "IfcCircleProfileDef":
            return float(math.pi * v["Radius"] ** 2)
    except KeyError:
        return None
    return None


# The sources' set-name patterns, compiled once: fnmatch.fnmatch per set and pattern was most of a
# Duplex run (~0.4 s of 0.6, TF-134). Case-sensitive, as fnmatch is on Linux where the engine runs.
_SOURCE_PATTERNS = {kind: [(re.compile(fnmatch.translate(set_glob)).match, prop) for set_glob, prop in sources]
                    for kind, sources in SOURCES.items() if isinstance(sources, list)}


def _number(v: Any) -> TypeGuard[float]:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and v > 0


def source(basis: str, from_: str | None = None, uses: tuple[str, ...] | list[str] | None = None,
           geometry: float | None = None, stated: float | None = None, question: str | None = None) -> Json:
    """Where a measured value came from (review C-10, `MeasuredSource` in measured.ts): how it was found
    (`basis`), the set and property it was read from, the fields it was computed from or checked against,
    the other source's value when it differs from the one used, and the answer that chose it."""
    out: Json = {"basis": basis}
    if from_:
        out["from"] = from_
    if uses:
        out["uses"] = list(uses)
    if geometry is not None:
        out["geometry"] = round(float(geometry), 6)
    if stated is not None:
        out["stated"] = round(float(stated), 6)
    if question:
        out["question"] = question
    return out


def find_reported(el: Json, kind: str, skipped: list[tuple[str, float, float]] | None = None
                  ) -> tuple[float, str] | tuple[None, None]:
    """First reported value for a quantity kind: (value, "Set.Prop") or (None, None).
    A net value larger than the gross one of the same set (NetArea > GrossArea, NetSideArea >
    GrossSideArea) is impossible by definition and skipped; Revit 2021 IFC4 writes the whole surface
    as Qto_SlabBaseQuantities.NetArea (QS-003). Areas only: for volumes it is not known which one is wrong
    (S08's GrossVolume is the x1000 one). `skipped` collects (source, net, gross) of those."""
    for matches, prop in _SOURCE_PATTERNS.get(kind, []):
        for bucket in (el["quantities"]["reported"], el["psets"]):
            for set_name, props in bucket.items():
                if matches(set_name):
                    v = props.get(prop)
                    if _number(v):
                        gross = props.get("Gross" + prop[3:]) if kind == "area" and prop.startswith("Net") else None
                        if _number(gross) and v > gross * (1 + TOLERANCE):
                            if skipped is not None:
                                skipped.append((f"{set_name}.{prop}", float(v), float(gross)))
                            continue
                        return float(v), f"{set_name}.{prop}"
    return None, None


def material_from_properties(el: Json) -> str | None:
    """The material an element's properties name when the IFC associates none (data/material_sources.json)."""
    for set_glob, prop in MATERIAL_SOURCES:
        for sets in (el.get("psets") or {}, el.get("typePsets") or {}):
            for name, props in sets.items():
                v = props.get(prop) if isinstance(props, dict) and fnmatch.fnmatchcase(name, set_glob) else None
                if isinstance(v, str) and v.strip():
                    return v.strip()
    return None


def common_pset(el: Json) -> Json:
    for name, props in el["psets"].items():
        if name.startswith("Pset_") and name.endswith("Common"):
            return cast(Json, props)
    for name, props in el.get("typePsets", {}).items():
        if name.startswith("Pset_") and name.endswith("Common"):
            return cast(Json, props)
    return {}


def contradiction_id(what: str, cls: str, type_name: str | None) -> str:
    return f"contradiction:{what}:{cls}:{type_name or ''}"


def unit_scale(stated: float | None, measured: float | None) -> float | None:
    """The factor (stated / measured) when it is within UNIT_SCALE_TOL of 10^±3 or 10^±6: an exporter
    unit error, not a modelling difference. None otherwise."""
    if not stated or not measured or stated <= 0 or measured <= 0:
        return None
    r = stated / measured
    return next((f for f in UNIT_SCALES if abs(r / f - 1) <= UNIT_SCALE_TOL), None)


def contradiction_thresholds(settings: Json | None) -> tuple[float, float]:
    """(warn, block) as fractions from the resolution settings (percentages; defaults 10 and 50). The block
    threshold is never below the warn threshold."""
    settings = settings or {}
    warn = float(settings.get("contradictionWarnPct", CONTRADICTION * 100)) / 100
    block = float(settings.get("contradictionBlockPct", CONTRADICTION_BLOCK * 100)) / 100
    return warn, max(block, warn)


def implausible(stated: float, measured: float) -> bool:
    """A stated value outside 0.5-2x the closed mesh's: the geometry is the likelier one (DEC-31)."""
    return not 0.5 <= stated / measured <= 2.0


def scale_label(factor: float) -> str:
    """1000 -> "1000", 0.001 -> "1/1000"."""
    return f"{factor:.0f}" if factor >= 1 else f"1/{1 / factor:.0f}"


def _unit_error(log: CalcLog, el: Json, what: str, stated: float, measured: float, factor: float, source: str | None) -> str:
    """Log a stated value taken as a unit error; returns the note for the element."""
    name = el.get("name") or el["id"]
    unit = QUANTITY_UNIT[what]
    note = (f"stated {what} {fmt(round(stated, 3))} {unit} ({source}) looks like a unit error "
            f"(x{scale_label(factor)} the geometry): geometry {fmt(round(measured, 4))} {unit} used")
    log.detail("measure", f"{name}: {note}", guid=el["id"], code="log.measure.unit_scale",
               params=dict(name=name, quantity=what, stated=stated, geometry=measured, scale=scale_label(factor),
                           source=source, unit=unit))
    return note


def opening_kind(o: Json) -> str:
    """door / window by filling; recess when marked so (IFC4 RECESS, IFC2x3 ObjectType "Recess") or when its body
    reaches one face of its host or none (review D-42: a niche found from the geometry); else void."""
    kind = {"IfcDoor": "door", "IfcWindow": "window"}.get(o.get("fillingClass") or "")
    if kind:
        return kind
    if str(o.get("predefinedType") or "").upper() == "RECESS" or "recess" in str(o.get("objectType") or "").lower():
        return "recess"
    if o.get("faces") is not None and len(o["faces"]) < 2:
        return "recess"
    return "void"


def opening_record(o: Json, depth: float | None = None) -> Json:
    """Parsed opening -> MeasuredElement opening."""
    kind = opening_kind(o)
    w, h = o.get("width"), o.get("height")
    return {"guid": o["id"], "kind": kind, "width": w, "height": h, "area": o.get("area"),
            "depth": o.get("depth") or depth, "perimeter": 2 * ((w or 0) + (h or 0)),
            "filling_guid": o.get("fillingId"), "filling_class": o.get("fillingClass"),
            **({"faces": list(o["faces"])} if o.get("faces") is not None else {})}


def build(parsed: Json, rv: Resolver, log: CalcLog, model_id: str | None = None,
          discipline: str | None = None, answers: Json | None = None,
          questions: list[Json] | None = None, settings: Json | None = None) -> tuple[list[Json], list[Json]]:
    """Returns (MeasuredElement dicts, name resolutions for questions).
    model_id / discipline: set by federation (the run's id for this model, the user's tag);
    default to the file hash and the parser's discipline guess. `answers` to earlier
    `contradiction` questions are applied; new ones are appended to `questions`. `settings`: the
    resolution settings (contradictionWarnPct, contradictionBlockPct; defaults 10 and 50)."""
    answers = answers if answers is not None else {}      # an empty _Answers still carries preferences (E-18)
    asked: dict[str, Json] = {}
    pending_faces: dict[str, Json] = {}              # column/beam guid -> faces whose contacts wait for materials
    from_sides: set[str] = set()                     # planar elements whose faces are their measured sides (D-42b)
    warn, block = contradiction_thresholds(settings)

    def ask(*args: Any, **kw: Any) -> None:
        _ask(asked, *args, block=block, **kw)  # type: ignore[misc]  # args stop before `block`
    mats = {m["id"]: m["name"] for m in parsed["catalogues"]["materials"]}
    lsets = {l["id"]: l for l in parsed["catalogues"]["layerSets"]}
    types = {t["id"]: t for t in parsed["catalogues"]["types"]}
    profiles = {p["id"]: p for p in parsed["catalogues"]["profiles"]}
    classifications = {c["id"]: c for c in parsed["catalogues"]["classifications"]}
    spatial = {s["id"]: s for s in parsed["spatial"]}
    openings_by_host = defaultdict(list)
    for o in parsed["openings"]:
        if o.get("hostId"):
            openings_by_host[o["hostId"]].append(o)
    spaces_of = defaultdict(set)
    for r in parsed["relationships"]:
        if r["kind"] == "space_boundary":
            spaces_of[r["elementId"]].add(r["spaceId"])
    by_id = {e["id"]: e for e in parsed["elements"]}
    model_discipline = discipline or parsed["header"].get("disciplineGuess", "unknown")
    model_id = model_id or parsed["header"]["source"]["sha256"][:12]
    schema = parsed["header"].get("ifcSchema", "IFC4")
    resolutions: list[Json] = []
    out: list[Json] = []
    rooms = {}                                   # space id -> (name, space_type)
    for sp_ in parsed["spatial"]:
        if sp_["kind"] == "space":
            raw = sp_.get("longName") or sp_.get("name")
            res = rv.resolve("space_name", raw, {"ifc_class": "IfcSpace"}) if raw else None
            if res:
                resolutions.append({**res, "ctx": {"ifc_class": "IfcSpace"}, "guid": sp_["id"]})
            rooms[sp_["id"]] = (raw, res["term"] if res else None)

    for el in parsed["elements"]:
        cls = el["ifcClassBase"]
        notes: list[str] = []
        prov: dict[str, str] = {}
        src: dict[str, Json] = {}        # field -> where its value came from (review C-10)
        decided: list[str] = []          # contradiction answers that decided how it is measured (A-06)
        first_resolution = len(resolutions)
        type_cls = types.get(el.get("typeId"), {}).get("ifcClass", "")
        cls_note = None
        if cls in GENERIC_2X3 and type_cls.endswith("Type") and type_cls[:-4] != cls:
            cls_note = f"class {cls} taken as {type_cls[:-4]} (from its type {type_cls})"
            cls = type_cls[:-4]
        fam = family_of(cls, schema)
        discipline = "mep" if "IfcDistributionElement" in ancestry(cls, schema) else model_discipline
        ctx = {"ifc_class": cls, "predefined_type": el.get("predefinedType"), "discipline": discipline}

        # ---------- names (dictionary) ----------
        hints: Json = {}
        for fld, raw in (("name", el.get("name")), ("object_type", el.get("objectType"))):
            for k, v in rv.extract(fld, raw, ctx).items():
                hints.setdefault(k, v["value"])
        type_name = hints.pop("type_name", None) or types.get(el.get("typeId"), {}).get("name") or el.get("objectType")
        family_name = hints.pop("family", None)
        if type_name:
            for k, v in rv.extract("type_name", type_name, ctx).items():
                hints.setdefault(k, v["value"])
        layer_res, main_raw, materials_raw = [], None, []
        ref = el.get("materialRef")
        layer_set = None
        if ref:
            if ref["kind"] == "single":
                main_raw = mats.get(ref["materialId"])
            elif ref["kind"] == "list":
                materials_raw = [mats.get(i) for i in ref["materialIds"] if mats.get(i)]
                main_raw = materials_raw[0] if materials_raw else None
            elif ref["kind"] == "layerSet":
                layer_set = lsets.get(ref["layerSetId"])
                for i, layer in enumerate((layer_set or {"layers": []})["layers"]):
                    raw = mats.get(layer.get("materialId"))
                    r = rv.resolve("layer_material", raw, ctx)
                    resolutions.append({**r, "ctx": ctx, "guid": el["id"]})
                    for k, v in rv.extract("layer_material", raw, ctx).items():
                        hints.setdefault(k, v["value"])
                    layer_res.append({"index": i, "term": r["term"], "raw": raw, "thickness": layer["thickness"]})
                solid = [l for l in layer_res if not (l["term"] and rv.under(l["term"], "air_gap"))]
                if layer_res:
                    main_raw = max(solid or layer_res, key=lambda l: l["thickness"])["raw"]
            elif ref["kind"] in ("profileSet", "constituentSet"):
                items = ref.get("items", [])
                main_raw = next((mats.get(i["materialId"]) for i in items if i.get("materialId")), None)
        if main_raw is None and not ref:
            main_raw = material_from_properties(el)       # no IfcMaterial: a property naming it (A-33)
        mat = rv.resolve("material", main_raw, ctx) if main_raw else None
        if mat:
            resolutions.append({**mat, "ctx": ctx, "guid": el["id"]})
            for k, v in rv.extract("material", main_raw, ctx).items():
                hints.setdefault(k, v["value"])
        typ = rv.resolve("type_name", type_name, ctx) if type_name else None
        if typ:
            resolutions.append({**typ, "ctx": ctx, "guid": el["id"]})
        # E-10 (N-08): a name the decision layer resolved (an answer to `name:{field}:{raw}`) is named on the element
        for r in resolutions[first_resolution:]:
            entry = str(r.get("entryId") or "")
            if entry.startswith("decision:") and (qid := "name:" + entry[len("decision:"):]) not in decided:
                decided.append(qid)
        # the type name names a material the element's own materials do not have (D-04): asked per class and
        # type; answered "name", the type name's material is the element's material. Parts of an aggregate are
        # left out (a curtain wall's mullions carry the wall's type name, "...Glazing")
        if type_name and not el.get("parentId"):
            said = rv.resolve("material", type_name, ctx).get("term")
            own = sorted(({l["term"] for l in layer_res if l["term"]} | ({mat["term"]} if mat and mat["term"] else set()))
                         - {"unspecified"})
            if said and said != "unspecified" and own and not any(o.split(".")[0] == said.split(".")[0] for o in own):
                qid = contradiction_id("material", cls, type_name)
                if answers.get(qid) == "name":
                    mat = {**(mat or {}), "term": said}
                    decided.append(qid)
                    notes.append(f"material {said} from the type name '{type_name}' (answer), not {', '.join(own)}")
                elif answers.get(qid) == "layers":
                    decided.append(qid)
                else:
                    ask_about(asked, qid, "material", cls, type_name, el["id"], {"nameMaterial": said, "materials": own})

        # ---------- geometry & reported values ----------
        g = el["quantities"]["geometry"]
        kids = [by_id[c] for c in el.get("childIds", []) if c in by_id]
        geo_vol = g.get("volume")
        if not geo_vol and kids:
            vols = [k["quantities"]["geometry"].get("volume") for k in kids]
            geo_vol = sum(v for v in vols if v) or None
        bmin, bmax = g.get("bboxMin"), g.get("bboxMax")
        if not bmin and kids:
            ks = [k["quantities"]["geometry"] for k in kids if k["quantities"]["geometry"].get("bboxMin")]
            if ks:
                bmin = [min(k["bboxMin"][i] for k in ks) for i in range(3)]
                bmax = [max(k["bboxMax"][i] for k in ks) for i in range(3)]
        ext = [bmax[i] - bmin[i] for i in range(3)] if bmin and bmax else None
        obb, obb_axes = g.get("obbExtents"), g.get("obbAxes")
        closed = g.get("closed", g.get("watertight", True))

        skipped_areas: list[tuple[str, float, float]] = []
        rep = {k: find_reported(el, k, skipped_areas if k == "area" else None)
               for k in ("volume", "area", "length", "width", "height", "thickness", "perimeter", "mass")}
        for where, net, gross in skipped_areas:
            notes.append(f"{where} {fmt(round(net, 3))} m2 is larger than the gross {fmt(round(gross, 3))} m2: impossible, not used")

        # thickness
        thickness = None
        if layer_set and layer_set.get("totalThickness"):
            thickness, prov["thickness"] = layer_set["totalThickness"], "reported"
            src["thickness"] = source("layer_set")
            t_note = "material layer set"
        elif fam == "planar" and rep["thickness"][0]:
            thickness, prov["thickness"] = rep["thickness"][0], "reported"
            src["thickness"] = source("property", rep["thickness"][1])
            t_note = rep["thickness"][1]
        elif fam == "planar" and obb:
            thickness, prov["thickness"] = min(obb), "geometry"
            src["thickness"] = source("box")
            t_note = "smallest oriented-box extent"
        elif fam == "planar" and ext:
            thickness = min(ext[2], min(ext[0], ext[1])) if cls not in PLANAR_VERTICAL else min(ext[0], ext[1])
            prov["thickness"] = "geometry"
            src["thickness"] = source("extent")
            t_note = "smallest geometry extent"
        else:
            t_note = None

        # a clear plate: closed, its thin axis much thinner than its width, both sides about the same
        # size (a wall stub shorter than it is thick has its "sides" at the ends). Only then are the
        # mean side area and volume / mean side area the geometry's own area and thickness.
        sides = g.get("sides")
        plate = bool(fam == "planar" and closed and g.get("volume") and sides and obb and obb[2] <= 0.5 * obb[1]
                     and min(sides["a"], sides["b"]) >= 0.7 * max(sides["a"], sides["b"]) > 0)
        side_mean = (sides["a"] + sides["b"]) / 2 if plate else None

        # a stated thickness the geometry contradicts (volume over the mean side area)
        t_contra: tuple[str, float, bool] | None = None   # (question, stated thickness, geometry used): E-08
        if prov.get("thickness") == "reported" and plate:
            t_geo = g["volume"] / side_mean
            if abs(t_geo - thickness) > max(warn * thickness, THICKNESS_MIN):  # type: ignore[operator]  # reported: a stated thickness
                qid = contradiction_id("thickness", cls, type_name or el.get("name"))
                t_contra = (qid, thickness, False)  # type: ignore[assignment]  # reported: a stated thickness
                if answers.get(qid) in ("geometry", "reported"):
                    decided.append(qid)
                # a horizontal plate's stated Width (a quantity, not its layer set) is often its plan width
                # (S08 pile cap: Width 3.8 m, 1.0 m thick): its thin axis is trusted unless answered otherwise
                stated_quantity = cls not in PLANAR_VERTICAL and t_note != "material layer set"
                prefer_geometry = stated_quantity or implausible(thickness, t_geo)  # type: ignore[arg-type]  # reported: a stated thickness
                if answers.get(qid) == "geometry" or (answers.get(qid) != "reported" and prefer_geometry):
                    t_contra = (qid, thickness, True)  # type: ignore[assignment]  # reported: a stated thickness
                if answers.get(qid) == "geometry":
                    t_note = (f"{fmt(round(t_geo, 4))} m from geometry (volume / mean side area; answer to {qid}); "
                              f"{t_note} said {fmt(thickness)}")
                    src["thickness"] = source("sides", src["thickness"].get("from"), stated=thickness, question=qid)
                    thickness, prov["thickness"] = t_geo, "geometry"
                elif answers.get(qid) != "reported" and prefer_geometry:
                    ask(qid, "thickness", cls, type_name or el.get("name"), el["id"], thickness, t_geo, t_note,
                         used="geometry")
                    notes.append(f"thickness {fmt(thickness)} m ({t_note}) but the geometry is {fmt(round(t_geo, 3))} m thick: "
                                 f"geometry used")
                    t_note = (f"{fmt(round(t_geo, 4))} m from geometry (volume / mean side area); {t_note} said "
                              f"{fmt(thickness)}, " + ("contradicted by the thin axis" if stated_quantity else "outside 0.5-2x the geometry"))
                    src["thickness"] = source("sides", src["thickness"].get("from"), stated=thickness)
                    thickness, prov["thickness"] = t_geo, "geometry"
                elif answers.get(qid) != "reported":
                    ask(qid, "thickness", cls, type_name or el.get("name"), el["id"], thickness, t_geo, t_note)
                    notes.append(f"thickness {fmt(thickness)} m ({t_note}) but the geometry is {fmt(round(t_geo, 3))} m thick")
                    src["thickness"]["geometry"] = round(t_geo, 6)
                else:
                    src["thickness"].update(geometry=round(t_geo, 6), question=qid)

        # volume
        net_volume, v_note = None, None
        volume_contradicted = False          # a reported volume kept while the geometry disagrees (question open)
        unit_scaled: dict[str, float] = {}   # field -> stated / measured, for stated values taken as unit errors
        if rep["volume"][0]:
            net_volume, prov["net_volume"] = rep["volume"][0], "reported"
            src["net_volume"] = source("property", rep["volume"][1])
            v_note = f"{fmt(net_volume)} m3 from {rep['volume'][1]}"
            if geo_vol:
                diff = (geo_vol - net_volume) / net_volume
                v_note += f"; geometry {fmt(round(geo_vol, 4))} m3 ({diff:+.1%})"
                qid = contradiction_id("volume", cls, type_name or el.get("name"))
                sure = abs(diff) > warn and g.get("hasBody") and closed is not False
                scale = unit_scale(net_volume, geo_vol) if g.get("hasBody") and closed is not False else None
                if (sure or scale) and answers.get(qid) in ("geometry", "reported"):
                    decided.append(qid)
                if abs(diff) > TOLERANCE:
                    src["net_volume"]["geometry"] = round(geo_vol, 6)
                    if (sure or scale) and answers.get(qid) == "reported":
                        src["net_volume"]["question"] = qid
                if sure and answers.get(qid) == "geometry":
                    src["net_volume"] = source("mesh", rep["volume"][1], stated=net_volume, question=qid)
                    net_volume, prov["net_volume"] = geo_vol, "geometry"
                    v_note += f"; geometry used (answer to {qid})"
                    if scale:
                        unit_scaled["net_volume"] = scale
                elif scale and answers.get(qid) != "reported":
                    stated = net_volume
                    src["net_volume"] = source("mesh", rep["volume"][1], stated=stated)
                    net_volume, prov["net_volume"] = geo_vol, "geometry"
                    unit_scaled["net_volume"] = scale
                    note = _unit_error(log, el, "volume", stated, geo_vol, scale, rep["volume"][1])
                    v_note += f"; looks like a unit error (x{scale_label(scale)}): geometry used"
                    notes.append(note)
                    ask(qid, "volume", cls, type_name or el.get("name"), el["id"], stated, geo_vol,
                         rep["volume"][1], used="geometry", scale=scale)
                elif sure and answers.get(qid) != "reported" and implausible(net_volume, geo_vol):
                    stated = net_volume
                    src["net_volume"] = source("mesh", rep["volume"][1], stated=stated)
                    net_volume, prov["net_volume"] = geo_vol, "geometry"
                    v_note += "; outside 0.5-2x the geometry: geometry used"
                    notes.append(f"geometry volume differs from reported by {diff:+.1%}; geometry used (implausible)")
                    ask(qid, "volume", cls, type_name or el.get("name"), el["id"], stated, geo_vol, rep["volume"][1],
                        used="geometry")
                elif abs(diff) > TOLERANCE:
                    notes.append(f"geometry volume differs from reported by {diff:+.1%}; reported used")
                    log.warn("measure", f"{el.get('name') or el['id']}: geometry volume {fmt(round(geo_vol, 3))} m3 vs reported "
                             f"{fmt(round(net_volume, 3))} m3 ({diff:+.1%}). Using reported (join-aware).", guid=el["id"],
                        code="log.measure.volume_conflict", params=dict(
                            name=el.get('name') or el['id'], geometry=geo_vol, reported=net_volume,
                            difference=diff,
                        ))
                    if sure and answers.get(qid) != "reported":
                        volume_contradicted = True
                        ask(qid, "volume", cls, type_name or el.get("name"), el["id"], net_volume, geo_vol,
                             rep["volume"][1])
        elif geo_vol and closed is not False:
            net_volume, prov["net_volume"] = geo_vol, "geometry"
            src["net_volume"] = source("mesh" if g.get("volume") else "parts")
            v_note = f"{fmt(round(geo_vol, 4))} m3 from geometry"
            if g.get("watertight") is False:
                v_note += " (closed mesh with T-junctions)"
        elif geo_vol:
            notes.append("mesh not closed: geometric volume unreliable, not used")

        # openings hosted by this element
        ops = [opening_record(o, thickness) for o in openings_by_host.get(el["id"], [])]
        # recesses do not go through: not in the net area; the volume they take is added back
        # when an area is derived from the volume
        open_area = sum(o["area"] or 0 for o in ops if o["kind"] != "recess")
        recess_vol = sum((o["area"] or 0) * (o["depth"] or 0) for o in ops if o["kind"] == "recess")

        # areas
        net_area = gross_area = None
        gross_stated = False                     # E-02: a Gross* quantity adopted as the gross area
        a_note, roof_plan = None, None
        # a wall's measured faces (A-09): a clear plate standing up whose box is no more than 1.5x its
        # thickness thick (a curved or bent wall's faces are not all found by their normal)
        wall_faces = bool(cls in PLANAR_VERTICAL and side_mean and thickness and abs(sides["axis"][2]) < 0.5
                          and obb[2] <= WALL_FACES_BOX * thickness)
        if cls == "IfcGeographicElement" and (g.get("upFaces") or {}).get("area"):
            # terrain and planting (review D-43): the surface looking up, and its plan (the footprint)
            up = g["upFaces"]
            net_area, prov["net_area"] = up["area"], "geometry"
            src["net_area"] = source("up_faces")
            roof_plan = up["plan"]
            a_note = f"surface {fmt(round(up['area'], 3))} m2 looking up (plan {fmt(round(up['plan'], 3))} m2)"
        if fam in ("planar", "assembly") or cls in ("IfcRoof",):
            if wall_faces:
                net_area, prov["net_area"] = side_mean, "geometry"
                differs = bool(rep["area"][0] and abs(rep["area"][0] - side_mean) > TOLERANCE * side_mean)  # type: ignore[operator]  # wall_faces: side_mean and thickness set
                src["net_area"] = source("faces", rep["area"][1] if differs else None,
                                         uses=[f for f in ("net_volume", "thickness") if f in src],
                                         stated=rep["area"][0] if differs else None)
                a_note = (f"net area = mean of the measured faces = ({fmt(round(sides['a'], 3))} + "
                          f"{fmt(round(sides['b'], 3))}) / 2 = {fmt(round(net_area, 3))} m2 (openings cut)")  # type: ignore[arg-type]  # wall_faces: side_mean and thickness set
                if net_volume:
                    by_volume = (net_volume + recess_vol) / thickness  # type: ignore[operator]  # wall_faces: side_mean and thickness set
                    if abs(by_volume - net_area) > TOLERANCE * net_area:  # type: ignore[operator]  # wall_faces: side_mean and thickness set
                        a_note += (f"; volume / thickness = {fmt(round(net_volume + recess_vol, 4))} / {fmt(thickness)} = "
                                   f"{fmt(round(by_volume, 3))} m2 ({(by_volume - net_area) / net_area:+.1%}): the body is not a full prism")  # type: ignore[operator]  # wall_faces: side_mean and thickness set
                if rep["area"][0] and abs(rep["area"][0] - net_area) / net_area > TOLERANCE:  # type: ignore[operator]  # wall_faces: side_mean and thickness set
                    a_note += f" (reported {rep['area'][1]} = {fmt(round(rep['area'][0], 3))} not used)"
            elif cls in PLANAR_VERTICAL and net_volume and thickness:
                net_area, prov["net_area"] = (net_volume + recess_vol) / thickness, "derived"
                src["net_area"] = source("volume_thickness", uses=("net_volume", "thickness"))
                a_note = f"net area = volume / thickness = {fmt(round(net_volume + recess_vol, 4))} / {fmt(thickness)} = {fmt(round(net_area, 3))} m2"
                if recess_vol:
                    a_note += f" (recess volume {fmt(round(recess_vol, 4))} m3 added back)"
                if rep["area"][0] and abs(rep["area"][0] - net_area) / net_area > TOLERANCE:
                    a_note += f" (reported {rep['area'][1]} = {fmt(round(rep['area'][0], 3))} ignored: inconsistent with volume)"
            elif rep["area"][0]:
                net_area, prov["net_area"] = rep["area"][0], "reported"
                src["net_area"] = source("property", rep["area"][1])
                a_note = f"net area {fmt(round(net_area, 3))} m2 from {rep['area'][1]}"
                # E-02: a Gross* source is the gross area (net = it less the openings), unless it is no larger
                # than the openings, which it cannot then include. The geometry's own area: a clear plate's
                # mean side (net of openings); a gross source is compared with the side plus its openings,
                # so the comparison and the question are on the value the file states.
                gross_source = (rep["area"][1].rsplit(".", 1)[-1].startswith("Gross") and open_area > 0
                                and net_area > open_area)
                geo_area = side_mean + (open_area if gross_source else 0.0) if side_mean else None
                qid = contradiction_id("area", cls, type_name or el.get("name"))
                scale = unit_scale(net_area, geo_area)
                # E-08 (N-03): a stated area that is the volume over a contradicted stated thickness has one cause,
                # the thickness: it is not asked on its own and follows the thickness question's answer
                follows = bool(t_contra and not scale and geo_area and abs(geo_area - net_area) > warn * net_area
                               and any(v and abs(net_area * t_contra[1] - v) <= CONTRADICTION * v
                                       for v in (net_volume, geo_vol)))
                if (scale or (geo_area and abs(geo_area - net_area) > warn * net_area)) and not follows                         and answers.get(qid) in ("geometry", "reported"):
                    decided.append(qid)
                if scale and answers.get(qid) != "reported":
                    stated = net_area
                    src["net_area"] = source("faces", rep["area"][1], stated=stated, question=qid if answers.get(qid) == "geometry" else None)
                    net_area, prov["net_area"] = side_mean, "geometry"
                    unit_scaled["net_area"] = scale
                    note = _unit_error(log, el, "area", stated, geo_area, scale, rep["area"][1])  # type: ignore[arg-type]  # a scale needs geo_area
                    a_note += f"; looks like a unit error (x{scale_label(scale)}): {fmt(round(net_area, 3))} m2 from geometry used"  # type: ignore[arg-type]  # a scale needs side_mean
                    notes.append(note)
                    if answers.get(qid) != "geometry":
                        ask(qid, "area", cls, type_name or el.get("name"), el["id"], stated, geo_area,
                             rep["area"][1], used="geometry", scale=scale)
                elif follows and t_contra:
                    stated, cause = net_area, t_contra[0]
                    a_note += (f"; geometry {fmt(round(geo_area or 0, 3))} m2: the stated area is the volume over the "
                               f"stated thickness {fmt(t_contra[1])} m, so it follows {cause}")
                    if t_contra[2]:
                        src["net_area"] = source("faces", rep["area"][1], stated=stated, question=cause)
                        net_area, prov["net_area"] = side_mean, "geometry"
                        a_note += f": {fmt(round(net_area, 3))} m2 from geometry used"  # type: ignore[arg-type]  # follows needs side_mean
                    else:
                        src["net_area"].update(geometry=round(geo_area or 0, 6), question=cause)
                    notes.append(f"area {fmt(round(stated, 3))} m2 ({rep['area'][1]}) follows the thickness question")
                elif geo_area and abs(geo_area - net_area) > warn * net_area:
                    # reported area vs the plate's measured sides: the stated value is kept unless it is
                    # implausible (outside 0.5-2x the geometry; Revit's NetArea = whole surface is > 2x)
                    stated, diff = net_area, (geo_area - net_area) / net_area
                    a_note += f"; geometry {fmt(round(geo_area, 3))} m2 ({diff:+.1%})"
                    use_geo = answers.get(qid) == "geometry" or (answers.get(qid) != "reported" and implausible(stated, geo_area))
                    if use_geo:
                        src["net_area"] = source("faces", rep["area"][1], stated=stated,
                                                 question=qid if answers.get(qid) == "geometry" else None)
                        net_area, prov["net_area"] = side_mean, "geometry"
                        a_note += f": {fmt(round(net_area, 3))} m2 from geometry used"  # type: ignore[arg-type]  # geo_area set: side_mean set
                    else:
                        src["net_area"].update(geometry=round(geo_area, 6), **({"question": qid} if answers.get(qid) == "reported" else {}))
                    if answers.get(qid) not in ("geometry", "reported"):
                        ask(qid, "area", cls, type_name or el.get("name"), el["id"], stated, geo_area,
                             rep["area"][1], used="geometry" if use_geo else "reported")
                        notes.append(f"area {fmt(round(stated, 3))} m2 ({rep['area'][1]}) but the geometry is "
                                     f"{fmt(round(geo_area, 3))} m2" + (": geometry used" if use_geo else ""))
                if gross_source and prov["net_area"] == "reported":
                    # E-02: the stated value is the gross area; the net area is it less the openings
                    gross_stated = True
                    gross_area, prov["gross_area"], src["gross_area"] = net_area, "reported", src["net_area"]
                    net_area, prov["net_area"] = net_area - open_area, "derived"  # type: ignore[operator]  # gross_source: a stated area
                    src["net_area"] = source("less_openings", uses=("gross_area",))
                    a_note = a_note.replace(
                        f"net area {fmt(round(gross_area, 3))} m2 from {rep['area'][1]}",  # type: ignore[arg-type]  # gross_source: a stated area
                        f"gross area {fmt(round(gross_area, 3))} m2 from {rep['area'][1]}, net area = gross - openings = "  # type: ignore[arg-type]  # gross_source: a stated area
                        f"{fmt(round(gross_area, 3))} - {fmt(round(open_area, 3))} = {fmt(round(net_area, 3))} m2", 1)  # type: ignore[arg-type]  # gross_source: a stated area
            elif net_volume and thickness and volume_contradicted and side_mean:
                # never derive an area from a volume the geometry contradicts: the measured sides instead
                net_area, prov["net_area"] = side_mean, "geometry"
                src["net_area"] = source("faces")
                a_note = (f"net area {fmt(round(net_area, 3))} m2 = mean side area from geometry "
                          f"(not volume / thickness: the stated volume is contradicted)")
            elif net_volume and thickness:
                net_area, prov["net_area"] = (net_volume + recess_vol) / thickness, "derived"
                src["net_area"] = source("volume_thickness", uses=("net_volume", "thickness"))
                a_note = f"net area = volume / thickness = {fmt(round(net_area, 3))} m2"
            elif cls == "IfcRoof" and closed and (g.get("upFaces") or {}).get("area"):
                # a roof with its own closed body and no layer set (A-15): its faces looking up are the
                # developed area, their projection the plan area, volume / area the thickness
                up = g["upFaces"]
                net_area, prov["net_area"] = up["area"], "geometry"
                src["net_area"] = source("up_faces")
                roof_plan = up["plan"]
                a_note = (f"net area {fmt(round(net_area, 3))} m2 = the faces looking up (plan {fmt(round(roof_plan, 3))} m2; "
                          f"no layer set)")
                if thickness is None and net_volume:
                    thickness, prov["thickness"] = net_volume / net_area, "geometry"
                    src["thickness"] = source("volume_area", uses=("net_volume", "net_area"))
                    t_note = "volume / area of the faces looking up"
            elif closed is False and "SurfaceModel" in g.get("representationTypes", []) and g.get("surfaceArea"):
                net_area, prov["net_area"] = g["surfaceArea"], "geometry"
                src["net_area"] = source("surface")
                a_note = f"net area {fmt(round(net_area, 3))} m2 = one-sided area of the open surface model"
            if net_area is not None and not gross_stated:
                gross_area = net_area + open_area
                prov["gross_area"] = "derived"
                src["gross_area"] = source("plus_openings", uses=("net_area",))
        gross_volume = None
        if net_volume is not None:
            gross_volume = net_volume + sum((o["area"] or 0) * (thickness or 0) for o in ops if o["kind"] != "recess") + recess_vol
            src["gross_volume"] = source("plus_openings", uses=("net_volume", "thickness") if ops else ("net_volume",))

        # linear dimensions
        geo_len = None
        if obb and cls in LINEAR_VERTICAL:                # along the most vertical axis (a squat pier is wider than tall)
            geo_len = max(zip(obb, obb_axes), key=lambda ea: abs(ea[1][2]))[0]
        elif obb and fam == "linear":
            geo_len = max(obb)
        elif obb and any(abs(ax[2]) < 0.5 for ax in obb_axes):
            geo_len = max(e for e, ax in zip(obb, obb_axes) if abs(ax[2]) < 0.5)
        elif ext:
            geo_len = max(ext[0], ext[1])
        length, l_note = rep["length"][0], None
        if length:
            prov["length"] = "reported"
            src["length"] = source("property", rep["length"][1])
            l_note = f"length {fmt(round(length, 4))} m from {rep['length'][1]}"
            qid = contradiction_id("length", cls, type_name or el.get("name"))
            scale = unit_scale(length, geo_len) if g.get("hasBody") and closed is not False else None
            if scale and answers.get(qid) in ("geometry", "reported"):
                decided.append(qid)
            if scale and answers.get(qid) != "reported":
                stated = length
                src["length"] = source("box", rep["length"][1], stated=stated, question=qid if answers.get(qid) == "geometry" else None)
                length, prov["length"] = geo_len, "geometry"
                unit_scaled["length"] = scale
                notes.append(_unit_error(log, el, "length", stated, geo_len, scale, rep["length"][1]))  # type: ignore[arg-type]  # a scale needs geo_len
                if answers.get(qid) != "geometry":
                    ask(qid, "length", cls, type_name or el.get("name"), el["id"], stated, geo_len,
                         rep["length"][1], used="geometry", scale=scale)
        elif geo_len is not None:
            length, prov["length"] = geo_len, "geometry"
            src["length"] = source("box" if obb else "extent")
        width = el["attributes"].get("OverallWidth") or rep["width"][0]
        height = el["attributes"].get("OverallHeight") or rep["height"][0]
        if height:
            prov["height"] = "reported"
            src["height"] = source("attribute", "OverallHeight") if el["attributes"].get("OverallHeight") else source("property", rep["height"][1])
        elif ext:
            height, prov["height"] = ext[2], "geometry"
            src["height"] = source("extent")
        if width:
            src["width"] = source("attribute", "OverallWidth") if el["attributes"].get("OverallWidth") else source("property", rep["width"][1])

        # perimeter: reported, else for a closed slab-like prism S = 2V/t + P*t  ->  P = (S - 2V/t) / t
        # (includes the edges of openings, which is what edge formwork needs)
        perimeter, p_note = rep["perimeter"][0], None
        if perimeter:
            prov["perimeter"] = "reported"
            src["perimeter"] = source("property", rep["perimeter"][1])
        elif (fam == "planar" and cls not in PLANAR_VERTICAL and closed and g.get("volume") and g.get("surfaceArea")
              and thickness and not g.get("bodyCount")):
            p = (g["surfaceArea"] - 2 * g["volume"] / thickness) / thickness
            if p > 0:
                perimeter, prov["perimeter"] = p, "geometry"
                src["perimeter"] = source("surface_volume", uses=("thickness",))
                p_note = f"perimeter = (surface {fmt(round(g['surfaceArea'], 3))} - 2 x volume / thickness) / thickness = {fmt(round(p, 3))} m"
        # the perimeter split (A-13): the edges of the openings through the element (plan size of each;
        # recesses do not reach the edge) and the rest, the outer edge. A reported perimeter is taken as
        # both together (exporters differ); one shorter than its openings' edges cannot hold them: outer
        perim_outer = perim_openings = None
        if perimeter:
            perim_openings = sum(o["perimeter"] for o in ops if o["kind"] != "recess" and o.get("perimeter"))
            if perim_openings and perimeter - perim_openings > 0:
                perim_outer = perimeter - perim_openings
                prov["perimeter_outer"], prov["perimeter_openings"] = "derived", "derived"
                src["perimeter_outer"] = source("less_openings", uses=("perimeter",))
                src["perimeter_openings"] = source("openings")
                if prov["perimeter"] == "reported":
                    notes.append(f"reported perimeter {fmt(round(perimeter, 3))} m taken as the outer edge and the edges of openings "
                                 f"({fmt(round(perim_openings, 3))} m): outer {fmt(round(perim_outer, 3))} m")
            elif perim_openings:
                perim_outer = perimeter
                prov["perimeter_outer"], prov["perimeter_openings"] = prov["perimeter"], "derived"
                src["perimeter_outer"] = source("same", uses=("perimeter",))
                src["perimeter_openings"] = source("openings")
                notes.append(f"perimeter {fmt(round(perimeter, 3))} m is not longer than its openings' edges "
                             f"({fmt(round(perim_openings, 3))} m): taken as the outer edge")
            else:
                perim_outer = perimeter
                prov["perimeter_outer"] = prov["perimeter"]
                src["perimeter_outer"] = source("same", uses=("perimeter",))

        # faces standing up (formwork to the sides and ends of a footing, A-10, a column or a beam, D-02):
        # from the closed mesh, less the part against another solid; else (a parse from before, no mesh)
        # the sides of the box
        vertical_area, vf_note, soffit_area, sf_note = None, None, None, None
        vf = g.get("verticalFaces")
        upright = member_box(obb, obb_axes) if cls != "IfcFooting" else None
        if cls in VERTICAL_FACE_CLASSES:
            if vf and closed and "with" in vf:
                # columns and beams: the contacts are kept per element, deducted once the materials are known
                vertical_area, prov["vertical_face_area"] = vf["area"], "geometry"
                src["vertical_face_area"] = source("vertical_faces")
                pending_faces.setdefault(el["id"], {})["vertical_face_area"] = vf
            elif vf and closed:
                vertical_area, prov["vertical_face_area"] = max(0.0, vf["area"] - vf["contact"]), "geometry"
                src["vertical_face_area"] = source("vertical_faces")
                vf_note = (f"vertical faces {fmt(round(vf['area'], 3))} m2"
                           + (f" less {fmt(round(vf['contact'], 3))} m2 against other elements" if vf["contact"] else "")
                           + f" = {fmt(round(vertical_area, 3))} m2")
            elif upright:
                e1, e2, h = upright
                vertical_area, prov["vertical_face_area"] = 2 * (e1 + e2) * h, "derived"
                src["vertical_face_area"] = source("box_sides")
                vf_note = (f"vertical faces = 2 x ({fmt(round(e1, 3))} + {fmt(round(e2, 3))}) x {fmt(round(h, 3))} "
                           f"= {fmt(round(vertical_area, 3))} m2 (the box; no mesh faces)")
            elif cls == "IfcFooting" and length and width and height:
                vertical_area, prov["vertical_face_area"] = 2 * (length + width) * height, "derived"
                src["vertical_face_area"] = source("box_sides", uses=("length", "width", "height"))
                vf_note = (f"vertical faces = 2 x (length + width) x height = 2 x ({fmt(round(length, 3))} + "
                           f"{fmt(round(width, 3))}) x {fmt(round(height, 3))} = {fmt(round(vertical_area, 3))} m2 (no mesh faces)")
        if cls in SOFFIT_CLASSES:
            df = g.get("downFaces")
            if df and closed:
                soffit_area, prov["soffit_area"] = df["area"], "geometry"
                src["soffit_area"] = source("down_faces")
                pending_faces.setdefault(el["id"], {})["soffit_area"] = df
            elif upright:
                e1, e2, _ = upright
                soffit_area, prov["soffit_area"] = e1 * e2, "derived"
                src["soffit_area"] = source("box_plan")
                sf_note = f"soffit = {fmt(round(e1, 3))} x {fmt(round(e2, 3))} = {fmt(round(soffit_area, 3))} m2 (the box; no mesh faces)"

        # profile & mass
        profile = hints.pop("profile", None)
        if not profile and el.get("profileId") in profiles:
            profile = profiles[el["profileId"]].get("name")
        density = rv.term_prop(mat["term"] if mat else None, "density_kg_m3")
        # kg/m of a steel section (D-03): stated in its designation, else its dimensions x the metal's density
        term = mat["term"] if mat else None
        metal_density = density if under_any(term, ("metal",)) else None
        if metal_density is None and under_any(term, ("metal.steel",)):
            metal_density = 7850.0
        found = section_mass(profile, profiles.get(el.get("profileId")) if profile else None, metal_density)
        nmpl, nmpl_how = found if found else (None, None)

        # faces: real sides from geometry (with the rooms on them), else both = main area
        faces, f_note = [], None
        sp = sorted(spaces_of.get(el["id"], set()) | {c["spaceId"] for c in g.get("contacts", [])})
        if net_area is not None:
            labels = ("a", "b") if cls in PLANAR_VERTICAL else ("top", "bottom")
            if sides and (sides["a"] or sides["b"]):
                # review D-42: each side's openings are those that cut it (a filled opening on one face only, the
                # rare case: every unfilled one-sided opening is a recess); an older parse has no `faces`: both
                open_side = {s: sum(o["area"] or 0 for o in ops if o["kind"] != "recess" and s in o.get("faces", ("a", "b")))
                             for s in ("a", "b")}
                cut, cut_notes = face_cut(g, labels)
                faces = side_faces(sides, g.get("contacts", []), labels, open_side, rooms, common_pset(el).get("IsExternal"), cut)
                from_sides.add(el["id"])
                f_note = (f"faces {labels[0]} {fmt(round(sides['a'], 3))} / {labels[1]} {fmt(round(sides['b'], 3))} m2 net"
                          + (f", {len({f['space'] for f in faces if f.get('space')})} room(s) on them"
                             if any(f.get("space") for f in faces) else "")
                          + "".join(f"; {x}" for x in cut_notes))
            else:
                for s in labels:
                    faces.append({"side": s, "gross_area": gross_area, "net_area": net_area})
            # the outermost material layer on each face (what a finish rule looks for, A-11)
            axis = sides["axis"] if sides else ([float(v) for v in thin_axis(obb_axes)] if obb_axes else None)
            on_face, lf_note = face_layers(el, layer_res, axis)
            if not layer_res and mat and mat["term"]:       # one material, no layer set: it is on both faces
                on_face = {"a": (mat["term"], main_raw), "b": (mat["term"], main_raw)}
            set_face_layers(faces, on_face)
            if lf_note:
                notes.append(lf_note)

        # layers
        layers = [{"index": l["index"], "material": l["term"], "material_raw": l["raw"], "thickness": l["thickness"],
                   "area": net_area, "volume": (net_area * l["thickness"]) if net_area is not None else None}
                  for l in layer_res]

        # status
        phase = (el["psets"].get("PSet_Revit_Phasing", {}) or {}).get("Phase Created")
        demolished = (el["psets"].get("PSet_Revit_Phasing", {}) or {}).get("Phase Demolished")
        if demolished and str(demolished).lower() not in ("none", ""):
            status = "demolish"
        elif phase:
            status = PHASE_MAP.get(str(phase).lower(), "new")
        elif (by_tool := tool_status(el)) is not None:
            status = by_tool
        else:
            status = STATUS_MAP.get(str(common_pset(el).get("Status") or "").upper(), "new")

        common = common_pset(el)
        # IsExternal against the wall's dictionary type (D-04): asked per class and type; the answer decides only
        # the codes (classify reads it through `code_contradictions`), never a quantity (rule 6)
        code_contradictions = []
        is_ext, et = common.get("IsExternal"), typ["term"] if typ else None
        if cls == "IfcWall" and isinstance(is_ext, bool) and et:
            says = True if rv.under(et, "wall.external") else (
                False if any(rv.under(et, t) for t in INTERNAL_WALL_TERMS) else None)
            if says is not None and says != is_ext:
                qid = contradiction_id("external", cls, type_name or el.get("name"))
                code_contradictions.append(qid)
                if qid not in answers:
                    ask_about(asked, qid, "external", cls, type_name or el.get("name"), el["id"],
                              {"says": "external" if says else "internal", "isExternal": is_ext})
        storey = spatial.get(el.get("storeyId"), {})
        part = spatial.get(el.get("partId"), {})
        props = {}
        for bucket in (el.get("typePsets", {}), el["psets"]):
            for ps, vals in bucket.items():
                for k, v in vals.items():
                    props[f"{ps}.{k}"] = v
        ifc_codes = [classifications[c] for c in el.get("classificationIds", []) if c in classifications]

        m = {
            "guid": el["id"], "model_id": model_id, "discipline": discipline,
            "ifc_class": cls, "ifc_class_raw": el["ifcClass"], "predefined_type": el.get("predefinedType"),
            "family": fam, "name": el.get("name"), "family_name": family_name, "type_name": type_name,
            "material": mat["term"] if mat else None, "material_raw": main_raw,
            "materials": sorted({l["term"] for l in layer_res if l["term"]} | ({mat["term"]} if mat and mat["term"] else set())),
            "element_type": typ["term"] if typ else None,
            "profile": profile, "nominal_size": hints.pop("nominal_size", None),
            "strength_class": hints.pop("strength_class", None),
            "storey": storey.get("name"), "storey_elevation": storey.get("elevation"),
            **({"part": part.get("name") or part.get("longName") or el.get("partId")} if el.get("partId") else {}),
            "spaces": sp, "status": status,
            "is_external": common.get("IsExternal"), "load_bearing": common.get("LoadBearing"),
            "count": 1,
            "length": length, "width": width, "height": height, "thickness": thickness,
            "gross_area": gross_area, "net_area": net_area,
            "footprint_area": roof_plan if roof_plan is not None else (net_area if cls not in PLANAR_VERTICAL else None),
            "developed_area": net_area if cls not in PLANAR_VERTICAL else None,
            "vertical_face_area": vertical_area, "soffit_area": soffit_area,
            "faces": faces,
            "gross_volume": gross_volume, "net_volume": net_volume,
            "perimeter": perimeter, "perimeter_outer": perim_outer, "perimeter_openings": perim_openings,
            "mass": rep["mass"][0],
            "nominal_mass_per_length": nmpl, "density": density,
            "openings": ops, "layers": layers,
            "host_guid": el.get("hostId"), "parent_guid": el.get("parentId"), "child_guids": el.get("childIds", []),
            "props": props, "ifc_classifications": ifc_codes,
            "provenance": prov, "sources": src, "warnings": notes,
        }
        if m["footprint_area"] is not None:
            src["footprint_area"] = source("up_faces") if roof_plan is not None else source("same", uses=("net_area",))
        if m["developed_area"] is not None:
            src["developed_area"] = source("same", uses=("net_area",))
        if rep["mass"][0]:
            src["mass"] = source("property", rep["mass"][1])
        if nmpl:
            src["nominal_mass_per_length"] = source("profile", profile)
        if density:
            src["density"] = source("material", mat["term"] if mat else None)
        if unit_scaled:
            m["unit_scale"] = unit_scaled
        if decided:
            m["decisions"] = decided
        if code_contradictions:
            m["code_contradictions"] = code_contradictions
        for k, v in hints.items():                       # name hints only fill gaps (geometry wins)
            if m.get(k) is None:
                m[k] = v
                prov[k] = "derived"
                src[k] = source("name")
        out.append(m)

        bits = [cls_note or cls]
        if mat:
            bits.append(f"material '{main_raw}' -> {mat['term'] or 'UNRESOLVED'}")
        if t_note:
            bits.append(f"thickness {fmt(thickness)} m ({t_note})")
        if v_note:
            bits.append(f"volume {v_note}")
        if a_note:
            bits.append(a_note)
        if l_note and prov.get("length") == "reported":
            bits.append(l_note)
        if p_note:
            bits.append(p_note)
        if vf_note:
            bits.append(vf_note)
        if sf_note:
            bits.append(sf_note)
        if f_note:
            bits.append(f_note)
        if ops:
            bits.append(f"{len(ops)} opening(s) {fmt(round(open_area, 3))} m2 -> gross {fmt(round(gross_area or 0, 3))} m2")
        if nmpl:
            bits.append(f"profile {profile}: {fmt(round(nmpl, 3))} kg/m ({nmpl_how})")
        from .rules import RuleEngine  # here, not at the top: rules imports measure
        log.detail("measure", f"{el.get('name') or el['id']}: " + "; ".join(bits), guid=el["id"],
            code="log.measure.adopted", params=dict(
                name=el.get('name') or el['id'], quantities=bits,
                # the same in structure (review E-15): the class, the material name and term, each measured value
                # with its source, as a trace's inputs; the app writes these in the user's language
                ifcClass=cls, material=({"raw": main_raw, "term": mat["term"]} if mat else None),
                inputs=RuleEngine.inputs(list(src), m),
            ))
    roll_up_parts(out, {e["id"] for e in parsed["elements"] if e["quantities"]["geometry"].get("hasBody")}, log)
    measured = {m["guid"]: m for m in out}
    for m in out:                                    # E-11 (N-73): a door or window against its host wall's IsExternal
        host = measured.get(m.get("host_guid") or "")
        if (m["ifc_class"] in OPENING_FILLS and host and isinstance(m.get("is_external"), bool)
                and isinstance(host.get("is_external"), bool) and host["is_external"] != m["is_external"]):
            qid = contradiction_id("external_host", m["ifc_class"], m.get("type_name") or m.get("name"))
            m.setdefault("code_contradictions", []).append(qid)
            m.setdefault("external_sides", {})[qid] = host["is_external"]
            if qid not in answers:
                ask_about(asked, qid, "external", m["ifc_class"], m.get("type_name") or m.get("name"), m["guid"],
                          {"says": "external" if host["is_external"] else "internal", "isExternal": m["is_external"],
                           "against": "host"})
    for guid, pending in pending_faces.items():
        formed_faces(measured[guid], pending, measured, log)
    for m in out:
        g = by_id[m["guid"]]["quantities"]["geometry"]
        for x in g.get("intersections", []):
            if x["elementId"] in measured:
                add_embedded(m, measured[x["elementId"]], x["volume"])
        if m.get("embedded") and m["guid"] in from_sides:
            # D-42b: the faces each one shows on, already taken off them (a deduction from a face skips it)
            failed = set(g.get("embeddedFacesFailed") or ())
            for x in m["embedded"]:
                if x["guid"] not in failed and not x.get("model"):
                    x["faces"] = sorted({f["side"] for f in g.get("embeddedFaces") or () if f["elementId"] == x["guid"]})
        if m.get("embedded"):
            log.detail("measure", f"{m.get('name') or m['guid']}: {len(m['embedded'])} element(s) pass through it, "
                                  f"{fmt(round(sum(x['volume'] for x in m['embedded']), 4))} m3 shared", guid=m["guid"],
                code="log.measure.embedded", params=dict(
                    name=m.get('name') or m['guid'], count=len(m['embedded']),
                    volume=sum(x['volume'] for x in m['embedded']),
                ))
    out += measure_rooms(parsed, rooms, out, model_id, model_discipline, log)
    for q in asked.values():                         # open questions about an element's stated quantities (A-05)
        if q["_what"] == "external":                 # codes only (D-04): no quantity rests on it
            continue
        for g in q["guids"]:
            if g in measured and q["id"] not in measured[g].setdefault("contradictions", []):
                measured[g]["contradictions"].append(q["id"])
    with_body = {e["id"] for e in parsed["elements"] if e["quantities"]["geometry"].get("hasBody")}
    for _ in range(20):                              # an aggregate measured from its parts inherits theirs (a roof of slabs)
        changed = False
        for m in out:
            if m["guid"] in with_body or not m.get("child_guids"):
                continue
            inherited = sorted({q for c in m["child_guids"] if c in measured for q in measured[c].get("contradictions", ())}
                               | set(m.get("contradictions", ())))
            if inherited != sorted(m.get("contradictions", ())):
                m["contradictions"], changed = inherited, True
        if not changed:
            break
    if questions is not None:
        questions += list(asked.values())            # with their private fields: pipeline merges, then strips
    return out, resolutions


def _ask(asked: Json, qid: str, what: str, cls: str, type_name: str | None, guid: str, stated: float, geo: float, source: str | None,
         used: str = "reported", scale: float | None = None, block: float = 0.5) -> None:
    """One `contradiction` question per (what, class, type), collecting its elements. `used`: what this
    element takes while nobody answers ("geometry" for a unit error); `scale`: the unit-error factor."""
    q = asked.get(qid)
    diff = (geo - stated) / stated
    if q is None:
        q = asked[qid] = {"id": qid, "kind": "contradiction", "blocking": False, "guids": [], "occurrences": 0,
                          "_range": [diff, diff], "_example": (stated, geo, source), "_what": what, "_cls": cls,
                          "_type": type_name, "_used": set(), "_scale": None}
    q["guids"].append(guid)
    q["occurrences"] += 1
    q["_range"] = [min(q["_range"][0], diff), max(q["_range"][1], diff)]
    q["_used"].add(used)
    q["_scale"] = q["_scale"] or scale
    # a difference above the block threshold blocks (DEC-31), unless it is explained as a unit error
    if scale is None and abs(diff) > block + 1e-9:
        q["blocking"] = True
    render_contradiction(q)


def render_contradiction(q: Json) -> None:
    """Suggestion, options, params and the English message of a contradiction question from what its
    elements collected. The suggestion is what the engine uses while nobody answers: the geometry as
    soon as one of its elements takes the geometry (a unit error), else the stated value."""
    what, cls, type_name = q["_what"], q["_cls"], q["_type"]
    lo, hi = q["_range"]
    unit = QUANTITY_UNIT[what]
    st, ge, src = q["_example"]
    used = "geometry" if "geometry" in q["_used"] else "reported"
    scale = q["_scale"]
    q["suggestion"] = used
    q["answer"] = {"kind": "choice", "options": [
        {"value": "reported", "label": f"Use the {what} stated in the file", "recommended": used == "reported"},
        {"value": "geometry", "label": f"Use the {what} measured from the geometry", "recommended": used == "geometry"}]}
    example = ge / st - 1 if st else lo
    spread = f"{example:+.0%}" if abs(hi - lo) < 0.005 or q["occurrences"] <= 1 else         f"{example:+.0%}; {lo:+.0%} to {hi:+.0%} across the {q['occurrences']}"
    q["code"] = "question.contradiction"
    q["params"] = {"count": q["occurrences"], "ifcClass": cls, "typeName": type_name, "quantity": what,
                   "minDifference": lo, "maxDifference": hi, "reported": st, "geometry": ge, "source": src, "unit": unit,
                   "used": used, "unitError": scale is not None, "scale": scale_label(scale) if scale else None}
    if scale:
        tail = f"The stated value looks like a unit error (x{scale_label(scale)}), so the measured value is used until you answer. "
    elif used == "geometry":
        tail = "Until you answer, the measured value is used. "
    else:
        tail = ("Until you answer, the stated value is used (a stated volume usually allows for joins). " if what == "volume"
                else "Until you answer, the stated value is used. ")
    says = (f"the file says {fmt(round(st, 3))} {unit} thick" if what == "thickness"
            else f"the file gives the {what} as {fmt(round(st, 3))} {unit}")
    # review C-15: what the file says, what the geometry measures, the difference; the source is a detail (params)
    q["message"] = (f"{q['occurrences']} x {cls} '{type_name or ''}': {says}; the geometry measures {fmt(round(ge, 3))} {unit} "
                    f"({spread}). " + tail + "Which should we use?")


def ask_about(asked: Json, qid: str, what: str, cls: str, type_name: str | None, guid: str, detail: Json) -> None:
    """One `contradiction` question per (what, class, type) between two things the file says about an element
    (D-04): `external` (IsExternal against the wall's type), `material` (the type name's material against the
    element's own). `detail` is the first element's; later ones add their guid."""
    q = asked.get(qid)
    if q is None:
        q = asked[qid] = {"id": qid, "kind": "contradiction", "blocking": False, "guids": [], "occurrences": 0,
                          "_what": what, "_cls": cls, "_type": type_name, "_detail": detail}
    q["guids"].append(guid)
    q["occurrences"] += 1
    render_property_question(q)


def render_property_question(q: Json) -> None:
    what, cls, type_name, d, n = q["_what"], q["_cls"], q["_type"], q["_detail"], q["occurrences"]
    head = f"{n} x {cls} '{type_name or ''}'"
    if what == "external":
        # against: the wall's type name (D-04) or, for a door or window, its host wall's IsExternal (E-11). Unanswered,
        # the type name decides a wall's code (the map reads the type first); a door's or window's own flag decides
        against = d.get("against", "name")
        who = {"name": "the type name", "host": "its wall"}[against]
        used = "name" if against == "name" else "property"
        name_side = "External" if d["says"] == "external" else "Internal"
        q["suggestion"] = used
        q["answer"] = {"kind": "choice", "options": [
            {"value": "name", "label": f"{name_side}, as {who} says", "recommended": used == "name"},
            {"value": "property", "label": f"{'External' if d['isExternal'] else 'Internal'}, as IsExternal says "
                                           f"({'true' if d['isExternal'] else 'false'})", "recommended": used == "property"}]}
        q["code"] = "question.contradiction_external"
        q["params"] = {"count": n, "ifcClass": cls, "typeName": type_name, "says": d["says"], "isExternal": d["isExternal"],
                       **({"against": against} if against != "name" else {})}
        q["message"] = (f"{head}: {who} says {d['says']}, but IsExternal is {'true' if d['isExternal'] else 'false'}. "
                        f"Until you answer, {'the type name' if used == 'name' else 'its own IsExternal'} decides. "
                        "Which is right? It changes the code, not a quantity.")
    else:
        own = ", ".join(d["materials"])
        q["suggestion"] = "layers"
        q["answer"] = {"kind": "choice", "options": [
            {"value": "layers", "label": f"Its own material ({own})", "recommended": True},
            {"value": "name", "label": f"The type name's material ({d['nameMaterial']})", "recommended": False}]}
        q["code"] = "question.contradiction_material"
        q["params"] = {"count": n, "ifcClass": cls, "typeName": type_name, "nameMaterial": d["nameMaterial"],
                       "materials": d["materials"]}
        q["message"] = (f"{head}: the type name says {d['nameMaterial']}, but its material is {own}. "
                        "Until you answer, its own material is used. Which should we use?")


def merge_question(existing: Json, q: Json) -> None:
    """The same contradiction raised in another model of a federation: one question for both."""
    existing["guids"] += q["guids"]
    existing["occurrences"] += q["occurrences"]
    if "_detail" in existing:                        # IsExternal or material (D-04)
        render_property_question(existing)
        return
    existing["_range"] = [min(existing["_range"][0], q["_range"][0]), max(existing["_range"][1], q["_range"][1])]
    existing["_used"] |= q["_used"]
    existing["_scale"] = existing["_scale"] or q["_scale"]
    existing["blocking"] = existing["blocking"] or q["blocking"]
    render_contradiction(existing)


def public_question(q: Json) -> Json:
    return {k: v for k, v in q.items() if not k.startswith("_")}


def add_embedded(host: Json, other: Json, volume: float, model: str | None = None) -> bool:
    """A linear element sharing solid volume with a planar one passes through it; a column sharing
    volume with a room stands in it. The area it takes = shared volume / host thickness (rooms: height)."""
    if other["family"] != "linear" or volume <= 0:
        return False
    if host["family"] == "planar":
        size = host.get("thickness")
    elif host["family"] == "space" and other["ifc_class"] in ROOM_COLUMNS:
        size = host.get("height")
    else:
        return False
    if any(x["guid"] == other["guid"] for x in host.get("embedded", [])):
        return False
    rec = {"guid": other["guid"], "ifc_class": other["ifc_class"], "volume": round(volume, 6)}
    if size:
        rec["area"] = round(volume / size, 6)
    if model:
        rec["model"] = model
    host.setdefault("embedded", []).append(rec)
    return True


def face_layers(el: Json, layer_res: list[Json], axis: list[float] | None) -> tuple[Json, str | None]:
    """({side label: (term, raw)} of the outermost material layer on each face, note). IFC stacks a
    layer set from the reference line along its usage's direction (LayerSetDirection of the element's
    placement, DirectionSense): the first layer is on the face looking against it, the last on the face
    looking along it. Side a looks along `axis` (the thin axis), side b against it. When the direction
    cannot be read, a different first and last layer are put on b and a and the note says so (A-11)."""
    if not layer_res:
        return {}, None
    first, last = layer_res[0], layer_res[-1]
    pair: Callable[[Json], tuple[Any, Any]] = lambda l: (l["term"], l["raw"])
    if (first["term"], first["raw"]) == (last["term"], last["raw"]):
        return {"a": pair(last), "b": pair(first)}, None
    ref, pl = el.get("materialRef") or {}, el.get("placement") or {}
    dot = None
    if axis is not None and pl.get("xAxis") and pl.get("zAxis") and ref.get("direction"):
        x, z = pl["xAxis"], pl["zAxis"]
        y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]]
        d = {"AXIS1": x, "AXIS2": y, "AXIS3": z}.get(ref["direction"])
        if d is not None:
            sign = -1 if ref.get("sense") == "NEGATIVE" else 1
            dot = sign * sum(a * b for a, b in zip(d, axis))
    if dot is not None and abs(dot) > 0.5:
        return ({"a": pair(last), "b": pair(first)} if dot > 0 else {"a": pair(first), "b": pair(last)}), None
    return {"a": pair(last), "b": pair(first)}, (f"layer order on the faces not known: {last['raw']} taken as side a, "
                                                 f"{first['raw']} as side b")


def set_face_layers(faces: list[Json], on_face: Json) -> None:
    """Name each face's outermost layer from {side a / b: (term, raw)} (top = a, bottom = b)."""
    for f in faces:
        side = {"top": "a", "bottom": "b"}.get(f["side"], f["side"])
        if side in on_face:
            f["layer_material"], f["layer_material_raw"] = on_face[side]


def keep_face_layers(old: list[Json], new: list[Json]) -> None:
    """Faces rebuilt from the sides (federation: rooms of another model on them) keep the layer
    each side had (A-11)."""
    on_face: dict[Any, Any] = {}
    for f in old:
        side = {"top": "a", "bottom": "b"}.get(f["side"], f["side"])
        if f.get("layer_material") is not None and side not in on_face:
            on_face[side] = (f["layer_material"], f.get("layer_material_raw"))
    set_face_layers(new, on_face)


def face_cut(g: Json, labels: tuple[str, str] = ("a", "b")) -> tuple[Json, list[str]]:
    """Review D-42b: ({side: {"area", "spaces": {space id: m2}}}, notes) from a planar element's parsed geometry: the
    area embedded columns and beams take on each face it reaches (`embeddedFaces`), and the part of it on each room's
    contact; the notes say so, and name what fell back to today's method (a failed intersection: that face whole; an
    unreadable 2nd-level boundary: the room's mesh contact)."""
    cut: dict[str, Json] = {}
    for x in g.get("embeddedFaces") or ():
        c = cut.setdefault(x["side"], {"area": 0.0, "spaces": {}, "count": 0})
        c["area"] += x["area"]
        c["count"] += 1
        for s in x.get("spaces") or ():
            c["spaces"][s["spaceId"]] = c["spaces"].get(s["spaceId"], 0.0) + s["area"]
    label = dict(zip(("a", "b"), labels))
    notes = [f"{c['count']} embedded element(s) take {fmt(round(c['area'], 3))} m2 off face {label[k]}"
             for k, c in sorted(cut.items())]
    if failed := g.get("embeddedFacesFailed"):
        notes.append(f"{len(failed)} embedded element(s) could not be intersected with the faces ({', '.join(failed[:5])}): "
                     "those faces kept whole")
    if n := len({c["spaceId"] for c in g.get("contacts") or () if c.get("source") == "boundary"}):
        notes.append(f"{n} room face(s) from 2nd-level space boundaries")
    for fb in g.get("boundaryFallback") or ():
        notes.append(f"2nd-level boundary of room {fb['spaceId']} not read ({fb['reason']}): the room solid's contact used")
    return cut, notes


def side_faces(sides: Json, contacts: list[Json], labels: tuple[str, str], open_area: float | Json, rooms: Json, is_external: Any,
               cut: Json | None = None) -> list[Json]:
    """Faces of a planar element from its measured sides: one per room lying on a side (the
    room's contact area, openings shared in proportion) plus what no room covers. `open_area` is the openings'
    area, one figure for both sides or per side ({"a": .., "b": ..}, review D-42: the openings that cut it).
    Review D-42b: `cut` (face_cut) takes what embedded columns and beams cover off each side, and off the rooms'
    contacts where a room solid runs through them; a contact read from a 2nd-level space boundary is the room's net
    face (openings already out), its gross that over the side's net share."""
    axis = sides["axis"]
    faces = []
    for key, label, sign in (("a", labels[0], 1), ("b", labels[1], -1)):
        c_side = (cut or {}).get(key) or {}
        net = max(0.0, sides[key] - c_side.get("area", 0.0))
        gross = net + (open_area.get(key, 0.0) if isinstance(open_area, dict) else open_area)
        if gross <= 0:
            continue
        share = net / gross
        normal = [round(sign * v, 6) for v in axis]
        mine = []
        for c in (c for c in contacts if c["side"] == key):
            name, term = rooms.get(c["spaceId"], (None, None))
            if c.get("source") == "boundary":
                fn = min(c["area"], net)
                a = fn / share if share > 0 else fn
            else:
                a = min(max(0.0, c["area"] - c_side.get("spaces", {}).get(c["spaceId"], 0.0)), gross)
                fn = a * share
            if a <= 0:
                continue
            mine.append({k: v for k, v in {"side": label, "gross_area": a, "net_area": fn, "space": c["spaceId"],
                                           "space_name": name, "space_type": term, "is_external": False,
                                           "normal": normal}.items() if v is not None})
        faces += mine
        covered = sum(f["gross_area"] for f in mine)
        rest = gross - covered
        if rest > max(0.05 * gross, 0.1) or not mine:
            f = {"side": label, "gross_area": rest, "net_area": rest * share, "normal": normal}
            if not mine and isinstance(is_external, bool):
                f["is_external"] = is_external
            faces.append(f)
        elif covered > 0:
            # a sliver no room covers, or rooms overlapping: the side's room faces are scaled so they add
            # up to the side (a finish measured per face then measures the whole side, A-11)
            k = gross / covered
            for f in mine:
                f["gross_area"] *= k
                f["net_area"] *= k
    return faces


def measure_rooms(parsed: Json, rooms: Json, elements: list[Json], model_id: str, discipline: str, log: CalcLog) -> list[Json]:
    """IfcSpace -> MeasuredElement (family "space"). Reported first (IFC Qto_SpaceBaseQuantities),
    else the room solid. Revit's own room Area is not used: it depends on a Revit setting (wall
    centre, core or finish) and disagreed with the room solid by about 9% on the Duplex; it is
    logged. Openings counted for a room: those in an element the room lies on, near the room."""
    spatial = {s["id"]: s for s in parsed["spatial"]}
    by_guid = {e["guid"]: e for e in elements}
    bounding = defaultdict(set)
    for e in elements:
        for f in e.get("faces", []):
            if f.get("space"):
                bounding[f["space"]].add(e["guid"])
    openings_by_host = defaultdict(list)
    for o in parsed["openings"]:
        if o.get("hostId"):
            openings_by_host[o["hostId"]].append(o)
    out = []
    for sid, (raw, term) in rooms.items():
        s = spatial[sid]
        g = s.get("geometry") or {}
        geo = g.get("room") or {}
        rec = {"quantities": {"reported": s.get("quantities", {})}, "psets": s.get("psets", {})}
        prov: dict[str, str]
        bits: list[str]
        prov, bits = {}, []
        sources: dict[str, Json] = {}     # review E-10 (N-49): a room's values name their source too

        def pick(kind: str, geo_key: str, label: str, rec: Json = rec, prov: dict[str, str] = prov, bits: list[str] = bits,
                 geo: Json = geo, sources: dict[str, Json] = sources) -> Any:
            field = ROOM_FIELDS.get(kind, kind)
            v, src = find_reported(rec, kind)
            if v is not None:
                prov[kind] = "reported"
                sources[field] = source("property", src)
                bits.append(f"{label} {fmt(round(v, 3))} from {src}")
                return v
            if geo.get(geo_key):
                prov[kind] = "geometry"
                sources[field] = source("room_solid", label)
                bits.append(f"{label} {fmt(round(geo[geo_key], 3))} from the room solid")
                return geo[geo_key]
            return None
        floor = pick("floor_area", "floorArea", "floor")
        ceiling = pick("ceiling_area", "ceilingArea", "ceiling")
        walls = pick("wall_area", "wallArea", "walls")
        perimeter = pick("room_perimeter", "perimeter", "perimeter")
        height = pick("height", "height", "height")
        revit = (s.get("psets", {}).get("PSet_Revit_Dimensions") or {}).get("Area")
        if isinstance(revit, (int, float)) and floor and abs(revit - floor) / floor > TOLERANCE:
            bits.append(f"Revit Area {fmt(round(revit, 3))} not used ({(revit - floor) / floor:+.1%}, follows a Revit room area setting)")
        walls_net, walls_net_src = find_reported(rec, "wall_area_net")
        if walls_net is not None:
            prov["wall_area_net"] = "reported"
            sources["wall_area_net"] = source("property", walls_net_src)
        storey = spatial.get(s.get("parentId"), {})
        volume, volume_src = find_reported(rec, "volume")
        if volume is not None:
            sources["net_volume"] = source("property", volume_src)
        elif g.get("volume") and g.get("closed", g.get("watertight", True)):
            volume = g["volume"]
            sources["net_volume"] = source("mesh")
        if volume is not None:
            sources["gross_volume"] = source("same", uses=("net_volume",))
        if floor is not None:
            for same in ("net_area", "gross_area", "footprint_area"):
                sources[same] = source("same", uses=("floor_area",))
        is_storey = storey.get("kind") == "storey"
        m = {
            "guid": sid, "model_id": model_id, "discipline": discipline, "ifc_class": "IfcSpace", "ifc_class_raw": s["ifcClass"],
            "predefined_type": s.get("predefinedType"), "family": "space", "name": s.get("name"), "type_name": s.get("longName"),
            "space_type": term, "materials": [], "storey": storey.get("name") if is_storey else None,
            "storey_elevation": storey.get("elevation") if is_storey else None,
            "spaces": [sid], "status": "new", "count": 1,
            "floor_area": floor, "ceiling_area": ceiling, "wall_area": walls, "wall_area_net": walls_net,
            "skirting_length": None, "perimeter": perimeter, "height": height,
            "net_area": floor, "gross_area": floor, "footprint_area": floor, "net_volume": volume, "gross_volume": volume,
            "faces": [f for f in ({"side": "bottom", "gross_area": floor, "net_area": floor},
                                  {"side": "top", "gross_area": ceiling, "net_area": ceiling}) if f["gross_area"] is not None],
            "openings": [], "layers": [], "child_guids": [], "bounded_by": sorted(bounding.get(sid, ())),
            "props": {f"{ps}.{k}": v for ps, vals in s.get("psets", {}).items() for k, v in vals.items()},
            "provenance": prov, "sources": sources, "warnings": [],
        }
        bits += set_room_openings(m, facing_openings(g, [o for h in m["bounded_by"] for o in openings_by_host.get(h, [])]))
        for x in g.get("intersections", []):
            if x["elementId"] in by_guid:
                add_embedded(m, by_guid[x["elementId"]], x["volume"])
        if m.get("embedded"):
            bits.append(f"{len(m['embedded'])} column(s) stand in it, "
                        f"{fmt(round(sum(x.get('area') or 0 for x in m['embedded']), 3))} m2 of floor")
        out.append(m)
        label = f"{s.get('name') or sid} (room" + (f", {raw}" if raw and raw != s.get("name") else "") + (f" -> {term}" if term else "") + ")"
        log.detail("measure", label + ": " + "; ".join(bits) + f"; bounded by {len(m['bounded_by'])} element(s)", guid=sid,
            code="log.measure.room", params=dict(name=label, quantities=bits, boundedBy=len(m['bounded_by'])))
    return out


def facing_openings(room_geo: Json, openings: list[Json]) -> list[Json]:
    """Openings (parsed) in elements bounding a room that face it: their box next to the room's
    box, and upright (a slab opening is not in the room's walls). Each opening once."""
    lo, hi = room_geo.get("bboxMin"), room_geo.get("bboxMax")
    if not lo:
        return []
    out, seen = [], set()
    for o in openings:
        if o["id"] in seen or not o.get("bboxMin"):
            continue
        near = all(o["bboxMin"][i] <= hi[i] + CONTACT_TOL and o["bboxMax"][i] >= lo[i] - CONTACT_TOL for i in range(3))  # type: ignore[index]  # parse writes bboxMin and bboxMax together
        if near and (o.get("height") or 0) >= (o.get("depth") or 0) and opening_kind(o) != "recess":
            seen.add(o["id"])
            out.append(opening_record(o))
    return out


def set_room_openings(m: Json, ops: list[Json]) -> list[str]:
    """A room's openings -> net wall area (unless reported) and skirting (perimeter less doors)."""
    m["openings"] = ops
    open_area = sum(o["area"] or 0 for o in ops)
    doors = sum(o["width"] or 0 for o in ops if o["kind"] == "door")
    if m["provenance"].get("wall_area_net") != "reported":
        m["wall_area_net"] = max(m["wall_area"] - open_area, 0.0) if m.get("wall_area") is not None else None
    m["skirting_length"] = max(m["perimeter"] - doors, 0.0) if m.get("perimeter") is not None else None
    return [f"{len(ops)} opening(s) {fmt(round(open_area, 3))} m2 in its walls, doors {fmt(round(doors, 3))} m wide"] if ops else []


def roll_up_parts(out: list[Json], has_body: set[str], log: CalcLog, only: set[str] | None = None) -> None:
    """An aggregate without its own body (IfcRoof made of slabs, IfcElementAssembly) takes its
    quantities from its parts: volume = sum of the parts' adopted volumes (only if every part
    with a body has one), area = sum of the planar parts' areas. Parts are still measurable on
    their own; rules decide whether the whole or the parts are measured (rules.py).
    `only`: re-roll just these aggregates (federation, after some parts went to another model)."""
    by_guid = {m["guid"]: m for m in out}

    def depth(m: Json, seen: int = 0) -> int:
        p = by_guid.get(m.get("parent_guid"))
        return 0 if p is None or seen > 20 else 1 + depth(p, seen + 1)

    for m in sorted(out, key=lambda m: -depth(m)):              # nested assemblies: deepest first
        if m["guid"] in has_body or not m["child_guids"] or (only is not None and m["guid"] not in only):
            continue
        parts = [by_guid[c] for c in m["child_guids"] if c in by_guid]
        bodies = [p for p in parts if p["guid"] in has_body or p["child_guids"]]
        bits = []
        if bodies and all(p["net_volume"] is not None for p in bodies):
            m["net_volume"] = sum(p["net_volume"] for p in bodies)
            m["gross_volume"] = sum(p["gross_volume"] or p["net_volume"] for p in bodies)
            m["provenance"]["net_volume"] = "derived"
            m.setdefault("sources", {}).update(net_volume=source("parts"), gross_volume=source("parts"))   # E-10
            bits.append(f"volume = sum of {len(bodies)} part(s) = {fmt(round(m['net_volume'], 4))} m3")
        elif bodies:
            m["net_volume"] = m["gross_volume"] = None
            m["warnings"].append("some parts have no reliable volume: no volume for the whole")
        planar = [p for p in parts if p["net_area"] is not None and (p["family"] == "planar" or (      # incl. rolled-up
            p["child_guids"] and p["guid"] not in has_body))]                                        # sub-assemblies
        if m["net_area"] is None and planar:
            m["net_area"] = sum(p["net_area"] for p in planar)
            m["gross_area"] = sum(p["gross_area"] or p["net_area"] for p in planar)
            m["footprint_area"] = m["developed_area"] = m["net_area"]
            m["faces"] = [{"side": s, "gross_area": m["gross_area"], "net_area": m["net_area"]} for s in ("top", "bottom")]
            m["provenance"]["net_area"] = m["provenance"]["gross_area"] = "derived"
            m.setdefault("sources", {}).update(net_area=source("parts"), gross_area=source("parts"),     # E-10
                                               footprint_area=source("same", uses=("net_area",)),
                                               developed_area=source("same", uses=("net_area",)))
            if len({p["thickness"] for p in planar}) == 1 and m["thickness"] is None:
                m["thickness"] = planar[0]["thickness"]
            bits.append(f"area = sum of {len(planar)} planar part(s) = "
                        f"{' + '.join(fmt(round(p['net_area'], 3)) for p in planar)} = {fmt(round(m['net_area'], 3))} m2")  # type: ignore[call-overload]  # set just above (mypy keeps the `is None` narrowing)
        if bits:
            log.detail("measure", f"{m.get('name') or m['guid']}: no body of its own; " + "; ".join(bits), guid=m["guid"],
                code="log.measure.aggregate", params=dict(name=m.get('name') or m['guid'], quantities=bits))


# ------------------------------------------------------------------------ building values
BUILDING_FIELDS = ("gross_floor_area", "net_floor_area", "footprint_area", "gross_volume", "height")
FLOOR_SLAB_EXCLUDE = ("ROOF", "LANDING")
# Dictionary terms (data: the seed's entries say which names they are, a firm's dictionary adds its own) of slabs that
# are not a floor of the building: a site's building pad, piles and pile caps exported as IfcSlab (G-104)
NOT_FLOOR_TERMS = ("building_pad", "pile", "pile_cap")
NOT_ENVELOPE_TERMS = ("wall.foundation", "wall.retaining")   # external walls that do not enclose the building (G-104)
ROOF_VOID_TERMS = ("space.roof_void",)   # a storey whose spaces are all roof voids has no floor area (G-104)


def type_term(e: Json, rv: Resolver | None) -> str | None:
    """The element's type term; where its type name says nothing (Revit's pile type "600mm Diameter", family
    "M_Pile-Steel Pipe"), its family name's, read through the same dictionary type-name entries (G-104)."""
    t = e.get("element_type")
    if (t and t != UNSPECIFIED) or rv is None or not e.get("family_name"):
        return cast("str | None", t)
    ctx = {"ifc_class": e["ifc_class"], "predefined_type": e.get("predefined_type"), "discipline": e.get("discipline")}
    return cast("str | None", rv.resolve("type_name", e["family_name"], ctx).get("term")) or t


ENVELOPE_CLASSES = ("IfcWall", "IfcCurtainWall")
ENVELOPE_GAP = 0.05    # m: half the gap between two external walls still read as joined (D-05)
STOREY_PROBE = 1.0     # m above a storey's elevation: where its floor area is read from the walls' outline (E-06)
ENVELOPE_CLOSED = 2.0  # the outline encloses at least this x the walls' own plan area at every height, else it is open


def floor_slabs(elements: list[Json], rv: Resolver | None = None) -> list[Json]:
    """The slabs that are floors on a storey: not roofs or landings (nor a part of an IfcRoof), not a building pad, pile
    or pile cap by its dictionary term (`type_term`, G-104), and not an external slab (a terrace, a patio) on a storey
    that has an internal floor slab (E-06; a model whose only floor slab is flagged external keeps it)."""
    roofs = {e["guid"] for e in elements if e["ifc_class"] == "IfcRoof"}
    slabs = [e for e in elements if e["ifc_class"] == "IfcSlab" and e.get("storey") is not None
             and (e.get("predefined_type") or "").upper() not in FLOOR_SLAB_EXCLUDE
             and e.get("parent_guid") not in roofs and not under_any(type_term(e, rv), NOT_FLOOR_TERMS)]
    inside = {e["storey"] for e in slabs if e.get("is_external") is not True}
    return [e for e in slabs if e.get("is_external") is not True or e["storey"] not in inside]


def slab_outlines(elements: list[Json], models: list[Json], rv: Resolver | None = None) -> tuple[Json, Json, int]:
    """Per storey, the plan area its floor slabs cover (review E-06): the union of their outlines (the faces looking
    up, projected), so a screed or a finish slab on a structural slab is not counted twice; a slab without a mesh adds
    its own area. ({storey: area}, {storey: elevation}, how many slabs had an outline)."""
    import numpy as np
    from shapely.ops import unary_union

    from . import geometry
    shapes: defaultdict[str, list[Any]] = defaultdict(list)
    extra: defaultdict[str, float] = defaultdict(float)
    elev: dict[str, Any] = {}
    n = 0
    by_model = {m["id"]: (m.get("meshes") or {}) for m in models}
    for e in floor_slabs(elements, rv):
        elev.setdefault(e["storey"], e.get("storey_elevation"))
        ms = by_model.get(e.get("model_id")) or {}
        mesh = ms[e["guid"]] if e["guid"] in ms else None
        region = None
        if mesh is not None:
            up = mesh.face_normals[:, 2] > geometry.UP_NZ
            region = geometry.flat(mesh.triangles[up], np.array([1.0, 0.0, 0.0]), np.array([0.0, 1.0, 0.0]))
        if region is not None and not region.is_empty and region.area > 0:
            shapes[e["storey"]].append(region)
            n += 1
        else:
            a = e.get("footprint_area") or e.get("net_area")
            if a:
                extra[e["storey"]] += a
    area = {k: (unary_union(shapes[k]).area if shapes[k] else 0.0) + extra[k] for k in set(shapes) | set(extra)}
    return {k: v for k, v in area.items() if v > 0}, elev, n


def _storey_outline(outlines: tuple[Json, Json] | None, z: float) -> float | None:
    """The floor slab outline area of the storey height z is in: the highest storey at or below z that has one."""
    if not outlines:
        return None
    area, elev = outlines
    below = [(e, k) for k, e in elev.items() if e is not None and e <= z + 1e-6 and area.get(k)]
    return area[max(below)[1]] if below else None


def envelope_volume(elements: list[Json], models: list[Json], outlines: tuple[Json, Json] | None = None
                    ) -> tuple[float | None, str | None, list[tuple[float, float, float]]]:
    """Gross volume enclosed by the external walls (review D-05): the plan outline of the external walls and
    curtain walls (IsExternal true or a `wall.external` type; foundation and retaining walls left out, G-104; a curtain
    wall without a body of its own by its parts' meshes, G-104), holes filled, over
    each height band they cover, from their base up to the top of the roof (a parapet above it is left out; the
    space under a pitched roof above the walls is not counted). Walls that leave a height band open (the outline
    encloses less than ENVELOPE_CLOSED x their own area) take the floor slab outline of the storey that band is in
    (`outlines`: slab_outlines' areas and storey elevations, review E-06); without one the envelope is not used and the
    slab method is. Per model (federated models may sit in other
    coordinates); the largest wins. (volume, note, bands): the volume is None without external walls, without the
    mesh sidecar or with an open outline (the note then says why); `bands` are the winning model's (from, to, area) where
    the walls themselves close the outline (a storey's floor area, E-06)."""
    from shapely.geometry import MultiPoint, Polygon
    from shapely.ops import unary_union

    best, why = None, None
    for model in models:
        meshes = model.get("meshes") or {}
        mine = [e for e in elements if e.get("model_id") == model["id"] and e["guid"] in meshes]
        # a curtain wall whose body is only in its parts (mullions, plates: S07's, S09's) is enclosed by their meshes
        bodiless = {e["guid"]: e for e in elements if e.get("model_id") == model["id"] and e["guid"] not in meshes
                    and e["ifc_class"] == "IfcCurtainWall"}
        pieces, hosts = [], set()
        for e in mine:
            host = e if e["ifc_class"] in ENVELOPE_CLASSES else bodiless.get(e.get("parent_guid") or "")
            if host is None:
                continue
            term = host.get("element_type") or ""
            external = host.get("is_external") is True or under_any(term, ("wall.external",))
            if not external or under_any(term, NOT_ENVELOPE_TERMS):
                continue
            v = meshes[e["guid"]].vertices
            hull = MultiPoint([tuple(p) for p in v[:, :2]]).convex_hull if len(v) >= 3 else None
            if hull is not None and hull.area > 0:
                pieces.append((hull, float(v[:, 2].min()), float(v[:, 2].max())))
                hosts.add(host["guid"])
        if not pieces:
            continue
        roof_ids = {e["guid"] for e in mine if e["ifc_class"] == "IfcRoof"}
        roofs = [e for e in mine if e["ifc_class"] == "IfcRoof" or (e.get("predefined_type") or "").upper() == "ROOF"
                 or e.get("parent_guid") in roof_ids]
        base = min(lo for _, lo, _ in pieces)
        top = max(hi for _, _, hi in pieces)
        roof_top = max((float(meshes[e["guid"]].vertices[:, 2].max()) for e in roofs), default=None)
        if roof_top is not None and roof_top > base:
            top = roof_top
        zs = sorted({min(max(z, base), top) for _, lo, hi in pieces for z in (lo, hi)} | {top})
        vol, plan, closed, by_slab, walled = 0.0, 0.0, True, 0, []
        for a, b in zip(zs, zs[1:]):
            if b - a < 1e-6:
                continue
            band = [p for p, lo, hi in pieces if lo <= (a + b) / 2 <= hi]
            if not band:
                continue
            # walls that meet at a corner rarely touch exactly: close gaps up to 2 x ENVELOPE_GAP, fill the
            # holes (the rooms inside), and take the gap back
            u = unary_union([p.buffer(ENVELOPE_GAP, join_style="mitre") for p in band])
            filled = unary_union([Polygon(g.exterior) for g in getattr(u, "geoms", [u]) if hasattr(g, "exterior")])
            area = filled.buffer(-ENVELOPE_GAP, join_style="mitre").area
            if area < ENVELOPE_CLOSED * unary_union(band).area:
                # the walls enclose nothing at this height (a gable, an open side): the slab outline of the storey
                # the band is in, else not an envelope (E-06)
                slab = _storey_outline(outlines, (a + b) / 2)
                if slab is None:
                    closed = False
                    why = (f"the {len(hosts)} external wall(s) do not close an outline between {fmt(round(a, 3))} and "
                           f"{fmt(round(b, 3))} m, so the gross volume is not taken from the envelope")
                    break
                area, by_slab = slab, by_slab + 1
            else:
                walled.append((a, b, area))
            vol += area * (b - a)
            plan = max(plan, area)
        if closed and vol > 0 and (best is None or vol > best[0]):
            best = (vol, walled, f"gross_volume = the outline of {len(hosts)} external wall(s) over their height bands, "
                         f"{fmt(round(base, 3))} to {fmt(round(top, 3))} m (largest plan {fmt(round(plan, 2))} m2)"
                         + (f", the floor slab outline over {by_slab} band(s) they leave open" if by_slab else "")
                         + (f", model {model['id']}" if len(models) > 1 else ""))
    return (best[0], best[2], best[1]) if best else (None, why, [])


def building_measures(elements: list[Json], parsed_models: list[Json], log: CalcLog,
                      models: list[Json] | None = None, rv: Resolver | None = None) -> Json:
    """BuildingMeasures for building.<field> in formulas: the IFC building's own quantities
    (Qto_BuildingBaseQuantities) where a model has them, else derived from the measured elements
    of all models. Derived values are approximations and say so in `notes`. `models` (with their
    `meshes`) lets the gross volume come from the envelope (D-05); `rv` (the run's dictionaries) reads a slab's family
    name where its type name says nothing (`type_term`, G-104)."""
    out: Json = {"provenance": {}, "notes": []}
    for parsed in parsed_models:                          # first model that reports a value wins
        for s in parsed.get("spatial", []):
            if s["kind"] != "building":
                continue
            rec = {"quantities": {"reported": s.get("quantities", {})}, "psets": s.get("psets", {})}
            for f in BUILDING_FIELDS:
                if f in out:
                    continue
                v, src = find_reported(rec, f"building_{f}")
                if v is not None:
                    out[f], out["provenance"][f] = v, "reported"
                    out["notes"].append(f"{f} {fmt(round(v, 3))} from {src} ({s.get('name') or s['id']})")

    rooms = [e for e in elements if e["family"] == "space"]
    # a roof void (a space the dictionary names so: S09's "Roof") is no floor area, and a storey whose spaces are all
    # roof voids is no storey of floor area (G-104); its volume stays in the building's
    void = [under_any(e.get("space_type"), ROOF_VOID_TERMS) for e in rooms]
    in_storey: defaultdict[Any, list[bool]] = defaultdict(list)
    for e, v in zip(rooms, void):
        in_storey[e.get("storey")].append(v)
    void_storeys = {k for k, vs in in_storey.items() if k is not None and all(vs)}
    if rooms:
        out["space_volume"] = sum(e.get("net_volume") or 0 for e in rooms)
        out["provenance"]["space_volume"] = "derived"
        if "net_floor_area" not in out:
            counted = [e for e, v in zip(rooms, void) if not v]
            out["net_floor_area"] = sum(e.get("floor_area") or 0 for e in counted)
            out["provenance"]["net_floor_area"] = "derived"
            out["notes"].append(f"net_floor_area = sum of {len(counted)} room floor areas"
                                + (f" ({len(rooms) - len(counted)} roof void(s) left out)" if len(counted) < len(rooms) else ""))
    storeys: dict[str, Any] = {}
    for e in elements:
        if e.get("storey") is not None:
            storeys.setdefault(e["storey"], e.get("storey_elevation"))
    if storeys:
        out["storeys"] = len(storeys)
        out["provenance"]["storeys"] = "derived"
    tops = [e["elevation_top"] for e in elements if e.get("elevation_top") is not None]
    bases = [e["elevation_base"] for e in elements if e.get("elevation_base") is not None]
    if not tops or not bases:                             # most exporters: from the element solids
        kept = {e["guid"] for e in elements}
        boxes = [e["quantities"]["geometry"] for p in parsed_models for e in p.get("elements", [])
                 if e["id"] in kept and e["quantities"]["geometry"].get("bboxMin")]
        tops = [g["bboxMax"][2] for g in boxes]
        bases = [g["bboxMin"][2] for g in boxes]
    if "height" not in out and tops and bases:
        out["height"] = max(tops) - min(bases)
        out["provenance"]["height"] = "derived"
        out["notes"].append("height = highest element top - lowest element base")

    plan, plan_elev, outlined = slab_outlines(elements, models or [], rv)   # floor slab plan per storey (E-06)
    env, env_note, walled = envelope_volume(elements, models or [], (plan, plan_elev))
    # a storey's floor area: the external walls' outline where they close it at that storey (to their outer faces),
    # else the union of its floor slabs' outlines (E-06)
    by_walls = 0
    for k, z in plan_elev.items():
        band = next((area for a, b, area in walled if z is not None and a <= z + STOREY_PROBE < b), None)
        if band is not None:
            plan[k], by_walls = band, by_walls + 1
    floors = {k: v for k, v in plan.items() if k not in void_storeys}    # the volume keeps a roof void's storey
    if len(floors) < len(plan):
        out["notes"].append(f"{len(plan) - len(floors)} storey(s) of roof voids only: no floor area "
                            f"({', '.join(sorted(k for k in plan if k not in floors))})")
    if "gross_volume" not in out:
        if env is not None:
            out["gross_volume"], out["provenance"]["gross_volume"] = env, "derived"
        if env_note:
            out["notes"].append(env_note)
    how = ("the external walls' outline (else its floor slabs' outline)" if by_walls else
           "the outline of its floor slabs" if outlined else "plan area of floor slabs")
    if floors:
        if "gross_floor_area" not in out:
            out["gross_floor_area"] = sum(floors.values())
            out["provenance"]["gross_floor_area"] = "derived"
            out["notes"].append(f"gross_floor_area = {how} on each of {len(floors)} storey(s) (approximate)")
        if "footprint_area" not in out:
            out["footprint_area"] = max(floors.values())
            out["provenance"]["footprint_area"] = "derived"
            out["notes"].append(f"footprint_area = largest storey's {how} (approximate)")
    if plan:
        if "gross_volume" not in out:
            levels = sorted((elev, name) for name, elev in storeys.items() if elev is not None)
            top = max(tops) if tops else None
            vol, used = 0.0, 0
            for i, (elev, name) in enumerate(levels):
                nxt = levels[i + 1][0] if i + 1 < len(levels) else top
                if name in plan and nxt is not None and nxt > elev:
                    vol += plan[name] * (nxt - elev)
                    used += 1
            if used:
                out["gross_volume"] = vol
                out["provenance"]["gross_volume"] = "derived"
                out["notes"].append(f"gross_volume = floor slab plan area x storey height over {used} storey(s) (approximate)")
    for k in list(out):
        if isinstance(out[k], float):
            out[k] = round(out[k], 6)
    shown = ", ".join(f"{k} {fmt(round(out[k], 2))} ({out['provenance'][k]})" for k in out if k not in ("provenance", "notes"))
    log.info("measure", f"building values for formulas: {shown or 'none'}",
        code="log.measure.building", params=dict(quantities=shown))
    for n in out["notes"]:
        log.detail("measure", f"building: {n}",
            code="log.measure.building_note", params=dict(note=n))
    return out
