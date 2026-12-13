"""
presets.py - load and validate the bundled presets (repo-root /presets).

Layout:
  presets/rules/<id>.json                       RuleSet or RuleSetPatch
  presets/dictionaries/<id>.json                Dictionary (any layer)
  presets/classifications/<id>/codelist.json    CodeList
  presets/classifications/<id>/map.json         ClassificationMap
  presets/settings/resolution.json              ResolutionSettings
  presets/settings/federation.json              FederationSettings (discipline ownership)
  presets/user/{rules,dictionaries,classifications}/...
                                                the same layout, for presets saved from the Library
                                                (USER_PRESETS, git-ignored). A shipped preset wins
                                                over a user one with the same id; save() refuses that.

Every file is validated against packages/types/schema/*.schema.json when those
schemas exist (they are generated from the TypeScript types: npm run codegen).
Override the folders with IFC_BOQ_PRESETS and IFC_BOQ_USER_PRESETS; the user folder is read only when
IFC_BOQ_USER_PRESETS is set (review A-31: presets/user/ no longer changes what the CLI measures).
"""
from __future__ import annotations

import json
import math
import os
import re
from collections.abc import Callable
from functools import lru_cache
from pathlib import Path
from typing import Any, cast

from . import paths
from .paths import PRESETS, SCHEMAS

SCHEMA_FOR = {"rules": "rule-set", "dictionaries": "dictionary", "codelist": "codelist", "map": "classification-map",
              "resolution": "resolution-settings", "federation": "federation-settings"}


@lru_cache(maxsize=16)
def _schema(name: str) -> Any:
    p = SCHEMAS / f"{name}.schema.json"
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else None


@lru_cache(maxsize=16)
def _compiled(name: str) -> Any:
    """A schema's validator, built once (jsonschema.validate re-checks the schema itself on every call)."""
    import jsonschema
    schema = _schema(name)
    return jsonschema.validators.validator_for(schema)(schema)


def validate(doc: dict[str, Any], kind: str, where: str = "") -> None:
    if _schema(SCHEMA_FOR[kind]) is None:
        return
    import jsonschema
    error = jsonschema.exceptions.best_match(_compiled(SCHEMA_FOR[kind]).iter_errors(doc))
    if error is not None:
        path = "/".join(str(p) for p in error.absolute_path)
        raise ValueError(f"{where or kind}: invalid at '{path}': {error.message[:300]}") from None


# Preset files already validated, by path and (mtime, size): check() reads every shipped rule set twice per
# call, and validating them each time took about 1 s of a draft save (TF-134). A changed file is read again.
_VALIDATED: dict[Path, tuple[int, int]] = {}


def _load(p: Path, kind: str) -> dict[str, Any]:
    stat = p.stat()
    doc: dict[str, Any] = json.loads(p.read_text(encoding="utf-8"))
    if _VALIDATED.get(p) != (stat.st_mtime_ns, stat.st_size):
        validate(doc, kind, str(p.relative_to(PRESETS.parent)) if PRESETS.parent in p.parents else str(p))
        _VALIDATED[p] = (stat.st_mtime_ns, stat.st_size)
    return doc


KINDS = ("rules", "dictionaries", "classifications")


def _roots() -> list[tuple[Path, str]]:
    """(folder, origin), user first so that a shipped preset with the same id replaces it."""
    return ([(paths.USER_PRESETS, "user")] if paths.USER_PRESETS is not None else []) + [(PRESETS, "shipped")]


def _json_docs(kind: str) -> dict[str, tuple[dict[str, Any], str]]:
    out = {}
    for root, origin in _roots():
        for p in sorted((root / kind).glob("*.json")):
            d = _load(p, kind)
            out[d["id"]] = (d, origin)
    return out


def rule_sets() -> dict[str, dict[str, Any]]:
    return {k: d for k, (d, _) in _json_docs("rules").items()}


def dictionaries() -> dict[str, dict[str, Any]]:
    return {k: d for k, (d, _) in _json_docs("dictionaries").items()}


