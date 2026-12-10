"""交易员蒸馏工作台 · 后端。"""
from __future__ import annotations
import os, time, base64, secrets, logging, datetime as dt
logging.basicConfig(level=logging.INFO)
from pathlib import Path
from fastapi import FastAPI, Request, HTTPException
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse, Response
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field

from . import claude_api, marketdata, backtest
from .store import Store

WEB = Path(__file__).resolve().parent.parent / "web"

DAY = 86_400_000

app = FastAPI(title="交易员蒸馏工作台", docs_url=None, redoc_url=None, openapi_url=None)
store = Store()


@app.middleware("http")
async def auth(request: Request, call_next):
    if request.url.path == "/healthz":
        return await call_next(request)
    PASSWORD = os.environ.get("APP_PASSWORD", "")
    if not PASSWORD:
        host = request.client.host if request.client else ""
        if host not in ("127.0.0.1", "::1", "localhost", "testclient"):
            return Response("服务器没有设置 APP_PASSWORD，已拒绝外部访问。", status_code=503, media_type="text/plain; charset=utf-8")
        return await call_next(request)
    h = request.headers.get("authorization", "")
    ok = False
    if h.startswith("Basic "):
        try:
            _, pw = base64.b64decode(h[6:]).decode().split(":", 1)
            ok = secrets.compare_digest(pw.encode(), PASSWORD.encode())
        except Exception:
            ok = False
    if not ok:
        return Response("需要密码", status_code=401, headers={"WWW-Authenticate": 'Basic realm="workbench", charset="UTF-8"'})
    return await call_next(request)


@app.middleware("http")
async def headers(request: Request, call_next):
    r = await call_next(request)
    r.headers["X-Robots-Tag"] = "noindex, nofollow"
    r.headers["Referrer-Policy"] = "no-referrer"
    r.headers["Cache-Control"] = "no-store"
    return r


@app.get("/healthz")
def healthz():
    return {"ok": True}


@app.get("/")
def index():
    return FileResponse(WEB / "index.html")


@app.get("/shim.js")
def shim():
    return FileResponse(WEB / "shim.js", media_type="text/javascript")


@app.get("/api/status")
def status():
    return {"claude": claude_api.configured(), "model": claude_api.MODEL, "features": backtest.FEATURES}


# ---------- 文档存储 ----------
ROOT = "data/users/owner"


def _check(path: str) -> str:
    path = path.strip("/")
    if not (path == ROOT or path.startswith(ROOT + "/")) or ".." in path or len(path) > 500:
        raise HTTPException(400, "bad path")
    return path


@app.get("/api/doc")
def doc_get(path: str):
    v = store.get(_check(path))
    return {"exists": v is not None, "data": v}


@app.put("/api/doc")
async def doc_put(path: str, request: Request):
    body = await request.json()
    await run_in_threadpool(store.set, _check(path), body)
    return {"ok": True}


@app.delete("/api/doc")
def doc_del(path: str):
    store.delete(_check(path))
    return {"ok": True}


@app.get("/api/list")
def doc_list(col: str):
    col = _check(col)
    return [{"id": p.rsplit("/", 1)[-1], "data": store.get(p)} for p in store.list(col)]


# ---------- Claude ----------
class Img(BaseModel):
    media_type: str
    data: str


class AskBody(BaseModel):
    prompt: str
    images: list[Img] = Field(default_factory=list)
    tier: str = "default"
    json_mode: bool = Field(False, alias="json")


@app.post("/api/claude")
def ask(b: AskBody):
    if not claude_api.configured():
        return JSONResponse({"error": "no_key"}, status_code=503)
    gen = claude_api.stream(b.prompt, [i.model_dump() for i in b.images], b.tier, b.json_mode)
    return StreamingResponse(gen, media_type="application/x-ndjson")


# ---------- 回测 ----------
def _ms(d: str) -> int:
    return int(dt.datetime.strptime(d, "%Y-%m-%d").replace(tzinfo=dt.timezone.utc).timestamp() * 1000)


class BTBody(BaseModel):
    strategy: dict
    asset: str = "BTC"
    start: str
    end: str
    is_start: str | None = None
    is_end: str | None = None
    capital: float = 10000
    fee: float = 0.00045
    slippage: float = 0.0005
    use_funding: bool = True


@app.post("/api/backtest/run")
async def bt_run(b: BTBody):
    errs = backtest.validate(b.strategy)
    if errs:
        raise HTTPException(400, "；".join(errs))
    s, e = _ms(b.start), min(_ms(b.end), int(time.time() * 1000))
    if e - s < 30 * DAY:
        raise HTTPException(400, "回测区间至少 30 天")
    coin = b.asset.upper().strip()
    try:
        d = await run_in_threadpool(marketdata.load, store, coin, s - 90 * DAY, e, b.use_funding)
    except Exception as ex:
        code = getattr(getattr(ex, "response", None), "status_code", None)
        msg = "Hyperliquid 接口限流，等一分钟再试（拉过的数据会缓存，下次很快）" if code == 429 else f"行情拉取失败：{ex}"
        raise HTTPException(502, msg)
    if len(d["bars"]) < 40:
        raise HTTPException(400, f"{coin} 在 Hyperliquid 上的日线不足（只有 {len(d['bars'])} 根）")
    cfg = dict(capital=b.capital, fee=b.fee, slippage=b.slippage, use_funding=b.use_funding,
               start_ms=max(s, d["bars"][0]["t"] + 60 * DAY), end_ms=e,
               is_start=_ms(b.is_start) if b.is_start else None, is_end=_ms(b.is_end) if b.is_end else None)
    try:
        r = await run_in_threadpool(backtest.run, d["bars"], d["funding"], b.strategy, cfg)
    except ValueError as ex:
        raise HTTPException(400, str(ex))
    r["asset"] = coin
    r["range"] = {"start": cfg["start_ms"], "end": e, "first_bar": d["bars"][0]["t"]}
    return r
