"""The overlap check's spatial index (review B-24, FM-90): the grid finds exactly the pairs the sweep along x
found whose boxes overlap, and stays fast when many long elements share an x range."""
import random
import time

import pytest

from ifc_boq.federation import box_pairs, ratio, sweep_pairs


def _boxes(n, seed, long_share=0.0, scale=50.0):
    rnd = random.Random(seed)
    out = []
    for _ in range(n):
        x, y, z = rnd.uniform(0, scale), rnd.uniform(0, scale), rnd.uniform(0, 10)
        if rnd.random() < long_share:
            dx, dy, dz = rnd.uniform(20, 60), rnd.uniform(0.1, 0.4), rnd.uniform(0.2, 0.6)   # beams, pipes along x
        else:
            dx, dy, dz = rnd.uniform(0.05, 3), rnd.uniform(0.05, 3), rnd.uniform(0.0, 3)    # some flat (dz = 0)
        out.append(([x, y, z], [x + dx, y + dy, z + dz]))
    out.sort(key=lambda b: b[0][0])
    return out


@pytest.mark.parametrize("seed,long_share", [(1, 0.0), (2, 0.3), (3, 0.9), (4, 0.05)])
def test_the_grid_finds_every_overlapping_pair_the_sweep_finds_in_the_same_order(seed, long_share):
    boxes = _boxes(1500, seed, long_share)
    overlapping = [(i, j) for i, j in sweep_pairs(boxes) if ratio(boxes[i], boxes[j]) > 0]
    assert box_pairs(boxes) == overlapping


def test_touching_identical_and_nested_boxes():
    boxes = sorted([([0, 0, 0], [1, 1, 1]), ([1, 0, 0], [2, 1, 1]), ([0, 0, 0], [1, 1, 1]), ([0.2, 0.2, 0.2], [0.4, 0.4, 0.4]),
                    ([5, 5, 5], [5, 5, 5]), ([5, 5, 5], [5, 5, 5]), ([0, 0, 3], [100, 0.1, 3.1])], key=lambda b: b[0][0])
    overlapping = [(i, j) for i, j in sweep_pairs(boxes) if ratio(boxes[i], boxes[j]) > 0]
    assert box_pairs(boxes) == overlapping
    assert box_pairs([]) == [] and box_pairs(boxes[:1]) == []


def test_many_boxes_with_long_elements_along_x_are_at_least_ten_times_faster():
    # 20,000 boxes keep the old sweep's run short (about 15 s); at 50,000 the grid took 1.3 s and the sweep 73.5 s
    # (56.7x, review WP-B6, recorded in PROGRESS.md).
    boxes = _boxes(20_000, 7, long_share=0.3, scale=400.0)
    started = time.perf_counter()
    grid = box_pairs(boxes)
    grid_s = time.perf_counter() - started
    started = time.perf_counter()
    swept = [(i, j) for i, j in sweep_pairs(boxes) if ratio(boxes[i], boxes[j]) > 0]
    sweep_s = time.perf_counter() - started
    assert grid == swept
    assert sweep_s / grid_s >= 10, (round(sweep_s, 2), round(grid_s, 2))


def test_parse_pairs_the_duplex_elements_as_the_sweep_did(duplex_parse):
    """Review E-20 (N-38): parse's in-model check now takes its pairs from `geometry.box_pairs`; on the Duplex every
    pair the old sweep along x intersected with a shared volume is among them, so the intersections are the same."""
    from ifc_boq import geometry
    from ifc_boq.parse import OVERLAP_MIN_M3
    parsed, meshes = duplex_parse
    with_overlaps = {e["id"]: [x["elementId"] for x in e["quantities"]["geometry"].get("intersections", [])]
                     for e in parsed["elements"]}
    cand = sorted((g for g in with_overlaps if g in meshes), key=lambda g: meshes[g].bounds[0][0])
    swept = set()
    for i, a in enumerate(cand):                       # the sweep parse ran before E-20
        for b in cand[i + 1:]:
            if meshes[b].bounds[0][0] >= meshes[a].bounds[1][0] - 1e-4:
                break
            swept.add((a, b))
    boxes = [(meshes[g].bounds[0].tolist(), meshes[g].bounds[1].tolist()) for g in cand]
    paired = {(cand[i], cand[j]) for i, j in geometry.box_pairs(boxes)}
    sharing = {(a, b) for a, b in swept if (geometry.shared_volume(meshes[a], meshes[b]) or 0) > OVERLAP_MIN_M3}
    assert sharing and sharing <= paired
    recorded = {tuple(sorted((g, o))) for g, others in with_overlaps.items() for o in others}
    assert recorded == {tuple(sorted(p)) for p in sharing}


def test_the_kernel_threads_are_a_setting(monkeypatch):
    from ifc_boq.parse import kernel_threads, usable_cpus
    cpus = usable_cpus()
    monkeypatch.delenv("BOQLET_KERNEL_THREADS", raising=False)
    assert kernel_threads() == cpus
    for raw, want in (("1", 1), ("0", cpus), ("-2", cpus), ("many", cpus), (str(cpus + 8), cpus)):
        monkeypatch.setenv("BOQLET_KERNEL_THREADS", raw)
        assert kernel_threads() == want, raw


def test_the_default_kernel_threads_are_the_container_cpu_quota_not_the_hosts_cpus(monkeypatch, tmp_path):
    """G-106: in a container `cpu_count()` is the host's CPUs; the pilot's parse worker may use 2 of its 8 (Compose
    `cpus: 2`). Threads past the quota parse no faster and hold more memory, so unset means the quota, rounded up."""
    import multiprocessing

    from ifc_boq import parse
    monkeypatch.delenv("BOQLET_KERNEL_THREADS", raising=False)
    monkeypatch.setattr(multiprocessing, "cpu_count", lambda: 8)
    if hasattr(parse.os, "sched_getaffinity"):
        monkeypatch.setattr(parse.os, "sched_getaffinity", lambda pid: set(range(8)))
    monkeypatch.setattr(parse, "CGROUP_ROOT", str(tmp_path), raising=False)

    def cgroup(files: dict[str, str]) -> int:
        for f in tmp_path.rglob("*"):
            if f.is_file():
                f.unlink()
        for name, text in files.items():
            (tmp_path / name).parent.mkdir(parents=True, exist_ok=True)
            (tmp_path / name).write_text(text + "\n", encoding="ascii")
        return parse.kernel_threads()

    assert cgroup({"cpu.max": "200000 100000"}) == 2                      # cgroup v2, `cpus: 2`
    assert cgroup({"cpu.max": "150000 100000"}) == 2                      # 1.5 CPUs: rounded up
    assert cgroup({"cpu.max": "50000 100000"}) == 1
    assert cgroup({"cpu.max": "max 100000"}) == 8                         # no quota: every CPU
    assert cgroup({"cpu/cpu.cfs_quota_us": "400000", "cpu/cpu.cfs_period_us": "100000"}) == 4   # cgroup v1
    assert cgroup({"cpu/cpu.cfs_quota_us": "-1", "cpu/cpu.cfs_period_us": "100000"}) == 8
    assert cgroup({}) == 8                                                # no cgroup (Windows, macOS)
    assert cgroup({"cpu.max": "garbage"}) == 8
    monkeypatch.setenv("BOQLET_KERNEL_THREADS", "6")                      # the setting still wins, up to the quota
    assert cgroup({"cpu.max": "800000 100000"}) == 6
    assert cgroup({"cpu.max": "200000 100000"}) == 2