def classifications() -> dict[str, dict[str, Any]]:
    """id -> {"map": ..., "codeList": ... or None, "available": bool, "reason": str, "origin": shipped | user}"""
    out: dict[str, dict[str, Any]] = {}
    for root, origin in _roots():
        folder = root / "classifications"
        if not folder.is_dir():
            continue
        for d in sorted(p for p in folder.iterdir() if p.is_dir()):
            mp = d / "map.json"
            if not mp.exists():
                continue
            m = _load(mp, "map")
            cl_path = d / "codelist.json"
            entry: dict[str, Any] = {"id": d.name, "map": m, "codeList": None, "available": cl_path.exists(), "reason": None,
                     "origin": origin}
            if cl_path.exists():
                entry["codeList"] = _load(cl_path, "codelist")
            else:
                entry["reason"] = ("Code list not installed. Run `npm run import:uniclass`" if "uniclass" in d.name
                                   else "codelist.json missing")
            out[d.name] = entry
    return out


def origins(kind: str) -> dict[str, str]:
    """id -> "shipped" | "user" for every preset of a kind."""
    if kind == "classifications":
        return {k: c["origin"] for k, c in classifications().items()}
    return {k: o for k, (_, o) in _json_docs(kind).items()}


SAFE_ID = re.compile(r"^[a-z0-9][a-z0-9._-]{0,79}$")


def _doc_id(kind: str, doc: dict[str, Any]) -> str | None:
    return (doc.get("codeList") or {}).get("id") if kind == "classifications" else doc.get("id")


def save(kind: str, doc: dict[str, Any]) -> list[str]:
    """Write a draft to the user presets folder if the engine accepts it. Returns the problems; [] = saved.

    Shipped presets are never overwritten: a draft of one must be saved under a new id. A user preset
    with the same id is replaced.
    """
    if kind not in KINDS:
        raise ValueError(f"unknown preset kind '{kind}'")
    if paths.USER_PRESETS is None:
        return ["no folder for local presets: set IFC_BOQ_USER_PRESETS"]
    pid = _doc_id(kind, doc)
    if not isinstance(pid, str) or not SAFE_ID.match(pid):
        return [f"id '{pid}' cannot be a file name: use lower-case letters, digits, '.', '-' or '_'"]
    if origins(kind).get(pid) == "shipped":
        return [f"'{pid}' is a shipped preset and is not overwritten; save it under a new id"]
    problems = check(kind, doc)
    if problems:
        return problems
    text: Callable[[Any], str] = lambda d: json.dumps(d, indent=2, ensure_ascii=False) + "\n"
    if kind == "classifications":
        folder = paths.USER_PRESETS / kind / pid
        folder.mkdir(parents=True, exist_ok=True)
        (folder / "codelist.json").write_text(text(doc["codeList"]), encoding="utf-8")
        (folder / "map.json").write_text(text(doc["map"]), encoding="utf-8")
    else:
        folder = paths.USER_PRESETS / kind
        folder.mkdir(parents=True, exist_ok=True)
        (folder / f"{pid}.json").write_text(text(doc), encoding="utf-8")
    return []


def delete(kind: str, pid: str) -> bool:
    """Remove a user preset. False when there is no user preset with that id (shipped ones are never removed)."""
    if kind not in KINDS or origins(kind).get(pid) != "user" or not SAFE_ID.match(pid):
        return False
    if kind == "classifications":
        folder = cast(Path, paths.USER_PRESETS) / kind / pid
        for f in folder.glob("*.json"):
            f.unlink()
        folder.rmdir()
    else:
        (cast(Path, paths.USER_PRESETS) / kind / f"{pid}.json").unlink()
    return True


def resolution() -> dict[str, Any]:
    p = PRESETS / "settings" / "resolution.json"
    return _load(p, "resolution") if p.exists() else {"unresolved": "ask"}


FEDERATION_DEFAULT = {"schemaVersion": "1.0", "id": "federation-none", "name": "No ownership", "version": "1",
                      "disciplines": {}, "storeyTolerance": 0.25, "duplicateOverlap": 0.5}


def federation() -> dict[str, Any]:
    p = PRESETS / "settings" / "federation.json"
    return _load(p, "federation") if p.exists() else dict(FEDERATION_DEFAULT)


def load_rule_set(ref: str) -> tuple[dict[str, Any], dict[str, dict[str, Any]]]:
    """A preset id or a path to a JSON file. Returns (rule set, library for flattening)."""
    lib = rule_sets()
    if ref in lib:
        return lib[ref], lib
    p = Path(ref)
    doc = json.loads(p.read_text(encoding="utf-8"))
    validate(doc, "rules", ref)
    lib[doc["id"]] = doc
    return doc, lib


