"""Review D-50: a worker without storage credentials runs every job through the signed URLs the API sends with
it (`SignedUrlStorage`), and a key outside them is refused.

`Bucket` stands in for S3 behind signed URLs: a local HTTP server where each URL is an unguessable token for
one method on one key, so a request the API did not sign is answered 403 exactly as the storage would."""
import gzip
import json
import secrets
import threading
import urllib.error
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
from threading import Event

import pytest
from conftest import DUPLEX
from fastapi.testclient import TestClient

from ifc_boq import presets, worker_http, worker_queue
from ifc_boq.storage import LocalStorage, NoStorage, SignedUrlStorage, StorageDenied, read_json_gzip, write_json_gzip
from ifc_boq.worker import execute

PARSE_OUTPUTS = ("parsed.json.gz", "meshes.npz", "geometry.glb", "scene.json")


class Bucket:
    def __init__(self, root):
        self.files = LocalStorage(root)
        self.signed: dict[str, tuple[str, str]] = {}
        self.requests: list[tuple[str, str, int]] = []     # (method, key or "?", status)
        bucket = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def _answer(self, status, body=b""):
                self.send_response(status)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def _signed(self, method):
                token = self.path.lstrip("/").split("?")[0]
                method_and_key = bucket.signed.get(token)
                if method_and_key is None or method_and_key[0] != method:
                    bucket.requests.append((method, "?", 403))
                    self._answer(403, b"SignatureDoesNotMatch")
                    return None
                return method_and_key[1]

            def do_GET(self):
                key = self._signed("GET")
                if key is None:
                    return
                if not bucket.files.exists(key):
                    bucket.requests.append(("GET", key, 404))
                    self._answer(404, b"NoSuchKey")
                    return
                data = bucket.files.get_bytes(key)
                status = 200
                if self.headers.get("Range") == "bytes=0-0":
                    data, status = data[:1], 206
                bucket.requests.append(("GET", key, status))
                self._answer(status, data)

            def do_PUT(self):
                key = self._signed("PUT")
                if key is None:
                    return
                if self.headers.get("Content-Length") is None or self.headers.get("Transfer-Encoding"):
                    bucket.requests.append(("PUT", key, 411))       # S3 refuses a chunked upload to a signed URL
                    self._answer(411, b"MissingContentLength")
                    return
                bucket.files.put_bytes(key, self.rfile.read(int(self.headers["Content-Length"])))
                bucket.requests.append(("PUT", key, 200))
                self._answer(200)

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.base = f"http://127.0.0.1:{self.server.server_address[1]}"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def sign(self, method, key):
        token = secrets.token_hex(12)
        self.signed[token] = (method, key)
        return f"{self.base}/{token}?X-Amz-Expires=3600"

    def grant(self, reads=(), writes=()):
        return {"get": {key: self.sign("GET", key) for key in reads},
                "put": {key: self.sign("PUT", key) for key in writes}}

    def refused(self):
        return [request for request in self.requests if request[2] in (403, 411)]


@pytest.fixture
def bucket(tmp_path, monkeypatch):
    """The bucket, and a worker set up as the pilot's: `ENGINE_STORAGE=presigned` and no storage credentials."""
    for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN", "ENGINE_S3_ENDPOINT"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("ENGINE_STORAGE", "presigned")
    monkeypatch.delenv(worker_http.TOKEN_ENV, raising=False)
    worker_http.storage.cache_clear()
    created = Bucket(tmp_path / "bucket")
    yield created
    created.server.shutdown()
    worker_http.storage.cache_clear()


def envelope(kind, data, prefix, grant=None):
    job = {"jobId": kind + "-1", "type": kind, "orgId": "o", "attempt": 1, "contract": "1", "input": data,
           "outputPrefix": prefix}
    return job if grant is None else {**job, "storage": grant}


