#!/usr/bin/env node
// Load the REAL career-toolkit/web/track.js in a controlled browser shim.
// The shim records the exact HTTP bodies track.js sends and makes fetch settle
// synchronously, so failure/queue assertions stay deterministic and synchronous.
'use strict';

const fs = require('fs');
const vm = require('vm');
const path = require('path');

const TRACK = path.resolve(__dirname, '../web/track.js');
const SID_KEY = 'career-toolkit.session-id';
const QUEUE_KEY = 'career-toolkit.event-queue';

// Minimal Promise-like thenable used only by the SDK under test. Unlike native
// promises it settles in the same call stack, which lets cases inspect the
// queue immediately after emit() without turning verify into an async function.
function thenable(state, value) {
  function settle(fn, arg) {
    try {
      return thenable('fulfilled', fn(arg));
    } catch (error) {
      return thenable('rejected', error);
    }
  }
  return {
    then(onFulfilled, onRejected) {
      if (state === 'fulfilled') return onFulfilled ? settle(onFulfilled, value) : this;
      return onRejected ? settle(onRejected, value) : this;
    },
    catch(onRejected) {
      return this.then(null, onRejected);
    }
  };
}

function loadTrack(options) {
  const opts = options || {};
  const RealDate = Date;
  let now = typeof opts.now === 'number' ? opts.now : 1770000000000;

  function FakeDate(...args) {
    return new RealDate(...(args.length ? args : [now]));
  }
  FakeDate.now = () => now;
  FakeDate.parse = RealDate.parse;
  FakeDate.UTC = RealDate.UTC;
  FakeDate.prototype = RealDate.prototype;

  const store = Object.assign({}, opts.storage || {});
  const events = [];
  const calls = [];
  const noFetch = opts.noFetch === true;
  const failFetch = opts.failFetch === true;

  const sandbox = {
    console,
    Math,
    JSON,
    Set,
    Map,
    Array,
    Object,
    String,
    Number,
    Boolean,
    RegExp,
    Error,
    Date: FakeDate,
    setTimeout: () => 0,
    navigator: { serviceWorker: { register: () => Promise.resolve() } },
    localStorage: opts.throwingStorage ? {
      getItem() { throw new Error('storage denied'); },
      setItem() { throw new Error('storage denied'); },
      removeItem() { throw new Error('storage denied'); }
    } : {
      getItem(key) {
        return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null;
      },
      setItem(key, value) { store[key] = String(value); },
      removeItem(key) { delete store[key]; }
    }
  };

  if (!noFetch) {
    sandbox.fetch = function (url, init) {
      calls.push({ url, init });
      let body = null;
      try { body = JSON.parse(init.body); } catch (error) { body = null; }
      events.push(body);
      return thenable('fulfilled', failFetch
        ? { ok: false, status: 503 }
        : { ok: true, status: 200 });
    };
  }

  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(TRACK, 'utf8'), sandbox, { filename: TRACK });

  return {
    api: sandbox.AITrack,
    store,
    events,
    calls,
    sidKey: SID_KEY,
    queueKey: QUEUE_KEY,
    setNow(value) { now = value; },
    now() { return now; }
  };
}

module.exports = { loadTrack, TRACK, SID_KEY, QUEUE_KEY };

if (require.main === module) {
  const loaded = loadTrack();
  loaded.api.pageView({ path: '/career/' });
  console.log('loaded', TRACK, 'events:', loaded.events.length);
}
