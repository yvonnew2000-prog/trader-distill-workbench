"""单资产日线回测引擎。

约定：
- 所有比例都用小数（-0.15 = -15%）。
- 信号在 K 线收盘时计算，下一根 K 线开盘成交（含滑点），避免用到未来数据。
- 止盈/止损在持仓期间按日内最高/最低价触发，同一根里先算止损（保守）。
- 资金费率：Hyperliquid 每小时费率按天加总，多头为正时付费。
"""
from __future__ import annotations
import math
from dataclasses import dataclass, field

DAY = 86_400_000

FEATURES = {
    "ret_1": "前 1 日涨跌", "ret_3": "前 3 日涨跌", "ret_7": "前 7 日涨跌", "ret_30": "前 30 日涨跌",
    "dd_20": "距 20 日最高价", "dd_60": "距 60 日最高价", "up_20": "距 20 日最低价",
    "sma_ratio_20": "相对 20 日均线", "sma_ratio_50": "相对 50 日均线",
    "vol_20": "20 日年化波动率", "rsi_14": "RSI(14)，0-100",
    "funding_8h": "当日平均资金费率（8 小时口径）", "funding_avg_3": "前 3 日平均资金费率（8 小时口径）",
}
OPS = {"<", "<=", ">", ">=", "between"}


def compute_features(bars: list[dict], funding: dict[int, float]) -> list[dict]:
    c = [b["c"] for b in bars]; h = [b["h"] for b in bars]; l = [b["l"] for b in bars]
    n = len(bars); out = []
    rets = [None] + [c[i] / c[i - 1] - 1 for i in range(1, n)]
    gains = losses = None
    f8 = [funding.get(b["t"] - b["t"] % DAY, None) for b in bars]
    f8 = [None if x is None else x / 3 for x in f8]
    for i in range(n):
        f: dict = {}
        for k in (1, 3, 7, 30):
            f[f"ret_{k}"] = c[i] / c[i - k] - 1 if i >= k else None
        for k, nm in ((20, "dd_20"), (60, "dd_60")):
            f[nm] = c[i] / max(h[i - k + 1:i + 1]) - 1 if i >= k - 1 else None
        f["up_20"] = c[i] / min(l[i - 19:i + 1]) - 1 if i >= 19 else None
        for k in (20, 50):
            f[f"sma_ratio_{k}"] = c[i] / (sum(c[i - k + 1:i + 1]) / k) - 1 if i >= k - 1 else None
        if i >= 20:
            r = rets[i - 19:i + 1]; m = sum(r) / 20
            f["vol_20"] = math.sqrt(sum((x - m) ** 2 for x in r) / 19) * math.sqrt(365)
        else:
            f["vol_20"] = None
        # Wilder RSI
        if i == 14:
            g = [max(c[j] - c[j - 1], 0) for j in range(1, 15)]
            ls = [max(c[j - 1] - c[j], 0) for j in range(1, 15)]
            gains, losses = sum(g) / 14, sum(ls) / 14
        elif i > 14:
            d = c[i] - c[i - 1]
            gains = (gains * 13 + max(d, 0)) / 14
            losses = (losses * 13 + max(-d, 0)) / 14
        f["rsi_14"] = None if gains is None else (100.0 if losses == 0 else 100 - 100 / (1 + gains / losses))
        f["funding_8h"] = f8[i]
        w = [x for x in f8[max(0, i - 2):i + 1] if x is not None]
        f["funding_avg_3"] = sum(w) / len(w) if len(w) == 3 else None
        out.append(f)
    return out


def _cond(c: dict, feats: dict) -> bool:
    if isinstance(c, dict) and (c.get("all") or c.get("any")) and not c.get("feature"):
        return check(c, feats)  # 嵌套条件组，与 engine.js 一致
    v = feats.get(c.get("feature"))
    if v is None:
        return False
    op, x = c.get("op"), c.get("value")
    try:
        if op == "<": return v < x
        if op == "<=": return v <= x
        if op == ">": return v > x
        if op == ">=": return v >= x
        if op == "between": return x[0] <= v <= x[1]
    except (TypeError, IndexError):
        return False
    return False


def check(block: dict | None, feats: dict) -> bool:
    if not block:
        return False
    if block.get("all"):
        return all(_cond(c, feats) for c in block["all"])
    if block.get("any"):
        return any(_cond(c, feats) for c in block["any"])
    return False


