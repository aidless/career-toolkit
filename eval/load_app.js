#!/usr/bin/env node
// Load the REAL career-toolkit/web/app.js in a minimal DOM shim and expose window.__CAREER_TEST__.
// The eval set asserts against these exact functions the browser UI uses — no copied logic.
'use strict';
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const APP = path.resolve(__dirname, '../web/app.js');

function makeEl() {
  const el = {
    value: '', hidden: false, textContent: '', innerHTML: '', dataset: {},
    style: {}, className: '', checked: false,
    classList: { toggle() {}, add() {}, remove() {} },
    addEventListener() {}, appendChild() {}, remove() {},
    querySelector() { return null; }, querySelectorAll() { return []; },
    closest() { return { id: '' }; }, blur() {}
  };
  return el;
}

function loadApp() {
  const sandbox = {
    console,
    performance: { now: () => 0 },
    Math, Date, Set, Map, URL, String, Number, Array, RegExp, JSON, parseInt, parseFloat, isNaN,
    setTimeout: () => 0,
    fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve({}) }),
    navigator: { serviceWorker: { register: () => Promise.resolve() } },
    location: { href: 'https://wanxiangapp.xyz/career/', pathname: '/career/' },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} }
  };
  const doc = {
    head: makeEl(),
    createElement: () => makeEl(),
    getElementById: () => makeEl(),
    querySelector: () => null,
    querySelectorAll: () => []
  };
  sandbox.document = doc;
  sandbox.window = sandbox;       // app.js reads window.AITrack and writes window.__CAREER_TEST__
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(APP, 'utf8'), sandbox, { filename: APP });
  if (!sandbox.__CAREER_TEST__) throw new Error('app.js did not expose window.__CAREER_TEST__');
  return sandbox.__CAREER_TEST__;
}

module.exports = { loadApp, APP };

if (require.main === module) {
  const api = loadApp();
  console.log('loaded', APP, 'hooks:', Object.keys(api).join(','));
}
