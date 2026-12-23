/* ---------- 步骤 7：回测（后端模式） ---------- */
const BT_FEATS = {ret_1:'前 1 日涨跌',ret_3:'前 3 日涨跌',ret_7:'前 7 日涨跌',ret_30:'前 30 日涨跌',dd_20:'距 20 日最高价',dd_60:'距 60 日最高价',up_20:'距 20 日最低价',sma_ratio_20:'相对 20 日均线',sma_ratio_50:'相对 50 日均线',vol_20:'20 日年化波动率',rsi_14:'RSI(14)，0–100',funding_8h:'当日平均资金费率（8 小时口径）',funding_avg_3:'前 3 日平均资金费率（8 小时口径）'};
const isoDay = ms => new Date(ms).toISOString().slice(0,10);
const pct = (x,d) => x==null||!Number.isFinite(x) ? '—' : (x*100).toFixed(d??1)+'%';
function btDefaults(){
  const end=new Date(), start=new Date(end.getTime()-3*365*864e5);
  const hl=(S.p.hl||[])[0]; const coin=btGuessAsset();
  return {asset:coin, start:isoDay(start), end:isoDay(end), is_start:hl&&hl.from?isoDay(hl.from):'', is_end:hl&&hl.to?isoDay(hl.to):'', capital:10000, fee:0.045, slippage:0.05, use_funding:true};
}
function btGuessAsset(){
  const n={}; ((S.rules&&S.rules.rules)||[]).forEach(r=>String(r.asset||'').toUpperCase().split(/[^A-Z0-9]+/).forEach(a=>{ if(a&&a.length<=6&&!/^(USDT?|ALL|全部)$/.test(a)) n[a]=(n[a]||0)+1; }));
  const best=Object.entries(n).sort((a,b)=>b[1]-a[1])[0]; return best?best[0]:'BTC';
}
async function btLoad(){
  if(S.bt && S.bt.pid===S.pid) return;
  let d=null; try{ d=await store.get(P.misc(S.pid,'backtest')); }catch(_){}
  S.bt=Object.assign({pid:S.pid, cfg:btDefaults(), strategy:null, text:'', mapped:[], untrans:[], result:null, err:null}, d||{}, {pid:S.pid});
  S.bt.cfg=Object.assign(btDefaults(), S.bt.cfg||{}); S.bt.helper=false;
  for(const k of (S.bt.mkts||[])) await mktGet(k);
}
async function btSave(){ const {pid, ctx, ...rest}=S.bt; const keep=Object.assign({}, rest); if(keep.result){ keep.result=Object.assign({}, keep.result, {curve:btThin(keep.result.curve, 700).map(p=>({t:p.t,eq:Math.round(p.eq*100)/100,bh:Math.round(p.bh*100)/100,px:p.px})), risk_log:(keep.result.risk_log||[]).slice(0,100), trades:(keep.result.trades||[]).slice(-150).map(t=>Object.assign({},t,{events:((t.events||[]).length>12?[...t.events.slice(0,11),t.events[t.events.length-1]]:(t.events||[])).map(e=>({t:e.t,act:e.act,px:Math.round(e.px*100)/100,qty:+(+e.qty).toPrecision(6),reason:String(e.reason||'').slice(0,140)}))}))}); } try{ await store.set(P.misc(S.pid,'backtest'), keep); }catch(e){ dbFail(e); } }
function btThin(c, n){ if(!c||c.length<=n) return c; const step=Math.ceil(c.length/n); return c.filter((_,i)=>i%step===0||i===c.length-1); }
function btPrompt(){
  const ev=((S.rules&&S.rules.rules)||[]).map(r=>Object.assign({},r,evalRule(r))).filter(r=>r.tier!=='out');
  const cur=curSkill();
  const rules=ev.map(r=>r.id+' ['+(r.tier==='in'?'采纳':'观察区')+'] IF '+r.if+' THEN '+r.then+(r.asset?'（资产：'+r.asset+'）':'')).join('\n');
  return '你要把一位交易员的 Skill 翻译成可回测的日线策略 JSON。只能使用下面列出的指标，所有比例用小数（-0.15 表示 -15%），信号在日线收盘时计算、下一根开盘成交。\n\n'+
  '可用指标 feature：\n'+Object.entries(BT_FEATS).filter(([k])=>{ const off=(S.p.dimsOff||[]); return k.startsWith('funding')?!off.includes('deriv'):!off.includes('price'); }).map(([k,v])=>'- '+k+'：'+v).join('\n')+(dimsPrompt()?'\n'+dimsPrompt():'')+'\n比较符 op：< <= > >= between（between 的 value 是 [下限, 上限]）。\n\n'+
  '输出 JSON 结构：\n{"strategy":{"asset":"BTC","timeframe":"1d",\n "long":{"enabled":true,"entry":{"all":[{"feature":"ret_7","op":"<","value":-0.1}]},"tranches":3,"tranche_gap_bars":2,"size_per_tranche":0.5},\n "short":{"enabled":false,"entry":{"all":[]},"tranches":1,"tranche_gap_bars":1,"size_per_tranche":0.5},\n "exit":{"take_profit":0.12,"stop_loss":0.08,"max_hold_bars":20,"exit_when":{"any":[{"label":"R4","feature":"rsi_14","op":">","value":70}]},"scale_out":{"steps":1,"gap_bars":1}},\n "risk":{"max_leverage":3,"deleverage":{"loss_from_avg":0.05,"leverage_above":null,"reduce_to":0.5,"cooldown_bars":3},"cooldown_after_stop_bars":3}},\n "mapped":[{"rule":"R1","how":"翻成了哪个条件，一句话"}],\n "untranslatable":[{"rule":"R4","why":"为什么现有指标表达不了，例如需要新闻、订单簿、宏观日历"}],\n "notes":"关键假设，一两句"}\n\n'+
  '要求：entry 和 exit_when 的每个顶层条件组都要加 "label" 字段，写对应的规则编号（如 {"label":"R2","all":[...]}），回测结果会据此显示开仓 / 平仓原因；entry 用 all 表示同时满足、any 表示任一满足，条件里可以嵌套 {"all":[...]} 或 {"any":[...]} 组合；size_per_tranche 是每批仓位占权益的比例（名义价值），max_leverage 是总名义价值 / 权益的上限；参数尽量取自交易员资料里的数字；止损 stop_loss、止盈 take_profit、最长持有 max_hold_bars 只用规则里明确给出的数字，交易员没有这项行为就填 null，不要自己加保守假设（使用者的风控另有地方设置）；其他资料没给的参数取保守值并写进 notes；回避 / 风控类规则翻成 exit、risk 或开仓条件里的排除条件；规则写的是分批减仓、阶梯式减仓、连续几天卖出时，用 exit.scale_out：steps 是分几批卖完，gap_bars 是每批间隔几根 K 线，离场条件触发后按批卖出，不要简化成一次性全平；只有规则明确要求一次清仓的条件组才加 "full":true；规则只要求一次性平仓时 steps 填 1；每条规则要么出现在 mapped，要么出现在 untranslatable。\n\n'+
  (typeof posLine==='function'&&posLine()?posLine()+'仓位参数必须用上面的链上实测值：size_per_tranche 取“单日加多金额占净值”的中位数，tranches 取 账户实际杠杆 90% 分位 ÷ size_per_tranche 的整数（加满 ≈ 他实际用到的杠杆；系统会再按这个公式校准），tranche_gap_bars 取 1，max_leverage 取交易所杠杆设置；deleverage.leverage_above 只在有降杠杆规则时才设。不要另设保守假设，并在 notes 写明取值来源。\n\n':'')+'交易规则：\n'+rules+'\n\n'+(cur?'Skill 全文（参考）：\n'+cur.md.slice(0,30000):'');
}
/* 多头仓位按链上实测校准：每批 = 单日加多占净值中位数；批数 = 账户杠杆 90% 分位 ÷ 每批（加满 ≈ 他实际用到的杠杆） */
function posCalib(st){ const P=typeof LAB!=='undefined'&&LAB.pos; if(!P||!P.add||!P.acct||!st||!st.long||!st.long.enabled) return null;
  const size=Math.round(P.add.med*1000)/1000, n=Math.max(1, Math.min(60, Math.round(P.acct.p90/size)));
  /* 持仓期间的加仓节奏：他大部分加仓发生在前一日下跌之后（≥60%）时，持仓中按“前一日下跌”加仓，不再要求开仓条件每天都成立 */
  /* 开仓各条件组共有的排除条件（如“不在深度回撤中加仓”）也带进加仓条件 */
  const grp=(st.long.entry&&(st.long.entry.any||[st.long.entry]))||[], key=c=>JSON.stringify([c.feature,c.op,c.value]);
  const common=grp.length?(grp[0].all||[]).filter(c=>c.feature&&grp.every(g=>(g.all||[]).some(d=>key(d)===key(c)))&&/>/.test(c.op)):[];
  const aw=P.add.downShare!=null&&P.add.downShare>=0.6?{label:'链上加仓节奏', all:[{feature:'ret_1', op:'<', value:0}, ...common]}:null;
  /* 加仓频率按他实际：多头持仓天数 ÷ 持仓期间的加仓天数，约每几天加一次 */
  /* 加仓频率：不再按“持仓天数 ÷ 加仓天数”拉开间隔（他的加仓是扎堆的，拉开后仓位远低于实盘），用记录期内回测杠杆和他实盘杠杆对照来检验 */
  const gap=1;
  const ch=st.long.size_per_tranche!==size||st.long.tranches!==n||st.long.tranche_gap_bars!==gap||JSON.stringify(st.long.add_when||null)!==JSON.stringify(aw); st.long.size_per_tranche=size; st.long.tranches=n; st.long.tranche_gap_bars=gap; if(aw) st.long.add_when=aw; else delete st.long.add_when;
  /* 止损 / 止盈只用规则里明确的数字：规则里没有，就按交易员实际（不止损、靠规则分批止盈）置空 */
  const R=((S.rules&&S.rules.rules)||[]).map(r=>String(r.then||'')), hasNum=re=>R.some(t=>re.test(t));
  const dropSL=st.exit&&st.exit.stop_loss!=null&&!hasNum(/止损[：:]?[^；;，,]*?\d+(\.\d+)?\s*%/), dropTP=st.exit&&st.exit.take_profit!=null&&!hasNum(/止盈[：:]?[^；;，,]*?\d+(\.\d+)?\s*%/);
  if(dropSL) st.exit.stop_loss=null; if(dropTP) st.exit.take_profit=null;
  return {dropSL, dropTP, size, n, gap, full:Math.round(size*n*100)/100, p90:P.acct.p90, ch:ch||dropSL||dropTP, aw:!!aw, down:P.add.downShare}; }
