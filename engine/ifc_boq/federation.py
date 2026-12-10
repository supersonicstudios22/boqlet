"""
federation.py - several models -> one set of measured elements, measured once (D43, D44).

Core engine: data in, data out. No files, no HTTP, no storage; the caller hands over each
model's measured elements and bounding boxes. One model is a federation of one.

Input, per model: {"id", "fileName", "discipline", "scope", "elements": [MeasuredElement],
"boxes": {guid: (min xyz, max xyz)}, "parsed": ParsedModel, "meshes": {guid: mesh} or None (the
mesh sidecar, geometry.py)}, plus FederationSettings (engine.ts) and the answers to earlier
`overlap` questions.

  1. storeys      levels of different models within storeyTolerance are one level; the name
                  from an architecture model wins, else the most common one
  2. coordinates  where two models disagree on coordinates (the elements both contain under one
                  GlobalId, or their map conversions), the transform between them is measured and
                  asked (`alignment` question, alignment.py, review D-52); answered "align", the
                  later model is compared in the earlier one's frame in every step below (boxes,
                  meshes, openings, rooms), never moved in the model or its quantities (D18). Models
                  whose elements still do not overlap in space at all: a warning
  3. same GUID    one object in several models is kept once: the copy with a measurable body,
                  then the copy of the discipline that owns the object (judged on every copy),
                  then the copy its model owns, then the first model. Copies that disagree in
                  class, type, material, thickness or a quantity beyond the contradiction warn
                  threshold raise a `duplicate_conflict` question per GlobalId (blocking beyond the
                  block threshold); unanswered, that copy is used (review A-18). Parts of a
                  dropped copy are measured on their own (a structural roof's timber girders
                  under the architectural roof GUID)
  4. ownership    an element is taken from its model when the model's discipline owns it or
                  scope.include selects it; scope.exclude always drops it. An element its model
                  does not own is left to the owning model only if that model has an element of
                  the same IFC class in its place; otherwise it is taken here and a warning says so
                  (a hole avoided). A discipline the settings do not list owns everything.
  5. overlaps     taken elements of one IFC class from different models that overlap by
                  duplicateOverlap of the smaller one: one `overlap` question per pair of models
                  and IFC class, blocking unless the settings' overlapBlocking is false (review
                  A-19). The answer names the model to keep, or "both". Unanswered, both are kept
                  and a warning flags a possible double count.
  6. aggregates   an aggregate (a roof made of slabs) some of whose parts were left to another
                  model or excluded loses those parts, and its rolled-up quantities are summed
                  again from the parts kept; one with no part left is left to the other models
  7. links        (link) what one model's elements mean for another's:
                  - a door or window whose host is not taken (left to the structural model, or
                    never hosted) fills the unfilled opening of a taken element in the same place
                  - rooms lie on walls and slabs of other models (faces with the room, room
                    openings, net wall area and skirting from the walls actually taken)
                  - columns and beams of one model passing through walls and slabs of another
                    become `embedded` there

"Overlap" (steps 4 and 5) is the share of the smaller solid inside the other, from the meshes
when both models have the mesh sidecar and both solids are closed; else the share of the smaller
axis-aligned box (loose for long diagonal elements). Rooms across models and embedded elements
across models need the meshes; without them they are skipped and the log says so.
"""
from __future__ import annotations

from collections import Counter, defaultdict
from collections.abc import Callable, Iterable, Iterator
from typing import TYPE_CHECKING, Any, cast

import numpy as np

from . import alignment, geometry
from .expr import fmt
from .geometry import PAD, box_pairs, sweep_pairs
from .log import CalcLog
from .measure import (
    PLANAR_VERTICAL,
    add_embedded,
    contradiction_thresholds,
    face_cut,
    facing_openings,
    keep_face_layers,
    opening_record,
    roll_up_parts,
    set_room_openings,
    side_faces,
)
from .rules import select

if TYPE_CHECKING:
    from .expr import Expr

Json = dict[str, Any]
Pair = tuple[Json, Json]                    # (model, element)
ModelOf = dict[str, Any]                   # element guid -> its model, or None

COORD_MARGIN = 1.0   # m: models whose extents are further apart than this do not overlap
BOX_PREFILTER = 0.02  # box overlap below this share: the solids are not compared
FILL_OVERLAP = 0.5   # a door's box inside an opening's box by this share of the smaller: it fills it
HOSTED = ("IfcDoor", "IfcWindow")


def model_key(models: list[Json], m: Json) -> str:
    """Stable name for a model in question ids and answers: its discipline, or, when two models share a
    discipline, the model's name the API sends (version ids and upload file names change with every new
    version, TF-053; the file name is the fallback without the API)."""
    same = sum(1 for o in models if o["discipline"] == m["discipline"])
    return cast(str, m["discipline"]) if same == 1 else f"{m['discipline']}/{m.get('name') or m['fileName']}"


def owned_by_discipline(settings: Json, discipline: str, el: Json, x: Expr) -> bool:
    discs = settings.get("disciplines", {})
    d = discs.get(discipline)
    if d is None:
        return True
    if d.get("rest"):
        return not any(any(select(s, el, x) for s in o.get("owns", []))
                       for name, o in discs.items() if name != discipline and not o.get("rest"))
    return any(select(s, el, x) for s in d.get("owns", []))


def ratio(a: Any, b: Any) -> float:
    """Overlap of two boxes as a share of the smaller one (boxes padded by PAD)."""
    inter, va, vb = 1.0, 1.0, 1.0
    for i in range(3):
        alo, ahi, blo, bhi = a[0][i] - PAD, a[1][i] + PAD, b[0][i] - PAD, b[1][i] + PAD
        d = min(ahi, bhi) - max(alo, blo)
        if d <= 0:
            return 0.0
        inter *= d
        va *= ahi - alo
        vb *= bhi - blo
    return inter / min(va, vb)


