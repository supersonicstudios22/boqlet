"""
rules.py - input (2): execute a rule set (OurRuleType, packages/types/src/rules.ts)
against MeasuredElement[] and produce BoQ lines.

  flatten()      RuleSetPatch chain -> one RuleSet (snapshot stored with the result)
  integrity()    problems in a rule set regardless of the model
  RuleEngine     selection, quantities (QuantitySpec), deductions, breakdowns, line keys,
                 bands, rounding, claims, onMissing, derived rules, manual items

Every number is explained in the calculation log ("quantity" / "derived" stages) and in
each line's trace, so a user can see exactly how it was produced.
"""
from __future__ import annotations

import json
import re
from collections import Counter, defaultdict
from collections.abc import Callable
from functools import cache
from itertools import combinations
from typing import Any, cast

from . import user_regex
from .expr import Expr, ExprError, compile_expr, fmt, step_round
from .log import CalcLog
from .measure import scale_label
from .overrides import apply_quantity
from .paths import SCHEMAS
from .templates import reads_term
from .templates import render as render_template
from .trace_steps import collect, quantity_delta, slot, step
from .units import DIMENSION, PER_SI, unit_problem


@cache
def measured_fields() -> frozenset[str]:
    """The MeasuredField names (measured.ts): a trace input names only these, since the API reads `field` as that enum."""
    doc = json.loads((SCHEMAS / "measured-element.schema.json").read_text(encoding="utf-8"))
    return frozenset(doc["definitions"]["MeasuredField"]["enum"])


def part_sources(el: dict[str, Any], single: bool) -> dict[str, Any]:
    """A layer or material part's sources (C-10): its thickness is the layer's, its volumes the element's area
    times it, unless it is the element's only layer (its own volumes, A-14)."""
    out = {**(el.get("sources") or {}), "thickness": {"basis": "layer_set"}}
    if not single:
        out["net_volume"] = {"basis": "area_thickness", "uses": ["net_area", "thickness"]}
        out["gross_volume"] = {"basis": "area_thickness", "uses": ["gross_area", "thickness"]}
    return out


# the names a formula reads, with `src.` (a derived line's element) but not `p.` or `building.` (C-10)
FACE_AREA = re.compile(r"(?<![\w.])(?:src\.)?faces\.(gross_area|net_area)\b")
FIELD_NAME = re.compile(r"(?<![\w.])(?:src\.)?([A-Za-z_]\w*)")
UNIT_SCALE_FIELDS = {"net_volume": "volume", "net_area": "area", "length": "length"}   # MeasuredElement.unit_scale

UNIT_DEFAULT = {"count": "nr", "length": "m", "area": "m2", "volume": "m3", "mass": "kg", "perimeter": "m"}
UNIT_FACTOR: dict[str, float] = PER_SI    # from SI (m, m2, m3, kg, nr): the unit registry (units.ts, review A-28)
# What a line unit measures, for the double-count check (review A-20): the registry's dimension; a unit not
# in it is its own family.
UNIT_FAMILY: dict[str, str] = DIMENSION
MIXABLE = ("material", "element_type", "storey", "storey_elevation", "predefined_type", "is_external", "ifc_class", "family")


# ============================================================================ rule sets
def chain_label(doc: dict[str, Any]) -> str:
    """How a rule set is named in a chain (review A-34): its name and version, never an id (the API gives a parent
    version the id `version-<uuid>`)."""
    name = doc.get("name") or doc.get("id")
    return f"{name} v{doc['version']}" if doc.get("version") else str(name)


class UnknownParent(ValueError):
    """A rule set extends one the library doesn't have."""

    def __init__(self, rule_set: str, parent: str):
        super().__init__(f"Rule set '{rule_set}' extends unknown rule set '{parent}'")
        self.rule_set, self.parent = rule_set, parent


def flatten(target: dict[str, Any], library: dict[str, dict[str, Any]]) -> dict[str, Any]:
    """params merge by name; sections merge by id; items / derived / manual override by id; `remove` drops ids."""
    if "extends" not in target:
        out: dict[str, Any] = json.loads(json.dumps(target))
        out.setdefault("derived", [])
        out.setdefault("manual", [])
        out["chain"] = [target["id"]]
        out["chain_labels"] = [chain_label(target)]
        return out
    if target["extends"] not in library:
        raise UnknownParent(target["id"], target["extends"])
    base = flatten(library[target["extends"]], library)
    for name, p in (target.get("params") or {}).items():
        base["params"][name] = {**base["params"].get(name, {}), **p}
    if "scope" in target:
        base["scope"] = target["scope"]
    if "setupSteps" in target:
        base["setupSteps"] = target["setupSteps"]
    if "inputRequirements" in target:                # review D-46: a patch's IDS replaces its parent's
        base["inputRequirements"] = target["inputRequirements"]
    if target.get("lineKeyWords"):
        base["lineKeyWords"] = {**base.get("lineKeyWords", {}), **target["lineKeyWords"]}
    if target.get("sections"):
        sections = {s["id"]: s for s in base.get("sections", [])}
        for s in target["sections"]:
            sections[s["id"]] = {**sections.get(s["id"], {}), **s}
        base["sections"] = list(sections.values())
    removed = set(target.get("remove", []))
    for key in ("items", "derived", "manual"):
        cur = {x["id"]: x for x in base.get(key, [])}
        for x in target.get(key, []):
            cur[x["id"]] = x
        base[key] = [x for x in cur.values() if x["id"] not in removed]
    for k in ("id", "name", "version"):
        base[k] = target[k]
    base["meta"] = {**base.get("meta", {}), **target.get("meta", {})}
    if target.get("defaults"):
        base["defaults"] = {**base.get("defaults", {}), **target["defaults"]}
    base["chain"] = base["chain"] + [target["id"]]
    base["chain_labels"] = base.get("chain_labels", []) + [chain_label(target)]
    base.pop("extends", None)
    base.pop("remove", None)
    return base


def integrity(rules: dict[str, Any]) -> list[str]:
    return [fault["message"] for fault in integrity_faults(rules)]


def integrity_faults(rules: dict[str, Any]) -> list[dict[str, Any]]:
    """`integrity` with a stable `code` and its `params` each (DEC-420), sorted and unique by message."""
    ids = {x["id"] for x in rules["items"]}
    out: list[dict[str, Any]] = [{"code": "derived_source_missing", "params": {"item": d["id"], "source": src},
            "message": f"derived rule '{d['id']}' reads from '{src}', which does not exist (removed or renamed?)"}
           for d in rules.get("derived", []) for src in d["from"] if src not in ids]
    params = set(rules["params"])
    formula_slots = [{"id": f"slot {k}", "slot": k, "value": p["value"]} for k, p in rules["params"].items() if p.get("type") == "formula"]
    for x in rules["items"] + rules.get("derived", []) + rules.get("manual", []) + formula_slots:
        blob = json.dumps({k: v for k, v in x.items() if k != "slot"})
        for ref in re.findall(r'"param":\s*"([^"]+)"', blob) + re.findall(r"\bp\.([A-Za-z_][A-Za-z0-9_]*)", blob):
            if ref not in params:
                where = {"question": x["slot"]} if "slot" in x else {"item": x["id"]}
                out.append({"code": "question_undefined", "params": {**where, "param": ref},
                            "message": f"'{x['id']}' uses parameter '{ref}', which is not defined"})
    out += unit_faults(rules)
    if ids_xml := (rules.get("inputRequirements") or {}).get("ids"):       # review D-46: an IDS that can't be read
        from .ids_check import IdsError, parse_ids
        try:
            parse_ids(ids_xml)
        except IdsError as exc:
            out.append({"code": "ids_unreadable", "params": {"problem": str(exc)}, "message": f"input requirements (IDS): {exc}"})
    unique = {fault["message"]: fault for fault in reversed(out)}
    return [unique[m] for m in sorted(unique)]


def unit_problems(rules: dict[str, Any]) -> list[str]:
    return [fault["message"] for fault in unit_faults(rules)]


def unit_faults(rules: dict[str, Any]) -> list[dict[str, Any]]:
    """Units the registry does not know, or of the wrong dimension for their quantity (review A-28): `cm` on an
    area, `l` on a length, `furlong`. A slot holding the unit is resolved first. `code` unit_unknown or
    unit_dimension, `params` the item, the unit and (wrong dimension) the quantity kind and the units it takes."""
    from .units import KIND_DIMENSION, UNITS, of_dimension
    params = {k: p.get("value") for k, p in rules.get("params", {}).items()}
    val: Callable[[Any], Any] = lambda v: params.get(v["param"]) if isinstance(v, dict) and set(v) == {"param"} else v
    out: list[dict[str, Any]] = []

    def fault(item: str, where: str, unit: Any, kind: str | None, p: str) -> None:
        if unit not in UNITS:
            out.append({"code": "unit_unknown", "params": {"item": item, "unit": unit}, "message": f"{where}: {p}"})
        else:
            want = KIND_DIMENSION.get(kind or "")
            out.append({"code": "unit_dimension", "params": {"item": item, "unit": unit, "kind": kind, "units": list(of_dimension(want)) if want else []},
                        "message": f"{where}: {p}"})

    def spec(s: Any, item: str, where: str) -> None:
        if not isinstance(s, dict):
            return
        kind = s.get("kind")
        if kind == "choose":
            for name, option in (s.get("options") or {}).items():
                spec(option, item, f"{where}, option '{name}'")
        elif kind == "when":
            spec(s.get("then"), item, f"{where}, then")
            spec(s.get("else"), item, f"{where}, else")
        elif (p := unit_problem(val(s.get("unit")), kind)):
            fault(item, where, val(s.get("unit")), kind, p)
    for item in rules.get("items", []):
        spec(item.get("quantity"), item["id"], f"item '{item['id']}'")
    for entry in rules.get("derived", []) + rules.get("manual", []):
        if (p := unit_problem(val(entry.get("unit")))):
            fault(entry["id"], f"'{entry['id']}'", val(entry.get("unit")), None, p)
    return out


