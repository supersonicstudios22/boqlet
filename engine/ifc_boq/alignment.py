"""
alignment.py - federated models that disagree on coordinates (review D-52): the offset between two models,
measured from evidence, asked as an `alignment` question, and applied to what federation compares.

Core engine: data in, data out. The transform only moves the geometry federation compares between models
(element boxes, meshes, opening and room boxes, the axes rooms are found along): never the model, its parsed
data, its quantities or what the BoQ reports (D18). Measured quantities do not depend on where a model sits.

Evidence, for each model against the models listed before it, in order (the first that gives evidence):
  1. same GlobalIds   elements both models contain (an object exported to both): their placement origins, else
                      their box centres, and their placement x axes. When at least half of them are within ALIGN_TOL
                      of each other, the models agree. Else a turn about the vertical (the median turn of the x
                      axes, else a least-squares fit of the points; kept only when it moves a point by more than
                      ALIGN_TOL) and a shift (the median of what is left). At least MIN_PAIRS of them, and at least
                      half, within ALIGN_TOL of the transform: it is proposed. Fewer: no evidence.
  2. map conversion   both models georeferenced (IfcMapConversion) in the same CRS at the same scale: their local
                      coordinates are placed on the map, so one model's coordinates follow from the other's.
Shared grids would be evidence too, but the parser does not read grids (known limitation).

A proposed transform is a question per model pair, `alignment:{a}|{b}` (model keys, sorted: rule 9), with the
measured evidence in its params. "align": the later model is compared in the earlier one's frame; "keep" or no
answer: compared as modelled (the `federation_coordinates` warning still tells models that do not meet). A model
that agrees with an aligned model follows its alignment (logged).
"""
from __future__ import annotations

import math
from collections.abc import Iterator, Mapping
from typing import Any

import numpy as np
from numpy.typing import NDArray

from .expr import fmt
from .log import CalcLog

ALIGN_TOL = 0.05     # m: two copies of one object this close are in the same place
MIN_PAIRS = 3        # shared elements needed before GlobalIds are evidence
MIN_AXIS = 0.5       # a placement x axis whose plan length is below this (vertical) gives no turn
EXAMPLES = 5         # GlobalIds of the evidence named in the question

Mat = NDArray[np.float64]
Model = dict[str, Any]


def _rot(theta: float) -> Mat:
    c, s = math.cos(theta), math.sin(theta)
    return np.array([[c, -s, 0.0], [s, c, 0.0], [0.0, 0.0, 1.0]])


def matrix(theta: float, t: Any) -> Mat:
    """4 x 4: turn by `theta` about the vertical through the origin, then shift by `t`."""
    m = np.eye(4)
    m[:3, :3] = _rot(theta)
    m[:3, 3] = np.asarray(t, dtype=float)
    return m


def _wrap(a: float) -> float:
    return (a + math.pi) % (2 * math.pi) - math.pi


def _points(m: Model) -> dict[str, tuple[Mat | None, Mat | None, float | None]]:
    """GlobalId -> (placement origin or None, box centre or None, plan angle of the placement x axis or None)."""
    out = {}
    boxes = m.get("boxes") or {}
    for e in m["parsed"]["elements"]:
        pl = e.get("placement") or {}
        origin = np.asarray(pl["origin"], dtype=float) if pl.get("origin") else None
        b = boxes.get(e["id"])
        centre = (np.asarray(b[0], dtype=float) + np.asarray(b[1], dtype=float)) / 2 if b else None
        x = pl.get("xAxis")
        angle = math.atan2(x[1], x[0]) if x and math.hypot(x[0], x[1]) >= MIN_AXIS else None
        if origin is not None or centre is not None:
            out[e["id"]] = (origin, centre, angle)
    return out


