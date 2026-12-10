"""
geometry.py - mesh measurements shared by parse.py (within one file) and federation.py (across files).

Core engine: meshes in, numbers out. No IFC, no decisions (which number to trust is measure.py's).

  room_surfaces    a room solid's floor / ceiling / wall areas, perimeter, height
  element_sides    a planar element's face area on each side of its thin axis
  vertical_faces   a footing's faces standing up, and the part of them against another solid
  side_contacts    where a room's surface lies on a side of a planar element (m2 per room and side)
  embedded_faces   the area a column or beam embedded in a planar element takes on each face it reaches (D-42b)
  shared_volume    solid volume two closed meshes have in common (columns through slabs, duplicates)

Mesh sidecar: every mesh the parser built (elements, openings, spaces), in world coordinates and
float64, saved beside the ParsedModel (`meshes.npz`, save_meshes / load_meshes). The ParsedModel
carries measurements, not meshes; work that needs two models' meshes together (room contacts and
solid overlaps across a federation) reads the sidecar. Without it that work is skipped and logged.
"""
from __future__ import annotations

from collections import defaultdict
from collections.abc import Sequence
from functools import cache
from pathlib import Path
from typing import Any

import numpy as np
import numpy.typing as npt
import shapely
import trimesh
from shapely.ops import polygonize, unary_union

CONTACT_TOL = 0.1    # m: a room surface this close to an element face, and facing it, lies on it
SHARED_MIN = 1e-3    # m3: solids sharing less than this only touch
VERTICAL_NZ = 0.1    # a face whose normal has |z| below this stands up (footing sides and ends)
UP_NZ = 0.05         # a face whose normal has z above this looks up (a roof's top, also when pitched)
CONTACT_OUT = 0.02   # m: a vertical face is in contact where a point this far outside it is in another solid
VERTICAL_CELL = 0.2  # m: spacing of the sample points on a vertical face (contact test)
VERTICAL_K = 40      # at most 40 x 40 sample triangles per mesh triangle
# the classes of the solids a footing's, column's or beam's face can lie against (any material: the parser does
# not resolve materials); parse.py within one file, federation.py across models (E-03)
CONTACT_CLASSES = ("IfcFooting", "IfcWall", "IfcSlab", "IfcColumn", "IfcPile", "IfcBeam")

# Review E-42b: array and record shapes for the annotations (numpy's own dtype-generic ndarray)
Array = npt.NDArray[Any]                    # a numpy array (dtype left open: float coordinates, int faces, bool masks)
Axes = Sequence[Sequence[float]] | Array    # an oriented box's three axes: JSON lists (ParsedModel) or an array
Point2 = tuple[float, float]
RoomIndex = tuple[trimesh.Trimesh, Array, Array, Array, Array]   # room_index: mesh, centres, normals, min, max


def clip_area(poly: list[Point2], ur: Point2, vr: Point2) -> float:
    """Area of a 2D polygon inside the rectangle ur x vr (Sutherland-Hodgman clipping)."""
    def clip(pts: list[Point2], axis: int, val: float, keep_ge: bool) -> list[Point2]:
        out: list[Point2] = []
        for i in range(len(pts)):
            p, q = pts[i], pts[(i + 1) % len(pts)]
            pin = p[axis] >= val if keep_ge else p[axis] <= val
            qin = q[axis] >= val if keep_ge else q[axis] <= val
            if pin:
                out.append(p)
            if pin != qin:
                t = (val - p[axis]) / (q[axis] - p[axis])
                out.append((p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])))
        return out
    pts = poly
    for axis, val, ge in ((0, ur[0], True), (0, ur[1], False), (1, vr[0], True), (1, vr[1], False)):
        pts = clip(pts, axis, val, ge)
        if len(pts) < 3:
            return 0.0
    return abs(sum(pts[i][0] * pts[i - 1][1] - pts[i - 1][0] * pts[i][1] for i in range(len(pts)))) / 2


