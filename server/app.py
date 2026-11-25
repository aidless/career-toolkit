#!/usr/bin/env python3
"""Career toolkit telemetry API — Python stdlib only.

Endpoints:
  POST /api/event   ingest one metadata-only event
  GET  /api/stats   7-day UTC curve + per-tool usage/success + session count
  GET  /api/healthz liveness probe

Run: python3 app.py   (PORT default 8131; CAREER_EVENTS_DB, CAREER_RATE_LIMIT,
CAREER_BIND, CAREER_ACCESS_LOG optional)

Deliberately no Access-Control-Allow-Origin header: same-origin only. The PWA
posts JSON (non-simple request), so a cross-origin call fails its preflight.
"""

from __future__ import annotations

import json
import os
import re
import sqlite3
import threading
import time
from collections import deque
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

HERE = Path(__file__).resolve().parent
SCHEMA = HERE / "schema.sql"
DEFAULT_DB = HERE / "data" / "events.db"

EVENTS = frozenset({"page_view", "tool_use", "feedback"})
SESSION_RE = re.compile(r"^[A-Za-z0-9_-]{8,64}$")
MAX_BODY = 16 * 1024
MAX_META_STRING = 200
MAX_META_DEPTH = 20


class BadRequest(Exception):
    """Invalid client input -> HTTP 400."""


def utc_iso(value: datetime | None = None) -> str:
    """UTC ISO8601 with millisecond precision and a trailing Z."""
    value = value or datetime.now(timezone.utc)
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


@dataclass(frozen=True)
class Config:
    db_path: Path
    rate_limit: int = 60
    window: int = 60
    max_body: int = MAX_BODY


class RateLimiter:
    """Fixed-window-free sliding log per client IP."""

    def __init__(self, limit: int, window: int):
        self.limit = limit
        self.window = window
        self._hits: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    def allow(self, ip: str) -> bool:
        now = time.monotonic()
        with self._lock:
            hits = self._hits.setdefault(ip, deque())
            cutoff = now - self.window
            while hits and hits[0] <= cutoff:
                hits.popleft()
            if len(hits) >= self.limit:
                return False
            hits.append(now)
            return True


def init_db(config: Config) -> None:
    config.db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(config.db_path)
    try:
        conn.execute("PRAGMA journal_mode=WAL")
        conn.executescript(SCHEMA.read_text(encoding="utf-8"))
        conn.commit()
    finally:
        conn.close()


def _reject_constant(token: str) -> None:
    raise ValueError(f"non-finite number: {token}")


def _check_meta(value: object, depth: int = 0) -> None:
    """Reject any free-text string over 200 chars, at any nesting level."""
    if depth > MAX_META_DEPTH:
        raise BadRequest("meta nesting too deep")
    if isinstance(value, str):
        if len(value) > MAX_META_STRING:
            raise BadRequest("meta string exceeds 200 chars")
    elif isinstance(value, dict):
        for key, item in value.items():
            if not isinstance(key, str) or len(key) > MAX_META_STRING:
                raise BadRequest("bad meta key")
            _check_meta(item, depth + 1)
    elif isinstance(value, list):
        for item in value:
            _check_meta(item, depth + 1)
    elif value is not None and not isinstance(value, (bool, int, float)):
        raise BadRequest("bad meta value")


def validate(payload: object) -> tuple:
    """Return a row tuple for INSERT, or raise BadRequest."""
    if not isinstance(payload, dict):
        raise BadRequest("body must be a JSON object")

    event = payload.get("event")
    if not isinstance(event, str) or event not in EVENTS:
        raise BadRequest("bad event")

    session_id = payload.get("session_id")
    if not isinstance(session_id, str) or not SESSION_RE.fullmatch(session_id):
        raise BadRequest("bad session_id")

    tool = payload.get("tool")
    if tool is not None and (not isinstance(tool, str) or not tool or len(tool) > 128):
        raise BadRequest("bad tool")

    ok = payload.get("ok", False)
    if isinstance(ok, bool):
        ok = int(ok)
    elif not (isinstance(ok, int) and not isinstance(ok, bool) and ok in (0, 1)):
        raise BadRequest("bad ok")

    duration_ms = payload.get("duration_ms", 0)
    if isinstance(duration_ms, bool) or not isinstance(duration_ms, int) or duration_ms < 0:
        raise BadRequest("bad duration_ms")

    ts_raw = payload.get("ts")
    if ts_raw is None:
        ts = utc_iso()
    elif isinstance(ts_raw, str):
        try:
            parsed = datetime.fromisoformat(ts_raw.replace("Z", "+00:00"))
        except ValueError as exc:
            raise BadRequest("bad ts") from exc
        ts = utc_iso(parsed)
    else:
        raise BadRequest("bad ts")

    meta = payload.get("meta", {})
    if not isinstance(meta, dict):
        raise BadRequest("bad meta")
    _check_meta(meta)

    return (
        event,
        tool,
        ok,
        duration_ms,
        ts,
        session_id,
        json.dumps(meta, ensure_ascii=False, separators=(",", ":")),
    )


