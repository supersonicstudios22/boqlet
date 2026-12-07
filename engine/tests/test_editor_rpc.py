"""The Library editors' engine calls (review B-13, ENG-017, FM-42): "Reads as" and samples are filled by
the engine, and a slot rename parses the expressions instead of a regex over the document."""
import re

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st
from time_factor import cpu_per_call, time_factor

from ifc_boq import presets, rpc, templates


def _sample(template, line=None, filled=None, filled_from=None):
    item = {"template": template, **({"line": line} if line else {}), **({"filled": filled} if filled else {}),
            **({"filledFrom": filled_from} if filled_from else {})}
    return rpc.call("item-text-sample", {"items": [item]}, None)["results"][0]


def test_reads_as_without_a_line_keeps_the_blanks_and_names_the_plain_fields():
    got = _sample("Wall {thickness*1000} mm {material}")
    assert got["pieces"] == [{"text": "Wall "}, {"blank": "{thickness*1000}"}, {"text": " mm "},
                             {"blank": "{material}", "name": "material"}]
    assert got["text"] == "Wall {thickness*1000} mm {material}"


def test_a_sample_line_is_filled_with_the_engines_number_format_and_expressions():
    got = _sample("Wall {thickness*1000} mm, {quantity} {unit}, {material}",
                  {"keys": {"thickness": 0.2, "material": "Concrete"}, "unit": "m2", "quantity": 12.34567})
    # the client used to print String(q): 12.34567 and 0.2*1000 = 200.00000000000003 left unevaluated
    assert got["text"] == "Wall 200 mm, 12.346 m2, Concrete"
    assert got["pieces"][1] == {"blank": "{thickness*1000}", "value": "200"}


def test_a_blank_the_line_has_no_value_for_stays_as_written():
    assert _sample("{fire_rating} door", {"keys": {}, "unit": "item", "quantity": 1})["text"] == "{fire_rating} door"


def test_values_read_as_a_run_writes_them_and_objects_and_empty_values_stay_blank():
    line = {"keys": {"is_external": True, "layers": {"a": 1}, "storey": "", "type_name": "Brick 240"}}
    got = _sample("{is_external} {layers} {storey} {type_name}", line)
    # a run writes yes/no (expr.fmt); the client used to print "true"
    assert got["text"] == "yes {layers} {storey} Brick 240"


def test_empty_braces_are_text_as_in_a_run():
    # the engine's blank needs at least one character (templates.BLANK); the client's regex took "{}"
    assert _sample("A {} b")["pieces"] == [{"text": "A {} b"}]


def test_the_text_the_engine_filled_in_a_preview_gives_every_blank_its_value():
    got = _sample("{src.width} x {material}", None, "0.3 x Steel")
    assert [p.get("value") for p in got["pieces"] if "blank" in p] == ["0.3", "Steel"]
    # an edited template no longer matches the filled text: values come from the line instead
    edited = _sample("Edited {material}", {"keys": {"material": "Oak"}}, "0.3 x Steel")
    assert edited["text"] == "Edited Oak"
    # a draft being typed keeps the values the engine filled for the saved template, blank by blank
    draft = _sample("{material}, {src.width} wide", None, "0.3 x Steel", "{src.width} x {material}")
    assert draft["text"] == "Steel, 0.3 wide"


def _regex_read_back(template, filled):
    """The read-back as it was before G-001: one lazy group per blank, run on Python's backtracking `re`. Kept
    here as the reference the linear scan must agree with (safe on the short texts below, never on user input)."""
    blanks, pattern, last = [], "", 0
    for match in templates.BLANK.finditer(template):
        pattern += re.escape(template[last:match.start()]) + r"([\s\S]*?)"
        blanks.append(match[0])
        last = match.end()
    pattern += re.escape(template[last:])
    hit = re.fullmatch(pattern, filled)
    if not hit:
        return None
    out = {}
    for index, blank in enumerate(blanks):
        out.setdefault(blank, hit[index + 1])
    return out


