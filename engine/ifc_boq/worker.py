"""Execute the engine job contract independently of its transport."""
from __future__ import annotations

import hashlib
import json
import logging
import os
import shutil
import threading
import time
import zipfile
from collections import OrderedDict
from collections.abc import Callable, Sequence
from functools import lru_cache
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any

import jsonschema

from . import __version__, presets, readiness, service
from .diff import compare
from .export_formats import FORMATS
from .expr import ExprError
from .geometry import load_meshes, save_meshes
from .invariants import InvariantError
from .parse import PARSE_FORMAT, IfcFileError, damaged_at, parse_file, sha256
from .pipeline import get_boq
from .preview import compare_lines, sample
from .sheets import boq_import, diff_export
from .storage import Storage, StorageDenied, granted, read_json_gzip, validate_key, write_json_gzip

CONTRACT = "1"
JOB_TYPES = {"parse", "run", "preview", "diff", "export_xlsx", "import_boq_edits", "readiness"}
logger = logging.getLogger(__name__)
Progress = Callable[[str, float, str], None]
Output = tuple[dict[str, Any], dict[str, Any]]


class JobError(ValueError):
    """`details`: what the message says, as values the app can put in its own sentence (a line, a byte)."""

    def __init__(self, code: str, message: str, *, retryable: bool = False, details: dict[str, Any] | None = None):
        super().__init__(message)
        self.code = code
        self.retryable = retryable
        self.details = details

    def error(self) -> dict[str, Any]:
        out: dict[str, Any] = {"code": self.code, "message": str(self), "retryable": self.retryable}
        if self.details:
            out["details"] = self.details
        return out


class JobCancelled(Exception):
    pass


def health() -> dict[str, Any]:
    return {"ok": True, "version": __version__, "contract": CONTRACT, "parseFormat": PARSE_FORMAT}


@lru_cache
def _validator(name: str) -> Any:
    schema = presets._schema(name)
    if schema is None:
        raise RuntimeError(f"Missing engine contract schema {name}")
    return jsonschema.validators.validator_for(schema)(schema)


# Input documents that passed, by content: a preview validates the same rule-set library for both of its
# runs and again for every wizard click, and that alone took ~0.5 s of a Duplex preview (TF-134).
_VALID: OrderedDict[tuple[str, str], None] = OrderedDict()
_VALID_LOCK = threading.Lock()
_VALID_MAX = 512


def validate(doc: Any, name: str, *, remember: bool = True) -> None:
    """Raise ValueError when `doc` doesn't match the engine contract schema `name`. A document that passed
    once is not checked again (`remember=False` for one-off documents: parsed models, results)."""
    key: tuple[str, str] | None = None
    if remember:
        text = json.dumps(doc, sort_keys=True, separators=(",", ":"), ensure_ascii=False, default=str)
        key = (name, hashlib.sha256(text.encode("utf-8")).hexdigest())
        with _VALID_LOCK:
            if key in _VALID:
                _VALID.move_to_end(key)
                return
    try:
        _validator(name).validate(doc)
    except jsonschema.ValidationError as exc:
        path = "/".join(map(str, exc.absolute_path))
        raise ValueError(f"{name}: invalid at '{path}': {exc.message[:300]}") from exc
    if key:
        with _VALID_LOCK:
            _VALID[key] = None
            while len(_VALID) > _VALID_MAX:
                _VALID.popitem(last=False)


def _copy_in(storage: Storage, key: str, target: Path) -> None:
    with storage.open(key) as src, target.open("wb") as dst:
        shutil.copyfileobj(src, dst)


