"""Hyperliquid 公共行情：日线 K 线 + 小时资金费率（按天汇总）。带本地缓存。"""
from __future__ import annotations
import time, json
import httpx

HL_URL = "https://api.hyperliquid.xyz/info"
DAY = 86_400_000


def _post(client: httpx.Client, body: dict, tries: int = 8):
    """Hyperliquid 按权重限流（约 1200/分钟），429 时按 Retry-After 或指数退避重试。"""
    delay = 2.0
    for i in range(tries):
        try:
            r = client.post(HL_URL, json=body, timeout=30)
            if r.status_code == 429 or r.status_code >= 500:
                ra = r.headers.get("retry-after")
                wait = float(ra) if ra and ra.replace(".", "").isdigit() else delay
                if i == tries - 1:
                    r.raise_for_status()
                time.sleep(min(wait, 30)); delay = min(delay * 2, 30)
                continue
            r.raise_for_status()
            return r.json()
        except (httpx.TransportError, ValueError):
            if i == tries - 1:
                raise
            time.sleep(delay); delay = min(delay * 2, 30)


def hl_info(body: dict):
    """透传给前端拉取器使用（只读公共接口）。"""
    with httpx.Client() as c:
        return _post(c, body)


def candles(coin: str, start_ms: int, end_ms: int, interval: str = "1d") -> list[dict]:
    out: dict[int, dict] = {}
    with httpx.Client() as c:
        s = start_ms
        while s < end_ms:
            rows = _post(c, {"type": "candleSnapshot", "req": {"coin": coin, "interval": interval, "startTime": s, "endTime": end_ms}})
            if not isinstance(rows, list) or not rows:
                break
            for k in rows:
                out[int(k["t"])] = {"t": int(k["t"]), "o": float(k["o"]), "h": float(k["h"]), "l": float(k["l"]), "c": float(k["c"]), "v": float(k["v"])}
            last = int(rows[-1]["t"])
            if len(rows) < 5000 or last <= s:
                break
            s = last + 1
    return [out[k] for k in sorted(out)]


def funding_daily(coin: str, start_ms: int, end_ms: int, max_pages: int = 400) -> dict[int, float]:
    """返回 {日开始毫秒: 当日资金费率之和}（正数=多头付费）。"""
    daily: dict[int, float] = {}
    if coin.startswith("@"):
        return daily
    with httpx.Client() as c:
        s = start_ms
        for _ in range(max_pages):
            rows = _post(c, {"type": "fundingHistory", "coin": coin, "startTime": s, "endTime": end_ms})
            if not isinstance(rows, list) or not rows:
                break
            for r in rows:
                t = int(r["time"])
                d = t - t % DAY
                daily[d] = daily.get(d, 0.0) + float(r["fundingRate"])
            last = int(rows[-1]["time"])
            if len(rows) < 500 or last <= s:
                break
            s = last + 1
            time.sleep(0.5)
    return daily


def load(store, coin: str, start_ms: int, end_ms: int, with_funding: bool = True) -> dict:
    """带缓存的取数：缓存键按币种，缓存覆盖不够时重拉。"""
    key = f"market/{coin}/1d"
    now = int(time.time() * 1000)
    cached = store.get(key) if store else None
    need = True
    if cached:
        bars = cached.get("bars", [])
        fresh = now - cached.get("fetched", 0) < 6 * 3600 * 1000
        covers_start = cached.get("req_start", 1e18) <= start_ms
        covers_end = bool(bars) and (bars[-1]["t"] >= min(end_ms, now) - DAY or (fresh and cached.get("req_end", 0) >= min(end_ms, now) - DAY))
        covers_fund = (not with_funding) or cached.get("with_funding", False)
        need = not (covers_start and covers_end and covers_fund)
    if need:
        bars = candles(coin, start_ms, end_ms)
        first = bars[0]["t"] if bars else start_ms
        fund = funding_daily(coin, first, end_ms) if with_funding else {}
        cached = {"bars": bars, "funding": {str(k): v for k, v in fund.items()}, "fetched": now,
                  "req_start": start_ms, "req_end": end_ms, "with_funding": with_funding}
        if store:
            store.set(key, cached)
    bars = [b for b in cached["bars"] if start_ms <= b["t"] <= end_ms]
    fund = {int(k): v for k, v in cached.get("funding", {}).items()}
    return {"coin": coin, "bars": bars, "funding": fund}
