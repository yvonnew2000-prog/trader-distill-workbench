/* 分批减仓：合成行情，只验证引擎行为，不含任何真实数据 */
const BT=require('../src/engine.js'); let fail=0; const ok=(c,m)=>{ console.log((c?'ok ':'FAIL ')+m); if(!c) fail++; };
const D=864e5, bars=[]; let px=100;
for(let i=0;i<120;i++){ px = i<70?100+Math.sin(i/5)*2 : i<80? px*0.97 : px*1.02; bars.push({t:i*D,o:px,h:px*1.005,l:px*0.995,c:px}); }
const base={long:{enabled:true,entry:{all:[{feature:'ret_7',op:'<',value:-0.1}]},tranches:1,size_per_tranche:0.5},short:{enabled:false},
  exit:{exit_when:{any:[{label:'R4',feature:'ret_7',op:'>',value:0.08}]}},risk:{max_leverage:1}};
const cfg={capital:10000,start_ms:60*D,fee:0,slippage:0,use_funding:false};
const one=BT.run(bars,{},base,cfg), s3=JSON.parse(JSON.stringify(base)); s3.exit.scale_out={steps:3,gap_bars:2};
const three=BT.run(bars,{},s3,cfg);
const ev=three.trades[0].events; const sells=ev.filter(e=>e.act!=='开仓');
ok(one.trades[0].events.length===2,'steps=1 一次性平仓');
ok(sells.length===3,'steps=3 分三批卖出: '+sells.map(e=>e.act).join(','));
ok(Math.abs(sells[0].qty-sells[1].qty)<1e-9&&Math.abs(sells[1].qty-sells[2].qty)<1e-9,'每批数量相等');
ok((sells[1].t-sells[0].t)/D===2&&(sells[2].t-sells[1].t)/D===2,'间隔 2 根');
ok(/分批减仓 1\/3 · 离场 · R4/.test(sells[0].reason)&&sells[2].act==='平仓','原因带批次和规则编号');
const sf=JSON.parse(JSON.stringify(s3)); sf.exit.exit_when.any[0].full=true;
ok(BT.run(bars,{},sf,cfg).trades[0].events.length===2,'full:true 的条件组一次清仓');
console.log('failures:',fail); process.exit(fail?1:0);