def room_surfaces(m: trimesh.Trimesh) -> dict[str, float]:
    """Floor (facing down), ceiling (facing up) and wall (vertical) area of a room solid, the floor
    outline length and the height."""
    nz, area = m.face_normals[:, 2], m.area_faces
    floor, ceil, wall = nz < -0.9, nz > 0.9, np.abs(nz) < 0.1
    perimeter = 0.0
    if floor.any():                     # edges used by one floor triangle only: the outline
        fe = np.sort(m.faces[floor][:, [0, 1, 1, 2, 2, 0]].reshape(-1, 2), axis=1)
        uniq, counts = np.unique(fe, axis=0, return_counts=True)
        b = uniq[counts == 1]
        perimeter = float(np.linalg.norm(m.vertices[b[:, 0]] - m.vertices[b[:, 1]], axis=1).sum())
    return {"floorArea": float(area[floor].sum()), "ceilingArea": float(area[ceil].sum()),
            "wallArea": float(area[wall].sum()), "perimeter": perimeter,
            "height": float(np.ptp(m.vertices[:, 2]))}


def thin_axis(obb_axes: Axes) -> Array:
    """The oriented box's thin axis with a stable sign: up for slabs, else the first clear
    horizontal component positive."""
    n = np.array(obb_axes[2], dtype=float)
    k = 2 if abs(n[2]) > 0.5 else (0 if abs(n[0]) > 1e-6 else 1)
    return n if n[k] > 0 else -n


def element_sides(m: trimesh.Trimesh, obb_axes: Axes) -> dict[str, Any]:
    """{axis, a, b}: area of the mesh faces facing along (a) and against (b) the thin axis."""
    n = thin_axis(obb_axes)
    dots = m.face_normals @ n
    return {"axis": [float(v) for v in n], "a": float(m.area_faces[dots > 0.9].sum()),
            "b": float(m.area_faces[dots < -0.9].sum())}


def opening_faces(host: trimesh.Trimesh, opening: trimesh.Trimesh, axis: npt.ArrayLike) -> list[str]:
    """Review D-42: the host's faces an opening reaches along the host's thin axis: "a" (the side the axis points to),
    "b", both (a through opening), or none (a void inside the body). An opening body usually reaches past the faces;
    one that stops short of a face by more than 5 % of the thickness (at least 5 mm) does not cut it. A body that
    doesn't overlap the host's thickness at all counts as cutting both (nothing to tell)."""
    n = np.asarray(axis, dtype=float)
    hp, op = host.vertices @ n, opening.vertices @ n
    lo, hi = float(hp.min()), float(hp.max())
    tol = max(0.005, 0.05 * (hi - lo))
    if float(op.min()) >= hi - tol or float(op.max()) <= lo + tol:
        # the body doesn't overlap the host's thickness (an exporter placing it beside the wall): which faces it cuts
        # can't be told, so it counts as cutting both, as before D-42 (S07's timber-clad wall)
        return ["a", "b"]
    return [side for side, reaches in (("a", float(op.max()) >= hi - tol), ("b", float(op.min()) <= lo + tol)) if reaches]


EMBED_MIN = 1e-3     # m: a body reaching less than this into a planar element only touches it
EMBED_AREA_MIN = 1e-4  # m2: less on a face is no part of it


def plane_frame(n: npt.ArrayLike) -> tuple[Array, Array]:
    """Two unit axes (u, v) across a plane with normal n: u horizontal unless the plane is (nearly) level."""
    n = np.asarray(n, dtype=float)
    ref = np.array([0.0, 0.0, 1.0]) if abs(n[2]) < 0.9 else np.array([1.0, 0.0, 0.0])
    u = np.cross(ref, n)
    u /= np.linalg.norm(u)
    return u, np.cross(n, u)


def flat(tris: Array, u: Array, v: Array) -> shapely.Geometry:
    """The region a set of triangles covers, projected on (u, v): a shapely geometry (empty when none)."""
    if len(tris) == 0:
        return shapely.Polygon()
    uv = np.stack([tris @ u, tris @ v], axis=-1)
    ring = np.concatenate([uv, uv[:, :1]], axis=1)
    twice = np.abs((uv[:, 1, 0] - uv[:, 0, 0]) * (uv[:, 2, 1] - uv[:, 0, 1]) - (uv[:, 2, 0] - uv[:, 0, 0]) * (uv[:, 1, 1] - uv[:, 0, 1]))
    ring = ring[twice > 1e-12]                                       # edge-on triangles cover nothing
    if len(ring) == 0:
        return shapely.Polygon()
    return shapely.union_all(shapely.polygons(ring))