def _parse(job: dict[str, Any], storage: Storage, prefix: str, progress: Progress) -> Output:
    with TemporaryDirectory() as directory:
        path = Path(directory)
        parsed, parser, size = _read_model(job, storage, path, progress)
        progress("write", 90, "Writing model artifacts")
        artifacts = {"parsedKey": prefix + "parsed.json.gz", "meshesKey": prefix + "meshes.npz",
                     "geometryKey": prefix + "geometry.glb", "sceneKey": prefix + "scene.json"}
        geometry, meshes = path / "geometry.glb", path / "meshes.npz"
        parser.export_glb(str(geometry))
        save_meshes(parser.meshes, meshes)
        write_json_gzip(storage, artifacts["parsedKey"], parsed)
        storage.put_file(artifacts["geometryKey"], geometry)
        storage.put_file(artifacts["meshesKey"], meshes)
        scene = service.model_scene(parsed, set(parser.meshes))
        storage.put_bytes(artifacts["sceneKey"], json.dumps(scene, ensure_ascii=False).encode("utf-8"))
        digest = parsed["header"]["source"]["sha256"]
        summary = service.model_summary(job["modelVersionId"], parsed, False)
        del summary["modelId"], summary["cached"]
        return {"summary": summary, "artifacts": artifacts, "sha256": digest}, {
            "elementCount": summary["elementCount"], "modelBytes": size,
        }


def _read_model(job: dict[str, Any], storage: Storage, path: Path, progress: Progress,
                limit: int | None = None) -> tuple[dict[str, Any], Any, int]:
    """Download `sourceKey` into `path`, check it is an IFC (or one IFC in an IFCZIP) and parse it: the parsed
    model, the parser (meshes, glb) and the file's size. `limit` (bytes) defaults to `ENGINE_MAX_MODEL_MB`."""
    filename = job["fileName"]
    suffix = Path(filename).suffix.lower()
    if suffix not in {".ifc", ".ifczip"}:
        raise JobError("not_ifc", "Expected an IFC or IFCZIP file")
    if limit is None:
        limit = int(os.environ.get("ENGINE_MAX_MODEL_MB", "1024")) * (1 << 20)
    source = path / ("model" + suffix)
    progress("download", 0, "Downloading model")
    size = 0
    with storage.open(job["sourceKey"]) as src, source.open("wb") as dst:
        while chunk := src.read(1 << 20):
            size += len(chunk)
            if size > limit:
                raise JobError("too_large", "The model exceeds the worker upload limit")
            dst.write(chunk)

    if suffix == ".ifczip":
        try:
            with zipfile.ZipFile(source) as archive:
                entries = [entry for entry in archive.infolist() if not entry.is_dir()]
                models = sum(1 for entry in entries if Path(entry.filename).suffix.lower() == ".ifc")
                if len(entries) != 1 and models:        # BUG-020: IFC files, but not one alone: not "not an IFC"
                    raise JobError("archive_entries", f"A .ifczip must hold exactly one IFC file and nothing else: "
                                                      f"this one holds {len(entries)} files, {models} of them IFC. "
                                                      f"Upload each model as its own file.",
                                   details={"files": len(entries), "ifcFiles": models})
                if not models:
                    raise JobError("not_ifc", "Expected one IFC file in the archive")
                if entries[0].file_size > limit:
                    raise JobError("too_large", "The expanded model exceeds the worker upload limit")
                ifc = path / "model.ifc"
                with archive.open(entries[0]) as src, ifc.open("wb") as dst:
                    shutil.copyfileobj(src, dst)
        except (zipfile.BadZipFile, RuntimeError) as exc:
            raise JobError("corrupt_file", "Could not read IFCZIP") from exc
    else:
        ifc = source
    with ifc.open("rb") as stream:
        if not stream.read(4096).lstrip(b"\xef\xbb\xbf \t\r\n").startswith(b"ISO-10303-21;"):
            raise JobError("not_ifc", "Missing IFC STEP header")

    try:
        parsed, parser = parse_file(str(ifc), overlaps=job.get("options", {}).get("overlaps", True),
                                    progress=progress)
    except JobCancelled:
        raise
    except IfcFileError as exc:                   # not_ifc / truncated_file / no_project (A-32), too_complex (B-22)
        raise JobError(exc.code, str(exc), details=exc.details) from exc
    except Exception as exc:
        import ifcopenshell

        if isinstance(exc, ifcopenshell.SchemaError):
            raise JobError("unsupported_schema", "Unsupported IFC schema") from exc
        found = damaged_at(str(ifc))              # BUG-062: say where, when the file holds bytes no text has
        if found:
            line, byte = found
            raise JobError("corrupt_file", f"The file is damaged at line {line:,} (byte {byte:,}): it holds bytes "
                                           f"that are not text, so the model cannot be read. Export it again.",
                           details={"line": line, "byte": byte}) from exc
        raise JobError("parse_error", "Could not parse IFC model") from exc

    parsed["header"]["source"].update(fileName=filename, sizeBytes=size)
    if source != ifc:
        parsed["header"]["source"]["sha256"] = sha256(source)
    validate(parsed, "parsed-model", remember=False)
    return parsed, parser, size