def from_global_ids(ma: Model, mb: Model) -> dict[str, Any] | None:
    """The transform taking `mb`'s coordinates to `ma`'s from the elements both contain, or None without evidence.
    {"identity": bool, "theta", "t", "pairs", "agree", "residual", "examples"}."""
    pa, pb = _points(ma), _points(mb)
    guids: list[str] = []
    A: list[Mat] = []
    B: list[Mat] = []
    turns: list[float] = []
    for g in sorted(pa.keys() & pb.keys()):
        (oa, ca, aa), (ob, cb, ab) = pa[g], pb[g]
        a, b = (oa, ob) if oa is not None and ob is not None else (ca, cb)
        if a is None or b is None:
            continue
        guids.append(g)
        A.append(a)
        B.append(b)
        if aa is not None and ab is not None:
            turns.append(_wrap(aa - ab))
    n = len(guids)
    if n < MIN_PAIRS:
        return None
    A_, B_ = np.array(A), np.array(B)
    apart = np.linalg.norm(A_ - B_, axis=1)
    if np.count_nonzero(apart <= ALIGN_TOL) * 2 >= n:
        return {"identity": True, "method": "globalIds", "pairs": n, "agree": int(np.count_nonzero(apart <= ALIGN_TOL))}
    if len(turns) >= MIN_PAIRS:
        theta = float(np.median(turns))
    else:                                               # least squares in plan (2D Kabsch)
        a2, b2 = A_[:, :2] - A_[:, :2].mean(0), B_[:, :2] - B_[:, :2].mean(0)
        theta = math.atan2(float((b2[:, 0] * a2[:, 1] - b2[:, 1] * a2[:, 0]).sum()),
                           float((b2[:, 0] * a2[:, 0] + b2[:, 1] * a2[:, 1]).sum()))
    reach = float(np.max(np.linalg.norm(B_[:, :2] - B_[:, :2].mean(0), axis=1)))
    if abs(theta) * reach <= ALIGN_TOL:                # a turn only when it clearly moves something
        theta = 0.0
    R = _rot(theta)
    t = np.median(A_ - B_ @ R.T, axis=0)
    res = np.linalg.norm(A_ - (B_ @ R.T + t), axis=1)
    inl = res <= ALIGN_TOL
    if np.count_nonzero(inl) < MIN_PAIRS or np.count_nonzero(inl) * 2 < n:
        return None                                     # the shared elements do not agree on one transform
    t = np.median(A_[inl] - B_[inl] @ R.T, axis=0)
    res = np.linalg.norm(A_ - (B_ @ R.T + t), axis=1)
    inl = res <= ALIGN_TOL
    return {"identity": False, "method": "globalIds", "theta": theta, "t": t, "pairs": n,
            "agree": int(np.count_nonzero(inl)), "residual": float(res[inl].max()) if inl.any() else 0.0,
            "examples": [g for g, ok in zip(guids, inl) if ok][:EXAMPLES]}


def _extent(m: Model) -> Mat | None:
    bs = list((m.get("boxes") or {}).values())
    if not bs:
        return None
    lo = np.min(np.array([b[0] for b in bs], dtype=float), axis=0)
    hi = np.max(np.array([b[1] for b in bs], dtype=float), axis=0)
    return np.array([[x, y, z] for x in (lo[0], hi[0]) for y in (lo[1], hi[1]) for z in (lo[2], hi[2])])


def from_map_conversion(ma: Model, mb: Model) -> dict[str, Any] | None:
    """The transform taking `mb`'s coordinates to `ma`'s from both models' IfcMapConversion (same CRS, same scale),
    or None. Map = k R(rotation) p + (eastings, northings), height = z + orthogonal height, with k the map units per
    metre of the model (scale / the model's metres per length unit)."""
    ga, gb = (m["parsed"].get("header", {}).get("georeference") or {} for m in (ma, mb))
    ca, cb = ga.get("mapConversion"), gb.get("mapConversion")
    if not ca or not cb or (ga.get("crs") and gb.get("crs") and ga["crs"] != gb["crs"]):
        return None

    def per_metre(m: Model, c: dict[str, Any]) -> float:
        return float(c.get("scale") or 1.0) / float(m["parsed"].get("header", {}).get("units", {}).get("lengthToMetre") or 1.0)
    ka, kb = per_metre(ma, ca), per_metre(mb, cb)
    if ka <= 0 or abs(kb / ka - 1) > 1e-6:
        return None
    ta, tb = math.radians(ca.get("rotationDeg") or 0.0), math.radians(cb.get("rotationDeg") or 0.0)
    theta = _wrap(tb - ta)
    d = _rot(-ta) @ np.array([cb["eastings"] - ca["eastings"], cb["northings"] - ca["northings"], 0.0]) / ka
    t = np.array([d[0], d[1], (cb.get("orthogonalHeight", 0.0) - ca.get("orthogonalHeight", 0.0)) / ka])
    corners = _extent(mb)
    pts = corners if corners is not None else np.zeros((1, 3))
    moved = np.linalg.norm(pts @ _rot(theta).T + t - pts, axis=1).max()
    if moved <= ALIGN_TOL:
        return {"identity": True, "method": "mapConversion", "pairs": 0, "agree": 0}
    return {"identity": False, "method": "mapConversion", "theta": theta, "t": t, "pairs": 0, "agree": 0,
            "residual": 0.0, "examples": []}