def enabled_view(flat: dict[str, Any]) -> dict[str, Any]:
    """The rule set as it runs: enabled items, derived and manual rules only, parameter slots
    replaced by their values (formula slots included). What 'used by the current rules' means."""
    params = {k: p.get("value") for k, p in flat.get("params", {}).items()}

    def fill(v: Any) -> Any:
        if isinstance(v, dict):
            if set(v) == {"param"}:
                return fill(params.get(v["param"]))
            return {k: fill(x) for k, x in v.items()}
        if isinstance(v, list):
            return [fill(x) for x in v]
        return v
    on: Callable[[Any], bool] = lambda r: fill(r.get("enabled", True)) is not False
    return {k: [fill(r) for r in flat.get(k, []) if on(r)] for k in ("items", "derived", "manual")}


NAME_FIELDS = ("material", "element_type", "space_type", "layers", "family_name", "type_name")
EXPRESSION_KEYS = {"if", "expr", "where", "partFilter", "when", "expect", "quantity"}
SCOPES = {"src", "keys"}                 # src.material, keys.material: the field after the scope


def expression_fields(src: str) -> set[str]:
    """The element fields an expression reads, from its syntax tree (review A-26): `material` in
    UNDER(material, "x"), `layers` in SUM(src.layers.area WHERE ...) and the fields its WHERE reads. Parameters
    (`p.`), building values and literals are not fields; text inside a string literal is not either."""
    from .expr import compile_expr
    out: set[str] = set()

    def field(path: Any) -> None:
        path = [x for x in path if isinstance(x, str)]
        if path and path[0] in SCOPES:
            path = path[1:]
        if path and path[0] not in ("p", "building"):
            out.add(path[0])

    def walk(node: Any) -> None:
        if not isinstance(node, tuple) or not node:
            return
        if not isinstance(node[0], str):     # a tuple of nodes (a call's arguments)
            for item in node:
                walk(item)
            return
        if node[0] == "var":
            field(node[1])
            return
        if node[0] == "agg":
            field(node[2])
            walk(node[3])
            return
        for item in node[1:]:
            walk(item)
    try:
        walk(compile_expr(src))
    except ValueError:                   # a syntax error: the preset check reports it
        pass
    return out


def referenced_fields(rules: dict[str, Any], maps: list[dict[str, Any]]) -> set[str]:
    """Which name fields (NAME_FIELDS) the rules and maps actually read, and so which unknown names block
    (review A-26). Read from the parsed expressions (where, if, expr, partFilter, quantity formulas, line keys,
    description templates), selector and band `field`s, lookup tables and breakdowns (`layer` reads the layers,
    `material` the layers and their materials); labels, ids, notes and string literals never count."""
    from .templates import BLANK, _source
    fields: set[str] = set()

    def walk(node: Any) -> None:
        if isinstance(node, list):
            for x in node:
                walk(x)
            return
        if not isinstance(node, dict):
            return
        for k, v in node.items():
            if isinstance(v, str):
                if k in EXPRESSION_KEYS:
                    fields.update(expression_fields(v))
                elif k == "field":
                    fields.add(v.split(".")[0])
                elif k == "lookup":
                    fields.add(v.removeprefix("keys.").split(".")[0])
                elif k == "description":
                    for m in BLANK.finditer(v):
                        fields.update(expression_fields(_source(m)))
                elif k == "breakdown":
                    fields.update({"layer": {"layers"}, "material": {"layers", "material"}}.get(v, set()))
            elif k == "lineKey" and isinstance(v, list):
                for x in v:
                    if isinstance(x, str):
                        fields.update(expression_fields(x))
            else:
                walk(v)
    walk({"rules": rules, "maps": maps})
    return fields & set(NAME_FIELDS)


# ============================================================================ engine
IFC_SCHEMAS = ("IFC2X3", "IFC4", "IFC4X3")


@cache
def ifc_kinds(cls: str) -> frozenset[str]:
    """`cls` and every IFC class it is a subtype of, in any schema the engine reads (IfcFurniture -> IfcFurniture,
    IfcFurnishingElement, IfcElement...), so a class selector reads the same on IFC2x3 and IFC4 files (BUG-038).
    A name no schema has is only itself."""
    from ifcopenshell import ifcopenshell_wrapper as schemas
    kinds = {cls}
    for name in IFC_SCHEMAS:
        try:
            decl: Any = schemas.schema_by_name(name).declaration_by_name(cls)
        except RuntimeError:
            continue
        while decl is not None:
            kinds.add(decl.name())
            decl = decl.supertype()
    return frozenset(kinds)


def select(sel: dict[str, Any], el: dict[str, Any], expr: Expr, val: Callable[[Any], Any] = lambda v: v,
           ctx: dict[str, Any] | None = None) -> bool:
    """Does a Selector (rules.ts) match a measured element? Shared by rules and federation.
    `val` resolves parameter slots; `ctx` is the expression context for `expr` selectors."""
    if "all" in sel:
        return all(select(s, el, expr, val, ctx) for s in sel["all"])
    if "any" in sel:
        return any(select(s, el, expr, val, ctx) for s in sel["any"])
    if "not" in sel:
        return not select(sel["not"], el, expr, val, ctx)
    if "ifcClass" in sel:
        cls = sel["ifcClass"] if isinstance(sel["ifcClass"], list) else [sel["ifcClass"]]
        if el["ifc_class"] in cls or el["ifc_class_raw"] in cls:
            return True
        if sel.get("exact"):                                           # exactly these classes (BUG-127, D316)
            return False
        return not ifc_kinds(el["ifc_class_raw"]).isdisjoint(cls)      # a parent class takes its subtypes (BUG-038)
    if "family" in sel:
        fams = sel["family"] if isinstance(sel["family"], list) else [sel["family"]]
        return el["family"] in fams
    if "expr" in sel:
        return bool(expr.evaluate(sel["expr"], ctx if ctx is not None else el))
    f, op, v = sel["field"], sel["op"], val(sel.get("value"))
    x = el.get("props", {}).get(f[6:]) if f.startswith("props.") else el.get(f)
    if op == "eq":
        return cast(bool, x == v)
    if op == "neq":
        return cast(bool, x != v)
    if op == "in":
        return x in (v or [])
    if op == "not_in":
        return x not in (v or [])
    if op == "contains":
        return x is not None and str(v).lower() in str(x).lower()
    if op == "starts_with":
        return x is not None and str(x).lower().startswith(str(v).lower())
    if op == "matches":
        return x is not None and user_regex.search(str(v), str(x)) is not None   # RE2 (review A-35)
    if op == "under":
        return expr.under(x, v)
    if op == "exists":
        return x is not None
    if op == "missing":
        return x is None
    if op == "between":
        return x is not None and v is not None and v[0] <= x <= v[1]
    if op in ("gt", "gte", "lt", "lte"):
        if x is None or v is None:
            return False
        return cast(bool, {"gt": x > v, "gte": x >= v, "lt": x < v, "lte": x <= v}[op])
    raise ValueError(f"Unknown selector op '{op}'")