def section(m: trimesh.Trimesh, n: npt.ArrayLike, d: float, u: Array, v: Array) -> shapely.Geometry:
    """The region of the plane n . x = d inside the solid m, on (u, v): the plane's cut through the mesh,
    its loops closed into faces, each face kept when a point of it lies inside the solid (holes drop out)."""
    n = np.asarray(n, dtype=float)
    seg = trimesh.intersections.mesh_plane(m, plane_normal=n, plane_origin=n * d)
    if len(seg) == 0:
        return shapely.Polygon()
    uv = np.round(np.stack([seg @ u, seg @ v], axis=-1), 7)          # neighbouring triangles' cuts meet exactly
    faces = [f for f in polygonize(unary_union(shapely.multilinestrings(uv))) if f.area > 1e-12]
    if not faces:
        return shapely.Polygon()
    probe = np.array([[p.x, p.y] for p in (f.representative_point() for f in faces)])
    pts = n * d + np.outer(probe[:, 0], u) + np.outer(probe[:, 1], v)
    inside = points_inside(m, pts)
    return shapely.union_all([f for f, k in zip(faces, inside) if k])


def embedded_faces(host: trimesh.Trimesh, other: trimesh.Trimesh, axis: npt.ArrayLike,
                   rooms: dict[str, RoomIndex] | None = None) -> list[dict[str, Any]]:
    """Review D-42b: [{side, area, spaces}] the area another body (a column or beam embedded in a wall) takes on each
    face of a planar host it reaches. As opening_faces: the faces its body reaches along the host's thin axis (to within
    5 % of the thickness, at least 5 mm); on each, its section on a plane just inside that face (where it meets the
    face) intersected with the host's own faces there, so a body the host's mesh is already cut around takes nothing.
    `spaces` [{spaceId, area}]: the part of that area each room surface lying on the face covers (a room solid drawn
    through the column). Empty when it reaches no face or does not enter the host. Raises on a failed geometry step:
    the caller keeps the face whole."""
    n = np.asarray(axis, dtype=float)
    hp, op = host.vertices @ n, other.vertices @ n
    lo, hi = float(hp.min()), float(hp.max())
    omin, omax = float(op.min()), float(op.max())
    if omax <= lo + EMBED_MIN or omin >= hi - EMBED_MIN:
        return []
    tol = max(0.005, 0.05 * (hi - lo))
    u, v = plane_frame(n)
    dots, depth = host.face_normals @ n, host.triangles_center @ n
    out: list[dict[str, Any]] = []
    for side, reach, band, plane, sign in (("a", omax >= hi - tol, (hi - tol, hi), hi, 1.0),
                                            ("b", omin <= lo + tol, (lo, lo + tol), lo, -1.0)):
        if not reach:
            continue
        d = (max(omin, band[0]) + min(omax, band[1])) / 2
        sec = section(other, n, d, u, v)
        if sec.is_empty:
            continue
        sel = (dots * sign > 0.9) & (np.abs(depth - plane) <= tol)
        cut = sec.intersection(flat(host.triangles[sel], u, v))
        area = float(cut.area)
        if area <= EMBED_AREA_MIN:
            continue
        rec: dict[str, Any] = {"side": side, "area": area}
        spaces: list[dict[str, Any]] = []
        lo3, hi3 = host.vertices.min(0) - CONTACT_TOL, host.vertices.max(0) + CONTACT_TOL
        for sid, (rm, cen, nrm, rlo, rhi) in (rooms or {}).items():
            if np.any(rhi < lo3) or np.any(rlo > hi3):
                continue
            rd, rc = nrm @ n, cen @ n
            mask = (rd * sign < -0.9) & (np.abs(rc - plane) < CONTACT_TOL)     # facing back towards the face, on it
            if mask.any():
                x = float(flat(rm.triangles[mask], u, v).intersection(cut).area)
                if x > EMBED_AREA_MIN:
                    spaces.append({"spaceId": sid, "area": x})
        if spaces:
            rec["spaces"] = spaces
        out.append(rec)
    return out


