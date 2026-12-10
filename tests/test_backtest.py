import math
from app import backtest as bt

DAY = 86_400_000


def bars_from(closes, spread=0.01):
    out = []
    for i, c in enumerate(closes):
        o = closes[i - 1] if i else c
        out.append({"t": i * DAY, "o": o, "h": max(o, c) * (1 + spread), "l": min(o, c) * (1 - spread), "c": c, "v": 1})
    return out


def strat(**kw):
    s = {"long": {"enabled": True, "entry": {"all": [{"feature": "ret_1", "op": "<", "value": -0.05}]}, "tranches": 1, "size_per_tranche": 1.0},
         "short": {"enabled": False}, "exit": {"take_profit": 0.05, "stop_loss": 0.5}, "risk": {"max_leverage": 1}}
    s.update(kw)
    return s


def test_features_no_lookahead():
    closes = [100 + i for i in range(80)]
    f1 = bt.compute_features(bars_from(closes), {})
    f2 = bt.compute_features(bars_from(closes[:50] + [1] * 30), {})
    assert f1[49] == f2[49]  # 第 49 根的指标只依赖它之前的数据


def test_entry_next_open_and_take_profit():
    closes = [100] * 30 + [90] + [92, 100, 100, 100]
    b = bars_from(closes, spread=0)
    r = bt.run(b, {}, strat(), {"capital": 1000, "fee": 0, "slippage": 0})
    t = r["trades"][0]
    assert t["entry_t"] == 31 * DAY and math.isclose(t["avg_entry"], 90)  # 跌 10% 当天收盘出信号，次日按开盘 90 成交
    assert t["reason"] == "止盈" and math.isclose(t["exit_px"], 94.5)
    assert math.isclose(t["pnl"], 1000 / 90 * 4.5, rel_tol=1e-9)


def test_stop_loss_checked_before_take_profit():
    closes = [100] * 30 + [90, 90, 90]
    b = bars_from(closes, spread=0)
    b[31].update(h=200, l=10)  # 同一根既碰止盈又碰止损
    r = bt.run(b, {}, strat(exit={"take_profit": 0.05, "stop_loss": 0.1}), {"capital": 1000, "fee": 0, "slippage": 0})
    assert r["trades"][0]["reason"] == "止损"


def test_funding_charged_to_longs():
    closes = [100] * 30 + [90] + [90] * 10
    b = bars_from(closes, spread=0)
    fund = {i * DAY: 0.001 for i in range(len(b))}
    r0 = bt.run(b, {}, strat(exit={"max_hold_bars": 5}), {"capital": 1000, "fee": 0, "slippage": 0, "use_funding": False})
    r1 = bt.run(b, fund, strat(exit={"max_hold_bars": 5}), {"capital": 1000, "fee": 0, "slippage": 0, "use_funding": True})
    assert r1["metrics"]["full"]["funding"] > 0
    assert r1["curve"][-1]["eq"] < r0["curve"][-1]["eq"]


def test_liquidation_with_leverage():
    closes = [100] * 30 + [90, 60, 30, 30]
    b = bars_from(closes, spread=0)
    s = strat(exit={}, risk={"max_leverage": 3})
    s["long"]["size_per_tranche"] = 3
    r = bt.run(b, {}, s, {"capital": 1000, "fee": 0, "slippage": 0})
    assert r["liquidated"] and r["curve"][-1]["eq"] <= 1e-6


def test_validate():
    assert bt.validate({"long": {"enabled": True, "entry": {"all": [{"feature": "nope", "op": "<", "value": 1}]}}})
    assert not bt.validate(strat())