class _Solids:
    """Overlap of two elements of different models: solids when both meshes are there and closed,
    else boxes. Counts which test decided, for the log."""

    def __init__(self, models: list[Json]):
        self.closed: dict[str, set[str]] = {}
        for m in models:
            self.closed[m["id"]] = {e["id"] for e in m["parsed"]["elements"]
                                    if e["quantities"]["geometry"].get("closed", e["quantities"]["geometry"].get("watertight"))}
        self.by_mesh = self.by_box = 0

    def mesh(self, m: Json, g: str) -> Any:
        ms = m.get("meshes")
        return ms.get(g) if ms and g in self.closed[m["id"]] else None

    def ratio(self, ma: Json, ga: str, mb: Json, gb: str) -> float:
        r = ratio(ma["boxes"][ga], mb["boxes"][gb])
        if r < BOX_PREFILTER:
            return r
        a, b = self.mesh(ma, ga), self.mesh(mb, gb)
        small = min(abs(a.volume), abs(b.volume)) if a is not None and b is not None else 0
        v = geometry.shared_volume(a, b) if small > 1e-9 else None
        if v is None:
            self.by_box += 1
            return r
        self.by_mesh += 1
        return v / small


class _Index:
    """Boxes of one model and IFC class, sorted by min x, for nearby-candidate lookups."""

    def __init__(self, items: list[tuple[str, Any]]):
        self.items = sorted(items, key=lambda it: it[1][0][0])

    def near(self, box: Any) -> Iterator[tuple[str, Any]]:
        for g, b in self.items:
            if b[0][0] - PAD > box[1][0] + PAD:
                break
            if b[1][0] + PAD >= box[0][0] - PAD:
                yield g, b


def owning_disciplines(settings: Json, copies: list[Json], x: Expr) -> set[str]:
    """The listed (non-`rest`) disciplines that own an object, judged on every copy of it: a wall the
    architectural copy calls load-bearing concrete is structure's, whatever the structural copy says."""
    return {name for name, d in settings.get("disciplines", {}).items() if not d.get("rest")
            and any(select(s, e, x) for s in d.get("owns", []) for e in copies)}


def owner_rank(settings: Json, discipline: str, owners: set[str]) -> int:
    """2: the model's discipline owns the object (judged on all copies); 1: `rest` or a discipline the
    settings do not list (owns everything); 0: a listed discipline that does not own it."""
    d = settings.get("disciplines", {}).get(discipline)
    if discipline in owners:
        return 2
    return 1 if d is None or d.get("rest") else 0


DUP_NAMES = (("ifc_class", "class"), ("type_name", "type"), ("material", "material"))
DUP_QUANTITIES = (("thickness", "thickness"), ("net_volume", "volume"), ("net_area", "area"), ("length", "length"))


def copy_differences(copies: list[Json], warn: float) -> tuple[list[str], float]:
    """What copies of one GlobalId disagree on (review A-18): class, type, material when every copy that has
    one differs, thickness and quantities by more than `warn` (larger / smaller - 1). Returns the fields and the
    largest quantity spread. A value only one copy has (no body, no material) is not a disagreement. An
    aggregate's quantities are the sum of its parts, which differ by discipline (the architectural roof's slabs,
    the structural roof's girders) and are compared under their own GlobalIds, so aggregates compare names only."""
    fields: list[str] = []
    spread = 0.0
    for key, label in DUP_NAMES:
        if len({e.get(key) for e in copies if e.get(key) is not None}) > 1:
            fields.append(label)
    if any(e.get("child_guids") for e in copies):
        return fields, spread
    for key, label in DUP_QUANTITIES:
        vals = [abs(e[key]) for e in copies if isinstance(e.get(key), (int, float))]
        if len(vals) < 2 or max(vals) <= 1e-9:
            continue
        s = max(vals) / min(vals) - 1 if min(vals) > 1e-9 else float("inf")
        if s > warn:
            fields.append(label)
            spread = max(spread, s)
    return fields, spread


def duplicate_question(g: str, cs: list[Pair], best: Pair, fields: list[str], blocking: bool,
                       keys: dict[str, str]) -> Json:
    """`duplicate_conflict:{guid}`: one object in several models whose copies disagree; the answer names the
    model whose copy is measured. Suggestion: the copy kept unanswered (the owning discipline's)."""
    e0 = best[1]
    name = e0.get("type_name") or e0.get("name") or g
    copies = [{"model": keys[m["id"]], "ifcClass": e["ifc_class"], "typeName": e.get("type_name"),
               "material": e.get("material_raw") or e.get("material"), "thickness": e.get("thickness"),
               "volume": e.get("net_volume"), "area": e.get("net_area"), "length": e.get("length")}
              for m, e in sorted(cs, key=lambda me: keys[me[0]["id"]])]
    shown = {"class": "ifcClass", "type": "typeName", "material": "material", "thickness": "thickness",
             "volume": "volume", "area": "area", "length": "length"}
    units = {"thickness": " m", "volume": " m3", "area": " m2", "length": " m"}

    def text(c: Json) -> str:
        out = []
        for f in fields:
            v = c[shown[f]]
            number = isinstance(v, (int, float)) and not isinstance(v, bool)
            out.append("-" if v is None else f"{fmt(round(v, 3))}{units[f]}" if number else f"'{v}'")
        return f"{c['model']} {', '.join(out)}"
    kept = keys[best[0]["id"]]
    msg = (f"{e0['ifc_class']} '{name}' ({g}) is in {len(cs)} models under one GlobalId, and the copies differ in "
           f"{', '.join(fields)}: {'; '.join(text(c) for c in copies)}. Which copy should be measured? "
           f"Unanswered, the {kept} copy is used.")
    return {"id": f"duplicate_conflict:{g}", "kind": "duplicate_conflict", "blocking": blocking, "guids": [g],
            "occurrences": 1, "code": "question.duplicate_conflict",
            "params": {"name": name, "ifcClass": e0["ifc_class"], "guid": g, "fields": fields, "copies": copies,
                       "kept": kept, "count": len(cs)},
            "message": msg, "suggestion": kept,
            "answer": {"kind": "choice", "options": [
                {"value": c["model"], "label": f"Use the {c['model']} copy", "recommended": c["model"] == kept}
                for c in copies]}}


