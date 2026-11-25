#!/usr/bin/env python3
"""Selftest: boots the real ThreadingHTTPServer on a random port, exercises it
over HTTP, and removes every temporary database. Run: python3 selftest.py
"""

from __future__ import annotations

import contextlib
import http.client
import json
import tempfile
import threading
import unittest
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

import app


def iso_at(anchor: datetime, offset_days: int = 0) -> str:
    value = anchor + timedelta(days=offset_days)
    return value.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


@contextlib.contextmanager
def running_server(config: app.Config):
    httpd = app.create_server("127.0.0.1", 0, config)
    thread = threading.Thread(target=httpd.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True)
    thread.start()
    try:
        yield httpd.server_address[1]
    finally:
        httpd.shutdown()
        httpd.server_close()
        thread.join(timeout=5)


def call(port: int, method: str, path: str, payload: dict | None = None, raw: bytes | None = None):
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
    body = raw if raw is not None else (json.dumps(payload).encode("utf-8") if payload is not None else None)
    headers = {"Content-Type": "application/json"} if body is not None else {}
    conn.request(method, path, body=body, headers=headers)
    response = conn.getresponse()
    data = response.read()
    status, response_headers = response.status, dict(response.getheaders())
    conn.close()
    return status, response_headers, json.loads(data) if data else None


def sample_event(anchor: datetime, **overrides) -> dict:
    event = {
        "event": "page_view",
        "tool": None,
        "ok": True,
        "duration_ms": 42,
        "ts": iso_at(anchor),
        "session_id": "selftest-" + uuid.uuid4().hex[:12],
        "meta": {"source": "selftest"},
    }
    event.update(overrides)
    return event


class TelemetryApiTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._tmp = tempfile.TemporaryDirectory(prefix="career-selftest-")
        config = app.Config(db_path=Path(cls._tmp.name) / "events.db", rate_limit=60)
        cls._server = running_server(config)
        cls.port = cls._server.__enter__()

    @classmethod
    def tearDownClass(cls) -> None:
        cls._server.__exit__(None, None, None)
        cls._tmp.cleanup()

    def test_healthz_200(self) -> None:
        status, _, body = call(self.port, "GET", "/api/healthz")
        self.assertEqual(status, 200)
        self.assertTrue(body["ok"])

    def test_valid_event_written_and_visible_in_stats(self) -> None:
        anchor = datetime.now(timezone.utc)
        event = sample_event(
            anchor,
            event="tool_use",
            tool="resume-builder",
            ok=True,
            session_id="selftest-write-0001",
            meta={"note": "ok", "nested": {"n": 1}},
        )
        status, _, body = call(self.port, "POST", "/api/event", event)
        self.assertEqual((status, body), (200, {"ok": True}))

        status, _, stats = call(self.port, "GET", "/api/stats")
        self.assertEqual(status, 200)
        tools = {row["tool"]: row for row in stats["tools"]}
        self.assertEqual(tools["resume-builder"]["uses"], 1)
        self.assertEqual(tools["resume-builder"]["ok"], 1)
        self.assertEqual(tools["resume-builder"]["success_rate"], 1.0)
        self.assertGreaterEqual(stats["total_sessions"], 1)
        self.assertIsInstance(stats["last_event_ts"], str)
        self.assertTrue(stats["last_event_ts"].endswith("Z"))

    def test_invalid_event_returns_400(self) -> None:
        anchor = datetime.now(timezone.utc)
        bad_payloads = [
            sample_event(anchor, event="click"),
            sample_event(anchor, session_id="short"),
            sample_event(anchor, meta={"blob": "x" * 201}),
            sample_event(anchor, ok="yes"),
            sample_event(anchor, duration_ms=-1),
            sample_event(anchor, ts="not-a-date"),
        ]
        for payload in bad_payloads:
            with self.subTest(payload=payload):
                status, _, body = call(self.port, "POST", "/api/event", payload)
                self.assertEqual(status, 400)
                self.assertFalse(body["ok"])

    def test_body_over_16kb_returns_400(self) -> None:
        status, _, body = call(self.port, "POST", "/api/event", raw=b"x" * (16 * 1024 + 1))
        self.assertEqual(status, 400)
        self.assertIn("too large", body["error"])

    def test_seven_day_aggregation(self) -> None:
        anchor = datetime.now(timezone.utc)
        today = anchor.astimezone(timezone.utc).date()
        events = [
            sample_event(anchor, session_id="selftest-day-0001", ts=iso_at(anchor)),
            sample_event(anchor, session_id="selftest-day-0002", ts=iso_at(anchor)),
            sample_event(anchor, event="tool_use", tool="cover-letter", ok=False,
                         session_id="selftest-day-0003", ts=iso_at(anchor, -1)),
            sample_event(anchor, event="feedback", session_id="selftest-day-0004", ts=iso_at(anchor, -8)),
        ]
        for event in events:
            self.assertEqual(call(self.port, "POST", "/api/event", event)[0], 200)

        status, _, stats = call(self.port, "GET", "/api/stats")
        self.assertEqual(status, 200)
        daily = stats["daily"]
        self.assertEqual(len(daily), 7)
        self.assertEqual(
            [row["date"] for row in daily],
            [(today - timedelta(days=back)).isoformat() for back in range(6, -1, -1)],
        )
        self.assertEqual(daily[-1]["page_view"], 2)
        self.assertEqual(daily[-2]["tool_use"], 1)
        self.assertEqual(sum(row["feedback"] for row in daily), 0)  # 8-day-old event excluded

        tools = {row["tool"]: row for row in stats["tools"]}
        self.assertEqual(tools["cover-letter"]["uses"], 1)
        self.assertEqual(tools["cover-letter"]["success_rate"], 0.0)
        self.assertGreaterEqual(stats["total_sessions"], 4)

    def test_rate_limit_triggers_429(self) -> None:
        anchor = datetime.now(timezone.utc)
        with tempfile.TemporaryDirectory(prefix="career-ratelimit-") as directory:
            config = app.Config(db_path=Path(directory) / "limited.db", rate_limit=2, window=60)
            with running_server(config) as limited_port:
                codes = [
                    call(limited_port, "POST", "/api/event",
                         sample_event(anchor, session_id=f"ratelimit-{index:04d}"))[0]
                    for index in range(3)
                ]
                self.assertEqual(codes, [200, 200, 429])
                self.assertEqual(call(limited_port, "GET", "/api/healthz")[0], 200)

    def test_no_cors_header(self) -> None:
        status, headers, _ = call(self.port, "GET", "/api/stats")
        self.assertEqual(status, 200)
        self.assertNotIn("access-control-allow-origin", {key.lower() for key in headers})


if __name__ == "__main__":
    unittest.main(verbosity=2)
