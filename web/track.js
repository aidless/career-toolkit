(function () {
  'use strict';

  /*
   * 隐私约定（硬性）：本 SDK 只上报元数据 —— 事件名、工具名、成功/失败、耗时、时间戳、
   * 会话 ID 和 meta 里的计数/状态。绝不读取或发送用户输入的文本内容：
   * JD、简历、STAR 四段、题目答案、输入框 DOM 文本一律不进入事件。
   */

  var ENDPOINT = 'api/event';           // 相对路径：页面在 /career/ 下解析为 /career/api/event（同源；无后端时静默降级）
  var QKEY = 'career-toolkit.event-queue';
  var SKEY = 'career-toolkit.session-id';
  var MAX_QUEUE = 50;
  var DAY = 24 * 60 * 60 * 1000;

  function get(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
  function put(key, val) { try { localStorage.setItem(key, val); } catch (e) {} }

  function sessionId() {
    var now = Date.now(), s = null;
    try { s = JSON.parse(get(SKEY) || 'null'); } catch (e) {}
    if (!s || typeof s.id !== 'string' || typeof s.ts !== 'number' || now - s.ts >= DAY || s.ts > now + 60000) {
      s = { id: 's-' + now.toString(36) + '-' + Math.random().toString(36).slice(2, 9), ts: now };
    } else {
      s.ts = now; // 24h 滚动窗口：每次活动顺延，连续 24h 无活动才换新 ID
    }
    put(SKEY, JSON.stringify(s));
    return s.id;
  }
  var SID = sessionId();

  function queue() {
    var q = [];
    try { var parsed = JSON.parse(get(QKEY) || 'null'); if (Array.isArray(parsed)) q = parsed; } catch (e) {}
    return q;
  }
  function save(q) { put(QKEY, JSON.stringify(q.slice(-MAX_QUEUE))); } // 超出 50 条丢弃最旧的

  function post(evt) {
    if (typeof fetch !== 'function') return Promise.reject(new Error('no fetch'));
    return fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(evt),
      keepalive: true
    }).then(function (res) { if (!res.ok) throw new Error('status ' + res.status); });
  }

  function emit(event, tool, ok, duration_ms, meta) {
    var evt = {
      event: event,
      tool: tool || null,
      ok: !!ok,
      duration_ms: duration_ms || 0,
      ts: Date.now(),
      session_id: SID,
      meta: meta || {}
    };
    post(evt).catch(function () { // 失败入队；不向用户报错
      var q = queue();
      q.push(evt);
      save(q);
    });
  }

  function flush() { // 下次加载重试队列
    var q = queue();
    if (!q.length) return;
    var sent = new Set(), done = 0;
    q.forEach(function (evt) {
      post(evt).then(function () { sent.add(JSON.stringify(evt)); }, function () {}).then(function () {
        if (++done !== q.length) return;
        save(queue().filter(function (e) { return !sent.has(JSON.stringify(e)); }));
      });
    });
  }

  window.AITrack = {
    pageView: function (meta) { emit('page_view', null, true, 0, meta); },
    toolUse: function (tool, ok, duration_ms, meta) { emit('tool_use', tool, ok, duration_ms, meta); },
    feedback: function (tool, vote) { emit('feedback', tool, vote === 'useful', 0, { vote: vote }); }
  };

  flush();
})();