def _counterparts(models: list[Json], settings: Json, solids: _Solids) -> Callable[[Json, Json, Json, Any], str | None]:
    """`counterpart(owner, m, e, box)`: the element of the `owner` model in the place of `m`'s element `e`, if any."""
    index: dict[tuple[str, str], _Index] = {}
    for m in models:
        groups: defaultdict[str, list[tuple[str, Any]]] = defaultdict(list)
        for e in m["elements"]:
            if e["guid"] in m["boxes"]:
                groups[e["ifc_class"]].append((e["guid"], m["boxes"][e["guid"]]))
        for cls, items in groups.items():
            index[(m["id"], cls)] = _Index(items)

    def counterpart(owner: Json, m: Json, e: Json, box: Any) -> str | None:
        idx = index.get((owner["id"], e["ifc_class"]))
        if idx is None or box is None:
            return None
        return next((g for g, b in idx.near(box)
                     if solids.ratio(m, e["guid"], owner, g) >= settings.get("duplicateOverlap", 0.5)), None)
    return counterpart


def _left_to_owners(models: list[Json], settings: Json, x: Expr, keep_copy: dict[str, str]) -> dict[tuple[str, str], str]:
    """(model id, guid) -> the owner's element in its place, for every element step 4 leaves to the model of the
    discipline that owns it, with the models where they are compared. No log, no report: the alignment question
    asks it of both frames (BUG-037)."""
    counterpart = _counterparts(models, settings, _Solids(models))
    left: dict[tuple[str, str], str] = {}
    for m in models:
        scope = m.get("scope") or {}
        for e in m["elements"]:
            g = e["guid"]
            if g in keep_copy or any(select(s, e, x) for s in scope.get("exclude", [])):
                continue
            if owned_by_discipline(settings, m["discipline"], e, x) or any(select(s, e, x) for s in scope.get("include", [])):
                continue
            box = m["boxes"].get(g)
            for o in models:
                if o is not m and owned_by_discipline(settings, o["discipline"], e, x):
                    c = counterpart(o, m, e, box)
                    if c:
                        left[(m["id"], g)] = c
                        break
    return left


def _alignment_effect(source: list[Json], compared: list[Json], settings: Json, x: Expr, answers: dict[str, Any],
                      keys: dict[str, str], keep_copy: dict[str, str], questions: list[Json]) -> None:
    """What answering "align" does to the BoQ (BUG-037): each open `alignment` question names (`guids`, so the
    pipeline lists the lines they feed) the elements of its two models that are taken as modelled and left to
    their owner's model once aligned, or the other way round, with their number in `params.affected` and the
    message saying so. With several alignments open they are all taken as answered "align"."""
    asked = [q for q in questions if q["kind"] == "alignment"]
    if not asked:
        return
    aligned = alignment.align(source, settings, {**answers, **{q["id"]: "align" for q in asked}}, keys, CalcLog(), [])
    now, then = (_left_to_owners(ms, settings, x, keep_copy) for ms in (compared, aligned))
    moved = [key for m in source for e in m["elements"] for key in [(m["id"], e["guid"])] if (key in now) != (key in then)]
    for q in asked:
        guids = [g for mid, g in moved if mid in q["modelIds"]]
        q["params"]["affected"] = len(guids)
        q["message"] = alignment.message(q["params"])
        if guids:
            q["guids"] = guids


