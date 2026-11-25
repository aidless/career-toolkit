#!/usr/bin/env node
// Real-server probes for eval cases. Each kind boots career-toolkit/server/app.py
// in a fresh Python process on an ephemeral port with a temporary SQLite DB,
// sends real HTTP requests, and returns the parsed responses. Nothing in the
// product code is copied or modified.
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SERVER = path.join(ROOT, 'server');

const PYTHON_PROBE = [
  'import sys, json, tempfile, threading, http.client',
  'from pathlib import Path',
  'import app',
  '',
  "kind = sys.argv[1]",
  "tmp = tempfile.TemporaryDirectory(prefix='career-eval-')",
  "cfg = app.Config(db_path=Path(tmp.name) / 'e.db', rate_limit=(2 if kind == 'ratelimit' else 60), window=60)",
  "httpd = app.create_server('127.0.0.1', 0, cfg)",
  "thread = threading.Thread(target=httpd.serve_forever, kwargs={'poll_interval': 0.05}, daemon=True)",
  'thread.start()',
  'port = httpd.server_address[1]',
  '',
  'def call(method, path, payload=None, raw=None):',
  "    conn = http.client.HTTPConnection('127.0.0.1', port, timeout=5)",
  "    body = raw if raw is not None else (json.dumps(payload).encode('utf-8') if payload is not None else None)",
  "    headers = {'Content-Type': 'application/json'} if body is not None else {}",
  '    conn.request(method, path, body=body, headers=headers)',
  '    response = conn.getresponse()',
  '    data = response.read()',
  "    result = {'status': response.status, 'headers': {k.lower(): v for k, v in response.getheaders()},",
  "             'body': json.loads(data.decode('utf-8')) if data else None}",
  '    conn.close()',
  '    return result',
  '',
  'def event(**overrides):',
  "    item = {'event': 'page_view', 'tool': None, 'ok': True, 'duration_ms': 7,",
  "            'ts': app.utc_iso(), 'session_id': 'evalsession0001', 'meta': {'source': 'eval'}}",
  '    item.update(overrides)',
  '    return item',
  '',
  'try:',
  "    if kind == 'healthz':",
  "        result = call('GET', '/api/healthz')",
  "    elif kind == 'stats':",
  "        result = call('GET', '/api/stats')",
  "    elif kind == 'valid':",
  "        posted = call('POST', '/api/event', event(event='tool_use', tool='jd', ok=True, meta={'count': 3}))",
  "        result = {'posted': posted, 'stats': call('GET', '/api/stats')}",
  "    elif kind == 'invalid':",
  "        bad = [event(event='click'), event(session_id='abc'),",
  "               event(meta={'blob': 'x' * 201}), event(ok='yes'),",
  "               event(duration_ms=-1), event(ts='not-a-date')]",
  "        result = {'results': [call('POST', '/api/event', item) for item in bad]}",
  "    elif kind == 'oversize':",
  "        result = call('POST', '/api/event', raw=b'x' * (16 * 1024 + 1))",
  "    elif kind == 'ratelimit':",
  "        codes = [call('POST', '/api/event', event(session_id='evalrate%04d' % i))['status'] for i in range(3)]",
  "        limited = call('POST', '/api/event', event(session_id='evalrate9999'))",
  "        result = {'codes': codes, 'limited': limited, 'health': call('GET', '/api/healthz')['status']}",
  "    elif kind == 'cors':",
  "        result = call('GET', '/api/stats')",
  '    else:',
  "        result = {'error': 'unknown kind'}",
  'finally:',
  '    httpd.shutdown()',
  '    httpd.server_close()',
  '    thread.join(timeout=2)',
  '    tmp.cleanup()',
  '',
  'print(json.dumps(result))'
].join('\n');

function probe(kind) {
  const raw = execFileSync('python3', ['-c', PYTHON_PROBE, kind], {
    cwd: SERVER,
    encoding: 'utf8',
    timeout: 20000,
    maxBuffer: 4 * 1024 * 1024
  });
  return JSON.parse(raw);
}

function src(relativePath) {
  return fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
}

module.exports = { probe, src, ROOT, SERVER };

if (require.main === module) {
  console.log(JSON.stringify(probe('healthz')));
}