def read_stats(config: Config) -> dict:
    today = datetime.now(timezone.utc).date()
    days = [(today - timedelta(days=back)).isoformat() for back in range(6, -1, -1)]

    conn = sqlite3.connect(config.db_path, timeout=10)
    try:
        conn.row_factory = sqlite3.Row
        curve_rows = conn.execute(
            "SELECT substr(ts,1,10) AS day, event, COUNT(*) AS n "
            "FROM events WHERE substr(ts,1,10) >= ? GROUP BY day, event",
            (days[0],),
        ).fetchall()
        tool_rows = conn.execute(
            "SELECT tool, COUNT(*) AS uses, COALESCE(SUM(ok),0) AS successes "
            "FROM events WHERE event='tool_use' AND tool IS NOT NULL AND tool != '' "
            "GROUP BY tool ORDER BY uses DESC, tool"
        ).fetchall()
        total_sessions = conn.execute("SELECT COUNT(DISTINCT session_id) FROM events").fetchone()[0]
        last_event_ts = conn.execute("SELECT MAX(ts) FROM events").fetchone()[0]
    finally:
        conn.close()

    by_day: dict[str, dict] = {}
    for row in curve_rows:
        by_day.setdefault(row["day"], {})[row["event"]] = row["n"]
    daily = []
    for day in days:
        entry = {"date": day, "page_view": 0, "tool_use": 0, "feedback": 0}
        entry.update(by_day.get(day, {}))
        daily.append(entry)

    tools = []
    for row in tool_rows:
        uses = row["uses"]
        successes = row["successes"]
        tools.append(
            {
                "tool": row["tool"],
                "uses": uses,
                "ok": successes,
                "success_rate": round(successes / uses, 4) if uses else 0.0,
            }
        )

    return {
        "generated_at": utc_iso(),
        "daily": daily,
        "tools": tools,
        "total_sessions": total_sessions,
        "last_event_ts": last_event_ts,
    }


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "CareerTelemetry/1.0"

    def setup(self) -> None:
        super().setup()
        self.connection.settimeout(15)

    def log_message(self, fmt: str, *args) -> None:
        if os.environ.get("CAREER_ACCESS_LOG"):
            super().log_message(fmt, *args)

    def _send(self, status: int, obj: dict, headers: dict | None = None) -> None:
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for key, value in (headers or {}).items():
            self.send_header(key, value)
        self.end_headers()
        self.wfile.write(body)

    def _event(self) -> None:
        length_header = self.headers.get("Content-Length")
        if length_header is None or self.headers.get("Transfer-Encoding"):
            self.close_connection = True
            return self._send(400, {"ok": False, "error": "Content-Length required"}, {"Connection": "close"})
        try:
            length = int(length_header)
        except ValueError:
            self.close_connection = True
            return self._send(400, {"ok": False, "error": "bad Content-Length"}, {"Connection": "close"})
        if length <= 0 or length > self.server.config.max_body:
            self.close_connection = True
            return self._send(400, {"ok": False, "error": "body too large"}, {"Connection": "close"})

        raw = self.rfile.read(length)
        try:
            payload = json.loads(raw.decode("utf-8"), parse_constant=_reject_constant)
            row = validate(payload)
        except (BadRequest, ValueError, UnicodeDecodeError, RecursionError) as exc:
            return self._send(400, {"ok": False, "error": str(exc)})

        conn = sqlite3.connect(self.server.config.db_path, timeout=10)
        try:
            conn.execute("INSERT INTO events (event, tool, ok, duration_ms, ts, session_id, meta) "
                         "VALUES (?,?,?,?,?,?,?)", row)
            conn.commit()
        finally:
            conn.close()
        return self._send(200, {"ok": True})

    def _route(self) -> None:
        path = urlsplit(self.path).path
        if path.startswith("/api/") and path != "/api/healthz" and not self.server.limiter.allow(self.client_address[0]):
            self._send(429, {"ok": False, "error": "rate limit exceeded"}, {"Retry-After": "60"})
            return

        if self.command == "GET":
            if path == "/api/healthz":
                return self._send(200, {"ok": True, "status": "ok"})
            if path == "/api/stats":
                return self._send(200, read_stats(self.server.config))
            return self._send(404, {"ok": False, "error": "not found"})
        if self.command == "POST":
            if path == "/api/event":
                return self._event()
            return self._send(404, {"ok": False, "error": "not found"})
        return self._send(405, {"ok": False, "error": "method not allowed"})

    do_GET = _route
    do_POST = _route


def create_server(host: str = "127.0.0.1", port: int = 8131, config: Config | None = None) -> ThreadingHTTPServer:
    if config is None:
        config = Config(
            db_path=Path(os.environ.get("CAREER_EVENTS_DB", str(DEFAULT_DB))),
            rate_limit=int(os.environ.get("CAREER_RATE_LIMIT", "60")),
        )
    init_db(config)
    httpd = ThreadingHTTPServer((host, port), Handler)
    httpd.daemon_threads = True
    httpd.config = config
    httpd.limiter = RateLimiter(config.rate_limit, config.window)
    return httpd


def main() -> None:
    host = os.environ.get("CAREER_BIND", "127.0.0.1")
    port = int(os.environ.get("PORT", "8131"))
    httpd = create_server(host, port)
    print(f"career telemetry listening on http://{host}:{port} db={httpd.config.db_path}", flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()


if __name__ == "__main__":
    main()
