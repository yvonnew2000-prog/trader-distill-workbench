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
  S.bt.cfg=Object.assign(btDefaults(), S.bt.cfg||{});
}
async function btSave(){ const {pid, ...rest}=S.bt; const keep=Object.assign({}, rest); if(keep.result){ keep.result=Object.assign({}, keep.result, {curve:btThin(keep.result.curve, 1500)}); } try{ await store.set(P.misc(S.pid,'backtest'), keep); }catch(e){ dbFail(e); } }
function btThin(c, n){ if(!c||c.length<=n) return c; const step=Math.ceil(c.length/n); return c.filter((_,i)=>i%step===0||i===c.length-1); }
function btPrompt(){
  const ev=((S.rules&&S.rules.rules)||[]).map(r=>Object.assign({},r,evalRule(r))).filter(r=>r.tier!=='out');
  const cur=S.skills[S.skills.length-1];
  const rules=ev.map((r,i)=>'R'+(i+1)+' ['+(r.tier==='in'?'采纳':'观察区')+'] IF '+r.if+' THEN '+r.then+(r.asset?'（资产：'+r.asset+'）':'')).join('\n');
  return '你要把一位交易员的 Skill 翻译成可回测的日线策略 JSON。只能使用下面列出的指标，所有比例用小数（-0.15 表示 -15%），信号在日线收盘时计算、下一根开盘成交。\n\n'+
  '可用指标 feature：\n'+Object.entries(BT_FEATS).map(([k,v])=>'- '+k+'：'+v).join('\n')+'\n比较符 op：< <= > >= between（between 的 value 是 [下限, 上限]）。\n\n'+
  '输出 JSON 结构：\n{"strategy":{"asset":"BTC","timeframe":"1d",\n "long":{"enabled":true,"entry":{"all":[{"feature":"ret_7","op":"<","value":-0.1}]},"tranches":3,"tranche_gap_bars":2,"size_per_tranche":0.5},\n "short":{"enabled":false,"entry":{"all":[]},"tranches":1,"tranche_gap_bars":1,"size_per_tranche":0.5},\n "exit":{"take_profit":0.12,"stop_loss":0.08,"max_hold_bars":20,"exit_when":{"any":[{"feature":"rsi_14","op":">","value":70}]}},\n "risk":{"max_leverage":3,"deleverage":{"loss_from_avg":0.05,"leverage_above":null,"reduce_to":0.5,"cooldown_bars":3},"cooldown_after_stop_bars":3}},\n "mapped":[{"rule":"R1","how":"翻成了哪个条件，一句话"}],\n "untranslatable":[{"rule":"R4","why":"为什么现有指标表达不了，例如需要新闻、订单簿、宏观日历"}],\n "notes":"关键假设，一两句"}\n\n'+
  '要求：entry 用 all 表示同时满足、any 表示任一满足；size_per_tranche 是每批仓位占权益的比例（名义价值），max_leverage 是总名义价值 / 权益的上限；参数尽量取自交易员资料里的数字，资料没给的取保守值并写进 notes；回避 / 风控类规则翻成 exit、risk 或开仓条件里的排除条件；每条规则要么出现在 mapped，要么出现在 untranslatable。\n\n'+
  '交易规则：\n'+rules+'\n\n'+(cur?'Skill 全文（参考）：\n'+cur.md.slice(0,30000):'');
}
async function btConvert(){
  if(S.busy) return; S.busy='把 Skill 翻译成回测策略'; S.ctl=new AbortController(); S.stop=false; render();
  try{
    const r=await ask(btPrompt(),{modelTier:'complex'});
    if(!r||!r.strategy) throw {code:'invalid_json'};
    const st=r.strategy; st.asset=String(st.asset||S.bt.cfg.asset||'BTC').toUpperCase();
    S.bt.strategy=st; S.bt.text=JSON.stringify(st,null,2); S.bt.mapped=Array.isArray(r.mapped)?r.mapped:[]; S.bt.untrans=Array.isArray(r.untranslatable)?r.untranslatable:[]; S.bt.notes=String(r.notes||'');
    S.bt.cfg.asset=st.asset; S.bt.result=null; S.bt.err=null; await btSave(); note('策略已生成，可以检查和修改 JSON，然后运行回测。','ok');
  }catch(e){ console.error('btConvert', e); note(e&&e.code?sampleErr(e):'生成策略失败：'+(e&&e.message||e),'err'); }
  finally{ S.busy=null; S.ctl=null; render(); }
}
async function btRun(){
  if(S.busy) return; let st;
  try{ st=JSON.parse(S.bt.text); }catch(_){ S.bt.err='策略 JSON 格式不对，请检查括号和逗号。'; return render(); }
  const c=S.bt.cfg; S.busy='正在拉取行情并回测（某个币第一次拉取约 1 分钟，之后有缓存）'; S.bt.err=null; render();
  try{
    const r=await fetch('/api/backtest/run',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({strategy:st, asset:c.asset, start:c.start, end:c.end, is_start:c.is_start||null, is_end:c.is_end||null, capital:+c.capital, fee:(+c.fee)/100, slippage:(+c.slippage)/100, use_funding:!!c.use_funding})});
    const j=await r.json().catch(()=>({}));
    if(!r.ok) throw new Error(j.detail||('HTTP '+r.status));
    S.bt.strategy=st; S.bt.result=Object.assign(j,{at:Date.now(), cfg:Object.assign({},c)}); setStep(6); await btSave();
  }catch(e){ S.bt.err='回测失败：'+(e.message||e); }
  finally{ S.busy=null; render(); }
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
function btMetrics(res){
  const m=res.metrics, cols=[['full','全周期'],['in_sample','记录期间'],['out_sample','记录期外']].filter(([k])=>m[k]);
  const rows=[['总收益','total_return',v=>pct(v)],['年化收益','cagr',v=>pct(v)],['最大回撤','max_drawdown',v=>pct(v)],['夏普（年化）','sharpe',v=>v==null?'—':v.toFixed(2)],['交易次数','trades',v=>v??'—'],['胜率','win_rate',v=>pct(v,0)],['盈亏比（总盈利 / 总亏损）','profit_factor',v=>v==null?'—':v.toFixed(2)],['平均持仓天数','avg_hold_bars',v=>v==null?'—':v.toFixed(1)],['同期买入持有','buy_hold',v=>pct(v)],['天数','days',v=>v]];
  const tone=(k,v)=>k==='total_return'||k==='cagr'?(v>0?' style="color:var(--hi)"':v<0?' style="color:var(--lo)"':''):'';
  return '<div class="scroll"><table><thead><tr><th>指标</th>'+cols.map(([,l])=>'<th class="num">'+l+'</th>').join('')+'</tr></thead><tbody>'+rows.map(([l,k,f])=>'<tr><td>'+l+'</td>'+cols.map(([c])=>'<td class="num"'+tone(k,m[c][k])+'>'+esc(f(m[c][k]))+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'+
    '<p class="small mute" style="margin-top:6px">手续费合计 '+fmtN(Math.round(m.full.fees||0))+' · 资金费合计 '+fmtN(Math.round(m.full.funding||0))+'（正数 = 支出）'+(res.liquidated?' · <b style="color:var(--lo)">账户被强平</b>':'')+'</p>';
}
function btTrades(res){
  const ts=res.trades||[]; if(!ts.length) return '<p class="mute small" style="margin-top:10px">区间内没有触发任何交易。可以放宽开仓条件后再试。</p>';
  const list=ts.slice(-60).reverse();
  return '<details style="margin-top:12px"><summary>逐笔交易（'+ts.length+' 笔'+(ts.length>60?'，显示最近 60 笔':'')+'）</summary><div class="scroll"><table><thead><tr><th>方向</th><th>开仓</th><th>平仓</th><th class="num">批次</th><th class="num">均价</th><th class="num">平仓价</th><th class="num">盈亏</th><th>原因</th></tr></thead><tbody>'+
    list.map(t=>'<tr><td>'+esc(t.side)+'</td><td class="num">'+isoDay(t.entry_t)+'</td><td class="num">'+isoDay(t.exit_t)+'</td><td class="num">'+t.tranches+'</td><td class="num">'+(+t.avg_entry).toPrecision(6)+'</td><td class="num">'+(+t.exit_px).toPrecision(6)+'</td><td class="num" style="color:'+(t.pnl>0?'var(--hi)':'var(--lo)')+'">'+fmtN(Math.round(t.pnl))+'</td><td>'+esc(t.reason)+'</td></tr>').join('')+'</tbody></table></div></details>';
}
function vBacktest(){
  if(!S.bt || S.bt.pid!==S.pid){ btLoad().then(render); return busyBox('正在载入回测设置'); }
  const b=S.bt, c=b.cfg, hasSkill=S.skills.length>0;
  const inp=(k,l,type,extra)=>'<label class="grp small" style="gap:4px"><span class="mute">'+l+'</span><input data-bt="'+k+'" type="'+(type||'text')+'" value="'+esc(c[k])+'"'+(extra||'')+'></label>';
  const set='<div class="panel"><h2>第 7 步 · 回测</h2><p class="small mute" style="margin:6px 0 12px">行情和资金费率来自 Hyperliquid 公共接口（日线，最早约 2020-08）。信号按日线收盘计算、次日开盘成交；止损先于止盈判定；包含手续费、滑点和每日资金费。“记录期间”默认取导入地址的成交覆盖时段，用来对比交易员实际操作期和其他时期的表现。</p>'+
    '<div class="row" style="gap:12px;align-items:flex-end">'+inp('asset','标的（HL 币种）','text',' style="width:90px"')+inp('start','开始','date')+inp('end','结束','date')+inp('is_start','记录期间 · 开始','date')+inp('is_end','记录期间 · 结束','date')+inp('capital','初始资金','number',' style="width:110px" min="100"')+inp('fee','手续费 %','number',' style="width:80px" step="0.005" min="0"')+inp('slippage','滑点 %','number',' style="width:80px" step="0.01" min="0"')+
    '<label class="row small" style="gap:6px"><input type="checkbox" data-bt="use_funding"'+(c.use_funding?' checked':'')+'> 计入资金费</label></div></div>';
  const mapped=(b.mapped.length||b.untrans.length)?'<div class="row" style="gap:16px;align-items:flex-start;margin-top:12px"><div style="flex:1 1 300px"><h3>已翻译 '+b.mapped.length+'</h3><ul class="small">'+b.mapped.map(m=>'<li><b>'+esc(m.rule)+'</b> '+esc(m.how)+'</li>').join('')+'</ul></div><div style="flex:1 1 300px"><h3>无法回测 '+b.untrans.length+'</h3><ul class="small">'+b.untrans.map(m=>'<li><b>'+esc(m.rule)+'</b> '+esc(m.why)+'</li>').join('')+'</ul></div></div>'+(b.notes?'<p class="small mute" style="margin-top:6px">假设：'+esc(b.notes)+'</p>':''):'';
  const strat='<div class="panel"><div class="row" style="justify-content:space-between"><div><h3>策略</h3><p class="small mute">由 Claude 把 Skill 里的规则翻成可执行条件。你可以直接改 JSON 里的数字再回测。</p></div><button class="sm'+(b.text?'':' pri')+'" data-act="btconvert"'+(S.busy||!hasSkill?' disabled':'')+'>'+(b.text?'重新翻译':'把 Skill 转成可回测策略')+'</button></div>'+
    (hasSkill?'':'<p class="small" style="color:var(--mid);margin-top:8px">还没有 Skill，先完成第 6 步。</p>')+
    (b.text?'<textarea id="btjson" spellcheck="false" style="width:100%;min-height:260px;margin-top:10px;font-family:ui-monospace,Menlo,monospace;font-size:12px">'+esc(b.text)+'</textarea>':'')+mapped+
    (b.err?'<div class="banner err" style="margin-top:10px">'+esc(b.err)+'</div>':'')+
    '<div class="row" style="justify-content:flex-end;margin-top:12px"><button class="pri" data-act="btrun"'+(S.busy||!b.text?' disabled':'')+'>运行回测</button></div></div>';
  const r=b.result;
  const res=r?'<div class="panel"><div class="row" style="justify-content:space-between"><h3>结果 · '+esc(r.asset)+' '+isoDay(r.range.start)+' → '+isoDay(r.range.end)+'</h3><span class="small mute">'+esc(new Date(r.at).toLocaleString('zh-CN',{hour12:false}))+'</span></div>'+
    (r.range.start>Date.parse(c.start)+864e5*2?'<p class="small" style="color:var(--mid)">'+esc(r.asset)+' 在 Hyperliquid 的日线从 '+isoDay(r.range.first_bar)+' 开始，扣除 60 天指标预热后从 '+isoDay(r.range.start)+' 起算。</p>':'')+
    btChart(r)+btMetrics(r)+btTrades(r)+'</div>':'';
  const later='<div class="panel"><h3>第 8–10 步 · Vault 与经营权（未接入）</h3><p class="small mute">创建 Vault、公开或私密经营、定价依赖 R25 / TopNod 的账户与资金接口。</p></div>';
  return (S.busy?busyBox():'')+set+strat+res+later;
}
document.addEventListener('change', ev=>{ const el=ev.target.closest&&ev.target.closest('[data-bt]'); if(!el||!S.bt) return; const k=el.dataset.bt; S.bt.cfg[k]=el.type==='checkbox'?el.checked:el.value; if(k==='asset') S.bt.cfg.asset=String(el.value).toUpperCase().trim(); btSave(); });
document.addEventListener('input', ev=>{ if(ev.target.id==='btjson' && S.bt){ S.bt.text=ev.target.value; clearTimeout(S.btT); S.btT=setTimeout(btSave, 800); } });
document.addEventListener('click', ev=>{ const b=ev.target.closest&&ev.target.closest('[data-act]'); if(!b) return; if(b.dataset.act==='btconvert') btConvert(); if(b.dataset.act==='btrun') btRun(); });
