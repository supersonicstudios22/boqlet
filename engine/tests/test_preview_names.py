"""Review C-36: a preview reports the names worth asking: unknown names a rule reads whose elements feed a line."""
import copy

from ifc_boq import presets
from ifc_boq.pipeline import get_boq
from ifc_boq.worker import preview_names


def run(parsed):
    rs, lib = presets.load_rule_set("as-modelled")
    return get_boq(parsed, rs, [], [presets.load_dictionary("global-seed")], presets.resolution(), [], lib)


def test_only_names_that_feed_a_line_most_lines_first():
    questions = [
        {"kind": "unknown_name", "field": "material", "raw": "A", "occurrences": 2, "affectedLineCount": 1, "blocking": True},
        {"kind": "unknown_name", "field": "type_name", "raw": "B", "occurrences": 9, "affectedLineCount": 3, "blocking": True,
         "candidates": ["wall.external"]},
        {"kind": "unknown_name", "field": "space_name", "raw": "Room", "occurrences": 4, "affectedLineCount": 0, "noEffect": True},
        {"kind": "unknown_name", "field": "material", "raw": "Fed nothing", "occurrences": 1, "affectedLineCount": 0},
        {"kind": "contradiction", "field": "material", "raw": "x", "affectedLineCount": 5},
    ]
    assert preview_names(questions) == [
        {"field": "type_name", "raw": "B", "occurrences": 9, "lines": 3, "blocking": True, "candidates": ["wall.external"]},
        {"field": "material", "raw": "A", "occurrences": 2, "lines": 1, "blocking": True},
    ]


def test_the_duplex_asks_only_a_name_that_changes_a_line(duplex_parsed):
    # As modelled with the global seed: the Duplex's unknown names ("Roof", "Room") are spaces no rule reads.
    assert preview_names(run(duplex_parsed)["questions"]) == []
    # A wall material nobody knows is read by the wall rules and feeds the wall lines: it is asked.
    parsed = copy.deepcopy(duplex_parsed)
    brick = next(m for m in parsed["catalogues"]["materials"] if m["name"] == "Masonry - Brick")
    brick["name"] = "Mystery mix 77"
    names = preview_names(run(parsed)["questions"])
    assert {n["raw"] for n in names} == {"Mystery mix 77"}
    assert all(n["lines"] > 0 for n in names)
