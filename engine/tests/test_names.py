import json
from pathlib import Path

from ifc_boq import presets
from ifc_boq.names import Resolver, decision_entries

MESSY = json.loads((Path(__file__).parent / "messy_names.json").read_text(encoding="utf-8"))


def resolver(*ids, decisions=()):
    return Resolver([presets.load_dictionary(i) for i in ids], presets.resolution(), decision_entries(list(decisions)))


def test_multilingual_names_resolve():
    rv = resolver("global-seed", "acme-company", "project-duplex")
    got = {(x["raw"], x["ctx"]["ifc_class"]): rv.resolve(x["field"], x["raw"], x["ctx"])["term"] for x in MESSY}
    assert got[("BETON MB30", "IfcSlab")] == "concrete"
    assert got[("Gipsana ploča 12,5 mm", "IfcWall")] == "board.plasterboard"
    assert got[("Ytong 25cm", "IfcWall")] == "masonry.block.aac"
    assert got[("Stahl S355", "IfcBeam")] == "metal.steel"
    assert got[("Kupatilo", "IfcSpace")] == "space.bathroom"
    assert got[("Porotherm 25 S P+E", "IfcWall")] == "masonry.block.clay"      # company layer
    assert got[("CT", "IfcCovering")] == "finish.ceramic_tile"                  # company layer, context
    assert got[("CT", "IfcSlab")] == "concrete.screed"                          # project layer, context
    assert got[("CT", "IfcWall")] is None                                       # unknown -> question
    assert got[("Material X9", "IfcWall")] is None


def test_language_seeds_resolve_their_names():
    """Review D-06: the English vocabulary is in the global seed; each language seed (seed-nl, seed-de, seed-fr,
    seed-sr) is a global-layer dictionary used beside it. A name the seeds can't place stays unresolved (None)."""
    wrong = []
    for x in [x for x in MESSY if "expect" in x]:
        rv = resolver("global-seed", *([x["seed"]] if "seed" in x else []))
        got = rv.resolve(x["field"], x["raw"], x["ctx"])
        if got["term"] != x["expect"]:
            wrong.append((x.get("seed", "global-seed"), x["raw"], x["expect"], got["term"], got.get("entryId")))
    assert not wrong


def test_language_seeds_are_valid_and_only_name_known_terms():
    for slug in ("seed-nl", "seed-de", "seed-fr", "seed-sr"):
        doc = presets.load_dictionary(slug)
        assert doc["layer"] == "global" and doc["locales"] and not doc.get("terms"), slug
        assert presets.check("dictionaries", doc) == [], slug
        resolver("global-seed", slug)              # every pattern compiles on RE2


def test_decision_layer_wins():
    rv = resolver("global-seed", decisions=[{"questionId": "name:material:Material X9", "answer": "masonry.brick"}])
    assert rv.resolve("material", "Material X9", {"ifc_class": "IfcWall"})["term"] == "masonry.brick"


def test_extractors():
    rv = resolver("global-seed")
    out = rv.extract("name", "M_W-Wide Flange:W310X60:W310X60:207325", {"ifc_class": "IfcBeam"})
    assert out["type_name"]["value"] == "W310X60"
    assert out["family"]["value"] == "M_W-Wide Flange"
    assert rv.extract("material", "Armirani beton C30/37", {})["strength_class"]["value"] == "C30/37"


# ------------------------------------------------------------------ which name fields block (review A-26, ENG-009)
def _fields(items=None, maps=None):
    from ifc_boq.rules import referenced_fields
    return referenced_fields({"items": items or [], "derived": [], "manual": []}, maps or [])


def test_words_in_labels_ids_and_literals_do_not_make_a_field_referenced():
    """ENG-009: a regex over the JSON made every unknown material block because a label said "material"."""
    assert _fields([{"id": "w", "label": "Walls (any material)", "match": {"ifcClass": "IfcWall"}, "claims": ["layers"],
                     "description": "Walls, any type_name", "note": "element_type is ignored"}]) == set()
    assert _fields([{"id": "w", "match": {"expr": 'name = "material layers"'}}]) == set()


def test_fields_read_by_expressions_selectors_breakdowns_and_templates_count():
    assert _fields([{"id": "a", "match": {"expr": 'UNDER(material, "concrete")'}}]) == {"material"}
    assert _fields([{"id": "a", "match": {"field": "element_type", "op": "under", "value": "wall"}}]) == {"element_type"}
    assert _fields([{"id": "a", "match": {"ifcClass": "IfcWall"}, "breakdown": "layer"}]) == {"layers"}
    assert _fields([{"id": "a", "match": {"ifcClass": "IfcWall"}, "breakdown": "material"}]) == {"layers", "material"}
    assert _fields([{"id": "a", "match": {"ifcClass": "IfcWall"}, "description": "Wall {type_name}"}]) == {"type_name"}
    assert _fields([{"id": "a", "match": {"ifcClass": "IfcWall"}, "lineKey": ["src.family_name"]}]) == {"family_name"}
    assert _fields([{"id": "a", "match": {"ifcClass": "IfcSpace"},
                     "quantity": {"kind": "formula", "unit": "m2", "expr": 'SUM(src.layers.area WHERE UNDER(material, "x"))'}}]) \
        == {"layers", "material"}
    assert _fields(maps=[{"rules": [{"id": "m", "match": {"where": 'UNDER(element_type, "wall.external")'}, "code": "D.01"}]}]) \
        == {"element_type"}
    assert _fields(maps=[{"rules": [{"id": "m", "match": {"tag": "x"}, "code": {"lookup": "space_type", "table": {}}}]}]) \
        == {"space_type"}


