(function () {
  'use strict';

  // track.js loads before this file; the no-op fallback keeps the page working if it is missing.
  var T = window.AITrack || { pageView: function () {}, toolUse: function () {}, feedback: function () {} };
  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function ms(t0) { return Math.round(performance.now() - t0); }

  // PWA wiring from JS: index.html intentionally has exactly one <link> (style.css).
  var manifestLink = document.createElement('link');
  manifestLink.rel = 'manifest';
  manifestLink.href = new URL('./manifest.json', location.href).href;
  document.head.appendChild(manifestLink);
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register(new URL('./sw.js', location.href).href).catch(function () {});
  }
  T.pageView({ path: location.pathname });

  // ---- tab switching ----
  document.querySelectorAll('.tab').forEach(function (btn) {
    btn.addEventListener('click', function () {
      document.querySelectorAll('.tab').forEach(function (b) { b.classList.toggle('active', b === btn); });
      document.querySelectorAll('.panel').forEach(function (p) {
        p.classList.toggle('active', p.dataset.panel === btn.dataset.tab);
      });
    });
  });

  document.querySelectorAll('.feedback button').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var box = btn.closest('.feedback');
      T.feedback(box.id.replace('-feedback', ''), btn.dataset.vote);
      btn.blur();
    });
  });
  function showFeedback(tool) { $(tool + '-feedback').hidden = false; }

  // ---- tool 1: JD keyword extraction (stopwords + frequency, no semantics) ----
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
    (text.match(/[A-Za-z][A-Za-z0-9+#.]*/g) || []).forEach(function (raw) {
      var w = raw.toLowerCase().replace(/\.+$/, '');
      if (w.length >= 2 && !STOP_EN.has(w)) bump(words, w);
    });
    (text.match(/[\u4e00-\u9fff]+/g) || []).forEach(function (run) {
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
    // Fallback for Chinese outside the built-in lexicon: only repeated 2-grams count.
    var known = Array.from(words.keys());
    bigrams.forEach(function (count, pair) {
      if (count >= 2 && !words.has(pair) && !known.some(function (t) { return t.indexOf(pair) >= 0; })) {
        bump(words, pair);
      }
    });
    return Array.from(words.entries()).sort(function (a, b) { return b[1] - a[1]; }).slice(0, 15);
  }

  $('jd-run').addEventListener('click', function () {
    var t0 = performance.now();
    var text = $('jd-input').value;
    var list = extractKeywords(text);
    var chars = text.trim().length;
    if (chars === 0 || list.length === 0) {
      $('jd-result').innerHTML = '<h3>结果</h3><p class="hint">' +
        (chars === 0 ? '请先粘贴 JD 文本。' : '未命中内置词表的关键词；可检查输入，或补充行业词后重试。') + '</p>';
      T.toolUse('jd', false, ms(t0), { reason: chars === 0 ? 'empty' : 'no_match' });
    } else {
      $('jd-result').innerHTML = '<h3>顶部关键词 <span class="hint">（词频降序）</span></h3><div class="chips">' +
        list.map(function (p) {
          return '<span class="chip">' + esc(p[0]) + '<span class="count">×' + p[1] + '</span></span>';
        }).join('') + '</div><p class="meta">扫描 ' + chars + ' 字符 · 命中 ' + list.length +
        ' 个关键词 · 规则提取，非 LLM</p>';
      T.toolUse('jd', true, ms(t0), { count: list.length });
    }
    $('jd-result').hidden = false;
    showFeedback('jd');
  });

  // ---- tool 2: resume checklist ----
  var ACTION = /(负责|主导|设计|开发|优化|搭建|实现|分析|推动|落地|构建|完成|交付|牵头|改进|迁移|上线|led|built|designed|developed|improved|optimized)/i;

  function diagnose(text) {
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

  $('resume-run').addEventListener('click', function () {
    var t0 = performance.now();
    var text = $('resume-input').value;
    if (!text.trim()) {
      $('resume-result').innerHTML = '<h3>结果</h3><p class="hint">请先粘贴简历文本。</p>';
      T.toolUse('resume', false, ms(t0), { reason: 'empty' });
    } else {
      var checks = diagnose(text);
      var passed = checks.filter(function (c) { return c.pass; }).length;
      var score = passed * 20;
      $('resume-result').innerHTML = '<h3>诊断结果 <span class="score">' + score + '</span><span class="hint"> / 100</span></h3>' +
        checks.map(function (c) {
          return '<div class="check"><span class="badge ' + (c.pass ? 'pass' : 'warn') + '">' +
            (c.pass ? 'PASS' : 'WARN') + '</span><div><div class="name">' + esc(c.name) +
            '</div><div class="why">' + esc(c.why) + '</div></div></div>';
        }).join('') + '<p class="meta">5 项规则清单 · 通过项 ×20 分 · 不是语义评价</p>';
      T.toolUse('resume', true, ms(t0), { score: score });
    }
    $('resume-result').hidden = false;
    showFeedback('resume');
  });

  // ---- tool 3: STAR template assembly ----
  function cleanPart(s) { return s.trim().replace(/[。.!?！？；;]+$/, ''); }

  $('star-run').addEventListener('click', function () {
    var t0 = performance.now();
    var keys = ['s', 't', 'a', 'r'];
    var parts = keys.map(function (k) { return $('star-' + k).value; });
    var missing = keys.filter(function (k, i) { return !parts[i].trim(); });
    if (missing.length) {
      $('star-result').innerHTML = '<h3>结果</h3><p class="hint">还有 ' + missing.length +
        ' 段未填写：' + missing.map(function (k) { return k.toUpperCase(); }).join('、') + '。</p>';
      T.toolUse('star', false, ms(t0), { reason: 'missing_fields', missing: missing.length });
    } else {
      var s = cleanPart(parts[0]), t = cleanPart(parts[1]), a = cleanPart(parts[2]), r = cleanPart(parts[3]);
      var narrative = '在这个项目中，' + s + '。面对这样的任务，我需要' + t + '。行动上，' + a + '。最终，' + r + '。';
      $('star-result').innerHTML = '<h3>组装结果</h3><div class="narrative"></div><p class="meta"></p>';
      $('star-result').querySelector('.narrative').textContent = narrative;
      $('star-result').querySelector('.meta').textContent = '叙述字数：' + narrative.length + ' 字 · 模板拼接，非 AI 生成';
      T.toolUse('star', true, ms(t0), { chars: narrative.length });
    }
    $('star-result').hidden = false;
    showFeedback('star');
  });

  // ---- tool 4: mock interview questions ----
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
  var current = [];
  function shuffle(a) {
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1)), tmp = a[i]; a[i] = a[j]; a[j] = tmp;
    }
    return a;
  }

  $('quiz-run').addEventListener('click', function () {
    var t0 = performance.now();
    var role = $('quiz-role').value;
    current = shuffle(BANK[role].slice()).slice(0, 5);
    $('quiz-result').innerHTML = '<h3>' + esc(role) + ' · 5 道模拟题</h3>' +
      current.map(function (q, i) {
        return '<div class="qcard"><div class="qtitle"><span class="no">' + String(i + 1).padStart(2, '0') +
          '</span>' + esc(q) + '</div><div class="qvote">' +
          '<label><input type="radio" name="q' + i + '" value="yes"> 我会答</label>' +
          '<label><input type="radio" name="q' + i + '" value="no"> 不会答</label></div></div>';
      }).join('') + '<p class="meta">本地固定题库随机抽取 · 勾选后点“生成自评”</p>';
    $('quiz-result').hidden = false;
    showFeedback('quiz');
    T.toolUse('quiz', current.length === 5, ms(t0), { action: 'generate', role: role, count: current.length });
  });

  $('quiz-eval').addEventListener('click', function () {
    var t0 = performance.now();
    if (!current.length) {
      $('quiz-result').hidden = false;
      $('quiz-result').innerHTML = '<h3>自评</h3><p class="hint">请先随机抽题，再勾选作答情况。</p>';
      showFeedback('quiz');
      T.toolUse('quiz', false, ms(t0), { action: 'self-eval', reason: 'no_questions' });
      return;
    }
    var yes = 0, no = 0, blank = 0;
    current.forEach(function (_, i) {
      var picked = document.querySelector('input[name="q' + i + '"]:checked');
      if (!picked) blank++;
      else if (picked.value === 'yes') yes++;
      else no++;
    });
    var summary = document.createElement('div');
    summary.className = 'summary';
    summary.textContent = '我会答 ' + yes + ' / 5 · 不会答 ' + no + ' · 未选 ' + blank +
      ' · 自评掌握率 ' + (yes * 20) + '%（勾选统计，不代表真实水平）';
    var old = $('quiz-result').querySelector('.summary');
    if (old) old.remove();
    $('quiz-result').appendChild(summary);
    T.toolUse('quiz', true, ms(t0), { action: 'self-eval', role: $('quiz-role').value, answered: yes });
  });

  // ---- tool 5: offer comparison (fixed pre-tax cash arithmetic) ----
  function parseOffer(text) {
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
  function compareOffers(textA, textB) {
    var a = parseOffer(textA), b = parseOffer(textB);
    var bad = [];
    [['A', a], ['B', b]].forEach(function (pair) {
      var o = pair[1], name = pair[0];
      if (!(o.monthly > 0) || o.monthly > 1e7) bad.push(name + ' 月薪需在 0 到 10000000 之间');
      if (!(o.months >= 0) || o.months > 24) bad.push(name + ' 年终月数需在 0 到 24 之间');
      if (o.signing < 0 || o.signing > 1e8) bad.push(name + ' 签字费数值越界');
      if (o.equity4y < 0 || o.equity4y > 1e9) bad.push(name + ' 股票四年数值越界');
      if (!(o.multiplier > 0) || o.multiplier > 10) bad.push(name + ' 月薪倍数需在 0 到 10 之间');
    });
    if (bad.length) return { ok: false, errors: bad, a: a, b: b };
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
      ok: true,
      a: Object.assign({}, a, ca),
      b: Object.assign({}, b, cb),
      annualDiff: round2(ca.annualCash - cb.annualCash),
      total4yDiff: round2(ca.total4y - cb.total4y),
      annualWinner: ca.annualCash === cb.annualCash ? 'tie' : ca.annualCash > cb.annualCash ? 'A' : 'B',
      total4yWinner: ca.total4y === cb.total4y ? 'tie' : ca.total4y > cb.total4y ? 'A' : 'B'
    };
  }
  $('offer-run').addEventListener('click', function () {
    var t0 = performance.now();
    var r = compareOffers($('offer-a').value, $('offer-b').value);
    if (!r.ok) {
      $('offer-result').innerHTML = '<h3>输入检查</h3><p class="hint">' + r.errors.map(esc).join('<br>') + '</p>';
      T.toolUse('offer', false, ms(t0), { reason: 'invalid' });
    } else {
      function row(label, a, b) {
        return '<tr><td>' + esc(label) + '</td><td>' + esc(a) + '</td><td>' + esc(b) + '</td></tr>';
      }
      $('offer-result').innerHTML = '<h3>对比结果 <span class="hint">（税前口径）</span></h3>' +
        '<table><thead><tr><th>项目</th><th>A</th><th>B</th></tr></thead><tbody>' +
        row('折算月薪', r.a.effectiveMonthly, r.b.effectiveMonthly) +
        row('年现金', r.a.annualCash, r.b.annualCash) +
        row('四年现金', r.a.cash4y, r.b.cash4y) +
        row('四年含股票', r.a.total4y, r.b.total4y) +
        '</tbody></table><p class="meta">年现金 A−B ' + r.annualDiff +
        '，四年含股票 A−B ' + r.total4yDiff +
        ' · 年现金较高 ' + r.annualWinner + ' · 四年合计较高 ' + r.total4yWinner +
        ' · 不含税、不折股票流动性、不算期权成本</p>';
      T.toolUse('offer', true, ms(t0), { winner: r.total4yWinner });
    }
    $('offer-result').hidden = false;
    showFeedback('offer');
  });

  // Harmless test hook: headless eval sets call the exact same functions the UI uses.
  window.__CAREER_TEST__ = {
    extractKeywords: extractKeywords,
    diagnose: diagnose,
    cleanPart: cleanPart,
    shuffle: shuffle,
    compareOffers: compareOffers
  };
})();
