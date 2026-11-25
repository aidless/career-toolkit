#!/usr/bin/env node
// career-toolkit eval set runner.
// Loads the REAL web/app.js via a DOM shim (load_app.js) and runs every case in cases.jsonl.
// mode "js" => evaluate the `verify` expression; true / "true" passes; false fails; any other
// value is compared strictly to `expected` (objects use JSON equality).
'use strict';
const fs = require('fs');
const path = require('path');
const { loadApp } = require('./load_app');
const { loadTrack, TRACK } = require('./load_track');
const { probe, src, ROOT } = require('./load_server');

// Extra helpers for cases that need the REAL track.js / server app.py rather than
// a copy of their logic. Existing mode:"js" assertions keep working unchanged.
const ENV = { loadTrack, probe, src, TRACK, ROOT };

function eq(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function run() {
  const api = loadApp();
  const casesFile = path.join(__dirname, 'cases.jsonl');
  const lines = fs.readFileSync(casesFile, 'utf8').split('\n').map(s => s.trim()).filter(Boolean);
  let pass = 0, fail = 0;
  const failures = [];
  const byAxis = {};
  for (const line of lines) {
    const c = JSON.parse(line);
    let got, ok;
    try {
      const fn = new Function('__CAREER_TEST__', '__EVAL__', c.verify); // eslint-disable-line no-new-func
      got = fn(api, ENV);
      // Every mode=js `verify` expression is written as an assertion: it returns true when
      // the real function matches the documented expectation, false when it does not.
      // `expected` is documentation of the underlying value, not the pass signal.
      if (c.mode === 'js') {
        ok = (got === true || got === 'true');
      } else {
        ok = eq(got, c.expected);
      }
    } catch (e) {
      got = 'THREW: ' + e.message;
      ok = false;
    }
    if (ok) { pass++; } else {
      fail++;
      failures.push({ id: c.id, axis: c.axis, expected: c.expected, got });
      byAxis[c.axis] = (byAxis[c.axis] || 0) + 1;
    }
  }
  const total = lines.length;
  console.log(`${pass}/${total} cases passed`);
  if (fail) {
    console.error('FAILURES:');
    for (const f of failures) {
      console.error(`  [${f.axis}] ${f.id}: expected ${JSON.stringify(f.expected)} got ${JSON.stringify(f.got)}`);
    }
    console.error('by axis:', Object.entries(byAxis).map(([k, v]) => `${k}: ${v}`).join(', '));
    process.exit(1);
  }
}

run();