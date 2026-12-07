"""Review D-37: manual lines whose formula reads other lines, `LINE("key")` and `LINES("rule id"[, "unit"])`.

The engine evaluates them (rule 4) after the model's lines and their edits, in dependency order among the manual
lines; a cycle or a missing line flags the line and says why, never a silent zero (rule 5)."""
import pytest
from test_duplex import run as duplex_run

from ifc_boq import presets
from ifc_boq.expr import Expr, syntax_problem
from ifc_boq.pipeline import get_boq


def run(parsed, manual=(), decisions=()):
    rs, lib = presets.load_rule_set("as-modelled")
    return get_boq(parsed, rs, [presets.load_classification("acme-cost-codes")], [presets.load_dictionary("global-seed")],
                   presets.resolution(), list(decisions), lib, manual_items=list(manual))


def edit(key, **answer):
    return {"scope": "project", "questionId": f"override:{key}", "answer": answer}


def manual(id_, formula, unit="m2", **more):
    return {"id": id_, "kind": "other", "description": f"Manual {id_}", "unit": unit, "formula": formula, **more}


def line(result, key):
    return next(l for l in result["lines"] if l["key"] == key)


def a_wall(result):
    return next(l for l in result["lines"] if l["ruleId"] == "walls" and l["quantity"])


def test_the_functions_are_known_to_the_syntax_check_and_null_elsewhere():
    assert syntax_problem('LINE("x") * 0.1') is None
    assert syntax_problem('lines("walls", "m2")') is None
    assert Expr().evaluate('LINE("x")', {}) is None


def test_ten_percent_of_a_line_follows_the_line_and_its_edit(duplex_parsed):
    wall = a_wall(duplex_run(duplex_parsed))
    extra = manual("extra", f'line("{wall["key"]}") * 0.1')
    result = run(duplex_parsed, [extra])
    got = line(result, "extra")
    assert got["quantity"] == pytest.approx(wall["quantity"] * 0.1, abs=1e-6)
    assert got["source"] == "manual"
    assert f'line("{wall["key"]}")⟨' in got["trace"]["formula"]
    edited = run(duplex_parsed, [extra], [edit(wall["key"], quantity=100, reason="Site survey")])
    assert line(edited, "extra")["quantity"] == pytest.approx(10, abs=1e-6)
    excluded = run(duplex_parsed, [extra], [edit(wall["key"], excluded=True, reason="Not ours")])
    assert line(excluded, "extra")["quantity"] == 0


def test_lines_sums_a_rule_and_refuses_mixed_units(duplex_parsed):
    base = duplex_run(duplex_parsed)
    walls = [l for l in base["lines"] if l["ruleId"] == "walls"]
    units = {l["unit"] for l in walls}
    unit = sorted(units)[0]
    want = sum(l["quantity"] or 0 for l in walls if l["unit"] == unit)
    result = run(duplex_parsed, [manual("sum", f'LINES("walls", "{unit}")', unit=unit)])
    assert line(result, "sum")["quantity"] == pytest.approx(want, abs=1e-6)
    if len(units) > 1:
        mixed = line(run(duplex_parsed, [manual("mixed", 'LINES("walls")')]), "mixed")
        assert mixed["quantity"] is None and mixed["source"] == "flagged"
        assert any("units" in n for n in mixed["notes"])
    none = line(run(duplex_parsed, [manual("none", 'LINES("no-such-rule")')]), "none")
    assert none["quantity"] is None and any("no-such-rule" in n for n in none["notes"])


def test_manual_lines_chain_in_dependency_order_and_cycles_are_refused(duplex_parsed):
    wall = a_wall(duplex_run(duplex_parsed))
    chained = [manual("b", 'line("a") * 2'), manual("a", f'line("{wall["key"]}") + 1')]
    result = run(duplex_parsed, chained)
    assert line(result, "a")["quantity"] == pytest.approx(wall["quantity"] + 1, abs=1e-6)
    assert line(result, "b")["quantity"] == pytest.approx((wall["quantity"] + 1) * 2, abs=1e-6)
    cycle = run(duplex_parsed, [manual("x", 'line("y") + 1'), manual("y", 'line("x") + 1'), manual("z", "5")])
    for key in ("x", "y"):
        flagged = line(cycle, key)
        assert flagged["quantity"] is None and flagged["source"] == "flagged"
        assert any("circular" in n for n in flagged["notes"])
    assert line(cycle, "z")["quantity"] == 5


def test_an_edited_manual_line_feeds_the_lines_that_read_it(duplex_parsed):
    result = run(duplex_parsed, [manual("a", "10"), manual("b", 'line("a") / 2')],
                 [edit("a", quantity=40, reason="Measured on site")])
    assert line(result, "b")["quantity"] == pytest.approx(20)


def test_a_missing_line_flags_and_says_which(duplex_parsed):
    got = line(run(duplex_parsed, [manual("gone", 'line("not-a-line") * 2')]), "gone")
    assert got["quantity"] is None and got["source"] == "flagged"
    assert any("not-a-line" in n for n in got["notes"])


def test_a_formula_that_cannot_be_read_flags_its_line_and_the_run_completes(duplex_parsed):
    """QA BUG-030: a manual line stored with `1 +* 2` made every run fail with the parser's text; it is a flagged
    line with a note now, as a cycle is (rule 5), and the other lines are unchanged."""
    base = duplex_run(duplex_parsed)
    result = run(duplex_parsed, [manual("bad", "1 +* 2"), manual("unknown", "NOPE(2)"), manual("fine", "2 * 3")])
    for key in ("bad", "unknown"):
        got = line(result, key)
        assert got["quantity"] is None and got["source"] == "flagged", got
        assert any("formula can't be read" in n for n in got["notes"]), got["notes"]
    assert "1 +* 2" in line(result, "bad")["trace"]["formula"]
    assert line(result, "fine")["quantity"] == 6
    assert len(result["lines"]) == len(base["lines"]) + 3


def test_a_formula_that_ends_too_early_says_so():
    """QA BUG-024 (SHEET-5): the check said "Unexpected None at 8"."""
    assert syntax_problem("length >") == "The expression ends too early, at 8 in 'length >'"
    assert syntax_problem("(1") == "Expected ) at 2, got the end of the expression in '(1'"
