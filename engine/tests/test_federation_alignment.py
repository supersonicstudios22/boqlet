"""
Coordinate alignment between federated models (review D-52; engine/ifc_boq/alignment.py).

Fixtures are built here: a model written again with every placement, box and mesh moved (10 m, or turned a
quarter about the vertical and moved), as if another discipline had modelled from another origin. The moved
model's quantities never change (D18): only what federation compares between the models is aligned.
"""
from __future__ import annotations

import copy
import json
import math

import jsonschema
import numpy as np
import pytest
from test_federation import parsed, run, totals
from test_federation_links import models, pair  # noqa: F401 (the fixture)

from ifc_boq import alignment, presets
from ifc_boq.federation import combine
from ifc_boq.log import CalcLog
from ifc_boq.measure import build
from ifc_boq.names import Resolver
from ifc_boq.paths import SCHEMAS
from ifc_boq.pipeline import element_boxes

QID = "alignment:architecture|structure"


def _turn(v, m):
    return [float(x) for x in m[:3, :3] @ np.asarray(v, dtype=float)]


def _point(v, m):
    return [float(x) for x in m[:3, :3] @ np.asarray(v, dtype=float) + m[:3, 3]]


def _box(g: dict, m) -> None:
    if g.get("bboxMin") and g.get("bboxMax"):
        g["bboxMin"], g["bboxMax"] = (list(v) for v in alignment._box((g["bboxMin"], g["bboxMax"]), m))


def moved(doc: dict, m, keep=lambda e: True, file_name: str = "arch.ifc") -> dict:
    """`doc` written again with every placement, box and axis moved by the 4 x 4 `m`; elements `keep` refuses get
    new GlobalIds (another discipline's own objects), the others keep theirs (objects exported to both)."""
    out = json.loads(json.dumps(doc))
    text = json.dumps(out)
    for e in out["elements"]:
        if not keep(e):
            text = text.replace(f'"{e["id"]}"', f'"ZZ{e["id"][2:]}"')
    out = json.loads(text)
    out["header"]["source"]["fileName"] = file_name
    for e in out["elements"]:
        g = e["quantities"]["geometry"]
        _box(g, m)
        if g.get("centroid"):
            g["centroid"] = _point(g["centroid"], m)
        if g.get("obbAxes"):
            g["obbAxes"] = [_turn(a, m) for a in g["obbAxes"]]
        if g.get("sides"):
            g["sides"] = {**g["sides"], "axis": _turn(g["sides"]["axis"], m)}
        pl = e.get("placement")
        if pl:
            pl["origin"] = _point(pl["origin"], m)
            for k in ("xAxis", "zAxis"):
                if pl.get(k):
                    pl[k] = _turn(pl[k], m)
    for o in out.get("openings", []):
        _box(o, m)
    for s in out.get("spatial", []):
        _box(s.get("geometry") or {}, m)
    return out


def answer(value: str) -> list[dict]:
    return [{"questionId": QID, "scope": "project", "answer": value}]


# ------------------------------------------------------------------ the acceptance fixture: 10 m off, shared GlobalIds
def walls_and_proxies(e) -> bool:
    return e["ifcClass"] in ("IfcWall", "IfcBuildingElementProxy")


def ten_metres_off():
    struc = parsed("Structural")
    return struc, [{"id": "str", "parsed": struc, "discipline": "structure"},
                   {"id": "arch", "parsed": moved(struc, alignment.matrix(0, (10, 0, 0)), walls_and_proxies),
                    "discipline": "architecture"}]


