"""How much slower than a quiet developer machine the engine's timed tests may run (review B-08, DEC-07, G-046): the
same `BOQLET_TEST_TIME_FACTOR` as the shared suites (tests/support/time-factor.mjs), a number from 1 to 10, 1 by
default. A time limit in a test is multiplied by it, so a loaded machine doesn't fail a check for no product reason."""
from __future__ import annotations

import os


def time_factor() -> float:
    raw = os.environ.get("BOQLET_TEST_TIME_FACTOR", "")
    if raw == "":
        return 1.0
    try:
        factor = float(raw)
    except ValueError:
        factor = 0.0
    if not 1 <= factor <= 10:
        raise ValueError(f"BOQLET_TEST_TIME_FACTOR must be a number from 1 to 10, not {raw}")
    return factor