async function btConvert(){
  if(S.busy) return; S.busy='把 Skill 翻译成回测策略'; S.ctl=new AbortController(); S.stop=false; render();
  try{
    if(typeof posStats==='function'){ try{ await posStats(); }catch(_){} }
    const r=await ask(btPrompt(),{modelTier:'complex'});
    if(!r||!r.strategy) throw {code:'invalid_json'};
    const st=r.strategy; st.asset=String(st.asset||S.bt.cfg.asset||'BTC').toUpperCase(); let levNote=''; if(typeof credPrep==='function'){ try{ const L=((await credPrep()).levSet||{})[st.asset]; if(L){ st.risk=Object.assign({}, st.risk, {max_leverage:L.lev}); levNote='max_leverage 固定取交易员在交易所的杠杆设置（'+L.lev+'x '+L.mode+'，链上仓位数据）。'; } }catch(_){} }
    S.bt.strategy=st; S.bt.text=JSON.stringify(st,null,2); S.bt.mapped=Array.isArray(r.mapped)?r.mapped:[]; S.bt.untrans=Array.isArray(r.untranslatable)?r.untranslatable:[]; const pc=posCalib(st); if(pc){ S.bt.text=JSON.stringify(st,null,2); levNote+='多头仓位按链上实测校准：每批 '+Math.round(pc.size*1000)/10+'%（单日加多占净值中位）× 最多 '+pc.n+' 批，加满约 '+pc.full+' 倍（≈ 账户杠杆 90% 分位 '+pc.p90+' 倍）'+(pc.aw?'；持仓期间按“前一日下跌”加仓（他 '+Math.round(pc.down*100)+'% 的加多发生在下跌日后）':'')+(pc.dropSL||pc.dropTP?'；规则里没有明确的止损 / 止盈数字，去掉了保守假设，按交易员实际（不止损，按 R4 等规则分批止盈）':'')+'。'; } S.bt.notes=levNote+String(r.notes||'');
    S.bt.cfg.asset=st.asset; S.bt.skillV=(curSkill()||{}).v||null; S.bt.result=null; S.bt.err=null; await btSave(); note('策略已生成，可以检查和修改 JSON，然后运行回测。','ok');
  }catch(e){ console.error('btConvert', e); note(e&&e.code?sampleErr(e):'生成策略失败：'+(e&&e.message||e),'err'); }
  finally{ S.busy=null; S.ctl=null; render(); }
}
async function btRun(){
  if(S.busy) return; let st;
  try{ st=JSON.parse(S.bt.text); }catch(_){ S.bt.err='策略 JSON 格式不对，请检查括号和逗号。'; return render(); }
  const c=S.bt.cfg, coin=String(c.asset||'').toUpperCase(); const errs=BT.validate(st);
  if(errs.length){ S.bt.err='策略有问题：'+errs.join('；'); return render(); }
  const m=await mktGet(coin); if(!m){ S.bt.err='还没有 '+coin+' 的行情数据，先在上面“行情数据”里拉取或上传。'; return render(); }
  const bars=m.t.map((t,i)=>({t,o:m.o[i],h:m.h[i],l:m.l[i],c:m.c[i]})); const fund={}; m.t.forEach((t,i)=>{ if(m.f&&m.f[i]!=null) fund[BT.dayOf(t)]=m.f[i]; });
  const s0=Date.parse(c.start), e0=Date.parse(c.end)+864e5-1; const startMs=Math.max(s0, bars[0].t+60*864e5);
  if(e0-startMs<30*864e5){ S.bt.err='可用区间不足 30 天：'+coin+' 行情覆盖 '+isoDay(m.t[0])+' → '+isoDay(m.t[m.t.length-1])+'，前 60 天用于指标预热。'; return render(); }
  if(c.use_funding && !(m.f||[]).some(x=>x!=null)) note('这份行情没有资金费率，本次回测不计资金费。','');
  S.busy='正在回测'; S.bt.err=null; render(); await new Promise(r=>setTimeout(r,30));
  try{
    const prod=prodGet(), fr=PRODUCT.feeRate(prod), spot=prod.kind==='spot', st2=PRODUCT.constrain(st, prod);
    /* 杠杆以交易员在交易所的设置为准（链上仓位数据），没有这项数据才用策略里的值 */
    if(typeof posStats==='function'){ try{ await posStats(); const pc=posCalib(st2); if(pc&&pc.ch){ const s0=JSON.parse(S.bt.text); posCalib(s0); S.bt.text=JSON.stringify(s0,null,2); note('多头仓位已按链上实测校准：每批 '+Math.round(pc.size*1000)/10+'% × 最多 '+pc.n+' 批，加满约 '+pc.full+' 倍'+(pc.aw?'，持仓期间按“前一日下跌”加仓':'')+(pc.dropSL||pc.dropTP?'；规则里没有明确的止损 / 止盈数字，已去掉回测假设（交易员实盘不止损）':'')+'。',''); } }catch(_){} }
    let levSrc=null; if(!spot&&typeof credPrep==='function'){ try{ const L=((await credPrep()).levSet||{})[coin]; if(L){ st2.risk=Object.assign({}, st2.risk, {max_leverage:L.lev}); levSrc=L; } }catch(_){} } S.bt.levSrc=levSrc;
    const base0={capital:+c.capital, slippage:(+c.slippage)/100, start_ms:startMs, end_ms:e0, is_start:c.is_start?Date.parse(c.is_start):null, is_end:c.is_end?Date.parse(c.is_end)+864e5-1:null};
    const costs={fee:fr.rate/100, use_funding:!spot&&!!c.use_funding};
    /* 先不带风控跑一遍，据此算全局风控的自动值，再带风控正式跑 */
    const raw=BT.run(bars, fund, st2, Object.assign({}, base0, costs)); S.p.riskAuto=rdAuto(st2, raw); saveMeta();
    const base=Object.assign({}, base0, {risk_doc:rdMerged(coin,false)}); S.bt.ctx={bars, fund, st2, base, costs, prod, fr, userRD:rdUserAny()?rdMerged(coin,true):null};
    const r=BT.run(bars, fund, st2, Object.assign({}, base, costs)); r.raw_metrics=raw.metrics; r.risk_src=rdEff().src;
    const gross=BT.run(bars, fund, st2, Object.assign({}, base, {fee:0, use_funding:false}));
    r.product=prodSummary(prod, fr, r, gross, base);
    r.asset=coin; r.range={start:startMs, end:Math.min(e0, m.t[m.t.length-1]), first_bar:m.t[0]}; r.src=m.src;
    S.bt.strategy=st; S.bt.result=Object.assign(r,{at:Date.now(), cfg:Object.assign({},c), skillV:S.bt.skillV||null}); setStep(6); await btSave();
  }catch(e){ S.bt.err='回测失败：'+(e.message||e); }
  finally{ S.busy=null; render(); }
}
/* ---------- 行情数据：拉取器 / CSV ---------- */
const mktCache={};
async function mktGet(coin){ if(!coin) return null; const k=S.pid+'|'+coin; if(k in mktCache) return mktCache[k]; let d=null; try{ d=await store.get(P.misc(S.pid,'mkt_'+coin)); }catch(_){} mktCache[k]=d; return d; }
async function mktPut(m){ const r6=x=>x==null?null:+(+x).toPrecision(7); m.o=m.o.map(r6); m.h=m.h.map(r6); m.l=m.l.map(r6); m.c=m.c.map(r6); if(m.f) m.f=m.f.map(x=>x==null?null:+(+x).toPrecision(5));
  const size=JSON.stringify(m).length; if(size>240000) throw new Error('行情太长（'+m.t.length+' 根），请缩短日期范围');
  await store.set(P.misc(S.pid,'mkt_'+m.coin), m); mktCache[S.pid+'|'+m.coin]=m; S.bt.mkts=[...new Set([...(S.bt.mkts||[]), m.coin])]; await btSave(); }
function mktFromBars(coin, bars, fundDaily, src){ bars=bars.filter(b=>[b.o,b.h,b.l,b.c].every(Number.isFinite)).sort((a,b)=>a.t-b.t); const seen=new Set(); bars=bars.filter(b=>{ const d=BT.dayOf(b.t); if(seen.has(d)) return false; seen.add(d); return true; });
  return {coin, src, at:Date.now(), t:bars.map(b=>BT.dayOf(b.t)), o:bars.map(b=>b.o), h:bars.map(b=>b.h), l:bars.map(b=>b.l), c:bars.map(b=>b.c), f:bars.map(b=>{ const v=fundDaily[BT.dayOf(b.t)]; return v==null?null:v; })}; }
