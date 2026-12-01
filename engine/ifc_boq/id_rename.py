"""Rename an id with its references across preset documents (review D-35b, FM-41), parsed as the engine reads them.

Two kinds of id:

* ``rule``: a rule set's item, calculated (derived) or manual item. Its references in a rule set (or a patch of
  it): the entry's own ``id``, derived rules' ``from``, a patch's ``remove``, and the first argument of
  ``LINES("id")`` and ``LINE("id | ...")`` in formulas. A classification map's references (``ruleId``,
  ``rule_id = "id"``, a ``rule_id`` lookup table) are found and reported, so a caller can list them.
* ``term``: a dictionary term. Its references: the term's ``id``, other terms' ``broader``, entries' ``term``;
  in rule sets, selectors on a term field (``material``, ``materials``, ``element_type``, ``space_type``) with
  ``eq``/``neq``/``in``/``not_in``/``under``, ``UNDER(x, "id")`` and ``material = "id"`` in expressions and in
  the blanks of line texts; in classification maps the same in ``where``/``expect`` and lookup tables on a term field.

Expressions are tokenised as the engine tokenises them (``expr.tokenize``) and only a string literal that is a whole
argument or a whole side of a comparison is rewritten, so prose, labels and other literals are never touched
(like the slot rename of review B-13, ``templates.rename_param``). Nothing is saved here.
"""
from __future__ import annotations

import json
import re
from collections.abc import Callable
from typing import Any

from .expr import ExprError, compile_expr, tokenize, unescape
from .templates import BLANK

ID = re.compile(r"[A-Za-z0-9_][A-Za-z0-9_.:\-]{0,99}")
TERM_FIELDS = {"material", "materials", "element_type", "space_type"}
TERM_OPS = {"eq", "neq", "under", "in", "not_in"}
SCOPES = {"src", "keys"}
# Prose a person wrote: never read as an expression.
PROSE = {"label", "labels", "name", "notes", "note", "question", "help", "example", "intro", "title", "variables",
         "aliases", "basedOn", "author", "chain", "chainLabel", "optionLabels", "inputRequirements"}
RULE_LISTS = ("items", "derived", "manual")
KINDS = {"rules", "classifications", "dictionaries"}


def _literal(text: str) -> str:
    return '"' + text.replace("\\", "\\\\").replace('"', '\\"') + '"'


def _field_name(token: tuple[Any, ...] | None) -> str | None:
    """The field an identifier token names (`material`, `src.material`, `layers.material` -> material)."""
    if not token or token[0] != "id":
        return None
    return str(token[1]).split(".")[-1]


def _rename_expression(source: str, matches: Callable[[str, str | None, int, str | None], str | None]) -> tuple[str, int]:
    """Rewrite string literals of one expression. `matches(text, call, arg, field)` gets each literal that is a whole
    call argument (`call` upper-case, `arg` its index) or a whole side of `=`/`!=` (`field` the other side's field
    name) and returns the new text, or None to leave it. Unchanged when the text does not parse as an expression."""
    try:
        compile_expr(source)
        tokens = tokenize(source)
    except (ExprError, ValueError, RecursionError):
        return source, 0
    out: list[str] = []
    last, changes = 0, 0
    stack: list[list[Any]] = []            # [call name or None, argument index]
    for i, (kind, value, start, end) in enumerate(tokens):
        prev = tokens[i - 1] if i > 0 else None
        nxt = tokens[i + 1] if i + 1 < len(tokens) else None
        if kind == "op" and value in ("(", "["):
            name = str(prev[1]).upper() if value == "(" and prev and prev[0] == "id" else None
            stack.append([name, 0])
            continue
        if kind == "op" and value in (")", "]"):
            if stack:
                stack.pop()
            continue
        if kind == "op" and value == "," and stack:
            stack[-1][1] += 1
            continue
        if kind != "str":
            continue
        text = unescape(value[1:-1])
        call, arg, field = None, -1, None
        whole_arg = (prev is not None and prev[0] == "op" and prev[1] in ("(", ",")
                     and nxt is not None and nxt[0] == "op" and nxt[1] in (")", ","))
        if whole_arg and stack and stack[-1][0]:
            call, arg = stack[-1][0], stack[-1][1]
        if prev is not None and prev[:2] in (("op", "="), ("op", "!=")):
            field = _field_name(tokens[i - 2] if i >= 2 else None)
        elif nxt is not None and nxt[:2] in (("op", "="), ("op", "!=")):
            after = tokens[i + 2] if i + 2 < len(tokens) else None
            beyond = tokens[i + 3] if i + 3 < len(tokens) else None
            if not (beyond and beyond[:2] == ("op", "(")):       # `"x" = f(...)` compares with a call, not a field
                field = _field_name(after)
        renamed = matches(text, call, arg, field) if (call or field) else None
        if renamed is not None and renamed != text:
            out.append(source[last:start] + _literal(renamed))
            last = end
            changes += 1
    out.append(source[last:])
    return "".join(out), changes


