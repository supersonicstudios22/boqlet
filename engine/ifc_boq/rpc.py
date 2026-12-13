"""Short, synchronous engine operations shared by internal callers."""
from __future__ import annotations

from base64 import b64decode, b64encode
from collections.abc import Iterator
from contextlib import contextmanager
from threading import BoundedSemaphore
from typing import Any

from . import codelist_import, id_rename, presets, scope_preview
from . import templates as item_texts
from .expr import Expr, syntax_problem
from .names import Resolver, TermIndex, name_proposals
from .pipeline import names_in_model
from .sheets import line_import
from .storage import Storage, granted, read_json_gzip
from .worker import validate

TEMPLATE_OPERATIONS = {"template-export", "template-import"}
OPERATIONS = {"check", "names", "name-proposals", "codelist-read", "codelist-build", "lines-read", "lines-build", "expr-check",
              "item-text-sample", "rename-param", "rename-id", "scope-preview"} | TEMPLATE_OPERATIONS
ITEM_TEXT_SAMPLES_MAX = 500  # one Library page of codes (review B-13)
EXPR_CHECKS_MAX = 20000     # the manual lines of one batch save (`batchLineEdits`)
RENAME_DOCS_MAX = 500       # an org's presets an id rename reads at once (review D-35b)
# A user's workbook may take a few hundred MB while it is read (TF-039 caps one at 64 MB expanded, about
# 500 MB in memory at worst), so the rpc engine reads at most this many at once (TF-187).
WORKBOOK_READ_SLOTS = 2
WORKBOOK_READS = BoundedSemaphore(WORKBOOK_READ_SLOTS)
WORKBOOK_WAIT_SECONDS = 5.0  # well inside the API's 15 s rpc timeout


class Busy(RuntimeError):
    """Every workbook slot stayed taken for the whole wait; the caller should try again shortly."""


@contextmanager
def _workbook_slot() -> Iterator[None]:
    if not WORKBOOK_READS.acquire(timeout=WORKBOOK_WAIT_SECONDS):
        raise Busy("The engine is reading other workbooks right now; try again in a moment.")
    try:
        yield
    finally:
        WORKBOOK_READS.release()


