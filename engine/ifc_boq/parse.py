"""
parse.py - IFC file -> ParsedModel JSON (+ geometry.glb)

Layer 1 of the engine: a faithful, reusable snapshot of one IFC model version.
No decisions are made here: no dictionary, no adopted quantities, no rules.
The output conforms to schema/parsed-model.schema.json (generated from src/parsed.ts).

Usage (library):  doc, parser = parse_file(path)
Usage (CLI):      python -m ifc_boq.parse model.ifc out_dir [--schema parsed-model.schema.json] [--no-overlaps]

Outputs:
    out_dir/parsed.json      the ParsedModel document
    out_dir/geometry.glb     one mesh node per GlobalId (world coordinates), for viewers
    out_dir/meshes.npz       the same meshes in float64, for the engine (geometry.py, mesh sidecar)
"""
from __future__ import annotations

import argparse
import hashlib
import itertools
import json
import math
import multiprocessing
import os
import re
import sys
import time
from collections.abc import Callable, Iterable, Iterator, Sequence
from datetime import datetime, timezone
from typing import Any

import ifcopenshell
import ifcopenshell.geom
import ifcopenshell.util.element as ue
import ifcopenshell.util.placement as up
import ifcopenshell.util.unit as uu
import numpy as np
import numpy.typing as npt
import trimesh

from . import geometry
from .geometry import Array, RoomIndex, components, fix_winding

Json = dict[str, Any]
Entity = ifcopenshell.entity_instance
Progress = Callable[[str, float, str], object]   # (stage, percent, message)

ENGINE_VERSION = "0.1.0"
# Bump when the parse output changes so that older parses would be measured wrongly; a run on a parse with another
# number fails with parse_format_mismatch (worker.py) and nothing re-parses automatically. An added optional field
# that measure.py falls back without (verticalFaces, A-10 and D-02; beams' downFaces, D-02; embeddedFaces and contacts
# from 2nd-level space boundaries, D-42b) does not bump it.
# 2: openings carry objectType (recesses); rooms carry the columns standing in them (intersections).
PARSE_FORMAT = 2
TOLERANCE = 0.01                     # 1 % reported vs geometry
OVERLAP_MIN_M3 = geometry.SHARED_MIN
OVERLAP_CLASSES = ("IfcWall", "IfcSlab", "IfcFooting", "IfcBeam", "IfcColumn", "IfcMember",
                   "IfcCovering", "IfcPlate", "IfcPile", "IfcRoof")
NEEDS_MATERIAL = ("IfcWall", "IfcSlab", "IfcFooting", "IfcBeam", "IfcColumn", "IfcMember",
                  "IfcCovering", "IfcPlate", "IfcPile", "IfcRamp", "IfcChimney")
MEP_ROOTS = ("IfcDistributionElement",)
STRUCT_CLASSES = ("IfcBeam", "IfcColumn", "IfcFooting", "IfcPile", "IfcReinforcingElement", "IfcMember")
ARCH_CLASSES = ("IfcDoor", "IfcWindow", "IfcCovering", "IfcFurnishingElement", "IfcRailing", "IfcStair")
INFRA_FACILITIES = ("IfcBridge", "IfcRoad", "IfcRailway", "IfcMarineFacility")
FACE_CLASSES = ("IfcWall", "IfcSlab", "IfcCovering", "IfcPlate")   # elements whose two sides are measured
EMBED_CLASSES = ("IfcColumn", "IfcBeam", "IfcMember", "IfcPile")    # can show through a face of one (D-42b)
VERTICAL_FACE_CLASSES = ("IfcFooting", "IfcColumn", "IfcBeam")      # elements whose faces standing up are measured
DOWN_FACE_CLASSES = ("IfcBeam",)                                    # elements whose faces looking down are measured (D-02)
MEMBER_FACES_MIN = 0.15   # m: a column or beam has its faces measured when both sides of its section are this thick
MEMBER_FILL_MIN = 0.7     # ... and its body fills this share of its oriented box (solid, not an I or a tube)
UP_FACE_CLASSES = ("IfcRoof", "IfcGeographicElement")       # (terrain: its surface, open or closed, review D-43)                                      # elements whose faces looking up are measured
CONTACT_CLASSES = geometry.CONTACT_CLASSES                  # solids a face can lie against (also across models, E-03)
SPATIAL_KIND = {"IfcProject": "project", "IfcSite": "site", "IfcBuilding": "building",
                "IfcBuildingStorey": "storey", "IfcSpace": "space", "IfcZone": "zone",
                "IfcFacility": "facility", "IfcFacilityPart": "facility_part"}
LENGTH_MEASURES = {"IfcLengthMeasure", "IfcPositiveLengthMeasure", "IfcNonNegativeLengthMeasure"}
AREA_MEASURES = {"IfcAreaMeasure"}
VOLUME_MEASURES = {"IfcVolumeMeasure"}
FLATTENED = re.compile(r"^\[(.+)\]([^\[\]]+)$")     # "[Pset_WallCommon]IsExternal": a set flattened into another
MASS_MEASURES = {"IfcMassMeasure"}
ANGLE_MEASURES = {"IfcPlaneAngleMeasure", "IfcPositivePlaneAngleMeasure"}


# --------------------------------------------------------------------------- helpers
def r6(x: Any) -> float | None:
    return None if x is None else float(round(float(x), 6))


def vec(a: Iterable[Any]) -> list[float | None]:
    return [r6(v) for v in a]


def solid_member(g: Json) -> bool:
    """A column or beam whose faces are worth measuring for formwork (D-02): a solid section at least
    MEMBER_FACES_MIN thick both ways whose body fills MEMBER_FILL_MIN of its oriented box (a concrete
    column or beam; not a timber joist, a rolled steel section or a hollow tube)."""
    ext, vol = g.get("obbExtents"), g.get("volume")
    if not ext or len(ext) != 3 or not vol:
        return False
    a, b, c = sorted(ext)
    return bool(a >= MEMBER_FACES_MIN and vol >= MEMBER_FILL_MIN * a * b * c)


def faces_record(f: Json, ids: list[str], per_element: bool) -> Json:
    """verticalFaces / downFaces: area and contact; with `per_element` (columns and beams, D-02) also the
    contact per touching element (`with`), so measuring can keep only the solids formwork is struck from."""
    out: Json = {"area": r6(f["area"]), "contact": r6(f["contact"])}
    if per_element:
        out["with"] = [{"elementId": i, "area": r6(a)} for i, a in zip(ids, f["by"]) if a > 0]
    return out


def scalar(v: object) -> str | int | float | bool | None:
    """Coerce any IFC value into a JSON scalar."""
    if v is None or isinstance(v, (bool, str)):
        return v
    if isinstance(v, (int, float)):
        return None if isinstance(v, float) and (math.isnan(v) or math.isinf(v)) else v
    if isinstance(v, ifcopenshell.entity_instance):
        try:
            return scalar(v.wrappedValue)
        except Exception:
            return str(v)
    if isinstance(v, (list, tuple)):
        return str(v)
    return str(v)


def sha256(path: str | os.PathLike[str]) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def class_base(cls: str) -> str:
    return re.sub(r"(StandardCase|ElementedCase)$", "", cls)


def is_any(e: Entity, classes: Iterable[str]) -> bool:
    return any(e.is_a(c) for c in classes)


def _hull2d(p: Array) -> Array:
    """Convex hull of 2D points (Andrew's monotone chain), counter-clockwise."""
    p = np.unique(np.round(p, 9), axis=0)                 # sorted by x, then y
    if len(p) < 3:
        return p

    def half(points: Array) -> list[Any]:
        h: list[Any] = []
        for q in points:
            while len(h) >= 2 and ((h[-1][0] - h[-2][0]) * (q[1] - h[-2][1])
                                   - (h[-1][1] - h[-2][1]) * (q[0] - h[-2][0])) <= 0:
                h.pop()
            h.append(q)
        return h
    lower, upper = half(p), half(p[::-1])
    return np.array(lower[:-1] + upper[:-1])


PARSE_MEMORY_ENV = "BOQLET_PARSE_MEMORY_MB"
MEMORY_CHECK_EVERY = 25   # shapes between two looks at the process's memory


def resident_mb() -> float | None:
    """This process's resident memory in MB (Linux /proc, Windows' working set), None where it can't be read."""
    try:
        with open("/proc/self/status", encoding="ascii") as status:
            for line in status:
                if line.startswith("VmRSS:"):
                    return int(line.split()[1]) / 1024
    except OSError:
        pass
    if sys.platform == "win32":                     # sys.platform, not os.name: mypy checks this branch only on Windows
        import ctypes
        from ctypes import wintypes

        class Counters(ctypes.Structure):
            _fields_ = [("cb", wintypes.DWORD), ("PageFaultCount", wintypes.DWORD), ("PeakWorkingSetSize", ctypes.c_size_t),
                        ("WorkingSetSize", ctypes.c_size_t), ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
                        ("QuotaPagedPoolUsage", ctypes.c_size_t), ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
                        ("QuotaNonPagedPoolUsage", ctypes.c_size_t), ("PagefileUsage", ctypes.c_size_t),
                        ("PeakPagefileUsage", ctypes.c_size_t)]
        counters = Counters()
        counters.cb = ctypes.sizeof(Counters)
        kernel = ctypes.WinDLL("kernel32")
        # a HANDLE is pointer-sized: without these, ctypes truncates the pseudo-handle to an int and the call fails (N-156)
        kernel.GetCurrentProcess.restype = wintypes.HANDLE
        kernel.K32GetProcessMemoryInfo.argtypes = [wintypes.HANDLE, ctypes.c_void_p, wintypes.DWORD]
        if kernel.K32GetProcessMemoryInfo(kernel.GetCurrentProcess(), ctypes.byref(counters), counters.cb):
            return float(counters.WorkingSetSize) / 2**20
    return None


KERNEL_THREADS_ENV = "BOQLET_KERNEL_THREADS"
CGROUP_ROOT = "/sys/fs/cgroup"


def cgroup_cpu_quota(root: str | None = None) -> float | None:
    """The CPUs a container may use (`docker run --cpus`, Compose `cpus:`): cgroup v2 `cpu.max` ("200000 100000" is
    2), else cgroup v1 `cpu.cfs_quota_us` / `cpu.cfs_period_us`; None without a quota or a cgroup (Windows, macOS)."""
    root = root or CGROUP_ROOT
    v2 = _read_text(f"{root}/cpu.max")
    pair = v2.split()[:2] if v2 is not None else [_read_text(f"{root}/cpu/cpu.cfs_quota_us"),
                                                   _read_text(f"{root}/cpu/cpu.cfs_period_us")]
    try:
        quota, period = float(pair[0] or ""), float(pair[1] or "")
    except (ValueError, IndexError):                # "max", a missing or unreadable file
        return None
    return quota / period if quota > 0 and period > 0 else None    # v1's -1: no quota


def _read_text(path: str) -> str | None:
    try:
        with open(path, encoding="ascii") as fh:
            return fh.read().strip()
    except OSError:
        return None


def usable_cpus() -> int:
    """The CPUs this process can run on: every CPU, fewer when its affinity mask or its container's CPU quota (rounded
    up) says so. `cpu_count()` alone counts the host's CPUs inside a container (G-106)."""
    n = multiprocessing.cpu_count()
    if hasattr(os, "sched_getaffinity"):
        n = min(n, len(os.sched_getaffinity(0)))
    quota = cgroup_cpu_quota()
    if quota is not None:
        n = min(n, math.ceil(quota))
    return max(n, 1)


