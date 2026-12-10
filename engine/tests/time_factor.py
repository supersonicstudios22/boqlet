"""How much slower than a quiet developer machine the engine's timed tests may run (review B-08, DEC-07, G-046): the
same `BOQLET_TEST_TIME_FACTOR` as the shared suites (tests/support/time-factor.mjs), a number from 1 to 10, 1 by
default. A time limit in a test is multiplied by it, so a loaded machine doesn't fail a check for no product reason."""
from __future__ import annotations

import math
import os
import time
from collections.abc import Callable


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



def cpu_per_call(call: Callable[[], object], limit: float, tries: int = 3, span: float = 0.2) -> float:
    """CPU seconds one call of `call` takes (G-110): the mean over as many calls as use `span` seconds of CPU between
    them, the least of up to `tries` such batches, stopping at the first under `limit`.

    For the millisecond gates that guard against a backtracking regression (0.2 s to hours a call: G-001, G-047).
    CPU time, because a loaded machine stretches the wall clock for every call (G-046: here 100 of 300 calls over
    50 ms with two CPU burners a core, the CPU mean unchanged); but on Windows `thread_time` and `process_time` count
    15.6 ms timer ticks charged to whichever thread is running, so one 4 ms call reads 0, 16 or 78 ms. Over a batch
    the ticks average out (about 13 ticks: a 10 ms call within 1.5 ms), and a one-off (a garbage collection, ticks
    charged at a bad moment) spoils one batch, not three. Slow code is slow in every batch; a call that alone uses
    `span` makes a batch of one."""
    best = math.inf
    for _ in range(tries):
        calls, start = 0, time.thread_time()
        while True:
            call()
            calls += 1
            used = time.thread_time() - start
            if used >= span:
                break
        best = min(best, used / calls)
        if best < limit:
            break
    return best