def _shipped_templates():
    docs = [*presets.rule_sets().values()]
    docs += [{"codeList": e["codeList"], "map": e["map"]} for e in presets.classifications().values() if e["available"]]
    found = set()

    def walk(node):
        if isinstance(node, str) and templates.BLANK.search(node):
            found.add(node)
        elif isinstance(node, list):
            for item in node:
                walk(item)
        elif isinstance(node, dict):
            for item in node.values():
                walk(item)
    for doc in docs:
        walk(doc)
    return sorted(found)


def _fills(template):
    """Filled texts for a template: plain values, empty ones, values holding the template's own literal pieces
    (where a lazy group has to choose), and texts that no longer follow it."""
    blanks = templates.BLANK.findall(template)
    literals = [piece for piece in templates.BLANK.split(template)[::2] if piece] or [" "]

    def fill(values):
        values = iter(values)
        return templates.BLANK.sub(lambda m: next(values), template)
    texts = [fill(f"v{i}" for i in range(len(blanks))), fill("" for _ in blanks),
             fill(["0.3", "Party wall, load-bearing", "C30/37; 200 mm", " - "] * len(blanks)),
             fill(literals[i % len(literals)] * 2 for i in range(len(blanks)))]
    texts += ["x" + texts[0], texts[0] + "x", texts[0][: len(texts[0]) // 2], ""]
    return texts


@pytest.mark.parametrize("template", _shipped_templates(), ids=lambda template: template[:40])
def test_every_shipped_template_reads_back_as_before(template):
    for filled in _fills(template):
        assert templates._read_back(template, filled) == _regex_read_back(template, filled), (template, filled)


@settings(max_examples=400, deadline=None)
@given(st.lists(st.one_of(st.text("ab, ", max_size=3), st.sampled_from(["{x}", "{y}", "{z}"])), max_size=6),
       st.text("ab, ", max_size=12))
def test_any_template_reads_back_as_the_lazy_regex_did(parts, filled):
    template = "".join(parts)
    assert templates._read_back(template, filled) == _regex_read_back(template, filled)


@pytest.mark.parametrize("template, filled", [
    ("{f0} {f1} {f2} {f3} Z", "a " * 100),                         # 0.38 s on the backtracking read-back
    ("".join(f"{{f{i}}} " for i in range(10)) + "Z", "a " * 10_000),  # 10 blanks, 20,000 characters: hours before
    # both ends fit, only the last separator is missing: the scan finds the others once and stops
    (" ".join(f"{{f{i}}}" for i in range(9)) + "|{f9} Z", "a " * 9_999 + " Z"),
    ("{a}" + "x{b}" * 2_400 + "Z", "x" * 20_000),                    # 2,401 blanks in under 10,000 characters
], ids=["4-blanks", "10-blanks", "10-blanks-last-separator-missing", "2401-blanks"])
def test_a_read_back_that_cannot_match_returns_at_once(template, filled):
    # the acceptance's 50 ms (G-001), measured 0.02-12 ms; the backtracking read-back took 0.2 s to hours. CPU time
    # per call, averaged over a batch, so neither a busy machine nor Windows' 15.6 ms CPU tick fails it (G-046, G-110)
    limit = 0.05 * time_factor()
    assert cpu_per_call(lambda: _sample(template, None, filled), limit) < limit
    assert all("value" not in piece for piece in _sample(template, None, filled)["pieces"])


def test_a_page_of_samples_is_capped():
    with pytest.raises(ValueError, match="At most 500"):
        rpc.call("item-text-sample", {"items": [{"template": "x"}] * 501}, None)


def test_a_rename_never_touches_a_string_literal_or_a_label():
    doc = {
        "params": {"x": {"type": "number", "value": 1}, "a": {"type": "number", "value": 2, "label": "Uses p.a"}},
        "rules": [{
            "id": "r", "label": "Wall p.a",
            "quantity": 'IF(name = "p.a", p.a, p.ab + p.a.b)',
            "description": 'Wall {p.a * 1000} mm {expr: CONCAT("p.a", p.a)} {"a"}',
            "unitParam": {"param": "a"}, "dependsOn": {"param": "a"},
        }],
    }
    out = rpc.call("rename-param", {"doc": doc, "from": "a", "to": "depth"}, None)
    rule = out["doc"]["rules"][0]
    assert rule["quantity"] == 'IF(name = "p.a", p.depth, p.ab + p.depth.b)'
    assert rule["description"] == 'Wall {p.depth * 1000} mm {expr: CONCAT("p.a", p.depth)} {"a"}'
    assert rule["label"] == "Wall p.a"
    assert rule["unitParam"] == {"param": "depth"} and rule["dependsOn"] == {"param": "depth"}
    assert list(out["doc"]["params"]) == ["x", "depth"]
    assert out["doc"]["params"]["depth"]["label"] == "Uses p.a"
    assert out["changes"] == 7


def test_a_rename_refuses_a_name_that_is_not_a_slot_name():
    with pytest.raises(ValueError, match="slot name"):
        rpc.call("rename-param", {"doc": {}, "from": "a", "to": "1bad"}, None)


def test_a_rename_onto_a_slot_the_rule_set_has_is_refused():
    """BUG-071: the two keys collapsed into one, the renamed slot was lost and its uses read the other slot."""
    doc = {"params": {"a": {"type": "number", "value": 1}, "b": {"type": "number", "value": 2}},
           "rules": [{"id": "r", "quantity": "p.a + p.b"}]}
    with pytest.raises(ValueError, match="'b' is already used"):
        rpc.call("rename-param", {"doc": doc, "from": "a", "to": "b"}, None)
    assert rpc.call("rename-param", {"doc": doc, "from": "a", "to": "a"}, None) == {"doc": doc, "changes": 2}


def test_a_rename_onto_a_slot_of_a_rule_set_it_extends_is_refused():
    """BUG-128: a rule set that patches another has the slots of its whole chain; renaming one of its own onto
    one of the parent's (or the grandparent's) made it that slot, and its uses read the parent's question."""
    grandparent = {"id": "base", "params": {"depth": {"type": "number", "value": 1}}}
    parent = {"id": "firm", "extends": "base", "params": {"width": {"type": "number", "value": 2}}}
    doc = {"id": "project", "extends": "firm", "params": {"own": {"type": "number", "value": 3}},
           "items": [{"id": "r", "quantity": {"kind": "formula", "expr": "p.own * p.width"}}]}
    library = [parent, grandparent]
    for taken in ("width", "depth"):
        with pytest.raises(ValueError, match=f"'{taken}' is already used in a rule set this one extends"):
            rpc.call("rename-param", {"doc": doc, "from": "own", "to": taken, "library": library}, None)
    renamed = rpc.call("rename-param", {"doc": doc, "from": "own", "to": "mine", "library": library}, None)
    assert renamed["changes"] == 2 and "mine" in renamed["doc"]["params"]
    # a shipped rule set it extends is read too, and a chain that loops ends
    shipped = {"id": "p", "extends": "as-modelled", "params": {"own": {"type": "number", "value": 3}}}
    with pytest.raises(ValueError, match="'lines_by_storey' is already used"):
        rpc.call("rename-param", {"doc": shipped, "from": "own", "to": "lines_by_storey"}, None)
    loop = [{"id": "a", "extends": "b", "params": {}}, {"id": "b", "extends": "a", "params": {}}]
    assert rpc.call("rename-param", {"doc": {"id": "c", "extends": "a", "params": {"own": {}}}, "from": "own", "to": "x",
                                     "library": loop}, None)["changes"] == 1


def test_several_expressions_are_checked_in_one_call():
    """QA BUG-030: the API has the manual lines of one save read by the engine's parser, each with its problem."""
    from ifc_boq import rpc
    got = rpc.call("expr-check", {"context": "line", "exprs": ["2 * 3", "1 +* 2", 'LINE("a") * 0.1']}, None)
    assert got["ok"] is False and got["results"][0] is None and got["results"][2] is None
    assert got["results"][1] == "Unexpected '*' at 3 in '1 +* 2'" and got["problems"] == [got["results"][1]]
    assert rpc.call("expr-check", {"context": "line", "exprs": []}, None) == {"ok": True, "problems": [], "results": []}