def load_dictionary(ref: str) -> dict[str, Any]:
    lib = dictionaries()
    if ref in lib:
        return lib[ref]
    doc: dict[str, Any] = json.loads(Path(ref).read_text(encoding="utf-8"))
    validate(doc, "dictionaries", ref)
    return doc


def load_classification(ref: str) -> tuple[dict[str, Any], dict[str, Any]]:
    """A preset id, or 'codelist.json,map.json'. Returns (code list, map)."""
    lib = classifications()
    if ref in lib:
        e = lib[ref]
        if not e["available"]:
            raise ValueError(f"Classification '{ref}' is not available: {e['reason']}")
        return e["codeList"], e["map"]
    cl_path, map_path = ref.split(",")
    cl = json.loads(Path(cl_path).read_text(encoding="utf-8"))
    m = json.loads(Path(map_path).read_text(encoding="utf-8"))
    validate(cl, "codelist", cl_path)
    validate(m, "map", map_path)
    return cl, m


EXPR_KEYS = {"if", "expr", "where", "partFilter", "when", "expect"}


def _problem(code: str, message: str, /, **params: Any) -> dict[str, Any]:
    """A preset problem (DEC-420): a stable `code`, its `params` (the question, item, code, entry or meaning it
    concerns, values, limits) and the English `message`, which the app shows when it doesn't know the code."""
    return {"code": code, "params": params, "message": message}


def _schema_problems(doc: Any, kind: str, where: str) -> list[dict[str, Any]]:
    schema = _schema(SCHEMA_FOR[kind])
    if schema is None:
        return []
    import jsonschema
    v = jsonschema.Draft7Validator(schema)
    part = {"code list: ": "codeList", "map: ": "map"}.get(where)
    return [_problem("schema", f"{where}{path}: {e.message[:300]}", path=path, problem=e.message[:300],
                     **({"part": part} if part else {}))
            for e in sorted(v.iter_errors(doc), key=lambda e: list(map(str, e.absolute_path)))[:25]
            for path in ['/'.join(str(p) for p in e.absolute_path) or '(root)']]


def expr_faults(node: Any, path: str = "", owner: str | None = None) -> list[dict[str, Any]]:
    """Every expression in a preset (keys known to hold one) that can't be read, without evaluating, and every
    user regex (a dictionary entry's or extractor's `regex`, a `matches` selector's value) that breaks RE2's
    rules or length cap (review A-35): `{"path", "id", "expr", "problem"}` each, `id` the outermost entry with an
    id on the way (the item, calculated item or entry it belongs to; QA BUG-024)."""
    from .expr import syntax_problem
    from .user_regex import problem as regex_problem
    out: list[dict[str, Any]] = []
    if isinstance(node, dict):
        base = f"{path}[{node['id']}]" if isinstance(node.get("id"), str) else path
        owner = owner if owner is not None else node["id"] if isinstance(node.get("id"), str) else None
        if node.get("op") == "matches" and isinstance(node.get("value"), str) and (p := regex_problem(node["value"])):
            out.append({"path": f"{base + '.' if base else ''}value", "id": owner, "expr": node["value"], "problem": f"regex: {p}"})
        for k, v in node.items():
            here = f"{base}.{k}" if base else k
            if isinstance(v, str) and (k in EXPR_KEYS or (k == "quantity" and "from" in node)):
                if (p := syntax_problem(v)):
                    out.append({"path": here, "id": owner, "expr": v, "problem": p})
            elif k == "regex" and isinstance(v, str):
                if (p := regex_problem(v)):
                    out.append({"path": here, "id": owner, "expr": v, "problem": f"regex: {p}"})
            elif k == "lineKey" and isinstance(v, list):
                out += [{"path": here, "id": owner, "expr": x, "problem": p}
                        for x in v if isinstance(x, str) and (p := syntax_problem(x))]
            else:
                out += expr_faults(v, here, owner)
    elif isinstance(node, list):
        for x in node:
            out += expr_faults(x, path, owner)
    return out


