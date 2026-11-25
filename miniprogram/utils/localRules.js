// 本地规则引擎（离线演示用）——规则对齐 PWA career-toolkit/web/app.js：
//   JD 词频 / 简历检查清单 / STAR 模板 / 模拟面试题库。
// 全部为规则与模板实现，不是 LLM 推理；纯本地计算，不联网、不上传输入。
'use strict';

// ---------- 工具 1：JD 关键词提取（停用词 + 词频，无语义） ----------
var STOP_EN = new Set(['the', 'and', 'for', 'with', 'from', 'this', 'that', 'these', 'those', 'you',
  'your', 'our', 'are', 'was', 'were', 'will', 'have', 'has', 'had', 'can', 'should', 'must',
  'job', 'role', 'work', 'working', 'team', 'teams', 'year', 'years', 'experience', 'skill',
  'skills', 'required', 'require', 'preferred', 'ability', 'good', 'knowledge', 'strong',
  'etc', 'about', 'into', 'more', 'need', 'needs', 'using', 'use', 'based', 'plus', 'min',
  'max', 'who', 'what', 'when', 'where', 'how', 'all', 'any', 'own']);
var STOP_CN = new Set(['熟悉', '掌握', '了解', '具备', '优先', '负责', '参与', '完成', '要求',
  '职责', '岗位', '工作', '经验', '能力', '相关', '公司', '团队', '业务', '项目', '以及',
  '并且', '其他', '以上', '我们', '你的', '能够', '希望', '录用']);
var CN_TERMS = new Set(['机器学习', '深度学习', '强化学习', '自然语言处理', '计算机视觉',
  '推荐系统', '搜索引擎', '数据科学', '数据挖掘', '数据分析', '产品设计', '用户研究',
  '产品经理', '算法工程师', '后端开发', '前端开发', '分布式系统', '分布式', '微服务',
  '高并发', '高可用', '负载均衡', '缓存', '数据库', '关系型数据库', '数据仓库',
  '实时计算', '离线计算', '特征工程', '模型训练', '模型推理', '大模型', '多模态',
  '信号处理', '嵌入式', '系统架构', '架构设计', '性能优化', '问题排查', '项目管理',
  '敏捷开发', '单元测试', '云原生', '网络安全', '操作系统', '计算机网络', '数据结构',
  '算法', '论文', '专利', '用户增长', '商业分析', 'A/B测试']);

function bump(map, key) { map.set(key, (map.get(key) || 0) + 1); }

