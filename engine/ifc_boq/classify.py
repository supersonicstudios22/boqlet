"""
classify.py - input (3): ClassificationMap + CodeList -> codes on BoQ lines.

Classification only labels lines; it never changes a quantity. For each system,
each line gets at most one code, chosen by (in the map's `sources` order):
  decision  a user's answer to an "unclassified" question
  ifc       classification references already on the line's elements in the IFC
  map       the map's rules (highest priority wins; ties -> first, or a question)
Lines no rule codes follow `onUnmapped` (flag | ask | default code).
"""
from __future__ import annotations

import re
from collections import Counter
from collections.abc import Callable
from typing import Any

from .expr import Expr
from .log import CalcLog
from .templates import render


def fill_item_texts(lines: list[dict[str, Any]], classifications: list[tuple[dict[str, Any], dict[str, Any]]],
                    evaluator: Expr, context: dict[str, Any], warnings: list[dict[str, Any]],
                    words: Callable[[str | None], Callable[[str], str]] | None = None) -> None:
    """`words(locale)`: a term id -> its label in that language (E-14); each code list's own `locale` decides."""
    texts = {code_list["id"]: {c["code"]: c["description"] for c in code_list["codes"] if c.get("description")}
             for code_list, _ in classifications}
    word_of = {code_list["id"]: words(code_list.get("locale")) for code_list, _ in classifications} if words else {}
    for line in lines:
        for system, code in line.get("codes", {}).items():
            if not (template := texts.get(system, {}).get(code["code"])):
                continue
            part = line["_parts"][0] if line.get("_parts") else line.get("_text_context", {})
            props = part.get("props", {})
            fields = {**part, **line_fields(line), **context, "quantity": line["quantity"], "qty": line["quantity"],
                      "description": line["description"],
                      "fire_rating": fire_rating(props)}
            blanks: set[str] = set()
            code["text"] = render(template, evaluator, fields, blanks.add, words=word_of.get(system))
            for blank in sorted(blanks):
                warnings.append({"code": "item_text_blank", "ruleId": line["ruleId"],
                                 "message": f"[{system}] '{line['description']}': no value for '{{{blank}}}'.",
                                 "params": {"system": system, "lineKey": line["key"],
                                            "description": line["description"], "blank": blank}})


def _bare(text: str) -> str:
    return re.sub(r"[\s_\-]+", "", text).casefold()


def fire_rating(props: dict[str, Any]) -> Any:
    """The element's `*.FireRating`, or None when the model states none. A value that only repeats the property's
    name ("FireRating", "Fire Rating": authoring tools' unfilled placeholders) states nothing (review G-038)."""
    for key, value in props.items():
        if not key.endswith(".FireRating") or value is None:
            continue
        if isinstance(value, str) and (not value.strip() or _bare(value) == _bare(key.rsplit(".", 1)[1])):
            continue
        return value
    return None


def line_fields(line: dict[str, Any]) -> dict[str, Any]:
    """Fields a LineMatch `where` can read (see classification.ts)."""
    f = dict(line.get("_fields", {}))
    f.update({"rule_id": line["ruleId"], "rule_kind": line["ruleKind"], "tags": line.get("tags", []),
              "unit": line["unit"], "source": line["source"], "keys": line.get("keys", {}),
              "manual_kind": line.get("_manual_kind")})
    for k, v in (line.get("keys") or {}).items():
        f.setdefault(k, v)
    return f


def _match(m: dict[str, Any], line: dict[str, Any], fields: dict[str, Any], x: Expr) -> bool:
    if "all" in m:
        return all(_match(y, line, fields, x) for y in m["all"])
    if "any" in m:
        return any(_match(y, line, fields, x) for y in m["any"])
    if "not" in m:
        return not _match(m["not"], line, fields, x)
    if "ruleId" in m:
        return line["ruleId"] in (m["ruleId"] if isinstance(m["ruleId"], list) else [m["ruleId"]])
    if "tag" in m:
        tags = m["tag"] if isinstance(m["tag"], list) else [m["tag"]]
        return any(t in line.get("tags", []) for t in tags)
    if "manualKind" in m:
        return line.get("_manual_kind") in (m["manualKind"] if isinstance(m["manualKind"], list) else [m["manualKind"]])
    if "where" in m:
        return bool(x.evaluate(m["where"], fields))
    raise ValueError(f"Unknown line match {m}")


def _where_fields(m: dict[str, Any]) -> set[str]:
    out: set[str] = set()
    if "where" in m:
        out |= set(re.findall(r"[A-Za-z_][A-Za-z0-9_.]*", re.sub(r'"[^"]*"', "", m["where"])))
    for k in ("all", "any"):
        for y in m.get(k, []):
            out |= _where_fields(y)
    if "not" in m:
        out |= _where_fields(m["not"])
    return out


