# 交易员蒸馏工作台（claude.ai Artifact 版）

这是当前正在使用的版本：一个跑在 claude.ai 里的私有 Artifact，Claude 调用走使用者自己的 Claude 账号，不需要 API Key。
仓库根目录下的 `app/`、`web/` 是之前 Railway 部署的 FastAPI 版本，已暂停使用，仅作参考（Python 回测引擎用于和浏览器引擎对拍）。

完整的使用说明、数据来源、打分规则和策略格式见文档《交易员蒸馏工作台：工作流说明》。

## 目录

| 文件 | 作用 |
|---|---|
| `index.html` | 构建产物，就是发布到 Artifact 的页面 |
| `src/app.html` | 主程序：第 1–6 步（上传、识别、提取打分、确认、If-Then 规则与门禁、Skill V1），所有 Claude 提示词都在这里 |
| `src/hl.js` | Hyperliquid 模块：数据助手页面、成交 / 资金费 / 持仓拉取、地址摘要（含加减仓时机统计） |
| `src/engine.js` | 浏览器回测引擎（指标、策略校验、撮合、指标统计） |
| `src/view.js` | 第 7 步回测页面：规则翻译成策略 JSON、行情助手 / CSV 导入、资金曲线和交易列表 |
| `src/build.py` | 把以上文件拼成 `index.html` |
| `tests/e2e.js` | Playwright 端到端测试（模拟 Claude 返回，真实拉取 Hyperliquid 行情） |
| `tests/hl2.js` | 地址导入测试：同一地址导入两次，检查旧文件被替换 |
| `tests/parity.py` + `tests/parity.js` | Python 引擎与浏览器引擎对拍 |

## 修改与发布

```bash
# 1. 改 src/ 下的文件
# 2. 构建
python3 artifact/src/build.py
# 3. 测试（需要 Node 和 Playwright + Chromium）
node artifact/tests/e2e.js
# 引擎对拍：先跑 Python 生成数据，再跑 JS 比较
python3 artifact/tests/parity.py && node artifact/tests/parity.js
# 4. 把 artifact/index.html 发布为 Artifact 的新版本（在 Claude 里让 Claude 发布即可）
```

注意：页面里的数据（项目、上传的聊天记录、回测结果）存在 Artifact 的私有存储里，不在这个仓库中。