def test_parse_run_and_export_run_through_signed_urls_only(bucket):
    """The three ways a job runs on the pilot and locally: the HTTP worker's parse in a child process
    (`execute_isolated`, D-45), a run in the HTTP worker's process, and an export in a queue worker's child
    (`worker_queue._execute`), each with nothing but its signed URLs."""
    assert isinstance(worker_http.storage(), NoStorage)
    source = "orgs/o/uploads/v/source.ifc"
    bucket.files.put_file(source, DUPLEX)

    prefix = "orgs/o/models/v/p/attempt-1/"
    parse = envelope("parse", {"modelVersionId": "v", "sourceKey": source, "fileName": DUPLEX.name}, prefix,
                     bucket.grant([source], [prefix + name for name in PARSE_OUTPUTS]))
    with TestClient(worker_http.app) as client:
        events = [json.loads(line) for line in client.post("/jobs/parse", json=parse).text.splitlines()]
    parsed = events[-1]
    assert parsed["status"] == "succeeded", parsed
    artifacts = parsed["output"]["artifacts"]
    assert sorted(artifacts.values()) == sorted(prefix + name for name in PARSE_OUTPUTS)
    assert all(bucket.files.exists(key) for key in artifacts.values())

    rules, _ = presets.load_rule_set("as-modelled")
    run_prefix = "orgs/o/runs/r/attempt-1/"
    run = envelope("run", {"models": [{"id": "v", "fileName": DUPLEX.name, **artifacts}], "ruleSet": {"doc": rules},
                           "dictionaries": [presets.load_dictionary("global-seed")], "export": {"xlsx": True}},
                   run_prefix, bucket.grant([artifacts["parsedKey"], artifacts["meshesKey"]],
                                            [run_prefix + "result.json.gz", run_prefix + "boq.xlsx"]))
    ran = execute(run, worker_http.storage())
    assert ran["status"] == "succeeded", ran
    result_key = ran["output"]["resultKey"]
    assert read_json_gzip(bucket.files, result_key)["lines"]
    assert bucket.files.get_bytes(ran["output"]["xlsxKey"]).startswith(b"PK")

    export_prefix = "orgs/o/exports/e/attempt-1/"
    export = envelope("export_xlsx", {"resultKey": result_key, "meta": {"boq": "Tender"}}, export_prefix,
                      bucket.grant([result_key], [export_prefix + "export.xlsx"]))
    finished = []

    class Result:
        def __init__(self, value):
            self.value = value

        def fetchone(self):
            return [self.value]

    class Connection:
        def execute(self, sql, params):
            if "queue_finish" in sql:
                finished.append(params[3].obj)
                return Result(True)
            return Result("active")

    worker_queue._execute(Connection(), "w", export, Event(), 300)
    assert finished and finished[0]["status"] == "succeeded", finished
    assert bucket.files.get_bytes(finished[0]["output"]["fileKey"]).startswith(b"PK")
    assert not bucket.refused(), bucket.refused()
    assert {method for method, _, _ in bucket.requests} == {"GET", "PUT"}


def test_a_key_outside_the_signed_urls_is_refused(bucket):
    """A run whose URLs leave out its model fails `storage_denied`, not retried (the API and the engine disagree,
    or the input was forged), and asks the storage for nothing; a job without URLs at all on a worker without
    storage is retried, so the API signs the next attempt."""
    rules, _ = presets.load_rule_set("as-modelled")
    job = {"models": [{"id": "v", "parsedKey": "orgs/other/models/x/parsed.json.gz"}], "ruleSet": {"doc": rules}}
    prefix = "orgs/o/runs/r/attempt-1/"
    denied = execute(envelope("run", job, prefix, bucket.grant(["orgs/o/models/v/parsed.json.gz"], [prefix + "result.json.gz"])),
                     worker_http.storage())
    assert denied["status"] == "failed" and denied["error"]["code"] == "storage_denied", denied
    assert denied["error"]["retryable"] is False
    assert "orgs/other/models/x/parsed.json.gz" in denied["error"]["message"]
    assert bucket.requests == []

    unsigned = execute(envelope("run", job, prefix), worker_http.storage())
    assert unsigned["error"]["code"] == "storage_denied" and unsigned["error"]["retryable"] is True, unsigned

    # A signed URL the storage does not honour (here: signed for GET, used to write) is the storage's 403.
    url = bucket.sign("GET", "orgs/o/x.json")
    forged = SignedUrlStorage({"put": {"orgs/o/x.json": url}})
    with pytest.raises(OSError, match="403"):
        forged.put_bytes("orgs/o/x.json", b"{}")
    assert not bucket.files.exists("orgs/o/x.json")


