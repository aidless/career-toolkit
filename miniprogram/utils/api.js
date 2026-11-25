// 工具调用入口：优先请求【需后端】ECS 上的 Python 服务，失败回退本地规则。
'use strict';
var localRules = require('./localRules');

// 默认指向已部署的 ECS 路径 /career/api（线上五路由实测 200）。
// 更换域名时可在小程序内 wx.setStorageSync('career_api_base', 'https://新域名/career/api') 覆盖。
var DEFAULT_API_BASE = 'https://wanxiangapp.xyz/career/api';
var API_BASE_KEY = 'career_api_base';
var TIMEOUT_MS = 2500;

function getApiBase() {
  try {
    var custom = wx.getStorageSync(API_BASE_KEY);
    if (custom && typeof custom === 'string' && custom.length) return custom.replace(/\/+$/, '');
  } catch (e) {}
  return DEFAULT_API_BASE;
}

// 【需后端】POST /tool/<id>。隐私约定：只发匿名元数据（工具 id、文本长度、字段名、时间戳），
// 不上传用户输入的原文；若后端将来要做原文语义计算，须先取得用户同意并同步更新“我的”页数据说明。
function remoteRun(id, payload) {
  return new Promise(function (resolve, reject) {
    if (typeof wx === 'undefined' || !wx.request) { reject(new Error('wx.request unavailable')); return; }
    var meta = {
      id: id,
      chars: String(payload.text || '').length,
      fields: Object.keys(payload).filter(function (k) { return !!payload[k]; }),
      ts: Date.now()
    };
    wx.request({
      url: getApiBase() + '/tool/' + encodeURIComponent(id),
      method: 'POST',
      data: meta,
      timeout: TIMEOUT_MS,
      success: function (res) {
        if (res.statusCode === 200 && res.data && res.data.ok !== false && res.data.result) {
          resolve({ result: res.data.result, source: 'backend' });
        } else {
          reject(new Error('unexpected backend response'));
        }
      },
      fail: function (err) { reject(err); }
    });
  });
}

// 本地兜底：永远可用，保证未接后端也能完整演示四个工具；Offer 对比在 PWA 中提供。
function localRun(id, payload) {
  return { result: localRules.run(id, payload), source: 'local' };
}

function runTool(id, payload) {
  payload = payload || {};
  var t0 = Date.now();
  return remoteRun(id, payload).catch(function () {
    return localRun(id, payload);
  }).then(function (out) {
    out.elapsedMs = Date.now() - t0;
    return out;
  });
}

module.exports = { API_BASE: DEFAULT_API_BASE, getApiBase: getApiBase, runTool: runTool };