def validate(strategy: dict) -> list[str]:
    errs = []
    for side in ("long", "short"):
        s = strategy.get(side) or {}
        if not s.get("enabled"):
            continue
        blk = s.get("entry") or {}
        conds = (blk.get("all") or []) + (blk.get("any") or [])
        if not conds:
            errs.append(f"{side}: 没有开仓条件")
        todo = conds + ((strategy.get("exit") or {}).get("exit_when") or {}).get("all", []) + ((strategy.get("exit") or {}).get("exit_when") or {}).get("any", [])
        while todo:
            c = todo.pop()
            if (c.get("all") or c.get("any")) and not c.get("feature"):
                todo += (c.get("all") or []) + (c.get("any") or []); continue
            if c.get("feature") not in FEATURES:
                errs.append(f"未知指标 {c.get('feature')}")
            if c.get("op") not in OPS:
                errs.append(f"未知比较符 {c.get('op')}")
    if not any((strategy.get(s) or {}).get("enabled") for s in ("long", "short")):
        errs.append("多空都没有启用")
    return errs


@dataclass
class Pos:
    side: int = 0          # 1 多 / -1 空 / 0 空仓
    qty: float = 0.0       # 币数量（正数）
    avg: float = 0.0
    tranches: int = 0
    opened_i: int = -1
    last_add_i: int = -1
    entry_t: int = 0
    fees: float = 0.0
    funding: float = 0.0
    realized: float = 0.0
    events: list = field(default_factory=list)
    so_left: int = 0
    so_next_i: int = -1
    so_reason: str = ""


