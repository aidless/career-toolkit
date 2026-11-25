# AI 求职工具箱 · 微信小程序骨架

原生微信小程序（WXML / WXSS / JS / JSON），无 Taro / uni-app，无运行时依赖。结构迁移自 `study-buddy/miniprogram`，工具规则与 `career-toolkit/web/app.js` 对齐。

## 页面与目录

- `pages/tools/tools` — tab 页，五个工具入口：JD 关键词提取 / 简历诊断 / STAR 话术 / 模拟面试题 / Offer 对比。
- `pages/guide/guide` — tab 页，各工具的用法与局限说明。
- `pages/me/me` — tab 页，关于、诚实边界声明（规则实现，非 LLM）、数据说明（只采匿名元数据，不上传输入文本）。
- `pages/tool/tool?id=xxx` — 通用工具页，按 id 渲染表单，调用 `utils/api.js` 的 `runTool(id, payload)`。
- `pages/result/result` — 结果页，展示结果并提供“复制全部”按钮；结果也可在工具页内嵌查看。

`utils/localRules.js` 从 PWA 算法对齐：英文停用词 + 中文术语表 + 重复二字词回退的 JD 词频；5 项简历检查清单（通过项 ×20 分）；STAR 四段拼接模板；4 个方向各 8 道的本地题库随机抽 5 题；Offer 对比按同一固定口径算税前年现金与四年合计。

`utils/api.js`：`runTool(id, payload)` 先 `wx.request` 到 `API_BASE`（默认 `https://wanxiangapp.xyz/career/api`，线上路径实测 200），请求只带匿名元数据；响应异常/超时/失败时回退到本地规则。更换后端地址可改常量或用 `wx.setStorageSync('career_api_base', '...')` 覆盖。

## 上线 5 步

1. **注册个人主体小程序**（卡在用户身份）：在微信公众平台注册个人主体账号，得到真实 AppID；这一步只能由账号本人完成。
2. **备案**（卡在用户身份）：按平台流程完成主体与域名备案；需要本人身份信息与域名所有权。
3. **替换 AppID 与配置域名白名单**：把 `project.config.json` 的 `appid: "touristappid"` 换成真实 AppID；`utils/api.js` 的 `API_BASE` 已设为 `https://wanxiangapp.xyz/career/api`，在小程序后台把 `https://wanxiangapp.xyz` 加入 request 合法域名。
4. **真机调试**（卡在用户身份设备）：用微信开发者工具打开 `career-toolkit/miniprogram`，真机预览五个工具与结果复制，检查域名与安全配置。
5. **提审发布**（卡在用户身份）：在微信公众平台提交代码审核，类目选工具 / 教育，填写功能说明后发布。

第 1、2、4、5 步依赖用户本人身份或设备，本仓库已完成第 3 步的 API 域名替换；AppID 仍为占位，需要用户在微信公众平台取得后填入。

## 自检命令

工作区根名含字面反斜杠，Node 24 直接把带反斜杠的路径当模块说明符会报错；用干净路径副本做 `node --check`（同一份字节）：

```bash
cd 'F:\deepseek/career-toolkit/miniprogram'
python3 -c '
import glob, json, os, shutil, subprocess, sys, tempfile
root = os.getcwd()
tmp = tempfile.mkdtemp(prefix="ct-jscheck-")
for f in sorted(glob.glob("**/*.js", recursive=True)):
    copy = os.path.join(tmp, f.replace("/", "__"))
    shutil.copy2(os.path.join(root, f), copy)
    r = subprocess.run(["node", "--check", copy], text=True, capture_output=True)
    print(f, "->", "OK" if r.returncode == 0 else r.stderr)
    if r.returncode != 0: sys.exit(1)
for f in sorted(glob.glob("**/*.json", recursive=True)):
    json.load(open(f, encoding="utf-8"))
    print("json ok:", f)
'
```

## 边界与类目

工具/教育类：仅做本地文本处理与练习辅助；个人主体提供的小程序不含交易能力，本骨架也没有相应功能与文案。