def _readiness(job: dict[str, Any], storage: Storage, prefix: str, progress: Progress) -> Output:
    """The public readiness check (no account): parse the file, run the illustrative default preset on it and
    report how ready the model is for quantity takeoff (`readiness.report`). Writes nothing: the report is the
    job's output, and the API keeps it for an hour. `maxBytes` caps the file (the API's readiness limit)."""
    limit = job.get("maxBytes")
    if limit is not None and (not isinstance(limit, int) or isinstance(limit, bool) or limit <= 0):
        raise JobError("invalid_input", "maxBytes must be a positive integer")
    with TemporaryDirectory() as directory:
        parsed, parser, size = _read_model({**job, "options": {}}, storage, Path(directory), progress, limit)
        progress("check", 70, "Checking the model for quantity takeoff")
        try:
            report = readiness.report(parsed, parser.meshes, size_bytes=size)
        except InvariantError as exc:
            raise JobError("result_invalid", f"The engine's result breaks its own rules: {exc}") from exc
        validate(report, "readiness-report", remember=False)
        return {"report": report}, {"elementCount": parsed["stats"]["elementCount"], "modelBytes": size}


def _load_models(job: dict[str, Any], storage: Storage) -> list[dict[str, Any]]:
    models: list[dict[str, Any]] = []
    for model in job["models"]:
        parsed = read_json_gzip(storage, model["parsedKey"])
        if parsed["header"]["parse"].get("format") != PARSE_FORMAT:
            raise JobError("parse_format_mismatch", "Re-parse the model with the current engine")
        # BR-08: a version that reuses an identical file's parse is reported under its own file name, not the
        # first upload's (review WP-C8: every org's sample Duplex made this common).
        if model.get("fileName"):
            parsed["header"]["source"]["fileName"] = model["fileName"]
        meshes = None
        if model.get("meshesKey"):
            with TemporaryDirectory() as directory:
                path = Path(directory) / "meshes.npz"
                _copy_in(storage, model["meshesKey"], path)
                meshes = load_meshes(path)
        models.append({**model, "parsed": parsed, "meshes": meshes})
    if not models:
        raise JobError("invalid_input", "At least one model is required")
    return models


COLLECTIONS = {"items": "item", "derived": "calculated item", "manual": "manual item", "params": "slot"}


def _formula_error(exc: ExprError, flat: dict[str, Any]) -> JobError:
    """A run met a formula the evaluator can't read (QA BUG-024): which entry of the rule set holds it and what
    to do, with the values in `details` for the app's own sentence. The run's error was the parser's text alone."""
    faults = presets.rule_set_faults(flat)
    fault = next((f for f in faults if repr(f["expr"]) in str(exc)), faults[0] if faults else None)
    if fault is None:
        return JobError("invalid_formula", f"A formula of this run could not be calculated: {exc}. Correct it, then generate again.",
                        details={"where": "unknown", "problem": str(exc)})
    kind = COLLECTIONS.get(fault["collection"])
    owner = f"{kind} '{fault['id']}'" if kind and fault.get("id") else fault["path"]
    return JobError("invalid_formula", f"The rule set's {owner} has a formula that can't be read ({fault['path']}): {fault['expr']}. "
                    "Correct it in the rule set, then generate again.",
                    details={"where": "ruleSet", "ruleSetId": flat.get("id"), **fault})