function extractKeywords(text) {
  var words = new Map();
  var bigrams = new Map();
  (String(text).match(/[A-Za-z][A-Za-z0-9+#.]*/g) || []).forEach(function (raw) {
    var w = raw.toLowerCase().replace(/\.+$/, '');
    if (w.length >= 2 && !STOP_EN.has(w)) bump(words, w);
  });
  (String(text).match(/[\u4e00-\u9fff]+/g) || []).forEach(function (run) {
    var i = 0;
    while (i < run.length) {
      var hit = 0;
      for (var len = Math.min(6, run.length - i); len >= 2; len--) {
        var term = run.slice(i, i + len);
        if (CN_TERMS.has(term)) { bump(words, term); hit = len; break; }
      }
      i += hit || 1;
    }
    for (var j = 0; j < run.length - 1; j++) {
      var pair = run.slice(j, j + 2);
      if (!STOP_CN.has(pair)) bump(bigrams, pair);
    }
  });
  // 内置词表之外的中文：只有重复出现的 2-gram 才计入
  var known = Array.from(words.keys());
  bigrams.forEach(function (count, pair) {
    if (count >= 2 && !words.has(pair) && !known.some(function (t) { return t.indexOf(pair) >= 0; })) {
      bump(words, pair);
    }
  });
  return Array.from(words.entries()).sort(function (a, b) { return b[1] - a[1]; }).slice(0, 15);
}

// ---------- 工具 2：简历检查清单 ----------
var ACTION = /(负责|主导|设计|开发|优化|搭建|实现|分析|推动|落地|构建|完成|交付|牵头|改进|迁移|上线|led|built|designed|developed|improved|optimized)/i;

function diagnose(text) {
  text = String(text);
  var lines = text.split(/\n+/).map(function (s) { return s.trim(); }).filter(Boolean);
  var quantified = (text.match(/\d+(?:\.\d+)?\s*(?:%|％|倍|万|千|亿|人|次|天|小时|分钟|秒|ms|QPS|个|条|项|台|元)/gi) || []).length;
  var actionLines = lines.filter(function (line) {
    return ACTION.test(line.replace(/^[•\-*·\d.、\s]+/, '').slice(0, 12));
  }).length;
  var contact = /[\w.+-]+@[\w-]+\.[\w.-]+/.test(text) || /1[3-9]\d{9}/.test(text);
  var len = text.trim().length;
  var star = [/(背景|场景|当时|难点|问题)/, /(目标|任务|负责|需要)/,
    /(方案|行动|实施|采取|推动|实现)/, /(结果|效果|提升|下降|达成)/]
    .filter(function (re) { return re.test(text); }).length;
  return [
    { name: '联系方式', pass: contact, why: contact ? '检测到邮箱或手机号' : '未检测到邮箱或手机号（邮箱格式或 11 位手机号）' },
    { name: '量化成果', pass: quantified >= 2, why: '检出 ' + quantified + ' 处“数字+单位”，建议至少 2 处' },
    { name: '动词开头', pass: actionLines >= 2, why: '有 ' + actionLines + ' 条以动作动词起句，建议至少 2 条' },
    { name: '篇幅合理', pass: len >= 300 && len <= 3000, why: '当前 ' + len + ' 字，建议 300–3000 字' },
    { name: 'STAR 要素', pass: star >= 3, why: '命中 ' + star + '/4 类要素关键词' }
  ];
}

// ---------- 工具 3：STAR 模板组装 ----------
function cleanPart(s) { return String(s).trim().replace(/[。.!?！？；;]+$/, ''); }

function assembleStar(parts) {
  var s = cleanPart(parts.s), t = cleanPart(parts.t), a = cleanPart(parts.a), r = cleanPart(parts.r);
  return '在这个项目中，' + s + '。面对这样的任务，我需要' + t + '。行动上，' + a + '。最终，' + r + '。';
}

// ---------- 工具 4：模拟面试题库 ----------
var BANK = {
  backend: [
    '讲讲 TCP 三次握手与四次挥手，为什么挥手需要四次？',
    '数据库索引失效的常见场景有哪些？',
    '如何设计一个高并发的秒杀系统？',
    '缓存穿透、击穿、雪崩的区别与应对？',
    '事务 ACID 与隔离级别，MySQL 默认级别是什么？',
    '进程、线程与协程的区别，协程适合什么场景？',
    '线上接口 P99 延迟突然升高，你如何排查？',
    '如何设计一个支持水平扩容的短链服务？'
  ],
  algorithm: [
    'Self-attention 的计算复杂度是多少，有哪些优化思路？',
    '解释过拟合与欠拟合，以及常见正则化手段。',
    'BatchNorm 与 LayerNorm 的区别，为什么 Transformer 用后者？',
    '梯度消失与梯度爆炸分别怎么产生，如何缓解？',
    '类别极度不平衡的二分类，如何选指标与建模？',
    '简述 LoRA 的原理与参数量估算方式。',
    'RAG 与微调如何取舍，怎么评估检索质量？',
    '如何统计数组中出现频率最高的 K 个元素，复杂度是多少？'
  ],
  product: [
    '如何拆解一个新用户留存下降的问题？',
    '需求评审时研发说做不了，你怎么推进？',
    '如何为一个新功能定义成功指标？',
    'A/B 实验样本量不足时怎么办？',
    '讲一个你推翻自己原方案的例子。',
    '用户反馈很多但转化率没变，怎么判断优先级？',
    '竞品上线了某功能，我们要不要跟？',
    '如何给不同角色写同一份 PRD 的摘要？'
  ],
  data: [
    'SQL 中 row_number、rank、dense_rank 有什么区别？',
    '如何做一次埋点需求的设计与验收？',
    '维度建模中事实表与维度表的区别？',
    '数据口径不一致时如何定位问题？',
    '如何用 SQL 计算次日留存率？',
    '什么是辛普森悖论，举一个业务例子。',
    '离线指标涨了但线上没涨，可能原因有哪些？',
    'Spark 数据倾斜如何发现与处理？'
  ]
};

var ROLE_LABELS = { backend: '后端开发', algorithm: '算法 / 机器学习', product: '产品', data: '数据' };
var ROLE_KEYS = ['backend', 'algorithm', 'product', 'data'];

function shuffle(a) {
  for (var i = a.length - 1; i > 0; i--) {
    var j = Math.floor(Math.random() * (i + 1)), tmp = a[i];
    a[i] = a[j]; a[j] = tmp;
  }
  return a;
}

function pickQuestions(role, count) {
  var pool = BANK[role] || BANK.backend;
  return shuffle(pool.slice()).slice(0, count || 5);
}

// ---------- 统一入口：按 id 分派到本地规则 ----------
function compareOffers(textA, textB) {
  function parse(text) {
    var out = { monthly: 0, months: 12, signing: 0, equity4y: 0, multiplier: 1, unknown: [] };
    var keys = [
      ['signing', ['签字费', '签约金', 'signing']],
      ['equity4y', ['股票四年', '期权四年', '股票', '期权', 'equity']],
      ['multiplier', ['月薪倍数', '薪资倍数', '倍数', 'multiplier']],
      ['months', ['年终月数', '年终', '月数', 'months']],
      ['monthly', ['月基', '月薪', 'base', 'monthly']]
    ];
    String(text || '').split(/\r?\n/).forEach(function (line) {
      var m = line.match(/^\s*([^:：\d-]+?)\s*[:：]?\s*(-?[0-9]+(?:\.[0-9]+)?)\s*$/);
      if (!m) { if (line.trim()) out.unknown.push(line.trim()); return; }
      var label = m[1].trim(), value = parseFloat(m[2]), hit = false;
      keys.some(function (pair) {
        return pair[1].some(function (k) {
          if (label.indexOf(k) !== -1) { out[pair[0]] = value; hit = true; return true; }
          return false;
        });
      });
      if (!hit) out.unknown.push(line.trim());
    });
    return out;
  }
  function round2(n) { return Math.round(n * 100) / 100; }
  var a = parse(textA), b = parse(textB);
  var bad = [];
  [['A', a], ['B', b]].forEach(function (pair) {
    var o = pair[1], name = pair[0];
    if (!(o.monthly > 0) || o.monthly > 1e7) bad.push(name + ' 月薪需在 0 到 10000000 之间');
    if (!(o.months >= 0) || o.months > 24) bad.push(name + ' 年终月数需在 0 到 24 之间');
    if (o.signing < 0 || o.signing > 1e8) bad.push(name + ' 签字费数值越界');
    if (o.equity4y < 0 || o.equity4y > 1e9) bad.push(name + ' 股票四年数值越界');
    if (!(o.multiplier > 0) || o.multiplier > 10) bad.push(name + ' 月薪倍数需在 0 到 10 之间');
  });
  if (bad.length) return { tool: 'offer', ok: false, errors: bad };
  function calc(o) {
    var monthly = o.monthly * o.multiplier;
    return {
      effectiveMonthly: round2(monthly),
      annualCash: round2(monthly * (12 + o.months) + o.signing),
      cash4y: round2(monthly * (12 + o.months) * 4 + o.signing * 4),
      total4y: round2(monthly * (12 + o.months) * 4 + o.signing * 4 + o.equity4y)
    };
  }
  var ca = calc(a), cb = calc(b);
  return {
    tool: 'offer', ok: true,
    a: Object.assign({}, a, ca), b: Object.assign({}, b, cb),
    annualDiff: round2(ca.annualCash - cb.annualCash),
    total4yDiff: round2(ca.total4y - cb.total4y),
    annualWinner: ca.annualCash === cb.annualCash ? 'tie' : ca.annualCash > cb.annualCash ? 'A' : 'B',
    total4yWinner: ca.total4y === cb.total4y ? 'tie' : ca.total4y > cb.total4y ? 'A' : 'B'
  };
}

function run(id, payload) {
  payload = payload || {};
  var text = String(payload.text || '');
  if (id === 'jd') {
    var list = extractKeywords(text);
    return { tool: 'jd', keywords: list, chars: text.trim().length };
  }
  if (id === 'resume') {
    var checks = diagnose(text);
    var passed = checks.filter(function (c) { return c.pass; }).length;
    return { tool: 'resume', checks: checks, score: passed * 20 };
  }
  if (id === 'star') {
    var keys = ['s', 't', 'a', 'r'];
    var missing = keys.filter(function (k) { return !String(payload[k] || '').trim(); });
    if (missing.length) {
      return { tool: 'star', missing: missing.map(function (k) { return k.toUpperCase(); }).join('、') };
    }
    var narrative = assembleStar(payload);
    return { tool: 'star', narrative: narrative, chars: narrative.length };
  }
  if (id === 'quiz') {
    var role = BANK[payload.role] ? payload.role : 'backend';
    return { tool: 'quiz', role: role, roleLabel: ROLE_LABELS[role], questions: pickQuestions(role, payload.count) };
  }
  if (id === 'offer') return compareOffers(payload.textA, payload.textB);
  return { tool: id, error: 'unknown tool: ' + id };
}

// 结果 → 纯文本（供结果页复制 / 后端兜底输出）
function toPlainText(result) {
  if (!result || result.error) return String((result && result.error) || '没有可展示的结果。');
  if (result.tool === 'jd') {
    if (!result.keywords.length) return '未命中内置词表的关键词；可检查输入，或补充行业词后重试。';
    return '顶部关键词（词频降序）:\n' + result.keywords.map(function (p) {
      return '· ' + p[0] + ' ×' + p[1];
    }).join('\n') + '\n扫描 ' + result.chars + ' 字符 · 命中 ' + result.keywords.length + ' 个关键词 · 规则提取，非 LLM';
  }
  if (result.tool === 'resume') {
    return '简历诊断 ' + result.score + ' / 100\n' + result.checks.map(function (c) {
      return (c.pass ? 'PASS ' : 'WARN ') + c.name + '：' + c.why;
    }).join('\n') + '\n5 项规则清单 · 通过项 ×20 分 · 不是语义评价';
  }
  if (result.tool === 'star') {
    if (result.missing) return '还有 ' + result.missing + ' 段未填写。';
    return result.narrative + '\n叙述字数：' + result.chars + ' 字 · 模板拼接，非 AI 生成';
  }
  if (result.tool === 'quiz') {
    return result.roleLabel + ' · 模拟面试题（' + result.questions.length + ' 道）\n' +
      result.questions.map(function (q, i) { return (i + 1) + '. ' + q; }).join('\n') +
      '\n本地固定题库随机抽取';
  }
  if (result.tool === 'offer') {
    if (!result.ok) return '无法对比。' + result.errors.join('；');
    return '税前口径 Offer 对比\n项目            A            B\n折算月薪      ' + result.a.effectiveMonthly + '      ' + result.b.effectiveMonthly +
      '\n年现金      ' + result.a.annualCash + '      ' + result.b.annualCash +
      '\n四年现金    ' + result.a.cash4y + '      ' + result.b.cash4y +
      '\n四年含股票  ' + result.a.total4y + '      ' + result.b.total4y +
      '\n年现金较高 ' + result.annualWinner + '，四年合计较高 ' + result.total4yWinner + '。不含税、不折股票流动性。';
  }
  return '暂不支持该结果类型。';
}

module.exports = {
  run: run,
  extractKeywords: extractKeywords,
  diagnose: diagnose,
  assembleStar: assembleStar,
  pickQuestions: pickQuestions,
  compareOffers: compareOffers,
  toPlainText: toPlainText,
  ROLE_KEYS: ROLE_KEYS,
  ROLE_LABELS: ROLE_LABELS
};