def test_a_model_10_m_off_is_aligned_after_answering():
    """The architectural copy of the structural model sits 10 m east; its walls and proxies are exported to both
    under one GlobalId. Unanswered, the beams, footing and accessories find no structural counterpart in their
    place and are counted twice (as today, with `federation_hole` warnings); the question blocks and shows the
    measured transform. Answered "align", they are left to the structural model: the single-model BoQ."""
    struc, ms = ten_metres_off()
    single = totals(run(struc))
    r = run(ms)
    jsonschema.validate(json.loads(json.dumps(r)), json.loads((SCHEMAS / "boq-result.schema.json").read_text(encoding="utf-8")))
    (q,) = [q for q in r["questions"] if q["kind"] == "alignment"]
    assert q["id"] == QID and q["code"] == "question.alignment"
    assert q["blocking"] is True and r["status"] == "needs_input"
    assert q["suggestion"] == "keep" and [(o["value"], o.get("recommended")) for o in q["answer"]["options"]] == [
        ("align", True), ("keep", None)]
    p = q["params"]
    assert (p["reference"], p["model"], p["method"]) == ("structure", "architecture", "globalIds")
    assert (p["dx"], p["dy"], p["dz"], p["rotation"], p["rotated"]) == (-10.0, 0.0, 0.0, 0.0, False)
    assert p["pairs"] == p["agree"] == 6 and len(p["examples"]) == 5 and q["modelIds"] == ["str", "arch"]
    assert totals(r) != single and totals(r)["linear-other"] == pytest.approx(2 * 24.7)
    assert any(w["code"] == "federation_hole" for w in r["warnings"])
    assert any(e["code"] == "log.federation.alignment" for e in r["log"])
    # BUG-037: the question says what "align" does to the BoQ: the elements one model then leaves to the other,
    # which owns them and has them in their place, and the lines they feed today
    assert q["guids"] and p["affected"] == len(q["guids"]) == len(set(q["guids"]))
    assert any(g.startswith("ZZ") for g in q["guids"])                      # architecture's own beams, footing...
    assert "Quantities do not change" not in q["message"] and f"{p['affected']} elements" in q["message"]
    affected = {a["key"].split(" | ")[0] for a in q["affectedLines"]}
    assert "linear-other" in affected and q["affectedLineCount"] == len(q["affectedLines"])

    before = json.dumps(ms[1]["parsed"], sort_keys=True)
    aligned = run(ms, answer("align"))
    assert totals(aligned) == single
    assert not [x for x in aligned["questions"] if x["kind"] in ("alignment", "overlap")]
    assert not [w for w in aligned["warnings"] if w["code"].startswith("federation_")]
    entry = next(e for e in aligned["log"] if e["code"] == "log.decision.alignment")
    assert entry["params"]["aligned"] is True and entry["params"]["dx"] == -10.0
    assert json.dumps(ms[1]["parsed"], sort_keys=True) == before            # the model is never moved (D18)
    assert aligned["models"][1]["leftToOthers"] > 0
    assert sum(a["leftToOthers"] - b["leftToOthers"] for a, b in zip(aligned["models"], r["models"])) == p["affected"]
    assert {k for k in totals(r) if totals(r)[k] != totals(aligned).get(k)} <= affected    # every line that moves was named

    kept = run(ms, answer("keep"))
    assert totals(kept) == totals(r) and not [x for x in kept["questions"] if x["kind"] == "alignment"]
    assert next(e for e in kept["log"] if e["code"] == "log.decision.alignment")["params"]["aligned"] is False


def test_the_question_id_is_built_from_the_models_not_the_offset():
    """Rule 9: one id per pair of models (keys sorted), whatever the offset or the file name, so an answer holds
    for the next version of the model."""
    struc = parsed("Structural")
    for shift, name in (((10, 0, 0), "a.ifc"), ((0, -250.5, 3), "a_rev2.ifc")):
        ms = [{"id": "str", "parsed": struc, "discipline": "structure"},
              {"id": "arch", "parsed": moved(struc, alignment.matrix(0, shift), walls_and_proxies, name),
               "discipline": "architecture"}]
        (q,) = [q for q in run(ms)["questions"] if q["kind"] == "alignment"]
        assert q["id"] == QID
        assert [q["params"][k] for k in ("dx", "dy", "dz")] == pytest.approx([-v for v in shift])


def test_models_in_the_same_place_are_not_asked():
    struc = parsed("Structural")
    ms = [{"id": "str", "parsed": struc, "discipline": "structure"},
          {"id": "arch", "parsed": moved(struc, np.eye(4), walls_and_proxies), "discipline": "architecture"}]
    r = run(ms)
    assert not [q for q in r["questions"] if q["kind"] == "alignment"]
    assert any(e["code"] == "log.federation.alignment_checked" for e in r["log"])


# ------------------------------------------------------------------ meshes, openings and rooms (map conversions)
def georeferenced(doc: dict, m) -> dict:
    """`doc` given a map conversion that places its local coordinates `m` away from a model whose own map
    conversion is the identity (eastings 1000, northings 2000): the same building on the map."""
    theta = math.atan2(m[1, 0], m[0, 0])
    e = alignment._rot(-theta) @ m[:3, 3]
    doc["header"]["georeference"] = {"crs": "EPSG:0000", "mapConversion": {
        "eastings": 1000 - e[0], "northings": 2000 - e[1], "orthogonalHeight": -e[2],
        "rotationDeg": -math.degrees(theta), "scale": doc["header"]["units"]["lengthToMetre"]}}
    return doc


