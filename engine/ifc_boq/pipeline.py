"""
pipeline.py - getBoq: ParsedModel(s) + rules + classifications + dictionaries (+ decisions) -> BoqResult.

    result = get_boq(parsed, rules, classifications=[(code_list, map)], dictionaries=[...],
                     resolution=settings, decisions=[...])
    result = get_boq([{"id": "arch", "parsed": p1, "meshes": m1, "discipline": "architecture"},
                      {"id": "str", "parsed": p2, "meshes": m2, "discipline": "structure", "scope": {...}}],
                     rules, ..., federation=FederationSettings)

One ParsedModel is a federation of one; a list is combined by federation.py before the rules.
`meshes` (optional, {guid: trimesh}) is the model's mesh sidecar (geometry.py); federation uses it
to compare solids and to link rooms and embedded elements across models.

`rules` may be a flattened RuleSet or a RuleSetPatch together with `rule_library`
(all rule sets by id) so the chain can be flattened here.

Order of work (each step writes to the calculation log):
  1. parse summary              (the ParsedModel is produced by parse.py and cached)
  2. names + measure            dictionaries -> terms; adopt quantities per element, per model
     federation                 several models -> one set of elements (federation.py)
  3. rules                      items -> lines, then derived lines, then manual lines
  4. coverage                   unmatched / excluded / covered-by-parent elements
  5. classification             codes per line per system
  6. questions                  blocking ones make status "needs_input"
"""
from __future__ import annotations

import re
import time
from collections import defaultdict
from collections.abc import Callable
from typing import Any, cast

from . import invariants
from .classify import classify, fill_item_texts
from .expr import Expr
from .federation import combine
from .log import CalcLog
from .measure import build as measure
from .measure import building_measures, merge_question, public_question
from .names import UNSPECIFIED, Resolver, TermIndex, decision_entries
from .overrides import apply_final, apply_quantity, from_decisions
from .plausibility import element_warnings, line_warnings, unhosted_warnings
from .rules import RuleEngine, enabled_view, flatten, integrity, referenced_fields, unmatched_id, unmatched_subject
from .templates import term_words
from .trace_steps import finish as finish_trace
from .units import DIMENSION, UNIT_SYSTEMS, display

Json = dict[str, Any]
Box = tuple[Any, Any]                      # (min xyz, max xyz)

INTERNAL = ("_fields", "_mixed", "_parts", "_source_key", "_manual_kind", "_manual_codes", "_text_context", "_excluded")


def element_boxes(parsed: Json) -> dict[str, Box]:
    """GlobalId -> (min xyz, max xyz) in world coordinates: the element's own mesh, or for an
    aggregate without a body of its own the union of its parts' boxes."""
    els = {e["id"]: e for e in parsed["elements"]}
    out: dict[str, Box] = {}

    def box(g: str, depth: int = 0) -> Box | None:
        if g in out or depth > 20:
            return out.get(g)
        geo = els[g]["quantities"]["geometry"]
        if geo.get("bboxMin") and geo.get("bboxMax"):
            out[g] = (geo["bboxMin"], geo["bboxMax"])
        else:
            parts = [b for c in els[g].get("childIds", []) if c in els for b in [box(c, depth + 1)] if b]
            if parts:
                out[g] = ([min(b[0][i] for b in parts) for i in range(3)], [max(b[1][i] for b in parts) for i in range(3)])
        return out.get(g)
    for g in els:
        box(g)
    return out


def _worth_asking(r: Json, settings: Json, x: Expr) -> bool:
    rules = settings.get("askFor")
    if not rules:
        return True
    return any(a["field"] == r["field"] and (not a.get("when") or x.evaluate(a["when"], r.get("ctx", {}))) for a in rules)


