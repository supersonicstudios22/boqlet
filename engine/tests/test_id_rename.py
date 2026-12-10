"""Review D-35b: an item or term id renamed with every reference, across a preset's documents, through the engine."""
import pytest

from ifc_boq import presets, rpc


def _rename(what, old, new, *docs):
    request = {"what": what, "from": old, "to": new,
               "docs": [{"key": str(n), "kind": kind, "doc": doc} for n, (kind, doc) in enumerate(docs)]}
    return rpc.call("rename-id", request, None)["results"]


RULES = {
    "schemaVersion": "1.0", "id": "office", "name": "Office", "version": "1",
    "meta": {"unitSystem": "metric"}, "params": {},
    "items": [
        {"id": "walls", "label": "walls (the id in a label stays)", "match": {"ifcClass": "IfcWall"},
         "quantity": {"kind": "area"}, "description": 'Walls {IF(rule_kind = "walls", 1, 0)}'},
        {"id": "slabs", "label": "Slabs", "match": {"ifcClass": "IfcSlab"}, "quantity": {"kind": "area"},
         "description": "Slabs"},
    ],
    "derived": [{"id": "plaster", "label": "Plaster", "from": ["walls", "slabs"], "scope": "line", "quantity": "src.qty",
                 "unit": "m2", "description": "Plaster"}],
    "manual": [
        {"id": "site", "kind": "preliminary", "unit": "item", "description": "Site",
         "formula": 'LINES("walls", "m2") + LINE("walls | 0.2 | m2") + LINE("walls-2") + LINES("slabs")'},
    ],
}


def test_an_item_id_follows_into_derived_sources_line_formulas_and_nothing_else():
    [result] = _rename("rule", "walls", "wall_area", ("rules", RULES))
    doc = result["doc"]
    assert [x["id"] for x in doc["items"]] == ["wall_area", "slabs"]
    assert doc["items"][0]["label"] == "walls (the id in a label stays)"
    # a literal that is not a rule reference stays, even when it reads the same
    assert doc["items"][0]["description"] == 'Walls {IF(rule_kind = "walls", 1, 0)}'
    assert doc["derived"][0]["from"] == ["wall_area", "slabs"]
    assert doc["manual"][0]["formula"] == ('LINES("wall_area", "m2") + LINE("wall_area | 0.2 | m2") + LINE("walls-2") '
                                           '+ LINES("slabs")')
    assert sorted(result["changes"]) == ["derived/plaster/from", "items/wall_area/id", "manual/0/formula"] or \
        sorted(result["changes"]) == ["derived/plaster/from", "items/wall_area/id", "manual/site/formula"]
    assert result["clash"] is False
    # the renamed rule set still checks clean
    assert presets.check("rules", doc) == []


def test_a_patch_based_on_it_follows_its_overrides_removals_and_sources():
    patch = {"schemaVersion": "1.0", "id": "clone", "name": "Clone", "version": "1", "extends": "office",
             "items": [{"id": "walls", "label": "Our walls", "match": {"ifcClass": "IfcWall"},
                        "quantity": {"kind": "area"}, "description": "Ours"}],
             "derived": [{"id": "paint", "label": "Paint", "from": ["walls"], "scope": "line", "quantity": "src.qty",
                          "unit": "m2", "description": "Paint"}],
             "remove": ["walls", "plaster"]}
    _, clone = _rename("rule", "walls", "wall_area", ("rules", RULES), ("rules", patch))
    assert clone["doc"]["items"][0]["id"] == "wall_area"
    assert clone["doc"]["derived"][0]["from"] == ["wall_area"]
    assert clone["doc"]["remove"] == ["wall_area", "plaster"]
    assert clone["doc"]["extends"] == "office"
    assert clone["clash"] is False


def test_a_document_that_already_has_the_new_id_is_a_clash():
    patch = {"schemaVersion": "1.0", "id": "clone", "name": "Clone", "version": "1", "extends": "office",
             "manual": [{"id": "wall_area", "kind": "other", "unit": "item", "description": "x"}]}
    _, clone = _rename("rule", "walls", "wall_area", ("rules", RULES), ("rules", patch))
    assert clone["clash"] is True


