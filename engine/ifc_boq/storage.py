"""Artifact storage shared by the engine transports.

`LocalStorage` (a folder: tests, the CLI, `npm run dev:engine-worker`) and `S3Storage` (a bucket with the
process's own credentials: a standalone worker) keep their place, but the API's workers use neither: every job
and storage rpc carries signed URLs for exactly the objects it reads and writes (review D-50), served by
`SignedUrlStorage`, so a worker container holds no storage credentials (`ENGINE_STORAGE=presigned`).
"""
from __future__ import annotations

import gzip
import json
import re
import shutil
import time
import urllib.error
import urllib.request
from collections.abc import Callable, Iterator, Mapping
from contextlib import AbstractContextManager, contextmanager
from pathlib import Path
from tempfile import NamedTemporaryFile
from typing import IO, Any, BinaryIO, NoReturn, Protocol, cast


class Storage(Protocol):
    def open(self, key: str) -> AbstractContextManager[BinaryIO]: ...
    def exists(self, key: str) -> bool: ...
    def get_bytes(self, key: str) -> bytes: ...
    def put_bytes(self, key: str, data: bytes) -> None: ...
    def put_file(self, key: str, source: Path) -> None: ...


def validate_key(key: str) -> None:
    if not all(re.fullmatch(r"[a-zA-Z0-9._-]+", part) and part not in {".", ".."}
               for part in key.split("/")):
        raise ValueError("Invalid storage key")


class LocalStorage:
    def __init__(self, root: Path):
        self.root = root.resolve()

    def _path(self, key: str) -> Path:
        validate_key(key)
        target = (self.root / key).resolve()
        if not target.is_relative_to(self.root):
            raise ValueError("Storage key leaves the configured root")
        return target

    def open(self, key: str) -> BinaryIO:
        return self._path(key).open("rb")

    def exists(self, key: str) -> bool:
        return self._path(key).is_file()

    def get_bytes(self, key: str) -> bytes:
        return self._path(key).read_bytes()

    @contextmanager
    def _writer(self, key: str) -> Iterator[IO[bytes]]:
        target = self._path(key)
        target.parent.mkdir(parents=True, exist_ok=True)
        with NamedTemporaryFile(dir=target.parent, delete=False) as stream:
            temp = Path(stream.name)
            try:
                with stream:
                    yield stream
                temp.replace(target)
            finally:
                temp.unlink(missing_ok=True)

    def put_bytes(self, key: str, data: bytes) -> None:
        with self._writer(key) as stream:
            stream.write(data)

    def put_file(self, key: str, source: Path) -> None:
        with source.open("rb") as src, self._writer(key) as dst:
            shutil.copyfileobj(src, dst)


class S3Storage:
    def __init__(self, bucket: str, *, endpoint_url: str | None = None):
        import boto3

        self.bucket = bucket
        self.client = boto3.client("s3", endpoint_url=endpoint_url)

    @contextmanager
    def open(self, key: str) -> Iterator[BinaryIO]:
        validate_key(key)
        stream = self.client.get_object(Bucket=self.bucket, Key=key)["Body"]
        try:
            yield stream
        finally:
            stream.close()

    def exists(self, key: str) -> bool:
        from botocore.exceptions import ClientError

        validate_key(key)
        try:
            self.client.head_object(Bucket=self.bucket, Key=key)
        except ClientError as exc:
            if exc.response["ResponseMetadata"]["HTTPStatusCode"] == 404:
                return False
            raise
        return True

    def get_bytes(self, key: str) -> bytes:
        with self.open(key) as stream:
            return stream.read()

    def put_bytes(self, key: str, data: bytes) -> None:
        validate_key(key)
        self.client.put_object(Bucket=self.bucket, Key=key, Body=data)

    def put_file(self, key: str, source: Path) -> None:
        validate_key(key)
        self.client.upload_file(str(source), self.bucket, key)


class StorageDenied(PermissionError):
    """A storage key this job may not touch: outside its signed URLs (a bug or a forged input: not retried), or
    no signed URLs at all on a worker without storage of its own (retried: the API signs the next attempt)."""

    def __init__(self, message: str, *, retryable: bool = False):
        super().__init__(message)
        self.retryable = retryable


class NoStorage:
    """`ENGINE_STORAGE=presigned`: the worker has no storage of its own and refuses a job without signed URLs."""

    def _refuse(self, key: str) -> NoReturn:
        raise StorageDenied(f"This worker reads and writes storage only through a job's signed URLs ({key})",
                            retryable=True)

    def open(self, key: str) -> AbstractContextManager[BinaryIO]:
        self._refuse(key)

    def exists(self, key: str) -> bool:
        self._refuse(key)
        return False

    def get_bytes(self, key: str) -> bytes:
        self._refuse(key)
        return b""

    def put_bytes(self, key: str, data: bytes) -> None:
        self._refuse(key)

    def put_file(self, key: str, source: Path) -> None:
        self._refuse(key)


Transport = Callable[[urllib.request.Request, float], Any]


def _urlopen(request: urllib.request.Request, timeout: float) -> Any:
    return urllib.request.urlopen(request, timeout=timeout)  # http(s) only: checked by SignedUrlStorage