class _Moved(Mapping[str, Any]):
    """A model's meshes moved by a transform, each copied and moved when first read."""

    def __init__(self, meshes: Mapping[str, Any], m: Mat):
        self._meshes, self._m = meshes, m
        self._done: dict[str, Any] = {}

    def __getitem__(self, g: str) -> Any:
        if g not in self._done:
            self._done[g] = self._meshes[g].copy().apply_transform(self._m)
        return self._done[g]

    def __contains__(self, g: object) -> bool:
        return g in self._meshes

    def __iter__(self) -> Iterator[str]:
        return iter(self._meshes)

    def __len__(self) -> int:
        return len(self._meshes)


def _box(b: Any, m: Mat) -> tuple[list[float], list[float]]:
    lo, hi = b
    corners = np.array([[x, y, z] for x in (lo[0], hi[0]) for y in (lo[1], hi[1]) for z in (lo[2], hi[2])], dtype=float)
    p = corners @ m[:3, :3].T + m[:3, 3]
    return [float(v) for v in p.min(0)], [float(v) for v in p.max(0)]


def _moved_boxes(items: list[dict[str, Any]], m: Mat, geometry: bool = False) -> list[dict[str, Any]]:
    out = []
    for o in items:
        g = (o.get("geometry") or {}) if geometry else o
        if not g.get("bboxMin") or not g.get("bboxMax"):
            out.append(o)
            continue
        lo, hi = _box((g["bboxMin"], g["bboxMax"]), m)
        out.append({**o, "geometry": {**g, "bboxMin": lo, "bboxMax": hi}} if geometry else {**o, "bboxMin": lo, "bboxMax": hi})
    return out


def view(model: Model, m: Mat) -> Model:
    """`model` as federation compares it, moved by `m`: a new dict sharing the measured elements (federation edits
    them), with its boxes, meshes, opening boxes and room boxes moved. `rotation` (3 x 3) is set when `m` turns it:
    the planar elements' axes rooms are found along turn with it."""
    p = model["parsed"]
    out = {**model, "boxes": {g: _box(b, m) for g, b in model["boxes"].items()},
           "parsed": {**p, "openings": _moved_boxes(p.get("openings") or [], m),
                      "spatial": _moved_boxes(p.get("spatial") or [], m, geometry=True)},
           "meshes": _Moved(model["meshes"], m) if model.get("meshes") else model.get("meshes")}
    out.pop("_parsed_index", None)
    if not np.allclose(m[:3, :3], np.eye(3)):
        out["rotation"] = m[:3, :3]
    return out


def _params(ka: str, kb: str, est: dict[str, Any]) -> dict[str, Any]:
    t = [round(float(v), 3) + 0.0 for v in est["t"]]
    rot = round(math.degrees(est["theta"]), 3) + 0.0
    return {"reference": ka, "model": kb, "method": est["method"], "dx": t[0], "dy": t[1], "dz": t[2], "rotation": rot,
            "rotated": rot != 0, "distance": round(float(np.linalg.norm(est["t"])), 3), "pairs": est["pairs"],
            "agree": est["agree"], "residual": round(est["residual"], 3), "examples": est["examples"]}


