import http.server
import json
import os
from pathlib import Path
import stat
import subprocess
import sys
import tempfile
import threading
import unittest
import urllib.parse

EVENTS = {
    "events/gpubench/2026-12-13/20261213T060000000Z-aaaa1111bbbb2222.json": (
        json.dumps(
            {
                "id": "20261213T060000000Z-aaaa1111bbbb2222",
                "received_at": "2026-12-13T06:00:00.000Z",
                "type": "gpubench",
                "data": {"score": 42},
            }
        )
        + "\n"
    ).encode("utf-8"),
    "events/installer/2026-12-13/20261213T060100000Z-cccc3333dddd4444.json": (
        json.dumps(
            {
                "id": "20261213T060100000Z-cccc3333dddd4444",
                "received_at": "2026-12-13T06:01:00.000Z",
                "type": "installer",
                "data": {"outcome": "success"},
            }
        )
        + "\n"
    ).encode("utf-8"),
}

TOKEN = "test-export-token-0123456789abcdef"


class MockExportHandler(http.server.BaseHTTPRequestHandler):
    def log_message(self, format: str, *args: object) -> None:
        return

    def do_GET(self) -> None:
        if self.headers.get("Authorization") != f"Bearer {TOKEN}":
            self.send_response(401)
            self.end_headers()
            self.wfile.write(b'{"ok":false,"error":"unauthorized"}')
            return

        parsed = urllib.parse.urlparse(self.path)
        params = urllib.parse.parse_qs(parsed.query)

        if parsed.path == "/v1/export/events":
            items = [
                {"key": k, "size": len(v), "uploaded": "2026-12-13T06:00:00.000Z"}
                for k, v in sorted(EVENTS.items())
            ]
            body = json.dumps(
                {"ok": True, "events": items, "truncated": False, "cursor": None}
            ).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(body)
            return

        if parsed.path == "/v1/export/object":
            key = params.get("key", [""])[0]
            if key not in EVENTS:
                self.send_response(404)
                self.end_headers()
                return
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(EVENTS[key])
            return

        if parsed.path == "/v1/export/ndjson":
            body = b"".join(EVENTS[k] for k in sorted(EVENTS))
            self.send_response(200)
            self.send_header("Content-Type", "application/x-ndjson")
            self.end_headers()
            self.wfile.write(body)
            return

        self.send_response(404)
        self.end_headers()


class ExportScriptTest(unittest.TestCase):
    def setUp(self) -> None:
        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), MockExportHandler)
        self.port = self.server.server_address[1]
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.script = Path(__file__).resolve().parents[1] / "scripts" / "export.py"

    def tearDown(self) -> None:
        self.server.shutdown()
        self.server.server_close()

    def test_directory_sync_is_incremental(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            out_dir = Path(tmp) / "dump"
            token_file = Path(tmp) / "token"
            token_file.write_text(TOKEN + "\n", encoding="utf-8")

            first = subprocess.run(
                [
                    sys.executable,
                    str(self.script),
                    "--url",
                    f"http://127.0.0.1:{self.port}",
                    "--token-file",
                    str(token_file),
                    "--out",
                    str(out_dir),
                ],
                check=True,
                capture_output=True,
                text=True,
            )
            self.assertEqual(
                json.loads(first.stdout),
                {"ok": True, "downloaded": 2, "skipped": 0, "total": 2},
            )
            self.assertEqual(stat.S_IMODE(out_dir.stat().st_mode), 0o700)
            for key, raw in EVENTS.items():
                dest = out_dir / key
                self.assertEqual(dest.read_bytes(), raw)
                self.assertEqual(stat.S_IMODE(dest.stat().st_mode), 0o600)
                self.assertEqual(stat.S_IMODE(dest.parent.stat().st_mode), 0o700)

            second = subprocess.run(
                [
                    sys.executable,
                    str(self.script),
                    "--url",
                    f"http://127.0.0.1:{self.port}",
                    "--token-file",
                    str(token_file),
                    "--out",
                    str(out_dir),
                ],
                check=True,
                capture_output=True,
                text=True,
            )
            self.assertEqual(
                json.loads(second.stdout),
                {"ok": True, "downloaded": 0, "skipped": 2, "total": 2},
            )

    def test_ndjson_export(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            out_file = Path(tmp) / "events.ndjson"
            token_file = Path(tmp) / "token"
            token_file.write_text(TOKEN, encoding="utf-8")

            res = subprocess.run(
                [
                    sys.executable,
                    str(self.script),
                    "--url",
                    f"http://127.0.0.1:{self.port}",
                    "--token-file",
                    str(token_file),
                    "--ndjson",
                    str(out_file),
                ],
                check=True,
                capture_output=True,
                text=True,
            )
            self.assertEqual(json.loads(res.stdout), {"ok": True, "events": 2})
            self.assertEqual(stat.S_IMODE(out_file.stat().st_mode), 0o600)
            lines = out_file.read_text(encoding="utf-8").strip().splitlines()
            self.assertEqual(len(lines), 2)


if __name__ == "__main__":
    unittest.main()
