"""
hand_outlines.py - plan areas of chosen elements straight from their STEP profiles (review E-06, G-029).

For each element id given, the Body's IfcExtrudedAreaSolid (through any boolean clipping) is read as the model writes
it: the profile's points (IfcRectangleProfileDef, or IfcArbitraryClosedProfileDef with an IfcPolyline or
IfcIndexedPolyCurve), placed by the solid's Position and the element's ObjectPlacement chain, in metres by the file's
length unit. A Body written as an IfcPolygonalFaceSet or IfcTriangulatedFaceSet (Revit's walls) is read from its
points: the plan convex hull of its placed coordinates (exact for a straight wall, G-104). Prints each element's plan
area (shoelace) and the union of all of them; with --filled also the outline they enclose (the union's holes filled,
gaps up to 1 cm between touching walls closed): walls' outer outline. Nothing from engine/ifc_boq and no geometry
kernel: the independent "hand" side of the building floor-area check in docs/architecture/engine.md.

Usage (from the repository root):

  engine/.venv/Scripts/python.exe -I tests/regression/tools/hand_outlines.py tests/regression/_samples/S07-revit-arc-ifc4.ifc 3442 43794
  engine/.venv/Scripts/python.exe -I tests/regression/tools/hand_outlines.py --filled tests/regression/_samples/S07-revit-arc-ifc4.ifc 3665 19028
"""
from __future__ import annotations

import sys

import ifcopenshell
import numpy as np
from shapely.geometry import MultiPoint, Polygon
from shapely.ops import unary_union


def length_scale(f: ifcopenshell.file) -> float:
    prefix = {"MILLI": 1e-3, "CENTI": 1e-2, "DECI": 1e-1, None: 1.0}
    for u in f.by_type("IfcSIUnit"):
        if u.UnitType == "LENGTHUNIT":
            return prefix[u.Prefix]
    return 1.0


def frame(p, s: float) -> np.ndarray:
    """A 4x4 matrix for an IfcAxis2Placement3D / 2D (None: identity)."""
    m = np.eye(4)
    if p is None:
        return m
    if p.is_a("IfcAxis2Placement3D"):
        z = np.array(p.Axis.DirectionRatios if p.Axis else (0, 0, 1), float)
        x = np.array(p.RefDirection.DirectionRatios if p.RefDirection else (1, 0, 0), float)
        z /= np.linalg.norm(z)
        x = x - z * (x @ z)
        x /= np.linalg.norm(x)
        m[:3, 0], m[:3, 1], m[:3, 2] = x, np.cross(z, x), z
        m[:3, 3] = np.array(p.Location.Coordinates, float) * s
    else:
        x = np.array(p.RefDirection.DirectionRatios if p.RefDirection else (1, 0), float)
        x /= np.linalg.norm(x)
        m[:2, 0], m[:2, 1] = x, (-x[1], x[0])
        m[:2, 3] = np.array(p.Location.Coordinates, float) * s
    return m


def placement(lp, s: float) -> np.ndarray:
    m = np.eye(4)
    while lp is not None:
        m = frame(lp.RelativePlacement, s) @ m
        lp = lp.PlacementRelTo
    return m


def plan(e, s: float) -> list[Polygon]:
    out = []
    for rep in e.Representation.Representations:
        if rep.RepresentationIdentifier != "Body":
            continue
        for item in rep.Items:
            while item.is_a("IfcBooleanResult"):
                item = item.FirstOperand
            if item.is_a("IfcPolygonalFaceSet") or item.is_a("IfcTriangulatedFaceSet"):
                at = placement(e.ObjectPlacement, s)
                pts = np.array(item.Coordinates.CoordList, float) * s
                placed = (at @ np.c_[pts, np.ones(len(pts))].T).T
                out.append(MultiPoint([tuple(p) for p in placed[:, :2]]).convex_hull)
                continue
            if not item.is_a("IfcExtrudedAreaSolid"):
                raise SystemExit(f"#{e.id()}: a {item.is_a()} body, not an extrusion: not hand-readable")
            prof, at = item.SweptArea, placement(e.ObjectPlacement, s) @ frame(item.Position, s)
            if prof.is_a("IfcRectangleProfileDef"):
                hx, hy = prof.XDim / 2, prof.YDim / 2
                pts = [(-hx, -hy), (hx, -hy), (hx, hy), (-hx, hy)]
                at = at @ frame(prof.Position, s)
            elif prof.OuterCurve.is_a("IfcIndexedPolyCurve"):
                pts = [tuple(p) for p in prof.OuterCurve.Points.CoordList]
            elif prof.OuterCurve.is_a("IfcPolyline"):
                pts = [tuple(p.Coordinates) for p in prof.OuterCurve.Points]
            else:
                raise SystemExit(f"#{e.id()}: a {prof.OuterCurve.is_a()} profile: not hand-readable")
            out.append(Polygon([(at @ np.array([x * s, y * s, 0.0, 1.0]))[:2] for x, y in pts]).buffer(0))
    return out


def main(argv: list[str]) -> int:
    if len(argv) < 2:
        print(__doc__)
        return 2
    filled = argv[0] == "--filled"
    if filled:
        argv = argv[1:]
    f = ifcopenshell.open(argv[0])
    s = length_scale(f)
    shapes = []
    for i in map(int, argv[1:]):
        e = f.by_id(i)
        polys = plan(e, s)
        shapes += polys
        print(f"#{i:<7d} {(e.Name or '')[:50]:50s} {sum(p.area for p in polys):10.4f} m2")
    print(f"union    {'':50s} {unary_union(shapes).area:10.4f} m2")
    if filled:
        gap = 0.005                                   # m: half of the largest gap closed between touching walls
        u = unary_union([p.buffer(gap, join_style="mitre") for p in shapes])
        inner = unary_union([Polygon(g.exterior) for g in getattr(u, "geoms", [u])]).buffer(-gap, join_style="mitre")
        print(f"enclosed {'':50s} {inner.area:10.4f} m2")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
