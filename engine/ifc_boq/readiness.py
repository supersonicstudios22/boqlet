"""
readiness.py - the IFC quantity readiness check (the public, account-free check): how ready one model is for
quantity takeoff, as a `ReadinessReport` (packages/types/src/readiness.ts).

Everything here is read from the engine's own parse and from one run of an illustrative default preset
(`as-modelled` with the shipped seed dictionaries, no classification): no quantity is computed here and no formula
is evaluated (CLAUDE.md rule 4). The report holds counts and shares only: no element ids, no quantities.

Score per trade (`scoreRule` "readiness-score/1"):

    score = 100 x sum(weight_p x share_p) / sum(weight_p), over the parts p that apply to the trade's elements

    part            weight  an element passes when                                         applies to
    baseQuantities  25      it carries an IFC base quantity set (BaseQuantities, Qto_*)     every element (rooms too)
    geometry        25      its body is closed (a trusted volume); an aggregate has parts;  every element (rooms too)
                            a door or window has OverallWidth and OverallHeight
    materials       20      the parse found its material (no `no_material` check)            the classes that need one
    typeNames       10      it has a type with a name, or an ObjectType                     every element (not rooms)
    storeys         10      it sits on a storey                                             every element (rooms too)
    questions       10      no question of the default run names it                         every element (rooms too)

A part no element of the trade needs is left out and the others weigh more. Bands: `good` from 80, `fair` from 50,
`poor` below. A trade with no element in the model has no score.
"""
from __future__ import annotations

from collections import Counter, defaultdict
from typing import Any

from . import __version__, presets
from .parse import NEEDS_MATERIAL
from .pipeline import get_boq, names_in_model

Json = dict[str, Any]

SCHEMA_VERSION = "1"
SCORE_RULE = "readiness-score/1"
RULE_SET = "as-modelled"
TOP_NAMES = 20
TOP_KINDS = 10

TRADES: dict[str, frozenset[str]] = {
    "structure": frozenset({"IfcBeam", "IfcColumn", "IfcSlab", "IfcFooting", "IfcPile", "IfcMember", "IfcStair",
                            "IfcStairFlight", "IfcRamp", "IfcRampFlight", "IfcRoof"}),
    "walls": frozenset({"IfcWall", "IfcWallElementedCase", "IfcCurtainWall"}),
    "openings": frozenset({"IfcDoor", "IfcWindow"}),
    # Rooms (IfcSpace) are part of finishes too: floor, wall and ceiling finishes are measured on their surfaces.
    "finishes": frozenset({"IfcCovering"}),
}
WEIGHTS = {"baseQuantities": 25, "geometry": 25, "materials": 20, "typeNames": 10, "storeys": 10, "questions": 10}
PROXY_CLASSES = frozenset({"IfcBuildingElementProxy", "IfcBuiltElement"})
DOORS_WINDOWS = frozenset({"IfcDoor", "IfcWindow"})

GUIDE_BASE_QUANTITIES = "ifc-base-quantities-explained"
GUIDE_REVIT = "revit-ifc-export-for-quantities"
GUIDE_ARCHICAD = "archicad-ifc-translator-for-quantities"
SEVERITY_RANK = {"high": 0, "medium": 1, "low": 2}


def seed_dictionaries() -> list[Json]:
    """The system's seed dictionaries: the global one first, then the language seeds (`seed-*`), so names in any
    of their languages count as recognised (an international default, CLAUDE.md rule 10)."""
    library = presets.dictionaries()
    ids = [d for d in presets.DEFAULTS["dictionaries"] if d in library]
    ids += sorted(d for d in library if d.startswith("seed-") and d not in ids)
    return [library[d] for d in ids]


def _share(part: int, whole: int) -> float | None:
    return round(part / whole, 3) if whole else None


def _with_share(out: Json, part: int, whole: int) -> Json:
    share = _share(part, whole)
    if share is not None:
        out["share"] = share
    return out


def has_base_quantities(reported: dict[str, Any]) -> bool:
    """An IFC base quantity set: IFC2x3 exporters write `BaseQuantities`, IFC4 the standard `Qto_*BaseQuantities`."""
    return any(name == "BaseQuantities" or name.startswith("Qto_") for name, values in reported.items() if values)


