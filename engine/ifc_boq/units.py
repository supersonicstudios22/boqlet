"""
units.py - the unit registry (review A-28), loaded from data/units.json, which `npm run codegen` writes from
packages/types/src/units.ts. One table for converting line values, checking presets and reading name hints.
"""
from __future__ import annotations

import json
import os
from typing import Any

_DATA = json.load(open(os.path.join(os.path.dirname(__file__), "data", "units.json"), encoding="utf-8"))
UNITS: dict[str, dict[str, Any]] = _DATA["UNITS"]
KIND_DIMENSION: dict[str, str] = _DATA["KIND_DIMENSION"]

PER_SI = {u: info["perSi"] for u, info in UNITS.items()}          # SI value x PER_SI[unit] = value in that unit
DIMENSION = {u: info["dimension"] for u, info in UNITS.items()}
TO_METRES = {u: 1 / f for u, f in PER_SI.items() if DIMENSION[u] == "length"}


def of_dimension(dimension: str) -> list[str]:
    return [u for u, d in DIMENSION.items() if d == dimension]


def unit_problem(unit: object, kind: str | None = None) -> str | None:
    """Why a unit can't measure a quantity of this kind (None: it can). `kind` None or a kind without a
    dimension (formula, a derived or manual line): any registered unit."""
    if not isinstance(unit, str):
        return None
    if unit not in UNITS:
        return f"unit '{unit}' is not a known unit (known: {', '.join(UNITS)})"
    want = KIND_DIMENSION.get(kind or "")
    if want and DIMENSION[unit] != want:
        article = "an" if str(kind)[0] in "aeiou" else "a"          # "an area", "a volume" (review A-28, G-032)
        return (f"unit '{unit}' measures {DIMENSION[unit]}, but the quantity is {article} {kind} ({want}); "
                f"use one of {', '.join(of_dimension(want))}")
    return None


IMPERIAL_DISPLAY: dict[str, str] = _DATA["IMPERIAL_DISPLAY"]   # review D-09: metric unit -> the unit it is shown in
UNIT_SYSTEMS = ("metric", "imperial")


DISPLAY_DECIMALS = 2      # a converted quantity keeps at least these (2,400 mm is 94.49 in, not 94)


def decimals(value: float) -> int:
    """The decimals a quantity has, up to the 6 a line keeps."""
    return len(f"{round(value, 6):.6f}".rstrip("0").split(".")[1])


def display(quantity: float | None, unit: object, unit_system: str) -> dict[str, Any] | None:
    """A line's quantity in the project's display unit (review D-09, DEC-191): {"unit", "quantity"}, or None when the
    unit system is metric or the unit has no imperial counterpart (counts, lumps, time, litres, imperial units).
    Converted via PER_SI and rounded as the measured quantity reads (D315, BUG-064): to its decimals, and at least
    DISPLAY_DECIMALS, so 267.16 m2 is 2,875.69 ft2 and not 2,875.686307. A flagged (None) quantity stays None. Lines
    are measured, rounded and keyed in their own unit: this converts after all of that and never feeds back."""
    if unit_system != "imperial" or not isinstance(unit, str) or unit not in IMPERIAL_DISPLAY:
        return None
    target = IMPERIAL_DISPLAY[unit]
    if quantity is None:
        return {"unit": target, "quantity": None}
    places = max(DISPLAY_DECIMALS, decimals(quantity))
    return {"unit": target, "quantity": round(quantity * PER_SI[target] / PER_SI[unit], places)}


# Spellings seen in BoQ sheets for the registry's units (the registry's own symbols always pass).
UNIT_ALIASES = {
    "m²": "m2", "sqm": "m2", "sq m": "m2", "m^2": "m2", "m³": "m3", "cum": "m3", "cu m": "m3", "m^3": "m3",
    "lm": "m", "rm": "m", "no": "nr", "no.": "nr", "nr.": "nr", "pcs": "nr", "pc": "nr", "ea": "nr", "each": "nr",
    "kom": "nr", "kom.": "nr", "stk": "nr", "st": "nr", "stück": "nr", "ls": "item", "lump": "item",
    "lump sum": "item", "psch": "item", "pauš.": "item", "paušal": "item", "hr": "h", "hrs": "h", "std": "h",
    "kg.": "kg", "ton": "t", "tonne": "t", "mm²": "mm2", "cm²": "cm2", "ft²": "ft2", "ft³": "ft3",
}


def unit_of(text: str) -> str | None:
    """The registry unit a sheet's unit cell means ("m²", "pcs", "LS"), or None (review D-37, D-38)."""
    s = text.strip()
    if s in UNITS:
        return s
    low = s.lower()
    if low in UNITS:
        return low
    return UNIT_ALIASES.get(low)