def _expr_problems(node: Any, path: str = "") -> list[dict[str, Any]]:
    """`expr_faults` as problems: `formula_syntax` or `regex_invalid`, with the entry (`id`) and the `collection`
    it is in (items, derived, manual, entries, rules…)."""
    return [_problem("regex_invalid" if fault["problem"].startswith("regex: ") else "formula_syntax",
                     f"{fault['path']}: {fault['problem']}", path=fault["path"], id=fault["id"], expr=fault["expr"],
                     problem=fault["problem"].removeprefix("regex: "),
                     collection=fault["path"].split(".")[0].split("[")[0])
            for fault in expr_faults(node, path)]


def rule_set_faults(flat: dict[str, Any]) -> list[dict[str, Any]]:
    """The formulas of a flattened rule set that can't be read: its entries' expressions (`expr_faults`, with the
    `collection` they are in: items, derived, manual…) and its formula slots' answers (`collection: "params"`).
    For a run that met one (QA BUG-024); saving one is refused by `check`."""
    from .expr import syntax_problem
    out = [{**fault, "collection": fault["path"].split(".")[0].split("[")[0]}
           for fault in expr_faults({k: v for k, v in flat.items() if k not in ("id", "params")})]
    for name, slot in (flat.get("params") or {}).items():
        values = [slot.get("value")] if slot.get("type") == "formula" else []
        values += [c.get("value") for c in slot.get("choices") or []]
        out += [{"path": f"params.{name}", "id": name, "expr": v, "problem": p, "collection": "params"}
                for v in values if isinstance(v, str) and (p := syntax_problem(v))]
    return out


def _setup_problems(rules: dict[str, Any]) -> list[dict[str, Any]]:
    steps = [step["id"] for step in rules.get("setupSteps", [])]
    problems = []
    if len(steps) != len(set(steps)):
        problems.append(_problem("setup_step_duplicate", "setup step ids must be unique",
                                 steps=sorted({s for s in steps if steps.count(s) > 1})))
    if "skip" in steps:
        problems.append(_problem("setup_step_reserved", "'skip' is reserved for item switches and cannot be a setup step"))
    used = set()
    entries = rules["items"] + rules.get("derived", []) + rules.get("manual", [])
    switches = {entry["enabled"]["param"] for entry in entries if isinstance(entry.get("enabled"), dict)}
    for name, slot in rules["params"].items():
        step = slot.get("setup")
        if step == "skip":
            if name not in switches or slot.get("type") != "boolean" or slot.get("dependsOn"):
                problems.append(_problem("setup_skip_needs_switch", f"slot {name}: setup 'skip' needs a top-level item switch",
                                         question=name))
        elif step is not None:
            if step not in steps:
                problems.append(_problem("setup_step_unknown", f"slot {name}: setup step '{step}' is not defined",
                                         question=name, step=step))
            elif slot.get("question"):
                used.add(step)
    problems += [_problem("setup_step_empty", f"setup step '{step}' has no questions", step=step)
                 for step in dict.fromkeys(steps) if step not in used]
    return problems


def answers(slot: dict[str, Any]) -> str:
    """A choice slot's answers as a person reads them (its option labels)."""
    labels = slot.get("optionLabels") or {}
    return ", ".join(str(labels.get(o, o)) for o in slot.get("options", []))


def slot_problem(slot: dict[str, Any]) -> str | None:
    fault = slot_fault(slot)
    return fault["message"] if fault else None


def slot_fault(slot: dict[str, Any]) -> dict[str, Any] | None:
    """Why a flattened slot's answer doesn't fit the slot (its type, its options), or None.

    Strict, unlike the Excel template's cell reader (`sheets/templates.parse_answer`): the answer is JSON."""
    kind, value = slot.get("type"), slot.get("value")
    shown = value if value is None or isinstance(value, (str, int, float, bool)) else json.dumps(value)
    if kind is None:
        return _problem("question_new_untyped", "not defined in the rule set it extends; a new slot needs a type and a label.")
    if kind == "number":
        if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
            return _problem("answer_not_number", f"'{value}' is not a number.", value=shown)
    elif kind == "boolean":
        if not isinstance(value, bool):
            return _problem("answer_not_yes_no", f"'{value}' is not yes or no.", value=shown)
    elif kind == "choice":
        if value not in slot.get("options", []):
            return _problem("answer_not_option", f"'{value}' is not one of the answers: {answers(slot)}.", value=shown,
                            options=list(slot.get("options", [])))
    elif not isinstance(value, str):
        return _problem("answer_not_text", f"'{value}' is not text.", value=shown)
    return None