def code_targets(target: Any) -> list[str]:
    if isinstance(target, str):
        return [target]
    if isinstance(target, dict) and "table" in target:
        return list(target["table"].values()) + ([target["default"]] if target.get("default") else [])
    return []


def classify(lines: list[dict[str, Any]], code_list: dict[str, Any], cmap: dict[str, Any], x: Expr, log: CalcLog,
             decisions: dict[str, Any], questions: list[dict[str, Any]], warnings: list[dict[str, Any]], *,
             overrides: dict[str, Any] | None = None) -> None:
    system = code_list["id"]
    codes = {c["code"]: c for c in code_list["codes"]}
    listed = code_list.get("order") == "list"                 # review E-21: the client's order, not the codes'
    position = {c["code"]: n for n, c in enumerate(code_list["codes"])}
    for r in cmap["rules"]:
        for c in code_targets(r["code"]):
            if c not in codes:
                warnings.append({"code": "unknown_code", "message": f"[{system}] map rule '{r['id']}' emits code '{c}', not in the code list",
                                 "params": {"system": system, "mapRuleId": r["id"], "code": c}})
    sources = cmap.get("sources") or ["decision", "map"]
    by_key: dict[Any, dict[str, Any]] = {}
    ordered = sorted(lines, key=lambda l: l["ruleKind"] == "derived")       # sources before derived
    for line in ordered:
        fields = line_fields(line)
        # an answered IsExternal contradiction (D-04) decides what the map reads: "name" makes IsExternal follow
        # the wall's type, "property" lets IsExternal decide (the type is read as a plain wall). Codes only.
        # E-11: a door, window or slab names the side ("name" = its wall's or its type's IsExternal) on the element
        sides = {q: v for p in line.get("_parts", ()) for q, v in (p.get("external_sides") or {}).items()}
        for qid in sorted({q for p in line.get("_parts", ()) for q in p.get("code_contradictions", ())}):
            ans = decisions.get(qid)
            if qid in sides:
                if ans == "name":
                    fields["is_external"] = sides[qid]
            elif ans == "name":
                fields["is_external"] = bool(x.under(fields.get("element_type"), "wall.external"))
            elif ans == "property":
                fields["element_type"] = "wall"
        edit = (overrides or {}).get(line["key"], {}).get("codes", {}).get(system)
        manual = line.get("_manual_codes", {}).get(system)
        code, src, rule_id, why = None, None, None, ""
        if manual in codes:
            code, src, why = manual, "item", "code supplied by manual item"
        for s in sources:
            if code:
                break
            if s == "decision":
                ans = decisions.get(f"unclassified:{system}:{line['key']}")
                if ans:
                    code, src, why = ans, "decision", "user answer"
            elif s == "ifc" and cmap.get("ifc"):
                names = {n.lower() for n in cmap["ifc"]["systemNames"]}
                found = Counter(c["code"] for p in line.get("_parts", []) for c in p.get("ifc_classifications", [])
                                if (c.get("system") or "").lower() in names and c.get("code"))
                if found:
                    code, n = found.most_common(1)[0]
                    src, why = "ifc", f"from IFC classification on {n} element(s)"
            elif s == "map":
                cands = [r for r in cmap["rules"] if _match(r["match"], line, fields, x)]
                if not cands:
                    continue
                top = max(r.get("priority", 0) for r in cands)
                best = [r for r in cands if r.get("priority", 0) == top]
                rule = best[0]
                qid = f"classconflict:{system}:{line['key']}"
                if len(best) > 1 and decisions.get(qid) in codes:
                    # the answer to the conflict chooses the code (review D-04): classification only
                    code, src, why = decisions[qid], "decision", "user answer to a code conflict"
                    break
                if len(best) > 1 and cmap.get("onConflict") == "ask" and edit not in codes:
                    questions.append({"id": qid, "kind": "classification_conflict",
                                      "code": "question.classification_conflict",
                                      "params": {"system": code_list["name"], "description": line["description"],
                                                 "rules": [r["id"] for r in best], "priority": top},
                                      "blocking": False, "message": f"[{code_list['name']}] '{line['description']}': map rules "
                                      f"{', '.join(r['id'] for r in best)} all match with priority {top}.",
                                      "answer": {"kind": "code", "system": system}})
                t = rule["code"]
                if isinstance(t, str):
                    code = t
                elif t.get("fromSource"):
                    code = by_key.get(line.get("_source_key"), {}).get("code")
                else:
                    lk = t["lookup"]
                    val = fields.get(lk[5:]) if lk.startswith("keys.") else fields.get(lk)
                    code = t["table"].get(str(val), t.get("default"))
                src, rule_id, why = "map", rule["id"], f"map rule '{rule['id']}'"
                if rule.get("expect") and code and not x.evaluate(rule["expect"], fields):
                    # the code contradicts the model (review A-21): kept, and said
                    warnings.append({"code": "code_check", "ruleId": line["ruleId"],
                                     "params": {"system": system, "description": line["description"], "code": code,
                                                "mapRuleId": rule["id"], "expect": rule["expect"]},
                                     "message": f"[{system}] '{line['description']}' got code '{code}' from map rule "
                                                f"'{rule['id']}', but the line does not meet the rule's check "
                                                f"({rule['expect']})."})
                risky = (_where_fields(rule["match"]) | ({t["lookup"]} if isinstance(t, dict) and "lookup" in t else set())) \
                    & set(line.get("_mixed", []))
                if risky:
                    warnings.append({"code": "mixed_line", "ruleId": line["ruleId"],
                                     "params": {"system": system, "description": line["description"],
                                                "fields": sorted(risky), "mapRuleId": rule["id"]},
                                     "message": f"[{system}] '{line['description']}' mixes elements with different "
                                                f"{', '.join(sorted(risky))}; map rule '{rule['id']}' depends on it. "
                                                f"Add the field to the rule's lineKey so the line splits."})
        if not code:
            unm = cmap.get("onUnmapped", "flag")
            if isinstance(unm, dict):
                code, src, why = unm["code"], "default", "onUnmapped default"
            elif unm == "ask" and edit not in codes:
                questions.append({"id": f"unclassified:{system}:{line['key']}", "kind": "unclassified", "blocking": False,
                                  "code": "question.unclassified",
                                  "params": {"system": code_list["name"], "description": line["description"]},
                                  "message": f"[{code_list['name']}] no code for '{line['description']}'.",
                                  "answer": {"kind": "code", "system": system}})
        if code and code not in codes:
            warnings.append({"code": "unknown_code", "message": f"[{system}] line '{line['description']}' got code '{code}', not in the code list",
                             "params": {"system": system, "description": line["description"], "code": code}})
            code = None
        if edit in codes:
            line.setdefault("overridden", {}).setdefault("engineCodes", {})[system] = code
            code, src, rule_id, why = edit, "decision", None, "user edit"
        elif edit is not None:
            # BR-09: an edit is never dropped silently; the line keeps the engine's code and says why.
            message = (f"[{code_list['name']}] the edit moving '{line['description']}' to code '{edit}' is not applied: "
                       f"the code is not in the code list")
            warnings.append({"code": "unknown_code", "message": message, "ruleId": line["ruleId"],
                             "params": {"system": system, "description": line["description"], "code": edit, "edit": True}})
            line.setdefault("notes", []).append(f"edit to code {edit} not applied: not in {code_list['name']}")
            log.warn("decision", message, ruleId=line["ruleId"], lineKey=line["key"], code="log.decision.edit_not_applied",
                     params={"system": code_list["name"], "description": line["description"], "code": edit})
        if code:
            path: list[dict[str, Any]] = []
            cur, guard = codes[code], 0
            while cur and guard < 20:
                # a list kept in its own order (review E-21): each step says where it stands in the list
                path.insert(0, {"code": cur["code"], "title": cur["title"],
                                **({"order": position[cur["code"]]} if listed else {})})
                cur = codes.get(cur.get("parent"))
                guard += 1
            lc = {"system": system, "code": code, "title": codes[code]["title"], "path": path, "source": src}
            if rule_id:
                lc["mapRuleId"] = rule_id
            line.setdefault("codes", {})[system] = lc
            by_key[line["key"]] = lc
            log.detail("classify", f"[{system}] '{line['description']}' -> {code} {codes[code]['title']} ({why})",
                       ruleId=line["ruleId"], lineKey=line["key"],
                code="log.classify.assigned", params=dict(
                    system=system, description=line['description'], code=code, title=codes[code]['title'],
                    source=src, mapRuleId=rule_id,
                ))
        else:
            line.setdefault("codes", {})
            log.detail("classify", f"[{system}] '{line['description']}' -> no code", ruleId=line["ruleId"], lineKey=line["key"],
                code="log.classify.unassigned", params=dict(system=system, description=line['description']))
    n = sum(1 for l in lines if system in l.get("codes", {}))
    log.info("classify", f"[{code_list['name']}] {n} of {len(lines)} lines coded",
        code="log.classify.summary", params=dict(system=code_list['name'], coded=n, total=len(lines)))
