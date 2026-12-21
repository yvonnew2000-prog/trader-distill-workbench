import sys, json, time
sys.path.insert(0,str(__import__('pathlib').Path(__file__).resolve().parents[2]))
from app import marketdata as md, backtest as bt
e=int(time.time()*1000)//86400000*86400000; s=e-1185*86400000
d=md.load(None,'ETH',s,e)
strat={"long":{"enabled":True,"entry":{"all":[{"feature":"ret_7","op":"<","value":-0.1},{"feature":"dd_20","op":"<","value":-0.15}]},"tranches":3,"tranche_gap_bars":2,"size_per_tranche":0.5},"short":{"enabled":True,"entry":{"any":[{"feature":"rsi_14","op":">","value":78},{"feature":"funding_avg_3","op":">","value":0.0003}]},"tranches":1,"size_per_tranche":0.4},"exit":{"take_profit":0.12,"stop_loss":0.08,"max_hold_bars":20,"exit_when":{"any":[{"feature":"sma_ratio_50","op":"between","value":[-0.01,0.01]},{"full":True,"all":[{"feature":"rsi_14","op":">","value":75}]}]},"scale_out":{"steps":3,"gap_bars":2}},"risk":{"max_leverage":3,"deleverage":{"loss_from_avg":0.05,"reduce_to":0.5,"cooldown_bars":3},"cooldown_after_stop_bars":3}}
cfg={"capital":10000,"start_ms":d["bars"][60]["t"],"end_ms":e,"is_start":1760918400000,"is_end":1769817600000,"fee":0.00045,"slippage":0.0005}
r=bt.run(d["bars"],d["funding"],strat,cfg)
json.dump({"bars":d["bars"],"funding":{str(k):v for k,v in d["funding"].items()},"strat":strat,"cfg":cfg,"py":{"metrics":r["metrics"],"n":len(r["trades"]),"last":r["curve"][-1]["eq"]}},open(__import__('tempfile').gettempdir()+'/parity.json','w'))
print(r["metrics"]["full"]["total_return"], len(r["trades"]))
