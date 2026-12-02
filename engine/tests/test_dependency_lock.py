"""Review G-051: the engine runs on the pinned versions of engine/requirements.lock.

The geometry kernel decides measured quantities, so a library release must not reach a run without a commit that
reruns compare-baseline: the environment the tests (and the Duplex acceptance test) run in has exactly the locked
versions, and the lock pins every requirement the engine declares, exactly once.
"""

from __future__ import annotations

import sys
from importlib import metadata
from pathlib import Path

from packaging.markers import default_environment
from packaging.requirements import Requirement
from packaging.utils import canonicalize_name

if sys.version_info >= (3, 11):
    import tomllib
else:                                   # pytest's own dependency on 3.10 (requirements-dev.lock)
    import tomli as tomllib

ENGINE = Path(__file__).resolve().parents[1]
GEOMETRY = ("ifcopenshell", "trimesh", "manifold3d", "numpy", "shapely", "networkx")


def pins(name: str) -> dict[str, tuple[str, Requirement]]:
    """A lock's pins that apply here, by canonical name: `name==version` lines whose marker (if any) holds in this
    environment; `-r` lines and comments skipped. A package may be pinned more than once with markers that exclude
    each other (pillow, per Python); exactly one pin applies, so two pins for one environment fail here."""
    env = default_environment()
    out: dict[str, tuple[str, Requirement]] = {}
    for raw in (ENGINE / name).read_text(encoding="utf-8").splitlines():
        line = raw.split("#", 1)[0].strip()
        if not line or line.startswith("-r "):
            continue
        req = Requirement(line)
        (spec,) = req.specifier
        assert spec.operator == "==", f"{name}: {line} is not pinned to one version"
        if req.marker is not None and not req.marker.evaluate(env):
            continue
        key = canonicalize_name(req.name)
        assert key not in out, f"{name}: {req.name} pinned twice for this environment"
        out[key] = (spec.version, req)
    return out


def installed() -> dict[str, str]:
    return {canonicalize_name(d.metadata["Name"]): d.version for d in metadata.distributions()}


def declared() -> list[Requirement]:
    """The engine's own requirements (pyproject.toml's `dependencies` and the `dev` extra)."""
    project = tomllib.loads((ENGINE / "pyproject.toml").read_text(encoding="utf-8"))["project"]
    return [Requirement(r) for r in [*project["dependencies"], *project["optional-dependencies"]["dev"]]]


def test_the_geometry_libraries_run_at_their_locked_versions() -> None:
    """The check G-051 asks for: a rebuild that picked up a newer kernel fails here, naming what moved."""
    runtime, have = pins("requirements.lock"), installed()
    wrong = [f"{name} {have.get(name)} (locked {version})" for name, (version, _) in runtime.items() if have.get(name) != version]
    assert not wrong, f"installed versions differ from engine/requirements.lock: {wrong}; run npm run setup:engine"
    assert all(g in runtime for g in GEOMETRY)


def test_the_dev_tools_run_at_their_locked_versions() -> None:
    dev, have = pins("requirements-dev.lock"), installed()
    wrong = [f"{name} {have.get(name)} (locked {version})" for name, (version, _) in dev.items() if have.get(name) != version]
    assert not wrong, f"installed versions differ from engine/requirements-dev.lock: {wrong}"
    assert not set(dev) & set(pins("requirements.lock")), "a package is in both locks"


def test_the_lock_pins_every_declared_requirement_within_its_range() -> None:
    locked = {**pins("requirements.lock"), **pins("requirements-dev.lock")}
    for req in declared():
        key = canonicalize_name(req.name)
        assert key in locked, f"{req.name} is required by pyproject.toml but not locked"
        assert req.specifier.contains(locked[key][0], prereleases=True), f"{req.name} {locked[key][0]} is outside {req.specifier}"
        for extra in req.extras:            # psycopg[binary]
            assert canonicalize_name(f"{req.name}-{extra}") in locked, f"{req.name}[{extra}] is not locked"
