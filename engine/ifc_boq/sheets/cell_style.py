"""A cell's style set once per combination, not once per cell (QA BUG-047).

`cell.font = BOLD` makes openpyxl hash the font and look it up in the workbook's style tables, for every
cell: on a 25,000-line BoQ that was most of the minutes the workbook took. `styled` sets the same attributes
the same way the first time a combination is met on a workbook and remembers the cell's resulting style ids;
every later cell with that combination gets a copy of them. The workbook written is the same.
"""
from __future__ import annotations

from functools import cache
from typing import Any

from openpyxl.styles import Alignment
from openpyxl.styles.cell_style import StyleArray

_UNSET = (0,) * 9


def styled(cell: Any, *, font: Any = None, fill: Any = None, border: Any = None, alignment: Any = None,
           number_format: str | None = None, protection: Any = None) -> None:
    """`cell.font = font`, `cell.fill = fill`, ... for the attributes given, on top of the style the cell has.
    The style objects are told apart by identity: pass the module's constants (or `indent`), not new objects."""
    memo: dict[Any, Any] = vars(cell.parent.parent).setdefault("boqlet_styles", {})
    key = (tuple(cell._style) if cell._style else _UNSET, id(font), id(fill), id(border), id(alignment),
           number_format, id(protection))
    known = memo.get(key)
    if known is not None:
        cell._style = StyleArray(known[0])
        return
    # Its own array: the setters below change it in place.
    cell._style = StyleArray(cell._style) if cell._style else StyleArray()
    if font is not None:
        cell.font = font
    if fill is not None:
        cell.fill = fill
    if border is not None:
        cell.border = border
    if alignment is not None:
        cell.alignment = alignment
    if number_format is not None:
        cell.number_format = number_format
    if protection is not None:
        cell.protection = protection
    # The objects are kept with the ids: an id is only theirs while they live.
    memo[key] = (StyleArray(cell._style), (font, fill, border, alignment, protection))


@cache
def indent(depth: int) -> Alignment:
    """The alignment of a section's title at a nesting depth: one object per depth, for `styled`."""
    return Alignment(indent=depth)