def placed(pair, m):
    """The links fixture (test_federation_links.py) with the structural model moved by `m`, meshes too, and both
    models georeferenced: no GlobalId is in both, so the map conversions are the evidence."""
    ms = models(pair)
    georeferenced(ms[0]["parsed"], np.eye(4))
    ms[1]["parsed"] = georeferenced(moved(ms[1]["parsed"], m, file_name="struct.ifc"), m)
    ms[1]["meshes"] = {g: mesh.copy().apply_transform(m) for g, mesh in pair["struct"][1].items()}
    return ms


def combined(ms, answers=None):
    """federation.combine on the measured models (as test_federation_links.elements), with answers."""
    rv = Resolver([presets.load_dictionary("global-seed")], presets.resolution())
    log = CalcLog()
    for m in ms:
        m["fileName"] = m["parsed"]["header"]["source"]["fileName"]
        m["elements"], _ = build(m["parsed"], rv, log, model_id=m["id"], discipline=m["discipline"])
        m["boxes"] = element_boxes(m["parsed"])
    els, _, qs, ws = combine(ms, presets.federation(), rv.expr, log, answers or {})
    return {e["name"]: e for e in els}, log, qs, ws


@pytest.mark.parametrize("m", [alignment.matrix(0, (10, 0, 0)), alignment.matrix(math.pi / 2, (10, 5, 0.5))],
                         ids=["10 m", "turned and moved"])
def test_aligned_meshes_link_openings_rooms_and_embedded_across_models(pair, m):
    """Unanswered, the doors and windows find no opening, the room no wall and the column no slab; aligned, the
    links are those of the models in one place (test_federation_links.py), and the structural model's quantities
    and face normals stay its own."""
    els, _, qs, ws = combined(placed(pair, m))
    (q,) = [q for q in qs if q["kind"] == "alignment"]
    assert q["id"] == QID and q["params"]["method"] == "mapConversion"
    assert q["params"]["rotated"] is bool(abs(m[0, 0]) < 0.5)
    assert not [f for f in els["South wall"]["faces"] if f.get("space")] and not els["Floor slab"].get("embedded")
    assert els["Door"].get("host_guid") != els["South wall"]["guid"]

    reference, *_ = combined(models(pair))
    els, log, qs, ws = combined(placed(pair, m), {QID: "align"})
    assert not [q for q in qs if q["kind"] == "alignment"] and not ws
    assert any(e["code"] == "log.decision.alignment" for e in log.entries)
    south = els["South wall"]
    assert els["Door"]["host_guid"] == south["guid"] and els["Window"]["host_guid"] == els["East wall"]["guid"]
    inner = [f for f in south["faces"] if f.get("space")]
    (ref,) = [f for f in reference["South wall"]["faces"] if f.get("space")]
    assert len(inner) == 1 and inner[0]["gross_area"] == pytest.approx(ref["gross_area"], abs=1e-4)
    assert inner[0]["net_area"] == pytest.approx(ref["net_area"], abs=1e-4)
    assert inner[0]["normal"] == pytest.approx(_turn(ref["normal"], m), abs=1e-6)       # its own frame
    assert els["R1"]["wall_area_net"] == pytest.approx(reference["R1"]["wall_area_net"])
    assert els["R1"]["skirting_length"] == pytest.approx(reference["R1"]["skirting_length"])
    assert sorted(els["R1"]["bounded_by"]) == sorted(reference["R1"]["bounded_by"])
    (x,) = els["Floor slab"]["embedded"]
    assert x["volume"] == pytest.approx(0.3 * 0.3 * 0.2, abs=1e-6)
    for name in ("South wall", "North wall", "West wall", "East wall", "Column"):
        for k in ("net_volume", "net_area", "length", "thickness"):
            assert els[name].get(k) == pytest.approx(reference[name].get(k)), (name, k)


# ------------------------------------------------------------------ the estimate
def _model(points: dict[str, tuple], mid="a") -> dict:
    return {"id": mid, "boxes": {}, "parsed": {"header": {}, "elements": [
        {"id": g, "placement": {"origin": list(o), **({"xAxis": list(x)} if x else {})}} for g, (o, x) in points.items()]}}