class RuleEngine:
    def __init__(self, rules: dict[str, Any], elements: list[dict[str, Any]], expr: Expr, log: CalcLog,
                 decisions: dict[str, object] | None = None, building: dict[str, Any] | None = None,
                 words: Callable[[str], str] | None = None):
        self.rules = rules
        self.words = words          # a term id -> its label in the rule set's language (review E-14)
        self.params = {k: v.get("value") for k, v in rules["params"].items()}
        self.el = elements
        self.by_guid = {e["guid"]: e for e in elements}
        self.x = expr
        self.log = log
        self.decisions: dict[str, Any] = decisions if decisions is not None else {}
        self.building = {k: v for k, v in (building or {}).items() if k not in ("provenance", "notes")}
        self.defaults = rules.get("defaults", {})
        self.questions: list[dict[str, Any]] = []
        self.warnings: list[dict[str, Any]] = []
        self._asked: dict[str, dict[str, Any]] = {}          # missing_data questions by id (one per rule and element)
        self._input_fields: dict[tuple[str, str], list[str]] = {}   # (kind, rule id) -> measured fields its quantity reads (C-10)
        self.lines: dict[tuple[Any, ...], dict[str, Any]] = {}
        self.lines_by_rule: dict[str, list[dict[str, Any]]] = defaultdict(list)
        self.matched: set[str] = set()
        self.taken_by: dict[str, set[str]] = defaultdict(set)   # guid -> ids of the item rules that take it
        self.excluded: set[str] = set()
        self.forced: dict[str, str] = {}               # guid -> rule id an `unmatched` answer assigned (E-10)
        self.out_of_scope: set[str] = set()           # left out by the rule set's scope
        self.skipped_parts: set[str] = set()
        self.through_parts: set[str] = set()          # parents no rule can measure: their parts are measured
        self.claims: dict[tuple[str, str], list[str]] = defaultdict(list)

    # ---------------------------------------------------------------- helpers
    def ancestor_in(self, e: dict[str, Any], guids: set[str]) -> bool:
        """Any aggregate ancestor in guids (a slab in an assembly in a measured roof is a part too)."""
        seen, p = set(), e.get("parent_guid")
        while p and p not in seen:
            if p in guids:
                return True
            seen.add(p)
            p = self.by_guid.get(p, {}).get("parent_guid")
        return False

    def val(self, v: Any) -> Any:
        if isinstance(v, dict) and "param" in v:
            return self.params.get(v["param"])
        return v

    # ---------------------------------------------------------------- measured inputs (review C-10)
    def input_fields(self, key: tuple[str, str], spec: Any) -> list[str]:
        """The measured fields a quantity reads, in order: an area's surface field, a volume, a length, the fields
        a mass is computed from, the names a formula uses (not `p.` slots). Per rule, once a run."""
        cached = self._input_fields.get(key)
        if cached is not None:
            return cached
        out: list[str] = []

        def add(*fields: str) -> None:
            out.extend(f for f in fields if f not in out)

        def walk(q: Any) -> None:
            q = self.val(q)
            if isinstance(q, str):
                add(*FIELD_NAME.findall(q))
                add(*(f"faces.{f}" for f in FACE_AREA.findall(q)))      # E-10: a formula over the faces list
                return
            if not isinstance(q, dict):
                return
            k = q.get("kind")
            if k == "perimeter":
                add("perimeter")
            elif k == "length":
                add({"girth": "profile_girth", "perimeter": "perimeter"}.get(self.val(q.get("basis")) or "axis", "length"))
            elif k == "area":
                surface, start = self.val(q.get("surface")) or "main", self.val(q.get("start")) or "gross"
                if surface in ("footprint", "developed"):
                    add(f"{surface}_area")
                elif surface == "edges":
                    add("perimeter", "thickness")
                else:
                    add("gross_area" if start == "gross" or q.get("deductions") else "net_area")
            elif k == "volume":
                add("gross_volume" if (self.val(q.get("start")) or "net") == "gross" or q.get("deductions") else "net_volume")
            elif k == "mass":
                basis = self.val(q.get("basis")) or "volume_density"
                add(*{"nominal_per_length": ("length", "nominal_mass_per_length"),
                      "volume_density": ("net_volume", "density")}.get(basis, ("mass",)))
            elif k == "choose":
                pick = self.val(q.get("pick"))
                if pick in (q.get("options") or {}):
                    walk(q["options"][pick])
            elif k == "when":
                walk(q.get("then"))
                walk(q.get("else"))
            elif k == "formula":
                walk(q.get("expr"))

        walk(spec)
        self._input_fields[key] = out
        return out

    @staticmethod
    def inputs(fields: list[str], el: dict[str, Any]) -> list[dict[str, Any]]:
        """An element's measured inputs for a trace (C-10): each field the quantity reads and those it was computed
        from or checked against (`MeasuredSource.uses`), with its value, provenance and source. A value that only
        repeats another (the outer edge of an element without openings, a gross area with nothing to add) is left
        out for the one it repeats. Fields the measure stage did not fill are left out."""
        sources, provenance = el.get("sources") or {}, el.get("provenance") or {}
        out: list[dict[str, Any]] = []
        seen: set[str] = set()

        def number(v: Any) -> bool:
            return isinstance(v, (int, float)) and not isinstance(v, bool)

        def visit(field: str) -> None:
            if field in seen or (field not in sources and field not in provenance) or field not in measured_fields():
                return
            seen.add(field)
            v: Any = el.get(field)
            src = sources.get(field) or {}
            if not number(v):
                return
            uses = src.get("uses") or []
            repeats = src.get("basis") == "same" or (src.get("basis") == "plus_openings" and uses and number(el.get(uses[0]))
                                                     and abs(el[uses[0]] - v) <= 1e-9 * max(1.0, abs(v)))
            if not repeats:
                out.append({"field": field, "value": round(float(v), 6),
                            **({"provenance": provenance[field]} if field in provenance else {}),
                            **{k: src[k] for k in ("basis", "from", "geometry", "stated", "question") if k in src}})
            for u in uses:
                visit(u)

        for f in fields:
            visit(f)
        for f in fields:                     # review E-10 (N-49): each face a face-list formula reads, by its side
            if f.startswith("faces."):
                area = f[len("faces."):]
                out += [{"field": area, "value": round(float(face[area]), 6), "basis": "face", "from": face["side"]}
                        for face in el.get("faces") or () if number(face.get(area))]
        return out

    def formula_text(self, v: Any) -> str:
        """An expression for traces; a formula slot shows where it came from."""
        return f"{self.val(v)}   (from slot {v['param']})" if isinstance(v, dict) and "param" in v else str(v)

    def enabled(self, x: dict[str, Any]) -> bool:
        return self.val(x.get("enabled", True)) is not False

    def ctx(self, part: dict[str, Any]) -> dict[str, Any]:
        return {**part, "p": self.params, "building": self.building}

    def select(self, sel: dict[str, Any], el: dict[str, Any]) -> bool:
        return select(sel, el, self.x, self.val, self.ctx(el))

    # ---------------------------------------------------------------- quantities
    def deductions(self, gross: float, rules: list[dict[str, Any]], part: dict[str, Any], per: str,
                   trace: list[dict[str, Any]] | None = None, faces: int = 1,
                   on_faces: bool = False) -> tuple[float, list[str]]:
        """Apply DeductionRule[] to a gross value. per = 'area' | 'volume' | 'length'. `on_faces`: the gross is an
        element's measured faces (a face part, or a side surface from them), which embedded elements whose `faces`
        are known are already off (review D-42b)."""
        notes, total = [], 0.0
        thickness = part.get("thickness") or 0
        for d in rules or []:
            what, mode = d["what"], self.val(d["mode"])
            if mode == "none":
                continue
            if what == "recesses":
                ops = [o for o in part.get("openings", []) if o["kind"] == "recess"]

                def amount(o: dict[str, Any]) -> Any:
                    if per == "length":
                        return o["width"] or 0
                    return (o["area"] or 0) * ((o.get("depth") or thickness) if per == "volume" else 1)
            elif what == "embedded":
                # columns / beams through this element (measure.py `embedded`): the area they take
                # out of the face, or that area x this part's thickness (a layer gets its share)
                ops = list(part.get("embedded") or [])
                if on_faces and per == "area" and (off := [o for o in ops if o.get("faces") is not None]):
                    notes.append(f"{len(off)} embedded element(s) already off the measured faces")
                    ops = [o for o in ops if o.get("faces") is None]
                if per == "length":
                    if ops:
                        notes.append("embedded elements are not deducted from lengths")
                    continue

                def amount(o: dict[str, Any]) -> Any:
                    a = o.get("area")
                    if per == "volume":
                        return a * thickness if a is not None and thickness else o["volume"]
                    return a or 0
            else:
                kinds = {"openings": None, "doors": "door", "windows": "window", "voids": "void"}[what]
                ops = [o for o in part.get("openings", []) if o["kind"] != "recess" and (kinds is None or o["kind"] == kinds)]

                def amount(o: dict[str, Any]) -> Any:
                    if per == "length":
                        return o["width"] or 0
                    return (o["area"] or 0) * (thickness if per == "volume" else 1)
            if d.get("where"):
                ops = [o for o in ops if self.x.evaluate(d["where"], {**self.ctx(part), **o})]
            if not ops:
                continue
            if (share := part.get("_open_share", 1.0)) != 1.0:      # one room's part of a face (A-11)
                whole = amount
                amount = lambda o, whole=whole, share=share: whole(o) * share  # type: ignore[misc]  # wraps a def
            t = self.val(d.get("threshold")) or 0
            by = self.val(d.get("compareBy")) or ("volume" if what == "embedded" else "area")
            size: Callable[..., Any] = lambda o, by=by: o.get(by) or 0
            if mode == "all":
                chosen = ops
                ded = sum(amount(o) for o in ops)
            elif mode == "over_threshold":
                chosen = [o for o in ops if size(o) > t]
                ded = sum(amount(o) for o in chosen)
            elif mode == "excess_only":
                chosen = [o for o in ops if size(o) > t]
                ded = sum(amount(o) * (size(o) - t) / size(o) for o in chosen if size(o))
            elif mode == "per_element_sum":
                chosen = ops if sum(size(o) for o in ops) > t else []
                ded = sum(amount(o) for o in chosen)
            else:
                raise ValueError(f"Unknown deduction mode {mode}")
            total += ded
            kept = len(ops) - len(chosen)
            msg = f"- {fmt(round(ded, 4))} ({len(chosen)} {what} deducted, mode {mode}"
            if mode != "all":
                msg += f", threshold {fmt(t)} by {by}"
            msg += f"{'; ' + str(kept) + ' kept' if kept else ''})"
            notes.append(msg)
            if trace is not None:
                data = dict(what=what, count=len(chosen) * faces, kept=kept * faces, mode=mode)
                if mode != "all":
                    data.update(threshold=t, compareBy=by)
                if mode_slot := slot(d.get("mode")):
                    data["modeParam"] = mode_slot
                code = {"all": "all", "excess_only": "excess"}.get(mode, "over_threshold")
                trace.append(step("deduct", f"deduct.{code}", -ded * faces, data, slot(d.get("threshold"))))
            if self.val(d.get("addReveals")) and per == "area" and chosen and what != "embedded":
                # one face's reveals (A-12): a wall has two faces and the frame is taken as central, so
                # each face gets half the opening's depth; `both` calls this once per face, a face
                # part shared between rooms takes its share
                share = part.get("_open_share", 1.0)
                rev = sum((2 * (o["height"] or 0) + (o["width"] or 0)) * (o.get("depth") or thickness) / 2 for o in chosen) * share
                total -= rev
                notes.append(f"+ {fmt(round(rev, 4))} reveals")
                if trace is not None:
                    trace.append(step("add", "add.reveals", rev * faces))
        return gross - total, notes

    def surface_values(self, part: dict[str, Any], surface: str) -> tuple[float | None, float | None, str]:
        g, n = part.get("gross_area"), part.get("net_area")
        # walls: real sides (measure.py side_faces) sum their faces. Slab top / bottom stay the
        # adopted main area (a slab's mesh top includes the area under walls; reported areas do not).
        faces = part.get("faces") or []
        side: dict[str, tuple[float, float]] = {}
        for f in faces:
            if f.get("side") in ("a", "b"):
                sg, sn = side.get(f["side"], (0.0, 0.0))
                side[f["side"]] = (sg + (f.get("gross_area") or 0), sn + (f.get("net_area") or 0))
        real = "_part" not in part and len(side) == 2 and side["a"] != side["b"]
        if real and surface in ("side_a", "side_b", "larger", "smaller", "mean", "both"):
            a, b = side["a"], side["b"]
            pick = {"side_a": a, "side_b": b,
                    "larger": max(a, b, key=lambda t: t[0]), "smaller": min(a, b, key=lambda t: t[0]),
                    "mean": ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2), "both": (a[0] + b[0], a[1] + b[1])}[surface]
            return pick[0], pick[1], f"{surface} (faces)"
        if surface in ("main", "top", "bottom", "larger", "smaller", "mean", "side_a", "side_b"):
            return g, n, surface
        if surface == "both":
            return (2 * g if g is not None else None), (2 * n if n is not None else None), "both faces"
        if surface == "footprint":
            v = part.get("footprint_area")
            return v, v, "footprint"
        if surface == "developed":
            v = part.get("developed_area") or n
            return v, v, "developed"
        if surface == "edges":
            p, t = part.get("perimeter"), part.get("thickness")
            v = p * t if p and t else None
            return v, v, "edges (perimeter x thickness)"
        return g, n, surface

    def quantity(self, spec: dict[str, Any], part: dict[str, Any],
                 trace: list[dict[str, Any]] | None = None) -> tuple[float | None, str, str]:
        """(value in SI or None, unit, explanation)."""
        k = spec["kind"]
        unit = spec.get("unit") or UNIT_DEFAULT.get(k, "nr")

        def gross(value: Any, **params: Any) -> None:
            if trace is not None:
                trace.append(step("start", f"start.{k}", value, {"count": 1, **params}))
        if k == "count":
            return 1.0, unit, "count = 1"
        if k == "perimeter":
            v = part.get("perimeter")
            return v, unit, f"perimeter = {fmt(v)}"
        if k == "length":
            basis = self.val(spec.get("basis")) or "axis"
            field = {"girth": "profile_girth", "perimeter": "perimeter"}.get(basis, "length")
            v = part.get(field)
            if v is None:
                return None, unit, f"length ({basis}) missing"
            gross(v, basis=basis)
            if spec.get("deductions"):
                v, notes = self.deductions(v, spec["deductions"], part, "length", trace)
                return v, unit, f"length ({basis}) {fmt(part.get(field))} " + " ".join(notes)
            return v, unit, f"length ({basis}) = {fmt(round(v, 4))}"
        if k == "area":
            surface = self.val(spec.get("surface")) or "main"
            start = self.val(spec.get("start")) or "gross"
            g, n, label = self.surface_values(part, surface)
            if spec.get("deductions"):
                if g is None:
                    return None, unit, f"area ({label}) missing"
                gross(g, surface=surface, start="gross")
                on_faces = label.endswith("(faces)") or part.get("side") is not None
                if surface == "both":                      # deduct openings from each face
                    one, notes = self.deductions(g / 2, spec["deductions"], part, "area", trace, faces=2, on_faces=on_faces)
                    v = 2 * one
                    notes = [n + " per face" for n in notes]
                else:
                    v, notes = self.deductions(g, spec["deductions"], part, "area", trace, on_faces=on_faces)
                return v, unit, (f"area ({label}, gross {fmt(round(g, 4))}) {' '.join(notes)} = {fmt(round(v, 4))}" if notes
                                 else f"area ({label}) = {fmt(round(v, 4))} (no openings to deduct)")
            v = g if start == "gross" else n
            if v is not None:
                gross(v, surface=surface, start=start)
            return v, unit, f"area ({label}, {start}) = {fmt(round(v, 4)) if v is not None else 'missing'}"
        if k == "volume":
            start = self.val(spec.get("start")) or "net"
            if spec.get("deductions"):
                g = part.get("gross_volume")
                if g is None:
                    return None, unit, "volume missing"
                gross(g, start="gross")
                v, notes = self.deductions(g, spec["deductions"], part, "volume", trace)
                return v, unit, (f"volume (gross {fmt(round(g, 4))}) {' '.join(notes)} = {fmt(round(v, 4))}" if notes
                                 else f"volume = {fmt(round(v, 4))} (no openings to deduct)")
            v = part.get("gross_volume" if start == "gross" else "net_volume")
            if v is not None:
                gross(v, start=start)
            return v, unit, f"volume ({start}) = {fmt(round(v, 4)) if v is not None else 'missing'}"
        if k == "mass":
            basis = self.val(spec.get("basis")) or "volume_density"
            unit = spec.get("unit") or "kg"
            if basis == "nominal_per_length":
                L, m = part.get("length"), part.get("nominal_mass_per_length")
                if L and m:
                    return L * m, unit, f"mass = length x nominal kg/m = {fmt(round(L, 4))} x {fmt(m)} = {fmt(round(L * m, 3))} kg"
                basis = "volume_density"                       # fall back, explained
                prof = part.get("profile")
                fb = (f"no nominal kg/m for section '{prof}' (not in its designation, no section dimensions); " if prof
                      else "no section to take a nominal kg/m from; ")
            else:
                fb = ""
            if basis == "volume_density":
                V = part.get("net_volume")
                rho = self.val(spec.get("density")) or part.get("density")
                if V and rho:
                    return V * rho, unit, f"{fb}mass = volume x density = {fmt(round(V, 5))} x {fmt(rho)} = {fmt(round(V * rho, 3))} kg"
                return None, unit, f"{fb}mass: volume or density missing"
            v = part.get("mass")
            return v, unit, f"mass (reported) = {fmt(v)}"
        if k == "choose":
            pick = self.val(spec["pick"])
            if pick not in spec["options"]:
                return None, "nr", f"choose: option '{pick}' not defined"
            v, u, expl = self.quantity(spec["options"][pick], part, trace)
            return v, u, f"[{pick}] {expl}"
        if k == "when":
            cond_val, cond_txt = self.x.explain(spec["if"], self.ctx(part))
            branch = "then" if cond_val else "else"
            v, u, expl = self.quantity(spec[branch], part, trace)
            return v, u, f"when {cond_txt} -> {branch}: {expl}"
        if k == "formula":
            v, txt = self.x.explain(self.val(spec["expr"]) or "", self.ctx(part))
            return (float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None), spec["unit"], txt
        raise ValueError(f"Unknown quantity kind {k}")

    @staticmethod
    def convert(v: float | None, unit: str) -> float | None:
        if v is None:
            return None
        return v * UNIT_FACTOR.get(unit, 1)

    def round_(self, v: Any, rounding: Any) -> Any:
        if v is None or not rounding:
            return v
        step = self.val(rounding["step"]) or 0
        if not step:
            return v
        return step_round(v, step, self.val(rounding.get("mode")) or "nearest")     # one helper with FLOOR / CEIL (A-23)

    # ---------------------------------------------------------------- breakdown
    def parts_of(self, item: dict[str, Any], el: dict[str, Any]) -> list[dict[str, Any]]:
        bd = self.val(item.get("breakdown")) or self.defaults.get("breakdown") or "element"
        if bd == "layer" and el.get("layers"):
            out = []
            single = len(el["layers"]) == 1          # one layer is the element: its own volumes (A-14)
            for l in el["layers"]:
                t = l["thickness"]
                out.append({**el, "material": l["material"], "material_raw": l["material_raw"], "thickness": t,
                            "layer_index": l["index"],
                            "net_volume": el.get("net_volume") if single else
                            (el["net_area"] * t if el.get("net_area") is not None else None),
                            "gross_volume": el.get("gross_volume") if single else
                            (el["gross_area"] * t if el.get("gross_area") is not None else None),
                            "_part": f"layer {l['index'] + 1} {l['material_raw']}",
                            "sources": part_sources(el, single)})
            return out
        if bd == "face" and el.get("faces"):
            # a side split between rooms shares its openings in proportion (measure.side_faces): each face
            # part deducts its share of the element's openings (A-11)
            side_gross: dict[Any, float] = defaultdict(float)
            for f in el["faces"]:
                side_gross[f["side"]] += f.get("gross_area") or 0
            return [{**el, "gross_area": f["gross_area"], "net_area": f["net_area"], "side": f["side"],
                     "space": f.get("space"), "space_name": f.get("space_name"), "space_type": f.get("space_type"),
                     "is_external": f.get("is_external", el.get("is_external")),
                     "layer_material": f.get("layer_material"), "layer_material_raw": f.get("layer_material_raw"),
                     "_open_share": (f.get("gross_area") or 0) / side_gross[f["side"]] if side_gross[f["side"]] else 1.0,
                     "_part": f"face {f['side']}" + (f" {f['space_name']}" if f.get("space_name") else ""),
                     "sources": {**(el.get("sources") or {}), "gross_area": {"basis": "face", "from": f["side"]},
                                 "net_area": {"basis": "face", "from": f["side"]}}} for f in el["faces"]]
        if bd == "material" and el.get("layers"):
            # each material its own volumes, as layers (review A-24: every group used to keep the element's
            # gross volume, so the groups summed to N x the element); one group is the element itself
            groups: dict[Any, float] = defaultdict(float)
            for l in el["layers"]:
                groups[l["material"]] += l["thickness"]
            single = len(groups) == 1
            return [{**el, "material": m, "thickness": t,
                     "net_volume": el.get("net_volume") if single else
                     (el["net_area"] * t if el.get("net_area") is not None else None),
                     "gross_volume": el.get("gross_volume") if single else
                     (el["gross_area"] * t if el.get("gross_area") is not None else None),
                     "_part": f"material {m}", "sources": part_sources(el, single)} for m, t in groups.items()]
        if bd == "child" and el.get("child_guids"):
            return [{**self.by_guid[c], "_part": f"child {self.by_guid[c].get('name')}"} for c in el["child_guids"] if c in self.by_guid]
        return [el]

    PART_VOLUME_TOLERANCE = 0.02          # share of the element's volume (and at least 1 litre)

    def check_part_volumes(self, item: dict[str, Any], el: dict[str, Any], parts: list[dict[str, Any]]) -> None:
        """Review A-24: a volume measured by layers or materials should add up to the element's volume. Parts are
        layer area x layer thickness (the documented rule), which is more than the solid on a notched or
        stepped wall (DEC-87); beyond the tolerance the log warns, naming both sums, so the difference is never
        silent. Only items that measure a volume are checked."""
        bd = self.val(item.get("breakdown")) or self.defaults.get("breakdown") or "element"
        spec = item.get("quantity") or {}
        if spec.get("kind") == "choose":
            spec = (spec.get("options") or {}).get(self.val(spec.get("pick"))) or {}
        if bd not in ("layer", "material") or len(parts) < 2 or spec.get("kind") != "volume":
            return
        key = "gross_volume" if self.val(spec.get("start")) == "gross" else "net_volume"
        whole, vals = el.get(key), [p.get(key) for p in parts]
        if not whole or any(v is None for v in vals):
            return
        total = sum(cast("list[float]", vals))
        if abs(total - whole) > max(self.PART_VOLUME_TOLERANCE * abs(whole), 1e-3):
            self.log.warn("quantity", f"{el.get('name') or el['guid']}: its {len(parts)} {bd} parts add up to {fmt(round(total, 4))} m3, "
                                      f"the element is {fmt(round(whole, 4))} m3 (layer area x thickness; a notched or "
                                      f"stepped element)", ruleId=item["id"], guid=el["guid"],
                code="log.quantity.parts_volume", params=dict(name=el.get("name") or el["guid"], breakdown=bd,
                                                              parts=len(parts), total=total, element=whole))

    def part_filter_passes(self, item: dict[str, Any], el: dict[str, Any]) -> bool:
        """`partFilter` is applied after breakdown: an element is taken when one of its parts passes
        (with no breakdown, the element itself). A face's layer material exists only on the face (A-11)."""
        if not item.get("partFilter"):
            return True
        parts = self.parts_of(item, el)
        return any(self.x.evaluate(item["partFilter"], self.ctx(p)) for p in parts)

    # ---------------------------------------------------------------- template
    def render(self, tpl: Any, part: dict[str, Any], extra: dict[str, Any] | None = None) -> str:
        return render_template(self.val(tpl) or "", self.x, {**self.ctx(part), **(extra or {})}, words=self.words)

    # ---------------------------------------------------------------- items
    def run_items(self) -> None:
        items = [i for i in self.rules["items"]]
        enabled = [i for i in items if self.enabled(i)]
        forced = self.forced                           # guid -> rule id, from answers to "unmatched" questions
        for e in self.el:
            ans = self.decisions.get(unmatched_id(e))
            if ans == "exclude":
                self.excluded.add(e["guid"])
            elif ans:
                forced[e["guid"]] = ans
        # scope: elements the rule set leaves out are only for items with scope "out"
        for sel in (self.rules.get("scope") or {}).get("exclude", []):
            self.out_of_scope |= {e["guid"] for e in self.el if self.select(sel, e)}
        if self.out_of_scope:
            self.log.info("match", f"{len(self.out_of_scope)} element(s) left out of this BoQ by the rule set's scope",
                          data={"guids": sorted(self.out_of_scope)},
                code="log.match.out_of_scope", params=dict(count=len(self.out_of_scope)))
        # pass 1: plain matches
        matches = {}
        for i in items:
            out = (i.get("scope") or "in") == "out"
            matches[i["id"]] = [e for e in self.el if (e["guid"] in self.out_of_scope) == out and self.select(i["match"], e)]
        # A parent is measured when an enabled rule takes it (partFilter included) and gets a value.
        # A parent no rule can measure (a roof with no body of its own and no planar parts) is
        # measured through its parts instead of becoming a flagged line that hides them.
        parents = {e["parent_guid"] for e in self.el if e.get("parent_guid")}
        taken_parents, parent_measured = set(), set()
        for i in enabled:
            for e in matches[i["id"]]:
                if e["guid"] not in parents or e["guid"] in self.excluded:
                    continue
                if not self.part_filter_passes(i, e):
                    continue
                taken_parents.add(e["guid"])
                on_missing = i.get("onMissing") or self.defaults.get("onMissing")
                if (isinstance(on_missing, dict) and "default" in on_missing
                        or isinstance(self.decisions.get(f"missing:{i['id']}:{e['guid']}"), (int, float))
                        or any(self.quantity(i["quantity"], p)[0] is not None for p in self.parts_of(i, e))):
                    parent_measured.add(e["guid"])
        with_ruled_parts = {e["parent_guid"] for i in enabled for e in matches[i["id"]] if e.get("parent_guid")}
        self.through_parts = {g for g in taken_parents - parent_measured if g in with_ruled_parts and g not in forced}
        for g in sorted(self.through_parts):
            p = self.by_guid[g]
            self.log.info("match", f"{p.get('name') or g} ({p['ifc_class']}): no rule gets a quantity for the whole; "
                                   f"measured through its {len(p.get('child_guids', []))} part(s)", guid=g,
                code="log.match.measured_by_parts", params=dict(
                    name=p.get('name') or g, ifcClass=p['ifc_class'], parts=len(p.get('child_guids', [])),
                ))
        # pass 2: per enabled rule, skip aggregate parts whose parent is measured
        takes = {}
        for i in enabled:
            take = []
            for e in matches[i["id"]]:
                if e["guid"] in self.excluded:
                    continue
                if e["guid"] in self.through_parts:
                    continue
                if self.ancestor_in(e, parent_measured) and (i.get("parts") or "skip") == "skip":
                    self.skipped_parts.add(e["guid"])
                    continue
                if not self.part_filter_passes(i, e):
                    continue
                take.append(e)
            take += [self.by_guid[g] for g, rid in forced.items() if rid == i["id"] and g in self.by_guid
                     and self.by_guid[g] not in take]
            takes[i["id"]] = take
            for e in take:
                for c in i.get("claims", []):
                    self.claims[(e["guid"], c)].append(i["id"])
        dropped = self.double_claims()
        for i in enabled:
            take = [e for e in takes[i["id"]] if (i["id"], e["guid"]) not in dropped]
            self.log.info("match", f"rule '{i['id']}' ({i.get('label', '')}) takes {len(take)} element(s)"
                          + (f"; {len([e for e in matches[i['id']] if e['guid'] in self.skipped_parts])} aggregate part(s) skipped (parent measured)"
                             if any(e['guid'] in self.skipped_parts for e in matches[i['id']]) else ""),
                          ruleId=i["id"], data={"guids": [e["guid"] for e in take]},
                code="log.match.rule_selected", params=dict(ruleId=i['id'], label=i.get('label', ''), count=len(take)))
            for e in take:
                self.matched.add(e["guid"])
                self.taken_by[e["guid"]].add(i["id"])
                parts = self.parts_of(i, e)
                self.check_part_volumes(i, e, parts)
                for part in parts:
                    if i.get("partFilter") and part is not e and not self.x.evaluate(i["partFilter"], self.ctx(part)):
                        continue
                    self.add_part(i, e, part)
        decided_out = set(self.excluded)
        for i in items:
            if not self.enabled(i) and i.get("whenDisabled") != "ask":     # "ask": left to coverage (A-16)
                for e in matches[i["id"]]:
                    if e["guid"] not in self.matched:
                        self.excluded.add(e["guid"])
                if matches[i["id"]]:
                    self.log.info("match", f"rule '{i['id']}' is disabled: {len(matches[i['id']])} element(s) excluded",
                                  ruleId=i["id"],
                        code="log.match.rule_disabled", params=dict(ruleId=i['id'], count=len(matches[i['id']])))
        self.excluded |= self.out_of_scope
        self.excluded -= self.matched
        if decided_out:
            self.log.info("decision", f"{len(decided_out)} element(s) excluded by user answers",
                code="log.decision.excluded", params=dict(count=len(decided_out)))

    def measured_as(self, family: str) -> set[str]:
        """Elements an item rule of that family takes, by the rule's declared `family` (a rule that declares none
        counts as any family). A-07's slab checks ask for "planar": a slab a terrain or count rule takes is not priced
        as a floor (review G-050)."""
        def of(rule: dict[str, Any]) -> bool:
            declared = rule.get("family")
            return declared is None or family in (declared if isinstance(declared, list) else [declared])
        rules = {i["id"] for i in self.rules["items"] if of(i)}
        return {g for g, ids in self.taken_by.items() if ids & rules}

    def double_claims(self) -> set[tuple[str, str]]:
        """Elements two or more rules claim for the same purpose ("body", "finish"...): one
        `double_claim` question per claim and set of rules. The answer names the rule that keeps
        them, or "both". Returns the (rule id, guid) pairs an answer takes away."""
        groups = defaultdict(list)
        for (guid, claim), rule_ids in self.claims.items():
            if len(set(rule_ids)) > 1:
                groups[(claim, tuple(sorted(set(rule_ids))))].append(guid)
        labels = {i["id"]: i.get("label") or i["id"] for i in self.rules["items"]}
        dropped = set()
        for (claim, rids), guids in sorted(groups.items()):
            qid = f"double_claim:{claim}:{'|'.join(rids)}"
            ans = self.decisions.get(qid)
            if ans in rids:
                dropped |= {(r, g) for r in rids if r != ans for g in guids}
                self.log.info("decision", f"{len(guids)} element(s) claimed for '{claim}' by {', '.join(rids)}: "
                                          f"measured by '{ans}' only (answer)",
                    code="log.decision.claim_selected", params=dict(
                        count=len(guids), claim=claim, rules=list(rids), selected=ans,
                    ))
                continue
            if ans == "both":
                self.log.info("decision", f"{len(guids)} element(s) claimed for '{claim}' by {', '.join(rids)}: all kept (answer)",
                    code="log.decision.claim_all", params=dict(count=len(guids), claim=claim, rules=list(rids)))
                continue
            e0 = self.by_guid[guids[0]]
            msg = (f"{len(guids)} element(s) (e.g. {e0['ifc_class']} '{e0.get('type_name') or e0.get('name') or ''}') are "
                   f"claimed for '{claim}' by {len(rids)} rules ({', '.join(labels[r] for r in rids)}): they are counted "
                   f"{len(rids)} times. Which rule should measure them?")
            self.questions.append({
                "id": qid, "kind": "double_claim", "blocking": False, "guids": guids, "occurrences": len(guids),
                "code": "question.double_claim",
                "params": {"count": len(guids), "ifcClass": e0["ifc_class"], "name": e0.get("type_name") or e0.get("name"),
                           "claim": claim, "rules": [labels[r] for r in rids]},
                "message": msg, "suggestion": "both",
                "answer": {"kind": "choice", "options": [{"value": r, "label": f"Only '{labels[r]}'"} for r in rids]
                           + [{"value": "both", "label": "All of them (they measure different things)"}]}})
            self.warnings.append({"code": "double_claim", "guids": guids,
                                  "params": {"count": len(guids), "claim": claim, "rules": list(rids)},
                                  "message": f"{len(guids)} element(s): rules {', '.join(rids)} all claim '{claim}' (possible double count)"})
        return dropped

    def double_counts(self, lines: list[dict[str, Any]]) -> None:
        """BR-13 (review A-20): an element in the item lines of two or more rules that measure it in the same
        family (count, length, area, volume, mass), where a pair of those rules does not both declare `claims`,
        may be counted twice: one non-blocking `double_count` warning per family and set of rules, listing the
        elements. Rules that both declare claims say what each measures (wall body and paint, slab area and
        concrete volume); a claim they share is a `double_claim` question instead. Derived and manual lines
        are not item lines (formwork, finishes from other lines). Lines a person excluded are left out."""
        claims = {i["id"]: set(i.get("claims") or ()) for i in self.rules["items"]}
        labels = {i["id"]: i.get("label") or i["id"] for i in self.rules["items"]}
        rules_of = defaultdict(set)                  # (guid, family) -> rule ids
        for line in lines:
            if line["ruleKind"] != "item" or line.get("_excluded"):
                continue
            family = UNIT_FAMILY.get(line["unit"], line["unit"])
            for e in line["trace"]["elements"]:
                rules_of[(e["guid"], family)].add(line["ruleId"])
        groups = defaultdict(list)
        for (guid, family), rule_ids in rules_of.items():
            ids = sorted(rule_ids)
            loose = sorted({r for a, b in combinations(ids, 2) if not (claims.get(a) and claims.get(b)) for r in (a, b)})
            if loose:
                groups[(family, tuple(loose))].append(guid)
        for (family, rids), guids in sorted(groups.items()):
            guids = sorted(guids)
            e0 = self.by_guid.get(guids[0], {})
            name = e0.get("type_name") or e0.get("name") or ""
            msg = (f"{len(guids)} element(s) (e.g. {e0.get('ifc_class')} '{name}') are measured as {family} by "
                   f"{len(rids)} rules ({', '.join(labels.get(r, r) for r in rids)}) that do not declare what they "
                   f"claim: possibly counted twice. Give each rule a claim, or narrow their matches.")
            params = {"count": len(guids), "family": family, "rules": [labels.get(r, r) for r in rids], "ruleIds": list(rids),
                      "ifcClass": e0.get("ifc_class"), "name": name}
            self.warnings.append({"code": "double_count", "ruleId": rids[0], "guids": guids, "params": params, "message": msg})
            self.log.warn("match", msg, ruleId=rids[0], code="log.match.double_count", params=params)

    def add_part(self, item: dict[str, Any], el: dict[str, Any], part: dict[str, Any]) -> None:
        rid = item["id"]
        part_steps: list[dict[str, Any]] = []
        v, unit, expl = self.quantity(item["quantity"], part, part_steps)
        note = None
        note_code, note_value = "calculated", None       # the note in any language (review E-15)
        source = "measured"
        decided = list(el.get("decisions") or ())          # the answers measure applied to this element (A-06)
        if self.forced.get(el["guid"]) == rid:              # E-10: the `unmatched` answer that put it on this rule
            decided.append(unmatched_id(el))
        if v is None:
            on = item.get("onMissing") or self.defaults.get("onMissing") or "flag"
            qid = f"missing:{rid}:{el['guid']}"
            if qid in self.decisions and isinstance(self.decisions[qid], (int, float)):
                v = float(self.decisions[qid])
                note, source = f"value supplied by user ({fmt(v)})", "user"
                note_code, note_value = "user_value", v
                decided.append(qid)
                expl += f"; user answer {fmt(v)}"
            elif isinstance(on, dict):
                v = float(self.val(on["default"]))
                note = f"default {fmt(v)} used ({expl})"
                note_code, note_value = "default_value", v
            elif on == "skip":
                self.log.warn("quantity", f"{el.get('name')}: {expl}; skipped (onMissing skip)", ruleId=rid, guid=el["guid"],
                    code="log.quantity.skipped", params=dict(name=el.get('name'), reason=expl))
                return
            elif on == "ask":
                # one question per rule and element (review A-25): a breakdown's parts share it, `occurrences`
                # counts them, and the answer is used for each part without a value
                asked = self._asked.get(qid)
                if asked is not None:
                    asked["occurrences"] += 1
                else:
                    self._asked[qid] = {
                        "id": qid, "kind": "missing_data", "blocking": True, "guids": [el["guid"]], "occurrences": 1,
                        "code": "question.missing_data",
                        "params": {"rule": item.get("label", rid), "name": el.get("name"), "reason": expl, "unit": unit},
                        "message": f"Rule '{item.get('label', rid)}' needs a quantity for {el.get('name')}: {expl}. Enter it in {unit}.",
                        "answer": {"kind": "number", "unit": unit}}
                    self.questions.append(self._asked[qid])
                note, note_code = "waiting for user input", "waiting"
            else:
                note, note_code = f"missing: {expl}", "missing"
        if not part_steps:
            kind = item["quantity"]["kind"]
            code = kind if kind in UNIT_DEFAULT else "value"
            part_steps.append(step("start", f"start.{code if v is not None else 'missing'}", v, {"count": 1}))
        factor = self.val(item.get("factor"))
        if v is not None and factor not in (None, 1):
            expl += f"; x factor {fmt(factor)}"
            part_steps.extend(quantity_delta(v, v * factor, "factor", "factor", {"factor": factor}, slot(item.get("factor"))))
            v *= factor
        for item_step in part_steps:
            item_step["value"] = self.convert(item_step["value"], unit)
        v = self.convert(v, unit)
        mn = item.get("minimum")
        if v is not None and mn and self.val(mn.get("per")) == "element":
            m = self.val(mn["value"])                     # in the line's unit (review A-28), like the result
            if v < m:
                expl += f"; raised to minimum {fmt(m)} {unit}"
                part_steps.extend(quantity_delta(v, m, "add", "add.minimum", {"minimum": m}, slot(mn["value"])))
                v = m
        rnd = item.get("rounding") or self.defaults.get("rounding")
        if rnd and self.val(rnd.get("at")) == "element":
            rounded = self.round_(v, rnd)
            part_steps.extend(quantity_delta(v, rounded, "round", "round", param=slot(rnd["step"])))
            v = rounded
        # line key
        keys = {}
        for k in item.get("lineKey", []):
            keys[k] = part.get(k) if re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", k) else self.x.evaluate(k, self.ctx(part))
        band_label = None
        for b in item.get("bands", []):
            x = part.get(b["field"])
            edges = [self.val(e) for e in b["edges"]]
            idx = sum(1 for e in edges if x is not None and x > e)
            labels = b.get("labels") or [f"band {i}" for i in range(len(edges) + 1)]
            band_label = labels[idx] if idx < len(labels) else f"band {idx}"
            keys[f"band:{b['field']}"] = band_label
        lk = (rid,) + tuple(_key(v_) for v_ in keys.values()) + (unit,)
        key = " | ".join(str(x) for x in lk)
        line = self.lines.get(lk)
        if line is None:
            desc = self.render(item["description"], part)
            if band_label:
                desc += f" ({band_label})"
            line = {"key": key, "ruleId": rid, "ruleKind": "item", "description": desc, "unit": unit,
                    "quantity": 0.0, "source": "measured", "family": el["family"], "keys": keys,
                    "trace": {"formula": describe_spec(item["quantity"], self), "params": self.params_used(item),
                              "elements": []},
                    "tags": item.get("tags", []), "notes": [], "_parts": [], "_missing": 0, "_rule": item,
                    "_unit_scale": {}, "_questions": set()}
            self.lines[lk] = line
            self.lines_by_rule[rid].append(line)
        inputs = self.inputs(self.input_fields(("item", rid), item["quantity"]), part)   # a part's own (C-10)
        line["trace"]["elements"].append({"guid": el["guid"], "model": el.get("model_id"),
                                          "name": (el.get("name") or "") + (f" [{part['_part']}]" if part.get("_part") else ""),
                                          "quantity": None if v is None else round(v, 6), "note": note or expl,
                                          "noteCode": note_code,
                                          **({"noteValue": round(note_value, 6)} if note_value is not None else {}),
                                          **({"inputs": inputs} if inputs else {}),
                                          **({"decisions": [self.trace_decision(q) for q in decided]} if decided else {})})
        collect(line, part_steps, el["guid"])
        line["_parts"].append(part)
        for field, factor in (el.get("unit_scale") or {}).items():      # measure took a stated value as a unit error
            line["_unit_scale"][(field, factor)] = line["_unit_scale"].get((field, factor), 0) + 1
        line["_questions"].update(el.get("contradictions") or ())           # open contradictions (A-05)
        if v is None:
            line["_missing"] += 1
        else:
            line["quantity"] += v
        if source == "user":
            line["notes"].append(f"{el.get('name')}: user-supplied value")
        self.log.detail("quantity", f"{el.get('name') or el['guid']}{' [' + part['_part'] + ']' if part.get('_part') else ''}: "
                        f"{expl} -> {fmt(round(v, 4)) if v is not None else 'MISSING'} {unit}",
                        ruleId=rid, lineKey=key, guid=el["guid"],
            code="log.quantity.element", params=dict(
                name=el.get('name') or el['guid'], part=part.get('_part'), calculation=expl, quantity=v,
                unit=unit, inputs=inputs,          # what was measured, structured (review E-15)
            ))

    def trace_decision(self, qid: str) -> dict[str, Any]:
        """A decision as a line's trace names it: the answer, and who gave it when (A-06)."""
        meta = (getattr(self.decisions, "meta", None) or {}).get(qid) or {}
        preferred = getattr(self.decisions, "preferred", None) or {}
        if isinstance(self.decisions, dict) and not dict.__contains__(self.decisions, qid) and qid in preferred:
            return {"questionId": qid, "answer": preferred[qid], "source": "settings"}     # review E-18
        return {"questionId": qid, "answer": dict.get(self.decisions, qid) if isinstance(self.decisions, dict) else None,
                **{k: v for k, v in (("by", meta.get("by")), ("at", meta.get("at"))) if v}}

    def params_used(self, item: dict[str, Any]) -> dict[str, Any]:
        blob = json.dumps(item)
        names = set(re.findall(r'"param":\s*"([^"]+)"', blob)) | set(re.findall(r"\bp\.([A-Za-z_][A-Za-z0-9_]*)", blob))
        for n in list(names):                       # slots a formula slot itself reads
            if isinstance(self.params.get(n), str) and self.rules["params"].get(n, {}).get("type") == "formula":
                names |= set(re.findall(r"\bp\.([A-Za-z_][A-Za-z0-9_]*)", self.params[n]))
        return {n: self.params.get(n) for n in sorted(names)}

    # ---------------------------------------------------------------- finalize
    def key_words(self, field: str, value: Any, spec: dict[str, Any] | None) -> str | None:
        """A line-key value in words (review C-24): the rule set's `lineKeyWords` template, else the value itself;
        a term id as its label (E-14)."""
        spec = spec or {}
        if value is None or value == "":
            return spec.get("none")
        if isinstance(value, str) and self.words and reads_term(field.split(":")[-1]):
            value = self.words(value)
        if spec.get("value"):
            return render_template(spec["value"], self.x, {"value": value}).strip() or None
        if isinstance(value, bool):
            name = field.split(":")[-1].removeprefix("is_").replace("_", " ")
            return name if value else f"not {name}"
        return value if isinstance(value, str) else fmt(round(value, 3) if isinstance(value, float) else value)

    def distinguish(self, lines: list[dict[str, Any]]) -> None:
        """Review C-24 (CAS-025, QS-016): lines of one rule never share a description. Where they would, each gets
        the line-key values that differ among them in words ("Edge formwork to slabs, 127mm Slab on Grade"); a
        line whose differing values are all missing gets nothing added (or the field's `none` words). Lines whose
        words still coincide are numbered in key order. Deterministic; keys and quantities stay."""
        spec = self.rules.get("lineKeyWords") or {}
        groups: dict[tuple[Any, ...], list[dict[str, Any]]] = defaultdict(list)
        for line in lines:
            groups[(line["ruleId"], line["description"])].append(line)
        for (_, description), same in groups.items():
            if len(same) < 2:
                continue
            names = list(dict.fromkeys(name for line in same for name in line.get("keys", {})))
            differing = [name for name in names if len({_key(line["keys"].get(name)) for line in same}) > 1]
            for line in same:
                words = [w for name in differing if (w := self.key_words(name, line["keys"].get(name), spec.get(name)))]
                if words:
                    line["description"] = f"{description}, {', '.join(words)}"
            still: dict[str, list[dict[str, Any]]] = defaultdict(list)
            for line in same:
                still[line["description"]].append(line)
            for text, alike in still.items():
                if len(alike) > 1:
                    for n, line in enumerate(sorted(alike, key=lambda x: x["key"]), 1):
                        line["description"] = f"{text} ({n})"

    def finalize_lines(self) -> None:
        self.distinguish(list(self.lines.values()))
        for line in self.lines.values():
            item = line.pop("_rule")
            parts = line.pop("_parts")
            missing = line.pop("_missing")
            for (field, factor), count in sorted(line.pop("_unit_scale", {}).items()):
                line["notes"].append(f"{count} element(s): the {UNIT_SCALE_FIELDS.get(field, field)} stated in the file looks "
                                     f"like a unit error (x{scale_label(factor)}); the geometry is used")
            n = len(line["trace"]["elements"])
            if missing == n:
                line["quantity"] = None
                line["source"] = "flagged"
                line["notes"].append("quantity could not be determined for any element")
            elif missing:
                line["notes"].append(f"{missing} of {n} element(s) had no value and are not included")
            questions = sorted(line.pop("_questions", ()))
            if line["quantity"] is not None and (missing or questions):       # a quantity that needs a look (A-05)
                line["toConfirm"] = {"measured": n - missing, "elements": n, **({"questions": questions} if questions else {})}
            mn = item.get("minimum")
            if line["quantity"] is not None and mn and self.val(mn.get("per")) == "line":
                m = self.val(mn["value"])                     # in the line's unit (review A-28)
                if line["quantity"] < m:
                    line["notes"].append(f"raised to line minimum {fmt(m)}")
                    collect(line, quantity_delta(line["quantity"], m, "add", "add.minimum", {"minimum": m}, slot(mn["value"])))
                    line["quantity"] = m
            rnd = item.get("rounding") or self.defaults.get("rounding")
            if rnd and self.val(rnd.get("at", "line")) == "line":
                rounded = self.round_(line["quantity"], rnd)
                collect(line, quantity_delta(line["quantity"], rounded, "round", "round", param=slot(rnd["step"])))
                line["quantity"] = rounded
            # summary fields for classification / grouping
            vals = {f: Counter(_key(p.get(f)) for p in parts) for f in MIXABLE}
            line["_fields"] = {f: _unkey(c.most_common(1)[0][0]) for f, c in vals.items()}
            line["_mixed"] = sorted(f for f, c in vals.items() if len(c) > 1)
            # storeys bottom to top (review E-17): by the lowest elevation a storey of that name has, then by name
            levels: dict[str, float | None] = {}
            for p in parts:
                if name := p.get("storey"):
                    z = p.get("storey_elevation")
                    have = levels.get(name)
                    levels[name] = z if have is None else (have if z is None else min(have, z))
            storeys = sorted(levels, key=lambda n: (levels[n] is None, levels[n] or 0.0, n))
            line["location"] = {"storey": storeys[0]} if len(storeys) == 1 else ({"storeys": storeys} if storeys else {})
            if len(storeys) == 1 and isinstance(z0 := levels[storeys[0]], (int, float)):
                line["location"]["elevation"] = round(float(z0), 6)
            # review D-43: elements with no storey (infrastructure) are located by their facility part
            located = sorted({p.get("part") for p in parts if p.get("part") and not p.get("storey")})
            if located:
                line["location"].update({"part": located[0]} if len(located) == 1 else {"parts": located})
            line["_parts"] = parts
            self.log.info("quantity", f"line '{line['description']}' = {fmt(line['quantity']) if line['quantity'] is not None else 'FLAGGED'} "
                          f"{line['unit']} from {n} element(s)", ruleId=line["ruleId"], lineKey=line["key"],
                code="log.quantity.line", params=dict(
                    description=line['description'], quantity=line['quantity'], unit=line['unit'], elements=n,
                ))

    # ---------------------------------------------------------------- derived
    def run_derived(self) -> list[dict[str, Any]]:
        out: dict[tuple[Any, ...], dict[str, Any]] = {}
        for d in self.rules.get("derived", []):
            if not self.enabled(d):
                self.log.info("derived", f"derived rule '{d['id']}' disabled", ruleId=d["id"],
                    code="log.derived.disabled", params=dict(ruleId=d['id']))
                continue
            unit = d["unit"]
            n_lines = 0
            for src_id in d["from"]:
                for src in self.lines_by_rule.get(src_id, []):
                    if d["scope"] == "line":
                        sctx = {**src["_fields"], **src["keys"], "qty": src["quantity"], "unit": src["unit"], "keys": src["keys"]}
                        sources = [(sctx, None, src)]
                    else:
                        sources = [(p, p.get("guid"), src) for p in src["_parts"]]
                    for sctx, guid, srcline in sources:
                        ctx = {**sctx, "src": sctx, "p": self.params, "building": self.building}
                        if d.get("where") and not self.x.evaluate(d["where"], ctx):
                            continue
                        v, txt = self.x.explain(self.val(d["quantity"]) or "", ctx)
                        v = float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None
                        if (override := srcline.get("overridden")) and "quantity" in override:
                            txt += f"; source quantity edited to {fmt(srcline['quantity'])}"
                            if d["scope"] == "element" and v is not None:
                                original = override["engineQuantity"]
                                if srcline["quantity"] is None:
                                    v = None
                                elif original:
                                    v *= srcline["quantity"] / original
                                else:
                                    txt += "; no measured total to distribute the edit across elements"
                        if srcline.get("_excluded"):              # an excluded source counts 0 (P54, Q48)
                            txt += "; source line excluded"
                            v = 0.0
                        factor = self.val(d.get("factor"))
                        if v is not None and factor not in (None, 1):
                            txt += f" x factor {fmt(factor)}"
                            v *= factor
                        if v is None:
                            on = d.get("onMissing") or "flag"
                            if isinstance(on, dict):
                                v = float(self.val(on["default"]))
                                txt += f"; default {fmt(v)}"
                            elif on == "skip":
                                continue
                        # lineKey present (even []) = group by those keys; absent = one line per source line
                        grouped = "lineKey" in d
                        keys = {k: sctx.get(k) for k in d["lineKey"]} if grouped else dict(srcline["keys"])
                        lk = (d["id"],) + (tuple(_key(x) for x in keys.values()) if grouped else (srcline["key"],)) + (unit,)
                        line = out.get(lk)
                        if line is None:
                            line = {"key": " | ".join(str(x) for x in lk), "ruleId": d["id"], "ruleKind": "derived",
                                    "description": self.render(d["description"], sctx, {"src": sctx}),
                                    "unit": unit, "quantity": 0.0, "source": "derived", "family": srcline.get("family"),
                                    "keys": keys, "trace": {"formula": self.formula_text(d["quantity"]), "params": self.params_used(d),
                                                            "elements": [], "sourceLine": srcline["key"]},
                                    "tags": d.get("tags", []), "notes": [], "_fields": dict(srcline["_fields"]),
                                    "_mixed": list(srcline["_mixed"]), "location": srcline.get("location", {}),
                                    "_source_key": srcline["key"], "_missing": 0, "_count": 0, "_confirm": [],
                                    "_text_context": {**sctx, "src": sctx}}
                            out[lk] = line
                            n_lines += 1
                        line["_count"] += 1
                        if (c := srcline.get("toConfirm")) and not (srcline.get("overridden") or {}).get("fields", []).count("quantity"):
                            line["_confirm"].append(c)
                        trace = {"guid": guid or "", "name": (sctx.get("name") or "") if guid else f"line {srcline['description']}",
                                 "quantity": None if v is None else round(v, 6), "note": txt, "noteCode": "calculated"}
                        if model_id := sctx.get("model_id"):
                            trace["model"] = model_id
                        inputs: list[dict[str, Any]] = self.inputs(self.input_fields(("derived", d["id"]), d["quantity"]), sctx) if guid else []
                        if inputs:
                            trace["inputs"] = inputs
                        line["trace"]["elements"].append(trace)
                        code = "derive.excluded" if srcline.get("_excluded") else "derive.missing" if v is None else "derive"
                        collect(line, [step("derive", code, v, {
                            "formula": self.val(d["quantity"]), "sourceLine": srcline["key"],
                            "sourceDescription": srcline["description"], "sourceLines": [srcline["key"]],
                            "lines": 1, "count": 1,
                        }, slot(d["quantity"]))], guid)
                        if v is None:
                            line["_missing"] += 1
                        else:
                            line["quantity"] += v
                        self.log.detail("derived", f"{d['id']} from {'element ' + str(sctx.get('name')) if guid else 'line ' + srcline['description']}: {txt}",
                                        ruleId=d["id"], lineKey=line["key"], guid=guid,
                            code="log.derived.source", params=dict(
                                ruleId=d['id'], source=sctx.get('name') if guid else srcline['description'],
                                calculation=txt, quantity=v, unit=unit, inputs=inputs,      # structured (E-15)
                            ))
            if n_lines == 0:
                self.log.info("derived", f"derived rule '{d['id']}' produced no lines (no matching sources)", ruleId=d["id"],
                    code="log.derived.no_sources", params=dict(ruleId=d['id']))
        lines = []
        self.distinguish(list(out.values()))
        for line in out.values():
            if line["_missing"] == line["_count"]:
                line["quantity"], line["source"] = None, "flagged"
            elif line["_missing"]:
                line["notes"].append(f"{line['_missing']} source(s) had no value")
            confirm = line.pop("_confirm")
            if line["quantity"] is not None and (line["_missing"] or confirm):   # follows its sources (A-05)
                questions = sorted({q for c in confirm for q in c.get("questions", ())})
                line["toConfirm"] = {"measured": line["_count"] - line["_missing"], "elements": line["_count"],
                                     **({"questions": questions} if questions else {})}
            rnd = next((x.get("rounding") for x in self.rules.get("derived", []) if x["id"] == line["ruleId"]), None) \
                or self.defaults.get("rounding")
            rounded = self.round_(line["quantity"], rnd)
            collect(line, quantity_delta(line["quantity"], rounded, "round", "round", param=slot(rnd["step"]) if rnd else None))
            line["quantity"] = rounded
            for k in ("_missing", "_count"):
                line.pop(k)
            self.log.info("derived", f"line '{line['description']}' = {fmt(line['quantity']) if line['quantity'] is not None else 'FLAGGED'} {line['unit']}",
                          ruleId=line["ruleId"], lineKey=line["key"],
                code="log.derived.line", params=dict(
                    description=line['description'], quantity=line['quantity'], unit=line['unit'],
                ))
            lines.append(line)
        return lines

    # ---------------------------------------------------------------- manual
    def run_manual(self, keys: dict[str, str], lines: list[dict[str, Any]] | None = None,
                   overrides: dict[str, dict[str, Any]] | None = None) -> list[dict[str, Any]]:
        """Manual lines. A formula may read other lines (review D-37): `LINE("key")` is a line's quantity as it stands
        after its edits (an excluded line counts 0), `LINES("rule id"[, "unit"])` the sum of a rule's lines. `lines` are
        the run's item and derived lines; manual lines read each other in dependency order, and each one's own edit
        (`overrides`, by line key) applies before a line that reads it. A cycle, a missing line, a flagged line or
        mixed units flag the line with a note, never a silent zero."""
        overrides = overrides or {}
        by_key = {l["key"]: l for l in lines or ()}
        by_rule: dict[str, list[dict[str, Any]]] = defaultdict(list)
        for l in lines or ():
            by_rule[l["ruleId"]].append(l)
        todo = [m for m in self.rules.get("manual", []) if self.enabled(m)]
        key_of = {m["id"]: keys.get(m["id"], m["id"]) for m in todo}
        manual_keys = set(key_of.values())
        needs = {m["id"]: line_refs(self.val(m.get("formula")) or "") & manual_keys for m in todo}   # itself = a cycle
        done: dict[str, dict[str, Any]] = {}
        while todo:
            ready = [m for m in todo if needs[m["id"]] <= set(done)]
            cycle = not ready
            for m in ready or todo:
                line = self._manual_line(m, key_of[m["id"]], {**by_key, **done}, by_rule, cycle)
                if (edit := overrides.get(line["key"])) is not None:
                    apply_quantity(line, edit)
                    if edit.get("excluded"):
                        line["_excluded"] = True
                done[line["key"]] = line
            todo = [m for m in todo if key_of[m["id"]] not in done]
        order = {m["id"]: n for n, m in enumerate(self.rules.get("manual", []))}
        return sorted(done.values(), key=lambda l: order[l["ruleId"]])

    def _manual_line(self, m: dict[str, Any], key: str, by_key: dict[str, dict[str, Any]],
                     by_rule: dict[str, list[dict[str, Any]]], cycle: bool) -> dict[str, Any]:
        q = self.val(m.get("quantity"))
        amount = self.val(m.get("amount"))
        formula = "manual item"
        problems: list[str] = []
        read: list[dict[str, Any]] = []

        def quantity_of(l: dict[str, Any]) -> Any:
            read.append(l)
            if l.get("_excluded"):
                return 0.0
            if l["quantity"] is None:
                problems.append(f"line '{l['description']}' has no quantity")
            return l["quantity"]

        def one(k: Any = None) -> Any:
            if cycle:
                problems.append("circular reference: lines that read each other can't be calculated")
                return None
            l = by_key.get(k) if isinstance(k, str) else None
            if l is None:
                problems.append(f"line '{k}' is not in this run")
                return None
            return quantity_of(l)

        def many(rule_id: Any = None, unit: Any = None) -> float | None:
            ls = [l for l in by_rule.get(rule_id, []) if unit is None or l["unit"] == unit] if isinstance(rule_id, str) else []
            if not ls:
                problems.append(f"no lines from rule '{rule_id}'" + (f" in {unit}" if unit else "") + " in this run")
                return None
            if len({l["unit"] for l in ls}) > 1:
                problems.append(f"rule '{rule_id}' has lines in different units ({', '.join(sorted({l['unit'] for l in ls}))}); "
                                "name the unit: LINES(\"rule\", \"unit\")")
                return None
            vals = [quantity_of(l) for l in ls]
            return None if any(v is None for v in vals) else float(sum(vals))

        if m.get("formula"):
            try:
                v, txt = self.x.explain(self.val(m["formula"]) or "", self.ctx({}), {"LINE": one, "LINES": many})
            except ExprError as exc:
                # QA BUG-030: a formula stored unread (an older item, an API client) failed the whole run; it
                # flags its own line like a cycle does (rule 5). Saving one is refused (`400 invalid_formula`).
                v, txt = None, "not calculated"
                problems.append(f"the formula can't be read: {exc}")
            q = float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) and not problems else None
            formula = self.formula_text(m["formula"]) + f"   ->   {txt}"
        notes = [f"amount {fmt(amount)}"] if amount is not None else             ([] if q is not None else ["no model behind this line: quantity to be entered"] if not problems else [])
        notes += sorted(set(problems))
        line = {"key": key, "ruleId": m["id"], "ruleKind": "manual", "description": self.render(m["description"], {}),
                "unit": m["unit"], "quantity": float(q) if q is not None else None,
                "source": "manual" if q is not None else "flagged", "keys": {},
                "trace": {"formula": formula, "params": self.params_used(m) if m.get("formula") else {}, "elements": []},
                "tags": m.get("tags", []), "notes": notes,
                "_fields": {"manual_kind": m["kind"]}, "_mixed": [], "_manual_kind": m["kind"],
                "_manual_codes": m.get("codes", {}), "location": {}}
        sources = list(dict.fromkeys(l["key"] for l in read))
        if sources:
            line["trace"]["sourceLines"] = sources
        confirm = [l for l in read if l.get("toConfirm")]
        if q is not None and confirm:                        # follows the lines it reads (A-05)
            line["toConfirm"] = {"measured": len(sources) - len(confirm), "elements": len(sources)}
        collect(line, [step("start", "manual" if q is not None else "manual.missing", line["quantity"],
                            {"formula": formula, **({"sourceLines": sources} if sources else {})} if m.get("formula") else {})])
        self.log.info("manual", f"manual item '{line['description']}' ({m['kind']}): "
                      f"{fmt(line['quantity']) + ' ' + line['unit'] if q is not None else 'quantity to be entered'}",
                      ruleId=m["id"], lineKey=line["key"],
            code="log.manual.line", params=dict(
                description=line['description'], kind=m['kind'], quantity=line['quantity'],
                unit=line['unit'],
            ))
        return line


