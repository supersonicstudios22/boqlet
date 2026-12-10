"""Review E-32: the scope dialog previews, per scope rule, the elements it selects by class (the `scope-preview` rpc)."""
from collections import Counter

import pytest

from ifc_boq import presets, rpc, scope_preview
from ifc_boq.log import CalcLog
from ifc_boq.measure import build as measure
from ifc_boq.names import Resolver
from ifc_boq.rules import select
from ifc_boq.storage import LocalStorage, write_json_gzip


@pytest.fixture(scope="module")
def storage(duplex_parsed, tmp_path_factory):
    store = LocalStorage(tmp_path_factory.mktemp("scope"))
    write_json_gzip(store, "v1/parsed.json.gz", duplex_parsed)
    return store


@pytest.fixture(scope="module")
def seed():
    return [presets.load_dictionary("global-seed")]


@pytest.fixture(scope="module")
def classes(duplex_parsed, seed):
    elements, _ = measure(duplex_parsed, Resolver(seed, presets.resolution()), CalcLog(), settings=presets.resolution())
    return Counter(e["ifc_class"] for e in elements), len(elements)


def call(storage, seed, scope):
    return rpc.call("scope-preview", {"parsedKey": "v1/parsed.json.gz", "dictionaries": seed, "scope": scope}, storage)


def test_each_rule_counts_what_it_selects_by_class(storage, seed, classes):
    counts, total = classes
    got = call(storage, seed, {"exclude": [{"ifcClass": "IfcWindow"}],
                               "include": [{"ifcClass": ["IfcDoor", "IfcWindow"]}]})
    assert got["elements"] == total
    assert got["exclude"] == [{"count": counts["IfcWindow"], "classes": [{"ifcClass": "IfcWindow", "count": counts["IfcWindow"]}]}]
    assert counts["IfcWindow"] > 0 and counts["IfcDoor"] > 0
    both = got["include"][0]
    assert both["count"] == counts["IfcWindow"] + counts["IfcDoor"]
    # most first, then by name
    assert [c["count"] for c in both["classes"]] == sorted((c["count"] for c in both["classes"]), reverse=True)
    assert {c["ifcClass"] for c in both["classes"]} == {"IfcDoor", "IfcWindow"}


def test_a_rule_that_selects_nothing_says_so_and_a_refused_rule_gets_its_problem(storage, seed):
    got = call(storage, seed, {"exclude": [{"field": "material", "op": "under", "value": "no.such.term"},
                                           {"field": "material", "op": "sounds_like", "value": "x"}]})
    nothing, refused = got["exclude"]
    assert nothing == {"count": 0, "classes": []}
    assert set(refused) == {"problem"} and refused["problem"]
    assert got["include"] == []
    # an expression that can't be read: the reason alone, without a path (the row is the rule; QA BUG-021)
    cut = call(storage, seed, {"exclude": [{"ifcClass": "IfcWall"}, {"expr": "length >"}]})["exclude"][1]
    assert cut == {"problem": "The expression ends too early, at 8 in 'length >'"}


def test_logic_trees_select_as_federation_does(storage, seed, classes):
    counts, _ = classes
    got = call(storage, seed, {"exclude": [{"any": [{"ifcClass": "IfcDoor"}, {"not": {"ifcClass": "IfcDoor"}}]},
                                           {"all": [{"ifcClass": "IfcDoor"}, {"not": {"ifcClass": "IfcDoor"}}]}]})
    every, none = got["exclude"]
    assert every["count"] == sum(counts.values())
    assert none == {"count": 0, "classes": []}


def test_the_measured_parse_is_kept_for_the_next_keystrokes(duplex_parsed, seed):
    reads = []

    def load():
        reads.append(1)
        return duplex_parsed

    scope_preview._cache.clear()
    first = scope_preview.measured("cache/parsed.json.gz", load, seed, presets.resolution())
    again = scope_preview.measured("cache/parsed.json.gz", load, seed, presets.resolution())
    assert first is again and len(reads) == 1
    # other dictionaries are another measurement
    scope_preview.measured("cache/parsed.json.gz", load, [], presets.resolution())
    assert len(reads) == 2


def test_too_many_rules_are_refused(storage, seed):
    with pytest.raises(ValueError):
        call(storage, seed, {"exclude": [{"ifcClass": "IfcWall"}] * (scope_preview.SELECTORS_MAX + 1)})


# BUG-038: a class selector takes the class's IFC subtypes too, so one scope or rule reads the same on every schema.
FURNITURE = [{"guid": "a", "ifc_class": "IfcFurniture", "ifc_class_raw": "IfcFurniture"},                    # IFC4
             {"guid": "b", "ifc_class": "IfcSystemFurnitureElement", "ifc_class_raw": "IfcSystemFurnitureElement"},
             {"guid": "c", "ifc_class": "IfcFurnishingElement", "ifc_class_raw": "IfcFurnishingElement"},    # IFC2x3
             {"guid": "d", "ifc_class": "IfcWall", "ifc_class_raw": "IfcWallStandardCase"},
             {"guid": "e", "ifc_class": "IfcPipeSegment", "ifc_class_raw": "IfcPipeSegment"}]


def test_a_class_selector_takes_the_subtypes_of_its_class(seed):
    rv = Resolver(seed, presets.resolution())

    def picked(sel):
        return [e["guid"] for e in FURNITURE if select(sel, e, rv.expr)]

    assert picked({"ifcClass": "IfcFurnishingElement"}) == ["a", "b", "c"]
    assert picked({"ifcClass": "IfcFurniture"}) == ["a"]                       # a subtype never takes its parent
    assert picked({"ifcClass": ["IfcFlowSegment", "IfcWall"]}) == ["d", "e"]
    assert picked({"ifcClass": "IfcWallStandardCase"}) == ["d"]                # the class as the file has it, as before
    assert picked({"ifcClass": "IfcNoSuchClass"}) == []
    assert picked({"not": {"ifcClass": "IfcElement"}}) == []

    got = scope_preview.preview({"exclude": [{"ifcClass": "IfcFurnishingElement"}]}, FURNITURE, rv)
    assert got["exclude"] == [{"count": 3, "classes": [{"ifcClass": "IfcFurnishingElement", "count": 1},
                                                       {"ifcClass": "IfcFurniture", "count": 1},
                                                       {"ifcClass": "IfcSystemFurnitureElement", "count": 1}]}]