def polygon_area(pts: npt.ArrayLike) -> tuple[float, Array]:
    """(area, unit normal) of a planar 3D polygon (Newell's method; the points in order, not repeating the first)."""
    p = np.asarray(pts, dtype=float)
    p = p - p.mean(0)
    s = np.cross(p, np.roll(p, -1, axis=0)).sum(0) / 2
    a = float(np.linalg.norm(s))
    return a, (s / a if a > 0 else s)


def _lattice(tris: Array, cell: float) -> tuple[Array, Array, Array]:
    """Centres, normals and areas of an equal-area subdivision of each triangle into k x k parts
    (k from its longest edge / cell, at most VERTICAL_K): a fixed, deterministic sample of a surface."""
    pts: list[Array] = []
    nrm: list[Array] = []
    area: list[Array] = []
    for t in tris:
        u, v = t[1] - t[0], t[2] - t[0]
        n = np.cross(u, v)
        a = float(np.linalg.norm(n)) / 2
        if a <= 0:
            continue
        e = max(np.linalg.norm(u), np.linalg.norm(v), np.linalg.norm(t[2] - t[1]))
        bary = _bary(int(min(VERTICAL_K, max(1, np.ceil(e / cell)))))
        pts.append(t[0] + np.outer(bary[:, 0], u) + np.outer(bary[:, 1], v))
        nrm.append(np.repeat([n / (2 * a)], len(bary), axis=0))
        area.append(np.full(len(bary), a / len(bary)))
    if not pts:
        return np.zeros((0, 3)), np.zeros((0, 3)), np.zeros(0)
    return np.vstack(pts), np.vstack(nrm), np.concatenate(area)


@cache
def _bary(k: int) -> Array:
    """Barycentric (along u, along v) centres of the k x k sub-triangles of a triangle: the upright
    one of each row i, column j, and the inverted one beside it where there is one."""
    out = []
    for i in range(k):
        for j in range(k - i):
            out.append(((i + 1 / 3) / k, (j + 1 / 3) / k))
            if i + j < k - 1:
                out.append(((i + 2 / 3) / k, (j + 2 / 3) / k))
    return np.array(out)


def vertical_faces(m: trimesh.Trimesh, others: list[trimesh.Trimesh]) -> dict[str, Any]:
    """{area, contact}: area of the faces standing up (|normal z| < VERTICAL_NZ: a footing's sides and
    ends, a column's sides, a beam's sides and ends), and the part of it against or inside another closed
    solid of `others` (a point CONTACT_OUT outside the face lies in it: the next footing, a wall, a slab
    edge). Formwork goes on the rest."""
    return _faces_against(m, np.abs(m.face_normals[:, 2]) < VERTICAL_NZ, others)


def down_faces(m: trimesh.Trimesh, others: list[trimesh.Trimesh]) -> dict[str, Any]:
    """{area, contact}: area of the faces looking down (normal z at or below -VERTICAL_NZ: a beam's
    soffit, also when sloped) and the part of it on another solid (a beam's ends sitting on columns or
    walls). Formwork to a beam's soffit is the rest (review D-02)."""
    return _faces_against(m, m.face_normals[:, 2] <= -VERTICAL_NZ, others)


def _faces_against(m: trimesh.Trimesh, sel: Array, others: list[trimesh.Trimesh]) -> dict[str, Any]:
    """{area, contact, by} of the faces `sel`: their area, the part where a point CONTACT_OUT outside
    them lies in one of `others`, and that part per solid of `others` (`by[i]`, a point counted for the
    first solid it lies in)."""
    area = float(m.area_faces[sel].sum())
    if area <= 0 or not others:
        return {"area": area, "contact": 0.0, "by": [0.0] * len(others)}
    pts, nrm, part = _lattice(m.triangles[sel], VERTICAL_CELL)
    probe = pts + nrm * CONTACT_OUT
    inside = np.zeros(len(probe), dtype=bool)
    by = []
    for o in others:
        lo, hi = o.bounds
        near = ~inside & np.all(probe >= lo, axis=1) & np.all(probe <= hi, axis=1)
        hit = np.zeros(len(probe), dtype=bool)
        if near.any():
            hit[near] = points_inside(o, probe[near])
        inside |= hit
        by.append(float(part[hit].sum()))
    return {"area": area, "contact": min(area, float(part[inside].sum())), "by": by}