def combine(models: list[Json], settings: Json, x: Expr, log: CalcLog, answers: dict[str, Any] | None = None,
            resolution: Json | None = None) -> tuple[list[Json], list[Json], list[Json], list[Json]]:
    """Returns (elements, reports, questions, warnings). `resolution`: the resolution settings, whose
    contradiction thresholds also judge copies of one GlobalId that disagree."""
    answers = answers if answers is not None else {}
    questions: list[Json] = []
    warnings: list[Json] = []
    reports: dict[str, Json] = {m["id"]: {"id": m["id"], "fileName": m["fileName"], "discipline": m["discipline"],
                         "elements": len(m["elements"]), "taken": 0, "leftToOthers": 0, "excludedByScope": 0,
                         "duplicates": 0, "takenWithoutOwner": 0} for m in models}
    keys = {m["id"]: model_key(models, m) for m in models}
    federated = len(models) > 1
    source = models
    if federated:
        log.info("match", "federation: " + "; ".join(f"{m['fileName']} as {m['discipline']} ({len(m['elements'])} elements)"
                                                     for m in models),
            code="log.federation.models", params=dict(
                models=[{'name': m['fileName'], 'discipline': m['discipline'], 'elements': len(m['elements'])} for m in models],
            ))
        _storeys(models, settings, log, warnings)
        models = alignment.align(models, settings, answers, keys, log, questions)    # comparison views (D-52)
        _coordinates(models, log, warnings)
    by_id = {m["id"]: m for m in models}
    solids = _Solids(models)

    # 3. same GUID in several models ---------------------------------------------------
    copies: defaultdict[str, list[Pair]] = defaultdict(list)
    for m in models:
        for e in m["elements"]:
            copies[e["guid"]].append((m, e))
    keep_copy: dict[str, str] = {}             # guid -> model id kept
    warn, block = contradiction_thresholds(resolution)
    for g, cs in copies.items():
        if len(cs) == 1:
            continue
        owners = owning_disciplines(settings, [e for _, e in cs], x)

        def score(me: Pair, owners: set[str] = owners) -> tuple[bool, int, bool, int]:
            m, e = me
            body = any(e.get(k) is not None for k in ("net_volume", "net_area", "length")) or bool(e.get("child_guids"))
            return (body, owner_rank(settings, m["discipline"], owners), owned_by_discipline(settings, m["discipline"], e, x),
                    -models.index(m))
        best = max(cs, key=score)
        fields, spread = copy_differences([e for _, e in cs], warn)
        if fields:
            qid = f"duplicate_conflict:{g}"
            ans = answers.get(qid)
            chosen = next((me for me in cs if keys[me[0]["id"]] == ans), None)
            if chosen is not None:
                best = chosen
                best[1]["decisions"] = [*(best[1].get("decisions") or ()), qid]    # named on the trace (A-06)
                log.info("decision", f"{best[1].get('name') or g}: the copies differ ({', '.join(fields)}); the "
                                     f"{ans} copy is used (answer)", guid=g,
                    code="log.decision.duplicate_copy", params=dict(name=best[1].get('name') or g, model=ans, fields=fields))
            else:
                questions.append(duplicate_question(g, cs, best, fields, spread > block, keys))
                # E-10 (N-13): while it is open, the lines the kept copy feeds are "to confirm" (as contradictions, A-05)
                best[1]["contradictions"] = [*(best[1].get("contradictions") or ()), qid]
                log.warn("match", questions[-1]["message"], guid=g,
                    code="log.federation.duplicate_conflict", params=questions[-1]["params"])   # the question's (E-15)
        keep_copy[g] = best[0]["id"]
        dropped = [m for m, _ in cs if m is not best[0]]
        for m in dropped:
            reports[m["id"]]["duplicates"] += 1
        log.detail("match", f"{best[1].get('name') or g}: same GlobalId in {len(cs)} models; kept from "
                            f"{best[0]['fileName']}, dropped from {', '.join(m['fileName'] for m in dropped)}", guid=g,
            code="log.federation.duplicate", params=dict(
                name=best[1].get('name') or g, count=len(cs), kept=best[0]['fileName'],
                dropped=[m['fileName'] for m in dropped],
            ))

    # 4. ownership ------------------------------------------------------------------------
    counterpart = _counterparts(models, settings, solids)

    taken: list[Pair] = []
    holes: defaultdict[tuple[str, str, tuple[str, ...]], list[str]] = defaultdict(list)
    for m in models:
        scope = m.get("scope") or {}
        mine = {e["guid"]: e for e in m["elements"]}

        def whole_owned(e: Json, depth: int = 0, mine: dict[Any, Json] = mine, m: Json = m) -> bool:
            """A part of an aggregate this model owns (a curtain wall's mullions, a stair's stringers)."""
            p = mine.get(e.get("parent_guid"))
            return p is not None and depth < 20 and (owned_by_discipline(settings, m["discipline"], p, x)
                                                     or whole_owned(p, depth + 1, mine, m))
        for e in m["elements"]:
            g = e["guid"]
            if g in keep_copy and keep_copy[g] != m["id"]:
                continue
            if any(select(s, e, x) for s in scope.get("exclude", [])):
                reports[m["id"]]["excludedByScope"] += 1
                log.detail("match", f"{e.get('name') or g}: excluded by the scope of {m['fileName']}", guid=g,
                    code="log.federation.scope", params=dict(name=e.get('name') or g, fileName=m['fileName']))
                continue
            own = owned_by_discipline(settings, m["discipline"], e, x) or any(select(s, e, x) for s in scope.get("include", []))
            if own or g in keep_copy or not federated:
                taken.append((m, e))
                continue
            owner_models = [o for o in models if o is not m and owned_by_discipline(settings, o["discipline"], e, x)]
            box = m["boxes"].get(g)
            hit = next(((o, c) for o in owner_models for c in [counterpart(o, m, e, box)] if c), None)
            if hit:
                reports[m["id"]]["leftToOthers"] += 1
                log.detail("match", f"{e.get('name') or g} ({e['ifc_class']}): left to {hit[0]['fileName']} "
                                    f"({hit[0]['discipline']}), which has it as {hit[1]}", guid=g,
                    code="log.federation.owner", params=dict(
                        name=e.get('name') or g, ifcClass=e['ifc_class'], fileName=hit[0]['fileName'],
                        discipline=hit[0]['discipline'], match=hit[1],
                    ))
                continue
            taken.append((m, e))
            if owner_models and whole_owned(e):
                log.detail("match", f"{e.get('name') or g} ({e['ifc_class']}): taken with the aggregate it is part of", guid=g,
                    code="log.federation.aggregate_part", params=dict(name=e.get('name') or g, ifcClass=e['ifc_class']))
            elif owner_models:
                reports[m["id"]]["takenWithoutOwner"] += 1
                holes[(m["id"], e["ifc_class"], tuple(o["discipline"] for o in owner_models))].append(g)
    for (mid, cls, owner_discs), guids in sorted(holes.items()):
        msg = (f"{len(guids)} {cls} taken from {by_id[mid]['fileName']} ({by_id[mid]['discipline']}): "
               f"{' / '.join(owner_discs)} owns them, but its model has nothing in their place.")
        # the class, the model and its discipline, and who owns them (review E-15): the text in any language
        hole = {"count": len(guids), "ifcClass": cls, "fileName": by_id[mid]["fileName"],
                "discipline": by_id[mid]["discipline"], "owners": list(owner_discs)}
        warnings.append({"code": "federation_hole", "message": msg, "guids": guids, "params": hole})
        log.warn("match", msg,
            code="log.federation.missing_owner", params=hole)

    # parts of a dropped copy have no parent in the combined set: measure them on their own
    kept_guids = {e["guid"] for _, e in taken}
    for m, e in taken:
        p = e.get("parent_guid")
        if p and p in keep_copy and keep_copy[p] != m["id"]:
            log.detail("match", f"{e.get('name') or e['guid']}: its parent {p} was kept from "
                                f"{by_id[keep_copy[p]]['fileName']}; measured on its own", guid=e["guid"],
                code="log.federation.detached_part", params=dict(
                    name=e.get('name') or e['guid'], parent=p, fileName=by_id[keep_copy[p]]['fileName'],
                ))
            e["parent_guid"] = None
        elif p and p not in kept_guids:
            e["parent_guid"] = None

    # 5. overlaps between models -------------------------------------------------------------
    if federated:
        taken = _overlaps(taken, keys, by_id, settings, answers, questions, warnings, log, solids)
        if solids.by_mesh or solids.by_box:
            log.info("match", f"overlap tests between models: {solids.by_mesh} by solid intersection"
                              + (f", {solids.by_box} by bounding boxes (no closed mesh)" if solids.by_box else ""),
                code="log.federation.overlap_method", params=dict(byMesh=solids.by_mesh, byBox=solids.by_box))

    # 6. aggregates that lost parts ------------------------------------------------------------
    if federated:
        taken = _reroll(taken, models, reports, log)
        link([e for _, e in taken], models, log, warnings)

    for m, _ in taken:
        reports[m["id"]]["taken"] += 1
    if federated:
        for r in reports.values():
            log.info("match", f"{r['fileName']} ({r['discipline']}): {r['taken']} of {r['elements']} elements taken"
                              + "".join(f", {n} {label}" for n, label in (
                                  (r["leftToOthers"], "left to other models"), (r["duplicates"], "duplicate GlobalIds"),
                                  (r["excludedByScope"], "excluded by scope"),
                                  (r["takenWithoutOwner"], "taken although another discipline owns them")) if n),
                code="log.federation.model_report", params=dict(
                    fileName=r['fileName'], discipline=r['discipline'], taken=r['taken'],
                    elements=r['elements'], leftToOthers=r['leftToOthers'], duplicates=r['duplicates'],
                    excludedByScope=r['excludedByScope'], takenWithoutOwner=r['takenWithoutOwner'],
                ))
    _alignment_effect(source, models, settings, x, answers, keys, keep_copy, questions)
    return [e for _, e in taken], [reports[m["id"]] for m in models], questions, warnings


