import http.server
import json
import stat
import subprocess
import sys
import tempfile
import threading
import unittest
import urllib.parse
from pathlib import Path
from unittest.mock import patch

from scripts import export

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
            self.send_header("X-Event-Count", str(len(EVENTS)))
            self.end_headers()
            self.wfile.write(body)
            return

        self.send_response(404)
        self.end_headers()


class ExportIntegrityTest(unittest.TestCase):
    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.out = Path(tmp.name)
        self.snapshot = self.out / "events.ndjson"
        self.snapshot.write_bytes(b'{"previous":true}\n')

    def test_short_object_preserves_previous_copy(self) -> None:
        key, body = next(iter(EVENTS.items()))
        dest = self.out / key
        dest.parent.mkdir(parents=True)
        dest.write_bytes(b"previous")
        listing = {"events": [{"key": key, "size": len(body)}], "truncated": False}
        with (
            patch(
                "scripts.export.http_get",
                side_effect=[(json.dumps(listing).encode(), {}), (body[:-1], {})],
            ),
            self.assertRaisesRegex(SystemExit, "size"),
        ):
            export.sync_directory("http://test", TOKEN, self.out, None, None, 1, 1)
        self.assertEqual(dest.read_bytes(), b"previous")
        self.assertEqual(list(dest.parent.iterdir()), [dest])

    def test_invalid_listing_cannot_report_a_successful_sync(self) -> None:
        for listing in [
            {"truncated": False},
            {"events": []},
            {"events": [{"key": next(iter(EVENTS))}], "truncated": False},
        ]:
            with (
                self.subTest(listing=listing),
                patch("scripts.export.http_get", return_value=(json.dumps(listing).encode(), {})),
                self.assertRaisesRegex(SystemExit, "listing"),
            ):
                export.sync_directory("http://test", TOKEN, self.out, None, None, 1, 1)

    def test_truncated_listing_requires_a_new_cursor(self) -> None:
        for cursors in [[None], ["one", "two", "one"]]:
            pages = [
                (json.dumps({"events": [], "truncated": True, "cursor": c}).encode(), {})
                for c in cursors
            ]
            with (
                self.subTest(cursors=cursors),
                patch("scripts.export.http_get", side_effect=pages),
                self.assertRaisesRegex(SystemExit, "cursor"),
            ):
                export.sync_directory("http://test", TOKEN, self.out, None, None, 1, 1)

    def test_bad_second_page_preserves_snapshot_and_removes_temp_file(self) -> None:
        first = (b"{}\n", {"x-event-count": "1", "x-next-cursor": "one"})
        for second in [
            (b"{}\n", {"x-event-count": "2"}),
            (b"{}\n{", {"x-event-count": "1"}),
            (b"", {"x-event-count": "1"}),
            (b"{}\n", {"x-event-count": "invalid"}),
            (b"", {}),
            first,
        ]:
            with (
                self.subTest(page=second),
                patch("scripts.export.http_get", side_effect=[first, second]),
                self.assertRaises(SystemExit),
            ):
                export.export_ndjson("http://test", TOKEN, self.snapshot, None, None, 1, 1)
            self.assertEqual(self.snapshot.read_bytes(), b'{"previous":true}\n')
            self.assertEqual(list(self.out.iterdir()), [self.snapshot])

    def test_empty_export_is_valid(self) -> None:
        with patch("scripts.export.http_get", return_value=(b"", {"x-event-count": "0"})):
            result = export.export_ndjson("http://test", TOKEN, self.snapshot, None, None, 1, 1)
        self.assertEqual(result, {"events": 0})
        self.assertEqual(self.snapshot.read_bytes(), b"")

    def test_complete_pages_replace_snapshot_in_order(self) -> None:
        pages = [
            (b'{"a":1}\n', {"x-event-count": "1", "x-next-cursor": "a+b"}),
            (b'{"b":2}\n', {"x-event-count": "1"}),
        ]
        with patch("scripts.export.http_get", side_effect=pages) as get:
            result = export.export_ndjson("http://test", TOKEN, self.snapshot, None, None, 1, 1)
        self.assertIn("cursor=a%2Bb", get.call_args.args[0])
        self.assertEqual(result, {"events": 2})
        self.assertEqual(self.snapshot.read_bytes(), b'{"a":1}\n{"b":2}\n')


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