def kernel_threads() -> int:
    """The geometry kernel's threads (`BOQLET_KERNEL_THREADS`, review E-20): unset or not a positive whole number,
    the CPUs the process can use (`usable_cpus`, G-106: a container's CPU quota, not the host's CPUs; more threads
    than the quota parse no faster and hold more memory). Fewer threads bound a parse's peak memory and CPU seconds."""
    raw = os.environ.get(KERNEL_THREADS_ENV, "").strip()
    cpus = usable_cpus()
    try:
        n = int(raw) if raw else cpus
    except ValueError:
        return cpus
    return min(n, cpus) if n > 0 else cpus


def memory_limit_mb() -> float | None:
    """The memory a parse may use (`BOQLET_PARSE_MEMORY_MB`, set below the worker's container limit), or None."""
    raw = os.environ.get(PARSE_MEMORY_ENV, "").strip()
    try:
        return float(raw) if raw else None
    except ValueError:
        return None


class Parser:
    def __init__(self, path: str, overlaps: bool = True):
        self.path = path
        self.f: ifcopenshell.file = ifcopenshell.open(path)
        check_whole(path, self.f)       # BUG-121, BUG-131: before anything is read from a model that lacks lines
        self.schema = self.f.schema
        self.do_overlaps = overlaps
        self.L = uu.calculate_unit_scale(self.f)                                   # length -> m
        self.A = self._scale("AREAUNIT", self.L ** 2)
        self.V = self._scale("VOLUMEUNIT", self.L ** 3)
        # mass -> kg and plane angle -> radians (review A-29); ifcopenshell scales mass to grams (its SI base)
        assigned = self.unit_names()
        self.M = self._scale("MASSUNIT", 1000.0) / 1000 if "MASSUNIT" in assigned else 1.0
        self.ANGLE = self._scale("PLANEANGLEUNIT", 1.0) if "PLANEANGLEUNIT" in assigned else 1.0
        self.checks: list[Json] = []
        self.renamed_sets: list[tuple[Any, Any, str]] = []      # (GlobalId, name in the file, key used), review A-31
        self.split_sets: list[tuple[Any, str]] = []        # (GlobalId, flattened set's name), review A-33
        self.mat_ids: dict[int, str] = {}
        self.meshes: dict[str, trimesh.Trimesh] = {}

    # ----- units -----
    def _scale(self, unit_type: str, fallback: float) -> float:
        try:
            return uu.calculate_unit_scale(self.f, unit_type)
        except Exception:
            return fallback

    def unit_names(self) -> dict[str, str]:
        out: dict[str, str] = {}
        for ua in self.f.by_type("IfcUnitAssignment"):
            for u in ua.Units:
                if u.is_a("IfcNamedUnit") and getattr(u, "UnitType", None):
                    name = u.Name if u.is_a("IfcSIUnit") else getattr(u, "Name", "")
                    prefix = (u.Prefix or "") if u.is_a("IfcSIUnit") else ""
                    out[u.UnitType] = f"{prefix}{name}"
        return out

    def convert(self, value: Any, measure_type: str, unit: Entity | None = None) -> Any:
        """A measure in SI: m, m2, m3, kg; plane angles in degrees (the documented unit, review A-29). `unit`:
        the value's own IfcNamedUnit (a property's or quantity's `Unit`), which wins over the project's."""
        if not isinstance(value, (int, float)) or isinstance(value, bool):
            return value
        if unit is not None and unit.is_a("IfcNamedUnit"):
            try:
                scale = uu.get_unit_scale(unit)
            except Exception:
                scale = None
            if scale:
                kind = getattr(unit, "UnitType", None)
                if kind == "MASSUNIT":
                    return value * scale / 1000
                if kind == "PLANEANGLEUNIT":
                    return math.degrees(value * scale)
                return value * scale
        if measure_type in LENGTH_MEASURES:
            return value * self.L
        if measure_type in AREA_MEASURES:
            return value * self.A
        if measure_type in VOLUME_MEASURES:
            return value * self.V
        if measure_type in MASS_MEASURES:
            return value * self.M
        if measure_type in ANGLE_MEASURES:
            return math.degrees(value * self.ANGLE)
        return value

    def check(self, code: str, severity: str, ids: Iterable[str], message: str, **data: Any) -> None:
        self.checks.append(dict(id=f"chk-{len(self.checks) + 1:04d}", code=code, severity=severity,
                                elementIds=list(ids), message=message,
                                **({"data": {k: scalar(v) for k, v in data.items()}} if data else {})))

    # ----- properties & quantities (own reader so measures get unit-converted) -----
    def prop_value(self, p: Entity) -> Any:
        if p.is_a("IfcPropertySingleValue"):
            nv = p.NominalValue
            if nv is None:
                return None
            return scalar(self.convert(nv.wrappedValue, nv.is_a(), getattr(p, "Unit", None)))
        if p.is_a("IfcPropertyEnumeratedValue"):
            return [scalar(v.wrappedValue) for v in (p.EnumerationValues or [])]
        if p.is_a("IfcPropertyListValue"):
            return [scalar(self.convert(v.wrappedValue, v.is_a(), getattr(p, "Unit", None))) for v in (p.ListValues or [])]
        if p.is_a("IfcPropertyBoundedValue"):
            lo = p.LowerBoundValue.wrappedValue if p.LowerBoundValue else None
            hi = p.UpperBoundValue.wrappedValue if p.UpperBoundValue else None
            return [scalar(lo), scalar(hi)]
        return str(p.is_a())

    def pset_dict(self, pset: Entity) -> Json:
        out: Json = {}
        if pset.is_a("IfcPropertySet"):
            for p in pset.HasProperties or []:
                out[p.Name] = self.prop_value(p)
        return out

    def qto_dict(self, qto: Entity) -> dict[str, float | None]:
        out: Json = {}
        for q in qto.Quantities or []:
            own = getattr(q, "Unit", None)                  # a quantity's own unit wins (review A-29)
            if q.is_a("IfcQuantityLength"):
                out[q.Name] = self.convert(q.LengthValue, "IfcLengthMeasure", own)
            elif q.is_a("IfcQuantityArea"):
                out[q.Name] = self.convert(q.AreaValue, "IfcAreaMeasure", own)
            elif q.is_a("IfcQuantityVolume"):
                out[q.Name] = self.convert(q.VolumeValue, "IfcVolumeMeasure", own)
            elif q.is_a("IfcQuantityCount"):
                out[q.Name] = q.CountValue
            elif q.is_a("IfcQuantityWeight"):
                out[q.Name] = self.convert(q.WeightValue, "IfcMassMeasure", own)
            elif q.is_a("IfcQuantityTime"):
                out[q.Name] = q.TimeValue
        return {k: r6(v) for k, v in out.items() if isinstance(v, (int, float))}

    def set_name(self, obj: Entity, d: Entity, taken: Json) -> str:
        """The key a property or quantity set is stored under (review A-31): its Name; an unnamed set is
        `#<step id>`, and a name the element already has gets `#2`, `#3`..., so no set is lost or overwritten
        (and the in-memory parse equals its JSON). Renames are listed in one `pset_renamed` check."""
        name = d.Name if isinstance(d.Name, str) and d.Name.strip() else f"#{d.id()}"
        if name in taken:
            n = 2
            while f"{name}#{n}" in taken:
                n += 1
            name = f"{name}#{n}"
        if name != d.Name:
            self.renamed_sets.append((getattr(obj, "GlobalId", None), d.Name, name))
        return name

    def definitions(self, obj: Entity) -> tuple[Json, Json]:
        """Instance-level psets and qtos (not inherited from type)."""
        psets: Json
        qtos: Json
        psets, qtos = {}, {}
        for rel in getattr(obj, "IsDefinedBy", []) or []:
            if rel.is_a("IfcRelDefinesByProperties"):
                d = rel.RelatingPropertyDefinition
                if d.is_a("IfcElementQuantity"):
                    qtos[self.set_name(obj, d, qtos)] = self.qto_dict(d)
                elif d.is_a("IfcPropertySet"):
                    psets[self.set_name(obj, d, psets)] = self.pset_dict(d)
        return self.unflatten(obj, psets), qtos

    def unflatten(self, obj: Entity, psets: Json) -> Json:
        """A set whose every property is named "[Set]Property" holds other sets flattened into it (review A-33:
        Synchro's 4D exporter puts all of an ArchiCAD model's sets into one `SynchroResourceProperty`, so
        Pset_WallCommon, the materials and the rest were never read): split it back into those sets."""
        out: Json = {}
        for name, props in psets.items():
            keys = [FLATTENED.match(k) for k in props] if props else []
            if not keys or not all(keys):
                out.setdefault(name, {}).update(props)
                continue
            for m, v in zip(keys, props.values()):
                out.setdefault(m[1], {})[m[2]] = v  # type: ignore[index]  # all(keys): every key matched
            self.split_sets.append((getattr(obj, "GlobalId", None), name))
        return out

    def type_psets(self, t: Entity) -> Json:
        out: Json = {}
        for d in getattr(t, "HasPropertySets", None) or []:
            if d.is_a("IfcPropertySet"):
                out[self.set_name(t, d, out)] = self.pset_dict(d)
        return self.unflatten(t, out)

    # ----- materials -----
    def material_id(self, m: Entity) -> str:
        if m.id() not in self.mat_ids:
            self.mat_ids[m.id()] = f"mat:{m.id()}"
        return self.mat_ids[m.id()]

    def material_ref(self, obj: Entity) -> Json | None:
        m = ue.get_material(obj, should_inherit=True)
        if m is None:
            return None
        if m.is_a("IfcMaterial"):
            return {"kind": "single", "materialId": self.material_id(m)}
        if m.is_a("IfcMaterialList"):
            return {"kind": "list", "materialIds": [self.material_id(x) for x in m.Materials]}
        if m.is_a("IfcMaterialLayerSetUsage"):
            ref: Json = {"kind": "layerSet", "layerSetId": f"mls:{m.ForLayerSet.id()}",
                   "direction": str(m.LayerSetDirection), "sense": str(m.DirectionSense)}
            if m.OffsetFromReferenceLine is not None:
                ref["offset"] = r6(m.OffsetFromReferenceLine * self.L)
            return ref
        if m.is_a("IfcMaterialLayerSet"):
            return {"kind": "layerSet", "layerSetId": f"mls:{m.id()}"}
        if m.is_a("IfcMaterialLayer"):
            return {"kind": "single", "materialId": self.material_id(m.Material)} if m.Material else None
        if m.is_a("IfcMaterialProfileSetUsage") or m.is_a("IfcMaterialProfileSet"):
            ps = m.ForProfileSet if m.is_a("IfcMaterialProfileSetUsage") else m
            return {"kind": "profileSet", "items": [
                {k: v for k, v in dict(materialId=self.material_id(p.Material) if p.Material else None,
                                       profileId=f"prf:{p.Profile.id()}" if p.Profile else None,
                                       name=p.Name).items() if v} for p in ps.MaterialProfiles]}
        if m.is_a("IfcMaterialConstituentSet"):
            return {"kind": "constituentSet", "items": [
                {k: v for k, v in dict(materialId=self.material_id(c.Material) if c.Material else None,
                                       name=c.Name, fraction=c.Fraction, category=c.Category).items()
                 if v is not None} for c in (m.MaterialConstituents or [])]}
        return None

    # ----- geometry -----
    @staticmethod
    def closed_surface(m: trimesh.Trimesh) -> bool:
        """True when the mesh encloses a volume. Watertight meshes do; so do meshes whose only
        open edges are T-junctions (a vertex lying on a neighbour's edge, common in tessellated
        exports): every boundary loop of such a mesh is a degenerate crack with ~zero vector area.
        A real hole (open pipe end, missing face) has a loop with real area."""
        if m.is_watertight:
            return True
        idx = trimesh.grouping.group_rows(m.edges_sorted, require_count=1)
        if len(idx) == 0:
            return False                                  # non-manifold (edges used 3+ times)
        edges = m.edges[idx]
        v = m.vertices
        loop = components(len(v), edges)[edges[:, 0]]
        for key in np.unique(loop):
            e = edges[loop == key]
            comp = np.unique(e)
            c = v[comp].mean(0)                           # centre first: georeferenced coordinates are large
            a, b = v[e[:, 0]] - c, v[e[:, 1]] - c
            vector_area = 0.5 * np.cross(a, b).sum(0)
            perimeter = np.linalg.norm(b - a, axis=1).sum()
            if perimeter > 0 and np.linalg.norm(vector_area) / perimeter ** 2 > 1e-6:
                return False
        return True

    @staticmethod
    def bodies(m: trimesh.Trimesh) -> list[Array]:
        """Vertex sets of the disjoint pieces of a mesh (one IfcWall can hold both spandrel walls
        of a bridge), largest surface area first."""
        keys, piece = np.unique(components(len(m.vertices), m.edges), return_inverse=True)
        if len(keys) < 2:
            return [np.arange(len(m.vertices))]
        area = np.bincount(piece[m.faces[:, 0]], weights=m.area_faces, minlength=len(keys))
        by_piece = np.argsort(piece, kind="stable")
        groups = np.split(by_piece, np.cumsum(np.bincount(piece, minlength=len(keys)))[:-1])
        return [groups[i] for i in np.argsort(-area, kind="stable")]

    @staticmethod
    def oriented_box(points: Array) -> tuple[list[float | None], list[list[float | None]]] | None:
        """(extents largest first, unit axes) of an oriented bounding box, numpy only.
        Two candidates, the smaller wins: the minimum-area plan rectangle with the vertical
        extent (exact for rotated walls and slabs), and the principal axes (exact for sloped
        members such as rafters and arch segments)."""
        pts = np.unique(np.round(points, 9), axis=0)
        if len(pts) < 4:
            return None
        cands: list[tuple[list[Any], list[list[Any]]]] = []
        hull = _hull2d(pts[:, :2])
        if len(hull) >= 3:
            e = np.roll(hull, -1, axis=0) - hull
            e = e[np.hypot(e[:, 0], e[:, 1]) > 1e-12]
            u = e / np.hypot(e[:, 0], e[:, 1])[:, None]
            v = np.stack([-u[:, 1], u[:, 0]], 1)
            a, b = np.ptp(hull @ u.T, axis=0), np.ptp(hull @ v.T, axis=0)
            i = int(np.argmin(a * b))
            axes = [[u[i, 0], u[i, 1], 0.0], [v[i, 0], v[i, 1], 0.0], [0.0, 0.0, 1.0]]
            cands.append(([a[i], b[i], float(np.ptp(pts[:, 2]))], axes))
        _, vecs = np.linalg.eigh(np.cov((pts - pts.mean(0)).T))
        cands.append((list(np.ptp(pts @ vecs, axis=0)), [list(vecs[:, k]) for k in range(3)]))

        def size(c: tuple[list[Any], list[list[Any]]]) -> tuple[float, float]:
            ext = sorted(c[0], reverse=True)
            return (ext[0] * ext[1] * ext[2], ext[0] * ext[1])   # volume, then area for flat sheets
        ext, axes = min(cands, key=size)
        order = np.argsort(-np.asarray(ext))
        return [r6(ext[k]) for k in order], [vec(axes[k]) for k in order]

    def run_geometry(self, progress: Progress | None = None) -> dict[str, Json]:
        """Meshes and their measurements per element. With `progress`, reports every 10 s while it
        runs (a medium model's geometry takes minutes: a silent stream reads as a dead worker, and
        each report is a point where a cancelled job stops)."""
        s = ifcopenshell.geom.settings()
        total = max(1, len(self.f.by_type("IfcProduct")))
        done, reported = 0, time.monotonic()
        s.set("use-world-coords", True)
        # Ask for file units and scale with our own factor: the geometry kernel can miss a unit
        # assignment and silently return millimetres as metres (ISO sample wall-with-opening-and-window).
        s.set("convert-back-units", True)
        geo: dict[str, Json] = {}
        limit = memory_limit_mb()
        for include_openings in (False, True):
            kwargs = ({"include": list(self.f.by_type("IfcOpeningElement"))} if include_openings
                      else {"exclude": ("IfcOpeningElement",)})
            if include_openings and not kwargs["include"]:
                continue
            it = ifcopenshell.geom.iterator(s, self.f, kernel_threads(), **kwargs)
            if not it.initialize():
                continue
            while True:
                sh = it.get()
                v = np.array(sh.geometry.verts, dtype=float).reshape(-1, 3) * self.L
                fc = np.array(sh.geometry.faces, dtype=int).reshape(-1, 3)
                if len(fc):
                    m = trimesh.Trimesh(v, fc, process=True)
                    raw = 0.0
                    fixed = False
                    if not m.is_winding_consistent:
                        # Only a repaired mesh reports its volume before repair; the plain signed-volume sum is
                        # enough for that, so trimesh's mass properties run once per mesh, after repair (B-23).
                        raw = abs(geometry.signed_volume(m))
                        fix_winding(m)
                        fixed = True
                    info = dict(hasBody=True, meshRef=sh.guid, bboxMin=vec(v.min(0)), bboxMax=vec(v.max(0)),
                                centroid=vec(m.center_mass if abs(m.volume) > 1e-9 else (v.min(0) + v.max(0)) / 2), volume=r6(abs(m.volume)), surfaceArea=r6(m.area),
                                triangleCount=int(len(fc)), watertight=bool(m.is_watertight),
                                closed=bool(self.closed_surface(m)), normalsRepaired=fixed)
                    pieces = self.bodies(m)
                    obb = self.oriented_box(m.vertices[pieces[0]])
                    if obb:
                        info["obbExtents"], info["obbAxes"] = obb
                    if len(pieces) > 1:
                        info["bodyCount"] = len(pieces)
                    if fixed:
                        info["volumeBeforeRepair"] = r6(raw)
                    geo[sh.guid] = info
                    self.meshes[sh.guid] = m
                done += 1
                # Review B-22: a model that outgrows the worker fails with a clear code instead of being killed. The
                # geometry kernel's own peak happens inside a shape, so the limit sits below the container's.
                if limit is not None and done % MEMORY_CHECK_EVERY == 0:
                    used = resident_mb()
                    if used is not None and used > limit:
                        raise IfcFileError("too_complex", f"The model needs more memory than this worker has ({used:,.0f} MB "
                                                          f"while building its geometry, the limit is {limit:,.0f} MB): split it "
                                                          "into smaller models, or ask for a larger worker.")
                if progress and time.monotonic() - reported >= 10:
                    reported = time.monotonic()
                    progress("geometry", 30 + min(44, 44 * done // total), "Building geometry")
                if not it.next():
                    break
        return geo

    @staticmethod
    def rep_types(obj: Entity) -> list[str]:
        rep = getattr(obj, "Representation", None)
        if not rep:
            return []
        return sorted({r.RepresentationType for r in rep.Representations
                       if r.RepresentationIdentifier in ("Body", None) and r.RepresentationType})

    def profile_of(self, obj: Entity) -> Any:
        rep = getattr(obj, "Representation", None)
        if not rep:
            return None
        for r in rep.Representations:
            if r.RepresentationIdentifier != "Body":
                continue
            for item in r.Items:
                while item.is_a("IfcBooleanResult"):
                    item = item.FirstOperand
                if item.is_a("IfcMappedItem"):
                    for sub in item.MappingSource.MappedRepresentation.Items:
                        if sub.is_a("IfcExtrudedAreaSolid"):
                            return sub.SweptArea
                if item.is_a("IfcExtrudedAreaSolid"):
                    return item.SweptArea
        return None

    def profile_record(self, p: Entity) -> Json:
        params: dict[str, float | None] = {}
        for k, v in p.get_info(recursive=False).items():
            if k in ("id", "type", "ProfileType", "ProfileName", "Position") or isinstance(v, bool):
                continue
            if isinstance(v, (int, float)):
                params[k] = r6(v * self.L)
        rec: Json = {"id": f"prf:{p.id()}", "ifcClass": p.is_a(), "params": params}
        if p.ProfileName:
            rec["name"] = p.ProfileName
        return rec

    def has_type(self, cls: str) -> bool:
        try:
            return bool(self.f.by_type(cls))
        except RuntimeError:                      # class not in this schema
            return False

    # ----- spatial -----
    def in_building(self, e: Entity) -> bool:
        """Spatially inside an IfcBuilding, or not placed in the spatial structure at all.
        Elements on a site or in an infrastructure facility have no storey by design."""
        seen: set[int]
        seen, x = set(), e
        while x is not None and x.id() not in seen:
            seen.add(x.id())
            if x.is_a("IfcBuilding"):
                return True
            c = ue.get_container(x) if not x.is_a("IfcSpatialStructureElement") and not (
                self.schema != "IFC2X3" and x.is_a("IfcSpatialElement")) else None
            nxt = c if c is not None else ue.get_aggregate(x)
            if nxt is None:
                return x is e                     # nothing above the element itself
            x = nxt
        return False

    def storey_of(self, e: Entity, seen: set[int] | None = None) -> Entity | None:
        seen = seen or set()
        if e.id() in seen:
            return None
        seen.add(e.id())
        if e.is_a("IfcBuildingStorey"):
            return e
        c = ue.get_container(e) if not e.is_a("IfcSpatialElement") and not e.is_a("IfcSpatialStructureElement") else None
        if c is None:
            c = ue.get_aggregate(e)
        return self.storey_of(c, seen) if c is not None else None

    def part_of(self, e: Entity, seen: set[int] | None = None) -> Entity | None:
        """Review D-43: the nearest IfcFacilityPart (a bridge or road part), else the IfcFacility, that holds an element
        with no storey: an infrastructure model's location level. IFC4.3 only (older schemas have neither)."""
        if self.schema in ("IFC2X3", "IFC4"):
            return None
        seen = seen or set()
        found = None
        x: Entity | None = e
        while x is not None and x.id() not in seen:
            seen.add(x.id())
            if x.is_a("IfcFacilityPart"):
                return x
            if found is None and x.is_a("IfcFacility"):
                found = x
            c = ue.get_container(x) if not x.is_a("IfcSpatialElement") else None
            x = c if c is not None else ue.get_aggregate(x)
        return found

    # ----- main -----
    def parse(self, progress: Progress | None = None) -> Json:
        t0 = time.time()
        f = self.f
        if progress:
            progress("geometry", 30, "Building geometry")
        with np.errstate(all="ignore"):          # degenerate meshes (furniture) produce harmless warnings
            geo = self.run_geometry(progress)

        # header -----------------------------------------------------------
        hdr = f.header
        fn, fd = hdr.file_name, hdr.file_description
        app: tuple[Entity, ...] | Entity | None
        app = f.by_type("IfcApplication")
        app = app[0] if app else None
        project = f.by_type("IfcProject")[0]
        mvd = next((m.group(1) for d in (fd.description or []) for m in [re.search(r"ViewDefinition\s*\[([^\]]+)\]", d)] if m), None)
        site = (f.by_type("IfcSite") or [None])[0]

        def dms(t: Any) -> float | None:
            if not t:
                return None
            parts = list(t) + [0] * (4 - len(t))
            sign = -1 if any(p < 0 for p in parts if p) else 1
            d, m, s, us = (abs(p) for p in parts[:4])
            return r6(sign * (d + m / 60 + (s + us / 1e6) / 3600))

        geo_ref: Json = {}
        if site is not None:
            if site.RefLatitude:
                geo_ref["latitude"] = dms(site.RefLatitude)
            if site.RefLongitude:
                geo_ref["longitude"] = dms(site.RefLongitude)
            if site.RefElevation is not None:
                geo_ref["elevation"] = r6(site.RefElevation * self.L)
        for ctx in f.by_type("IfcGeometricRepresentationContext"):
            if ctx.is_a("IfcGeometricRepresentationSubContext"):
                continue
            tn = getattr(ctx, "TrueNorth", None)
            if tn is not None:
                x, y = tn.DirectionRatios[:2]
                geo_ref["trueNorthDeg"] = r6(math.degrees(math.atan2(x, y)))
            break
        if self.schema != "IFC2X3":
            for mc in f.by_type("IfcMapConversion"):
                geo_ref["mapConversion"] = {"eastings": r6(mc.Eastings), "northings": r6(mc.Northings),
                                            "orthogonalHeight": r6(mc.OrthogonalHeight)}
                if mc.XAxisAbscissa is not None:
                    geo_ref["mapConversion"]["rotationDeg"] = r6(math.degrees(math.atan2(mc.XAxisOrdinate or 0, mc.XAxisAbscissa)))
                if mc.Scale is not None:
                    geo_ref["mapConversion"]["scale"] = r6(mc.Scale)
                if mc.TargetCRS is not None:
                    geo_ref["crs"] = mc.TargetCRS.Name
        units = self.unit_names()
        header: Json = {
            "source": {"fileName": os.path.basename(self.path), "sizeBytes": os.path.getsize(self.path),
                       "sha256": sha256(self.path)},
            "ifcSchema": self.schema,
            "project": {k: v for k, v in dict(id=project.GlobalId, name=project.Name, longName=project.LongName,
                                              phase=project.Phase).items() if v},
            "units": {k: v for k, v in dict(length=units.get("LENGTHUNIT", "METRE"), area=units.get("AREAUNIT"),
                                            volume=units.get("VOLUMEUNIT"), angle=units.get("PLANEANGLEUNIT"),
                                            mass=units.get("MASSUNIT"), lengthToMetre=r6(self.L)).items() if v is not None},
            "parse": {"engineVersion": ENGINE_VERSION, "format": PARSE_FORMAT, "ifcopenshellVersion": ifcopenshell.version,
                      "parsedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"), "durationMs": 0},
        }
        if mvd:
            header["modelView"] = mvd
        if app is not None:
            header["authoringApp"] = {k: v for k, v in dict(name=app.ApplicationIdentifier, version=app.Version,
                                                             vendor=app.ApplicationDeveloper.Name if app.ApplicationDeveloper else None,
                                                             fullName=app.ApplicationFullName).items() if v}
        for key, val in (("originatingSystem", fn.originating_system), ("preprocessor", fn.preprocessor_version),
                         ("fileTimestamp", fn.time_stamp),
                         ("author", ", ".join(a for a in (fn.author or []) if a)),
                         ("organization", ", ".join(o for o in (fn.organization or []) if o))):
            if val:
                header[key] = val
        if geo_ref:
            header["georeference"] = geo_ref

        # catalogues ------------------------------------------------------
        materials = []
        for m in f.by_type("IfcMaterial"):
            rec = {"id": self.material_id(m), "name": m.Name, "psets": {}}
            if self.schema != "IFC2X3":
                if m.Category:
                    rec["category"] = m.Category
                if m.Description:
                    rec["description"] = m.Description
                for mp in getattr(m, "HasProperties", None) or []:
                    rec["psets"][mp.Name or "Properties"] = {p.Name: self.prop_value(p) for p in mp.Properties or []}
            materials.append(rec)
        layer_sets = []
        for ls in f.by_type("IfcMaterialLayerSet"):
            layers = []
            for l in ls.MaterialLayers:
                rec = {"thickness": r6(l.LayerThickness * self.L)}
                if l.Material:
                    rec["materialId"] = self.material_id(l.Material)
                if l.IsVentilated is not None:
                    rec["isVentilated"] = bool(l.IsVentilated) if not isinstance(l.IsVentilated, str) else None
                if self.schema != "IFC2X3":
                    if l.Name:
                        rec["name"] = l.Name
                    if l.Category:
                        rec["category"] = l.Category
                layers.append(rec)
            layer_sets.append({k: v for k, v in dict(id=f"mls:{ls.id()}", name=ls.LayerSetName,
                                                     totalThickness=r6(sum(x["thickness"] for x in layers)),
                                                     layers=layers).items() if v is not None})
        types = []
        t: Entity | None                                   # a type here, an element's type below
        for t in f.by_type("IfcTypeObject"):
            if not getattr(t, "GlobalId", None):
                continue
            rec = {"id": t.GlobalId, "ifcClass": t.is_a(), "psets": self.type_psets(t),
                   "instanceIds": [i.GlobalId for i in ue.get_types(t)]}
            for k, attr in (("name", "Name"), ("predefinedType", "PredefinedType"), ("elementType", "ElementType")):
                v = getattr(t, attr, None)
                if v:
                    rec[k] = str(v)
            mr = self.material_ref(t)
            if mr:
                rec["materialRef"] = mr
            types.append(rec)
        systems = []
        for s in f.by_type("IfcSystem"):
            if s.is_a("IfcZone") or s.is_a("IfcStructuralAnalysisModel"):
                continue
            members = [o.GlobalId for rel in (getattr(s, "IsGroupedBy", None) or []) for o in rel.RelatedObjects]
            if self.schema == "IFC2X3":
                members = [o.GlobalId for rel in f.by_type("IfcRelAssignsToGroup") if rel.RelatingGroup == s
                           for o in rel.RelatedObjects]
            systems.append({k: v for k, v in dict(id=s.GlobalId, ifcClass=s.is_a(), name=s.Name,
                                                  predefinedType=str(getattr(s, "PredefinedType", "") or "") or None,
                                                  memberIds=members).items() if v is not None})
        classifications = []
        for c in f.by_type("IfcClassificationReference"):
            src = c.ReferencedSource
            code = c.ItemReference if self.schema == "IFC2X3" else c.Identification
            rec = {"id": f"cls:{c.id()}"}
            for k, v in (("system", getattr(src, "Name", None)), ("edition", getattr(src, "Edition", None)),
                         ("code", code), ("title", c.Name)):
                if v:
                    rec[k] = str(v)
            classifications.append(rec)
        profiles, profile_seen = [], set()

        # spatial ---------------------------------------------------------
        spatial = []
        zone_members: dict[str, list[str]] = {}
        for rel in f.by_type("IfcRelAssignsToGroup"):
            if rel.RelatingGroup.is_a("IfcZone"):
                zone_members.setdefault(rel.RelatingGroup.GlobalId, []).extend(o.GlobalId for o in rel.RelatedObjects)
        listed: set[str] = set()
        for cls, kind in SPATIAL_KIND.items():
            try:
                # facilities and their parts by any subtype (IfcBridge, IfcRoadPart, review D-43); IfcBuilding, an
                # IfcFacility in IFC4.3, is listed once, as a building
                items = f.by_type(cls, include_subtypes=kind in ("facility", "facility_part"))
            except RuntimeError:
                continue
            for s in items:
                if s.GlobalId in listed:
                    continue
                listed.add(s.GlobalId)
                psets, qtos = self.definitions(s)
                parent = ue.get_aggregate(s) if kind != "zone" else None
                kids = [o.GlobalId for rel in (getattr(s, "IsDecomposedBy", None) or []) for o in rel.RelatedObjects]
                rec = {"id": s.GlobalId, "kind": kind, "ifcClass": s.is_a(), "childIds": kids,
                       "psets": psets, "quantities": qtos}
                for k, v in (("name", s.Name), ("longName", getattr(s, "LongName", None)),
                             ("parentId", parent.GlobalId if parent else None),
                             ("predefinedType", str(getattr(s, "PredefinedType", "") or "") or None)):
                    if v:
                        rec[k] = v
                if kind == "storey" and s.Elevation is not None:
                    rec["elevation"] = r6(s.Elevation * self.L)
                if kind == "zone":
                    rec["memberIds"] = zone_members.get(s.GlobalId, [])
                if s.GlobalId in geo:
                    g = dict(geo[s.GlobalId])
                    g["representationTypes"] = self.rep_types(s)
                    rec["geometry"] = g
                spatial.append(rec)

        # elements --------------------------------------------------------
        elements: list[Json]
        by_class: dict[str, int]
        elements, by_class = [], {}
        for e in f.by_type("IfcElement"):
            if e.is_a("IfcOpeningElement") or e.is_a("IfcFeatureElementSubtraction") or e.is_a("IfcVirtualElement"):   # never physical
                continue
            psets, qtos = self.definitions(e)
            t = ue.get_type(e)
            container = ue.get_container(e)
            storey = self.storey_of(e)
            part = None if storey is not None else self.part_of(e)      # review D-43: infrastructure's location level
            parent = ue.get_aggregate(e)
            host = None
            fills = None
            for rel in getattr(e, "FillsVoids", None) or []:
                fills = rel.RelatingOpeningElement
                vs = fills.VoidsElements
                if vs:
                    host = vs[0].RelatingBuildingElement
            g = dict(geo.get(e.GlobalId, {"hasBody": False}))
            g["representationTypes"] = self.rep_types(e)
            attrs = {}
            for a in ("OverallWidth", "OverallHeight"):
                v = getattr(e, a, None)
                if v is not None:
                    attrs[a] = r6(v * self.L)
            for a in ("NominalDiameter", "NominalLength"):
                v = getattr(e, a, None)
                if v is not None:
                    attrs[a] = r6(v * self.L)
            rec = {
                "id": e.GlobalId, "stepId": e.id(), "ifcClass": e.is_a(), "ifcClassBase": class_base(e.is_a()),
                "childIds": [o.GlobalId for rel in (getattr(e, "IsDecomposedBy", None) or []) for o in rel.RelatedObjects],
                "openingIds": [rel.RelatedOpeningElement.GlobalId for rel in (getattr(e, "HasOpenings", None) or [])],
                "systemIds": [rel.RelatingGroup.GlobalId for rel in (getattr(e, "HasAssignments", None) or [])
                              if rel.is_a("IfcRelAssignsToGroup") and rel.RelatingGroup.is_a("IfcSystem")
                              and not rel.RelatingGroup.is_a("IfcZone")],
                # occurrence first, then inherited from the type (codes are often assigned to types only)
                "classificationIds": list(dict.fromkeys(
                    f"cls:{rel.RelatingClassification.id()}"
                    for o in (e, t) if o is not None for rel in (getattr(o, "HasAssociations", None) or [])
                    if rel.is_a("IfcRelAssociatesClassification")
                    and rel.RelatingClassification.is_a("IfcClassificationReference"))),
                "attributes": attrs, "psets": psets,
                "typePsets": self.type_psets(t) if t else {},
                "quantities": {"reported": qtos, "geometry": g},
            }
            for k, v in (("predefinedType", str(getattr(e, "PredefinedType", "") or "") or None),
                         ("objectType", e.ObjectType), ("name", e.Name), ("description", e.Description),
                         ("tag", e.Tag), ("typeId", t.GlobalId if t and getattr(t, "GlobalId", None) else None),
                         ("containerId", container.GlobalId if container else None),
                         ("storeyId", storey.GlobalId if storey else None),
                         ("partId", part.GlobalId if part else None),
                         ("parentId", parent.GlobalId if parent and parent.is_a("IfcElement") else None),
                         ("hostId", host.GlobalId if host else None),
                         ("fillsOpeningId", fills.GlobalId if fills else None)):
                if v:
                    rec[k] = v
            mr = self.material_ref(e)
            if mr:
                rec["materialRef"] = mr
            if e.ObjectPlacement is not None:
                try:
                    m4 = up.get_local_placement(e.ObjectPlacement)
                    rec["placement"] = {"origin": vec(m4[:3, 3] * self.L), "xAxis": vec(m4[:3, 0]), "zAxis": vec(m4[:3, 2])}
                except (AttributeError, TypeError, ValueError):
                    pass    # IfcGridPlacement and other placements the helper cannot resolve; geometry is still in world coordinates
            prof = self.profile_of(e)
            # keep only parametric or named profiles (sections like W310X60); free-form outlines carry no data
            if prof is not None and (prof.ProfileName or not prof.is_a("IfcArbitraryClosedProfileDef")):
                rec["profileId"] = f"prf:{prof.id()}"
                if prof.id() not in profile_seen:
                    profile_seen.add(prof.id())
                    profiles.append(self.profile_record(prof))
            elements.append(rec)
            by_class[e.is_a()] = by_class.get(e.is_a(), 0) + 1

        # openings --------------------------------------------------------
        openings = []
        for o in f.by_type("IfcOpeningElement"):
            psets, qtos = self.definitions(o)
            host = o.VoidsElements[0].RelatingBuildingElement if o.VoidsElements else None
            filling = o.HasFillings[0].RelatedBuildingElement if o.HasFillings else None
            rec = {"id": o.GlobalId, "reported": qtos}
            for k, v in (("hostId", host.GlobalId if host else None),
                         ("fillingId", filling.GlobalId if filling else None),
                         ("fillingClass", filling.is_a() if filling else None),
                         ("predefinedType", str(getattr(o, "PredefinedType", "") or "") or None),
                         ("objectType", o.ObjectType)):
                if v:
                    rec[k] = v
            mesh = self.meshes.get(o.GlobalId)
            if mesh is not None:
                pts = mesh.vertices
                rec["bboxMin"], rec["bboxMax"] = vec(pts.min(0)), vec(pts.max(0))
                rec["volume"] = r6(abs(mesh.volume))
                # width / depth from the principal axes of the plan footprint (works for rotated hosts)
                xy = pts[:, :2] - pts[:, :2].mean(0)
                _, _, vt = np.linalg.svd(xy, full_matrices=False)
                proj = xy @ vt.T
                ext = np.ptp(proj, axis=0)
                width, depth = float(max(ext)), float(min(ext))
                height = float(np.ptp(pts[:, 2]))
                horizontal = bool(host is not None and is_any(host, ("IfcSlab", "IfcRoof", "IfcCovering", "IfcPlate"))) \
                    or height < min(width, depth)
                if horizontal:          # opening in a slab / roof: plan area
                    rec.update(width=r6(width), height=r6(depth), depth=r6(height), area=r6(width * depth))
                else:
                    rec.update(width=r6(width), height=r6(height), depth=r6(depth), area=r6(width * height))
            openings.append(rec)

        # relationships ---------------------------------------------------
        rels = []

        def gid(x: Any) -> Any:
            return getattr(x, "GlobalId", None)

        for r in f.by_type("IfcRelContainedInSpatialStructure"):
            rels.append({"kind": "contains", "containerId": r.RelatingStructure.GlobalId,
                         "elementIds": [gid(o) for o in r.RelatedElements if gid(o)]})
        for r in f.by_type("IfcRelAggregates"):
            rels.append({"kind": "aggregates", "parentId": r.RelatingObject.GlobalId,
                         "childIds": [gid(o) for o in r.RelatedObjects if gid(o)]})
        if self.schema != "IFC2X3":
            for r in f.by_type("IfcRelNests"):
                rels.append({"kind": "nests", "parentId": r.RelatingObject.GlobalId,
                             "childIds": [gid(o) for o in r.RelatedObjects if gid(o)]})
        for r in f.by_type("IfcRelVoidsElement"):
            rels.append({"kind": "voids", "hostId": r.RelatingBuildingElement.GlobalId,
                         "openingId": r.RelatedOpeningElement.GlobalId})
        for r in f.by_type("IfcRelFillsElement"):
            rels.append({"kind": "fills", "openingId": r.RelatingOpeningElement.GlobalId,
                         "elementId": r.RelatedBuildingElement.GlobalId})
        for r in f.by_type("IfcRelDefinesByType"):
            if gid(r.RelatingType):
                rels.append({"kind": "defines_type", "typeId": r.RelatingType.GlobalId,
                             "elementIds": [gid(o) for o in r.RelatedObjects if gid(o)]})
        for r in f.by_type("IfcRelSpaceBoundary"):
            if r.RelatedBuildingElement is None:
                continue
            rec = {"kind": "space_boundary", "spaceId": r.RelatingSpace.GlobalId,
                   "elementId": r.RelatedBuildingElement.GlobalId}
            if r.PhysicalOrVirtualBoundary:
                rec["physical"] = r.PhysicalOrVirtualBoundary == "PHYSICAL"
            if r.InternalOrExternalBoundary:
                rec["external"] = r.InternalOrExternalBoundary == "EXTERNAL"
            rels.append(rec)
        for r in f.by_type("IfcRelConnectsElements"):
            if r.RelatingElement is None or r.RelatedElement is None:
                continue
            rec = {"kind": "connects", "elementIds": [r.RelatingElement.GlobalId, r.RelatedElement.GlobalId]}
            if r.is_a("IfcRelConnectsPathElements"):
                rec["connectionType"] = f"{r.RelatingConnectionType}-{r.RelatedConnectionType}"
            rels.append(rec)
        for r in f.by_type("IfcRelAssignsToGroup"):
            g = r.RelatingGroup
            ids = [gid(o) for o in r.RelatedObjects if gid(o)]
            if g.is_a("IfcSystem") and not g.is_a("IfcZone"):
                rels.append({"kind": "assigned_to_system", "systemId": g.GlobalId, "elementIds": ids})
            else:
                rels.append({"kind": "assigned_to_group", "groupId": g.GlobalId, "elementIds": ids})
        for r in f.by_type("IfcRelCoversBldgElements"):
            rels.append({"kind": "covers", "elementId": r.RelatingBuildingElement.GlobalId,
                         "coveringIds": [c.GlobalId for c in r.RelatedCoverings]})
        for r in f.by_type("IfcRelCoversSpaces"):
            space = r.RelatedSpace if self.schema == "IFC2X3" else r.RelatingSpace
            rels.append({"kind": "space_covered", "spaceId": space.GlobalId,
                         "coveringIds": [c.GlobalId for c in r.RelatedCoverings]})

        self.faces_and_rooms(elements, spatial, openings)

        # verification ----------------------------------------------------
        if progress:
            progress("verify", 75, "Verifying elements")
        with np.errstate(all="ignore"):
            self.verify(elements, materials, openings)

        # discipline guess -------------------------------------------------
        def count(classes: Iterable[str]) -> int:
            return sum(1 for e in f.by_type("IfcElement") if is_any(e, classes))
        mep, struct, arch = count(MEP_ROOTS), count(STRUCT_CLASSES), count(ARCH_CLASSES) + len(f.by_type("IfcSpace"))
        total = max(1, len(elements))
        # IFC4.3 bridges, roads, railways... (IfcBuilding is an IfcFacility too, so name the others)
        infra = any(self.has_type(c) for c in INFRA_FACILITIES)
        if infra and not f.by_type("IfcBuilding"):
            guess = "infrastructure"
        elif mep / total > 0.6:
            guess = "mep"
        elif arch == 0 and struct > 0:
            guess = "structure"
        elif arch > 0 and mep / total > 0.25:
            guess = "mixed"
        elif arch > 0:
            guess = "architecture"
        elif infra:
            guess = "mixed"
        else:
            guess = "unknown"
        header["disciplineGuess"] = guess

        if self.renamed_sets:
            ids = sorted({g for g, _, _ in self.renamed_sets if g})
            unnamed = sum(1 for _, before, _ in self.renamed_sets if not (isinstance(before, str) and before.strip()))
            self.check("pset_renamed", "info", ids,
                       f"{len(self.renamed_sets)} property or quantity set(s) had no name ({unnamed}) or a name their element "
                       f"already had ({len(self.renamed_sets) - unnamed}); kept as '#<step id>' and '<name>#2'",
                       count=len(self.renamed_sets), unnamed=unnamed,
                       examples=", ".join(sorted({n for _, _, n in self.renamed_sets}))[:200])
        if self.split_sets:
            names = sorted({n for _, n in self.split_sets})
            self.check("pset_split", "info", sorted({g for g, _ in self.split_sets if g}),
                       f"{len(self.split_sets)} element(s) had their property sets flattened into one ({', '.join(names)[:120]}, "
                       f"as a 4D exporter writes them); read back as the sets they name", count=len(self.split_sets),
                       sets=", ".join(names)[:200])
        self.group_checks(elements)
        summary: dict[str, int] = {}
        for chk in self.checks:
            summary[chk["code"]] = summary.get(chk["code"], 0) + 1
        header["parse"]["durationMs"] = int((time.time() - t0) * 1000)
        doc = {
            "schemaVersion": "1.0",
            "header": header,
            "spatial": spatial,
            "catalogues": {"types": types, "materials": materials, "layerSets": layer_sets, "profiles": profiles,
                           "systems": systems, "classifications": classifications},
            "elements": elements,
            "openings": openings,
            "relationships": rels,
            "verification": {"tolerance": TOLERANCE, "checks": self.checks, "summary": summary},
            "geometry": {"format": "glb", "uri": "geometry.glb", "addressing": "node_name", "worldCoordinates": True},
            "stats": {"elementCount": len(elements), "openingCount": len(openings),
                      "spaceCount": sum(1 for s in spatial if s["kind"] == "space"), "byClass": by_class},
        }
        return doc

    # ----- 2nd-level space boundaries (review D-42b) -----
    @staticmethod
    def second_level(r: Entity) -> bool:
        """A 2nd-level space boundary: IFC4's own class, or (IFC2x3, and exporters that write the plain class) one
        named "2ndLevel" or described "2a" / "2b"."""
        if r.is_a("IfcRelSpaceBoundary2ndLevel"):
            return True
        if r.is_a("IfcRelSpaceBoundary1stLevel"):
            return False
        name = re.sub(r"[\s_-]", "", str(r.Name or "")).lower()
        return name in ("2ndlevel", "secondlevel") or str(r.Description or "").strip().lower() in ("2a", "2b")

    def curve_points(self, c: Entity) -> list[tuple[float, ...]]:
        """The points of a polygonal boundary curve, as written (2D or 3D, file units, no repeated end point).
        Raises ValueError on a curve that is not polygonal."""
        if c.is_a("IfcPolyline"):
            pts = [tuple(float(x) for x in p.Coordinates) for p in c.Points]
        elif c.is_a("IfcCompositeCurve"):
            pts = []
            for s in c.Segments:
                q = self.curve_points(s.ParentCurve)
                if not s.SameSense:
                    q = q[::-1]
                if pts and q and np.allclose(pts[-1], q[0]):
                    q = q[1:]
                pts += q
        elif c.is_a("IfcIndexedPolyCurve"):
            if c.Segments and any(not s.is_a("IfcLineIndex") for s in c.Segments):
                raise ValueError("an indexed curve with arcs")
            pts = [tuple(float(x) for x in p) for p in c.Points.CoordList]
        else:
            raise ValueError(f"{c.is_a()} is not a polygon")
        if len(pts) > 1 and np.allclose(pts[0], pts[-1]):
            pts = pts[:-1]
        if len(pts) < 3:
            raise ValueError("fewer than 3 points")
        return pts

    def boundary_polygons(self, r: Entity) -> list[tuple[Array, list[Array]]]:
        """[(outer, [inner])]: a space boundary's connection surface as polygons in world coordinates (m). The
        geometry is placed in the relating space's coordinate system; a curve-bounded plane's boundaries are 2D in
        its plane, a face's loops 3D. Raises ValueError when there is none or it is not polygonal."""
        cg = r.ConnectionGeometry
        if cg is None or not cg.is_a("IfcConnectionSurfaceGeometry") or cg.SurfaceOnRelatingElement is None:
            raise ValueError("no connection surface")
        place = up.get_local_placement(r.RelatingSpace.ObjectPlacement) if r.RelatingSpace.ObjectPlacement else np.eye(4)

        def world(pts: Iterable[Sequence[float]], m: Array) -> Any:   # an array (numpy types np.c_ as Any)
            p = np.array([tuple(q) + (0.0,) * (3 - len(q)) for q in pts], dtype=float)
            return (np.c_[p, np.ones(len(p))] @ m.T)[:, :3] * self.L

        def faces_of(s: Entity) -> list[Any]:
            if s.is_a("IfcFaceBasedSurfaceModel"):
                return [fc for cfs in s.FbsmFaces for fc in cfs.CfsFaces]
            return [s]

        s = cg.SurfaceOnRelatingElement
        out: list[tuple[Array, list[Array]]] = []
        if s.is_a("IfcCurveBoundedPlane"):
            m = place @ up.get_axis2placement(s.BasisSurface.Position)
            out.append((world(self.curve_points(s.OuterBoundary), m),
                        [world(self.curve_points(c), m) for c in (s.InnerBoundaries or ())]))
        elif s.is_a("IfcFace") or s.is_a("IfcFaceBasedSurfaceModel"):
            for fc in faces_of(s):
                loops = [(b.is_a("IfcFaceOuterBound"), b.Bound) for b in fc.Bounds]
                if any(not lp.is_a("IfcPolyLoop") for _, lp in loops):
                    raise ValueError("a face bound that is not a polygon")
                outer = next((i for i, (o, _) in enumerate(loops) if o), 0)
                pts = [world([tuple(float(x) for x in p.Coordinates) for p in lp.Polygon], place) for _, lp in loops]
                out.append((pts[outer], [p for i, p in enumerate(pts) if i != outer]))
        else:
            raise ValueError(f"{s.is_a()} is not read")
        return out

    def space_boundaries(self, space_ids: set[str]) -> dict[str, list[Json]]:
        """{element id: [{spaceId, polygons} | {spaceId, error}]}: the physical 2nd-level boundaries of each element
        against a space, read from their connection geometry (empty when the model has none)."""
        out: dict[str, list[Json]] = {}
        for r in self.f.by_type("IfcRelSpaceBoundary"):
            el, sp = r.RelatedBuildingElement, r.RelatingSpace
            if el is None or sp is None or getattr(sp, "GlobalId", None) not in space_ids or not self.second_level(r):
                continue
            if r.PhysicalOrVirtualBoundary != "PHYSICAL":
                continue
            try:
                rec = {"spaceId": sp.GlobalId, "polygons": self.boundary_polygons(r)}
            except Exception as ex:                  # an unreadable boundary: that room keeps its mesh contact
                rec = {"spaceId": sp.GlobalId, "error": f"#{r.id()}: {ex}"[:160]}
            out.setdefault(el.GlobalId, []).append(rec)
        return out

    @staticmethod
    def boundary_contacts(m: trimesh.Trimesh, axis: npt.ArrayLike, bounds: list[Json], rooms: dict[str, RoomIndex]
                          ) -> tuple[list[Json], list[Json]]:
        """(contacts, fallbacks): the rooms' contacts on each side of a planar element from its 2nd-level boundaries:
        the boundary's area on its plane less its inner boundaries (openings), on the side its plane lies nearer
        along the thin axis (a boundary at the centre line: the side its room is on). A boundary not parallel to the
        sides (an end, a top) is no side's. A room with an unreadable boundary is in `fallbacks` and keeps its mesh
        contact."""
        n = np.asarray(axis, dtype=float)
        proj = m.vertices @ n
        lo, hi = float(proj.min()), float(proj.max())
        mid = (lo + hi) / 2
        area: dict[tuple[str, str], float] = {}
        failed = {b["spaceId"]: b["error"] for b in bounds if "error" in b}
        for b in bounds:
            if b["spaceId"] in failed:
                continue
            for outer, inner in b["polygons"]:
                a, normal = geometry.polygon_area(outer)
                if a <= 0 or abs(float(normal @ n)) < 0.9:
                    continue
                net = max(0.0, a - sum(geometry.polygon_area(h)[0] for h in inner))
                c = float(outer.mean(0) @ n)
                if abs(c - mid) > 1e-3:
                    side = "a" if c > mid else "b"
                elif b["spaceId"] in rooms:
                    side = "a" if float(rooms[b["spaceId"]][0].vertices.mean(0) @ n) > mid else "b"
                else:
                    continue
                area[(b["spaceId"], side)] = area.get((b["spaceId"], side), 0.0) + net
        contacts = [{"spaceId": sid, "side": side, "area": r6(a), "source": "boundary"}
                    for (sid, side), a in sorted(area.items()) if a > 0.01]
        return contacts, [{"spaceId": sid, "reason": why} for sid, why in sorted(failed.items())]

    # ----- faces and rooms -----
    def faces_and_rooms(self, elements: list[Json], spatial: list[Json], openings: Iterable[Json] = ()) -> None:
        """Geometry only (decisions are in measure.py; the measuring is in geometry.py):
        - spaces: floor, ceiling and wall surface of the room solid, floor perimeter, height
        - planar elements: area of the faces on each side of the thin axis (openings already cut),
          and the area of every room surface lying on a side (clipped to the element's extent)."""
        rooms: dict[str, RoomIndex] = {}
        for s in spatial:
            if s["kind"] != "space" or s["id"] not in self.meshes:
                continue
            m = self.meshes[s["id"]]
            s["geometry"]["room"] = {k: r6(v) for k, v in geometry.room_surfaces(m).items()}
            rooms[s["id"]] = geometry.room_index(m)
        # columns standing in a room take floor and ceiling area from it (measure.py `embedded`)
        columns = [e["id"] for e in elements if e["ifcClassBase"] == "IfcColumn" and e["id"] in self.meshes]
        for s in spatial:
            if s["id"] not in rooms:
                continue
            for c in columns:
                v = geometry.shared_volume(self.meshes[s["id"]], self.meshes[c])
                if v and v > geometry.SHARED_MIN:
                    s["geometry"].setdefault("intersections", []).append({"elementId": c, "volume": r6(v)})
        hosted: dict[str, list[Json]] = {}
        for o in openings:
            if o.get("hostId"):
                hosted.setdefault(o["hostId"], []).append(o)
        # review D-42b: rooms' 2nd-level boundaries, and the columns, beams and members that can show through a face
        bounds = self.space_boundaries({s["id"] for s in spatial if s["kind"] == "space"})
        rods = [e["id"] for e in elements if e["ifcClassBase"] in EMBED_CLASSES and e["id"] in self.meshes
                and e["quantities"]["geometry"].get("closed")]
        if rods:
            rod_lo = np.array([self.meshes[i].bounds[0] for i in rods])
            rod_hi = np.array([self.meshes[i].bounds[1] for i in rods])
        for e in elements:
            g = e["quantities"]["geometry"]
            if e["ifcClassBase"] not in FACE_CLASSES or e["id"] not in self.meshes or not g.get("obbAxes"):
                continue
            m = self.meshes[e["id"]]
            sides = geometry.element_sides(m, g["obbAxes"])
            g["sides"] = {"axis": vec(sides["axis"]), "a": r6(sides["a"]), "b": r6(sides["b"])}
            # review D-42: the faces each of its openings cuts (a niche cuts one, a through opening both)
            for o in hosted.get(e["id"], ()):
                if (om := self.meshes.get(o["id"])) is not None:
                    o["faces"] = geometry.opening_faces(m, om, sides["axis"])
            contacts = geometry.side_contacts(m, sides["axis"], g["obbAxes"], rooms) if rooms else []
            if e["id"] in bounds:                    # D-42b: a room's 2nd-level boundaries replace its mesh contact
                try:
                    found, fallback = self.boundary_contacts(m, sides["axis"], bounds[e["id"]], rooms)
                except Exception as ex:              # any geometry failure: the mesh contacts stay
                    found = []
                    fallback = [{"spaceId": s, "reason": str(ex)[:160]} for s in sorted({b["spaceId"] for b in bounds[e["id"]]})]
                by_boundary = {c["spaceId"] for c in found}
                contacts = [c for c in contacts if c["spaceId"] not in by_boundary] + found
                if fallback:
                    g["boundaryFallback"] = fallback
            if contacts:
                g["contacts"] = contacts
            if rods:                                 # D-42b: what an embedded column or beam takes off each face
                lo, hi = m.bounds
                near_rods = np.flatnonzero(np.all(rod_hi > lo + geometry.EMBED_MIN, axis=1) & np.all(rod_lo < hi - geometry.EMBED_MIN, axis=1))
                for k in near_rods:
                    if rods[k] == e["id"]:
                        continue
                    try:
                        found_faces = geometry.embedded_faces(m, self.meshes[rods[k]], sides["axis"], rooms)
                    except Exception:                # the faces stay whole; measure logs it
                        g.setdefault("embeddedFacesFailed", []).append(rods[k])
                        continue
                    for x in found_faces:
                        rec = {"elementId": rods[k], "side": x["side"], "area": r6(x["area"])}
                        if x.get("spaces"):
                            rec["spaces"] = [{"spaceId": s["spaceId"], "area": r6(s["area"])} for s in x["spaces"]]
                        g.setdefault("embeddedFaces", []).append(rec)
        # footings, columns and beams: the faces standing up (formwork to the sides and ends) and the part
        # of them against another closed solid nearby (the next footing, a wall, a slab edge); beams also
        # the faces looking down (the soffit, D-02)
        solid_ids = [e["id"] for e in elements if e["ifcClassBase"] in CONTACT_CLASSES and e["id"] in self.meshes
                     and e["quantities"]["geometry"].get("closed")]
        if solid_ids:
            lows = np.array([self.meshes[i].bounds[0] for i in solid_ids])
            highs = np.array([self.meshes[i].bounds[1] for i in solid_ids])
        for e in elements:
            g = e["quantities"]["geometry"]
            if e["ifcClassBase"] not in VERTICAL_FACE_CLASSES or e["id"] not in self.meshes or not g.get("closed"):
                continue
            if e["ifcClassBase"] != "IfcFooting" and not solid_member(g):
                continue                             # a joist, a steel section, a hollow tube: measured by its box
            m = self.meshes[e["id"]]
            lo, hi = m.bounds[0] - 2 * geometry.CONTACT_OUT, m.bounds[1] + 2 * geometry.CONTACT_OUT
            hit = np.all(highs >= lo, axis=1) & np.all(lows <= hi, axis=1)
            near_ids = [solid_ids[k] for k in np.flatnonzero(hit) if solid_ids[k] != e["id"]]
            near = [self.meshes[i] for i in near_ids]
            vf = geometry.vertical_faces(m, near)
            g["verticalFaces"] = faces_record(vf, near_ids, e["ifcClassBase"] != "IfcFooting")
            if e["ifcClassBase"] in DOWN_FACE_CLASSES:
                g["downFaces"] = faces_record(geometry.down_faces(m, near), near_ids, True)
        # roofs with a body of their own: the faces looking up (their area when there is no layer set, A-15)
        for e in elements:
            g = e["quantities"]["geometry"]
            if e["ifcClassBase"] not in UP_FACE_CLASSES or e["id"] not in self.meshes:
                continue
            if not g.get("closed") and e["ifcClassBase"] != "IfcGeographicElement":     # terrain is often a surface
                continue
            up = geometry.up_faces(self.meshes[e["id"]])
            g["upFaces"] = {"area": r6(up["area"]), "plan": r6(up["plan"])}

    # ----- verification -----
    def verify(self, elements: list[Json], materials: list[Json], openings: list[Json]) -> None:
        f = self.f
        if not f.by_type("IfcElementQuantity"):
            self.check("no_quantities", "info", [], "No IFC quantity sets (BaseQuantities / Qto_*) in the file; "
                       "only authoring-tool property values and geometry are available.")
        mat_by_id = {m["id"]: m["name"] for m in materials}
        elem_by_id = {e["id"]: e for e in elements}
        for e in elements:
            g = e["quantities"]["geometry"]
            ent = f.by_guid(e["id"])
            has_children_geo = any(elem_by_id.get(c, {}).get("quantities", {}).get("geometry", {}).get("hasBody")
                                   for c in e["childIds"])
            if not g.get("hasBody") and not has_children_geo and (e["ifcClassBase"] != "IfcElementAssembly" or not e["childIds"]):
                self.check("no_geometry", "warning", [e["id"]], f"{e['ifcClass']} '{e.get('name', '')}' has no body geometry"
                           + (" and no parts (its parts may be in another model)." if e["ifcClassBase"] == "IfcElementAssembly" else "."))
            if g.get("normalsRepaired"):
                self.check("inconsistent_winding", "warning", [e["id"]],
                           f"Mesh had inconsistent face winding ({', '.join(g['representationTypes']) or 'unknown representation'}); "
                           f"repaired before measuring.", volumeBeforeRepair=g.get("volumeBeforeRepair"), volume=g.get("volume"))
            if g.get("hasBody") and g.get("closed") is False:
                self.check("not_watertight", "info", [e["id"]], "Mesh is not closed; geometric volume is unreliable.")
            # reported vs geometry volume (any source that names a volume)
            gv = g.get("volume")
            reported = None
            for src_name, src in list(e["quantities"]["reported"].items()) + list(e["psets"].items()):
                for k in ("NetVolume", "GrossVolume", "Volume"):
                    if isinstance(src.get(k), (int, float)) and src.get(k):
                        reported = (src_name, k, src[k])
                        break
                if reported:
                    break
            if reported and gv:
                diff = (gv - reported[2]) / reported[2]
                if abs(diff) > TOLERANCE:
                    self.check("volume_mismatch", "warning", [e["id"]],
                               f"Geometry volume {gv:.3f} m3 vs reported {reported[2]:.3f} m3 ({diff:+.1%}) "
                               f"from {reported[0]}.{reported[1]}.",
                               reported=reported[2], geometry=gv, relativeDifference=round(diff, 4), source=f"{reported[0]}.{reported[1]}")
            parent_has_mat = "materialRef" in elem_by_id.get(e.get("parentId", ""), {})
            if not parent_has_mat and e.get("parentId"):
                pe = f.by_guid(e["parentId"])
                parent_has_mat = ue.get_material(pe, should_inherit=True) is not None
            if is_any(ent, NEEDS_MATERIAL) and "materialRef" not in e and not parent_has_mat:
                self.check("no_material", "warning", [e["id"]], f"{e['ifcClass']} '{e.get('name', '')}' has no material.")
            if e["ifcClassBase"] in ("IfcBuildingElementProxy", "IfcBuiltElement"):   # IFC4.3 generic built element too
                self.check("proxy_element", "info", [e["id"]], f"Unclassified object '{e.get('name', '')}' ({e['ifcClass']}).")
            if "storeyId" not in e and self.in_building(ent):
                self.check("unassigned_storey", "info", [e["id"]], f"{e['ifcClass']} '{e.get('name', '')}' has no storey.")
            # door/window external flag vs host
            if e.get("hostId") and e["hostId"] in elem_by_id:
                def ext(x: Json) -> Any:
                    for ps, props in x["psets"].items():
                        if ps.startswith("Pset_") and ps.endswith("Common") and "IsExternal" in props:
                            return props["IsExternal"]
                    return None
                a, b = ext(e), ext(elem_by_id[e["hostId"]])
                if a is not None and b is not None and a != b:
                    self.check("flag_conflict", "info", [e["id"], e["hostId"]],
                               f"IsExternal = {a} on {e['ifcClass']} but {b} on its host.")
            # placeholder values: property value equals its own name
            for ps, props in e["psets"].items():
                bad = [k for k, v in props.items() if isinstance(v, str) and v.strip() == k.strip()]
                if bad:
                    self.check("placeholder_value", "info", [e["id"]],
                               f"Placeholder values in {ps}: {', '.join(bad[:5])}{'...' if len(bad) > 5 else ''}.",
                               pset=ps, count=len(bad))
        # materials whose names look like the same thing
        names = sorted({n for n in mat_by_id.values() if n})
        for a, b in itertools.combinations(names, 2):
            if a.lower() == b.lower() or b.lower().startswith(a.lower() + " - ") or a.lower().startswith(b.lower() + " - "):
                self.check("duplicate_material_name", "info", [], f"Materials '{a}' and '{b}' may be the same material.",
                           a=a, b=b)
        # solid overlaps: only pairs whose boxes overlap are intersected, found on a grid (`geometry.box_pairs`,
        # review E-20; the sweep along x was quadratic for many long elements). Pairs in the sweep's order (by min
        # x), so the intersections and checks come out as before. Each element keeps what it shares with others
        # (measure.py turns columns through slabs into `embedded`); larger ones are also reported as checks.
        if self.do_overlaps:
            cand = sorted((e["id"] for e in elements if e["id"] in self.meshes
                           and any(f.by_guid(e["id"]).is_a(c) for c in OVERLAP_CLASSES)),
                          key=lambda g: self.meshes[g].bounds[0][0])
            boxes = [(self.meshes[g].bounds[0].tolist(), self.meshes[g].bounds[1].tolist()) for g in cand]
            for i, j in geometry.box_pairs(boxes):
                a, b = cand[i], cand[j]
                A, B = self.meshes[a], self.meshes[b]
                if B.bounds[0][0] >= A.bounds[1][0] - 1e-4:
                    continue                     # the sweep's own test: meeting in x by less than 0.1 mm is not overlap
                vol = geometry.shared_volume(A, B)
                if not vol or vol <= OVERLAP_MIN_M3:
                    continue
                ea, eb = elem_by_id[a], elem_by_id[b]
                for x, y in ((ea, b), (eb, a)):
                    x["quantities"]["geometry"].setdefault("intersections", []).append({"elementId": y, "volume": r6(vol)})
                self.check("overlap", "warning" if vol > 0.05 else "info", [a, b],
                           f"{ea['ifcClassBase']} '{ea.get('name', '')}' and {eb['ifcClassBase']} '{eb.get('name', '')}' "
                           f"overlap by {vol:.3f} m3.", volume=r6(vol))

    GROUPED = ("inconsistent_winding", "not_watertight", "placeholder_value", "unassigned_storey", "proxy_element")

    def group_checks(self, elements: list[Json]) -> None:
        """Collapse per-element informational checks into one check per (code, class).
        Per-element detail stays on the element itself (geometry.normalsRepaired, watertight...)."""
        cls = {e["id"]: e["ifcClassBase"] for e in elements}
        keep: list[Json]
        groups: dict[tuple[str, str, str], list[Json]]
        keep, groups = [], {}
        for c in self.checks:
            if c["code"] in self.GROUPED and len(c["elementIds"]) == 1:
                extra = c.get("data", {}).get("pset", "")
                klass = "" if c["code"] == "placeholder_value" else cls.get(c["elementIds"][0], "?")
                groups.setdefault((c["code"], klass, extra), []).append(c)
            else:
                keep.append(c)
        for (code, klass, extra), cs in groups.items():
            ids = [c["elementIds"][0] for c in cs]
            label = {"inconsistent_winding": "had inconsistent face winding (repaired before measuring)",
                     "not_watertight": "are not watertight (geometric volume unreliable)",
                     "placeholder_value": f"carry placeholder values in {extra}",
                     "unassigned_storey": "have no storey",
                     "proxy_element": "are unclassified proxies"}[code]
            keep.append(dict(id="", code=code, severity=cs[0]["severity"], elementIds=ids,
                             message=f"{len(ids)} {klass + ' ' if klass else ''}element(s) {label}.",
                             data={"ifcClass": klass or "any", "count": len(ids)}))
        for i, c in enumerate(keep, 1):
            c["id"] = f"chk-{i:04d}"
        self.checks = keep

    def export_glb(self, out_path: str) -> None:
        from trimesh.exchange.gltf import export_glb

        scene = trimesh.Scene()
        for guid, m in self.meshes.items():
            scene.add_geometry(m, node_name=guid, geom_name=guid)
        with open(out_path, "wb") as output:
            output.write(export_glb(scene))


class IfcFileError(ValueError):
    """A file that is not a whole IFC model (review A-32): `code` is not_ifc, truncated_file or no_project, and the
    message says where (the worker reports the code; the app explains it). `too_complex` (review B-22): a model whose
    geometry needs more memory than the worker's `BOQLET_PARSE_MEMORY_MB`."""

    def __init__(self, code: str, message: str, details: dict[str, Any] | None = None):
        super().__init__(message)
        self.code = code
        self.details = details          # what the message says, as values (a line, a byte: BUG-020)


def check_ifc_file(path: str) -> None:
    """Refuse, before parsing, a file that is not STEP, that stops before its END-ISO-10303-21; (a cut-short upload
    or export: S13), or (after opening, in Parser) one without an IfcProject. An .ifczip is left to ifcopenshell,
    which opens it by itself (the worker unpacks one first, so its .ifc is checked there)."""
    import zipfile
    if zipfile.is_zipfile(path):
        return
    with open(path, "rb") as fh:
        head = fh.read(4096)
        if not head.lstrip(b"\xef\xbb\xbf \t\r\n").startswith(b"ISO-10303-21;"):
            raise IfcFileError("not_ifc", "The file is not an IFC (STEP) file: it does not start with ISO-10303-21;")
        size = os.path.getsize(path)
        fh.seek(max(0, size - 4096))
        if b"END-ISO-10303-21;" in fh.read():
            return
        fh.seek(0)
        lines = 1 + sum(chunk.count(b"\n") for chunk in iter(lambda: fh.read(1 << 20), b""))
    raise IfcFileError("truncated_file", f"The file stops at line {lines:,} (byte {size:,}) without its closing "
                                         f"END-ISO-10303-21;: it was cut short. Export or upload it again.",
                       {"line": lines, "byte": size})


# Bytes no STEP file holds as text, whatever its encoding (ASCII, UTF-8, Latin-1): a control character other than
# tab and the line ends, or a run of the bytes UTF-8 never uses (one of those alone can be a Latin-1 letter).
NOT_TEXT = re.compile(rb"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]|[\xc0\xc1\xf5-\xff]{4,}")


def damage_spots(path: str) -> Iterator[tuple[int, int]]:
    """Every run of bytes that are not text in a file: its line (from 1) and its byte offset (from 0), in order."""
    lines, offset = 1, 0
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            seen = 0
            for m in NOT_TEXT.finditer(chunk):
                lines += chunk.count(b"\n", seen, m.start())
                seen = m.start()
                yield lines, offset + m.start()
            lines += chunk.count(b"\n", seen)
            offset += len(chunk)


def damaged_at(path: str) -> tuple[int, int] | None:
    """Where a file that could not be parsed is damaged (BUG-062): the line and byte (both from 1) of its first
    bytes that are not text, None when it has none. A file that parses is not refused for a stray byte in a name;
    it is when the byte cost it an entity (`dropped_at`)."""
    for line, offset in damage_spots(path):
        return line, offset + 1
    return None


STATEMENT_START = re.compile(rb";\s*#(\d+)\s*=")
STEP_STRING = re.compile(rb"'(?:[^']|'')*(?:'|\Z)")
DATA_SECTION = re.compile(rb"\bDATA\s*;")
STATEMENT_WINDOW = 1 << 20      # how far back a statement's start is looked for
DAMAGE_SPOTS_MAX = 1000         # spots looked up in a file that parsed; more than that is not one stray byte


def statement_id(path: str, offset: int) -> int | None:
    """The instance name (the 12 of `#12 = IFCWALL(...)`) of the statement the byte at `offset` is in, None when
    it can't be read: the damage took the name itself, or the statement starts further back than the window."""
    with open(path, "rb") as fh:
        start = max(0, offset - STATEMENT_WINDOW)
        fh.seek(start)
        before = fh.read(offset - start)
    starts = list(STATEMENT_START.finditer(before))
    found = starts[-1] if starts else None
    if found is None or b";" in STEP_STRING.sub(b"", before[found.end():]):
        return None                 # no statement starts before the byte, or the last one that does ended before it
    return int(found.group(1))


def dropped_at(path: str, f: Any) -> tuple[int, int] | None:
    """Where a file that was read lost an entity to damage (BUG-121): the line and byte (both from 1) of the first
    bytes that are not text whose statement is not in the model. IfcOpenShell leaves out a statement it cannot
    read when nothing references it (a relationship, a property set's link, an element nobody points at), without
    a word; the model then lacks it. Bytes inside a statement that was still read (a name) are let through, as
    are the header's. None for an archive (the worker unpacks one first)."""
    import zipfile
    if zipfile.is_zipfile(path):
        return None
    with open(path, "rb") as fh:
        data = DATA_SECTION.search(fh.read(1 << 20))
    data_from = data.end() if data else 0
    for n, (line, offset) in enumerate(damage_spots(path)):
        if n >= DAMAGE_SPOTS_MAX:
            return line, offset + 1
        if offset < data_from:
            continue
        name = statement_id(path, offset)
        try:
            if name is None:
                return line, offset + 1
            f.by_id(name)
        except RuntimeError:
            return line, offset + 1
    return None


INSTANCE_NAME = re.compile(rb"#(\d+)\s*=")
# A STEP string, a comment, or the start of an instance (`#12 = IFCWALL`): read in this order, a `#12 =` that is
# text inside a string or a comment is not taken for an instance.
STEP_TOKEN = re.compile(rb"'[^']*'|/\*.*?\*/|#(\d+)\s*=\s*([A-Za-z0-9_]*)", re.S)
INSTANCE_CHUNK = 1 << 24
LEFT_OUT_NAMED = 5              # the instances a failure's message names; the rest are counted


def file_instance_names(path: str, start: int = 0) -> tuple[Any, Any]:
    """Every instance name a file's text gives (`#12 =`), from byte `start`: the names as a sorted array without
    repeats, and those written more than once. A plain scan in pieces that end at a `;`: it also takes a `#12 =`
    written inside a string, which `left_out` sorts out for the few names that matter."""
    parts: list[Any] = [np.empty(0, dtype=np.int64)]
    carry = b""
    with open(path, "rb") as fh:
        fh.seek(start)
        while True:
            chunk = fh.read(INSTANCE_CHUNK)
            piece = carry + chunk
            cut = piece.rfind(b";") + 1 if chunk else len(piece)
            found = INSTANCE_NAME.findall(piece, 0, cut)
            if found:
                try:
                    parts.append(np.array(found, dtype=np.bytes_).astype(np.int64))
                except (ValueError, OverflowError):         # a name no reader holds: kept as one that is too large
                    parts.append(np.array([min(int(x), 1 << 62) for x in found], dtype=np.int64))
            if not chunk:
                break
            carry = piece[cut:]
    names, counts = np.unique(np.concatenate(parts), return_counts=True)
    return names, names[counts > 1]


def line_of(path: str, offset: int) -> int:
    """The line (from 1) of the byte at `offset` (from 0)."""
    line, left = 1, offset
    with open(path, "rb") as fh:
        while left > 0 and (chunk := fh.read(min(left, 1 << 20))):
            line += chunk.count(b"\n")
            left -= len(chunk)
    return line


def left_out(path: str, f: Any) -> tuple[int, list[tuple[int, str, int, int, bool]]] | None:
    """The lines of a file that are not in the model read from it (BUG-131): how many, and the first few as
    (instance name, class as written, line, byte (both from 1), whether the name was already used), in the file's
    order. None when the model holds them all, and for an archive (the worker unpacks one first).

    IfcOpenShell leaves a statement out, with only a line in its log, when it cannot make an instance of it and
    nothing references it (a class the file's schema does not have); it stops reading at one whose brackets do not
    close; and of two statements with one name it keeps one. The model then opens without what those lines
    describe. The file's names are compared with the model's on every parse (one scan of the text); only when a
    name is missing or written twice is the text read token by token, so that a `#12 =` inside a string or a
    comment is not counted as a line."""
    import mmap
    import zipfile
    if zipfile.is_zipfile(path):
        return None
    with open(path, "rb") as fh:
        data = DATA_SECTION.search(fh.read(1 << 20))
    data_from = data.end() if data else 0
    names, repeated = file_instance_names(path, data_from)
    missing = set(np.setdiff1d(names, np.array(f.entity_names(), dtype=np.int64)).tolist())
    twice = set(repeated.tolist()) - missing
    if not missing and not twice:
        return None
    seen: set[int] = set()
    lost: list[tuple[int, str, int, bool]] = []
    with open(path, "rb") as fh, mmap.mmap(fh.fileno(), 0, access=mmap.ACCESS_READ) as text:
        for m in STEP_TOKEN.finditer(text, data_from):
            if m.group(1) is None or len(m.group(1)) > 18:
                continue
            name = int(m.group(1))
            if name in missing:
                lost.append((name, m.group(2).decode("ascii", "replace"), m.start(), False))
            elif name in twice:
                if name in seen:
                    lost.append((name, m.group(2).decode("ascii", "replace"), m.start(), True))
                seen.add(name)
    if not lost:
        return None
    return len(lost), [(name, cls, line_of(path, offset), offset + 1, again)
                       for name, cls, offset, again in lost[:LEFT_OUT_NAMED]]


def check_whole(path: str, f: Any) -> None:
    """Refuse a file that opened without everything its text holds (rule 5: nothing is silently dropped): an entity
    lost to a damaged line (BUG-121), or a line left out for any other reason (BUG-131). D317, D323: such a model
    fails as `corrupt_file`, naming the lines; it is not measured without them."""
    if (damaged := dropped_at(path, f)):
        line, byte = damaged
        raise IfcFileError("corrupt_file", f"The file is damaged at line {line:,} (byte {byte:,}): the line holds bytes that "
                                           f"are not text and could not be read, so what it describes would be missing "
                                           f"from the model. Export it again.", {"line": line, "byte": byte})
    if (out := left_out(path, f)):
        count, named = out
        name, cls, line, byte, _ = named[0]
        listed = ", ".join(f"#{n} {c or '?'} (line {ln:,}{', a name already used' if again else ''})"
                           for n, c, ln, _, again in named)
        more = f" and {count - len(named):,} more" if count > len(named) else ""
        raise IfcFileError("corrupt_file", f"The file could not be read whole: {count:,} of its lines "
                                           f"{'is' if count == 1 else 'are'} not in the model that was read from it "
                                           f"({listed}{more}), so what they describe would be missing. The first is at "
                                           f"line {line:,} (byte {byte:,}). Export it again.",
                           {"line": line, "byte": byte, "leftOut": count, "entity": name, "entityType": cls})


def parse_file(path: str, overlaps: bool = True, progress: Progress | None = None) -> tuple[Json, Parser]:
    """Parse one IFC file. Returns (ParsedModel dict, Parser) - keep the parser to export geometry.

    The ParsedModel is returned as its JSON reads back (review A-31, DEC-06): the worker stores parsed.json and runs
    read it, so the CLI and every in-process caller measure exactly what the product measures (a value JSON would
    turn into something else can no longer make the two paths differ)."""
    if progress:
        progress("read", 15, "Reading IFC")
    check_ifc_file(path)
    p = Parser(path, overlaps=overlaps)
    if not p.f.by_type("IfcProject"):
        raise IfcFileError("no_project", "The file has no IfcProject: it is not a whole model (a fragment or a library).")
    return json.loads(json.dumps(p.parse(progress))), p


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("ifc")
    ap.add_argument("out_dir")
    ap.add_argument("--schema", help="validate output against this JSON Schema")
    ap.add_argument("--no-overlaps", action="store_true", help="skip pairwise solid-overlap checks")
    args = ap.parse_args(argv)
    os.makedirs(args.out_dir, exist_ok=True)
    p = Parser(args.ifc, overlaps=not args.no_overlaps)
    doc = p.parse()
    out_json = os.path.join(args.out_dir, "parsed.json")
    with open(out_json, "w", encoding="utf-8") as fh:
        json.dump(doc, fh, indent=1)
    p.export_glb(os.path.join(args.out_dir, "geometry.glb"))
    geometry.save_meshes(p.meshes, os.path.join(args.out_dir, "meshes.npz"))
    if args.schema:
        import jsonschema
        jsonschema.validate(doc, json.load(open(args.schema, encoding="utf-8")))
        print("schema: valid")
    s = doc["stats"]
    print(f"parsed {s['elementCount']} elements, {s['openingCount']} openings, {s['spaceCount']} spaces "
          f"in {doc['header']['parse']['durationMs']} ms; {len(doc['verification']['checks'])} checks -> {out_json}")


if __name__ == "__main__":
    sys.exit(main())  # type: ignore[func-returns-value]  # main returns nothing: exit status 0
