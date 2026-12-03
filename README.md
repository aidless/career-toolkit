# career-toolkit

五个纯本地规则工具，加一个只收匿名元数据的埋点后端，加一份 76 条断言的评测集。

在线：<https://wanxiangapp.xyz/career/> · 公开看板：<https://wanxiangapp.xyz/career/stats.html>

## 这是什么

求职准备里反复出现的几个动作——读岗位描述圈关键词、查简历缺什么、把项目讲成 STAR、
面试前抽题自测、比两份 offer 的现金——都能用固定规则做完。这个仓库把它们做成一个
不需要 API key、不调用任何 LLM 的网页，外加一个能看「有没有人用」的看板。

| 工具 | 做法 | 边界 |
|---|---|---|
| JD 关键词 | 停用词表 + 中文术语表 + 重复二字词回退 | 不做语义理解，词表外的词只按频率给 |
| 简历诊断 | 5 项格式清单，通过项 ×20 分 | 分数只说明格式齐不齐，不代表内容质量 |
| STAR 话术 | 四段原文套固定句式 | 不润色、不补事实 |
| 模拟面试题 | 4 个方向各 8 道，随机抽 5 题 | 本地题库，不代表真实面试 |
| Offer 对比 | 税前年现金与四年合计 | 不折股票流动性，不计税与期权成本 |

## 隐私

输入文本留在浏览器里。埋点只发事件类型、工具名、成败、耗时分档、匿名会话标识与时间戳，
不含任何输入内容。后端拒收 16 KB 以上的 body，按 IP 限速 60 次/分钟，健康检查不限速。
`server/selftest.py` 里 `test_no_cors_header` 与 `test_invalid_event_returns_400` 锁住这两条。

## 三个部分

```
web/          纯静态 PWA（index.html / app.js / track.js / sw.js / stats.html）
server/       stdlib Python + SQLite 埋点后端（app.py / schema.sql / selftest.py）
miniprogram/  原生微信小程序骨架（5 页 / 3 tab，与 web 同一套规则）
eval/         76 条断言，用 Node vm 加载真实 app.js，不是复制品
```

## 跑起来

```bash
# 评测集：76 条断言，需要 node
node eval/run_cases.js          # → 76/76 cases passed

# 后端自检：7 个测试，含限速与拒收非法事件
python3 server/selftest.py      # → OK

# 本地看页面：任意静态服务器即可，无需构建
python3 -m http.server -d web 8000
```

部署到一台 nginx 后端（幂等，会备份配置并在 `nginx -t` 失败时回滚）：

```bash
bash deploy_career.sh
```

## 评测集怎么写的

`eval/run_cases.js` 用 Node 的 `vm` + 一个最小 DOM shim 加载**真实的** `web/app.js`，
通过 `window.__CAREER_TEST__` 调用与 UI 完全相同的函数。所以这些断言测的是线上跑的那份字节，
不是一份为了测试而重写的副本。`eval/load_server.js` 会真的启动 `server/app.py`（临时库 + 随机端口）
再用 HTTP 探它，`eval/load_track.js` 加载真实 `track.js` 并注入受控的 `Date`/存储/失败路径。

已知未覆盖：真实网络时序与 keepalive、多标签并发下的队列竞态、真实 localStorage 配额、
浏览器里 service worker 的实际安装、UI 渲染本身。这些在 README 里写清楚，而不是标成已测。

## 边界

- 个人主体的小程序没有交易能力，这个项目也没有任何收费功能。
- 看板上的会话数是匿名标识计数，不等于真实用户数。
- 小程序上线需要真实 AppID 与已备案域名的白名单，仓库里 `appid` 是占位。

## 更多

这只是其中一件。其余项目（含每个数字的落盘来源与复现命令）在
[AI Agent 求职作品集](https://wanxiangapp.xyz/portfolio/) 里。
