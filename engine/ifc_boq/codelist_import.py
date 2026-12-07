"""
codelist_import.py - turn a spreadsheet of codes (CSV, TSV, Excel) into CodeList codes.

Two steps, so a user can map columns while seeing the file:
  read_table(file name, bytes)  -> sheets of text rows, with a guess of header row, columns, separator
  build_codes(rows, mapping)    -> codes with parents and levels, plus problems found

The hierarchy comes from one of:
  separator  parents derived from the code ("B.01" is under "B"; "EF_25_10" under "EF_25")
  parent     a parent-code column
  level      a level column (1, 2, 3...): each code's parent is the nearest code above it one level up
  flat       no hierarchy
Used by the dev API (POST /api/codelists/read, /build) and scripts/import_codelist.py.
"""
from __future__ import annotations

import csv
import io
import re
from collections import Counter
from collections.abc import Callable
from typing import Any, cast

from .units import unit_of

MAX_ROWS = 100_000
MAX_COLS = 80

HEADER_GUESS = {
    "code": r"^(code|codes|nr\.?|no\.?|number|ref(erence)?|pos(ition)?|item|šifra|sifra|oznaka|kennung|ordnungszahl|oz)$|code",
    "title": r"^(title|name|naziv|bezeichnung|titel|kurztext|item name)$|title|name|naziv",
    "parent": r"parent|nadređen|nadreden|übergeordnet",
    "description": (r"^(description|desc|opis|beschreibung|langtext|notes?|text|long ?text|specification|spec|tekst)$"
                    r"|descr|item ?text|tekst stavke|opis stavke"),
    "level": r"^(level|lvl|razina|nivo|ebene|depth)$",
    "unit": r"^(unit|units|uom|u\.?m\.?|einheit|me|jedinica( mere)?|j\.?m\.?|unité|unidad)$",
}
TITLE_FROM_TEXT = 120      # a title taken from an item text (one column for both): its first line, this long at most


# ---------------------------------------------------------------------------- reading
def _text(v: Any) -> str:
    if v is None:
        return ""
    if isinstance(v, float) and v.is_integer():
        v = int(v)
    return str(v).strip()


def _trim(rows: list[list[str]]) -> list[list[str]]:
    rows = [r[:MAX_COLS] for r in rows[:MAX_ROWS]]
    while rows and not any(rows[-1]):
        rows.pop()
    width = max((max((i + 1 for i, c in enumerate(r) if c), default=0) for r in rows), default=0)
    return [r[:width] + [""] * (width - len(r[:width])) for r in rows]


def _read_csv(data: bytes) -> list[list[str]]:
    for enc in ("utf-8-sig", "cp1250", "cp1252", "latin-1"):
        try:
            text = data.decode(enc)
            break
        except UnicodeDecodeError:
            continue
    sample = text[:20000]
    try:
        dialect = csv.Sniffer().sniff(sample, delimiters=",;\t|")
        delim = dialect.delimiter
    except csv.Error:
        delim = max(",;\t|", key=sample.count)
    return [[c.strip() for c in row] for row in csv.reader(io.StringIO(text), delimiter=delim)]


def _read_xlsx(data: bytes, cell: Callable[[Any], str] = _text) -> list[tuple[str, list[list[str]]]]:
    from .sheets.xlsx_guard import open_workbook, uncached_formulas
    wb = open_workbook(data)
    if blank := uncached_formulas(wb, limit=10):
        wb.close()
        cells = ", ".join(f"{sheet}!{column}{row}" for sheet, row, column in blank)
        raise ValueError(f"Some cells hold a formula with no saved value, so they would read as empty: {cells}. "
                         "Type the values, or open and save the file in Excel.")
    out = []
    for ws in wb.worksheets:
        rows = []
        for r in ws.iter_rows(values_only=True):
            rows.append([cell(v) for v in r])
            if len(rows) >= MAX_ROWS:
                break
        out.append((ws.title, rows))
    wb.close()
    return out


