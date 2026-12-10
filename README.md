# 交易员蒸馏工作台

把交易员的真实资料（聊天记录、复盘、成交记录、Hyperliquid 地址）蒸馏成可执行的 Skill，再用真实行情回测。

流程：上传资料 → 识别 → 提取并打可信度分 → 人工校对 → If-Then 规则过质量门禁 → Skill V1 → **回测**（第 7 步）。第 8–10 步（Vault 与经营权）还没有接入。

## 组成

| 部分 | 说明 |
|---|---|
| `web/index.html` | 前端单页（和 claude.ai 上的 artifact 版是同一份界面）|
| `web/shim.js` | 把前端的 `window.claude` 接口接到本服务的后端 |
| `app/main.py` | FastAPI：页面、文档存储、Claude 调用、回测接口、访问密码 |
| `app/claude_api.py` | 通过 Anthropic API 调用 `claude-opus-5-5`，流式返回 |
| `app/backtest.py` | 日线回测引擎：手续费、滑点、资金费、分批建仓、止盈止损、降杠杆、强平 |
| `app/marketdata.py` | Hyperliquid 公共接口的日线 K 线和资金费率，带缓存 |
| `app/store.py` | 存储：默认 SQLite，设置 `DATABASE_URL` 就用 Postgres |

## 部署到 Railway

1. 在 Railway 新建项目，选 **Deploy from GitHub repo**，选这个仓库。Railway 会自动用根目录的 `Dockerfile` 构建。
2. 在同一个项目里 **New → Database → PostgreSQL**。
3. 打开工作台服务的 **Variables**，添加：
   - `ANTHROPIC_API_KEY`：你的 Anthropic API Key（在 [console.anthropic.com](https://console.anthropic.com) 创建）
   - `APP_PASSWORD`：访问工作台用的密码（自己定一个长一点的）
   - `DATABASE_URL`：填 `${{Postgres.DATABASE_URL}}`，引用刚建的数据库
4. **Settings → Networking → Generate Domain** 生成网址。可在 **Settings → Deploy** 里把 Healthcheck Path 设为 `/healthz`。
5. 打开网址，浏览器会弹出登录框：用户名随便填，密码填 `APP_PASSWORD`。

没有设置 `APP_PASSWORD` 时，服务只接受本机访问，外网访问一律拒绝，避免聊天记录被公开访问。

不想用 Postgres 也可以给服务挂一个 Volume，挂载路径填 `/data`，不设 `DATABASE_URL` 即用其中的 SQLite。

## 本地运行

```bash
python -m venv .venv && . .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env   # 填好 ANTHROPIC_API_KEY，本地可以不设 APP_PASSWORD
set -a; . ./.env; set +a
uvicorn app.main:app --reload --port 8000
```

打开 http://127.0.0.1:8000 。测试：`pytest -q`。

## 回测口径

- 行情：Hyperliquid 日线（BTC 最早约 2020-08，其他币以上线时间为准），资金费率按小时数据逐日加总。
- 信号在日线收盘计算，下一根开盘成交；同一根 K 线里先判止损再判止盈（保守）。
- 默认手续费 0.045%（HL taker 基础费率），滑点 0.05%，可在页面里改。
- 结果分三段：全周期、交易员记录期间（默认取导入地址的成交覆盖时段）、记录期外，用来区分“在样本内拟合”和“样本外仍有效”。
- Skill 里依赖新闻、宏观日历、订单簿等现有指标表达不了的规则，会列在“无法回测”里，不会被悄悄忽略。

可用指标见 `app/backtest.py` 的 `FEATURES`。策略是一段 JSON，由 Claude 从 Skill 翻译，也可以手动改。

## 数据与隐私

- 所有资料存在你自己的数据库里。只有调用 Claude 时，相关片段会发送到 Anthropic API。
- 前端直接向 Hyperliquid 公共接口拉取地址成交；后端只向 Hyperliquid 拉取公开行情。
- 不要把 `.env` 或任何 Key 提交到仓库。
