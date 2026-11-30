"""
line_import.py - "Import lines" (review D-37): a block of lines from a CSV or Excel sheet becomes manual lines,
outside the edits round trip (F12), with a column-mapping step like the code-list import:

  read(file name, bytes, number format)  -> sheets of text rows and a guess of the description / unit / quantity /
                                            code columns; number cells written in the firm's format, so text and
                                            number cells are read alike
  build(rows, header row, mapping, ...)  -> { input: ManualItemInput, row }[] and the problems per row; nothing is stored here,
                                            the app applies them through `applyLineEdits` (all or nothing)

A quantity is read with the firm's number format (A-30); a row whose quantity or unit can't be read is reported,
never imported as 0 (rule 5); an empty quantity imports as a line to confirm. Ids come from the row's content
(and a counter for repeats), so importing the same file twice yields the same ids.
"""
from __future__ import annotations

import json
import re
from hashlib import sha256
from typing import Any

from .. import codelist_import
from ..units import UNITS
from .boq_import import parse_number

MAX_LINES = 20_000          # the batch endpoint's limit
KINDS = ("other", "preliminary", "provisional_sum", "lump_sum", "daywork")

HEADER_GUESS = {
    "quantity": r"^(qty|quantity|quantities|qnt|menge|količina|kolicina|kol\.?|quantité|cantidad)$|qty|quantit",
    "unit": r"^(unit|units|uom|u\.?m\.?|einheit|me|jedinica( mere)?|j\.?m\.?|unité|unidad)$|unit",
    "code": r"^(code|ref(erence)?|item|item no\.?|no\.?|nr\.?|pos(ition)?|oz|šifra|sifra|poz\.?|pozicija)$|code|ref",
    "description": r"^(description|desc|text|beschreibung|opis|kurztext|désignation|descripción)$|descr|opis|text",
}

# Spellings seen in BoQ sheets for the registry's units (the registry's own symbols always pass).
UNIT_ALIASES = {
    "m²": "m2", "sqm": "m2", "sq m": "m2", "m^2": "m2", "m³": "m3", "cum": "m3", "cu m": "m3", "m^3": "m3",
    "lm": "m", "rm": "m", "no": "nr", "no.": "nr", "nr.": "nr", "pcs": "nr", "pc": "nr", "ea": "nr", "each": "nr",
    "kom": "nr", "kom.": "nr", "stk": "nr", "st": "nr", "stück": "nr", "ls": "item", "lump": "item",
    "lump sum": "item", "psch": "item", "pauš.": "item", "paušal": "item", "hr": "h", "hrs": "h", "std": "h",
    "kg.": "kg", "ton": "t", "tonne": "t", "mm²": "mm2", "cm²": "cm2", "ft²": "ft2", "ft³": "ft3",
}


def unit_of(text: str) -> str | None:
    """The registry unit a sheet's unit cell means, or None."""
    s = text.strip()
    if s in UNITS:
        return s
    low = s.lower()
    if low in UNITS:
        return low
    return UNIT_ALIASES.get(low)


def _render(v: object, number_format: dict[str, Any] | None) -> str:
    """A number cell in the firm's format (no thousands mark), so `parse_number` reads it as it reads typed text."""
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        return codelist_import._text(v)
    text = codelist_import._text(v)
    if isinstance(v, float) and not v.is_integer():
        text = repr(v)
    dec = (number_format or {}).get("decimal")
    return text.replace(".", ",") if dec == "," else text


def read(file_name: str, data: bytes, number_format: dict[str, Any] | None = None) -> dict[str, Any]:
    """{ sheets: [ { name, rows, guess } ] }; the guess names description, unit, quantity and code columns."""
    table = codelist_import.read_table(file_name, data, lambda v: _render(v, number_format))
    for sheet in table["sheets"]:
        sheet["guess"] = guess(sheet["rows"])
    return table