def read_table(file_name: str, data: bytes, cell: Callable[[Any], str] = _text) -> dict[str, Any]:
    """{ sheets: [ { name, rows, guess } ] }. Raises ValueError for unsupported files. `cell` writes an Excel cell's
    value as text (the line import writes number cells in the firm's format, review D-37)."""
    name = file_name.lower()
    if name.endswith(".xlsm"):
        from .sheets.xlsx_guard import MACROS
        raise ValueError(MACROS)
    if name.endswith(".xlsx"):
        raw = _read_xlsx(data, cell)
    elif name.endswith((".csv", ".tsv", ".txt")):
        raw = [(file_name, _read_csv(data))]
    elif name.endswith(".xls"):
        raise ValueError("Old .xls files are not supported; save the sheet as .xlsx or .csv.")
    else:
        raise ValueError("Use a .csv, .tsv, .txt or .xlsx file.")
    sheets = []
    for sheet_name, rows in raw:
        rows = _trim(rows)
        if rows:
            sheets.append({"name": sheet_name, "rows": rows, "guess": guess(rows)})
    if not sheets:
        raise ValueError("The file has no rows.")
    return {"sheets": sheets}


# ---------------------------------------------------------------------------- guessing
def guess(rows: list[list[str]]) -> dict[str, Any]:
    """Header row (0-based), columns for code / title / parent / description / level, and a separator."""
    header = 0
    for i, r in enumerate(rows[:30]):
        filled = [c for c in r if c]
        if len(filled) >= 2 and sum(1 for c in filled if not re.fullmatch(r"[\d.,\s-]+", c)) >= 2:
            header = i
            break
    head = [c.lower() for c in rows[header]] if rows else []
    out: dict[str, Any] = {"headerRow": header}
    taken: set[int] = set()
    for key in ("parent", "level", "code", "description", "title", "unit"):   # "Parent code" is a parent, not a code
        for i, h in enumerate(head):
            if i not in taken and h and re.search(HEADER_GUESS[key], h):
                out[key] = i
                taken.add(i)
                break
    body = rows[header + 1:]
    if "code" not in out and body:          # the column whose values look most like codes
        def codeish(i: int) -> float:
            vals = [r[i] for r in body[:200] if i < len(r) and r[i]]
            return sum(1 for v in vals if len(v) <= 20 and re.search(r"\d", v)) / max(len(vals), 1)
        best = max(range(len(head)), key=codeish, default=None)
        if best is not None and codeish(best) > 0.5:
            out["code"] = best
            taken.add(best)
    if "title" not in out and "description" in out:   # a client's BoQ: one text column is title and item text (D-38)
        out["title"] = out["description"]
    if "title" not in out and body:         # the longest text column
        lens = {i: sum(len(r[i]) for r in body[:200] if i < len(r)) for i in range(len(head)) if i not in taken}
        if lens:
            out["title"] = max(lens, key=cast("Callable[[int], int]", lens.get))
    if "code" in out:
        out["separator"] = guess_separator([r[out["code"]] for r in body if out["code"] < len(r) and r[out["code"]]])
    return out