def _storeys(models: list[Json], settings: Json, log: CalcLog, warnings: list[Json]) -> None:
    tol = settings.get("storeyTolerance", 0.25)
    levels: list[tuple[Any, Any, Json]] = []            # (elevation, name, model)
    for m in models:
        seen: dict[Any, Any] = {}
        for e in m["elements"]:
            if e.get("storey") is not None and e.get("storey_elevation") is not None:
                seen[e["storey"]] = e["storey_elevation"]
        levels += [(z, n, m) for n, z in seen.items()]
    levels.sort(key=lambda t: t[0])
    clusters: list[list[tuple[Any, Any, Json]]] = []
    cur: list[tuple[Any, Any, Json]] = []
    for lv in levels:
        if cur and lv[0] - cur[0][0] > tol:
            clusters.append(cur)
            cur = []
        cur.append(lv)
    if cur:
        clusters.append(cur)
    rename: dict[tuple[str, Any], tuple[Any, Any]] = {}  # (model id, name) -> (name, elevation)
    for c in clusters:
        arch = [lv for lv in c if lv[2]["discipline"] == "architecture"]
        name = (arch[0][1] if arch else Counter(lv[1] for lv in c).most_common(1)[0][0])
        z = next(lv[0] for lv in c if lv[1] == name)
        for lv in c:
            rename[(lv[2]["id"], lv[1])] = (name, z)
            if lv[1] != name:
                log.info("match", f"storey '{lv[1]}' ({fmt(lv[0])} m) of {lv[2]['fileName']} is '{name}' ({fmt(z)} m)",
                    code="log.federation.aligned_storey", params=dict(
                        source=lv[1], sourceElevation=lv[0], fileName=lv[2]['fileName'], target=name,
                        targetElevation=z,
                    ))
    names: defaultdict[Any, set[Any]] = defaultdict(set)
    for (_mid, n), (canon, _) in rename.items():
        names[n].add(canon)
    for n, canon in names.items():
        if len(canon) > 1:
            msg = f"storey name '{n}' is used at different levels in different models ({', '.join(sorted(canon))})"
            warnings.append({"code": "federation_storeys", "message": msg, "params": {"name": n, "levels": sorted(canon)}})
            log.warn("match", msg,
                code="log.federation.storey_warning", params=dict(name=n, levels=sorted(canon)))
    for m in models:
        for e in m["elements"]:
            r = rename.get((m["id"], e.get("storey")))
            if r:
                e["storey"], e["storey_elevation"] = r


def _coordinates(models: list[Json], log: CalcLog, warnings: list[Json]) -> None:
    ext: dict[str, tuple[list[Any], list[Any]]] = {}
    for m in models:
        bs = list(m["boxes"].values())
        if bs:
            ext[m["id"]] = ([min(b[0][i] for b in bs) for i in range(3)], [max(b[1][i] for b in bs) for i in range(3)])
    ids = list(ext)
    for i, a in enumerate(ids):
        for b in ids[i + 1:]:
            A, B = ext[a], ext[b]
            if any(min(A[1][k], B[1][k]) + COORD_MARGIN < max(A[0][k], B[0][k]) for k in range(3)):
                ma = next(m for m in models if m["id"] == a)
                mb = next(m for m in models if m["id"] == b)
                msg = (f"{ma['fileName']} and {mb['fileName']} do not overlap in space: different coordinate systems? "
                       f"Duplicates and overlaps between them cannot be found.")
                warnings.append({"code": "federation_coordinates", "message": msg,
                                 "params": {"first": ma["fileName"], "second": mb["fileName"]}})
                log.warn("match", msg,
                    code="log.federation.coordinate_warning", params=dict(first=ma["fileName"], second=mb["fileName"]))


def _overlaps(taken: list[Pair], keys: dict[str, str], by_id: dict[str, Json], settings: Json, answers: dict[str, Any],
              questions: list[Json], warnings: list[Json], log: CalcLog, solids: _Solids) -> list[Pair]:
    thr = settings.get("duplicateOverlap", 0.5)
    groups: defaultdict[str, list[tuple[Json, Json, Any]]] = defaultdict(list)
    for m, e in taken:
        if e["guid"] in m["boxes"]:
            groups[e["ifc_class"]].append((m, e, m["boxes"][e["guid"]]))
    pairs: defaultdict[tuple[str, str, str], list[Pair]] = defaultdict(list)   # (key a, key b, class) -> [(ea, eb)]
    for items in groups.values():
        items.sort(key=lambda t: t[2][0][0])
        boxes = [box for _, _, box in items]
        for i, j in (box_pairs(boxes) if thr > 0 else sweep_pairs(boxes)):
            (ma, ea, _), (mb, eb, _) = items[i], items[j]
            if ma is mb or solids.ratio(ma, ea["guid"], mb, eb["guid"]) < thr:
                continue
            ka, kb = sorted([keys[ma["id"]], keys[mb["id"]]])
            first, second = (ea, eb) if keys[ma["id"]] == ka else (eb, ea)
            pairs[(ka, kb, ea["ifc_class"])].append((first, second))
    drop: set[str] = set()
    for (ka, kb, cls), ps in sorted(pairs.items()):
        qid = f"overlap:{ka}|{kb}:{cls}"
        guids = sorted({e["guid"] for p in ps for e in p})
        ans = answers.get(qid)
        if ans in (ka, kb):
            lose = 1 if ans == ka else 0
            drop |= {p[lose]["guid"] for p in ps}
            log.info("decision", f"overlap {ka} / {kb} on {len(ps)} {cls}: kept from {ans}",
                code="log.decision.overlap_owner", params=dict(first=ka, second=kb, count=len(ps), ifcClass=cls, model=ans))
            continue
        if ans == "both":
            log.info("decision", f"overlap {ka} / {kb} on {len(ps)} {cls}: both kept (answer)",
                code="log.decision.overlap_both", params=dict(first=ka, second=kb, count=len(ps), ifcClass=cls))
            continue
        msg = (f"{len(ps)} {cls} appear in both the {ka} and the {kb} model (overlapping by {int(thr * 100)}% or more). "
               f"Which model should provide them?")
        questions.append({"id": qid, "kind": "overlap", "blocking": settings.get("overlapBlocking", True) is not False,
                          "guids": guids, "occurrences": len(ps),
                          "code": "question.overlap", "params": {"first": ka, "second": kb, "count": len(ps), "ifcClass": cls,
                                                               "percent": int(thr * 100)},
                          "message": msg, "suggestion": "both",
                          "answer": {"kind": "choice", "options": [
                              {"value": ka, "label": f"Take them from {ka}"}, {"value": kb, "label": f"Take them from {kb}"},
                              {"value": "both", "label": "Keep both (they are different objects)"}]}})
        warnings.append({"code": "federation_overlap", "message": f"{len(ps)} {cls} may be counted twice ({ka} and {kb}).",
                         "guids": guids, "params": {"first": ka, "second": kb, "count": len(ps), "ifcClass": cls}})
        log.warn("match", msg,
            code="log.federation.overlap", params=dict(
                first=ka, second=kb, count=len(ps), ifcClass=cls, percent=int(thr * 100),
            ))
    return [(m, e) for m, e in taken if e["guid"] not in drop]