def _moves(p: dict[str, Any]) -> str:
    return (f"moving {p['model']} by ({fmt(p['dx'])}, {fmt(p['dy'])}, {fmt(p['dz'])}) m"
            + (f" and turning it {fmt(p['rotation'])} degrees about the vertical" if p["rotated"] else ""))


def message(p: dict[str, Any]) -> str:
    """The question's text. `affected` (federation fills it, BUG-037): the elements that are taken or left to their
    owner's model differently once the models are aligned, so the lines they feed change."""
    why = ("by their map conversions (georeferencing)" if p["method"] == "mapConversion" else
           f"{p['agree']} of {p['pairs']} elements both contain under one GlobalId agree")
    n = p.get("affected")
    effect = ("Aligned, an element one model has in the other's place is counted once, so lines can change."
              if n is None else
              f"Aligned, {n} element{'s' if n != 1 else ''} one model has in the other's place "
              f"{'are' if n != 1 else 'is'} counted once, not twice: the lines listed change."
              if n else
              "Aligned, no element is taken differently; an opening, a room or an embedded element found across the "
              "models can still change a line.")
    return (f"The {p['model']} model is not where the {p['reference']} model is: {why}, {_moves(p)} puts it on "
            f"{p['reference']}. Align them for the checks between models (ownership, overlaps, duplicates, openings, "
            f"rooms)? The models themselves are not moved. {effect} Unanswered, they are compared as modelled.")


def question(qid: str, ma: Model, mb: Model, p: dict[str, Any], blocking: bool) -> dict[str, Any]:
    return {"id": qid, "kind": "alignment", "blocking": blocking, "code": "question.alignment", "params": p,
            "message": message(p), "suggestion": "keep", "modelIds": [ma["id"], mb["id"]],
            "answer": {"kind": "choice", "options": [
                {"value": "align", "label": f"Align {p['model']} to {p['reference']} for the checks", "recommended": True},
                {"value": "keep", "label": "Compare them as modelled"}]}}


def align(models: list[Model], settings: dict[str, Any], answers: dict[str, Any], keys: dict[str, str], log: CalcLog,
          questions: list[dict[str, Any]]) -> list[Model]:
    """The models as federation compares them, in the same order: each model with no alignment as it is, an aligned
    one as a `view` in the first model's frame. Appends `alignment` questions."""
    frames: dict[str, Mat | None] = {}
    out = []
    for j, mb in enumerate(models):
        frame = None
        for ma in models[:j]:
            est = from_global_ids(ma, mb) or from_map_conversion(ma, mb)
            if est is None:
                continue
            ka, kb = keys[ma["id"]], keys[mb["id"]]
            base = frames[ma["id"]]
            if est["identity"]:
                frame = base
                log.add("match", f"{kb} and {ka} share coordinates"
                                    + (f" ({est['agree']} of {est['pairs']} elements both contain in place)"
                                       if est["method"] == "globalIds" else " (the same map conversion)")
                                    + (f"; {kb} is compared with {ka}'s alignment" if base is not None else ""), "detail",
                           code="log.federation.alignment_checked",
                           params=dict(model=kb, reference=ka, method=est["method"], agree=est["agree"],
                                       pairs=est["pairs"], follows=base is not None))
                break
            p = _params(ka, kb, est)
            qid = "alignment:" + "|".join(sorted((ka, kb)))
            ans = answers.get(qid)
            if ans == "align":
                own = matrix(est["theta"], est["t"])
                frame = own if base is None else base @ own
                log.add("decision", f"{kb} is compared with {ka} aligned, {_moves(p)} (answer); the model itself is "
                                     f"not moved", code="log.decision.alignment", params=dict(p, aligned=True))
            elif ans == "keep":
                log.add("decision", f"{kb} is compared with {ka} as modelled (answer)",
                         code="log.decision.alignment", params=dict(p, aligned=False))
            else:
                questions.append(question(qid, ma, mb, p, settings.get("overlapBlocking", True) is not False))
                log.add("match", questions[-1]["message"], "warning", code="log.federation.alignment", params=p)
            break
        frames[mb["id"]] = frame
        out.append(mb if frame is None else view(mb, frame))
    return out
