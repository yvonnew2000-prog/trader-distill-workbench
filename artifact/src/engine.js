/* BT_ENGINE_START */
const BT = (()=>{
const DAY = 864e5;
const FEATURES = {ret_1:'前 1 日涨跌',ret_3:'前 3 日涨跌',ret_7:'前 7 日涨跌',ret_30:'前 30 日涨跌',dd_20:'距 20 日最高价',dd_60:'距 60 日最高价',up_20:'距 20 日最低价',sma_ratio_20:'相对 20 日均线',sma_ratio_50:'相对 50 日均线',vol_20:'20 日年化波动率',rsi_14:'RSI(14)，0–100',funding_8h:'当日平均资金费率（8 小时口径）',funding_avg_3:'前 3 日平均资金费率（8 小时口径）'};
const OPS = new Set(['<','<=','>','>=','between']);
const dayOf = t => t - (((t % DAY) + DAY) % DAY);
function features(bars, funding){
  const c=bars.map(b=>b.c), h=bars.map(b=>b.h), l=bars.map(b=>b.l), n=bars.length, out=[];
  const rets=[null]; for(let i=1;i<n;i++) rets.push(c[i]/c[i-1]-1);
  const f8=bars.map(b=>{ const v=funding[dayOf(b.t)]; return v==null?null:v/3; });
  let gains=null, losses=null;
  const mx=(a,s,e)=>{ let m=-Infinity; for(let j=s;j<=e;j++) if(a[j]>m) m=a[j]; return m; };
  const mn=(a,s,e)=>{ let m=Infinity; for(let j=s;j<=e;j++) if(a[j]<m) m=a[j]; return m; };
  const sum=(a,s,e)=>{ let x=0; for(let j=s;j<=e;j++) x+=a[j]; return x; };
  for(let i=0;i<n;i++){
    const f={};
    for(const k of [1,3,7,30]) f['ret_'+k]= i>=k ? c[i]/c[i-k]-1 : null;
    f.dd_20 = i>=19 ? c[i]/mx(h,i-19,i)-1 : null;
    f.dd_60 = i>=59 ? c[i]/mx(h,i-59,i)-1 : null;
    f.up_20 = i>=19 ? c[i]/mn(l,i-19,i)-1 : null;
    f.sma_ratio_20 = i>=19 ? c[i]/(sum(c,i-19,i)/20)-1 : null;
    f.sma_ratio_50 = i>=49 ? c[i]/(sum(c,i-49,i)/50)-1 : null;
    if(i>=20){ const r=rets.slice(i-19,i+1), m=r.reduce((a,b)=>a+b,0)/20; f.vol_20=Math.sqrt(r.reduce((a,x)=>a+(x-m)**2,0)/19)*Math.sqrt(365); } else f.vol_20=null;
    if(i===14){ let g=0,ls=0; for(let j=1;j<=14;j++){ g+=Math.max(c[j]-c[j-1],0); ls+=Math.max(c[j-1]-c[j],0); } gains=g/14; losses=ls/14; }
    else if(i>14){ const d=c[i]-c[i-1]; gains=(gains*13+Math.max(d,0))/14; losses=(losses*13+Math.max(-d,0))/14; }
    f.rsi_14 = gains==null ? null : (losses===0 ? 100 : 100-100/(1+gains/losses));
    f.funding_8h=f8[i];
    const w=f8.slice(Math.max(0,i-2),i+1).filter(x=>x!=null); f.funding_avg_3 = w.length===3 ? w.reduce((a,b)=>a+b,0)/3 : null;
    out.push(f);
  }
  return out;
}
function cond(c, f){ if(c&&(c.all||c.any)&&!c.feature) return check(c,f); const v=f[c&&c.feature]; if(v==null) return false; const x=c.value;
  switch(c.op){ case '<': return v<x; case '<=': return v<=x; case '>': return v>x; case '>=': return v>=x; case 'between': return Array.isArray(x)&&x[0]<=v&&v<=x[1]; } return false; }
/* 说明命中了哪组条件：有 label 用 label（如 R2），并附上当时的指标值 */
const PCT=new Set(['ret_1','ret_3','ret_7','ret_30','dd_20','dd_60','up_20','sma_ratio_20','sma_ratio_50','vol_20']);
function fmtV(k,v){ if(v==null||!Number.isFinite(+v)) return String(v); if(PCT.has(k)) return (v*100).toFixed(1)+'%'; if(k.startsWith('funding')) return (v*100).toFixed(4)+'%'; return (+v).toFixed(1); }
function condText(c,f){ if(c&&(c.all||c.any)&&!c.feature) return (c.all||c.any).filter(x=>cond(x,f)).map(x=>condText(x,f)).join('，'); const v=f[c.feature]; return c.feature+' '+fmtV(c.feature,v)+' '+c.op+' '+(Array.isArray(c.value)?'['+c.value.map(x=>fmtV(c.feature,x)).join(', ')+']':fmtV(c.feature,c.value)); }
function why(b, f, base){
  if(!b) return base;
  if(b.any&&b.any.length){ const i=b.any.findIndex(c=>cond(c,f)); if(i<0) return base; const c=b.any[i]; const lab=c.label||b.label||(b.any.length>1?'第 '+(i+1)+' 组':''); return (lab?lab+'：':'')+condText(c,f); }
  return (b.label?b.label+'：':'')+condText(b,f);
}
function check(b, f){ if(!b) return false; if(b.all&&b.all.length) return b.all.every(c=>cond(c,f)); if(b.any&&b.any.length) return b.any.some(c=>cond(c,f)); return false; }
function validate(s){
  const errs=[];
  const walk=list=>{ for(const c of list){ if(c&&(c.all||c.any)&&!c.feature){ walk([...(c.all||[]),...(c.any||[])]); continue; } if(!(c.feature in FEATURES)) errs.push('未知指标 '+c.feature); if(!OPS.has(c.op)) errs.push('未知比较符 '+c.op); } }; const ew=((s.exit||{}).exit_when)||{};
  for(const side of ['long','short']){ const x=s[side]||{}; if(!x.enabled) continue; const blk=x.entry||{}; const cs=[...(blk.all||[]),...(blk.any||[])];
    if(!cs.length) errs.push(side+'：没有开仓条件');
    walk([...cs,...(ew.all||[]),...(ew.any||[])]); }
  const so=(s.exit||{}).scale_out; if(so&&!(+so.steps>=1)) errs.push('scale_out.steps 需为 ≥1 的整数');
  if(!['long','short'].some(k=>(s[k]||{}).enabled)) errs.push('多空都没有启用');
  return [...new Set(errs)];
}
function run(bars, funding, s, cfg){
  const F=features(bars, funding);
  const start=cfg.start_ms ?? bars[0].t, end=cfg.end_ms ?? bars[bars.length-1].t;
  const idx=[]; bars.forEach((b,i)=>{ if(b.t>=start&&b.t<=end) idx.push(i); });
  if(idx.length<2) throw new Error('所选区间内 K 线不足');
  const fee=cfg.fee ?? 0.00045, slip=cfg.slippage ?? 0.0005, useF=cfg.use_funding!==false;
  /* 风控文档（cfg.risk_doc，已合并全局和单品种，取更严的值）独立于策略规则，优先级最高 */
  const RD=cfg.risk_doc||null, num=v=>v==null||v===''||!Number.isFinite(+v)?null:+v, lo=(...a)=>{ const x=a.map(num).filter(v=>v!=null); return x.length?Math.min(...x):null; };
  const risk=s.risk||{}, ex=Object.assign({}, s.exit||{}), dl=risk.deleverage||{}, cdStop=+risk.cooldown_after_stop_bars||0;
  const maxLev=RD&&num(RD.max_leverage)!=null?Math.min(+risk.max_leverage||3, +RD.max_leverage):(+risk.max_leverage||3);
  if(RD&&num(RD.stop_loss)!=null) ex.stop_loss=lo(ex.stop_loss, RD.stop_loss);
  const rdTrade=RD?num(RD.max_trade):null, rdDay=RD?num(RD.daily_loss):null, rdConsec=RD?num(RD.max_consec_losses):null, rdPause=RD?Math.max(1,Math.round(num(RD.pause_bars)||1)):1, rdHaltDD=RD?num(RD.halt_drawdown):null, rdHaltLoss=RD?num(RD.halt_loss):null, rdMiss=RD?(RD.missing||'skip'):null, rdNoPos=RD&&num(RD.max_positions)!=null&&+RD.max_positions<1;
  const used=new Set(); const walkF=b=>{ if(!b) return; if(b.feature) used.add(b.feature); [...(b.all||[]),...(b.any||[])].forEach(walkF); }; ['long','short'].forEach(k=>{ if((s[k]||{}).enabled) walkF(s[k].entry); }); walkF(ex.exit_when);
  let pauseUntil=-1, halted=null, consec=0, peak=+cfg.capital||10000, prevEq=null; const riskLog=[];
  let cash=+cfg.capital||10000; const cap0=cash;
  const newPos=()=>({side:0,qty:0,avg:0,tranches:0,opened_i:-1,last_add_i:-1,entry_t:0,fees:0,funding:0,realized:0,events:[],so_left:0,so_next_i:-1,so_reason:''});
  let p=newPos(); const trades=[], curve=[]; let pending=[]; let cooldown=-1, dlCool=-1, totFee=0, totFund=0, liquidated=false;
  const equity=px=>cash+(p.side?p.qty*(px-p.avg)*p.side:0);
  const fill=(side,qty,price)=>{ const px=price*(1+slip*side); const f=qty*px*fee; cash-=f; totFee+=f; p.fees+=f; return px; };
  function close(frac, price, reason, i){
    const q=p.qty*frac; const px=fill(-p.side,q,price); const pnl=q*(px-p.avg)*p.side; cash+=pnl; p.realized+=pnl; p.qty-=q;
    p.events.push({t:bars[i].t, act:frac<0.999?'减仓':'平仓', px, qty:q, reason});
    if(frac>=0.999||p.qty<=1e-12){ consec=(p.realized-p.fees-p.funding)<0?consec+1:0; if(rdConsec&&consec>=rdConsec){ pauseUntil=Math.max(pauseUntil,i+rdPause); riskLog.push({t:bars[i].t, kind:'连续亏损', note:'连续亏损 '+consec+' 轮，暂停开仓 '+rdPause+' 天'}); consec=0; }
      trades.push({side:p.side===1?'多':'空', entry_t:p.entry_t, exit_t:bars[i].t, avg_entry:p.avg, exit_px:px, tranches:p.tranches, pnl:p.realized-p.fees-p.funding, fees:p.fees, funding:p.funding, bars:i-p.opened_i, reason, entry_reason:(p.events.find(e=>e.act==='开仓')||{}).reason||'', events:p.events}); p=newPos(); }
  }
  function open(side, frac, price, reason, i){
    const eq=equity(price); if(eq<=0) return;
    let add=Math.min(frac*eq, Math.max(0, maxLev*eq-p.qty*price)); if(rdTrade!=null) add=Math.min(add, rdTrade*eq); if(add<=eq*0.001) return;
    const q=add/price; const px=fill(side,q,price);
    if(p.side===0){ p.side=side; p.opened_i=i; p.entry_t=bars[i].t; }
    p.avg=(p.avg*p.qty+px*q)/(p.qty+q); p.qty+=q; p.tranches++; p.last_add_i=i; p.so_left=0;
    p.events.push({t:bars[i].t, act:p.tranches===1?'开仓':'加仓'+p.tranches, px, qty:q, reason});
  }
  for(let n=0;n<idx.length;n++){
    const i=idx[n], b=bars[i];
    for(const [kind,side,frac,reason] of pending){ if(kind==='close'&&p.side) close(frac,b.o,reason,i); else if(kind==='open'&&(p.side===0||p.side===side)) open(side,frac,b.o,reason,i); }
    pending=[];
    if(p.side){
      const worst=p.side===1?b.l:b.h, best=p.side===1?b.h:b.l;
      const liq=p.qty?p.avg-p.side*(cash/p.qty):null;
      if(liq!=null&&((p.side===1&&worst<=liq)||(p.side===-1&&worst>=liq))){ close(1,liq/(1+slip*-p.side),'强平',i); cash=Math.max(cash,0); liquidated=cash<=1e-9; }
      else{
        const sl=ex.stop_loss, tp=ex.take_profit;
        if(sl){ const sp=p.avg*(1-p.side*sl); if((p.side===1&&worst<=sp)||(p.side===-1&&worst>=sp)){ close(1,p.side===1?Math.min(b.o,sp):Math.max(b.o,sp),'止损',i); cooldown=i+cdStop; } }
        if(p.side&&tp){ const tpp=p.avg*(1+p.side*tp); if((p.side===1&&best>=tpp)||(p.side===-1&&best<=tpp)) close(1,p.side===1?Math.max(b.o,tpp):Math.min(b.o,tpp),'止盈',i); }
      }
    }
    if(p.side&&useF){ const r=funding[dayOf(b.t)]; if(r){ const amt=p.qty*b.c*r*p.side; cash-=amt; totFund+=amt; p.funding+=amt; } }
    const eq=equity(b.c); curve.push({t:b.t, eq, px:b.c, pos:eq>0?p.side*p.qty*b.c/eq:0});
    if(liquidated||eq<=0) break;
    if(n===idx.length-1) break;
    const f=F[i];
    /* 风控文档：先于一切策略信号。停机 → 单日亏损 → 数据缺失 */
    if(RD){
      peak=Math.max(peak,eq); const dayRet=prevEq>0?eq/prevEq-1:0; prevEq=eq;
      if(halted){ if(p.side) pending.push(['close',0,1,'风控 · 停机']); continue; }
      const ddp=eq/peak-1, tot=eq/cap0-1;
      if((rdHaltDD!=null&&ddp<=-rdHaltDD)||(rdHaltLoss!=null&&tot<=-rdHaltLoss)){ halted={t:b.t, why:rdHaltDD!=null&&ddp<=-rdHaltDD?'净值较峰值回撤 '+(ddp*100).toFixed(1)+'%':'净值较初始亏损 '+(tot*100).toFixed(1)+'%'}; riskLog.push({t:b.t, kind:'停机', note:halted.why}); if(p.side) pending.push(['close',0,1,'风控 · 停机：'+halted.why]); continue; }
      if(rdDay!=null&&dayRet<=-rdDay){ riskLog.push({t:b.t, kind:'单日亏损', note:'当日 '+(dayRet*100).toFixed(1)+'%，平仓并暂停 '+rdPause+' 天'}); pauseUntil=Math.max(pauseUntil,i+1+rdPause); if(p.side){ pending.push(['close',0,1,'风控 · 单日亏损 '+(dayRet*100).toFixed(1)+'%']); continue; } }
      const gap=n>0&&b.t-bars[idx[n-1]].t>1.5*DAY, miss=[...used].filter(k=>f[k]==null);
      if(gap||miss.length){ const why=gap?'行情缺口':'缺少 '+miss.join('、');
        if(rdMiss==='halt'){ halted={t:b.t, why:'数据缺失：'+why}; riskLog.push({t:b.t, kind:'停机', note:halted.why}); if(p.side) pending.push(['close',0,1,'风控 · 停机：数据缺失']); continue; }
        if(rdMiss==='flat'&&p.side){ riskLog.push({t:b.t, kind:'数据缺失', note:why+'，平仓'}); pending.push(['close',0,1,'风控 · 数据缺失：'+why]); continue; }
        if(!riskLog.length||riskLog[riskLog.length-1].kind!=='数据缺失') riskLog.push({t:b.t, kind:'数据缺失', note:why+'，不开新仓'}); pauseUntil=Math.max(pauseUntil,i+1); }
    }
    if(p.side){
      const held=i-p.opened_i, mh=ex.max_hold_bars;
      if(mh&&held>=mh){ pending.push(['close',0,1,'持仓到期']); continue; }
      /* 分批减仓：exit.scale_out={steps,gap_bars}。离场条件触发后分 steps 批卖出，每隔 gap_bars 根卖一批；命中带 "full":true 的条件组则一次清仓；期间再加仓会取消剩余批次 */
      const so=ex.scale_out||{}, steps=Math.max(1,Math.round(+so.steps||1)), gap=Math.max(1,Math.round(+so.gap_bars||1));
      if(p.so_left===0&&check(ex.exit_when,f)){ const r='离场 · '+why(ex.exit_when,f,'离场条件'); const g=ex.exit_when.any?ex.exit_when.any.find(c=>cond(c,f)):ex.exit_when;
        if(steps<=1||(g&&g.full)){ pending.push(['close',0,1,r]); continue; } p.so_left=steps; p.so_next_i=i; p.so_reason=r; }
      if(p.so_left>0&&i>=p.so_next_i){ const k=steps-p.so_left+1; pending.push(['close',0,1/p.so_left,'分批减仓 '+k+'/'+steps+' · '+p.so_reason]); p.so_left--; p.so_next_i=i+gap; continue; }
      if((dl.leverage_above||dl.loss_from_avg)&&i>=dlCool){
        const lev=eq>0?p.qty*b.c/eq:99, loss=(b.c/p.avg-1)*p.side;
        if((dl.leverage_above&&lev>dl.leverage_above)||(dl.loss_from_avg&&loss<=-Math.abs(dl.loss_from_avg))){ pending.push(['close',0,1-(+(dl.reduce_to??0.5)),'降杠杆']); dlCool=i+(+dl.cooldown_bars||3); continue; }
      }
    }
    if(i<cooldown||i<pauseUntil||halted||rdNoPos) continue;
    for(const [side,key] of [[1,'long'],[-1,'short']]){
      const x=s[key]||{}; if(!x.enabled||!(p.side===0||p.side===side)) continue;
      if(p.side===side&&(p.tranches>=(+x.tranches||1)||i-p.last_add_i<(+x.tranche_gap_bars||1))) continue;
      /* 已持有同向仓位时，有 add_when 就按 add_when 加仓（交易员持仓期间的加仓节奏），否则仍按开仓条件 */
      const cond=(p.side===side&&x.add_when)?x.add_when:x.entry;
      if(check(cond,f)){ pending.push(['open',side,+(x.size_per_tranche||0.5),why(cond,f,p.side===side&&x.add_when?'加仓条件':'开仓条件')]); break; }
    }
  }
  if(p.side&&curve.length){ const last=idx[Math.min(curve.length,idx.length)-1]; close(1,bars[last].c,'回测结束',last); curve[curve.length-1].eq=cash; }
  const bh0=bars[idx[0]].o; curve.forEach(pt=>pt.bh=cap0*pt.px/bh0);
  const res={curve, trades, liquidated, risk_log:riskLog, halted, risk_doc:RD, metrics:{full:metrics([curve],trades,totFee,totFund)}};
  const is=cfg.is_start, ie=cfg.is_end;
  if(is&&ie){
    const ins=curve.filter(pt=>pt.t>=is&&pt.t<=ie), before=curve.filter(pt=>pt.t<is), after=curve.filter(pt=>pt.t>ie);
    if(ins.length>1) res.metrics.in_sample=metrics([ins], trades.filter(t=>t.entry_t>=is&&t.entry_t<=ie));
    const segs=[before,after].filter(x=>x.length>1); if(segs.length) res.metrics.out_sample=metrics(segs, trades.filter(t=>!(t.entry_t>=is&&t.entry_t<=ie)));
  }
  return res;
}
function metrics(segs, trades, fees, fund){
  let tot=1, bh=1, mdd=0, days=0; const rets=[];
  for(const c of segs){ const eq=c.map(p=>p.eq); for(let i=1;i<eq.length;i++) if(eq[i-1]>0) rets.push(eq[i]/eq[i-1]-1);
    let pk=eq[0]; for(const v of eq){ pk=Math.max(pk,v); mdd=Math.min(mdd, pk>0?v/pk-1:-1); }
    tot*= eq[0]>0?eq[eq.length-1]/eq[0]:0; bh*=c[c.length-1].px/c[0].px; days+=c.length-1; }
  const mean=rets.length?rets.reduce((a,b)=>a+b,0)/rets.length:0; const sd=rets.length>1?Math.sqrt(rets.reduce((a,r)=>a+(r-mean)**2,0)/(rets.length-1)):0;
  const wins=trades.filter(t=>t.pnl>0), los=trades.filter(t=>t.pnl<=0), gw=wins.reduce((a,t)=>a+t.pnl,0), gl=-los.reduce((a,t)=>a+t.pnl,0);
  const m={total_return:tot-1, cagr:days>0&&tot>0?tot**(365/days)-1:-1, max_drawdown:mdd, sharpe:sd>0?mean/sd*Math.sqrt(365):0, trades:trades.length,
    win_rate:trades.length?wins.length/trades.length:null, profit_factor:trades.length?(gl>0?gw/gl:null):null, avg_hold_bars:trades.length?trades.reduce((a,t)=>a+t.bars,0)/trades.length:null, buy_hold:bh-1, days};
  if(fees!=null){ m.fees=fees; m.funding=fund; }
  /* SOP 5.2 指标包：Sortino、已实现 / 未实现回撤、回撤谷底时间、单笔最大盈亏、持仓时间占比、平均杠杆、总成交额、手续费占比 */
  const dn=rets.filter(r=>r<0), dsd=dn.length?Math.sqrt(dn.reduce((a,r)=>a+r*r,0)/rets.length):0; m.sortino=dsd>0?mean/dsd*Math.sqrt(365):0;
  let trough=null, wpk=-1, wmdd=0; for(const c of segs){ let pk=c[0].eq; for(const pt of c){ pk=Math.max(pk,pt.eq); const d=pk>0?pt.eq/pk-1:-1; if(d<wmdd){ wmdd=d; trough=pt.t; } } } m.mdd_t=trough;
  const eq0=segs.length&&segs[0].length?segs[0][0].eq:0; let rq=eq0, rpk=eq0, rmdd=0; trades.slice().sort((a,b)=>a.exit_t-b.exit_t).forEach(t=>{ rq+=t.pnl; rpk=Math.max(rpk,rq); if(rpk>0) rmdd=Math.min(rmdd,rq/rpk-1); }); m.realized_mdd=rmdd;
  m.max_win=trades.length?Math.max(...trades.map(t=>t.pnl)):null; m.max_loss=trades.length?Math.min(...trades.map(t=>t.pnl)):null;
  const pts=segs.flat(), held=pts.filter(pt=>pt.pos); m.time_in_market=pts.length?held.length/pts.length:null; m.avg_leverage=held.length?held.reduce((a,pt)=>a+Math.abs(pt.pos),0)/held.length:0;
  m.turnover=trades.reduce((a,t)=>a+(t.events||[]).reduce((b,e)=>b+(e.qty||0)*(e.px||0),0),0); if(fees!=null&&eq0>0) m.fee_pct=fees/eq0;
  return m;
}
return {FEATURES, features, validate, run, metrics, DAY, dayOf, check, cond};
})();
/* BT_ENGINE_END */
if(typeof module!=='undefined') module.exports=BT;