def _reroll(taken: list[Pair], models: list[Json], reports: dict[str, Json], log: CalcLog) -> list[Pair]:
    """Step 6: aggregates whose parts were left to other models, excluded or dropped."""
    kept = {e["guid"] for _, e in taken}
    own = {m["id"]: {e["guid"] for e in m["elements"]} for m in models}
    has_body = {e["guid"] for m, e in taken for pe in [_parsed_index(m).get(e["guid"])]
                if pe and pe["quantities"]["geometry"].get("hasBody")}
    changed: set[str] = set()
    emptied: set[str] = set()
    for m, e in taken:
        gone = [c for c in e.get("child_guids", []) if c in own[m["id"]] and c not in kept]
        if not gone:
            continue
        e["child_guids"] = [c for c in e["child_guids"] if c not in gone]
        if e["guid"] in has_body:
            continue
        if not e["child_guids"]:
            emptied.add(e["guid"])
            reports[m["id"]]["leftToOthers"] += 1
            log.detail("match", f"{e.get('name') or e['guid']} ({e['ifc_class']}): all {len(gone)} of its parts are measured "
                                f"elsewhere or excluded; left to the other models", guid=e["guid"],
                code="log.federation.aggregate_excluded", params=dict(
                    name=e.get('name') or e['guid'], ifcClass=e['ifc_class'], omitted=len(gone),
                ))
            continue
        changed.add(e["guid"])
        if e["provenance"].get("net_volume") == "derived":
            e["net_volume"] = e["gross_volume"] = None
        if e["provenance"].get("net_area") == "derived":
            e["net_area"] = e["gross_area"] = e["footprint_area"] = e["developed_area"] = None
            e["faces"] = []
        log.detail("match", f"{e.get('name') or e['guid']} ({e['ifc_class']}): {len(gone)} of its parts are measured "
                            f"elsewhere or excluded; its quantities are summed again from the {len(e['child_guids'])} kept",
                   guid=e["guid"],
            code="log.federation.aggregate_resummed", params=dict(
                name=e.get('name') or e['guid'], ifcClass=e['ifc_class'], omitted=len(gone),
                kept=len(e['child_guids']),
            ))
    if changed:
        roll_up_parts([e for _, e in taken], has_body, log, only=changed)
        log.info("match", f"{len(changed)} aggregate(s) re-summed from the parts kept after federation",
            code="log.federation.aggregate_summary", params=dict(count=len(changed)))
    return [(m, e) for m, e in taken if e["guid"] not in emptied]


def _parsed_index(m: Json) -> dict[str, Json]:
    if "_parsed_index" not in m:
        m["_parsed_index"] = {e["id"]: e for e in m["parsed"]["elements"]}
    return cast("dict[str, Json]", m["_parsed_index"])


def link(taken: list[Json], models: list[Json], log: CalcLog, warnings: list[Json]) -> None:
    """Step 7, on the combined elements (each carries model_id): fillings to hosts, rooms to the
    elements they lie on, elements passing through others, across models."""
    by_id = {m["id"]: m for m in models}
    tk = {e["guid"]: e for e in taken}
    model_of: ModelOf = {e["guid"]: by_id.get(e.get("model_id")) for e in taken}
    fills = _fill_openings(taken, tk, model_of, models, log, warnings)
    no_mesh = [m["fileName"] for m in models if not m.get("meshes")]
    if no_mesh:
        log.warn("match", f"no meshes for {', '.join(no_mesh)}: rooms on other models' walls and elements passing "
                          f"through other models' elements are not linked",
            code="log.federation.missing_meshes", params=dict(models=no_mesh))
    _rooms_across(taken, tk, model_of, fills, log)
    _embedded_across(taken, tk, model_of, log)
    _footings_across(taken, model_of, log)