function mktParseCsv(text, fallbackCoin){
  const lines=text.replace(/^\uFEFF/,'').split(/\r?\n/).filter(x=>x.trim()); if(lines.length<2) throw new Error('CSV 是空的');
  const sep=lines[0].includes('\t')?'\t':','; const hd=lines[0].split(sep).map(x=>x.trim().toLowerCase().replace(/^"|"$/g,''));
  const col=(...ns)=>hd.findIndex(h=>ns.includes(h)); const ci={d:col('date','time','timestamp','datetime','日期','时间'), o:col('open','开盘','开盘价'), h:col('high','最高','最高价'), l:col('low','最低','最低价'), c:col('close','收盘','收盘价'), coin:col('coin','symbol','asset','标的','币种'), f8:col('funding_8h','funding','资金费率'), fd:col('funding_daily','funding_day')};
  if([ci.d,ci.h,ci.l,ci.c].some(i=>i<0)) throw new Error('CSV 至少需要 date, high, low, close 列（open 可选，funding_8h 可选）');
  const by={};
  for(const ln of lines.slice(1)){ const v=ln.split(sep).map(x=>x.trim().replace(/^"|"$/g,'')); let ts=v[ci.d]; let t=/^\d{10,13}$/.test(ts)?(+ts<1e12?+ts*1000:+ts):Date.parse(ts.length===10?ts+'T00:00:00Z':ts); if(!Number.isFinite(t)) continue;
    const coin=String(ci.coin>=0?v[ci.coin]:fallbackCoin||'').toUpperCase().replace(/[-_/]?(USDT|USDC|USD|PERP)$/,''); if(!coin) continue;
    const c=+v[ci.c]; const b={t, o:ci.o>=0?+v[ci.o]:c, h:+v[ci.h], l:+v[ci.l], c}; const g=by[coin]||(by[coin]={bars:[],fund:{}}); g.bars.push(b);
    const fv=ci.fd>=0&&v[ci.fd]!==''?+v[ci.fd]:(ci.f8>=0&&v[ci.f8]!==''?+v[ci.f8]*3:null); if(fv!=null&&Number.isFinite(fv)) g.fund[BT.dayOf(t)]=fv; }
  return Object.entries(by).map(([coin,g])=>mktFromBars(coin,g.bars,g.fund,'CSV'));
}
async function mktImport(f){
  try{
    const text=await f.text(); let list=[];
    if(/\.json$/i.test(f.name)){ const j=JSON.parse(text);
      if(j.kind==='hl-market'){ for(const x of j.markets||[]){ const fund={}; for(const k in (x.funding||{})) fund[+k]=x.funding[k]; list.push(mktFromBars(x.coin, x.bars, fund, 'Hyperliquid')); } }
      else throw new Error('不是行情拉取器生成的文件'); }
    else list=mktParseCsv(text, S.bt.cfg.asset);
    if(!list.length) throw new Error('没有读到有效的行');
    for(const m of list) await mktPut(m); S.bt.helper=false;
    note('已导入 '+list.map(m=>m.coin+'（'+m.t.length+' 天，'+isoDay(m.t[0])+' → '+isoDay(m.t[m.t.length-1])+(m.f.some(x=>x!=null)?'，含资金费率':'')+'）').join('、'),'ok');
    if(list.length===1) S.bt.cfg.asset=list[0].coin; await btSave();
  }catch(e){ note('导入行情失败：'+(e.message||e),'err'); }
  render();
}
async function mktFetchDirect(coin, s, e){
  const bars=[]; let st=s; while(st<e){ const r=await hlPost({type:'candleSnapshot',req:{coin,interval:'1d',startTime:st,endTime:e}}); if(!Array.isArray(r)||!r.length) break; r.forEach(k=>bars.push({t:+k.t,o:+k.o,h:+k.h,l:+k.l,c:+k.c})); const last=+r[r.length-1].t; if(r.length<5000||last<=st) break; st=last+1; }
  const fund={}; if(!coin.startsWith('@')){ let fs=bars.length?bars[0].t:s; for(let i=0;i<400;i++){ const r=await hlPost({type:'fundingHistory',coin,startTime:fs,endTime:e}); if(!Array.isArray(r)||!r.length) break; r.forEach(x=>{ const d=BT.dayOf(+x.time); fund[d]=(fund[d]||0)+(+x.fundingRate); }); const last=+r[r.length-1].time; if(r.length<500||last<=fs) break; fs=last+1; await new Promise(z=>setTimeout(z,400)); } }
  return mktFromBars(coin, bars, fund, 'Hyperliquid');
}
async function mktFetch(){
  const c=S.bt.cfg, coins=String(c.asset||'').toUpperCase().split(/[\s,，]+/).filter(Boolean); if(!coins.length) return note('先填标的。','err');
  const s=Date.parse(c.start)-90*864e5, e=Date.parse(c.end)+864e5;
  S.busy='正在拉取 '+coins.join('、')+' 的行情'; render();
  try{ for(const coin of coins){ const m=await mktFetchDirect(coin, s, e); if(!m.t.length) throw new Error(coin+' 在 Hyperliquid 上没有日线'); await mktPut(m); } note('已拉取 '+coins.join('、')+' 的行情。','ok'); S.bt.helper=false; }
  catch(err){ S.bt.helper=true; if(err&&/没有日线/.test(err.message)) note(err.message,'err'); }
  finally{ S.busy=null; render(); }
}
function mktHelperHtml(coins, start, end){
  const E='<'+'/script>';
  const js='const DAY=864e5;const L=document.getElementById("log");const log=t=>{L.textContent+="\\n"+t;};const sleep=ms=>new Promise(r=>setTimeout(r,ms));'+
  'async function post(b){let d=2000;for(let i=0;i<8;i++){try{const r=await fetch("https://api.hyperliquid.xyz/info",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(b)});if(r.status===429||r.status>=500){log("接口限流，等待 "+d/1000+" 秒…");await sleep(d);d=Math.min(d*2,30000);continue;}if(!r.ok)throw new Error("HTTP "+r.status);return await r.json();}catch(e){if(i===7)throw e;await sleep(d);d=Math.min(d*2,30000);}}}'+
  'async function one(coin,s,e){const bars=[];let st=s;while(st<e){const r=await post({type:"candleSnapshot",req:{coin,interval:"1d",startTime:st,endTime:e}});if(!Array.isArray(r)||!r.length)break;r.forEach(k=>bars.push({t:+k.t,o:+k.o,h:+k.h,l:+k.l,c:+k.c}));const last=+r[r.length-1].t;if(r.length<5000||last<=st)break;st=last+1;}'+
  'log(coin+"：日线 "+bars.length+" 根");const funding={};if(!coin.startsWith("@")&&bars.length){let fs=bars[0].t,n=0;for(let i=0;i<500;i++){const r=await post({type:"fundingHistory",coin,startTime:fs,endTime:e});if(!Array.isArray(r)||!r.length)break;r.forEach(x=>{const t=+x.time;const d=t-t%DAY;funding[d]=(funding[d]||0)+(+x.fundingRate);});n+=r.length;const last=+r[r.length-1].time;if(i%10===0)log(coin+"：资金费率已取到 "+new Date(last).toISOString().slice(0,10));if(r.length<500||last<=fs)break;fs=last+1;await sleep(500);}log(coin+"：资金费率 "+n+" 条");}return{coin,bars,funding};}'+
  'async function run(){const coins=document.getElementById("c").value.toUpperCase().split(/[\\s,，]+/).filter(Boolean);const s=Date.parse(document.getElementById("s").value)-90*DAY,e=Date.parse(document.getElementById("e").value)+DAY;if(!coins.length||!Number.isFinite(s)||!Number.isFinite(e)){log("币种或日期不对");return;}'+
  'document.getElementById("go").disabled=true;L.textContent="开始拉取（多拉 90 天用于指标预热），每个币约 1 分钟";try{const markets=[];for(const c of coins)markets.push(await one(c,s,e));const out={kind:"hl-market",version:1,fetchedAt:Date.now(),markets};'+
  'const url=URL.createObjectURL(new Blob([JSON.stringify(out)],{type:"application/json"}));const d=document.getElementById("dl");d.href=url;d.download="hl-market-"+coins.join("-")+".json";d.hidden=false;d.click();log("完成，已下载 hl-market-"+coins.join("-")+".json，把它拖回工作台第 7 步的“行情数据”区域。");}catch(x){log("失败："+(x.message||x)+"。稍后再点开始拉取。");}document.getElementById("go").disabled=false;}'+
  'document.getElementById("go").onclick=run;run();';
  return '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Hyperliquid 行情拉取器</title><style>body{font:15px/1.6 system-ui,"PingFang SC","Microsoft YaHei",sans-serif;max-width:720px;margin:40px auto;padding:0 16px;color:#15171c}input{font:inherit;padding:8px;border:1px solid #ccc;border-radius:8px;margin:4px 8px 4px 0}button,a.b{font:inherit;margin-top:10px;padding:8px 16px;border-radius:8px;border:0;background:#2550e0;color:#fff;cursor:pointer;text-decoration:none;display:inline-block}pre{background:#f4f5f7;padding:12px;border-radius:8px;white-space:pre-wrap;font-size:13px}</style></head><body>'+
  '<h1>Hyperliquid 行情拉取器</h1><p>从 Hyperliquid 公开接口拉取日线 K 线和每小时资金费率（按天汇总），生成一个 .json 文件，拖回交易员蒸馏工作台第 7 步即可回测。只访问公开行情，不涉及任何账户。</p>'+
  '<label>币种（多个用逗号）<br><input id="c" value="'+esc(coins)+'"></label><br><label>开始 <input id="s" type="date" value="'+esc(start)+'"></label><label>结束 <input id="e" type="date" value="'+esc(end)+'"></label><br><button id="go">开始拉取</button> <a id="dl" class="b" hidden>再次下载结果</a><pre id="log">准备就绪</pre><script>'+js+E+'</body></html>';
}
function btChart(res){
  const c=res.curve; if(!c||c.length<2) return '';
  const W=760,H=260,L=56,R=12,T=12,B=28; const t0=c[0].t,t1=c[c.length-1].t;
  const vals=c.flatMap(p=>[p.eq,p.bh]).filter(Number.isFinite); let lo=Math.min(...vals), hi=Math.max(...vals); if(hi===lo) hi=lo+1;
  const x=t=>L+(t-t0)/(t1-t0||1)*(W-L-R), y=v=>T+(1-(v-lo)/(hi-lo))*(H-T-B);
  const path=k=>c.map((p,i)=>(i?'L':'M')+x(p.t).toFixed(1)+' '+y(p[k]).toFixed(1)).join('');
  const cfg=res.cfg||{}; let band='';
  if(cfg.is_start&&cfg.is_end){ const a=Math.max(t0,Date.parse(cfg.is_start)), b=Math.min(t1,Date.parse(cfg.is_end)); if(b>a) band='<rect x="'+x(a).toFixed(1)+'" y="'+T+'" width="'+(x(b)-x(a)).toFixed(1)+'" height="'+(H-T-B)+'" fill="var(--accbg)"/><text x="'+(x(a)+4).toFixed(1)+'" y="'+(T+12)+'" font-size="11" fill="var(--mute)">交易员记录期间</text>'; }
  const ticks=[0,0.25,0.5,0.75,1].map(f=>lo+(hi-lo)*f);
  const yt=ticks.map(v=>'<line x1="'+L+'" x2="'+(W-R)+'" y1="'+y(v).toFixed(1)+'" y2="'+y(v).toFixed(1)+'" stroke="var(--line)" stroke-width="1"/><text x="'+(L-6)+'" y="'+(y(v)+4).toFixed(1)+'" text-anchor="end" font-size="11" fill="var(--mute)">'+Math.round(v).toLocaleString('zh-CN')+'</text>').join('');
  const nx=5, xt=Array.from({length:nx},(_,i)=>t0+(t1-t0)*i/(nx-1)).map(t=>'<text x="'+x(t).toFixed(1)+'" y="'+(H-8)+'" text-anchor="middle" font-size="11" fill="var(--mute)">'+isoDay(t).slice(0,7)+'</text>').join('');
  return '<figure style="margin:12px 0 0"><svg viewBox="0 0 '+W+' '+H+'" width="100%" role="img" aria-label="策略权益与买入持有对比">'+band+yt+xt+'<path d="'+path('bh')+'" fill="none" stroke="var(--mute)" stroke-width="1.5" stroke-dasharray="4 3"/><path d="'+path('eq')+'" fill="none" stroke="var(--acc)" stroke-width="2"/></svg><figcaption class="small mute row" style="gap:16px"><span><b style="color:var(--acc)">━</b> 策略权益</span><span><b style="color:var(--mute)">┅</b> 买入持有 '+esc(res.asset)+'</span></figcaption></figure>';
}
/* SOP 5.3：不判通过 / 不通过，只给风险提示 */
function btHints(res){ const f=res.metrics.full, o=res.metrics.out_sample, h=[];
  /* 仓位还原度：记录期内回测的持仓杠杆 vs 交易员实盘账户杠杆中位 */
  { const P=(typeof LAB!=='undefined'&&LAB.pos)||null, I=res.metrics.in_sample; if(P&&P.acct&&I&&I.avg_leverage!=null){ const a=I.avg_leverage, b=P.acct.med, ratio=b?a/b:null; h.push('仓位还原度：记录期内回测持仓平均杠杆 '+a.toFixed(2)+' 倍，交易员实盘账户杠杆中位 '+b+' 倍'+(ratio!=null?(ratio<0.6?'，回测仓位明显偏小，结果会被低估或抹平':ratio>1.6?'，回测仓位明显偏大':'，基本一致'):'')+'。'); } }
  if(!f.trades) h.push('当前规则在回测期未产生信号，无法评估。建议重新检查规则或补充上传资料。');
  else { if(f.trades<20) h.push('交易样本较少（'+f.trades+' 笔），统计结果参考性有限。'); if(o&&o.total_return<0) h.push('样本外为负收益，建议仅做纸面测试或补充资料。'); if((f.realized_mdd??f.max_drawdown)<-0.5) h.push('回撤较高，稳定版会尝试降低回撤。'); }
  const sc=S.p&&S.p.scope&&S.p.scope.confirmed?S.p.scope:null; if(sc&&res.asset&&(sc.assets||[]).length&&!sc.assets.map(x=>String(x).toUpperCase()).includes(String(res.asset).toUpperCase())) h.push(res.asset+' 不在你确认的适用资产（'+sc.assets.join('、')+'）里，结果属于外推。');
  /* SOP 8：品种适配度 */
  const D=typeof LAB!=='undefined'&&LAB.credData; if(D&&D.seg.length&&res.asset){ const n=D.seg.filter(x=>x.coin===res.asset).length, tot=D.seg.length, cnt={}; D.seg.forEach(x=>cnt[x.coin]=(cnt[x.coin]||0)+1); const main=Object.entries(cnt).sort((a,b)=>b[1]-a[1])[0][0];
    if(!n) h.push('交易员历史未交易过 '+res.asset+'，规则迁移属于外推，可能失效，建议先纸面测试或小仓验证。'); else if(res.asset!==main&&(n<5&&n/tot<0.1)) h.push('交易员历史仅交易 '+res.asset+' '+n+' 笔，样本较少，规则适用性待验证。'); else if(res.asset!==main) h.push('该品种在交易员历史中占 '+Math.round(n/tot*100)+'%（'+n+' 笔），属于其常交易品种。'); }
  else if(typeof credPrep==='function'&&S.p) credPrep();
  return h.length?'<div class="banner err" style="margin-top:8px"><b>风险提示</b><ul class="small" style="margin:4px 0 0 16px">'+h.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul></div>':''; }
function btMetrics(res){
  const m=res.metrics, cols=[['full','全周期'],['in_sample','记录期间'],['out_sample','记录期外']].filter(([k])=>m[k]);
  const n2=v=>v==null?'—':v.toFixed(2), money=v=>v==null?'—':fmtN(Math.round(v));
  const rows=[['总收益','total_return',v=>pct(v)],['年化收益','cagr',v=>pct(v)],['已实现最大回撤（按平仓结算）','realized_mdd',v=>v==null?'—':pct(v)],['未实现最大回撤（逐日盯市）','max_drawdown',v=>pct(v)],['回撤谷底日期','mdd_t',v=>v?isoDay(v):'—'],['Sharpe（年化）','sharpe',n2],['Sortino（年化）','sortino',n2],['交易笔数（轮）','trades',v=>v??'—'],['胜率','win_rate',v=>pct(v,0)],['Profit Factor（总盈利 / 总亏损）','profit_factor',n2],['单笔最大盈利','max_win',money],['单笔最大亏损','max_loss',money],['平均持仓天数','avg_hold_bars',v=>v==null?'—':v.toFixed(1)],['持仓时间占比','time_in_market',v=>v==null?'—':pct(v,0).replace('+','')],['平均杠杆（持仓期间）','avg_leverage',v=>v?v.toFixed(2)+' 倍':'—'],['总成交额','turnover',money],['手续费占初始资金','fee_pct',v=>v==null?'—':(v*100).toFixed(2)+'%'],['同期买入持有','buy_hold',v=>pct(v)],['天数','days',v=>v]];
  const tone=(k,v)=>k==='total_return'||k==='cagr'?(v>0?' style="color:var(--hi)"':v<0?' style="color:var(--lo)"':''):'';
  return '<div class="scroll"><table><thead><tr><th>指标</th>'+cols.map(([,l])=>'<th class="num">'+l+'</th>').join('')+'</tr></thead><tbody>'+rows.map(([l,k,f])=>'<tr><td>'+l+'</td>'+cols.map(([c])=>'<td class="num"'+tone(k,m[c][k])+'>'+esc(f(m[c][k]))+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'+
    btHints(res)+'<p class="small mute" style="margin-top:6px">手续费合计 '+fmtN(Math.round(m.full.fees||0))+' · 资金费合计 '+fmtN(Math.round(m.full.funding||0))+'（正数 = 支出）'+(res.liquidated?' · <b style="color:var(--lo)">账户被强平</b>':'')+'</p>';
}
function btTrades(res){
  const ts=res.trades||[]; if(!ts.length) return '<p class="mute small" style="margin-top:10px">区间内没有触发任何交易。可以放宽开仓条件后再试。</p>';
  /* 每一次开仓、加仓、减仓、平仓单独一行，按时间顺序 */
  const UM=userMode(); const ops=[]; ts.forEach((t,k)=>{ const ev=t.events&&t.events.length?t.events:[{t:t.entry_t,act:'开仓',px:t.avg_entry,qty:null,reason:t.entry_reason||''},{t:t.exit_t,act:'平仓',px:t.exit_px,qty:null,reason:t.reason}];
    ev.forEach((e,n)=>ops.push({round:k+1, side:t.side, t:e.t, act:e.act, px:e.px, usd:e.qty!=null?e.qty*e.px:null, reason:e.reason, pnl:n===ev.length-1&&/平仓/.test(e.act)?t.pnl:null})); });
  const legacy=!ts.some(t=>t.events&&t.events.length);
  const legacyNote=legacy?'<div class="banner err" style="margin-top:12px">这份结果是在“操作明细”上线前生成的，当时没有记录每次开仓、加仓的原因和金额，所以下表这两列是空的。点“重新运行回测”就会补齐。<div class="row" style="margin-top:8px"><button class="sm pri" data-act="btrun"'+(S.busy?' disabled':'')+'>重新运行回测</button></div></div>':'';
  const shown=ops.slice(-300);
  const actColor=a=>/开仓|加仓/.test(a)?'var(--hi)':'var(--lo)';
  const opsTable='<details open style="margin-top:12px"><summary>操作明细（'+ops.length+' 次操作，共 '+ts.length+' 轮'+(ops.length>300?'，显示最近 300 次':'')+'）</summary><p class="small mute" style="margin:6px 0">按时间顺序列出每一次开仓、加仓、减仓、平仓。“轮”指从开仓到清仓的完整一次持仓，本轮盈亏写在清仓那一行。</p><div class="scroll"><table><thead><tr><th>日期</th><th class="num">轮</th><th>操作</th><th>方向</th><th class="num">成交价</th><th class="num">金额(USD)</th>'+(UM?'':'<th>原因</th>')+'<th class="num">本轮盈亏</th></tr></thead><tbody>'+
    shown.map(o=>'<tr><td class="num">'+isoDay(o.t)+'</td><td class="num">'+o.round+'</td><td style="color:'+actColor(o.act)+'">'+esc(o.act.replace(/^加仓(\d+)$/,'加仓（第 $1 批）'))+'</td><td>'+esc(o.side)+'</td><td class="num">'+(+o.px).toPrecision(6)+'</td><td class="num">'+(o.usd!=null?fmtN(Math.round(o.usd)):'—')+'</td>'+(UM?'':'<td class="small">'+esc(o.reason||'')+'</td>')+'<td class="num"'+(o.pnl!=null?' style="color:'+(o.pnl>0?'var(--hi)':'var(--lo)')+'"':'')+'>'+(o.pnl!=null?fmtN(Math.round(o.pnl)):'')+'</td></tr>').join('')+'</tbody></table></div></details>';
  const list=ts.slice(-60).reverse();
  const roundTable='<details style="margin-top:8px"><summary>按轮汇总（'+ts.length+' 轮'+(ts.length>60?'，显示最近 60 轮':'')+'）</summary><div class="scroll"><table><thead><tr><th>方向</th><th>开仓</th><th>清仓</th><th class="num">批次</th><th class="num">均价</th><th class="num">清仓价</th><th class="num">盈亏</th>'+(UM?'':'<th>开仓原因</th><th>清仓原因</th>')+'</tr></thead><tbody>'+
    list.map(t=>'<tr><td>'+esc(t.side)+'</td><td class="num">'+isoDay(t.entry_t)+'</td><td class="num">'+isoDay(t.exit_t)+'</td><td class="num">'+t.tranches+'</td><td class="num">'+(+t.avg_entry).toPrecision(6)+'</td><td class="num">'+(+t.exit_px).toPrecision(6)+'</td><td class="num" style="color:'+(t.pnl>0?'var(--hi)':'var(--lo)')+'">'+fmtN(Math.round(t.pnl))+'</td>'+(UM?'':'<td class="small">'+esc(t.entry_reason||'—')+'</td><td class="small">'+esc(t.reason)+'</td>')+'</tr>').join('')+'</tbody></table></div></details>';
  return legacyNote+opsTable+roundTable;
}

/* ---------- 风控文档：独立于规则，优先级最高。先全局、后单品种，两层都设时取更严的值 ---------- */
const RD_G=[['max_leverage','最大杠杆（倍）','x'],['max_positions','最大持仓数','n'],['max_trade','单笔上限（占净值 %）','%'],['daily_loss','单日最大亏损 %','%'],['max_consec_losses','连续亏损次数','n'],['pause_bars','触发后暂停（天）','n'],['halt_drawdown','停机：净值较峰值回撤 %','%'],['halt_loss','停机：净值较初始亏损 %','%']];
const RD_A=[['max_leverage','最大杠杆（倍）','x'],['max_trade','单笔上限（占净值 %）','%'],['stop_loss','单笔止损 %','%'],['daily_loss','单日最大亏损 %','%']];
const RD_MISS={skip:'不开新仓，已有持仓照常管理',flat:'平掉持仓，不开新仓',halt:'平仓并停机'};
const rdNum=v=>v==null||v===''||!Number.isFinite(+v)?null:+v;
function rdGet(){ return S.p.risk||{global:{missing:'skip'},assets:{}}; }
/* 全局风控必有：每个字段要么用户设定，要么由策略自动给出。
   自动值 = 策略参数（杠杆、每批仓位）+ 不带风控先跑一遍的结果（最差单日、最大回撤、最长连亏）留出余量，
   让策略正常波动不触发，只拦异常。还没跑过回测时用通用默认值。 */
const RD_DEFAULT={max_leverage:2,max_positions:1,max_trade:25,daily_loss:5,max_consec_losses:4,pause_bars:3,halt_drawdown:25,halt_loss:30};
/* 风控字段一定有，但值按交易员实际行为给：有这项行为就写他的数，没有就留空（不设）。
   用户手填的值是“你的附加约束”，只用于稳定版，不改变标准版（标准版 = 蒸馏出的交易员本人）。 */
function rdAuto(st, raw){
  const P=(typeof LAB!=='undefined'&&LAB.pos)||null, lev=+(((st||{}).risk||{}).max_leverage)||null;
  const out={max_leverage:lev!=null?+(+lev).toFixed(2):null, max_positions:P&&P.maxCoins?P.maxCoins:null, max_trade:P&&P.add&&P.add.p90!=null?Math.round(P.add.p90*100):null,
    daily_loss:null, max_consec_losses:null, pause_bars:null, halt_drawdown:null, halt_loss:null, basis:'behavior'};
  return out;
}
/* 每个自动值的来源说明，显示在输入框下面 */
function rdWhy(k){ const a=rdAutoGet(), P=(typeof LAB!=='undefined'&&LAB.pos)||null;
  return ({max_trade: a.max_trade!=null?'= 他单日加多金额占净值的 90% 分位（链上实测）':'没有链上仓位数据，不设',
    max_positions: a.max_positions!=null?'= 他同时持有的币种数最多 '+a.max_positions+' 个（链上实测）':'没有链上仓位数据，不设',
    daily_loss:'交易员没有“单日亏损就停手”的行为，不设', max_consec_losses:'交易员没有“连亏就暂停”的行为，不设', pause_bars:'交易员没有暂停交易的行为，不设',
    halt_drawdown:'交易员没有回撤停机的行为（深度浮亏时继续加仓），不设', halt_loss:'交易员没有亏损停机的行为，不设'})[k]||''; }
function rdAutoGet(){ const a=S.p&&S.p.riskAuto; return a&&a.basis==='behavior'?a:rdAuto(S.bt&&S.bt.strategy,null); }
/* 生效的全局值：用户填了用用户的，没填用自动值。src[k]='user'|'auto' */
function rdEff(){ const g=rdGet().global||{}, a=rdAutoGet(), out={missing:g.missing||'skip'}, src={};
  /* 杠杆以蒸馏结果为准：不用用户填的值 */
  RD_G.forEach(([k])=>{ const u=k==='max_leverage'?null:rdNum(g[k]); out[k]=u!=null?u:a[k]; src[k]=u!=null?'user':(k==='max_leverage'?'distilled':a[k]!=null?'auto':'none'); }); return {g:out, src, auto:a}; }
/* 合并成引擎用的参数：百分比转小数，同一项两层都有时取更严（更小）的值 */
function rdMerged(coin, withUser){
  /* withUser=false：标准版，只用交易员实际行为；true：稳定版基线，叠加你的附加约束（更严的生效） */
  const r=rdGet(), E=rdEff(), g=withUser?E.g:Object.assign({missing:E.g.missing}, E.auto), a=withUser?((r.assets||{})[String(coin||'').toUpperCase()]||{}):{};
  const both=(k,pct)=>{ const v=(k==='max_leverage'?[g[k]]:[g[k],a[k]]).map(rdNum).filter(x=>x!=null); if(!v.length) return null; const m=Math.min(...v); return pct?m/100:m; };
  return {max_leverage:both('max_leverage'), max_positions:rdNum(g.max_positions), max_trade:both('max_trade',1), stop_loss:rdNum(a.stop_loss)!=null?a.stop_loss/100:null, daily_loss:both('daily_loss',1), max_consec_losses:rdNum(g.max_consec_losses), pause_bars:rdNum(g.pause_bars), halt_drawdown:rdNum(g.halt_drawdown)!=null?g.halt_drawdown/100:null, halt_loss:rdNum(g.halt_loss)!=null?g.halt_loss/100:null, missing:g.missing||'skip'};
}
function rdUserAny(){ const r=rdGet(); return RD_G.some(([k])=>k!=='max_leverage'&&rdNum((r.global||{})[k])!=null)||Object.values(r.assets||{}).some(a=>RD_A.some(([k])=>k!=='max_leverage'&&rdNum(a[k])!=null)); }
function rdFmt(v,t){ return rdNum(v)==null?'不设':t==='%'?v+'%':t==='x'?v+' 倍':String(v); }
/* 写进 Skill 和回测执行分开控制：只要设了任何一项，默认写进 Skill；回测是否执行看“回测时执行” */
function rdHasAny(r){ return RD_G.some(([k])=>rdNum((r.global||{})[k])!=null)||Object.values(r.assets||{}).some(a=>RD_A.some(([k])=>rdNum(a[k])!=null)); }
/* 全局风控字段一定有，所以 Skill 里总是带风控一节 */
function rdInSkill(){ return true; }
function riskMd(){
  const r=rdGet(), E=rdEff(), a=E.auto, lv=S.bt&&S.bt.levSrc;
  const why=k=>k==='max_leverage'?(lv?'（交易员交易所设置 '+lv.lev+'x '+lv.mode+'）':'（取自蒸馏策略）'):a[k]!=null?'（交易员实际行为：'+rdWhy(k).replace(/^= /,'')+'）':'（交易员无此行为）';
  const lines=['## 风控文档（独立于规则，优先级最高）','','风控字段一定都有，值按交易员的实际行为填写：他有这项行为就写他的数，没有就写“不设”。每次决策先检查本节，触发的条目优先于下面的开仓、加仓、平仓规则。','','### 交易员实际风控（标准版执行）',...RD_G.map(([k,l,t])=>'- '+l+'：'+rdFmt(a[k],t)+why(k)),'- 单笔止损：不设（交易员实盘不止损，亏损时继续加仓等反弹）','- 数据缺失时：'+RD_MISS[E.g.missing||'skip']];
  const ug=RD_G.filter(([k])=>k!=='max_leverage'&&E.src[k]==='user'), as=Object.entries(r.assets||{}).filter(([,x])=>RD_A.some(([k])=>k!=='max_leverage'&&rdNum(x[k])!=null));
  lines.push('','### 使用者附加约束（只用于稳定版，非交易员本人行为）');
  if(!ug.length&&!as.length) lines.push('- 无'); else { ug.forEach(([k,l,t])=>lines.push('- '+l+'：'+rdFmt(E.g[k],t))); as.forEach(([c,x])=>lines.push('- '+c+'：'+RD_A.filter(([k])=>k!=='max_leverage'&&rdNum(x[k])!=null).map(([k,l,t])=>l+' '+rdFmt(x[k],t)).join('；'))); }
  lines.push('');
  return lines.join('\n');
}
function skillWithRisk(md){ const sm=(typeof scopeMd==='function')?scopeMd():''; if(sm&&!/## 适用范围（用户已确认）/.test(md)){ /* 用户确认的范围替换 Skill 原来的“适用范围”一节，避免两处说法打架 */ const re=/(^|\n)## 适用范围[^\n]*\n[\s\S]*?(?=\n## |$)/; if(re.test(md)) md=md.replace(re,(m0,pre)=>pre+sm.trim()+'\n'); else { const i=md.indexOf('\n## '); md=i<0?md+'\n\n'+sm:md.slice(0,i+1)+sm+'\n'+md.slice(i+1); } } const vm=(typeof variantMd==='function')?variantMd():''; if(vm&&!/## 版本参数：/.test(md)){ const i=md.indexOf('\n## '); md=i<0?md+'\n\n'+vm:md.slice(0,i+1)+vm+'\n'+md.slice(i+1); } const rm=riskMd(); if(!rm||/## 风控文档（独立于规则/.test(md)) return md; const i=md.indexOf('\n## '); return i<0?md+'\n\n'+rm:md.slice(0,i+1)+rm+'\n'+md.slice(i+1); }
function riskPanel(){
  const r=rdGet(), g=r.global||{}, coin=String(S.bt.cfg.asset||'').toUpperCase(), a=(r.assets||{})[coin]||{}, E=rdEff(), au=E.auto;
  const inp=(nm,v,ph)=>'<input name="'+nm+'" type="number" step="any" min="0" value="'+esc(rdNum(v)==null?'':v)+'" placeholder="'+esc(ph)+'" style="width:90px">';
  const others=Object.entries(r.assets||{}).filter(([c])=>c!==coin&&RD_A.some(([k])=>rdNum((r.assets[c]||{})[k])!=null));
  const basis='最大杠杆取交易员在交易所的杠杆设置（链上仓位数据），没有才用蒸馏策略里的值，不能手动改。单笔上限、最大持仓数按他的链上实测行为；单日亏损、连亏暂停、回撤停机、亏损停机这几项他实际都没有，所以是“不设”。';
  return '<div class="panel"><div class="row" style="justify-content:space-between"><div><h3>风控文档 <span class="tag hi">字段必有 · 写进 Skill</span></h3><p class="small mute">每个风控字段都会写进 Skill，但值按<b>交易员实际行为</b>给：他有这项行为就是他的数，没有就是“不设”。<b>标准版只按交易员实际行为回测</b>。你在输入框里填的值是你的附加约束，只用于稳定版，不会改变标准版。</p></div>'+
    '<div class="row"><button class="sm" type="button" data-act="rdclear">清空我的附加约束</button></div></div>'+
    '<p class="small" style="margin-top:6px;color:var(--mid)">'+esc(basis)+'</p>'+
    '<form id="rdform" style="margin-top:10px">'+
    '<h3 style="margin-top:6px">全局（必有）</h3><div class="row" style="gap:12px;flex-wrap:wrap">'+RD_G.map(([k,l,t])=>k==='max_leverage'?'<label class="grp small" style="gap:4px"><span class="mute">'+l+'</span><input value="'+esc(E.g[k])+'" disabled style="width:90px"><span class="small" style="color:var(--mid)">'+(S.bt&&S.bt.levSrc?'取自交易员的交易所设置（'+S.bt.levSrc.lev+'x '+S.bt.levSrc.mode+'）':'取自蒸馏策略')+'：'+rdFmt(E.g[k],t)+'</span></label>':'<label class="grp small" style="gap:4px"><span class="mute">'+l+'</span>'+inp('g_'+k,g[k],'稳定版约束')+'<span class="small" style="color:var(--mid)">交易员：'+rdFmt(au[k],t)+'</span><span class="small mute" style="max-width:220px">'+esc(rdWhy(k))+'</span>'+(E.src[k]==='user'?'<span class="small" style="color:var(--hi)">稳定版约束：'+rdFmt(g[k],t)+'</span>':'')+'</label>').join('')+
    '<label class="grp small" style="gap:4px"><span class="mute">数据缺失时</span><select name="g_missing">'+Object.entries(RD_MISS).map(([k,l])=>'<option value="'+k+'"'+((g.missing||'skip')===k?' selected':'')+'>'+l+'</option>').join('')+'</select></label></div>'+
    '<h3 style="margin-top:10px">单品种 · '+esc(coin||'—')+'（可选，你的附加约束，只用于稳定版）</h3><p class="small mute">交易员实盘不止损，所以标准版单笔止损为“不设”。</p><div class="row" style="gap:12px;flex-wrap:wrap">'+RD_A.filter(([k])=>k!=='max_leverage').map(([k,l])=>'<label class="grp small" style="gap:4px"><span class="mute">'+l+'</span>'+inp('a_'+k,a[k],'稳定版约束')+'</label>').join('')+'</div>'+
    (others.length?'<p class="small mute" style="margin-top:6px">其他品种已设置：'+others.map(([c,x])=>esc(c)+'（'+RD_A.filter(([k])=>rdNum(x[k])!=null).map(([k,l,t])=>l.replace(/（.*）/,'')+' '+rdFmt(x[k],t)).join('，')+'）').join('；')+'。改上面的“标的”就能编辑对应品种。</p>':'')+
    '<p class="small mute" style="margin-top:8px">最大持仓数：单标的回测里同时只有一个持仓，填 0 表示不交易；多品种组合时才会起作用。连续亏损按“轮”计算（开仓到清仓算一轮）。单日亏损按日线收盘净值计算，次日开盘执行。</p>'+
    '<div class="row" style="justify-content:flex-end;margin-top:8px"><button class="sm pri" type="submit">保存风控文档</button></div></form></div>';
}
document.addEventListener('submit', async ev=>{ if(ev.target.id!=='rdform') return; ev.preventDefault(); ev.stopImmediatePropagation(); const fd=new FormData(ev.target), coin=String(S.bt.cfg.asset||'').toUpperCase();
  const r=JSON.parse(JSON.stringify(rdGet())); delete r.on; delete r.skill; r.global=r.global||{}; r.assets=r.assets||{};
  RD_G.forEach(([k])=>{ r.global[k]=rdNum(fd.get('g_'+k)); }); r.global.missing=fd.get('g_missing')||'skip';
  if(coin){ r.assets[coin]={}; RD_A.forEach(([k])=>{ r.assets[coin][k]=rdNum(fd.get('a_'+k)); }); }
  S.p.risk=r; await saveMeta(); note('风控文档已保存。重新运行回测即可看到效果，第 6 步复制或下载的 Skill 已带上这一节。','ok'); render(); }, true);

/* ---------- 产品：平台 × 用户级别 × 产品类型 ---------- */
function prodGet(){ const c=S.bt.cfg; if(c.product) return Object.assign(PRODUCT.defaults(), c.product);
  /* 旧设置只有一个“手续费 %”：等于默认 0.045 时就是 Hyperliquid 永续 Tier 0 吃单；否则按自定义费率处理，保证结果不变 */
  return Object.assign(PRODUCT.defaults(), (+c.fee===0.045||c.fee==null)?{}:{platform:'custom', custom_fee:+c.fee}); }
function prodSeg(curve, base){ const is=base.is_start, ie=base.is_end, out={full:BT.metrics([curve],[])};
  if(is&&ie){ const ins=curve.filter(pt=>pt.t>=is&&pt.t<=ie), segs=[curve.filter(pt=>pt.t<is), curve.filter(pt=>pt.t>ie)].filter(x=>x.length>1); if(ins.length>1) out.in_sample=BT.metrics([ins],[]); if(segs.length) out.out_sample=BT.metrics(segs,[]); }
  return out; }
function prodSummary(prod, fr, r, gross, base){
  const cap0=base.capital, pf=PRODUCT.apply(r.curve, prod, cap0), netM=prodSeg(pf.curve, base), grossM=prodSeg(gross.curve, base);
  const gEnd=gross.curve[gross.curve.length-1].eq, nEnd=pf.curve[pf.curve.length-1].eq, fees=r.metrics.full.fees||0, fund=r.metrics.full.funding||0;
  const ret=m=>({ret:m.total_return, cagr:m.cagr, mdd:m.max_drawdown});
  return {label:PRODUCT.label(prod), fee_note:fr.note, rate:fr.rate, kind:prod.kind, gross_pnl:gEnd-cap0, fees, funding:fund, mgmt:pf.mgmt, perf:pf.perf, net_pnl:nEnd-cap0, other:(nEnd-cap0)-((gEnd-cap0)-fees-fund-pf.mgmt-pf.perf),
    gross:Object.fromEntries(Object.entries(grossM).map(([k,m])=>[k,ret(m)])), net:Object.fromEntries(Object.entries(netM).map(([k,m])=>[k,ret(m)])), prod:Object.assign({},prod)}; }
function prodResult(r){
  const p=r.product; if(!p) return '';
  const cols=[['full','全周期'],['in_sample','记录期间'],['out_sample','记录期外']].filter(([k])=>p.net[k]&&p.gross[k]);
  const money=v=>(v<0?'-':'')+fmtN(Math.abs(Math.round(v))), neg=v=>v?money(-v):'0';
  const rows=[['费前收益（不扣手续费和资金费）',money(p.gross_pnl)],['交易手续费（综合费率 '+p.rate.toFixed(4)+'%/笔）',neg(p.fees)],['资金费'+(p.kind==='spot'?'（现货没有）':''),neg(p.funding)]];
  if(p.kind==='vault') rows.push(['Vault 管理人利润分成 10%',neg(p.perf)]);
  if(p.kind==='fund'){ rows.push(['管理费（年化 '+p.prod.mgmt+'%）',neg(p.mgmt)]); rows.push(['业绩提成（高水位之上 '+p.prod.perf+'%）',neg(p.perf)]); }
  if(Math.abs(p.other)>=1) rows.push(['路径差异（扣费后本金变小，后续仓位和风控触发时点随之变化）',money(p.other)]);
  rows.push(['<b>用户到手（费后收益）</b>','<b>'+money(p.net_pnl)+'</b>']);
  return '<div class="panel" style="margin-top:10px;background:var(--panel2)"><h3>费后收益 · '+esc(p.label)+'</h3><p class="small mute">'+esc(p.fee_note)+'。</p>'+
    '<div class="row" style="gap:16px;align-items:flex-start;margin-top:8px"><div style="flex:1 1 320px"><table><tbody>'+rows.map(([l,v])=>'<tr><td>'+l+'</td><td class="num">'+v+'</td></tr>').join('')+'</tbody></table></div>'+
    '<div style="flex:1 1 320px"><table><thead><tr><th></th>'+cols.map(([,l])=>'<th class="num">'+l+'</th>').join('')+'</tr></thead><tbody>'+
    [['费前收益率','gross','ret'],['费后收益率','net','ret'],['费后年化','net','cagr'],['费后最大回撤','net','mdd']].map(([l,g,k])=>'<tr><td>'+l+'</td>'+cols.map(([c])=>{ const v=p[g][c][k]; return '<td class="num" style="color:'+(k==='mdd'?'inherit':v>0?'var(--hi)':v<0?'var(--lo)':'inherit')+'">'+pct(v)+'</td>'; }).join('')+'</tr>').join('')+'</tbody></table></div></div>'+
    '<p class="small mute" style="margin-top:6px">费前 = 同一策略在零手续费、不计资金费下的结果（滑点照算）。上面的主表和曲线是扣了手续费和资金费、未扣产品费的结果。</p></div>';
}
function prodPanel(){
  const p=prodGet(), fr=PRODUCT.feeRate(p);
  const sel=(nm,opts,v)=>'<select name="'+nm+'">'+opts.map(([k,l])=>'<option value="'+esc(k)+'"'+(String(v)===String(k)?' selected':'')+'>'+esc(l)+'</option>').join('')+'</select>';
  const g=(l,h)=>'<label class="grp small" style="gap:4px"><span class="mute">'+l+'</span>'+h+'</label>';
  const lv=PRODUCT.levels(p);
  return '<div class="panel"><h3>产品</h3><p class="small mute">在什么平台、以什么级别的用户、开什么产品。决定回测用的手续费率、是否有资金费、能不能做空加杠杆，以及要扣的产品费，结果里会给出用户到手的费后收益。</p>'+
    '<form id="prodform" class="row" style="gap:12px;flex-wrap:wrap;align-items:flex-end;margin-top:10px">'+
    g('平台',sel('platform',Object.entries(PRODUCT.PLATFORMS),p.platform))+
    g('产品',sel('kind',Object.entries(PRODUCT.KINDS).filter(([k])=>!(k==='vault'&&p.platform!=='hl')),p.kind))+
    (lv.length?g('用户级别',sel('tier',lv,p.tier)):g('每笔费率 %','<input name="custom_fee" type="number" step="0.001" min="0" value="'+esc(p.custom_fee)+'" style="width:90px">'))+
    (p.platform==='hl'?g('HYPE 质押',sel('stake',Object.entries(PRODUCT.HL_STAKE).map(([k,[l]])=>[k,l]),p.stake)):'')+
    (p.platform==='bn'&&p.kind!=='spot'?'<label class="row small" style="gap:6px"><input type="checkbox" name="bnb"'+(p.bnb?' checked':'')+'> BNB 抵扣</label>':'')+
    (p.platform!=='custom'?g('挂单（maker）占比 %','<input name="maker_pct" type="number" min="0" max="100" step="5" value="'+esc(p.maker_pct)+'" style="width:80px">'):'')+
    (p.kind==='fund'?g('年化管理费 %','<input name="mgmt" type="number" min="0" step="0.5" value="'+esc(p.mgmt)+'" style="width:80px">')+g('业绩提成 %','<input name="perf" type="number" min="0" step="1" value="'+esc(p.perf)+'" style="width:80px">'):'')+
    '</form><p class="small" style="margin-top:8px">当前综合费率 <b>'+fr.rate.toFixed(4)+'%</b> / 笔（吃单 '+fr.taker.toFixed(4)+'%，挂单 '+fr.maker.toFixed(4)+'%）· '+esc(fr.note)+(p.kind==='spot'?' · 现货：只做多，杠杆上限 1 倍，不计资金费':'')+(p.kind==='vault'?' · Vault 用管理人账户的费率，期末对盈利收 10% 分成':'')+'</p>'+
    '<p class="small mute">费率来源：Hyperliquid 官方文档（交易费率、Vault 分成），币安 U 本位合约和现货 VIP 费率（2026-12 查询）。平台调整费率后请以官网为准，或改用“自定义”。</p></div>';
}
document.addEventListener('change', ev=>{ const f=ev.target.closest&&ev.target.closest('#prodform'); if(!f||!S.bt) return; ev.stopImmediatePropagation(); const fd=new FormData(f), cur=prodGet();
  const p=Object.assign({}, cur, {platform:fd.get('platform')||cur.platform, kind:fd.get('kind')||cur.kind});
  if(p.platform!==cur.platform){ p.tier=0; if(p.kind==='vault'&&p.platform!=='hl') p.kind='perp'; }
  else { ['tier','maker_pct','mgmt','perf','custom_fee'].forEach(k=>{ if(fd.has(k)) p[k]=+fd.get(k); }); if(fd.has('stake')) p.stake=fd.get('stake'); p.bnb=!!fd.get('bnb'); }
  S.bt.cfg.product=p; btSave(); render(); }, true);
function rdResult(r){
  if(!r.risk_doc) return '<p class="small mute" style="margin-top:6px">风控文档：本次未启用。</p>';
  const d=r.risk_doc, set=[['max_leverage','杠杆 ≤ ',v=>v+' 倍'],['max_trade','单笔 ≤ ',v=>(v*100).toFixed(0)+'%'],['stop_loss','止损 ',v=>(v*100).toFixed(0)+'%'],['daily_loss','单日亏损 ',v=>(v*100).toFixed(0)+'%'],['max_consec_losses','连亏 ',v=>v+' 轮暂停'],['halt_drawdown','回撤停机 ',v=>(v*100).toFixed(0)+'%'],['halt_loss','亏损停机 ',v=>(v*100).toFixed(0)+'%']].filter(([k])=>d[k]!=null).map(([k,l,f])=>l+f(d[k])).join('，');
  const cnt={}; (r.risk_log||[]).forEach(e=>cnt[e.kind]=(cnt[e.kind]||0)+1);
  const rm=r.raw_metrics&&r.raw_metrics.full, cmp=rm?'不带风控时：收益 '+pct(rm.total_return)+'，最大回撤 '+pct(rm.max_drawdown)+'。':'';
  return '<div class="banner" style="margin-top:8px"><b>风控文档已执行</b>（'+esc(set||'交易员没有额外风控行为')+'；标准版只按交易员实际行为执行'+(S.bt&&S.bt.levSrc?'，杠杆取自交易所设置 '+S.bt.levSrc.lev+'x '+S.bt.levSrc.mode:'')+(S.bt&&S.bt.ctx&&S.bt.ctx.userRD?'；你的附加约束只用于稳定版':'')+'）。'+esc(cmp)+'触发：'+(Object.keys(cnt).length?Object.entries(cnt).map(([k,n])=>esc(k)+' '+n+' 次').join('，'):'无')+'。'+(r.halted?' <b style="color:var(--lo)">'+isoDay(r.halted.t)+' 停机：'+esc(r.halted.why)+'</b>，之后不再交易。':'')+
    ((r.risk_log||[]).length?'<details style="margin-top:6px"><summary class="small">风控事件明细</summary><ul class="small">'+r.risk_log.slice(0,100).map(e=>'<li>'+isoDay(e.t)+' · '+esc(e.kind)+' · '+esc(e.note)+'</li>').join('')+'</ul></details>':'')+'</div>';
}
function mktPanel(){
  const b=S.bt, list=(b.mkts||[]); const coin=String(b.cfg.asset||'').toUpperCase(); const has=list.includes(coin);
  const rows=list.map(k=>{ const m=mktCache[S.pid+'|'+k]; return '<span class="tag'+(k===coin?' hi':'')+'">'+esc(k)+(m?' · '+m.t.length+' 天 · '+isoDay(m.t[0])+' → '+isoDay(m.t[m.t.length-1])+(m.f&&m.f.some(x=>x!=null)?' · 含资金费':' · 无资金费')+' · '+esc(m.src||''):'')+'</span>'; }).join(' ');
  const helper=b.helper?'<div class="banner" style="margin-top:10px"><b>还差一步。</b>页面运行在沙盒里，不能直接访问 Hyperliquid。请下载行情拉取器，用浏览器打开，它会拉取 '+esc(coin)+' 从 '+esc(b.cfg.start)+' 起的日线和资金费率并下载一个 hl-market-….json，再把它拖到本区域或点“导入行情文件”。<div class="row" style="margin-top:8px">'+(S.dl?'<button class="sm pri" data-act="mkthelper">下载行情拉取器</button>':'')+'<button class="sm" data-act="mktcopy">复制拉取器代码</button></div></div>':'';
  return '<div class="panel" data-btdrop="1"><div class="row" style="justify-content:space-between"><div><h3>行情数据</h3><p class="small mute">回测需要标的的日线；资金费率可选。可以从 Hyperliquid 拉取，也可以上传你自己的 CSV（列：date, open, high, low, close，可选 funding_8h 和 coin；适合其他交易所或股票）。</p></div><div class="row">'+
    '<button class="sm'+(has?'':' pri')+'" data-act="mktfetch"'+(S.busy?' disabled':'')+'>从 Hyperliquid 拉取 '+esc(coin||'')+'</button><button class="sm" data-act="mktpick">导入行情文件</button></div></div>'+
    (rows?'<div style="margin-top:8px">'+rows+'</div>':'<p class="small" style="margin-top:8px;color:var(--mid)">还没有行情数据。</p>')+helper+'</div>';
}
/* 实验室面板出错时只影响自己，不拖垮整个第 7 步 */
function labSafe(fn){ try{ return fn(); }catch(e){ console.error(fn.name, e); return '<div class="banner err" style="margin-top:10px">'+esc(fn.name)+' 显示出错：'+esc(e.message||e)+'</div>'; } }
function vBacktest(){
  if(!S.bt || S.bt.pid!==S.pid){ btLoad().then(render); return busyBox('正在载入回测设置'); }
  const b=S.bt, c=b.cfg, hasSkill=S.skills.length>0; const curV=hasSkill?curSkill().v:null; const stale=!!(b.text&&hasSkill&&b.skillV!==curV);
  const inp=(k,l,type,extra)=>'<label class="grp small" style="gap:4px"><span class="mute">'+l+'</span><input data-bt="'+k+'" type="'+(type||'text')+'" value="'+esc(c[k])+'"'+(extra||'')+'></label>';
  const set='<div class="panel"><h2>第 7 步 · 回测</h2><p class="small mute" style="margin:6px 0 12px">回测在你的浏览器里运行，用下面导入的日线行情和资金费率。信号按日线收盘计算、次日开盘成交；止损先于止盈判定；包含手续费、滑点和每日资金费。“记录期间”默认取导入地址的成交覆盖时段，用来对比交易员实际操作期和其他时期的表现。</p>'+
    '<div class="row" style="gap:12px;align-items:flex-end">'+inp('asset','标的','text',' style="width:90px"')+inp('start','开始','date')+inp('end','结束','date')+inp('is_start','记录期间 · 开始','date')+inp('is_end','记录期间 · 结束','date')+inp('capital','初始资金','number',' style="width:110px" min="100"')+inp('slippage','滑点 %','number',' style="width:80px" step="0.01" min="0"')+
    '<label class="row small" style="gap:6px"><input type="checkbox" data-bt="use_funding"'+(c.use_funding?' checked':'')+'> 计入资金费</label></div></div>';
  const mapped=(b.mapped.length||b.untrans.length)?'<div class="row" style="gap:16px;align-items:flex-start;margin-top:12px"><div style="flex:1 1 300px"><h3>已翻译 '+b.mapped.length+'</h3><ul class="small">'+b.mapped.map(m=>'<li><b>'+esc(m.rule)+'</b> '+esc(m.how)+'</li>').join('')+'</ul></div><div style="flex:1 1 300px"><h3>无法回测 '+b.untrans.length+'</h3><ul class="small">'+b.untrans.map(m=>'<li><b>'+esc(m.rule)+'</b> '+esc(m.why)+'</li>').join('')+'</ul></div></div>'+(b.notes?'<p class="small mute" style="margin-top:6px">假设：'+esc(b.notes)+'</p>':''):'';
  const strat=mktPanel()+prodPanel()+riskPanel()+'<div class="panel"><div class="row" style="justify-content:space-between"><div><h3>策略</h3><p class="small mute">由 Claude 把 Skill 里的规则翻成可执行条件。你可以直接改 JSON 里的数字再回测。</p></div><button class="sm'+(b.text&&!stale?'':' pri')+'" data-act="btconvert"'+(S.busy||!hasSkill?' disabled':'')+'>'+(b.text?'重新翻译':'把 Skill 转成可回测策略')+'</button></div>'+
    (hasSkill?'':'<p class="small" style="color:var(--mid);margin-top:8px">还没有 Skill，先完成第 6 步。</p>')+
    (stale?'<div class="banner err" style="margin-top:10px">当前策略是按 '+(b.skillV?'Skill V'+b.skillV:'旧版 Skill')+' 翻译的，当前使用的是 Skill V'+curV+'。直接运行测的还是旧规则，请先点“重新翻译”。</div>':'')+
    (b.text&&userMode()?'<p class="small mute" style="margin-top:8px">策略已生成。用户视图不展示具体开仓、平仓条件。</p>':'')+(b.text&&!userMode()?'<textarea id="btjson" spellcheck="false" style="width:100%;min-height:260px;margin-top:10px;font-family:ui-monospace,Menlo,monospace;font-size:12px">'+esc(b.text)+'</textarea>':'')+(userMode()?'':mapped)+
    (b.err?'<div class="banner err" style="margin-top:10px">'+esc(b.err)+'</div>':'')+
    '<div class="row" style="justify-content:flex-end;margin-top:12px"><button class="pri" data-act="btrun"'+(S.busy||!b.text?' disabled':'')+'>运行回测</button></div></div>';
  const r=b.result;
  const res=r?'<div class="panel"><div class="row" style="justify-content:space-between"><h3>结果 · '+(r.skillV?'Skill V'+r.skillV+' · ':'')+esc(r.asset)+' '+isoDay(r.range.start)+' → '+isoDay(r.range.end)+'</h3><span class="small mute">'+esc(new Date(r.at).toLocaleString('zh-CN',{hour12:false}))+'</span></div>'+
    (r.range.start>Date.parse(c.start)+864e5*2?'<p class="small" style="color:var(--mid)">'+esc(r.asset)+' 在 Hyperliquid 的日线从 '+isoDay(r.range.first_bar)+' 开始，扣除 60 天指标预热后从 '+isoDay(r.range.start)+' 起算。</p>':'')+
    btChart(r)+btMetrics(r)+prodResult(r)+rdResult(r)+btTrades(r)+'</div>'+(S.bt.ctx?'':'<div class="banner" style="margin-top:10px">版本对比、变量对照和规则收益归因需要本次打开页面后运行过一次回测（在你的浏览器里几秒就能跑完）。<div class="row" style="margin-top:8px"><button class="sm pri" data-act="btrun"'+(S.busy?' disabled':'')+'>运行回测</button></div></div>')+labSafe(variantPanel)+(userMode()?'':labSafe(varTestPanel)+labSafe(perfPanel))+labSafe(mergePanel):'';
  const later='<div class="panel"><h3>第 8–10 步 · Vault 与经营权（未接入）</h3><p class="small mute">创建 Vault、公开或私密经营、定价依赖 R25 / TopNod 的账户与资金接口。</p></div>';
  return (S.busy?busyBox():'')+set+strat+res+later;
}
document.addEventListener('change', ev=>{ const el=ev.target.closest&&ev.target.closest('[data-bt]'); if(!el||!S.bt) return; const k=el.dataset.bt; S.bt.cfg[k]=el.type==='checkbox'?el.checked:el.value; if(k==='asset') S.bt.cfg.asset=String(el.value).toUpperCase().trim(); btSave(); });
document.addEventListener('input', ev=>{ if(ev.target.id==='btjson' && S.bt){ S.bt.text=ev.target.value; clearTimeout(S.btT); S.btT=setTimeout(btSave, 800); } });
document.addEventListener('click', ev=>{ const b=ev.target.closest&&ev.target.closest('[data-act]'); if(!b) return; if(b.dataset.act==='btconvert') btConvert(); if(b.dataset.act==='btrun') btRun();
  if(b.dataset.act==='rdclear'){ const cur=rdGet(); S.p.risk=Object.assign({}, cur, {global:{missing:(cur.global||{}).missing||'skip'}, assets:{}}); saveMeta(); note('已清空你的附加约束，稳定版也只按交易员行为加版本参数。','ok'); render(); }
  if(b.dataset.act==='mktfetch') mktFetch();
  if(b.dataset.act==='mktpick'){ const i=document.createElement('input'); i.type='file'; i.accept='.json,.csv,.tsv,.txt'; i.onchange=()=>{ if(i.files[0]) mktImport(i.files[0]); }; i.click(); }
  if(b.dataset.act==='mkthelper'){ const c=S.bt.cfg; S.dl.save({filename:'hyperliquid-行情拉取器-'+String(c.asset).slice(0,12)+'.html', data:mktHelperHtml(c.asset, isoDay(Date.parse(c.start)), c.end)}).catch(()=>note('下载没有完成，可以改用“复制拉取器代码”。','err')); }
  if(b.dataset.act==='mktcopy'){ const c=S.bt.cfg; navigator.clipboard.writeText(mktHelperHtml(c.asset, c.start, c.end)).then(()=>note('已复制。在电脑上新建文本文件，粘贴后保存为 .html，再用浏览器打开。','ok'),()=>note('复制失败','err')); }
});
['dragover','dragleave','drop'].forEach(type=>document.addEventListener(type, ev=>{ const z=ev.target.closest&&ev.target.closest('[data-btdrop]'); if(!z) return; ev.preventDefault(); ev.stopPropagation(); z.classList.toggle('drag', type==='dragover'); if(type==='drop'&&ev.dataTransfer.files[0]) mktImport(ev.dataTransfer.files[0]); }, true));
