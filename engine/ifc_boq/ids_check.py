"""
ids_check.py - IDS input checks per rule set (review D-46): a rule set may carry an Information Delivery
Specification (buildingSMART IDS 1.0 XML, `RuleSet.inputRequirements.ids`); every run checks each model's elements
against it and lists the failures as `ids` warnings with the elements (Show in 3D).

A run has the parsed model, not the IFC file, so this reads IDS itself over the parsed elements, the subset a BoQ
needs: facets `entity` (name, predefinedType), `attribute` (Name, Description, ObjectType, Tag, GlobalId),
`property` (propertySet, baseName, value) and `material` (value), each with `simpleValue` or `xs:restriction`
(enumeration, pattern, min/max inclusive/exclusive); requirements with cardinality required / prohibited / optional.
`classification` and `partOf` facets are reported as not checked (said once, never silently passed).
"""
from __future__ import annotations

import xml.etree.ElementTree as ET
from typing import Any

from . import user_regex

NS = {"ids": "http://standards.buildingsmart.org/IDS", "xs": "http://www.w3.org/2001/XMLSchema"}
MAX_IDS_BYTES = 1_000_000
MAX_FAILURES = 200               # elements listed per specification (the count is always complete)
ATTRIBUTES = {"Name": "name", "Description": "description", "ObjectType": "objectType", "Tag": "tag", "GlobalId": "id"}


class IdsError(ValueError):
    pass


def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def _value_spec(node: ET.Element | None) -> dict[str, Any] | None:
    """An IDS value: {"simple": text} or {"enum": [...], "pattern": re, "min"/"max": (value, inclusive)}."""
    if node is None:
        return None
    simple = node.find("ids:simpleValue", NS)
    if simple is not None:
        return {"simple": (simple.text or "").strip()}
    restriction = node.find("xs:restriction", NS)
    if restriction is None:
        return None
    spec: dict[str, Any] = {}
    enum = [e.get("value", "") for e in restriction.findall("xs:enumeration", NS)]
    if enum:
        spec["enum"] = enum
    if (p := restriction.find("xs:pattern", NS)) is not None:
        spec["pattern"] = p.get("value", "")
    for tag, key, inclusive in (("minInclusive", "min", True), ("minExclusive", "min", False),
                                ("maxInclusive", "max", True), ("maxExclusive", "max", False)):
        if (b := restriction.find(f"xs:{tag}", NS)) is not None:
            spec[key] = (float(b.get("value", "0")), inclusive)
    return spec


def _matches(value: Any, spec: dict[str, Any] | None) -> bool:
    if spec is None:
        return value is not None and value != ""
    if value is None:
        return False
    text = "true" if value is True else "false" if value is False else str(value)
    if "simple" in spec:
        want = spec["simple"]
        if isinstance(value, (int, float)) and not isinstance(value, bool):
            try:
                return abs(float(want) - float(value)) <= 1e-6 * max(1.0, abs(float(want)))
            except ValueError:
                return False
        return bool(text.upper() == want.upper()) if isinstance(value, bool) else bool(text == want)
    if "enum" in spec and text not in spec["enum"]:
        return False
    if "pattern" in spec and not user_regex.search("^(?:" + spec["pattern"] + ")$", text, ignore_case=False):
        return False
    for key in ("min", "max"):
        if key in spec:
            try:
                number = float(value)
            except (TypeError, ValueError):
                return False
            bound, inclusive = spec[key]
            if key == "min" and (number < bound or (not inclusive and number == bound)):
                return False
            if key == "max" and (number > bound or (not inclusive and number == bound)):
                return False
    return True


def parse_ids(xml: str) -> list[dict[str, Any]]:
    """The specifications of an IDS document; IdsError for one that can't be read."""
    if len(xml.encode("utf-8")) > MAX_IDS_BYTES:
        raise IdsError("The IDS file is larger than 1 MB")
    if "<!DOCTYPE" in xml or "<!ENTITY" in xml:
        raise IdsError("The IDS file declares a DOCTYPE or entities, which are not accepted")
    try:
        root = ET.fromstring(xml)
    except ET.ParseError as exc:
        raise IdsError(f"The IDS file is not well-formed XML: {exc}") from None
    if _local(root.tag) != "ids":
        raise IdsError("Not an IDS document (its root element is not <ids>)")
    out = []
    for n, spec in enumerate(root.iter(f"{{{NS['ids']}}}specification"), start=1):
        name = spec.get("name") or f"Specification {n}"
        applicability = spec.find("ids:applicability", NS)
        requirements = spec.find("ids:requirements", NS)
        out.append({"name": name, "description": spec.get("description") or spec.get("instructions"),
                    "applicability": [_facet(f) for f in (applicability if applicability is not None else [])],
                    "requirements": [_facet(f) for f in (requirements if requirements is not None else [])]})
    if not out:
        raise IdsError("The IDS file has no specifications")
    return out