def _fill_openings(taken: list[Json], tk: dict[str, Json], model_of: ModelOf, models: list[Json], log: CalcLog,
                   warnings: list[Json]) -> dict[str, Json]:
    """Doors and windows whose host is not taken -> the unfilled opening of another model's taken
    element in the same place. Returns {opening guid: filling element}."""
    fills: dict[str, Json] = {}                                  # opening guid -> filling element
    openings: list[Pair] = []                                     # (host element, parsed opening)
    for e in taken:
        m = model_of[e["guid"]]
        if m is None or not e.get("openings"):
            continue
        for o in m["parsed"]["openings"]:
            if o.get("hostId") == e["guid"] and o.get("bboxMin"):
                openings.append((e, o))
    # hosts left to another model, and fillings never hosted that are not part of an aggregate
    # (a curtain wall's doors); only the first are a problem when nothing is found
    stray = [e for e in taken if e["ifc_class"] in HOSTED and e.get("host_guid") not in tk
             and (e.get("host_guid") or not e.get("parent_guid"))
             and model_of[e["guid"]] is not None and e["guid"] in model_of[e["guid"]]["boxes"]]
    matched = 0
    unhosted: list[str] = []
    for d in stray:
        box = model_of[d["guid"]]["boxes"][d["guid"]]
        best = max(((ratio(box, (o["bboxMin"], o["bboxMax"])), h, o) for h, o in openings
                    if (not o.get("fillingId") or o["fillingId"] not in tk) and o["id"] not in fills
                    and model_of[h["guid"]] is not model_of[d["guid"]]), default=None, key=lambda t: t[0])
        if best is None or best[0] < FILL_OVERLAP:
            if d.get("host_guid"):
                unhosted.append(d["guid"])
            continue
        _, h, o = best
        fills[o["id"]] = d
        old = d.get("host_guid")
        d["host_guid"] = h["guid"]
        rec = opening_record({**o, "fillingId": d["guid"], "fillingClass": d["ifc_class"]}, h.get("thickness"))
        h["openings"] = [rec if x.get("guid") == o["id"] else x for x in h["openings"]]
        matched += 1
        log.detail("match", f"{d.get('name') or d['guid']} ({d['ifc_class']}, {model_of[d['guid']]['fileName']}) fills opening "
                            f"{o['id']} of {h.get('name') or h['guid']} ({model_of[h['guid']]['fileName']})"
                            + (f"; its own host {old} is not taken" if old else ""), guid=d["guid"],
            code="log.federation.linked_opening", params=dict(
                name=d.get('name') or d['guid'], ifcClass=d['ifc_class'],
                fileName=model_of[d['guid']]['fileName'], opening=o['id'], host=h.get('name') or h['guid'],
                hostFileName=model_of[h['guid']]['fileName'], oldHost=old,
            ))
    if matched:
        log.info("match", f"{matched} door(s) / window(s) placed in openings of another model's elements",
            code="log.federation.opening_summary", params=dict(count=matched))
    if unhosted:
        msg = (f"{len(unhosted)} door(s) / window(s) lost their host to another model, which has no opening in "
               f"their place (the wall may be uncut in the model that provides it)")
        warnings.append({"code": "federation_unhosted", "message": msg, "guids": unhosted,
                         "params": {"count": len(unhosted)}})
        log.warn("match", msg,
            code="log.federation.unhosted", params=dict(count=len(unhosted)))
    return fills


def _rooms_across(taken: list[Json], tk: dict[str, Json], model_of: ModelOf, fills: dict[str, Json], log: CalcLog) -> None:
    rooms = [e for e in taken if e["family"] == "space"]
    if not rooms:
        return
    names = {r["guid"]: (r.get("type_name") or r.get("name"), r.get("space_type")) for r in rooms}
    solids: defaultdict[str, dict[str, Any]] = defaultdict(dict)  # model id -> {space id: room index}
    for r in rooms:
        m = model_of[r["guid"]]
        mesh = (m.get("meshes") or {}).get(r["guid"]) if m else None
        if mesh is not None:
            solids[m["id"]][r["guid"]] = geometry.room_index(mesh)
    linked = 0
    if solids:
        for e in taken:
            m = model_of[e["guid"]]
            if m is None or not m.get("meshes") or e["guid"] not in m["meshes"]:
                continue
            pe = _parsed_index(m).get(e["guid"])
            g = pe["quantities"]["geometry"] if pe else {}
            if not g.get("sides") or not g.get("obbAxes") or e.get("net_area") is None:
                continue
            others = {sid: ix for mid, rs in solids.items() if mid != m["id"] for sid, ix in rs.items()}
            if not others:
                continue
            axis, obb = g["sides"]["axis"], g["obbAxes"]
            if m.get("rotation") is not None:                   # an aligned model turned for the comparison (D-52)
                axis, obb = (m["rotation"] @ np.asarray(axis, dtype=float)).tolist(),                     [(m["rotation"] @ np.asarray(a, dtype=float)).tolist() for a in obb]
            new = geometry.side_contacts(m["meshes"][e["guid"]], axis, obb, others)
            if not new:
                continue
            contacts = [c for c in g.get("contacts", []) if c["spaceId"] in tk] + new
            labels = ("a", "b") if e["ifc_class"] in PLANAR_VERTICAL else ("top", "bottom")
            faces = side_faces(g["sides"], contacts, labels, sum(o["area"] or 0 for o in e.get("openings", [])),
                               names, e.get("is_external"), face_cut(g)[0])
            keep_face_layers(e.get("faces") or [], faces)
            e["faces"] = faces
            e["spaces"] = sorted(set(e.get("spaces") or []) | {c["spaceId"] for c in new})
            linked += 1
            log.detail("match", f"{e.get('name') or e['guid']} ({m['fileName']}): "
                                + ", ".join(f"{names[c['spaceId']][0] or c['spaceId']} on side {c['side']} {fmt(round(c['area'], 3))} m2"
                                            for c in new), guid=e["guid"],
                code="log.federation.room_contact", params=dict(
                    name=e.get('name') or e['guid'], fileName=m['fileName'],
                    # each room by its name (review E-15), its GlobalId when it has none
                    contacts=[{**c, "room": names[c["spaceId"]][0] or c["spaceId"], "area": round(c["area"], 3)}
                              for c in new],
                ))
    if linked:
        log.info("match", f"{linked} element(s) bound rooms of another model",
            code="log.federation.room_summary", params=dict(count=linked))
    # every room: bounded by the elements taken, openings in those elements
    bounding: defaultdict[str, set[str]] = defaultdict(set)
    for e in taken:
        for f in e.get("faces", []):
            if f.get("space") in names:
                bounding[f["space"]].add(e["guid"])
    for r in rooms:
        m = model_of[r["guid"]]
        sp: Json = next((s for s in m["parsed"]["spatial"] if s["id"] == r["guid"]), {}) if m else {}
        r["bounded_by"] = sorted(bounding.get(r["guid"], ()))
        ops: list[Json] = []
        for h in r["bounded_by"]:
            hm = model_of[h]
            for o in (hm["parsed"]["openings"] if hm else []):
                if o.get("hostId") == h:
                    d = fills.get(o["id"])
                    ops.append({**o, "fillingId": d["guid"], "fillingClass": d["ifc_class"]} if d else o)
        set_room_openings(r, facing_openings(sp.get("geometry") or {}, ops))