def up_faces(m: trimesh.Trimesh) -> dict[str, float]:
    """{area, plan}: the true area of the faces looking up (normal z > UP_NZ, a roof's weathering
    surface, pitched or flat) and their plan projection (A-15: a roof with its own body and no layer set)."""
    sel = m.face_normals[:, 2] > UP_NZ
    area = float(m.area_faces[sel].sum())
    plan = float((m.area_faces[sel] * m.face_normals[sel, 2]).sum())
    return {"area": area, "plan": plan}


def points_inside(m: trimesh.Trimesh, pts: Array, chunk: int = 2_000_000) -> Array:
    """Which points lie inside a closed mesh: the winding number (the solid angle its triangles
    subtend at the point, Van Oosterom & Strackee) is about 4 pi inside and 0 outside. Plain numpy,
    no spatial index; points x triangles in chunks."""
    tris = m.triangles
    out = np.zeros(len(pts), dtype=bool)
    step = max(1, chunk // max(1, len(tris)))
    for s in range(0, len(pts), step):
        p = pts[s:s + step]
        a, b, c = (tris[None, :, i, :] - p[:, None, :] for i in range(3))
        la, lb, lc = (np.linalg.norm(x, axis=2) for x in (a, b, c))
        det = np.einsum("ijk,ijk->ij", a, np.cross(b, c))
        div = (la * lb * lc + np.einsum("ijk,ijk->ij", a, b) * lc + np.einsum("ijk,ijk->ij", a, c) * lb
               + np.einsum("ijk,ijk->ij", b, c) * la)
        out[s:s + step] = np.abs(2 * np.arctan2(det, div).sum(axis=1)) > 2 * np.pi
    return out


def room_index(m: trimesh.Trimesh) -> RoomIndex:
    """What side_contacts needs of a room solid."""
    return (m, m.triangles_center, m.face_normals, m.vertices.min(0), m.vertices.max(0))


def side_contacts(m: trimesh.Trimesh, axis: npt.ArrayLike, obb_axes: Axes, rooms: dict[str, RoomIndex]) -> list[dict[str, Any]]:
    """[{spaceId, side, area}]: the area of each room surface lying on side a or b of a planar
    element (facing it, within CONTACT_TOL), clipped to the element's extent along its face."""
    n = np.asarray(axis, dtype=float)
    proj = m.vertices @ n
    da, db = proj.max(), proj.min()
    u, v = np.array(obb_axes[0], dtype=float), np.array(obb_axes[1], dtype=float)
    ur = (float((m.vertices @ u).min()), float((m.vertices @ u).max()))
    vr = (float((m.vertices @ v).min()), float((m.vertices @ v).max()))
    lo, hi = m.vertices.min(0) - CONTACT_TOL, m.vertices.max(0) + CONTACT_TOL
    out = []
    for sid, (rm, cen, nrm, rlo, rhi) in rooms.items():
        if np.any(rhi < lo) or np.any(rlo > hi):
            continue
        rd, rc = nrm @ n, cen @ n
        # a room on side a faces back towards the element (its outward normal is -n)
        for side, mask in (("a", (rd < -0.9) & (np.abs(rc - da) < CONTACT_TOL)),
                           ("b", (rd > 0.9) & (np.abs(rc - db) < CONTACT_TOL))):
            if not mask.any():
                continue
            a = sum(clip_area([(float(p @ u), float(p @ v)) for p in tri], ur, vr) for tri in rm.vertices[rm.faces[mask]])
            if a > 0.01:
                out.append({"spaceId": sid, "side": side, "area": round(a, 6)})
    return out


def boxes_touch(a: trimesh.Trimesh, b: trimesh.Trimesh, gap: float = 1e-4) -> bool:
    lo, hi = np.maximum(a.bounds[0], b.bounds[0]), np.minimum(a.bounds[1], b.bounds[1])
    return bool(np.all(hi - lo > gap))


def shared_volume(a: trimesh.Trimesh, b: trimesh.Trimesh) -> float | None:
    """Volume of the intersection of two solids (m3); 0 when their boxes do not overlap, None when
    the boolean fails (open or broken meshes)."""
    if not boxes_touch(a, b):
        return 0.0
    try:
        return abs(float(a.intersection(b, engine="manifold").volume))
    except Exception:
        return None


def signed_volume(m: trimesh.Trimesh) -> float:
    """The mesh's signed volume (sum of the triangles' tetrahedra from the origin, divided by 6), the volume
    trimesh's mass properties give, without their inertia and centre (review B-23)."""
    t = np.asarray(m.triangles, dtype=np.float64)
    if len(t) == 0:
        return 0.0
    return float(np.einsum("ij,ij->i", t[:, 0], np.cross(t[:, 1], t[:, 2])).sum() / 6.0)


def components(n: int, edges: Array) -> Array:
    """Connected components of an undirected graph on nodes 0..n-1: a label per node, the smallest
    node of its component. Vectorised union-find (hook roots, then compress), so large meshes cost a
    few numpy passes instead of a Python graph (networkx took a tenth of a medium model's parse)."""
    label = np.arange(n)
    if len(edges) == 0:
        return label
    a, b = np.asarray(edges[:, 0]), np.asarray(edges[:, 1])
    while True:
        la, lb = label[a], label[b]
        apart = la != lb
        if not apart.any():
            return label
        np.minimum.at(label, np.maximum(la[apart], lb[apart]), np.minimum(la[apart], lb[apart]))
        while True:
            up = label[label]
            if np.array_equal(up, label):
                break
            label = up


def fix_winding(m: trimesh.Trimesh) -> None:
    """Turn the faces of each connected body the same way and each body outward (positive volume).
    The rule is trimesh.repair.fix_normals' (two faces sharing an edge run it in opposite
    directions), spread breadth-first a whole frontier at a time; trimesh does it face by face in
    Python, which was most of a medium MEP model's parse. Unlike fix_normals, each body is turned
    outward on its own, so separate pieces of one element no longer cancel each other's volume."""
    faces = np.array(m.faces)
    count = len(faces)
    pairs, shared = m.face_adjacency, m.face_adjacency_edges
    if count == 0:
        return

    def runs(f: Array, u: Array, v: Array) -> Any:   # a bool mask (numpy types == on these arrays as Any)
        """True where face f runs the edge u -> v (else v -> u)."""
        t = faces[f]
        return ((t[:, 0] == u) & (t[:, 1] == v)) | ((t[:, 1] == u) & (t[:, 2] == v)) | ((t[:, 2] == u) & (t[:, 0] == v))

    flip = np.zeros(count, dtype=bool)
    label = components(count, pairs)
    if len(pairs):
        u, v = shared[:, 0], shared[:, 1]
        clash = runs(pairs[:, 0], u, v) == runs(pairs[:, 1], u, v)       # same direction: one must turn
        src = np.concatenate([pairs[:, 0], pairs[:, 1]])
        dst = np.concatenate([pairs[:, 1], pairs[:, 0]])
        turn = np.concatenate([clash, clash])
        order = np.argsort(src, kind="stable")
        dst, turn = dst[order], turn[order]
        start = np.searchsorted(src[order], np.arange(count + 1))
        seen = np.zeros(count, dtype=bool)
        frontier = np.flatnonzero(label == np.arange(count))             # one root per body keeps its turn
        seen[frontier] = True
        while frontier.size:
            lo, n = start[frontier], start[frontier + 1] - start[frontier]
            total = int(n.sum())
            if total == 0:
                break
            slot = np.repeat(lo - np.cumsum(n) + n, n) + np.arange(total)
            parent, child, step = np.repeat(frontier, n), dst[slot], turn[slot]
            new = ~seen[child]
            child, first = np.unique(child[new], return_index=True)
            flip[child] = flip[parent[new][first]] ^ step[new][first]
            seen[child] = True
            frontier = child
    faces[flip] = faces[flip][:, ::-1]
    verts = np.asarray(m.vertices)
    tri = (verts - verts.mean(0))[faces]                              # centred: georeferenced coordinates are large
    signed = np.einsum("ij,ij->i", tri[:, 0], np.cross(tri[:, 1], tri[:, 2]))
    inward = np.bincount(label, weights=signed, minlength=count) < 0
    turn_body = inward[label]
    faces[turn_body] = faces[turn_body][:, ::-1]
    m.faces = faces


def save_meshes(meshes: dict[str, trimesh.Trimesh], path: str | Path) -> None:
    ids = list(meshes)
    verts = [np.asarray(meshes[i].vertices, dtype=np.float64) for i in ids]
    faces = [np.asarray(meshes[i].faces, dtype=np.int32) for i in ids]
    np.savez_compressed(path, ids=np.array(ids), vcount=np.array([len(v) for v in verts], dtype=np.int64),
                        fcount=np.array([len(f) for f in faces], dtype=np.int64),
                        verts=np.concatenate(verts) if verts else np.zeros((0, 3)),
                        faces=np.concatenate(faces) if faces else np.zeros((0, 3), dtype=np.int32))


def load_meshes(path: str | Path) -> dict[str, trimesh.Trimesh]:
    out, vo, fo = {}, 0, 0
    with np.load(path, allow_pickle=False) as data:
        verts, faces = data["verts"], data["faces"]
        for mesh_id, nv, nf in zip(data["ids"], data["vcount"], data["fcount"]):
            out[str(mesh_id)] = trimesh.Trimesh(verts[vo:vo + nv], faces[fo:fo + nf], process=False)
            vo, fo = vo + nv, fo + nf
    return out


# ---------------------------------------------------------------- box pairs (review B-24; here since E-20: parse uses it too)
PAD = 0.005          # m added to every box side, so flat or touching elements still compare


def sweep_pairs(boxes: list[Any]) -> list[tuple[int, int]]:
    """Index pairs (i < j) of boxes, sorted by min x, whose padded x ranges meet: the original sweep, kept for a
    threshold of 0 (where boxes that meet only in x still count) and as the oracle of `box_pairs`."""
    out = []
    for i, ba in enumerate(boxes):
        for j in range(i + 1, len(boxes)):
            if boxes[j][0][0] - PAD > ba[1][0] + PAD:
                break
            out.append((i, j))
    return out


GRID_SPAN = 64   # cells a box may cover before it is compared against all boxes instead (long or huge elements)


def box_pairs(boxes: list[Any]) -> list[tuple[int, int]]:
    """Index pairs (i < j) whose padded boxes overlap in all three axes, in the order `sweep_pairs` lists them
    (review B-24): a uniform grid (cells the size of a typical box) instead of a sweep along x, which is quadratic
    when many long elements share an x range. Pairs that meet in x only have a `ratio` of 0, so for any positive
    threshold the overlap result is the sweep's."""
    n = len(boxes)
    if n < 2:
        return []
    lo = np.array([b[0] for b in boxes], dtype=float) - PAD
    hi = np.array([b[1] for b in boxes], dtype=float) + PAD
    cell = max(float(np.median((hi - lo).max(axis=1))), 1e-3)
    first = np.floor(lo / cell).astype(np.int64)
    last = np.floor(hi / cell).astype(np.int64)
    span = (last - first + 1).prod(axis=1)
    grid: dict[tuple[int, int, int], list[int]] = defaultdict(list)
    big = []
    for i in range(n):
        if span[i] > GRID_SPAN:
            big.append(i)
            continue
        (x0, y0, z0), (x1, y1, z1) = first[i], last[i]
        for x in range(x0, x1 + 1):
            for y in range(y0, y1 + 1):
                for z in range(z0, z1 + 1):
                    grid[(x, y, z)].append(i)
    candidates: set[tuple[int, int]] = set()
    for members in grid.values():
        for a in range(len(members)):
            for b in range(a + 1, len(members)):
                candidates.add((members[a], members[b]))
    for i in big:
        meets = np.nonzero(((np.minimum(hi, hi[i]) - np.maximum(lo, lo[i])) > 0).all(axis=1))[0]
        candidates.update((min(i, int(j)), max(i, int(j))) for j in meets if j != i)
    out = [(i, j) for i, j in candidates
           if all(min(hi[i][k], hi[j][k]) - max(lo[i][k], lo[j][k]) > 0 for k in range(3))]
    return sorted(out)