def run(bars: list[dict], funding: dict[int, float], strategy: dict, cfg: dict) -> dict:
    """cfg: capital, fee, slippage, use_funding, start_ms, end_ms, is_start, is_end"""
    feats_all = compute_features(bars, funding)
    start, end = cfg.get("start_ms", bars[0]["t"]), cfg.get("end_ms", bars[-1]["t"])
    idx = [i for i, b in enumerate(bars) if start <= b["t"] <= end]
    if len(idx) < 2:
        raise ValueError("所选区间内 K 线不足")
    fee, slip = cfg.get("fee", 0.00045), cfg.get("slippage", 0.0005)
    use_f = cfg.get("use_funding", True)
    risk = strategy.get("risk") or {}
    ex = strategy.get("exit") or {}
    max_lev = float(risk.get("max_leverage") or 3)
    dl = risk.get("deleverage") or {}
    cd_stop = int(risk.get("cooldown_after_stop_bars") or 0)

    cash = float(cfg.get("capital", 10000)); cap0 = cash
    p = Pos(); trades = []; curve = []
    pending: list[tuple] = []  # (kind, side, frac, reason)
    cooldown_until = -1; dl_cool_until = -1
    total_fee = total_fund = 0.0
    liquidated = False

    def equity(price):
        return cash + (p.qty * (price - p.avg) * p.side if p.side else 0.0)

    def fill(side, qty, price, reason, i):
        nonlocal cash, total_fee
        px = price * (1 + slip * side)  # 买入更贵、卖出更便宜
        f = qty * px * fee
        cash -= f; total_fee += f; p.fees += f
        return px

    def close(frac, price, reason, i):
        nonlocal cash, p
        q = p.qty * frac
        px = fill(-p.side, q, price, reason, i)
        pnl = q * (px - p.avg) * p.side
        cash += pnl; p.realized += pnl
        p.qty -= q
        p.events.append({"t": bars[i]["t"], "act": "减仓" if frac < 0.999 else "平仓", "px": px, "qty": q, "reason": reason})
        if frac >= 0.999 or p.qty <= 1e-12:
            trades.append({"side": "多" if p.side == 1 else "空", "entry_t": p.entry_t, "exit_t": bars[i]["t"],
                           "avg_entry": p.avg, "exit_px": px, "tranches": p.tranches,
                           "pnl": p.realized - p.fees - p.funding,
                           "fees": p.fees, "funding": p.funding, "bars": i - p.opened_i, "reason": reason,
                           "events": p.events})
            p = Pos()

    def open_(side, frac, price, reason, i):
        nonlocal p
        eq = equity(price)
        if eq <= 0:
            return
        cur_notional = p.qty * price
        add = min(frac * eq, max(0.0, max_lev * eq - cur_notional))
        if add <= eq * 0.001:
            return
        q = add / price
        px = fill(side, q, price, reason, i)
        if p.side == 0:
            p.side, p.opened_i, p.entry_t = side, i, bars[i]["t"]
        p.avg = (p.avg * p.qty + px * q) / (p.qty + q)
        p.qty += q; p.tranches += 1; p.last_add_i = i; p.so_left = 0
        p.events.append({"t": bars[i]["t"], "act": "开仓" if p.tranches == 1 else f"加仓{p.tranches}", "px": px, "qty": q, "reason": reason})

    for n, i in enumerate(idx):
        b = bars[i]
        # 1) 开盘执行上一根收盘产生的指令
        for kind, side, frac, reason in pending:
            if kind == "close" and p.side:
                close(frac, b["o"], reason, i)
            elif kind == "open" and (p.side in (0, side)):
                open_(side, frac, b["o"], reason, i)
        pending = []
        # 2) 日内止损/止盈/强平
        if p.side:
            if p.side == 1:
                worst, best = b["l"], b["h"]
            else:
                worst, best = b["h"], b["l"]
            liq_px = p.avg - p.side * (cash / p.qty) if p.qty else None
            if liq_px is not None and ((p.side == 1 and worst <= liq_px) or (p.side == -1 and worst >= liq_px)):
                p.events.append({"t": b["t"], "act": "强平", "px": liq_px})
                close(1.0, liq_px / (1 + slip * -p.side), "强平", i)
                cash = max(cash, 0.0); liquidated = cash <= 1e-9
            else:
                sl, tp = ex.get("stop_loss"), ex.get("take_profit")
                if sl:
                    sp = p.avg * (1 - p.side * sl)
                    if (p.side == 1 and worst <= sp) or (p.side == -1 and worst >= sp):
                        px = min(b["o"], sp) if p.side == 1 else max(b["o"], sp)
                        close(1.0, px, "止损", i); cooldown_until = i + cd_stop
                if p.side and tp:
                    tpp = p.avg * (1 + p.side * tp)
                    if (p.side == 1 and best >= tpp) or (p.side == -1 and best <= tpp):
                        px = max(b["o"], tpp) if p.side == 1 else min(b["o"], tpp)
                        close(1.0, px, "止盈", i)
        # 3) 资金费
        if p.side and use_f:
            r = funding.get(b["t"] - b["t"] % DAY)
            if r:
                amt = p.qty * b["c"] * r * p.side
                cash -= amt; total_fund += amt; p.funding += amt
        eq = equity(b["c"])
        curve.append({"t": b["t"], "eq": eq, "px": b["c"], "pos": p.side * p.qty * b["c"] / eq if eq > 0 else 0})
        if liquidated or eq <= 0:
            break
        # 4) 收盘出信号（下一根开盘执行）
        if n == len(idx) - 1:
            break
        f = feats_all[i]
        if p.side:
            held = i - p.opened_i
            mh = ex.get("max_hold_bars")
            if mh and held >= mh:
                pending.append(("close", 0, 1.0, "持仓到期")); continue
            # 分批减仓：exit.scale_out={steps,gap_bars}，与 engine.js 一致
            so = ex.get("scale_out") or {}
            steps = max(1, round(float(so.get("steps") or 1))); gap = max(1, round(float(so.get("gap_bars") or 1)))
            ew = ex.get("exit_when")
            if p.so_left == 0 and check(ew, f):
                g = next((c for c in ew["any"] if _cond(c, f)), None) if ew.get("any") else ew
                if steps <= 1 or (g and g.get("full")):
                    pending.append(("close", 0, 1.0, "离场条件")); continue
                p.so_left, p.so_next_i, p.so_reason = steps, i, "离场条件"
            if p.so_left > 0 and i >= p.so_next_i:
                k = steps - p.so_left + 1
                pending.append(("close", 0, 1.0 / p.so_left, f"分批减仓 {k}/{steps} · {p.so_reason}"))
                p.so_left -= 1; p.so_next_i = i + gap
                continue
            if dl and i >= dl_cool_until:
                lev = p.qty * b["c"] / eq if eq > 0 else 99
                loss = (b["c"] / p.avg - 1) * p.side
                if (dl.get("leverage_above") and lev > dl["leverage_above"]) or (dl.get("loss_from_avg") and loss <= -abs(dl["loss_from_avg"])):
                    pending.append(("close", 0, 1 - float(dl.get("reduce_to", 0.5)), "降杠杆"))
                    dl_cool_until = i + int(dl.get("cooldown_bars") or 3)
                    continue
        if i < cooldown_until:
            continue
        for side, key in ((1, "long"), (-1, "short")):
            s = strategy.get(key) or {}
            if not s.get("enabled") or p.side not in (0, side):
                continue
            if p.side == side:
                if p.tranches >= int(s.get("tranches") or 1) or i - p.last_add_i < int(s.get("tranche_gap_bars") or 1):
                    continue
            if check(s.get("entry"), f):
                pending.append(("open", side, float(s.get("size_per_tranche") or 0.5), "开仓条件"))
                break

    if p.side and curve:
        last = idx[min(len(curve), len(idx)) - 1]
        close(1.0, bars[last]["c"], "回测结束", last)
        curve[-1]["eq"] = cash

    bh0 = bars[idx[0]]["o"]
    for pt in curve:
        pt["bh"] = cap0 * pt["px"] / bh0
    res = {"curve": curve, "trades": trades, "liquidated": liquidated,
           "metrics": {"full": metrics(curve, trades, cap0, total_fee, total_fund)}}
    iss, ise = cfg.get("is_start"), cfg.get("is_end")
    if iss and ise:
        ins = [pt for pt in curve if iss <= pt["t"] <= ise]
        oos = [pt for pt in curve if pt["t"] < iss or pt["t"] > ise]
        if len(ins) > 1:
            res["metrics"]["in_sample"] = metrics(ins, [t for t in trades if iss <= t["entry_t"] <= ise])
        after = [pt for pt in curve if pt["t"] > ise]
        before = [pt for pt in curve if pt["t"] < iss]
        if len(oos) > 1:
            res["metrics"]["out_sample"] = metrics_segments([s for s in (before, after) if len(s) > 1],
                                                            [t for t in trades if not (iss <= t["entry_t"] <= ise)])
    return res


