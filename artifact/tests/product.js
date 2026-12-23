/* 产品模块：费率换算和产品费，合成数据 */
const P=require('../src/product.js'); let fail=0; const ok=(c,m)=>{ console.log((c?'ok ':'FAIL ')+m); if(!c) fail++; };
const near=(a,b)=>Math.abs(a-b)<1e-9;
ok(near(P.feeRate({}).rate,0.045),'默认 = Hyperliquid 永续 Tier 0 吃单 0.045%（和旧默认一致）');
ok(near(P.feeRate({platform:'hl',tier:0,stake:'diamond'}).taker,0.027),'HL Diamond 质押 40% 折扣 → 0.027%');
ok(near(P.feeRate({platform:'hl',tier:2,maker_pct:50}).rate,(0.035+0.008)/2),'挂单占比按比例混合');
ok(near(P.feeRate({platform:'hl',kind:'spot',tier:0}).rate,0.07),'HL 现货 Tier 0 0.07%');
ok(near(P.feeRate({platform:'bn',tier:0}).rate,0.05),'币安合约普通用户 0.05%');
ok(near(P.feeRate({platform:'bn',tier:9,bnb:true}).taker,0.017*0.9),'币安 VIP9 + BNB 9 折');
ok(near(P.feeRate({platform:'bn',kind:'spot',tier:0}).rate,0.1),'币安现货 0.1%');
ok(near(P.feeRate({platform:'custom',custom_fee:0.03}).rate,0.03),'自定义费率');
const D=864e5, cv=[10000,11000,10500,12000].map((eq,i)=>({t:i*D,eq}));
const v=P.apply(cv,{kind:'vault'},10000); ok(near(v.perf,200)&&near(v.curve[3].eq,11800),'Vault 期末分走盈利的 10%');
ok(near(P.apply([10000,9000].map((eq,i)=>({t:i*D,eq})),{kind:'vault'},10000).perf,0),'亏损时不收分成');
const f=P.apply(cv,{kind:'fund',mgmt:0,perf:20},10000); ok(Math.abs(f.perf-(200+(10800*12000/11000-10800)*0.2))<1e-6,'托管产品高水位提成: '+f.perf.toFixed(2));
const f2=P.apply([10000,10000,10000].map((eq,i)=>({t:i*D,eq})),{kind:'fund',mgmt:3.65,perf:0},10000); ok(Math.abs(f2.mgmt-10000*0.0001*2)<0.05,'管理费按日计提: '+f2.mgmt.toFixed(3));
const s=P.constrain({short:{enabled:true},risk:{max_leverage:3}},{kind:'spot'}); ok(!s.short.enabled&&s.risk.max_leverage===1,'现货：不做空、杠杆 ≤1');
console.log('failures:',fail); process.exit(fail?1:0);