def _near(box: Any, boxes: dict[str, Any], guids: Iterable[str], margin: float) -> list[str]:
    """The guids among `guids` whose box (in `boxes`) comes within `margin` of `box`."""
    lo, hi = np.asarray(box[0], dtype=float) - margin, np.asarray(box[1], dtype=float) + margin
    return [g for g in guids if g in boxes and np.all(np.asarray(boxes[g][1]) >= lo) and np.all(np.asarray(boxes[g][0]) <= hi)]


def _footings_across(taken: list[Json], model_of: ModelOf, log: CalcLog) -> None:
    """E-03: a footing's faces standing up less the part against another model's taken closed solid (a wall,
    a slab, a footing of the other model), as the parser deducts the part against its own model's solids.
    The faces are tested against the footing's own model's solids first, so a point against both counts
    once; only footings measured from their mesh change. Needs both models' meshes."""
    solids: dict[str, list[str]] = defaultdict(list)           # model id -> taken closed contact solids
    models: dict[str, Json] = {}
    for e in taken:
        m = model_of[e["guid"]]
        if e["ifc_class"] not in geometry.CONTACT_CLASSES or m is None or not m.get("meshes") or e["guid"] not in m["meshes"]:
            continue
        pe = _parsed_index(m).get(e["guid"])
        if pe and pe["quantities"]["geometry"].get("closed"):
            solids[m["id"]].append(e["guid"])
            models[m["id"]] = m
    if len(solids) < 2:
        return
    margin = 2 * geometry.CONTACT_OUT
    for e in taken:
        m = model_of[e["guid"]]
        if (e["ifc_class"] != "IfcFooting" or m is None or (e.get("provenance") or {}).get("vertical_face_area") != "geometry"
                or e["guid"] not in solids.get(m["id"], ()) or e["guid"] not in m["boxes"]):
            continue
        box = m["boxes"][e["guid"]]
        others = [(o, models[mid]) for mid, gs in solids.items() if mid != m["id"]
                  for o in _near(box, models[mid]["boxes"], gs, margin)]
        if not others:
            continue
        idx = _parsed_index(m)
        own = [i for i in _near(box, m["boxes"], (x for x in idx if x != e["guid"]), margin)
               if idx[i]["ifcClassBase"] in geometry.CONTACT_CLASSES and i in m["meshes"]
               and idx[i]["quantities"]["geometry"].get("closed")]
        f = geometry.vertical_faces(m["meshes"][e["guid"]], [m["meshes"][i] for i in own] + [om["meshes"][o] for o, om in others])
        against = [(o, om, a) for (o, om), a in zip(others, f["by"][len(own):]) if a > 0]
        if not against:
            continue
        own_contact = sum(f["by"][:len(own)])
        before = e["vertical_face_area"]
        e["vertical_face_area"] = max(0.0, f["area"] - f["contact"])
        names = {o: (_parsed_index(om).get(o) or {}).get("name") or o for o, om, _ in against}
        bit = (f"vertical faces {fmt(round(f['area'], 3))} m2"
               + (f" less {fmt(round(own_contact, 3))} m2 against elements of its own model" if own_contact > 0 else "")
               + "".join(f" less {fmt(round(a, 3))} m2 against {names[o]} ({om['fileName']})" for o, om, a in against)
               + f" = {fmt(round(e['vertical_face_area'], 3))} m2 (was {fmt(round(before or 0, 3))} m2 in {m['fileName']} alone)")
        log.detail("measure", f"{e.get('name') or e['guid']}: formwork faces: {bit}", guid=e["guid"],
                   code="log.measure.formwork_faces", params=dict(name=e.get("name") or e["guid"], faces=[bit]))


def _embedded_across(taken: list[Json], tk: dict[str, Json], model_of: ModelOf, log: CalcLog) -> None:
    for e in taken:                                              # what passes through it may have been dropped
        if e.get("embedded"):
            e["embedded"] = [x for x in e["embedded"] if x["guid"] in tk] or None
            if e["embedded"] is None:
                del e["embedded"]

    def solid(e: Json) -> Any:
        m = model_of[e["guid"]]
        return (m.get("meshes") or {}).get(e["guid"]) if m else None
    hosts = [e for e in taken if e["family"] in ("planar", "space") and solid(e) is not None]   # rooms: columns in them
    rods = sorted((e for e in taken if e["family"] == "linear" and solid(e) is not None),
                  key=lambda e: solid(e).bounds[0][0])
    found = 0
    failed: list[list[str]] = []
    for h in hosts:
        H = solid(h)
        for r in rods:
            R = solid(r)
            if R.bounds[0][0] > H.bounds[1][0]:
                break
            if model_of[r["guid"]] is model_of[h["guid"]] or R.bounds[1][0] < H.bounds[0][0]:
                continue
            v = geometry.shared_volume(H, R)
            if v is None:                                    # open or broken mesh: the boolean failed
                failed.append([h["guid"], r["guid"]])
                continue
            if v > geometry.SHARED_MIN and add_embedded(h, r, v, model=r.get("model_id")):
                found += 1
                log.detail("match", f"{r.get('name') or r['guid']} ({r['ifc_class']}, {model_of[r['guid']]['fileName']}) passes "
                                    f"through {h.get('name') or h['guid']} ({model_of[h['guid']]['fileName']}): "
                                    f"{fmt(round(v, 4))} m3 shared", guid=h["guid"],
                    code="log.federation.embedded", params=dict(
                        name=r.get('name') or r['guid'], ifcClass=r['ifc_class'],
                        fileName=model_of[r['guid']]['fileName'], host=h.get('name') or h['guid'],
                        hostFileName=model_of[h['guid']]['fileName'], volume=v,
                    ))
    if found:
        log.info("match", f"{found} element(s) pass through elements of another model (embedded)",
            code="log.federation.embedded_summary", params=dict(count=found))
    if failed:
        log.warn("match", f"{len(failed)} element pair(s) of different models could not be intersected (open or broken "
                          f"meshes), so nothing is deducted for them: " + ", ".join(f"{a} / {b}" for a, b in failed[:20])
                          + (" …" if len(failed) > 20 else ""),
            code="log.federation.embedded_failed", params=dict(count=len(failed), pairs=failed[:100]))