def guess_separator(codes: list[str]) -> str | None:
    """The separator that turns the most codes into children of other codes in the list."""
    known = set(codes)
    best, best_hits = None, 0
    for sep in (".", "_", "-", " ", "/"):
        hits = sum(1 for c in codes if sep in c and c.rsplit(sep, 1)[0] in known)
        if hits > best_hits:
            best, best_hits = sep, hits
    return best if best_hits >= max(1, len(codes) // 20) else None


# ---------------------------------------------------------------------------- building
def natural(code: str) -> list[tuple[int, int, str]]:
    """Codes in the sheet's and the Excel's order: digit runs compare as numbers, "2" before "10"."""
    return [(0, int(part), "") if part.isdigit() else (1, 0, part.lower()) for part in re.findall(r"\d+|\D+", code)]


def out_of_order(codes: list[dict[str, Any]]) -> str | None:
    """The first code the file lists after a sibling that sorts after it (review D-38), else None."""
    last: dict[str | None, str] = {}
    for c in codes:
        parent = c.get("parent")
        if parent in last and natural(c["code"]) < natural(last[parent]):
            return str(c["code"])
        last[parent] = c["code"]
    return None


def derive_hierarchy(codes: list[dict[str, Any]], separator: str | None) -> None:
    """Fill `parent` from the separator where missing, then `level` for every code (in place)."""
    known = {c["code"] for c in codes}
    if separator:
        for c in codes:
            if c.get("parent"):
                continue
            parts = c["code"].split(separator)
            while len(parts) > 1:
                parts = parts[:-1]
                if separator.join(parts) in known:
                    c["parent"] = separator.join(parts)
                    break
    by = {c["code"]: c for c in codes}
    for c in codes:
        lvl, cur, seen = 0, c, set()
        while cur.get("parent") in by and cur["code"] not in seen:
            seen.add(cur["code"])
            lvl += 1
            cur = by[cur["parent"]]
        c["level"] = lvl


def build_codes(rows: list[list[str]], header_row: int, mapping: dict[str, Any], hierarchy: str = "separator",
                separator: str | None = None) -> dict[str, Any]:
    """mapping: { code, title, parent?, description?, level?, unit?, extra?: [col], keepOther?: bool } as column
    indexes. `keepOther` (review D-35) keeps every column the mapping doesn't use, as each code's `extra` under its
    header. `unit` (review D-38) is read as a registry unit ("m²" is m2); one it doesn't know is a problem. When the
    title and the item text are one column (a client's BoQ), the title is the text's first line."""
    head = rows[header_row] if 0 <= header_row < len(rows) else []
    extra_cols = list(mapping.get("extra") or [])
    if mapping.get("keepOther"):
        used = {v for k, v in mapping.items() if k in ("code", "title", "parent", "description", "level", "unit") and v is not None}
        width = max((len(r) for r in rows[header_row:]), default=0)
        extra_cols = [i for i in range(width) if i not in used]
    col: Callable[[list[str], str], str] = lambda r, k: (r[mapping[k]].strip() if mapping.get(k) is not None and mapping[k] < len(r) else "")
    codes, seen, problems = [], set(), []
    skipped = dup = untitled = 0
    bad_units: list[str] = []
    title_is_text = mapping.get("title") is not None and mapping.get("title") == mapping.get("description")
    stack: list[tuple[int, str]] = []                # (level, code) for hierarchy = "level"
    for n, r in enumerate(rows[header_row + 1:], start=header_row + 2):
        code, title = col(r, "code"), col(r, "title")
        if not code:
            skipped += 1 if any(r) else 0
            continue
        if code in seen:
            dup += 1
            if dup <= 5:
                problems.append(f"row {n}: code {code} appears again; the first one is kept")
            continue
        seen.add(code)
        if not title:
            untitled += 1
        if title_is_text:
            first = title.splitlines()[0].strip() if title else ""
            title = first if len(first) <= TITLE_FROM_TEXT else first[:TITLE_FROM_TEXT - 1].rstrip() + "…"
        c: dict[str, Any] = {"code": code, "title": title}
        if col(r, "description"):
            c["description"] = col(r, "description")
        if unit_text := col(r, "unit"):
            if unit := unit_of(unit_text):
                c["unit"] = unit
            else:
                bad_units.append(f"code {code}: \"{unit_text}\" is not a unit boqlet knows, left out")
        extra = {(head[i].strip() if i < len(head) else "") or f"column {i + 1}": r[i].strip() for i in extra_cols
                 if i < len(r) and r[i].strip()}
        if extra:
            c["extra"] = extra
        if hierarchy == "parent" and col(r, "parent"):
            c["parent"] = col(r, "parent")
        elif hierarchy == "level":
            try:
                lvl = int(float(col(r, "level").replace(",", ".")))
            except ValueError:
                lvl = None
            if lvl is not None:
                while stack and stack[-1][0] >= lvl:
                    stack.pop()
                if stack:
                    c["parent"] = stack[-1][1]
                stack.append((lvl, code))
        codes.append(c)
    derive_hierarchy(codes, separator if hierarchy == "separator" else None)
    missing = [c for c in codes if c.get("parent") and c["parent"] not in seen]
    for c in missing[:5]:
        problems.append(f"code {c['code']}: parent {c['parent']} is not in the list")
    if len(missing) > 5:
        problems.append(f"... and {len(missing) - 5} more codes whose parent is not in the list")
    if dup > 5:
        problems.append(f"... {dup} repeated codes in all")
    if untitled:
        problems.append(f"{untitled} code(s) have no title")
    if skipped:
        problems.append(f"{skipped} row(s) without a code were skipped")
    problems += bad_units[:5] + ([f"... and {len(bad_units) - 5} more units boqlet doesn't know"] if len(bad_units) > 5 else [])
    if (unordered := out_of_order(codes)):
        problems.append(f"The file lists {unordered} after a code that sorts later; a BoQ lists codes in code order "
                        "(2.9 before 2.10), not the file's")
    levels = Counter(c["level"] for c in codes)
    return {"codes": codes, "problems": problems,
            "stats": {"codes": len(codes), "top": levels.get(0, 0), "levels": len(levels), "skipped": skipped, "duplicates": dup}}