def line_refs(src: str) -> set[str]:
    """The line keys a formula names literally in LINE("key") (review D-37), for the manual lines' order."""
    if not isinstance(src, str) or "(" not in src:
        return set()
    try:
        node = compile_expr(src)
    except ExprError:
        return set()
    out, stack = set(), [node]
    while stack:
        n = stack.pop()
        if isinstance(n, tuple):
            if n and n[0] == "call" and n[1] == "LINE" and n[2] and n[2][0][0] == "lit" and isinstance(n[2][0][1], str):
                out.add(n[2][0][1])
            stack.extend(x for x in n if isinstance(x, tuple))
    return out


PROXIES = ("IfcBuildingElementProxy", "IfcProxy")


def unmatched_subject(e: dict[str, Any]) -> str | None:
    """What unmatched elements are grouped by: the type (or ObjectType), else the name. A proxy without a type is
    grouped by its class alone (review E-08, N-12): exporters name proxies per object (S10's
    "brievenbussen_(#193376)"), which gave one question per element; a tool's numbering is never stripped (rule 3)."""
    return e.get("type_name") or (None if e["ifc_class"] in PROXIES else e.get("name")) or None


def unmatched_id(e: dict[str, Any]) -> str:
    """Question id grouping unmatched elements of the same class and type."""
    return f"unmatched:{e['ifc_class']}:{unmatched_subject(e) or ''}"