def _type_named(element: Json, types: dict[str, Json]) -> bool:
    kind = types.get(element.get("typeId") or "")
    return bool((kind or {}).get("name") or element.get("objectType"))


def _closed(element: Json) -> bool:
    geometry = element["quantities"]["geometry"]
    if element["ifcClassBase"] in DOORS_WINDOWS:
        attributes = element.get("attributes") or {}
        if attributes.get("OverallWidth") and attributes.get("OverallHeight"):
            return True
    return bool(geometry.get("closed")) or bool(element.get("childIds"))


def _needs_material(ifc_class: str) -> bool:
    """The classes the parse checks for a material (`no_material`, parse.NEEDS_MATERIAL), with their *ElementedCase."""
    return any(ifc_class == c or ifc_class == c + "ElementedCase" for c in NEEDS_MATERIAL)


def _flagged(parsed: Json, code: str) -> set[str]:
    return {guid for check in parsed["verification"]["checks"] if check["code"] == code for guid in check["elementIds"]}


def _run_questions(parsed: Json, meshes: Any, dictionaries: list[Json]) -> tuple[list[Json], str]:
    """The questions one run of the default preset raises on the model, and that preset as `id@version`."""
    rule_set, library = presets.load_rule_set(RULE_SET)
    model: Json = {"id": "model", "parsed": parsed}
    if meshes is not None:
        model["meshes"] = meshes
    result = get_boq([model], rule_set, [], dictionaries, presets.resolution(), [], library,
                     federation=presets.federation())
    return result["questions"], f"{rule_set['id']}@{rule_set.get('version', '')}".rstrip("@")


def _unit(trade_elements: list[Json], spaces: list[Json], needs_material: set[str], no_material: set[str],
          types: dict[str, Json], asked: set[str]) -> Json:
    """The trade's parts: for each, (passed, applicable)."""
    parts: dict[str, list[int]] = {name: [0, 0] for name in WEIGHTS}

    def tally(part: str, passed: bool) -> None:
        parts[part][1] += 1
        parts[part][0] += int(passed)

    for e in trade_elements:
        tally("baseQuantities", has_base_quantities(e["quantities"]["reported"]))
        tally("geometry", _closed(e))
        if e["id"] in needs_material:
            tally("materials", e["id"] not in no_material)
        tally("typeNames", _type_named(e, types))
        tally("storeys", bool(e.get("storeyId")))
        tally("questions", e["id"] not in asked)
    for s in spaces:
        tally("baseQuantities", has_base_quantities(s.get("quantities") or {}))
        tally("geometry", bool((s.get("geometry") or {}).get("closed")))
        tally("storeys", True)                    # a room's parent in the spatial tree is its storey
        tally("questions", s["id"] not in asked)
    return parts


def trade_score(trade: str, elements: int, parts: dict[str, list[int]]) -> Json:
    """`ReadinessTradeScore` from the trade's parts (the rule in the module docstring)."""
    out: Json = {"trade": trade, "elements": elements}
    applied = {name: passed / applicable for name, (passed, applicable) in parts.items() if applicable}
    if not elements or not applied:
        return out
    weight = sum(WEIGHTS[name] for name in applied)
    score = round(100 * sum(WEIGHTS[name] * share for name, share in applied.items()) / weight)
    out.update(score=score, band="good" if score >= 80 else "fair" if score >= 50 else "poor",
               parts={name: round(applied[name], 3) for name in WEIGHTS if name in applied})
    return out


def _fix(code: str, severity: str, count: int, whole: int | None = None, links: tuple[str, ...] = ()) -> Json:
    out: Json = {"code": code, "severity": severity, "count": count, "links": list(links)}
    if whole:
        out["share"] = round(count / whole, 3)
    return out