def test_shipped_presets_reference_what_they_did_before():
    """The system presets give the same sets as the regex did (checked for every rule set x classification)."""
    from ifc_boq.rules import enabled_view, flatten, referenced_fields
    acme = presets.load_classification("acme-cost-codes")[1]
    # E-09: As modelled 1.6.0 keys paint by element_type (demo-trades' drywall map reads it)
    want = {"as-modelled": {"element_type", "family_name", "layers", "material", "type_name"},
            "standard-style-example": {"element_type", "family_name", "layers", "material", "type_name"},
            "demo-custom": {"element_type", "material"}}
    for rid, fields in want.items():
        rs, lib = presets.load_rule_set(rid)
        view = enabled_view(flatten(rs, lib))
        assert referenced_fields(view, []) == fields, rid
        assert referenced_fields(view, [acme]) == fields | {"element_type"}, rid


def test_a_field_read_only_by_a_line_key_needs_names_only_on_that_rules_lines():
    """Review E-09: As modelled keys paint by element_type. Without a classification (no map reads it), an unknown
    type name blocks only for elements on the paint lines; a proxy's unknown type stays "not used". With ACME
    (whose wall rules read element_type) it is needed everywhere, as before, but a proxy no rule measures does not
    block (E-13)."""
    from test_concrete_frame import frame_doc, member

    from ifc_boq.pipeline import get_boq
    col = member("p1", "IfcBuildingElementProxy", "concrete", (0, 0, 0, 0.4, 0.4, 3))   # S03's "origin", "geo-reference"
    col["objectType"] = "Gizmo 9"
    rs, lib = presets.load_rule_set("as-modelled")

    def question(classes):
        r = get_boq(frame_doc(col), rs, [presets.load_classification(c) for c in classes],
                    [presets.load_dictionary("global-seed")], presets.resolution(), [], lib)
        return next(q for q in r["questions"] if q["id"] == "name:type_name:Gizmo 9")
    plain = question([])
    assert plain["blocking"] is False and plain.get("noEffect") is True
    # With ACME the field is read everywhere, but the proxy is unmatched: asked, not blocking (review E-13)
    acme = question(["acme-cost-codes"])
    assert acme["blocking"] is False and "noEffect" not in acme and acme["params"]["unmeasured"] is True


# ------------------------------------------------------------------ E-14: term labels in every seed language, in texts
def test_every_term_has_a_label_in_each_language_seeds_locale():
    terms = presets.load_dictionary("global-seed")["terms"]
    for slug in ("seed-nl", "seed-de", "seed-fr", "seed-sr"):
        for locale in presets.load_dictionary(slug)["locales"]:
            missing = [t["id"] for t in terms if not (t.get("labels") or {}).get(locale, "").strip()]
            assert not missing, (slug, locale, missing)


def test_descriptions_and_key_words_name_terms_by_their_label(duplex_parsed):
    """Review E-14 (N-56): a description template's `{material}` or `{element_type}` and C-24's key words print the
    term's label in the rule set's language; line keys keep the ids."""
    import copy

    from ifc_boq.pipeline import get_boq
    from ifc_boq.templates import render, term_words
    seed = presets.load_dictionary("global-seed")
    terms = {t["id"]: t for t in seed["terms"]}
    rs, lib = presets.load_rule_set("as-modelled")
    r = get_boq(copy.deepcopy(duplex_parsed), rs, [presets.load_classification("acme-cost-codes")], [seed],
                presets.resolution(), [], lib)
    dotted = [k for k in terms if "." in k]
    shown = [l["description"] for l in r["lines"] if any(k in l["description"] for k in dotted)]
    assert not shown, shown[:5]
    keyed = [v for l in r["lines"] for v in (l.get("keys") or {}).values() if isinstance(v, str) and v in terms]
    assert keyed                                    # the keys still hold ids
    # the language comes from the caller (the rule set's meta.locale); a value that is no term stays as it is
    from ifc_boq.expr import Expr
    x = Expr({})
    assert render("{material}", x, {"material": "wall.party"}, words=term_words(terms, "sr-Latn")) == \
        terms["wall.party"]["labels"]["sr"]
    assert render("{material}", x, {"material": "wall.party"}, words=term_words(terms, "en")) == terms["wall.party"]["label"]
    assert render("{type_name}", x, {"type_name": "wall.party"}, words=term_words(terms, "en")) == "wall.party"
    assert render("{material}", x, {"material": "Glurk"}, words=term_words(terms, "de")) == "Glurk"