@lru_cache(maxsize=1)
def _scope_validator() -> Any:
    import jsonschema
    schema = _schema("run-request")
    return jsonschema.validators.validator_for(schema)({"$ref": "#/definitions/ModelScope", "definitions": schema["definitions"]})


def selector_faults(sel: Any, path: str) -> list[dict[str, Any]]:
    """The expressions and regexes of a Selector that can't be read, nested ones included: `{"path", "expr",
    "problem"}` each, `path` as a JSON path from `path` (`exclude/1/expr`). Never evaluates."""
    from .expr import syntax_problem
    from .user_regex import problem as regex_problem
    if not isinstance(sel, dict):
        return []
    out: list[dict[str, Any]] = []
    for key in ("all", "any"):
        for n, inner in enumerate(sel.get(key) or [] if isinstance(sel.get(key), list) else []):
            out += selector_faults(inner, f"{path}/{key}/{n}")
    if "not" in sel:
        out += selector_faults(sel["not"], f"{path}/not")
    if isinstance(sel.get("expr"), str) and (p := syntax_problem(sel["expr"])):
        out.append({"path": f"{path}/expr", "expr": sel["expr"], "problem": p})
    if sel.get("op") == "matches" and isinstance(sel.get("value"), str) and (p := regex_problem(sel["value"])):
        out.append({"path": f"{path}/value", "expr": sel["value"], "problem": f"regex: {p}"})
    return out


def scope_faults(scope: Any) -> list[dict[str, Any]]:
    """A scope's selectors that can't be read (QA BUG-021), each with its `side` and its `rule` number from 1."""
    if not isinstance(scope, dict):
        return []
    return [{**fault, "side": side, "rule": n + 1}
            for side in ("exclude", "include") if isinstance(scope.get(side), list)
            for n, sel in enumerate(scope[side]) for fault in selector_faults(sel, f"{side}/{n}")]


def scope_problems(scope: Any) -> list[str]:
    return [problem["message"] for problem in scope_problem_details(scope)]


def scope_problem_details(scope: Any) -> list[dict[str, Any]]:
    """Problems with a model's scope (`ModelScope` in run-request.schema.json): unknown keys included (TF-074),
    and an expression or regex the engine can't read (QA BUG-021: the schema only asks for text, so
    `{"expr": "length >"}` was saved and every run on the model failed)."""
    validator = _scope_validator()
    problems = [_problem("schema", f"{path}: {e.message[:300]}", path=path, problem=e.message[:300])
                for e in sorted(validator.iter_errors(scope), key=lambda e: list(map(str, e.absolute_path)))[:25]
                for path in ['/'.join(str(p) for p in e.absolute_path) or '(root)']]
    return problems or [_problem("regex_invalid" if fault["problem"].startswith("regex: ") else "formula_syntax",
                                 f"{fault['path']}: {fault['problem']}", path=fault["path"], expr=fault["expr"],
                                 problem=fault["problem"].removeprefix("regex: "), side=fault["side"], rule=fault["rule"])
                        for fault in scope_faults(scope)[:25]]


def check(kind: str, doc: dict[str, Any], library: list[dict[str, Any]] | None = None) -> list[str]:
    """Problems with a draft preset, as messages. [] = the engine would accept it. See `check_details`."""
    return [problem["message"] for problem in check_details(kind, doc, library)]