def names_in_model(parsed: Json, dictionaries: list[Json], resolution: Json | None = None) -> list[Json]:
    """Every distinct name the model uses (materials, layer materials, type names), how the given
    dictionaries resolve it, and on which elements. Used by the dictionary editor; runs no rules.

    One row per (field, raw text, resolved term): the same text can mean different things on
    different element classes when an entry has a `when` condition."""
    resolution = resolution or {}
    rv = Resolver(dictionaries, resolution)
    _, resolutions = measure(parsed, rv, CalcLog())
    rows: dict[tuple[Any, Any, Any], Json] = {}
    guids: dict[tuple[Any, Any, Any], set[Any]] = defaultdict(set)
    for r in resolutions:
        key = (r["field"], r["raw"], r["term"])
        row = rows.setdefault(key, {
            "field": r["field"], "raw": r["raw"], "term": r["term"], "method": r["method"],
            "layer": r.get("layer"), "dictionary": r.get("dictionary"), "entryId": r.get("entryId"),
            "classes": [], "count": 0, "worthAsking": False,
            "extracted": {k: v["value"] for k, v in rv.extract(r["field"], r["raw"], r.get("ctx", {})).items()},
        })
        cls = r.get("ctx", {}).get("ifc_class")
        if cls and cls not in row["classes"]:
            row["classes"].append(cls)
        guids[key].add(r["guid"])
        if r["term"] is None and _worth_asking(r, resolution, rv.expr):
            row["worthAsking"] = True
    for key, row in rows.items():
        row["count"] = len(guids[key])
        row["classes"].sort()
    return sorted(rows.values(), key=lambda r: (r["field"], r["term"] is not None, r["raw"].lower()))


PREFERRED = re.compile(r"contradiction:(thickness|volume|area|length):([^:]*):")


class _Answers(dict[str, Any]):
    """The decisions' answers by question id, remembering the ones the run looked up and found: the questions
    it would have asked, answered (TF-137). A contradiction no decision answers takes the firm's preference from the
    resolution settings (review E-18), remembered in `preferred`; a project's own answer always wins. Membership
    (`in`) is the project's decisions only, so a preference never hides a decision of the project."""

    def __init__(self, *args: Any, preferences: list[Json] | None = None):
        super().__init__(*args)
        self.used: set[str] = set()
        self.meta: dict[str, Json] = {}     # who answered and when, by question id (A-06)
        self.preferences = preferences or []
        self.preferred: dict[str, Any] = {}

    def preference(self, key: str) -> Any:
        """The firm's answer to a contradiction question id: by id, else by quantity and class, else by quantity."""
        m = PREFERRED.match(key)
        if not m or not self.preferences:
            return None
        quantity, cls = m.groups()
        best = None
        for p in self.preferences:
            rank = (3 if p.get("questionId") == key else 0) if p.get("questionId") else                 (2 if p.get("quantity") == quantity and p.get("ifcClass") == cls else
                 1 if p.get("quantity") == quantity and not p.get("ifcClass") else 0)
            if rank and (best is None or rank > best[0]):
                best = (rank, p.get("answer"))
        return best[1] if best else None

    def get(self, key: str, default: Any = None) -> Any:
        if dict.__contains__(self, key):
            self.used.add(key)
            return dict.get(self, key, default)
        if (answer := self.preference(key)) is not None:
            self.preferred[key] = answer
            return answer
        return default

    def __contains__(self, key: object) -> bool:
        found = dict.__contains__(self, key)
        if found:
            self.used.add(cast(str, key))
        return found

    def __getitem__(self, key: str) -> Any:
        value = dict.__getitem__(self, key)
        self.used.add(key)
        return value


def answered_ids(answers: _Answers, resolver: Resolver) -> list[str]:
    """The questions this run raised that decisions answered: answers it looked up, and names the decision
    layer resolved (`decision:{field}:{raw}` entries, names.decision_entries). Line edits are not questions."""
    names = {"name:" + str(r["entryId"])[len("decision:"):] for r in resolver.cache.values()
             if str(r.get("entryId") or "").startswith("decision:")}
    return sorted({key for key in answers.used if not key.startswith("override:")} | names)


AFFECTED_LINES = 10


def affected_lines(questions: list[Json], lines: list[Json]) -> None:
    """Each question naming elements lists the lines those elements feed (review C-15): what an answer can move.
    Lines in BoQ order, the first AFFECTED_LINES of them, and how many in all."""
    by_guid: dict[str, list[int]] = defaultdict(list)
    for n, line in enumerate(lines):
        for e in (line.get("trace") or {}).get("elements", []):
            if e.get("guid") and (not by_guid[e["guid"]] or by_guid[e["guid"]][-1] != n):
                by_guid[e["guid"]].append(n)
    for q in questions:
        if not q.get("guids"):
            continue
        hit = sorted({n for g in q["guids"] for n in by_guid.get(g, ())})
        q["affectedLines"] = [{"key": lines[n]["key"], "description": lines[n]["description"], "unit": lines[n]["unit"],
                               "quantity": lines[n].get("quantity"),
                               **({"display": lines[n]["display"]} if lines[n].get("display") else {})}   # E-07
                              for n in hit[:AFFECTED_LINES]]
        q["affectedLineCount"] = len(hit)