def _fixes(report: Json, open_bodies: int, measured: int) -> list[Json]:
    total = report["elements"]["total"]
    export_guides = (GUIDE_REVIT, GUIDE_ARCHICAD)
    fixes: list[Json] = []
    base = report["baseQuantities"]
    if total and base.get("share", 0) < 0.5:
        fixes.append(_fix("base_quantities", "high" if base.get("share", 0) < 0.2 else "medium", total - base["elements"],
                          total, (GUIDE_BASE_QUANTITIES, *export_guides)))
    proxies = report["proxies"]
    if proxies["count"]:
        share = proxies.get("share", 0)
        fixes.append(_fix("proxy_elements", "high" if share >= 0.1 else "medium" if share >= 0.02 else "low",
                          proxies["count"], total, export_guides))
    materials = report["materials"]
    if materials["missing"]:
        share = materials.get("share", 0)
        fixes.append(_fix("missing_materials", "high" if share >= 0.25 else "medium" if share >= 0.05 else "low",
                          materials["missing"], materials["checked"], export_guides))
    names = report["typeNames"]
    if names["missing"]:
        fixes.append(_fix("missing_type_names", "medium" if names.get("share", 0) >= 0.25 else "low",
                          names["missing"], total, export_guides))
    storeys = report["storeys"]
    if total and not storeys["count"]:
        fixes.append(_fix("no_storeys", "high", total, total, export_guides))
    elif storeys["elementsWithoutStorey"]:
        unplaced = storeys["elementsWithoutStorey"]
        fixes.append(_fix("no_storeys", "medium" if unplaced / max(total, 1) >= 0.1 else "low", unplaced, total, export_guides))
    if open_bodies:
        fixes.append(_fix("open_geometry", "medium" if open_bodies / max(measured, 1) >= 0.05 else "low",
                          open_bodies, measured))
    openings = report["openings"]
    if openings["withoutHost"]:
        fixes.append(_fix("orphan_openings", "medium", openings["withoutHost"], openings["total"]))
    if openings["doorsAndWindowsWithoutOpening"]:
        loose = openings["doorsAndWindowsWithoutOpening"]
        fixes.append(_fix("unhosted_doors_windows", "medium" if loose / max(openings["doorsAndWindows"], 1) >= 0.25 else "low",
                          loose, openings["doorsAndWindows"]))
    unrecognised = report["names"]
    if unrecognised["unrecognised"]:
        read = any(name["readByRules"] for name in unrecognised["top"])
        fixes.append(_fix("unrecognised_names", "medium" if read else "low", unrecognised["unrecognised"],
                          unrecognised["distinct"]))
    questions = report["questions"]
    if questions["total"]:
        fixes.append(_fix("open_questions", "medium" if questions["blocking"] else "low", questions["total"]))
    return sorted(fixes, key=lambda f: (SEVERITY_RANK[f["severity"]], -f.get("share", 0), -f["count"], f["code"]))