class SignedUrlStorage:
    """Storage through the signed URLs the API sent with one job or rpc (review D-50): `get` maps each key the
    job reads to a signed GET URL, `put` each key it writes to a signed PUT URL. Any other key is refused
    (`StorageDenied`), so a job reaches its own inputs and outputs and nothing else of the bucket.

    A signature is checked when a request starts, and the API signs for longer than the job's time limit, so a
    job that is still running never meets an expired URL (`StorageGrants.java`). Connection failures and 5xx
    answers are tried again (as boto3 did); a 404 is `FileNotFoundError`, as for `LocalStorage`."""

    ATTEMPTS = 3
    TIMEOUT_S = 120.0

    def __init__(self, grant: Mapping[str, Any], *, transport: Transport | None = None):
        if not isinstance(grant, Mapping):
            raise ValueError("storage: expected an object of signed URLs")
        tables: list[dict[str, str]] = []
        for verb in ("get", "put"):
            table = grant.get(verb) or {}
            if not isinstance(table, Mapping):
                raise ValueError(f"storage.{verb}: expected an object of key -> URL")
            for key, url in table.items():
                validate_key(key)
                if not isinstance(url, str) or not url.lower().startswith(("https://", "http://")):
                    raise ValueError(f"storage.{verb}: a signed URL must be http(s)")
            tables.append(dict(table))
        self._get, self._put = tables
        self._transport = transport or _urlopen

    def _url(self, table: dict[str, str], key: str, verb: str) -> str:
        validate_key(key)
        url = table.get(key)
        if url is None:
            raise StorageDenied(f"The job may not {verb} {key}: it is not among the job's signed URLs")
        return url

    def _send(self, method: str, url: str, key: str, body: Callable[[], Any] | None = None,
              headers: Mapping[str, str] | None = None) -> Any:
        for attempt in range(1, self.ATTEMPTS + 1):
            request = urllib.request.Request(url, data=body() if body else None, method=method,
                                             headers=dict(headers or {}))
            try:
                return self._transport(request, self.TIMEOUT_S)
            except urllib.error.HTTPError as exc:
                exc.close()
                if exc.code == 404:
                    raise FileNotFoundError(key) from exc
                if exc.code < 500 or attempt == self.ATTEMPTS:
                    raise OSError(f"Storage answered {exc.code} to {method} {key}") from exc
            except (urllib.error.URLError, ConnectionError, TimeoutError) as exc:
                if attempt == self.ATTEMPTS:
                    raise OSError(f"Storage unreachable for {method} {key}: {exc}") from exc
            time.sleep(0.5 * 2 ** (attempt - 1))
        raise AssertionError("unreachable")

    @contextmanager
    def open(self, key: str) -> Iterator[BinaryIO]:
        response = self._send("GET", self._url(self._get, key, "read"), key)
        try:
            yield response
        finally:
            response.close()

    def exists(self, key: str) -> bool:
        try:
            response = self._send("GET", self._url(self._get, key, "read"), key, headers={"Range": "bytes=0-0"})
        except FileNotFoundError:
            return False
        response.close()
        return True

    def get_bytes(self, key: str) -> bytes:
        with self.open(key) as stream:
            return stream.read()

    def _upload(self, key: str, body: Callable[[], Any], size: int) -> None:
        # Content-Length always: S3 refuses a chunked PUT (no x-amz-decoded-content-length on a signed URL).
        response = self._send("PUT", self._url(self._put, key, "write"), key, body,
                              {"Content-Type": "application/octet-stream", "Content-Length": str(size)})
        response.close()

    def put_bytes(self, key: str, data: bytes) -> None:
        self._upload(key, lambda: data, len(data))

    def put_file(self, key: str, source: Path) -> None:
        streams: list[BinaryIO] = []

        def body() -> BinaryIO:
            while streams:
                streams.pop().close()
            streams.append(source.open("rb"))
            return streams[-1]

        try:
            self._upload(key, body, source.stat().st_size)
        finally:
            for stream in streams:
                stream.close()


def granted(grant: Any, fallback: Storage) -> Storage:
    """The storage a job or rpc uses: its own signed URLs when the API sent them (`storage`), else the
    worker's configured storage (a folder in tests and the CLI)."""
    return fallback if grant is None else SignedUrlStorage(grant)


def read_json_gzip(storage: Storage, key: str) -> dict[str, Any]:
    with storage.open(key) as stream, gzip.GzipFile(fileobj=stream) as decoded:
        return cast("dict[str, Any]", json.load(decoded))


def write_json_gzip(storage: Storage, key: str, doc: dict[str, Any]) -> None:
    with NamedTemporaryFile(delete=False) as stream:
        temp = Path(stream.name)
    try:
        # Level 6: a third of level 9's time for a few percent more bytes (TF-134).
        with gzip.open(temp, "wt", encoding="utf-8", compresslevel=6) as stream:
            json.dump(doc, stream, ensure_ascii=False, allow_nan=False)
        storage.put_file(key, temp)
    finally:
        temp.unlink(missing_ok=True)
