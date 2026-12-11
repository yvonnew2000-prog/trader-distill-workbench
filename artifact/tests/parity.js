const BT=require('../src/engine.js'); const d=require(require('os').tmpdir()+'/parity.json');
const fund={}; for(const k in d.funding) fund[+k]=d.funding[k];
const r=BT.run(d.bars,fund,d.strat,d.cfg); let bad=0;
for(const seg in d.py.metrics) for(const k in d.py.metrics[seg]){ const a=d.py.metrics[seg][k], b=r.metrics[seg][k]; if(a===null? b!==null : Math.abs(a-b)>1e-9*Math.max(1,Math.abs(a))){ bad++; console.log(seg,k,a,b);} }
console.log('trades', d.py.n, r.trades.length, 'last', d.py.last, r.curve[r.curve.length-1].eq, 'mismatches', bad);