# A question's params that are quantities, and the unit they are in: a param's name, or the unit itself (BUG-065)
QUESTION_QUANTITIES: dict[str, tuple[tuple[str, ...], str]] = {
    "question.contradiction": (("reported", "geometry"), "unit"),
    "question.stale_override": (("atEdit", "now", "edited"), "unit"),
    "question.alignment": (("dx", "dy", "dz", "distance", "residual"), "m"),
}


def display_params(questions: list[Json], unit_system: str) -> None:
    """In an imperial project a question quotes its quantities in the project's units, as the lines beside it are
    shown (review D-09, BUG-065): `params.display` holds the display unit and each quantity param converted
    (`units.display`), for the text to read in their place. The params themselves, the answers and the question id
    stay in the measured unit; a metric project, or a unit without an imperial counterpart, has no `display`."""
    for q in questions:
        names, source = QUESTION_QUANTITIES.get(q.get("code") or "", ((), ""))
        params = q.get("params") or {}
        unit = params.get(source, source)
        shown: Json = {}
        for name in names:
            value = params.get(name)
            if isinstance(value, (int, float)) and not isinstance(value, bool):
                part = display(value, unit, unit_system)
                if part is None:
                    break
                shown.update({"unit": part["unit"], name: part["quantity"]})
        if shown:
            params["display"] = shown


def question_models(questions: list[Json], models: list[Json]) -> None:
    """In a federation, each question naming elements lists the models they are in (review C-19), in model order: both
    for an overlap or copies of one GlobalId that disagree."""
    where: dict[str, set[int]] = defaultdict(set)
    for n, m in enumerate(models):
        for e in m["parsed"]["elements"]:
            where[e["id"]].add(n)
    for q in questions:
        if q.get("guids") and q["kind"] != "alignment":      # an alignment names its two models
            found = sorted({n for g in q["guids"] for n in where.get(g, ())})
            q["modelIds"] = [models[n]["id"] for n in found]


SETTINGS_WORDS = {"geometry": "measured from the geometry", "reported": "stated in the file"}


def settings_answered(preferred: dict[str, Any], elements: list[Json]) -> list[Json]:
    """The contradictions the firm's resolution settings answered (review E-46): asked again, never blocking, with
    the firm's answer as `settingsAnswer` and `suggestion`, so the Questions tab lists them and a project's answer
    (the same choice a contradiction offers) replaces the firm's in that project. Empty when no preference applied."""
    out = []
    for qid, answer in sorted(preferred.items()):
        m = PREFERRED.match(qid)
        if not m:
            continue
        quantity, cls = m.groups()
        type_name = qid[m.end():]
        guids = [e["guid"] for e in elements if qid in (e.get("decisions") or ())]
        options = [{"value": v, "label": f"Use the {quantity} {SETTINGS_WORDS[v]}", "recommended": v == answer}
                   for v in ("reported", "geometry")]
        out.append({"id": qid, "kind": "contradiction", "blocking": False, "guids": guids, "occurrences": len(guids),
                    "code": "question.settings_answered",
                    "params": {"count": len(guids), "ifcClass": cls, "typeName": type_name, "quantity": quantity,
                               "answer": answer},
                    "message": f"{len(guids)} x {cls} '{type_name}': the {quantity} {SETTINGS_WORDS.get(answer, answer)} "
                               f"is used, as your firm's resolution settings say. Change it for this project?",
                    "answer": {"kind": "choice", "options": options}, "suggestion": answer, "settingsAnswer": answer})
    return out