def test_storage_rpcs_read_through_their_signed_url(bucket, duplex_parsed):
    key = "orgs/o/models/v/p/attempt-1/parsed.json.gz"
    write_json_gzip(bucket.files, key, duplex_parsed)
    with TestClient(worker_http.app) as client:
        names = client.post("/rpc/names", json={"parsedKey": key, "storage": bucket.grant([key])})
        assert names.status_code == 200 and names.json()["names"], names.text
        other = client.post("/rpc/names", json={"parsedKey": key, "storage": bucket.grant(["orgs/o/elsewhere.json.gz"])})
        assert other.status_code == 403
        assert client.post("/rpc/names", json={"parsedKey": key}).status_code == 403   # no URL, no storage of its own
        bucket.files.put_bytes("orgs/o/uploads/lines.csv", b"Code;Title\nA.01;Walls\n")
        lines = client.post("/rpc/lines-read", json={"fileKey": "orgs/o/uploads/lines.csv", "fileName": "lines.csv",
                                                     "storage": bucket.grant(["orgs/o/uploads/lines.csv"])})
        assert lines.status_code == 200, lines.text
        bad = client.post("/rpc/names", json={"parsedKey": key, "storage": {"get": {key: "file:///etc/passwd"}}})
        assert bad.status_code == 422
    assert not [r for r in bucket.requests if r[1] != "?" and r[1] not in (key, "orgs/o/uploads/lines.csv")]


class Stub:
    """A transport that answers from a list, recording the requests."""

    def __init__(self, *answers):
        self.answers = list(answers)
        self.requests = []

    def __call__(self, request, timeout):
        body = request.data.read() if hasattr(request.data, "read") else request.data
        self.requests.append((request.get_method(), request.full_url, dict(request.header_items()), body))
        answer = self.answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return BytesIO(answer)


def http_error(code):
    return urllib.error.HTTPError("https://storage.test/x", code, "error", {}, BytesIO(b""))


def test_signed_url_storage_checks_its_urls_and_retries_what_storage_may_answer_later(tmp_path, monkeypatch):
    monkeypatch.setattr("ifc_boq.storage.time.sleep", lambda seconds: None)
    for grant in ({"get": {"a/b": "file:///etc/passwd"}}, {"get": {"../a": "https://s.test/x"}}, {"put": ["a"]}, ["a"]):
        with pytest.raises(ValueError):
            SignedUrlStorage(grant)

    stub = Stub(http_error(503), urllib.error.URLError("reset"), gzip.compress(b'{"ok": true}'))
    storage = SignedUrlStorage({"get": {"a/r.json.gz": "https://s.test/get"}}, transport=stub)
    assert read_json_gzip(storage, "a/r.json.gz") == {"ok": True}
    assert [r[0] for r in stub.requests] == ["GET"] * 3
    with pytest.raises(StorageDenied):
        storage.get_bytes("a/other.json.gz")
    with pytest.raises(StorageDenied):
        storage.put_bytes("a/r.json.gz", b"x")          # signed to read, not to write

    missing = SignedUrlStorage({"get": {"a/m": "https://s.test/m"}}, transport=Stub(http_error(404), http_error(404)))
    with pytest.raises(FileNotFoundError):
        missing.get_bytes("a/m")
    assert missing.exists("a/m") is False
    with pytest.raises(OSError, match="403"):
        SignedUrlStorage({"get": {"a/x": "https://s.test/x"}}, transport=Stub(http_error(403))).get_bytes("a/x")

    source = tmp_path / "meshes.npz"
    source.write_bytes(b"0123456789")
    stub = Stub(http_error(500), b"")
    SignedUrlStorage({"put": {"a/meshes.npz": "https://s.test/put"}}, transport=stub).put_file("a/meshes.npz", source)
    (_, _, headers, first), (method, url, _, second) = stub.requests
    assert method == "PUT" and url == "https://s.test/put" and first == second == b"0123456789"   # sent again whole
    assert headers["Content-length"] == "10" and headers["Content-type"] == "application/octet-stream"