def _run(job: dict[str, Any], storage: Storage, prefix: str, progress: Progress) -> Output:
    output, _ = _run_result(job, storage, prefix, progress)
    return output, {}


def _run_result(job: dict[str, Any], storage: Storage, prefix: str, progress: Progress, *, check_result: bool = True,
                models: list[dict[str, Any]] | None = None) -> Output:
    """A run's output and its result. A preview passes the models it already loaded (get_boq leaves them
    as they are) and skips the result's schema check (TF-134)."""
    progress("load", 0, "Loading models and presets")
    rules = job["ruleSet"]
    validate(rules["doc"], "rule-set")
    for doc in rules.get("library", []):
        validate(doc, "rule-set")
    flat = presets.flattened(rules["doc"], rules.get("library"), include_local=False)
    if flat is None:
        raise JobError("invalid_input", "Could not flatten the rule set")
    unit_system = job.get("unitSystem", "metric")
    if unit_system not in {"metric", "imperial"}:
        raise JobError("invalid_input", "Invalid unit system")
    flat = {**flat, "meta": {**flat.get("meta", {}), "unitSystem": unit_system}}
    dictionaries = job.get("dictionaries", [])
    classifications = [(item["codeList"], item["map"]) for item in job.get("classifications", [])]
    for doc in dictionaries:
        validate(doc, "dictionary")
    for codes, mapping in classifications:
        validate(codes, "codelist")
        validate(mapping, "classification-map")
    for field in ("resolution", "federation"):
        if field in job:
            validate(job[field], field + "-settings")
    decisions = job.get("decisions", [])
    for doc in decisions:
        validate(doc, "decision")
    manual_items = job.get("manualItems", [])
    for doc in manual_items:
        validate(doc, "manual-item")

    for model in job["models"]:
        if problems := presets.scope_problems(model.get("scope") or {}):
            name = model.get("name") or model.get("id")
            faults = presets.scope_faults(model["scope"])
            if faults and problems[0].startswith(faults[0]["path"] + ": "):
                # QA BUG-024: a scope stored before its expressions were checked on save (BUG-021)
                fault = faults[0]
                raise JobError("invalid_formula", f"The scope of model {name} has a rule that can't be read ({fault['side']}, "
                               f"rule {fault['rule']}): {fault['expr']}. Correct the model's scope, then generate again.",
                               details={"where": "scope", "modelId": model.get("id"), "model": name, **fault})
            raise JobError("invalid_input", f"The scope of model {name}: {problems[0]}")
    if models is None:
        models = _load_models(job, storage)
    try:
        result = get_boq(models, flat, classifications, dictionaries, job.get("resolution"), decisions,
                         federation=job.get("federation"), progress=progress, manual_items=manual_items,
                         unit_system=unit_system)
    except ExprError as exc:
        raise _formula_error(exc, flat) from exc
    except InvariantError as exc:            # review B-01: the result can't be stored; running again gives the same
        raise JobError("result_invalid", f"The engine's result breaks its own rules: {exc}") from exc
    if check_result:
        # A preview's results are read only by its own report, never ingested as a run: their schema check
        # (~0.3 s each on the Duplex, two per preview) is left to runs and the engine tests (TF-134).
        validate(result, "boq-result", remember=False)
    progress("export", 95, "Writing BoQ artifacts")
    output: dict[str, Any] = {
        "resultKey": prefix + "result.json.gz", "status": result["status"], "stats": result["stats"],
        "engineVersion": __version__,
        "counts": {"lines": len(result["lines"]), "questions": len(result["questions"]),
                   "blockingQuestions": sum(q["blocking"] for q in result["questions"]),
                   "warnings": len(result["warnings"])},
    }
    config = job.get("export", {})
    if config.get("xlsx"):
        meta = {
            "modelName": " + ".join(m["parsed"]["header"]["source"]["fileName"] for m in models),
            "dictionaries": [f"{d['name']} ({d['layer']})" for d in dictionaries],
            "classifications": [{"id": code["id"], "name": code["name"], **({"separator": code["separator"]} if code.get("separator") else {})}
                                for code, _ in classifications],
            "decisions": decisions,
            **config.get("meta", {}),
        }
        output["xlsxKey"] = prefix + "boq.xlsx"
        storage.put_bytes(output["xlsxKey"], FORMATS["xlsx"].render(result, meta))
    write_json_gzip(storage, output["resultKey"], result)
    return output, result