def report(parsed: Json, meshes: Any = None, *, size_bytes: int | None = None) -> Json:
    """The `ReadinessReport` of one parsed model (`meshes`: the parser's, so the default run measures as a real
    run does)."""
    header = parsed["header"]
    elements: list[Json] = parsed["elements"]
    spaces = [s for s in parsed["spatial"] if s["kind"] == "space"]
    types = {t["id"]: t for t in parsed["catalogues"]["types"]}
    total = len(elements)
    dictionaries = seed_dictionaries()
    questions, rule_set = _run_questions(parsed, meshes, dictionaries)
    asked = {guid for q in questions for guid in q.get("guids") or []}

    # element counts and base quantities per class
    by_class: dict[str, list[int]] = defaultdict(lambda: [0, 0])
    for e in elements:
        row = by_class[e["ifcClassBase"]]
        row[0] += 1
        row[1] += int(has_base_quantities(e["quantities"]["reported"]))
    with_base = sum(row[1] for row in by_class.values())
    class_rows = [{"ifcClass": cls, "count": count, "withBaseQuantities": base, "baseQuantityShare": round(base / count, 3)}
                  for cls, (count, base) in sorted(by_class.items(), key=lambda item: (-item[1][0], item[0]))]

    proxies = sum(1 for e in elements if e["ifcClassBase"] in PROXY_CLASSES)
    needs_material = {e["id"] for e in elements if _needs_material(e["ifcClassBase"])}
    no_material = _flagged(parsed, "no_material") & needs_material
    untyped = sum(1 for e in elements if not _type_named(e, types))

    # names the seed dictionaries don't recognise (the dictionary editor's own listing, runs no rules)
    rows = names_in_model(parsed, dictionaries, presets.resolution())
    distinct = {(r["field"], r["raw"]) for r in rows}
    unknown: dict[tuple[str, str], Json] = {}
    for r in rows:
        if r["term"] is not None:
            continue
        key = (r["field"], r["raw"])
        entry = unknown.setdefault(key, {"field": r["field"], "name": r["raw"], "count": 0, "readByRules": False})
        entry["count"] += r["count"]
        entry["readByRules"] = entry["readByRules"] or bool(r.get("worthAsking"))
    top_names = sorted(unknown.values(), key=lambda n: (not n["readByRules"], -n["count"], n["field"], n["name"].lower()))

    # storeys
    on_storey = Counter(e.get("storeyId") for e in elements)
    storeys = sorted((s for s in parsed["spatial"] if s["kind"] == "storey"), key=lambda s: s.get("elevation") or 0)
    storey_rows = [{k: v for k, v in (("name", s.get("name")), ("elevation", s.get("elevation"))) if v is not None}
                   | {"elements": on_storey.get(s["id"], 0)} for s in storeys]
    without_storey = sum(1 for e in elements if not e.get("storeyId"))

    # questions of the default run
    kinds = Counter(q["kind"] for q in questions)

    # openings
    openings = parsed.get("openings", [])
    doors_windows = [e for e in elements if e["ifcClassBase"] in DOORS_WINDOWS]
    hosted = {o["fillingId"] for o in openings if o.get("fillingId")}

    # trades
    trades = []
    for trade, classes in TRADES.items():
        members = [e for e in elements if e["ifcClassBase"] in classes]
        rooms = spaces if trade == "finishes" else []
        parts = _unit(members, rooms, needs_material, no_material, types, asked)
        trades.append(trade_score(trade, len(members) + len(rooms), parts))

    measured_classes = TRADES["structure"] | TRADES["walls"] | TRADES["finishes"]
    measured = [e for e in elements if e["ifcClassBase"] in measured_classes]
    open_bodies = sum(1 for e in measured if e["quantities"]["geometry"].get("hasBody") and not _closed(e))

    authoring = (header.get("authoringApp") or {}).get("fullName") or header.get("originatingSystem")
    out: Json = {
        "schemaVersion": SCHEMA_VERSION,
        "scoreRule": SCORE_RULE,
        "engineVersion": __version__,
        "header": {k: v for k, v in (("ifcSchema", header["ifcSchema"]), ("authoringApp", authoring),
                                     ("modelView", header.get("modelView")),
                                     ("sizeBytes", size_bytes if size_bytes is not None else header["source"]["sizeBytes"]))
                   if v is not None},
        "elements": {"total": total, "byClass": class_rows},
        "baseQuantities": _with_share({"elements": with_base}, with_base, total),
        "proxies": _with_share({"count": proxies}, proxies, total),
        "materials": _with_share({"checked": len(needs_material), "missing": len(no_material)}, len(no_material), len(needs_material)),
        "typeNames": _with_share({"missing": untyped}, untyped, total),
        "names": {"distinct": len(distinct), "unrecognised": len(unknown), "top": top_names[:TOP_NAMES]},
        "storeys": {"count": len(storeys), "list": storey_rows, "elementsWithoutStorey": without_storey},
        "questions": {"total": len(questions), "blocking": sum(1 for q in questions if q.get("blocking")),
                      "byKind": [{"kind": k, "count": n} for k, n in sorted(kinds.items(), key=lambda kv: (-kv[1], kv[0]))][:TOP_KINDS],
                      "ruleSet": rule_set, "dictionaries": [d["id"] for d in dictionaries]},
        "openings": {"total": len(openings), "withoutHost": sum(1 for o in openings if not o.get("hostId")),
                     "withoutFilling": sum(1 for o in openings if not o.get("fillingId")),
                     "doorsAndWindows": len(doors_windows),
                     "doorsAndWindowsWithoutOpening": sum(1 for e in doors_windows
                                                          if not e.get("fillsOpeningId") and e["id"] not in hosted)},
        "trades": trades,
    }
    out["fixes"] = _fixes(out, open_bodies, len(measured))
    return out