def _key(v: Any) -> Any:
    if isinstance(v, float):
        return round(v, 6)
    return v


def _unkey(v: Any) -> Any:
    return v


def describe_spec(spec: dict[str, Any], eng: RuleEngine | None = None) -> str:
    """Human-readable formula for a QuantitySpec (used in traces and the Excel sheet)."""
    v: Callable[[Any], Any] = (lambda x: eng.val(x)) if eng else (lambda x: x)
    k: str = spec["kind"]
    if k == "count":
        return "count"
    if k == "length":
        return f"length ({v(spec.get('basis')) or 'axis'})"
    if k in ("area", "volume"):
        base = f"{k}"
        if k == "area":
            base += f" ({v(spec.get('surface')) or 'main'}"
        else:
            base += " ("
        base += f"{', ' if k == 'area' else ''}{v(spec.get('start')) or ('gross' if k == 'area' else 'net')})"
        for d in spec.get("deductions") or []:
            mode = v(d["mode"])
            if mode == "none":
                continue
            base += f" - {d['what']}[{mode}"
            if mode != "all":
                base += f" > {fmt(v(d.get('threshold')) or 0)}"
            base += "]"
        return base
    if k == "mass":
        return f"mass ({v(spec.get('basis'))})"
    if k == "perimeter":
        return "perimeter"
    if k == "choose":
        pick = v(spec["pick"])
        return f"{pick}: " + describe_spec(spec["options"].get(pick, {"kind": "count"}), eng)
    if k == "when":
        return f"IF {spec['if']} THEN {describe_spec(spec['then'], eng)} ELSE {describe_spec(spec['else'], eng)}"
    if k == "formula":
        return eng.formula_text(spec["expr"]) if eng else str(spec["expr"])
    return k