def _rename_text(text: str, matches: Callable[[str, str | None, int, str | None], str | None]) -> tuple[str, int]:
    """A string of a document: an expression as a whole, else a template's blanks (`{...}`, `{expr: ...}`)."""
    renamed, changes = _rename_expression(text, matches)
    if changes or "{" not in text:
        return renamed, changes
    total = 0

    def blank(match: re.Match[str]) -> str:
        nonlocal total
        inner = match[1]
        body = inner.strip().removeprefix("expr:").strip()
        new, count = _rename_expression(body, matches)
        if not count:
            return match[0]
        total += count
        at = inner.rindex(body)
        return "{" + inner[:at] + new + inner[at + len(body):] + "}"

    return BLANK.sub(blank, text), total


class _Renamer:
    def __init__(self, what: str, old: str, new: str):
        self.what, self.old, self.new = what, old, new
        self.changes: list[str] = []

    # ------------------------------------------------------------------ literals in expressions
    def literal(self, text: str, call: str | None, arg: int, field: str | None) -> str | None:
        if self.what == "rule":
            if call == "LINES" and arg == 0 and text == self.old:
                return self.new
            if call == "LINE" and arg == 0 and (text == self.old or text.startswith(self.old + " | ")):
                return self.new + text[len(self.old):]
            if field == "rule_id" and text == self.old:
                return self.new
            return None
        if call == "UNDER" and arg == 1 and text == self.old:
            return self.new
        if field in TERM_FIELDS and text == self.old:
            return self.new
        return None

    def text(self, value: str, where: str) -> str:
        out, count = _rename_text(value, self.literal)
        if count:
            self.changes.append(where)
        return out

    # ------------------------------------------------------------------ a generic walk
    def walk(self, node: Any, where: str, key: str | None = None) -> Any:
        if isinstance(node, str):
            return node if key in PROSE else self.text(node, where)
        if isinstance(node, list):
            return [self.walk(x, f"{where}/{self._key(x, n)}", key) for n, x in enumerate(node)]
        if not isinstance(node, dict):
            return node
        node = self.special(node, where)
        return {k: (v if k in PROSE else self.walk(v, f"{where}/{k}", k)) for k, v in node.items()}

    @staticmethod
    def _key(x: Any, n: int) -> str:
        return str(x["id"]) if isinstance(x, dict) and isinstance(x.get("id"), str) else str(n)

    def special(self, node: dict[str, Any], where: str) -> dict[str, Any]:
        """Structured references in one object: selectors, map matches, lookup tables."""
        out = dict(node)
        if self.what == "term":
            field = out.get("field")
            if isinstance(field, str) and field.split(".")[-1] in TERM_FIELDS and out.get("op") in TERM_OPS and "value" in out:
                value = out["value"]
                if value == self.old:
                    out["value"] = self.new
                    self.changes.append(f"{where}/value")
                elif isinstance(value, list) and self.old in value:
                    out["value"] = [self.new if v == self.old else v for v in value]
                    self.changes.append(f"{where}/value")
            lookup = out.get("lookup")
            if isinstance(lookup, str) and lookup.split(".")[-1] in TERM_FIELDS:
                self._table(out, where)
        else:
            if "ruleId" in out:
                rid = out["ruleId"]
                if rid == self.old:
                    out["ruleId"] = self.new
                    self.changes.append(f"{where}/ruleId")
                elif isinstance(rid, list) and self.old in rid:
                    out["ruleId"] = [self.new if v == self.old else v for v in rid]
                    self.changes.append(f"{where}/ruleId")
            if out.get("lookup") == "rule_id":
                self._table(out, where)
        return out

    def _table(self, out: dict[str, Any], where: str) -> None:
        table = out.get("table")
        if isinstance(table, dict) and self.old in table:
            out["table"] = {self.new if k == self.old else k: v for k, v in table.items()}
            self.changes.append(f"{where}/table")

    # ------------------------------------------------------------------ per kind
    def rules(self, doc: dict[str, Any]) -> dict[str, Any]:
        out = dict(doc)
        if self.what == "rule":
            for name in RULE_LISTS:
                if isinstance(out.get(name), list):
                    out[name] = [self._rule_entry(name, x) for x in out[name]]
            if isinstance(out.get("remove"), list) and self.old in out["remove"]:
                out["remove"] = [self.new if x == self.old else x for x in out["remove"]]
                self.changes.append("remove")
        return {k: (v if k in PROSE or k in ("id", "name", "extends", "remove") else self.walk(v, k, k)) for k, v in out.items()}

    def _rule_entry(self, name: str, entry: Any) -> Any:
        if not isinstance(entry, dict):
            return entry
        entry = dict(entry)
        if entry.get("id") == self.old:
            entry["id"] = self.new
            self.changes.append(f"{name}/{self.new}/id")
        if name == "derived" and isinstance(entry.get("from"), list) and self.old in entry["from"]:
            entry["from"] = [self.new if x == self.old else x for x in entry["from"]]
            self.changes.append(f"derived/{entry.get('id')}/from")
        return entry

    def dictionary(self, doc: dict[str, Any]) -> dict[str, Any]:
        out = dict(doc)
        if self.what != "term":
            return out
        terms = []
        for term in out.get("terms") or []:
            if isinstance(term, dict):
                term = dict(term)
                if term.get("id") == self.old:
                    term["id"] = self.new
                    self.changes.append(f"terms/{self.new}/id")
                if term.get("broader") == self.old:
                    term["broader"] = self.new
                    self.changes.append(f"terms/{term.get('id')}/broader")
            terms.append(term)
        if "terms" in out:
            out["terms"] = terms
        entries = []
        for entry in out.get("entries") or []:
            if isinstance(entry, dict) and entry.get("term") == self.old:
                entry = {**entry, "term": self.new}
                self.changes.append(f"entries/{entry.get('id')}/term")
            entries.append(entry)
        if "entries" in out:
            out["entries"] = entries
        return out

    def classification(self, doc: dict[str, Any]) -> dict[str, Any]:
        out = dict(doc)
        if isinstance(out.get("map"), dict):
            out["map"] = self.walk(out["map"], "map", "map")
        return out