def guess(rows: list[list[str]]) -> dict[str, Any]:
    """Header row (0-based) and the columns for description, unit, quantity and code."""
    header = 0
    for i, r in enumerate(rows[:30]):
        filled = [c for c in r if c]
        if len(filled) >= 2 and sum(1 for c in filled if not re.fullmatch(r"[\d.,\s-]+", c)) >= 2:
            header = i
            break
    head = [c.lower().strip() for c in rows[header]] if rows else []
    out: dict[str, Any] = {"headerRow": header}
    taken: set[int] = set()
    for key in ("quantity", "unit", "code", "description"):
        for i, h in enumerate(head):
            if i not in taken and h and re.search(HEADER_GUESS[key], h):
                out[key] = i
                taken.add(i)
                break
    body = rows[header + 1:]
    if "unit" not in out and body:          # the column whose values are mostly units
        def unitish(i: int) -> float:
            vals = [r[i] for r in body[:200] if i < len(r) and r[i]]
            return sum(1 for v in vals if unit_of(v)) / max(len(vals), 1)
        best = max((i for i in range(len(head)) if i not in taken), key=unitish, default=None)
        if best is not None and unitish(best) > 0.5:
            out["unit"] = best
            taken.add(best)
    if "description" not in out and body:  # the longest text column
        lens = {i: sum(len(r[i]) for r in body[:200] if i < len(r)) for i in range(len(head)) if i not in taken}
        if lens:
            out["description"] = max(lens, key=lambda i: lens[i])
    return out


def build(rows: list[list[str]], header_row: int, mapping: dict[str, int | None], number_format: dict[str, Any] | None = None,
          system: str | None = None, kind: str = "other", default_unit: str | None = None) -> dict[str, Any]:
    """mapping: { description, unit?, quantity?, code? } as column indexes. `system`: the classification the code
    column belongs to (the BoQ's grouping one). Rows without a description, or without both unit and quantity, are
    blanks or section headings and are skipped (counted); a row whose quantity or unit can't be read is a problem,
    not a line."""
    if mapping.get("description") is None:
        raise ValueError("Choose the description column")
    if kind not in KINDS:
        raise ValueError(f"Unknown kind {kind!r}")
    if default_unit is not None and default_unit not in UNITS:
        raise ValueError(f"Unknown unit {default_unit!r}")
    def col(r: list[str], k: str) -> str:
        i = mapping.get(k)
        return str(r[i]).strip() if i is not None and i < len(r) else ""
    items: list[dict[str, Any]] = []
    problems: list[dict[str, Any]] = []
    ids: dict[str, int] = {}
    to_confirm = 0
    skipped = 0
    for n, r in enumerate(rows[header_row + 1:], start=header_row + 2):
        desc = col(r, "description")
        if not desc:
            skipped += 1 if any(str(c).strip() for c in r) else 0
            continue
        unit_text, qty_text = col(r, "unit"), col(r, "quantity")
        if not unit_text and not qty_text:   # a heading ("SECTION 2 - SITE"): no unit, no quantity
            skipped += 1
            continue
        unit = unit_of(unit_text) if unit_text else default_unit
        if unit is None:
            problems.append({"row": n, "message": f"\"{unit_text}\" is not a unit boqlet knows" if unit_text
                             else "The row has no unit; choose a unit for rows without one"})
            continue
        q, why = parse_number(qty_text, number_format)
        if why:
            problems.append({"row": n, "message": why})
            continue
        if q is not None and q < 0:
            problems.append({"row": n, "message": f"The quantity {qty_text} is negative"})
            continue
        code = col(r, "code")
        base = "import-" + sha256(json.dumps([desc, unit, q, code], ensure_ascii=False).encode("utf-8")).hexdigest()[:12]
        ids[base] = ids.get(base, 0) + 1
        to_confirm += q is None
        item: dict[str, Any] = {"id": base if ids[base] == 1 else f"{base}-{ids[base]}", "kind": kind, "description": desc[:2000],
                "unit": unit, **({"quantity": q} if q is not None else {})}
        items.append({"input": {"item": item, **({"codes": {system: code}} if system and code else {})}, "row": n})
        if len(items) > MAX_LINES:
            raise ValueError(f"At most {MAX_LINES:,} lines can be imported at once")
    return {"items": items, "problems": problems,
            "stats": {"lines": len(items), "toConfirm": to_confirm,
                      "skipped": skipped, "problems": len(problems)}}