def call(op: str, request: dict[str, Any], storage: Storage) -> dict[str, Any]:
    """One rpc. An rpc that reads a stored file (`names`, `codelist-read`, `lines-read`) carries a signed URL for
    it from the API (`storage`, review D-50); `storage` serves a call without one (tests)."""
    storage = granted(request.get("storage"), storage)
    if op in TEMPLATE_OPERATIONS:
        from .sheets import templates

        if op == "template-export":
            return {"xlsx": b64encode(templates.write(request)).decode("ascii")}
        content = b64decode(request["file"], validate=True)
        with _workbook_slot():
            return templates.read(request, content)
    if op == "check":
        kind, doc, library = request["kind"], request["doc"], request.get("library")
        details = presets.check_details(kind, doc, library)
        problems = [d["message"] for d in details]
        result = {"ok": not problems, "problems": problems, "problemDetails": details}
        if kind == "rules":
            flat = presets.flattened(doc, library)
            if flat is not None:
                result["flattened"] = flat
        return result
    if op == "names":
        dictionaries = request.get("dictionaries", [])
        for doc in dictionaries:
            validate(doc, "dictionary")
        parsed = read_json_gzip(storage, request["parsedKey"])
        names = names_in_model(parsed, dictionaries, presets.resolution())
        optional = {"layer", "dictionary", "entryId"}
        return {"names": [{k: v for k, v in name.items() if v is not None or k not in optional}
                          for name in names]}
    if op == "scope-preview":
        # The scope dialog's counts by class per scope rule, on the version's parse (review E-32); the measured
        # elements are cached per parse and dictionaries, so the next keystrokes only select.
        dictionaries = request.get("dictionaries", [])
        if not isinstance(dictionaries, list):
            raise ValueError("dictionaries must be a list")
        for doc in dictionaries:
            validate(doc, "dictionary")
        elements, rv = scope_preview.measured(request["parsedKey"], lambda: read_json_gzip(storage, request["parsedKey"]),
                                              dictionaries, presets.resolution())
        return scope_preview.preview(request.get("scope") or {}, elements, rv)
    if op == "name-proposals":
        # What bSDD and an AI suggester returned for a name question, as the project's own terms (D-06b, D-07)
        dictionaries = request.get("dictionaries", [])
        if not isinstance(dictionaries, list):
            raise ValueError("dictionaries must be a list")
        for doc in dictionaries:
            validate(doc, "dictionary")
        index = TermIndex(Resolver(dictionaries).terms)
        return {"proposals": name_proposals(index, request.get("field"), request.get("raw"),
                                            request.get("bsdd"), request.get("ai"))}
    if op == "codelist-read":
        key = request["fileKey"]
        data = storage.get_bytes(key)
        with _workbook_slot():
            try:
                return codelist_import.read_table(request.get("fileName", key), data)
            except ValueError:
                raise
            except Exception as exc:
                raise ValueError(f"Could not read the file: {exc}") from exc
    if op == "codelist-build":
        mapping = dict(request["mapping"])
        if request.get("keepOtherColumns"):
            mapping["keepOther"] = True
        if mapping.get("code") is None or mapping.get("title") is None:
            raise ValueError("Choose the code column and the title column")
        return codelist_import.build_codes(request["rows"], request.get("headerRow", 0), mapping,
                                           request.get("hierarchy", "separator"), request.get("separator"))
    if op == "lines-read":
        # "Import lines" (review D-37): the sheet, number cells in the firm's format, and a column guess
        key = request["fileKey"]
        data = storage.get_bytes(key)
        with _workbook_slot():
            try:
                return line_import.read(request.get("fileName", key), data, request.get("numberFormat"))
            except ValueError:
                raise
            except Exception as exc:
                raise ValueError(f"Could not read the file: {exc}") from exc
    if op == "lines-build":
        return line_import.build(request["rows"], request.get("headerRow", 0), dict(request["mapping"]),
                                 request.get("numberFormat"), request.get("system"), request.get("kind") or "other",
                                 request.get("defaultUnit"))
    if op == "expr-check":
        if request["context"] not in {"line", "element", "building"}:
            raise ValueError("Unknown expression context")
        if "exprs" in request:
            # Several at once (QA BUG-030: the manual lines of one save): each one's problem, or null.
            exprs = request["exprs"]
            if not isinstance(exprs, list) or len(exprs) > EXPR_CHECKS_MAX or not all(isinstance(e, str) for e in exprs):
                raise ValueError(f"Give at most {EXPR_CHECKS_MAX} expressions, as text")
            results = [syntax_problem(e) for e in exprs]
            return {"ok": not any(results), "problems": [p for p in results if p], "results": results}
        expr = request["expr"]
        problem = syntax_problem(expr)
        return {"ok": problem is None, "problems": [problem] if problem else [], "readable": expr}
    if op == "item-text-sample":
        # The Library's "Reads as" and samples: the engine's own filling and number format (review B-13).
        items = request.get("items") or []
        if len(items) > ITEM_TEXT_SAMPLES_MAX:
            raise ValueError(f"At most {ITEM_TEXT_SAMPLES_MAX} item texts at once")
        evaluator = Expr()
        return {"results": [item_texts.sample(str(item.get("template", "")), evaluator, item.get("line"),
                                              item.get("filled"), item.get("filledFrom")) for item in items]}
    if op == "rename-param":
        doc, changes = item_texts.rename_param(request["doc"], request["from"], request["to"], request.get("library"))
        return {"doc": doc, "changes": changes}
    if op == "rename-id":
        # An item, calculated item or term id with its references, across the documents given (review D-35b).
        docs = request.get("docs")
        if not isinstance(docs, list) or len(docs) > RENAME_DOCS_MAX:
            raise ValueError(f"Give at most {RENAME_DOCS_MAX} documents")
        return {"results": id_rename.rename(request.get("what"), request.get("from"), request.get("to"), docs)}
    raise ValueError("Unknown RPC operation")