def get_boq(parsed: Json | list[Json], rules: Json, classifications: list[tuple[Json, Json]], dictionaries: list[Json],
            resolution: Json | None = None, decisions: list[Json] | None = None,
            rule_library: dict[str, Json] | None = None, federation: Json | None = None,
            progress: Callable[[str, float, str], object] | None = None, manual_items: list[Json] | None = None,
            unit_system: str = "metric") -> Json:
    """The BoQ. `unit_system` is the project's (review D-09): "imperial" adds each line's `display` (its quantity in
    the imperial counterpart of its unit) after every minimum, rounding and edit; lines stay measured and keyed in
    their rule's unit (DEC-191). The worker and the CLI pass it alike (A-31)."""
    if unit_system not in UNIT_SYSTEMS:
        raise ValueError(f"Unknown unit system: {unit_system!r} (known: {', '.join(UNIT_SYSTEMS)})")
    t0 = time.time()
    log = CalcLog()
    resolution = resolution or {}
    decisions = decisions or []
    overrides = from_decisions(decisions)
    answers = _Answers({d["questionId"]: d.get("answer") for d in decisions},
                       preferences=resolution.get("contradictionPreferences"))
    answers.meta = {d["questionId"]: {"by": d.get("decidedBy"), "at": d.get("decidedAt")} for d in decisions}

    models: list[Json] = ([{"id": None, "parsed": parsed}] if isinstance(parsed, dict) and "header" in parsed
                          else [dict(m) for m in cast("list[Json]", parsed)])
    for m in models:
        h = m["parsed"]["header"]
        m["id"] = m.get("id") or h["source"]["sha256"][:12]
        m["fileName"] = h["source"]["fileName"]
        m["discipline"] = m.get("discipline") or h.get("disciplineGuess") or "unknown"

    # 1. parse summary ------------------------------------------------------------------
    for m in models:
        h, st = m["parsed"]["header"], m["parsed"]["stats"]
        tool = (h.get('authoringApp') or {}).get('fullName') or h.get('originatingSystem')     # as the summary (BUG-059)
        log.info("parse", f"{h['source']['fileName']}: {h['ifcSchema']}, {tool or 'unknown tool'}, "
                          f"{st['elementCount']} elements, {st['openingCount']} openings, {st['spaceCount']} spaces "
                          f"(discipline guess: {h.get('disciplineGuess')}" + (f", run as {m['discipline']})" if len(models) > 1 else ")"),
            code="log.parse.model", params=dict(
                fileName=h['source']['fileName'], schema=h['ifcSchema'],
                authoringApp=tool, elements=st['elementCount'],
                openings=st['openingCount'], spaces=st['spaceCount'], disciplineGuess=h.get('disciplineGuess'),
                discipline=m['discipline'],
            ))
        if m["parsed"]["verification"]["summary"]:
            log.info("parse", "verification: " + ", ".join(f"{k} x{v}" for k, v in m["parsed"]["verification"]["summary"].items()),
                code="log.parse.verification", params=dict(checks=m['parsed']['verification']['summary']))

    # 2. names + measure (per model), federation ------------------------------------------
    if progress:
        progress("names", 20, "Resolving model names")
    flat = rules if "extends" not in rules else flatten(rules, rule_library or {})
    if "chain" not in flat:
        flat = flatten(flat, {})
    manual_keys: dict[str, str] = {}
    if manual_items:
        manual = list(flat.get("manual", []))
        rule_ids = {rule["id"] for rule in flat["items"] + flat.get("derived", []) + manual}
        line_keys = {item["id"] for item in manual}
        for item in manual_items:
            key = item["id"]
            rule_id = f"boq.{key}"
            if not key or rule_id in rule_ids:
                raise ValueError(f"Duplicate or empty manual item id: {key}")
            rule_ids.add(rule_id)
            manual_keys[rule_id] = key if key not in line_keys else rule_id
            line_keys.add(manual_keys[rule_id])
            manual.append({**item, "id": rule_id})
        flat = {**flat, "manual": manual}
    dec_entries = decision_entries(decisions)
    rv = Resolver(dictionaries, resolution, dec_entries)
    log.info("names", "dictionaries: " + ", ".join(f"{d['id']} ({d['layer']})" for d in dictionaries)
             + (f"; {len(dec_entries)} name answer(s) from decisions" if dec_entries else ""),
        code="log.names.dictionaries", params=dict(
            dictionaries=[{'id': d['id'], 'layer': d['layer']} for d in dictionaries],
            decisions=len(dec_entries),
        ))
    resolutions: list[Json] = []
    measure_questions: dict[str, Json] = {}                # contradictions, merged across models
    if progress:
        progress("measure", 35, "Measuring elements")
    for m in models:
        qs: list[Json] = []
        m["elements"], res = measure(m["parsed"], rv, log, model_id=m["id"], discipline=m["discipline"],
                                     answers=answers, questions=qs, settings=resolution)
        m["boxes"] = element_boxes(m["parsed"])
        resolutions += res
        for q in qs:
            if q["id"] in measure_questions:
                merge_question(measure_questions[q["id"]], q)
            else:
                measure_questions[q["id"]] = q
    if progress:
        progress("federate", 55, "Combining models")
    elements, model_reports, fed_questions, fed_warnings = combine(models, federation or {}, rv.expr, log, answers,
                                                                   resolution=resolution)
    distinct: dict[tuple[Any, Any], Json] = {}
    name_guids: dict[tuple[Any, Any], dict[Any, None]] = defaultdict(dict)       # the elements behind each name, in model order (C-15)
    for r in resolutions:
        d = distinct.setdefault((r["field"], r["raw"]), {**r, "count": 0})
        d["count"] += 1
        if r["term"] and r.get("layer") == "global" and (r.get("confidence") or 0) < 1:
            d["general"] = True                           # a seed match it is unsure of: used, and asked (E-05)
        if r.get("guid"):
            name_guids[(r["field"], r["raw"])][r["guid"]] = None
    for (field, raw), r in sorted(distinct.items(), key=lambda kv: (kv[0][0], kv[0][1] or "")):
        if r["term"]:
            log.detail("names", f"{field} '{raw}' -> {r['term']} ({r['method']} match, {r['layer']} layer, "
                                f"dictionary {r.get('dictionary')}, entry {r.get('entryId')}) x{r['count']}",
                code="log.names.resolved", params=dict(
                    field=field, raw=raw, term=r['term'], method=r['method'], layer=r['layer'],
                    dictionary=r.get('dictionary'), entryId=r.get('entryId'), count=r['count'],
                ))
        else:
            log.detail("names", f"{field} '{raw}' -> UNRESOLVED x{r['count']}",
                code="log.names.unresolved", params=dict(field=field, raw=raw, count=r['count']))
    n_ok = sum(1 for r in distinct.values() if r["term"])
    log.info("names", f"{n_ok} of {len(distinct)} distinct names resolved",
        code="log.names.summary", params=dict(resolved=n_ok, total=len(distinct)))

    # 3. rules ----------------------------------------------------------------------------
    if progress:
        progress("rules", 70, "Applying measurement rules")
    log.info("match", f"rule set '{flat['name']}' ({' -> '.join(flat['chain'])}), "
                      f"{len(flat['items'])} item rules, {len(flat.get('derived', []))} derived, {len(flat.get('manual', []))} manual",
        code="log.match.rule_set", params=dict(
            name=flat['name'], chain=flat['chain'], items=len(flat['items']),
            derived=len(flat.get('derived', [])), manual=len(flat.get('manual', [])),
        ))
    warnings: list[Json] = [{"code": "rule_set", "message": p, "params": {"problem": p}} for p in integrity(flat)]
    for w in warnings:
        log.warn("match", w["message"],
            code="log.match.rule_set_problem", params=dict(problem=w['message']))
    warnings += fed_warnings                                # federation logged its own
    if ids := (flat.get("inputRequirements") or {}).get("ids"):     # review D-46: the rule set's IDS input check
        from .ids_check import IdsError
        from .ids_check import check as ids_check
        for m in models:
            try:
                found, notes = ids_check(m["parsed"], ids, m["id"] if len(models) > 1 else None)
            except IdsError:
                break                                          # integrity() already says why
            for note in notes:
                log.info("match", note, code="log.match.ids_note", params=dict(note=note))
            for w in found:
                log.warn("match", w["message"], code="log.match.ids", params=w["params"])
            warnings += found
    building = building_measures(elements, [m["parsed"] for m in models], log, models=models, rv=rv)
    # descriptions and key words name terms by their label in the rule set's language (review E-14); keys stay ids
    text_locale = (flat.get("meta") or {}).get("locale")
    eng = RuleEngine(flat, elements, rv.expr, log, answers, building, words=term_words(rv.terms, text_locale))
    eng.run_items()
    eng.finalize_lines()
    item_lines = list(eng.lines.values())
    for line in item_lines:
        if (edit := overrides.get(line["key"])) is not None:
            apply_quantity(line, edit)
            if edit.get("excluded"):                        # derived lines leave it out (P54, Q48)
                line["_excluded"] = True
    eng.double_counts(item_lines)                          # BR-13 (A-20): after edits, so excluded lines are left out
    derived_lines = eng.run_derived()
    for line in derived_lines:
        if (edit := overrides.get(line["key"])) is not None:
            apply_quantity(line, edit)
            if edit.get("excluded"):                        # a manual line reading it counts 0 (D-37)
                line["_excluded"] = True
    # manual lines last: their formulas may read the lines above, as edited (review D-37); each applies its own edit
    manual_lines = eng.run_manual(manual_keys, item_lines + derived_lines, overrides)
    lines = item_lines + derived_lines + manual_lines
    warnings += eng.warnings
    # plausibility (A-07, A-08): what an element is and how big it is; warnings only, never a number
    geometry = {e["id"]: e["quantities"]["geometry"] for m in models for e in m["parsed"]["elements"]}
    boxes = {g: b for m in models for g, b in m["boxes"].items()}
    plausible = (element_warnings(elements, geometry, eng.measured_as("planar"), resolution)
                 + line_warnings(item_lines, elements, building, resolution)
                 + unhosted_warnings(elements, boxes, {m["id"]: m["fileName"] for m in models
                                                       if not m["parsed"]["stats"].get("openingCount")}))
    for w in plausible:
        log.warn("measure", w["message"], code="log.measure.plausibility", params=dict(warning=w["code"], **w["params"]))
    warnings += plausible
    questions: list[Json] = list(eng.questions) + fed_questions + [public_question(q) for q in measure_questions.values()]

    # 4. coverage -------------------------------------------------------------------------
    parent_of = {e["guid"]: e.get("parent_guid") for e in elements}

    def ancestor_measured(g: str) -> bool:                # parts of parts (HiCAD nests bolts in fixings in railings)
        seen, p = set(), parent_of.get(g)
        while p and p not in seen:
            if p in eng.matched:
                return True
            seen.add(p)
            p = parent_of.get(p)
        return False
    covered = {e["guid"] for e in elements if ancestor_measured(e["guid"])} | eng.through_parts
    # an aggregate (IfcElementAssembly) whose parts are all measured or excluded is covered by them
    done = eng.matched | eng.excluded
    for _ in range(20):                                   # nested assemblies, bottom up
        more = {e["guid"] for e in elements if e.get("child_guids") and e["guid"] not in done | covered
                and all(c in done or c in covered for c in e["child_guids"])}
        if not more:
            break
        covered |= more
    groups = defaultdict(list)
    for e in elements:
        g = e["guid"]
        if g in eng.matched or g in eng.excluded or g in covered:
            continue
        groups[unmatched_id(e)].append(e)
    for qid, els in sorted(groups.items()):
        e0 = els[0]
        subject = unmatched_subject(e0)
        questions.append({"id": qid, "kind": "unmatched", "blocking": False, "guids": [e["guid"] for e in els],
                          "occurrences": len(els),
                          "code": "question.unmatched", "params": {"count": len(els), "ifcClass": e0["ifc_class"],
                                                                  "name": subject},
                          "message": f"{len(els)} x {e0['ifc_class']}" + (f" '{subject}'" if subject else " without a type")
                                     + " not measured by any rule. Assign a rule or exclude.",
                          "answer": {"kind": "rule"}})
    unmatched_n = sum(len(v) for v in groups.values())
    log.info("match", f"coverage: {len(eng.matched)} measured, {len(covered - eng.matched)} covered by their parent or parts, "
                      f"{len(eng.excluded)} excluded, {unmatched_n} unmatched",
        code="log.match.coverage", params=dict(
            measured=len(eng.matched), covered=len(covered - eng.matched), excluded=len(eng.excluded),
            unmatched=unmatched_n,
        ))

    # names that matter -> questions
    # A field an item rule reads only in its line key or description splits that rule's lines: its names are
    # needed for the elements on those lines, not for every element (review E-09; a field read anywhere else, or
    # by a classification map, is needed everywhere, A-26)
    view = enabled_view(flat)
    keyed_only = ("lineKey", "description")
    refs = referenced_fields({**view, "items": [{k: v for k, v in i.items() if k not in keyed_only}
                                                 for i in view.get("items", [])]}, [m for _, m in classifications])
    keyed: defaultdict[str, set[str]] = defaultdict(set)
    by_rule = {i["id"]: i for i in view.get("items", [])}
    line_fields: dict[str, set[str]] = {}
    for line in item_lines:
        rule = by_rule.get(line["ruleId"])
        if rule is None:
            continue
        if line["ruleId"] not in line_fields:
            line_fields[line["ruleId"]] = referenced_fields(
                {"items": [{k: rule[k] for k in keyed_only if k in rule}]}, []) - refs
        for f in line_fields[line["ruleId"]]:
            keyed[f].update(e["guid"] for e in line["trace"]["elements"] if e["guid"])
    field_needed = {"material": "material" in refs, "layer_material": "material" in refs or "layers" in refs,
                    "type_name": "element_type" in refs, "space_name": "space_type" in refs}
    field_keyed = {"material": keyed["material"], "layer_material": keyed["material"] | keyed["layers"],
                   "type_name": keyed["element_type"], "space_name": keyed["space_type"]}
    # Review E-13: a name blocks only where its answer can move a measured quantity: when one of its elements feeds
    # an item rule's line that measures more than a count. A name only on elements no rule measures (furniture, S03's
    # proxies), or only counted, is still asked (an answer can still select an element, DEC-32), without blocking.
    measured = {e["guid"] for line in item_lines if DIMENSION.get(line.get("unit") or "") != "count"
                for e in line["trace"]["elements"] if e.get("guid")}
    terms = TermIndex(rv.terms)
    by_guid = {e["guid"]: e for e in elements}
    for (field, raw), r in sorted(distinct.items(), key=lambda kv: (kv[0][0], kv[0][1] or "")):
        # a placeholder ("Default", "<By Category>") the seed treats as not relevant is still asked, never blocking (C-16)
        placeholder = r["term"] == UNSPECIFIED and r.get("layer") == "global"
        general = bool(r.get("general")) and not placeholder     # a seed match below confidence 1 (E-05)
        if (r["term"] and not placeholder and not general) or not raw or not _worth_asking(r, resolution, rv.expr):
            continue
        guids = list(name_guids.get((field, raw), {}))
        needed = field_needed.get(field, False) or not field_keyed.get(field, set()).isdisjoint(guids)
        unmeasured = needed and measured.isdisjoint(guids)
        blocking = (not placeholder and not general and resolution.get("unresolved", "ask") == "ask" and needed
                    and not unmeasured)
        category = "element_type" if field == "type_name" else ("space" if field == "space_name" else "material")
        els = [by_guid[g] for g in guids if g in by_guid]
        external = {e.get("is_external") for e in els}
        walls = field == "type_name" and bool(els) and all(e["ifc_class"] == "IfcWall" for e in els)
        offered = terms.candidates(raw, category, next(iter(external)) if walls and len(external) == 1 else None, walls)
        params = {"field": field, "raw": raw, "count": r["count"], "blocking": blocking}
        if placeholder:
            params["placeholder"] = True
        if general:
            params["general"] = True
        if unmeasured:
            params["unmeasured"] = True
        questions.append({"id": f"name:{field}:{raw}", "kind": "unknown_name", "blocking": blocking,
                          "field": field, "raw": raw, "occurrences": r["count"], "guids": guids,
                          **({} if needed else {"noEffect": True}),
                          **({"suggestion": UNSPECIFIED} if placeholder else {"suggestion": r["term"]} if general else {}),
                          **({"candidates": offered} if offered else {}),
                          "code": "question.unknown_name", "params": params,
                          "message": (f"'{raw}' ({field.replace('_', ' ')}) looks like a placeholder and is treated as not "
                                      f"relevant until you answer. What is it?" if placeholder
                                      else f"'{raw}' ({field.replace('_', ' ')}) names only a general material and is measured "
                                           f"as that until you answer. Which material is it?" if general
                                      else f"What is '{raw}' ({field.replace('_', ' ')})?")
                                     + ("" if needed else " Not used by the current rules.")
                                     + (" None of its elements has a measured quantity yet, so it does not hold "
                                        "up the BoQ." if unmeasured and not placeholder and not general else ""),
                          "answer": {"kind": "term", "category": category}})

    # 5. classification -----------------------------------------------------------------
    if progress:
        progress("classify", 85, "Classifying lines")
    for code_list, cmap in classifications:
        classify(lines, code_list, cmap, rv.expr, log, answers, questions, warnings, overrides=overrides)
    questions.extend(apply_final(lines, overrides, log, answers))
    fill_item_texts(lines, classifications, rv.expr, {"p": eng.params, "building": building}, warnings,
                    words=lambda locale: term_words(rv.terms, locale or text_locale))

    # 6. questions & decisions ----------------------------------------------------------
    for d in decisions:
        if d["questionId"].startswith("override:"):
            continue
        log.info("decision", f"answer applied: {d['questionId']} = {d.get('answer')!r}",
            code="log.decision.answer_applied", params=dict(questionId=d['questionId'], answer=d.get('answer')))
    for qid, answer in sorted(answers.preferred.items()):       # review E-18: the firm's settings answered
        log.info("decision", f"answer per the firm's resolution settings: {qid} = {answer!r}",
            code="log.decision.preference_applied", params=dict(questionId=qid, answer=answer))
    questions = [q for q in questions if q["id"] not in answers and q["id"] not in answers.preferred]
    questions += settings_answered(answers.preferred, elements)            # review E-46: listed, and changeable
    unique: dict[str, Json] = {}
    for q in questions:              # BR-04: one question per id (review A-25); a repeat adds its elements to the first
        first = unique.setdefault(q["id"], q)
        if first is not q:
            first["occurrences"] = (first.get("occurrences") or 1) + (q.get("occurrences") or 1)
            first["guids"] = list(dict.fromkeys([*(first.get("guids") or ()), *(q.get("guids") or ())]))
            first["blocking"] = first["blocking"] or q["blocking"]
    questions = list(unique.values())
    for q in questions:
        log.add("summary", f"question ({'blocking' if q['blocking'] else 'info'}): {q['message']}",
                "warning" if q["blocking"] else "info",
            code="log.summary.question", params=dict(
                blocking=q['blocking'], questionCode=q['code'], message=q['message'],
            ))

    # assemble ---------------------------------------------------------------------------
    primary = classifications[0][0]["id"] if classifications else None
    order = {i["id"]: n for n, i in enumerate(flat["items"] + flat.get("derived", []) + flat.get("manual", []))}

    def sort_key(l: Json) -> tuple[Any, ...]:
        # a list kept in its own order sorts by each step's place in it (review E-21), else by the codes
        path = [(p["order"], "") if "order" in p else (-1, p["code"])
                for p in l.get("codes", {}).get(primary, {}).get("path", [])] if primary else []
        # The engine's text, not an edited one: a text edit must not move the line or renumber its section (TF-105).
        text = (l.get("overridden") or {}).get("engineDescription", l["description"])
        return (0 if path else 1, path, order.get(l["ruleId"], 999), text)

    out_lines: list[Json] = []
    for l in lines:                    # a person's quantity edit confirms the line (A-05)
        if "quantity" in (l.get("overridden") or {}).get("fields", []):
            l.pop("toConfirm", None)
    for l in sorted(lines, key=sort_key):
        if l.get("quantity") is not None:
            l["quantity"] = round(l["quantity"], 6)
        finish_trace(l)
        bl = {k: v for k, v in l.items() if k not in INTERNAL}
        if shown := display(bl.get("quantity"), bl.get("unit"), unit_system):    # D-09: last, after rounding and edits
            bl["display"] = shown
            for e in (bl.get("trace") or {}).get("elements", []):   # each element's share in the display unit (E-07)
                part = display(e.get("quantity"), bl.get("unit"), unit_system)
                if part is not None:
                    e["display"] = part["quantity"]
        bl.setdefault("codes", {})
        out_lines.append(bl)
    affected_lines(questions, out_lines)
    display_params(questions, unit_system)
    if len(models) > 1:
        question_models(questions, models)
    blocking = [q for q in questions if q["blocking"]]
    status = "needs_input" if blocking else "complete"
    answered = answered_ids(answers, rv)
    flagged = sum(1 for l in out_lines if l["quantity"] is None or l.get("toConfirm"))   # incl. lines to confirm (A-05)
    log.info("summary", f"{len(out_lines)} lines ({flagged} flagged), {len(questions)} open question(s) "
                        f"({len(blocking)} blocking) -> {status}",
        code="log.summary.result", params=dict(
            lines=len(out_lines), flagged=flagged, questions=len(questions), blocking=len(blocking),
            status=status,
        ))
    ruleset_snapshot = {k: v for k, v in flat.items() if k not in ("chain", "chain_labels")}
    labels = flat.get("chain_labels") or flat["chain"]
    ruleset_snapshot["meta"] = {**ruleset_snapshot.get("meta", {}), "chain": " -> ".join(flat["chain"]),
                                # for people: names and versions, the rule set first (review A-34)
                                "chainLabel": " \u2192 ".join(reversed(labels))}
    if unit_system != "metric" or "unitSystem" in ruleset_snapshot["meta"]:     # the run's, as the worker states it
        ruleset_snapshot["meta"]["unitSystem"] = unit_system
    result = {
        "status": status,
        "log": log.entries,
        "ruleSet": ruleset_snapshot,
        "lines": out_lines,
        "questions": questions,
        "answeredQuestionIds": answered,
        "warnings": warnings,
        "checks": [c if len(models) == 1 else {**c, "id": f"{m['fileName']}:{c['id']}"}
                   for m in models for c in m["parsed"]["verification"]["checks"]],
        "models": model_reports,
        "building": building,
        "stats": {
            "elements": len(elements), "measuredElements": len(eng.matched), "excludedElements": len(eng.excluded),
            "unmatchedElements": unmatched_n, "lines": len(out_lines), "flaggedLines": flagged,
            # every decision the run used, not only those answering a question it raised (A-06, QS-010)
            "decisionsApplied": len(answered) + sum("overridden" in line for line in out_lines),
            "durationMs": int((time.time() - t0) * 1000),
        },
    }
    invariants.check(result)                 # review B-01: unique ids always; sums and counts in strict mode
    return result
