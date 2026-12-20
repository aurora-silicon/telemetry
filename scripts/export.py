#!/usr/bin/env python3
"""Incrementally export private telemetry events to local disk."""

from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

DEFAULT_URL = "https://telemetry.aurorasilicon.org"
DEFAULT_TOKEN_ENV = "AURORA_TELEMETRY_EXPORT_TOKEN"


def load_token(token_env: str, token_file: str | None) -> str:
    if token_file:
        token = Path(token_file).read_text(encoding="utf-8").strip()
    else:
        token = os.environ.get(token_env, "").strip()
    if not token:
        source = f"file {token_file}" if token_file else f"env var {token_env}"
        raise SystemExit(f"error: export token is empty or unset ({source})")
    return token


def http_get(url: str, token: str, timeout: float) -> tuple[bytes, dict[str, str]]:
    req = urllib.request.Request(
        url,
        headers={
            "Authorization": f"Bearer {token}",
            "Accept": "application/json, application/x-ndjson",
            "User-Agent": "aurora-telemetry-export/1.0",
        },
        method="GET",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            headers = {k.lower(): v for k, v in resp.headers.items()}
            return resp.read(), headers
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace").strip()
        raise SystemExit(f"error: HTTP {exc.code} for {url}: {detail}") from None
    except urllib.error.URLError as exc:
        raise SystemExit(f"error: request failed for {url}: {exc.reason}") from None


def safe_dest_path(out_dir: Path, key: str) -> Path:
    parts = key.split("/")
    if not parts or parts[0] != "events" or any(p in ("", ".", "..") for p in parts):
        raise SystemExit(f"error: refusing unsafe object key from server: {key!r}")
    dest = (out_dir / Path(*parts)).resolve()
    root = out_dir.resolve()
    try:
        dest.relative_to(root)
    except ValueError:
        raise SystemExit(f"error: destination escapes output directory: {key!r}") from None
    return dest


def ensure_private_dir(path: Path) -> None:
    path.mkdir(parents=True, exist_ok=True, mode=0o700)
    os.chmod(path, 0o700)


def ensure_parent_dir(path: Path) -> None:
    if not path.exists():
        path.mkdir(parents=True, exist_ok=True, mode=0o700)
        os.chmod(path, 0o700)


def write_private_file_atomic(dest: Path, data: bytes) -> None:
    ensure_parent_dir(dest.parent)
    tmp_path = dest.with_name(f".{dest.name}.tmp.{os.getpid()}")
    try:
        fd = os.open(tmp_path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "wb") as fh:
            fh.write(data)
        os.chmod(tmp_path, 0o600)
        os.replace(tmp_path, dest)
    finally:
        if tmp_path.exists():
            tmp_path.unlink()


def next_cursor(value: object, seen: set[str]) -> str:
    if not isinstance(value, str) or not value or value in seen:
        raise SystemExit("error: missing or repeated export cursor")
    seen.add(value)
    return value


def sync_directory(
    base_url: str,
    token: str,
    out_dir: Path,
    event_type: str | None,
    date_str: str | None,
    page_limit: int,
    timeout: float,
) -> dict[str, int]:
    ensure_private_dir(out_dir)
    cursor: str | None = None
    seen: set[str] = set()
    downloaded = 0
    skipped = 0
    total = 0

    while True:
        params: dict[str, str] = {"limit": str(page_limit)}
        if event_type:
            params["type"] = event_type
        if date_str:
            params["date"] = date_str
        if cursor:
            params["cursor"] = cursor

        list_url = f"{base_url}/v1/export/events?{urllib.parse.urlencode(params)}"
        body, _ = http_get(list_url, token, timeout)
        page = json.loads(body.decode("utf-8"))

        if not isinstance(page.get("events"), list) or not isinstance(page.get("truncated"), bool):
            raise SystemExit("error: invalid export listing")
        for entry in page["events"]:
            key = entry["key"]
            expected_size = entry.get("size")
            if type(expected_size) is not int or expected_size < 0:
                raise SystemExit("error: invalid object size in export listing")
            total += 1
            dest = safe_dest_path(out_dir, key)
            if dest.exists() and dest.stat().st_size == expected_size:
                skipped += 1
                continue

            obj_url = f"{base_url}/v1/export/object?{urllib.parse.urlencode({'key': key})}"
            obj_bytes, _ = http_get(obj_url, token, timeout)
            if len(obj_bytes) != expected_size:
                raise SystemExit("error: downloaded object size differs from export listing")
            # Ensure intermediate directories created under out_dir stay 0700.
            rel_parents = dest.relative_to(out_dir.resolve()).parents
            for parent in reversed(list(rel_parents)[:-1]):
                ensure_private_dir(out_dir / parent)
            write_private_file_atomic(dest, obj_bytes)
            downloaded += 1

        if not page["truncated"]:
            break
        cursor = next_cursor(page.get("cursor"), seen)

    return {"downloaded": downloaded, "skipped": skipped, "total": total}


def export_ndjson(
    base_url: str,
    token: str,
    out_file: Path,
    event_type: str | None,
    date_str: str | None,
    page_limit: int,
    timeout: float,
) -> dict[str, int]:
    ensure_parent_dir(out_file.parent)
    tmp_path = out_file.with_name(f".{out_file.name}.tmp.{os.getpid()}")
    cursor: str | None = None
    seen: set[str] = set()
    lines = 0

    try:
        fd = os.open(tmp_path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "wb") as fh:
            while True:
                params: dict[str, str] = {"limit": str(min(page_limit, 500))}
                if event_type:
                    params["type"] = event_type
                if date_str:
                    params["date"] = date_str
                if cursor:
                    params["cursor"] = cursor

                url = f"{base_url}/v1/export/ndjson?{urllib.parse.urlencode(params)}"
                body, headers = http_get(url, token, timeout)
                count = body.count(b"\n")
                expected = headers.get("x-event-count")
                if expected != str(count) or (body and not body.endswith(b"\n")):
                    raise SystemExit("error: incomplete NDJSON export page")
                fh.write(body)
                lines += count
                if "x-next-cursor" not in headers:
                    break
                cursor = next_cursor(headers["x-next-cursor"], seen)
        os.chmod(tmp_path, 0o600)
        os.replace(tmp_path, out_file)
    finally:
        if tmp_path.exists():
            tmp_path.unlink()

    return {"events": lines}


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Export Aurora Silicon telemetry events privately to local disk.",
    )
    parser.add_argument(
        "--url",
        default=DEFAULT_URL,
        help=f"Telemetry collector base URL (default: {DEFAULT_URL})",
    )
    parser.add_argument(
        "--token-env",
        default=DEFAULT_TOKEN_ENV,
        help=f"Environment variable holding the Bearer export token (default: {DEFAULT_TOKEN_ENV})",
    )
    parser.add_argument(
        "--token-file",
        help="Path to a file containing the Bearer export token (overrides --token-env)",
    )
    parser.add_argument(
        "--type",
        dest="event_type",
        help="Filter by event type (e.g. gpubench, installer)",
    )
    parser.add_argument(
        "--date",
        help="Filter by UTC date YYYY-MM-DD (requires --type)",
    )
    parser.add_argument(
        "--out",
        type=Path,
        help="Directory to sync individual event JSON files into (incremental)",
    )
    parser.add_argument(
        "--ndjson",
        type=Path,
        help="Write matching events into a single NDJSON file instead of a directory tree",
    )
    parser.add_argument(
        "--limit",
        type=int,
        default=200,
        help="Page size per API request (default: 200)",
    )
    parser.add_argument(
        "--timeout",
        type=float,
        default=30.0,
        help="HTTP request timeout in seconds (default: 30)",
    )
    args = parser.parse_args(argv)
    if bool(args.out) == bool(args.ndjson):
        parser.error("specify exactly one of --out <dir> or --ndjson <file>")
    if args.date and not args.event_type:
        parser.error("--date requires --type")
    return args


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv if argv is not None else sys.argv[1:])
    token = load_token(args.token_env, args.token_file)
    base_url = args.url.rstrip("/")

    if args.out:
        summary = sync_directory(
            base_url=base_url,
            token=token,
            out_dir=args.out,
            event_type=args.event_type,
            date_str=args.date,
            page_limit=args.limit,
            timeout=args.timeout,
        )
    else:
        summary = export_ndjson(
            base_url=base_url,
            token=token,
            out_file=args.ndjson,
            event_type=args.event_type,
            date_str=args.date,
            page_limit=args.limit,
            timeout=args.timeout,
        )

    print(json.dumps({"ok": True, **summary}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