def _facet(node: ET.Element) -> dict[str, Any]:
    kind = _local(node.tag)
    facet: dict[str, Any] = {"kind": kind, "cardinality": node.get("cardinality") or "required"}
    for child in node:
        key = _local(child.tag)
        if key == "name" and kind == "entity":
            facet["entity"] = _value_spec(child)
        elif key in ("name", "propertySet", "baseName", "value", "predefinedType", "system"):
            facet[key] = _value_spec(child)
    return facet


def _properties(el: dict[str, Any]) -> list[tuple[str, str, Any]]:
    out = []
    for bucket in (el.get("typePsets") or {}, el.get("psets") or {}):
        for pset, values in bucket.items():
            for name, value in (values or {}).items():
                out.append((pset, name, value))
    for qto, values in ((el.get("quantities") or {}).get("reported") or {}).items():
        for name, value in (values or {}).items():
            out.append((qto, name, value))
    return out


def _entity_ok(el: dict[str, Any], facet: dict[str, Any]) -> bool:
    spec = facet.get("entity")
    names = {str(el.get("ifcClass") or "").upper(), str(el.get("ifcClassBase") or "").upper()}
    if spec and not any(_matches(n, {**spec, "simple": spec["simple"].upper()} if "simple" in spec else spec) for n in names):
        return False
    if facet.get("predefinedType") is not None and not _matches(el.get("predefinedType"), facet["predefinedType"]):
        return False
    return True


def _facet_ok(el: dict[str, Any], facet: dict[str, Any], materials: dict[str, str]) -> bool | None:
    """Whether an element satisfies a facet (None: the facet isn't checked by this reader)."""
    kind = facet["kind"]
    if kind == "entity":
        return _entity_ok(el, facet)
    if kind == "attribute":
        spec = facet.get("name")
        name = spec.get("simple") if spec else None
        if name not in ATTRIBUTES:
            return None
        return _matches(el.get(ATTRIBUTES[name]), facet.get("value"))
    if kind == "property":
        for pset, name, value in _properties(el):
            if facet.get("propertySet") is not None and not _matches(pset, facet["propertySet"]):
                continue
            if facet.get("baseName") is not None and not _matches(name, facet["baseName"]):
                continue
            if _matches(value, facet.get("value")):
                return True
        return False
    if kind == "material":
        found = [materials.get(m) for m in el.get("materialIds") or [] if materials.get(m)]
        if el.get("material"):
            found.append(el["material"])
        return any(_matches(m, facet.get("value")) for m in found) if facet.get("value") else bool(found)
    return None


def check(parsed: dict[str, Any], xml: str, model_id: str | None = None) -> tuple[list[dict[str, Any]], list[str]]:
    """(warnings, notes): one `ids` warning per specification some elements fail, with their GlobalIds."""
    specs = parse_ids(xml)
    materials = {m["id"]: m.get("name") or "" for m in parsed.get("materials") or [] if m.get("id")}
    elements = parsed.get("elements") or []
    warnings, notes = [], []
    unchecked = sorted({f["kind"] for s in specs for f in s["applicability"] + s["requirements"]
                        if f["kind"] not in ("entity", "attribute", "property", "material")})
    if unchecked:
        notes.append(f"IDS facets not checked by boqlet: {', '.join(unchecked)}")
    for spec in specs:
        applies = [el for el in elements
                   if all(_facet_ok(el, f, materials) is not False for f in spec["applicability"])]
        failing = []
        for el in applies:
            for f in spec["requirements"]:
                ok = _facet_ok(el, f, materials)
                if ok is None:
                    continue
                card = f.get("cardinality", "required")
                if (card == "required" and not ok) or (card == "prohibited" and ok):
                    failing.append(el)
                    break
        if failing:
            params = {"specification": spec["name"], "count": len(failing), "applicable": len(applies),
                      "model": model_id or "none"}
            warnings.append({"code": "ids", "guids": [e["id"] for e in failing[:MAX_FAILURES]], "params": params,
                             "message": f"IDS '{spec['name']}': {len(failing)} of {len(applies)} element(s) do not meet it"
                                        + (f" ({spec['description']})" if spec.get("description") else "")})
    return warnings, notes