def test_a_map_that_codes_by_the_rule_id_is_found():
    cls = {"codeList": {"id": "c", "codes": [{"code": "A", "title": "A"}]},
           "map": {"id": "m", "codeList": "c", "rules": [
               {"id": "r1", "match": {"ruleId": ["walls", "slabs"]}, "code": "A"},
               {"id": "r2", "match": {"where": 'rule_id = "walls" AND material = "walls"'}, "code": "A"},
               {"id": "r3", "match": {"tag": "walls"}, "code": {"lookup": "rule_id", "table": {"walls": "A"}}},
           ]}}
    _, found = _rename("rule", "walls", "wall_area", ("rules", RULES), ("classifications", cls))
    rules = found["doc"]["map"]["rules"]
    assert rules[0]["match"]["ruleId"] == ["wall_area", "slabs"]
    assert rules[1]["match"]["where"] == 'rule_id = "wall_area" AND material = "walls"'
    assert rules[2]["match"] == {"tag": "walls"}
    assert rules[2]["code"]["table"] == {"wall_area": "A"}
    assert len(found["changes"]) == 3


def test_the_first_document_must_define_the_id_and_not_the_new_one():
    with pytest.raises(ValueError, match="no item with the id 'nope'"):
        _rename("rule", "nope", "x", ("rules", RULES))
    with pytest.raises(ValueError, match="already used"):
        _rename("rule", "walls", "slabs", ("rules", RULES))
    with pytest.raises(ValueError, match="A new id"):
        _rename("rule", "walls", 'bad"id', ("rules", RULES))
    with pytest.raises(ValueError, match="at most"):
        rpc.call("rename-id", {"what": "rule", "from": "a", "to": "b", "docs": [{}] * 501}, None)


DICTIONARY = {
    "schemaVersion": "1.0", "id": "names", "name": "Names", "version": "1", "layer": "company",
    "terms": [{"id": "acme.brick", "category": "material", "label": "Brick"},
              {"id": "acme.brick.clinker", "category": "material", "label": "Clinker", "broader": "acme.brick"}],
    "entries": [{"id": "e1", "field": "material", "match": {"exact": "Ziegel"}, "term": "acme.brick", "source": "user"},
                {"id": "e2", "field": "material", "match": {"exact": "acme.brick"}, "term": "concrete", "source": "user"}],
}


def test_a_term_follows_into_entries_children_rule_selectors_expressions_and_map_lookups():
    rules = {**RULES, "items": [
        {"id": "brick", "label": "Brick walls", "quantity": {"kind": "volume"},
         "match": {"all": [{"field": "material", "op": "under", "value": "acme.brick"},
                           {"field": "element_type", "op": "in", "value": ["acme.brick", "x"]},
                           {"field": "type_name", "op": "eq", "value": "acme.brick"}]},
         "partFilter": 'UNDER(material, "acme.brick") OR "acme.brick" = material',
         "description": 'Brick {SUM(layers.volume WHERE material = "acme.brick")} {CONCAT("acme.brick")}'},
    ], "derived": [], "manual": []}
    cls = {"codeList": {"id": "c", "codes": []}, "map": {"id": "m", "codeList": "c", "rules": [
        {"id": "r1", "match": {"where": 'UNDER(material, "acme.brick")'}, "expect": 'material != "acme.brick"',
         "code": {"lookup": "keys.material", "table": {"acme.brick": "B"}}}]}}
    d, r, c = _rename("term", "acme.brick", "acme.masonry", ("dictionaries", DICTIONARY), ("rules", rules),
                      ("classifications", cls))
    assert [t["id"] for t in d["doc"]["terms"]] == ["acme.masonry", "acme.brick.clinker"]
    assert d["doc"]["terms"][1]["broader"] == "acme.masonry"
    assert [e["term"] for e in d["doc"]["entries"]] == ["acme.masonry", "concrete"]
    # the raw text an entry matches is a name in the model, not a term
    assert d["doc"]["entries"][1]["match"] == {"exact": "acme.brick"}
    item = r["doc"]["items"][0]
    assert item["match"]["all"][0]["value"] == "acme.masonry"
    assert item["match"]["all"][1]["value"] == ["acme.masonry", "x"]
    assert item["match"]["all"][2]["value"] == "acme.brick"          # a type name is not a term field
    assert item["partFilter"] == 'UNDER(material, "acme.masonry") OR "acme.masonry" = material'
    assert item["description"] == 'Brick {SUM(layers.volume WHERE material = "acme.masonry")} {CONCAT("acme.brick")}'
    rule = c["doc"]["map"]["rules"][0]
    assert rule["match"]["where"] == 'UNDER(material, "acme.masonry")'
    assert rule["expect"] == 'material != "acme.masonry"'
    assert rule["code"]["table"] == {"acme.masonry": "B"}
    assert presets.check("dictionaries", d["doc"]) == []


def test_a_dictionary_that_defines_the_new_term_is_a_clash():
    other = {**DICTIONARY, "id": "other", "terms": [{"id": "acme.masonry", "category": "material", "label": "M"}],
             "entries": []}
    _, clash = _rename("term", "acme.brick", "acme.masonry", ("dictionaries", DICTIONARY), ("dictionaries", other))
    assert clash["clash"] is True