def _curve_stats(curve):
    eq = [p["eq"] for p in curve]
    rets = [eq[i] / eq[i - 1] - 1 for i in range(1, len(eq)) if eq[i - 1] > 0]
    peak = eq[0]; mdd = 0.0
    for v in eq:
        peak = max(peak, v); mdd = min(mdd, v / peak - 1 if peak > 0 else -1)
    return eq, rets, mdd


def metrics(curve, trades, cap0=None, fees=None, fund=None):
    return metrics_segments([curve], trades, fees, fund)


def metrics_segments(segs, trades, fees=None, fund=None):
    tot = 1.0; rets_all = []; mdd = 0.0; days = 0; bh = 1.0
    for c in segs:
        eq, rets, m = _curve_stats(c)
        tot *= eq[-1] / eq[0] if eq[0] > 0 else 0
        bh *= c[-1]["px"] / c[0]["px"]
        rets_all += rets; mdd = min(mdd, m); days += len(c) - 1
    mean = sum(rets_all) / len(rets_all) if rets_all else 0
    sd = math.sqrt(sum((r - mean) ** 2 for r in rets_all) / (len(rets_all) - 1)) if len(rets_all) > 1 else 0
    wins = [t for t in trades if t["pnl"] > 0]; losses = [t for t in trades if t["pnl"] <= 0]
    gw = sum(t["pnl"] for t in wins); gl = -sum(t["pnl"] for t in losses)
    out = {
        "total_return": tot - 1,
        "cagr": (tot ** (365 / days) - 1) if days > 0 and tot > 0 else -1.0,
        "max_drawdown": mdd,
        "sharpe": mean / sd * math.sqrt(365) if sd > 0 else 0.0,
        "trades": len(trades),
        "win_rate": len(wins) / len(trades) if trades else None,
        "profit_factor": (gw / gl if gl > 0 else None) if trades else None,
        "avg_hold_bars": sum(t["bars"] for t in trades) / len(trades) if trades else None,
        "buy_hold": bh - 1, "days": days,
    }
    if fees is not None:
        out["fees"] = fees; out["funding"] = fund
    return out