def test_shared_global_ids_measure_a_turn_and_a_shift():
    rng = np.random.default_rng(7)
    pts = {f"G{i}": (rng.uniform(-20, 20, 3), (math.cos(a), math.sin(a), 0.0))
           for i, a in enumerate(rng.uniform(-math.pi, math.pi, 8))}
    m = alignment.matrix(math.radians(30), (120.0, -40.0, 1.5))
    other = {g: (_point(o, m), _turn(x, m)) for g, (o, x) in pts.items()}
    est = alignment.from_global_ids(_model(pts), _model(other, "b"))
    assert not est["identity"] and est["agree"] == 8
    back = np.linalg.inv(m)
    assert math.degrees(est["theta"]) == pytest.approx(-30, abs=1e-6)
    assert est["t"] == pytest.approx(back[:3, 3], abs=1e-6)
    # without x axes: the turn is fitted to the points
    est = alignment.from_global_ids(_model({g: (o, None) for g, (o, _) in pts.items()}),
                                    _model({g: (o, None) for g, (o, _) in other.items()}, "b"))
    assert math.degrees(est["theta"]) == pytest.approx(-30, abs=1e-6) and est["t"] == pytest.approx(back[:3, 3], abs=1e-6)


def test_copies_that_do_not_agree_are_no_evidence():
    pts = {f"G{i}": ((i * 3.0, i % 2 * 4.0, 0.0), None) for i in range(6)}
    assert alignment.from_global_ids(_model(pts), _model(dict(list(pts.items())[:2]), "b")) is None   # too few
    scattered = {g: ((o[0] + 7 * i, o[1] - 3 * i * i, 0.0), None) for i, (g, (o, _)) in enumerate(pts.items())}
    assert alignment.from_global_ids(_model(pts), _model(scattered, "b")) is None
    # half in place: the models agree, the rest is modelled differently
    half = {g: ((o[0] + (9 if i % 2 else 0), o[1], o[2]), None) for i, (g, (o, _)) in enumerate(pts.items())}
    assert alignment.from_global_ids(_model(pts), _model(half, "b"))["identity"] is True


def test_a_small_turn_is_left_out():
    """A turn that moves no shared element by more than ALIGN_TOL is not proposed: a shift only."""
    pts = {f"G{i}": ((i * 1.0, (i % 3) * 1.0, 0.0), (1.0, 0.0, 0.0)) for i in range(5)}
    m = alignment.matrix(math.radians(0.2), (4.0, 0.0, 0.0))
    est = alignment.from_global_ids(_model(pts), _model({g: (_point(o, m), _turn(x, m)) for g, (o, x) in pts.items()}, "b"))
    assert est["theta"] == 0.0 and est["t"][0] == pytest.approx(-4.0, abs=0.05)


def test_a_view_moves_comparison_geometry_only():
    import trimesh
    mesh = trimesh.creation.box((1, 1, 1))
    model = {"id": "s", "boxes": {"A": ([0, 0, 0], [1, 2, 3])}, "meshes": {"A": mesh}, "elements": [],
             "parsed": {"openings": [{"id": "O", "bboxMin": [0, 0, 0], "bboxMax": [1, 1, 1]}],
                        "spatial": [{"id": "R", "geometry": {"bboxMin": [0, 0, 0], "bboxMax": [2, 2, 2]}}], "elements": []}}
    original = copy.deepcopy({k: v for k, v in model.items() if k != "meshes"})
    v = alignment.view(model, alignment.matrix(math.pi / 2, (10, 0, 0)))
    assert v["boxes"]["A"] == (pytest.approx([8, 0, 0]), pytest.approx([10, 1, 3]))
    assert v["parsed"]["openings"][0]["bboxMin"] == pytest.approx([9, 0, 0])
    assert v["parsed"]["spatial"][0]["geometry"]["bboxMax"] == pytest.approx([10, 2, 2])
    assert "A" in v["meshes"] and v["meshes"]["A"].bounds[0] == pytest.approx([9.5, -0.5, -0.5])
    assert v["elements"] is model["elements"] and v["rotation"] == pytest.approx(alignment._rot(math.pi / 2))
    assert {k: v for k, v in model.items() if k != "meshes"} == original and mesh.bounds[0] == pytest.approx([-0.5] * 3)