def check_details(kind: str, doc: dict[str, Any], library: list[dict[str, Any]] | None = None) -> list[dict[str, Any]]:
    """Problems with a draft preset, each `{code, params, message}` (DEC-420; codes in docs/architecture/engine.md
    and the app's `library.problems` messages). [] = the engine would accept it.

    kind: rules | dictionaries | classifications ({"codeList", "map"}) | resolution | federation | model-scope (a
    model's `scope`).
    `library`: other unsaved drafts of the same kind, so a draft patch can extend a draft.
    Uses the same checks as loading and the preset tests; never runs a model.
    """
    from .classify import code_targets
    from .rules import UnknownParent, flatten, integrity_faults
    P = _problem
    if kind == "model-scope":
        return scope_problem_details(doc)
    if kind == "rules":
        problems = _schema_problems(doc, "rules", "")
        if not problems:
            lib = {**rule_sets(), **{d["id"]: d for d in library or [] if isinstance(d, dict) and "id" in d}}
            lib[doc["id"]] = doc
            try:
                flat = flatten(doc, lib)
                problems += integrity_faults(flat)
                problems += _setup_problems(flat)
                problems += [{**sp, "params": {"question": k, **sp["params"]}, "message": f"slot {k}: {sp['message']}"}
                             for k, p in flat["params"].items() if (sp := slot_fault(p))]
                from .expr import syntax_problem
                problems += [P("answer_formula_syntax", f"slot {k}: {fe}", question=k, problem=fe) for k, p in flat["params"].items()
                             if p.get("type") == "formula" and isinstance(p.get("value"), str) and (fe := syntax_problem(p["value"]))]
                problems += [P("choice_formula_syntax", f"slot {k}, choice '{c.get('label')}': {ce}", question=k,
                               choice=c.get("label"), problem=ce) for k, p in flat["params"].items()
                             for c in p.get("choices") or [] if (ce := syntax_problem(c.get("value") or ""))]
                problems += [P("answer_out_of_range", f"slot {k}: answer {p['value']} is outside the allowed range {p.get('min', '')}..{p.get('max', '')}",
                               question=k, value=p["value"], min=p.get("min"), max=p.get("max"))
                             for k, p in flat["params"].items() if p.get("type") == "number" and isinstance(p.get("value"), (int, float))
                             and ((p.get("min") is not None and p["value"] < p["min"]) or (p.get("max") is not None and p["value"] > p["max"]))]
                sections = {s["id"] for s in flat.get("sections", [])}
                problems += [P("section_unknown", f"slot {k}: section '{p['section']}' is not defined", question=k, section=p["section"])
                             for k, p in flat["params"].items() if p.get("section") and sections and p["section"] not in sections]
            except UnknownParent as e:
                problems.append(P("extends_unknown", str(e), ruleSet=e.rule_set, parent=e.parent))
            except (ValueError, KeyError, RecursionError) as e:
                problems.append(P("extends_loop", "The extends chain loops back on itself") if isinstance(e, RecursionError)
                                else P("rule_set_unreadable", str(e), problem=str(e)))
        return problems + _expr_problems({k: v for k, v in doc.items() if k != "id"})
    if kind == "dictionaries":
        problems = _schema_problems(doc, "dictionaries", "")
        if problems:
            return problems
        known = {t["id"] for d in dictionaries().values() if d["id"] != doc["id"] for t in d.get("terms", [])}
        known |= {t["id"] for t in doc.get("terms", [])}
        problems += [P("meaning_broader_unknown", f"term '{t['id']}' is under '{t['broader']}', which is not defined",
                       meaning=t["id"], broader=t["broader"])
                     for t in doc.get("terms", []) if t.get("broader") and t["broader"] not in known]
        problems += [P("entry_meaning_unknown", f"entry '{e['id']}' points to undefined term '{e['term']}'", entry=e["id"], meaning=e["term"])
                     for e in doc["entries"] if e["term"] not in known]
        for dup in {i for i in [e["id"] for e in doc["entries"]] if [e["id"] for e in doc["entries"]].count(i) > 1}:
            problems.append(P("entry_duplicate", f"entry id '{dup}' is used more than once", entry=dup))
        return problems + _expr_problems({k: v for k, v in doc.items() if k != "id"})
    if kind == "resolution":
        problems = _schema_problems(doc, "resolution", "")
        if problems:
            return problems
        from .measure import CONTRADICTION, CONTRADICTION_BLOCK
        warn = doc.get("contradictionWarnPct", CONTRADICTION * 100)
        block = doc.get("contradictionBlockPct", CONTRADICTION_BLOCK * 100)
        if block < warn:
            problems.append(P("contradiction_block_below_warn",
                              f"contradictionBlockPct ({block:g}) is below contradictionWarnPct ({warn:g}): a contradiction "
                              f"must be asked before it can block", block=block, warn=warn))
        return problems + _expr_problems({k: v for k, v in doc.items() if k != "id"})
    if kind == "federation":
        problems = _schema_problems(doc, "federation", "")
        if problems:
            return problems
        # Ranges are checked here, not in the schema, so a stored preset outside them still runs (review E-19).
        if doc["storeyTolerance"] < 0:
            problems.append(P("storey_tolerance_negative", f"storeyTolerance ({doc['storeyTolerance']:g}) is below 0: it is a distance in metres",
                              value=doc["storeyTolerance"]))
        if not 0 < doc["duplicateOverlap"] <= 1:
            problems.append(P("duplicate_overlap_range", f"duplicateOverlap ({doc['duplicateOverlap']:g}) is outside 0..1 (above 0): it is a share of "
                              f"the smaller box, and 0 would make every pair of one class a duplicate", value=doc["duplicateOverlap"]))
        return problems + _expr_problems({k: v for k, v in doc.items() if k != "id"})
    if kind == "classifications":
        from .templates import check_faults as check_item_text

        cl, m = cast(Any, doc.get("codeList")), cast(Any, doc.get("map"))
        problems = _schema_problems(cl, "codelist", "code list: ") + _schema_problems(m, "map", "map: ")
        if problems:
            return problems
        measured = _schema("measured-element")
        fields = set(measured["definitions"]["MeasuredElement"]["properties"]) if measured else set()
        for entry in cl["codes"]:
            if template := entry.get("description"):
                problems.extend({**f, "params": {"code": entry["code"], **f["params"]}, "message": f"code '{entry['code']}': {f['message']}"}
                                for f in check_item_text(template, fields))
        codes = [c["code"] for c in cl["codes"]]
        known = set(codes)
        problems += [P("code_no_title", f"code '{c['code']}' has no title", code=c["code"]) for c in cl["codes"] if not c["title"].strip()]
        problems += [P("code_duplicate", f"code '{c}' appears more than once", code=c) for c in sorted({c for c in codes if codes.count(c) > 1})]
        problems += [P("code_parent_missing", f"code '{c['code']}' has parent '{c['parent']}', which is not in the list",
                       code=c["code"], parent=c["parent"])
                     for c in cl["codes"] if c.get("parent") and c["parent"] not in known]
        if m["codeList"] != cl["id"]:
            problems.append(P("map_code_list_mismatch", f"map points to code list '{m['codeList']}', but the code list id is '{cl['id']}'",
                              mapCodeList=m["codeList"], codeList=cl["id"]))
        for r in m["rules"]:
            problems += [P("map_code_missing", f"map rule '{r['id']}' gives code '{c}', which is not in the code list", rule=r["id"], code=c)
                         for c in code_targets(r["code"]) if c not in known]
        unmapped = m["onUnmapped"]
        if isinstance(unmapped, dict) and unmapped.get("code") not in known:
            problems.append(P("unmapped_code_missing", f"default code for unmapped lines '{unmapped.get('code')}' is not in the code list",
                              code=unmapped.get("code")))
        return problems + _expr_problems({k: v for k, v in m.items() if k != "id"})
    raise ValueError(f"unknown preset kind '{kind}'")


def flattened(doc: dict[str, Any], library: list[dict[str, Any]] | None = None, *,
              include_local: bool = True) -> dict[str, Any] | None:
    """The draft rule set with its extends chain resolved, as the engine would run it; None if it cannot be."""
    from .rules import flatten
    lib = rule_sets() if include_local else {}
    lib.update({d["id"]: d for d in library or [] if isinstance(d, dict) and "id" in d})
    try:
        lib[doc["id"]] = doc
        return flatten(doc, lib)
    except Exception:  # a broken draft: check() reports why
        return None


def terms() -> list[dict[str, Any]]:
    out: dict[str, dict[str, Any]] = {}
    for d in dictionaries().values():
        for t in d.get("terms", []):
            out[t["id"]] = {"id": t["id"], "label": t["label"], "category": t["category"]}
    return sorted(out.values(), key=lambda t: t["id"])


DEFAULTS = {"ruleSet": "as-modelled", "dictionaries": ["global-seed"], "classifications": ["acme-cost-codes"]}


def env_or(name: str, default: str) -> str:
    return os.environ.get(name, default)