def _defines(kind: str, what: str, doc: dict[str, Any], ident: str) -> bool:
    if kind == "rules" and what == "rule":
        return any(isinstance(x, dict) and x.get("id") == ident for name in RULE_LISTS for x in doc.get(name) or [])
    if kind == "dictionaries" and what == "term":
        return any(isinstance(x, dict) and x.get("id") == ident for x in doc.get("terms") or [])
    return False


def rename(what: object, old: object, new: object, docs: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Each document (`{key, kind, doc}`) with the id renamed: `{key, doc, changes, clash}`. The first document is the
    one that defines the id: it must define `old` and not `new` yet. Another document that already defines `new`
    is a `clash` (its references are renamed in the returned copy, for the caller to leave unwritten)."""
    if what not in ("rule", "term"):
        raise ValueError("Rename a rule (an item, calculated or manual item) or a term")
    if not isinstance(old, str) or not old or len(old) > 200:
        raise ValueError("Name the id to rename")
    if not isinstance(new, str) or not ID.fullmatch(new):
        raise ValueError("A new id is letters, digits, '_', '-', '.' or ':', at most 100 characters, starting with "
                         "a letter, digit or '_'")
    if new == old:
        raise ValueError("The new id is the same as the old one")
    if not docs:
        raise ValueError("No document to rename in")
    results = []
    for n, item in enumerate(docs):
        kind, doc = item.get("kind"), item.get("doc")
        if kind not in KINDS or not isinstance(doc, dict):
            raise ValueError("Each document is a rule set, a classification or a dictionary")
        if n == 0:
            if not _defines(kind, what, doc, old):
                raise ValueError(f"This {'rule set' if what == 'rule' else 'dictionary'} has no "
                                 f"{'item' if what == 'rule' else 'term'} with the id '{old}'")
            if _defines(kind, what, doc, new):
                raise ValueError(f"The id '{new}' is already used here")
        renamer = _Renamer(what, old, new)
        copy = json.loads(json.dumps(doc))
        if kind == "rules":
            out = renamer.rules(copy)
        elif kind == "dictionaries":
            out = renamer.dictionary(copy)
        else:
            out = renamer.classification(copy)
        results.append({"key": item.get("key"), "doc": out, "changes": renamer.changes,
                        "clash": n > 0 and _defines(kind, what, doc, new)})
    return results