def _preview(job: dict[str, Any], storage: Storage, prefix: str, progress: Progress) -> Output:
    compare = job.get("compareWith")
    request = {**job, "export": {}}
    if compare is None:
        output, after = _run_result(request, storage, prefix, progress, check_result=False)
        result = {"resultKey": output["resultKey"]}
        if job.get("previewReport"):
            result.update(_preview_report(storage, prefix, after))
        return result, {}
    if not isinstance(compare, dict):
        raise JobError("invalid_input", "Invalid comparison preset")
    if "schemaVersion" in compare:
        compare = {"ruleSet": {"doc": compare, "library": request["ruleSet"].get("library", [])}}
    elif "doc" in compare:
        compare = {"ruleSet": compare}
    if not compare.keys() <= {"ruleSet", "classifications", "dictionaries"}:
        raise JobError("invalid_input", "Only presets can change in a preview comparison")

    # Both runs share one load of the models, and the comparison uses the results in memory (TF-134).
    models = _load_models(request, storage)
    output, after = _run_result(request, storage, prefix, lambda stage, pct, message: progress(stage, pct // 2, message),
                                check_result=False, models=models)
    other, before = _run_result({**request, **compare}, storage, prefix + "compare/",
                                lambda stage, pct, message: progress(stage, 50 + pct // 2, message),
                                check_result=False, models=models)
    progress("compare", 99, "Comparing preview lines")
    key = prefix + "diff.json.gz"
    changes = compare_lines(before, after)
    write_json_gzip(storage, key, {"changes": changes})
    result = {"resultKey": output["resultKey"], "compareResultKey": other["resultKey"], "diffKey": key}
    if metadata := job.get("previewReport"):
        result.update(_preview_report(storage, prefix, after, metadata.get("compare"), changes))
    return result, {}


def preview_names(questions: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The names a preview run asks about that change a line on its model (review C-36): `unknown_name`
    questions in a field some rule reads (not `noEffect`) whose elements feed at least one line, most lines
    first. The setup wizard's names step asks these and no others."""
    names = [{"field": q["field"], "raw": q["raw"], "occurrences": q.get("occurrences", 0),
              "lines": q.get("affectedLineCount", 0), "blocking": bool(q.get("blocking")),
              **({"candidates": q["candidates"]} if q.get("candidates") else {})}
             for q in questions
             if q.get("kind") == "unknown_name" and not q.get("noEffect") and q.get("affectedLineCount", 0) > 0]
    return sorted(names, key=lambda n: (-n["lines"], -n["occurrences"], n["field"], n["raw"].lower()))


def _preview_report(storage: Storage, prefix: str, result: dict[str, Any], comparison: dict[str, Any] | None = None,
                    changes: Sequence[dict[str, Any]] = ()) -> dict[str, Any]:
    comparison = ({**comparison, **{kind: sum(change["change"] == kind for change in changes)
                                   for kind in ("added", "removed", "changed")}} if comparison else None)
    report: dict[str, Any] = {"lines": [sample(line) for line in result["lines"]], "questions": len(result["questions"]),
              "blockingQuestions": sum(q["blocking"] for q in result["questions"]), "warnings": len(result["warnings"]),
              "names": preview_names(result["questions"]), "compare": comparison, "changes": list(changes)}
    key = prefix + "preview.json"
    storage.put_bytes(key, json.dumps(report, ensure_ascii=False).encode("utf-8"))
    return {"previewKey": key, "lineCount": len(report["lines"]), "compare": comparison}


def _diff(job: dict[str, Any], storage: Storage, prefix: str, progress: Progress) -> Output:
    progress("load", 10, "Loading runs")
    before = read_json_gzip(storage, job["fromResultKey"])
    after = read_json_gzip(storage, job["toResultKey"])
    first, second = job.get("fromModels", []), job.get("toModels", [])

    def models(side: list[dict[str, Any]], other: list[dict[str, Any]]) -> list[dict[str, Any]]:
        versions = {model["modelId"]: model["versionId"] for model in other}
        return [{**model, "parsed": read_json_gzip(storage, model["parsedKey"])
                 if model["versionId"] != versions.get(model["modelId"]) else None}
                for model in side]

    progress("diff", 55, "Comparing lines and elements")
    result = compare(before, after, models(first, second), models(second, first),
                     inputs_changed=job.get("inputsChanged", []),
                     from_decisions=job.get("fromDecisions", []), to_decisions=job.get("toDecisions", []))
    validate(result, "run-diff", remember=False)
    key = prefix + "diff.json.gz"
    progress("write", 90, "Writing change report")
    write_json_gzip(storage, key, result)
    return {"diffKey": key, "summary": result["summary"]}, {}


def _export_xlsx(job: dict[str, Any], storage: Storage, prefix: str, progress: Progress) -> Output:
    """An export: the workbook, or another of the BoQ's formats (review D-40: csv, pdf, dimsheet). The job type keeps
    its name; `format` picks the renderer and the file's extension (`export.<ext>`)."""
    fmt = FORMATS.get(job.get("format") or "xlsx")
    if fmt is None:
        raise ValueError(f"Unknown export format {job.get('format')!r}")
    message = "Rendering workbook" if fmt.extension == "xlsx" else f"Rendering {job.get('format')}"
    progress("export", 25, message)
    meta = job.get("meta", {})
    if diff_key := job.get("diffKey"):
        data = read_json_gzip(storage, diff_key)
        validate(data, "run-diff", remember=False)
        contents = diff_export.render(data, meta)
    else:
        data = read_json_gzip(storage, job["resultKey"])
        if meta.get("publicShare"):
            data = _public_workbook_result(data, meta.get("publicLog", False))
        contents = fmt.render(data, meta, _rendering(progress, message)) if fmt.progress else fmt.render(data, meta)
    key = prefix + f"export.{fmt.extension}"
    storage.put_bytes(key, contents)
    return {**({"xlsxKey": key} if fmt.extension == "xlsx" else {}), "fileKey": key, "sizeBytes": len(contents)}, {}


def _rendering(progress: Progress, message: str, first: int = 25, last: int = 95,
               every: float = 1.0) -> Callable[[float], None]:
    """What a renderer calls with the share of its work done (QA BUG-047: a large workbook sat at 25 % for
    minutes): the job's progress from `first` to `last` percent, sent at most once in `every` seconds, so an export
    that takes a second sends nothing more than before."""
    sent = [time.monotonic(), float(first)]

    def told(share: float) -> None:
        pct = first + int((last - first) * min(max(share, 0.0), 1.0))
        now = time.monotonic()
        if pct > sent[1] and now - sent[0] >= every:
            sent[0], sent[1] = now, pct
            progress("export", pct, message)
    return told


def _public_workbook_result(result: dict[str, Any], include_log: bool) -> dict[str, Any]:
    lines = [line for line in result["lines"] if not line.get("excluded")]
    for line in lines:
        line.pop("notes", None)
        line.pop("overridden", None)
        for step in line["trace"].get("steps", []):
            for name in ("by", "reason", "note"):
                step.get("params", {}).pop(name, None)
        for element in line["trace"]["elements"]:
            element.pop("note", None)
    result.update(lines=lines, checks=[], warnings=[], questions=[], log=[
        entry for entry in result["log"]
        if include_log and entry["stage"] in {"rule", "quantity", "deduction"}
    ])
    return result


def _group_codes(job: dict[str, Any]) -> Any:
    """The grouping code list's codes for the workbook's own grouping (`groupBy`), else the default one's."""
    by_system = job.get("groupCodesBySystem") or {}
    return by_system.get(job.get("groupBy"), job.get("groupCodes"))


def _import_boq_edits(job: dict[str, Any], storage: Storage, prefix: str, progress: Progress) -> Output:
    progress("import", 25, "Reading workbook edits")
    with storage.open(job["fileKey"]) as stream:
        maximum = 32 << 20
        workbook = stream.read(maximum + 1)
    if len(workbook) > maximum:
        raise JobError("file_too_large", "The edits workbook exceeds the 32 MiB import limit.")
    lines = job.get("currentLines")
    if lines is None:
        lines = read_json_gzip(storage, job["resultKey"])["lines"]
    report = boq_import.read(workbook, {"boqId": str(job["boqId"]), "primary": job.get("groupBy"), "lines": lines,
                                        "codes": _group_codes(job), "numberFormat": job.get("numberFormat")})
    key = prefix + "edits.json.gz"
    write_json_gzip(storage, key, report)
    return {"reportKey": key, "counts": {field: len(values) for field, values in report.items()}}, {}


OPERATIONS: dict[str, Callable[[dict[str, Any], Storage, str, Progress], Output]] = {"parse": _parse, "run": _run, "preview": _preview, "diff": _diff,
              "export_xlsx": _export_xlsx, "import_boq_edits": _import_boq_edits, "readiness": _readiness}


def execute(envelope: dict[str, Any], storage: Storage, progress: Progress | None = None) -> dict[str, Any]:
    """Run a validated job and return its terminal event. A job that carries signed URLs (`storage`, review
    D-50) reads and writes through them only; `storage` serves a job without them (tests, the CLI)."""
    started = time.monotonic()
    result = {"jobId": envelope.get("jobId")}
    try:
        if not isinstance(envelope.get("contract"), str) or envelope["contract"].split(".")[0] != CONTRACT:
            raise JobError("contract_mismatch", "Unsupported worker contract version")
        kind = envelope["type"]
        if kind not in JOB_TYPES:
            raise JobError("invalid_input", "Unsupported job type")
        prefix = envelope["outputPrefix"].rstrip("/")
        validate_key(prefix)
        job = envelope["input"]
        callback = progress or (lambda stage, pct, message: None)
        operation = OPERATIONS[kind]
        output, metrics = operation(job, granted(envelope.get("storage"), storage), prefix + "/", callback)
        result.update(status="succeeded", output=output, metrics=metrics)
    except JobCancelled:
        result.update(status="cancelled")
    except JobError as exc:
        result.update(status="failed", error=exc.error())
    except StorageDenied as exc:
        logger.warning("Engine job %s: %s", result["jobId"], exc)
        result.update(status="failed", error={"code": "storage_denied", "message": str(exc), "retryable": exc.retryable})
    except (KeyError, ValueError, AttributeError, TypeError) as exc:
        result.update(status="failed", error={"code": "invalid_input", "message": str(exc), "retryable": False})
    except Exception:
        logger.exception("Engine job %s failed", result["jobId"])
        result.update(status="failed", error={"code": "engine_error", "message": "Engine job failed",
                                             "retryable": True})
    result["durationMs"] = int((time.monotonic() - started) * 1000)
    return result
