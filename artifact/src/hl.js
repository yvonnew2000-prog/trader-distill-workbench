/* HL_SHARED_START */
const HL = {
  addr(s){ const m=String(s||'').match(/0x[a-fA-F0-9]{40}/); return m ? m[0] : null; },
  async fetchAll(address, post, onStep){
    const say = t => { if(onStep) onStep(t); };
    const paged = async (type, max) => {
      let start=0, out=[], guard=0;
      while(guard++<200){ let r=null; for(let k=0;k<4;k++){ try{ r=await post({type, user:address, startTime:start}); }catch(_){ r=null; } if(Array.isArray(r)) break; await new Promise(z=>setTimeout(z,1500*(k+1))); }
        if(!Array.isArray(r)) throw new Error(type+' 拉取失败（接口限流或网络错误），请稍后重试'); if(!r.length) break; await new Promise(z=>setTimeout(z,250));
        out=out.concat(r); say(type+'：已取 '+out.length+' 条'); if(out.length>=max) break;
        const last=r[r.length-1].time; if(r.length<(type==='userFillsByTime'?2000:500) || last<start) break; start=last+1; }
      const seen=new Set(); return out.filter(x=>{ const k=(x.tid||x.hash)+'|'+x.time+'|'+(x.coin||(x.delta&&x.delta.coin)||''); if(seen.has(k)) return false; seen.add(k); return true; });
    };
    say('拉取成交记录…'); const fills=await paged('userFillsByTime', 100000);
    say('拉取资金费…'); const funding=await paged('userFunding', 20000);
    say('拉取出入金…'); const ledger=await paged('userNonFundingLedgerUpdates', 5000);
    let market={};
    try{
      const vol={}; fills.forEach(f=>{ vol[f.coin]=(vol[f.coin]||0)+Number(f.px)*Number(f.sz); });
      const coins=Object.keys(vol).sort((a,b)=>vol[b]-vol[a]).slice(0,8);
      if(fills.length){ const t0=Math.min(...fills.map(f=>f.time)), t1=Math.max(...fills.map(f=>f.time)); const start=t0-60*864e5, end=Math.min(Date.now(), t1+10*864e5);
        for(const c of coins){ say('拉取 '+c+' 的 K 线与资金费率…'); const m=market[c]={d1:[],h4:[],fund:[]};
          const cs=async iv=>{ for(let k=0;k<3;k++){ try{ const r=await post({type:'candleSnapshot', req:{coin:c, interval:iv, startTime:start, endTime:end}}); if(Array.isArray(r)) return r.map(x=>[x.t,+x.o,+x.h,+x.l,+x.c]); }catch(_){} await new Promise(z=>setTimeout(z,1500*(k+1))); } return []; };
          m.d1=await cs('1d'); m.h4=await cs('4h');
          if(!c.startsWith('@')){ let st=Math.max(start, t0-4*864e5), g=0; while(g++<40 && st<end){ let r=null; for(let k=0;k<3;k++){ try{ r=await post({type:'fundingHistory', coin:c, startTime:st, endTime:Math.min(end,t1+864e5)}); }catch(_){ r=null; } if(Array.isArray(r)) break; await new Promise(z=>setTimeout(z,1500*(k+1))); }
            if(!Array.isArray(r)||!r.length) break; m.fund=m.fund.concat(r.map(x=>[x.time,+x.fundingRate])); const last=r[r.length-1].time; if(r.length<500||last<=st) break; st=last+1; await new Promise(z=>setTimeout(z,200)); } }
        } }
    }catch(e){ say('行情数据拉取不完整：'+(e.message||e)); }
    say('拉取当前持仓…'); const state=await post({type:'clearinghouseState', user:address});
    say('拉取账户 PnL…'); let portfolio=null; try{ portfolio=await post({type:'portfolio', user:address}); }catch(_){}
    return {kind:'hyperliquid-export', version:2, address, fetchedAt:Date.now(), fills, funding, ledger, state, portfolio, market};
  },
  digest(x){
    const d=t=>{ const z=new Date(t); return z.toISOString().slice(0,16).replace('T',' '); };
    const day=t=>new Date(t).toISOString().slice(0,10);
    const n=v=>Number(v)||0; const r0=v=>Math.round(v); const fm=v=>{ const a=Math.abs(v); return (v<0?'-':'')+(a>=1e8?(a/1e8).toFixed(2)+' 亿':a>=1e4?(a/1e4).toFixed(1)+' 万':a.toFixed(a<10?2:0)); };
    const fills=(x.fills||[]).slice().sort((a,b)=>a.time-b.time);
    const nF=fills.length, capped=nF>=100000;
    const from=nF?fills[0].time:null, to=nF?fills[nF-1].time:null;
    const coins={};
    for(const f of fills){ const c=coins[f.coin]=coins[f.coin]||{n:0,vol:0,pnl:0,fee:0,eps:[],cur:null}; const px=n(f.px), sz=n(f.sz), sgn=f.side==='B'?1:-1; c.n++; c.vol+=px*sz; c.pnl+=n(f.closedPnl); c.fee+=n(f.fee);
      const start=n(f.startPosition), end=start+sgn*sz;
      if(!c.cur || Math.abs(start)<1e-12){ c.cur={dir:sgn>0?'多':'空', open:f.time, maxSz:0, maxNtl:0, inQty:0, inVal:0, outQty:0, outVal:0, pnl:0, fee:0, n:0, adds:0}; }
      const e=c.cur; e.n++; e.pnl+=n(f.closedPnl); e.fee+=n(f.fee);
      const opening = (e.dir==='多'&&sgn>0)||(e.dir==='空'&&sgn<0); if(opening){ e.inQty+=sz; e.inVal+=px*sz; e.adds++; } else { e.outQty+=sz; e.outVal+=px*sz; }
      e.maxSz=Math.max(e.maxSz, Math.abs(end)); e.maxNtl=Math.max(e.maxNtl, Math.abs(end)*px); e.last=f.time;
      if(Math.abs(end)<1e-9 || Math.sign(end)!==Math.sign(start||end)){ e.close=f.time; c.eps.push(e); c.cur=null;
        if(Math.abs(end)>1e-9){ c.cur={dir:end>0?'多':'空', open:f.time, maxSz:Math.abs(end), maxNtl:Math.abs(end)*px, inQty:Math.abs(end), inVal:Math.abs(end)*px, outQty:0, outVal:0, pnl:0, fee:0, n:0, adds:1, last:f.time}; } } }
    const eps=[]; for(const [coin,c] of Object.entries(coins)){ c.eps.forEach(e=>eps.push(Object.assign({coin},e))); if(c.cur) eps.push(Object.assign({coin, open_:true},c.cur)); }
    eps.sort((a,b)=>a.open-b.open);
    const hrs=e=>((e.close||e.last)-e.open)/36e5;
    let fundTot=0; const fundCoin={}; for(const f of (x.funding||[])){ const u=n(f.delta&&f.delta.usdc); fundTot+=u; const c=f.delta&&f.delta.coin; if(c) fundCoin[c]=(fundCoin[c]||0)+u; }
    let dep=0, wd=0; const led=(x.ledger||[]).map(l=>{ const t=l.delta&&l.delta.type, u=n(l.delta&&(l.delta.usdc||l.delta.amount)); if(t==='deposit') dep+=u; if(t==='withdraw') wd+=u; return {t:l.time, type:t, u}; });
    const L=[];
    L.push('# Hyperliquid 地址交易记录（公开接口导出，系统重建）');
    L.push('地址：'+x.address+'；拉取时间：'+d(x.fetchedAt)+' UTC');
    L.push('数据源说明：来自 Hyperliquid 公开接口（userFillsByTime 按时间分页）。官方文档称只保证最近约 10,000 笔成交可查，更早的成交可能缺失；本次共取到 '+nF+' 笔'+(capped?'，已达到本工具 100,000 笔的上限，'+(to?d(to):'')+' 之后的成交没有拉取。':'。')+' 如果最早一笔成交晚于你所知的该地址首次交易时间，说明更早的记录已不在接口范围内，需要第三方历史数据源。');
    if(nF) L.push('成交覆盖：'+d(from)+' → '+d(to)+' UTC');
    L.push('');
    L.push('## 按币种汇总');
    L.push('币种 | 成交笔数 | 成交额(USD) | 已实现盈亏(USD) | 手续费 | 资金费(+收/-付) | 交易段数');
    Object.entries(coins).sort((a,b)=>b[1].vol-a[1].vol).forEach(([k,c])=>L.push([k,c.n,fm(c.vol),fm(c.pnl),fm(c.fee),fm(fundCoin[k]||0),c.eps.length+(c.cur?1:0)].join(' | ')));
    const totP=Object.values(coins).reduce((a,c)=>a+c.pnl,0), totF=Object.values(coins).reduce((a,c)=>a+c.fee,0);
    L.push('合计已实现盈亏 '+fm(totP)+'，手续费 '+fm(totF)+'，资金费 '+fm(fundTot)+'；入金 '+fm(dep)+'，出金 '+fm(wd));
    L.push('');
    const show = eps.length>400 ? eps.slice().sort((a,b)=>Math.abs(b.pnl)+b.maxNtl/50-Math.abs(a.pnl)-a.maxNtl/50).slice(0,400).sort((a,b)=>a.open-b.open) : eps;
    L.push('## 交易段（同一币种从开仓到仓位归零为一段'+(show.length<eps.length?'；共 '+eps.length+' 段，按盈亏和规模取前 400 段':'')+'）');
    L.push('开仓时间 | 平仓时间 | 币种 | 方向 | 持有小时 | 加仓次数 | 最大持仓 | 最大名义(USD) | 开仓均价 | 平仓均价 | 已实现盈亏(USD，未平仓段只含已减仓部分，不含浮盈亏) | 手续费');
    show.forEach(e=>L.push([d(e.open), e.close?d(e.close):'未平仓', e.coin, e.dir, hrs(e).toFixed(1), e.adds, +e.maxSz.toPrecision(5), fm(e.maxNtl), e.inQty?+(e.inVal/e.inQty).toPrecision(6):'-', e.outQty?+(e.outVal/e.outQty).toPrecision(6):'-', fm(e.pnl), fm(e.fee)].join(' | ')));
    const mk=x.market||{}; const pct=v=>v==null||!isFinite(v)?'-':(v>=0?'+':'')+(v*100).toFixed(1)+'%';
    const before=(arr,t)=>{ let lo=0,hi=arr.length-1,ans=-1; while(lo<=hi){ const m=(lo+hi)>>1; if(arr[m][0]<=t){ ans=m; lo=m+1; } else hi=m-1; } return ans; };
    const ctx=(coin,t,px)=>{ const m=mk[coin]; if(!m||!m.d1||!m.d1.length) return null; const d1=m.d1; const i=before(d1,t-864e5); if(i<0) return null;
      const cl=k=>i-k>=0?d1[i-k][4]:null; const hi20=Math.max(...d1.slice(Math.max(0,i-19),i+1).map(r=>r[2])), lo20=Math.min(...d1.slice(Math.max(0,i-19),i+1).map(r=>r[3]));
      const h4=m.h4||[]; const j=before(h4,t-4*36e5); const r24=j>=6?px/h4[j-5][1]-1:null;
      const f=m.fund||[]; const fi=before(f,t); const fr=fi>=0?f[fi][1]*8:null; const f3=fi>=0?f.slice(Math.max(0,fi-71),fi+1):[]; const fa=f3.length?f3.reduce((a,r)=>a+r[1],0)/f3.length*8:null;
      const k3=before(d1,t+3*864e5), k7=before(d1,t+7*864e5);
      return {r24, r7:cl(6)?px/cl(6)-1:null, r30:cl(29)?px/cl(29)-1:null, dd:px/hi20-1, up:px/lo20-1, fr, fa, a3:k3>i+1?d1[k3][4]/px-1:null, a7:k7>i+3?d1[k7][4]/px-1:null}; };
    const cx=show.map(e=>({e, c:ctx(e.coin,e.open,e.inQty?e.inVal/e.inQty:0)})).filter(z=>z.c);
    if(cx.length){ L.push(''); L.push('## 交易段开仓时的市场状态（行情来自 Hyperliquid K 线与资金费率；“开仓后”两列是事后结果，只能用于检验，不能当作开仓条件）');
      L.push('开仓时间 | 币种 | 方向 | 开仓均价 | 前24小时涨跌 | 前7日涨跌 | 前30日涨跌 | 距20日高点 | 距20日低点 | 当时资金费率(8h) | 前3日平均费率(8h) | 开仓后3日 | 开仓后7日 | 盈亏(USD)');
      cx.forEach(({e,c})=>L.push([d(e.open), e.coin, e.dir, +(e.inVal/e.inQty).toPrecision(6), pct(c.r24), pct(c.r7), pct(c.r30), pct(c.dd), pct(c.up), c.fr==null?'-':(c.fr*100).toFixed(4)+'%', c.fa==null?'-':(c.fa*100).toFixed(4)+'%', pct(c.a3), pct(c.a7), fm(e.pnl)].join(' | '))); }
    // 每次加仓 / 减仓（按天合并）时的市场状态：用前一日收盘时已知的数据，不含未来信息
    const rsiCache={}; const rsiOf=(coin)=>{ if(rsiCache[coin]) return rsiCache[coin]; const d1=(mk[coin]||{}).d1||[]; const out=new Array(d1.length).fill(null); let g=null,l=null;
      for(let i=1;i<d1.length;i++){ const dv=d1[i][4]-d1[i-1][4]; if(i<14) continue; if(i===14){ let a=0,b=0; for(let j=1;j<=14;j++){ const x=d1[j][4]-d1[j-1][4]; a+=Math.max(x,0); b+=Math.max(-x,0); } g=a/14; l=b/14; } else { g=(g*13+Math.max(dv,0))/14; l=(l*13+Math.max(-dv,0))/14; } out[i]=l===0?100:100-100/(1+g/l); }
      return rsiCache[coin]=out; };
    const dayState=(coin,t)=>{ const m=mk[coin]; if(!m||!m.d1||m.d1.length<31) return null; const d1=m.d1; const i=before(d1,t-1); if(i<30) return null; const c=d1[i][4];
      const hi=Math.max(...d1.slice(i-19,i+1).map(r=>r[2])), lo=Math.min(...d1.slice(i-19,i+1).map(r=>r[3]));
      const f=m.fund||[]; const fi=before(f,t-1); const f3=fi>=0?f.slice(Math.max(0,fi-71),fi+1):[]; const fa=f3.length?f3.reduce((a,r)=>a+r[1],0)/f3.length*8:null;
      return {r1:c/d1[i-1][4]-1, r7:c/d1[i-7][4]-1, r30:c/d1[i-30][4]-1, dd:c/hi-1, up:c/lo-1, rsi:rsiOf(coin)[i], fa}; };
    const dChg={}; for(const f of fills){ const k=day(f.time)+'|'+f.coin; const o=dChg[k]=dChg[k]||{coin:f.coin, day:day(f.time), t:Date.parse(day(f.time)+'T00:00:00Z'), d:0, ntl:0}; const sg=f.side==='B'?1:-1; o.d+=sg*n(f.sz); o.ntl+=sg*n(f.sz)*n(f.px); o.end=n(f.startPosition)+sg*n(f.sz); }
    const evs=Object.values(dChg).filter(e=>Math.abs(e.ntl)>=1).map(e=>{ const prev=e.end-e.d; const lev=Math.abs(e.end)>Math.abs(prev)+1e-12; const side=(e.end||prev)>0?'多':'空'; return Object.assign(e,{kind:(lev?'加':'减')+side+(Math.abs(prev)<1e-9?'（开仓）':Math.abs(e.end)<1e-9?'（清仓）':''), add:lev, side, s:dayState(e.coin,e.t)}); }).filter(e=>e.s);
    if(evs.length>=5){
      const med=a=>{ a=a.filter(v=>v!=null&&isFinite(v)).sort((x,y)=>x-y); return a.length?a[Math.floor(a.length/2)]:null; };
      const allDays=[]; for(const coin of new Set(evs.map(e=>e.coin))){ const m=mk[coin]; if(!m||!m.d1) continue; for(const r of m.d1){ if(r[0]>=from-864e5&&r[0]<=to){ const s=dayState(coin,r[0]+864e5); if(s) allDays.push({s, ntl:1}); } } }
      const big=Math.max(...evs.map(e=>Math.abs(e.ntl)))*0.15;
      const grp=(name,list)=>{ if(!list.length) return; const w=list.reduce((a,e)=>a+Math.abs(e.ntl),0); const s=k=>med(list.map(e=>e.s[k]));
        L.push([name, list.length, fm(w), pct(s('r1')), pct(s('r7')), pct(s('r30')), pct(s('dd')), pct(s('up')), s('rsi')==null?'-':s('rsi').toFixed(0), s('fa')==null?'-':(s('fa')*100).toFixed(4)+'%'].join(' | ')); };
      L.push(''); L.push('## 加仓 / 减仓时机统计（按天合并成交；状态取操作前一日收盘时已知的数据，不含未来信息。用来归纳“他在什么市场状态下加仓、减仓”）');
      L.push('分组 | 天数 | 金额(USD) | 前1日涨跌中位数 | 前7日 | 前30日 | 距20日高点 | 距20日低点 | RSI14 | 前3日平均费率(8h)');
      grp('多头加仓日', evs.filter(e=>e.add&&e.side==='多')); grp('多头减仓日', evs.filter(e=>!e.add&&e.side==='多'));
      grp('多头大额加仓日（单日 ≥ '+fm(big)+'）', evs.filter(e=>e.add&&e.side==='多'&&Math.abs(e.ntl)>=big)); grp('多头大额减仓日（单日 ≥ '+fm(big)+'）', evs.filter(e=>!e.add&&e.side==='多'&&Math.abs(e.ntl)>=big));
      grp('空头加仓日', evs.filter(e=>e.add&&e.side==='空')); grp('空头减仓日', evs.filter(e=>!e.add&&e.side==='空'));
      grp('对照：同期所有交易日', allDays);
      const top=evs.slice().sort((a,b)=>Math.abs(b.ntl)-Math.abs(a.ntl)).slice(0,120).sort((a,b)=>a.t-b.t);
      L.push(''); L.push('## 逐日加仓 / 减仓明细（按金额取前 '+top.length+' 天；状态同上，为操作前一日收盘）');
      L.push('日期 | 币种 | 动作 | 当日净变化(USD) | 日终持仓 | 前1日涨跌 | 前7日 | 前30日 | 距20日高点 | 距20日低点 | RSI14 | 前3日平均费率(8h)');
      top.forEach(e=>L.push([e.day, e.coin, e.kind, fm(e.ntl), +e.end.toPrecision(5), pct(e.s.r1), pct(e.s.r7), pct(e.s.r30), pct(e.s.dd), pct(e.s.up), e.s.rsi==null?'-':e.s.rsi.toFixed(0), e.s.fa==null?'-':(e.s.fa*100).toFixed(4)+'%'].join(' | ')));
    }
    const envRows=[]; for(const [coin,m] of Object.entries(mk)) (m.d1||[]).forEach(r=>{ if(!coin.startsWith('@')) envRows.push([day(r[0]),coin,r[1],r[2],r[3],r[4]].join(',')); });
    const envCsv=envRows.length?'date,coin,open,high,low,close\n'+envRows.join('\n'):'';
    const a1=L.join('\n');
    const M=[];
    M.push('# Hyperliquid 地址仓位管理与资金记录（公开接口导出）');
    M.push('地址：'+x.address);
    const st=x.state||{}; const ms=st.marginSummary||{};
    M.push('## 当前账户（拉取时）');
    M.push('账户净值 '+fm(n(ms.accountValue))+' USD，总名义持仓 '+fm(n(ms.totalNtlPos))+'，账户杠杆约 '+(n(ms.accountValue)?(n(ms.totalNtlPos)/n(ms.accountValue)).toFixed(2):'-')+' 倍');
    (st.assetPositions||[]).forEach(p=>{ const q=p.position||{}; M.push('- '+q.coin+' '+(n(q.szi)>0?'多':'空')+' '+Math.abs(n(q.szi))+'，均价 '+q.entryPx+'，杠杆 '+(q.leverage&&q.leverage.value)+'x '+(q.leverage&&q.leverage.type||'')+'，浮盈亏 '+fm(n(q.unrealizedPnl))+'，强平价 '+(q.liquidationPx||'-')+'，累计资金费 '+fm(-n(q.cumFunding&&q.cumFunding.sinceOpen))); });
    M.push('');
    M.push('## 出入金流水');
    led.slice(-200).forEach(l=>M.push(d(l.t)+' | '+l.type+' | '+fm(l.u)));
    const pf=Array.isArray(x.portfolio)?Object.fromEntries(x.portfolio):{}; const all=pf.allTime||pf.perpAllTime;
    if(all&&all.accountValueHistory){ M.push(''); M.push('## 账户净值与累计盈亏（按时间抽样）'); M.push('时间 | 账户净值 | 累计 PnL');
      const av=all.accountValueHistory, ph=all.pnlHistory||[]; const step=Math.max(1,Math.ceil(av.length/120));
      for(let i=0;i<av.length;i+=step) M.push(d(av[i][0])+' | '+fm(n(av[i][1]))+' | '+fm(n((ph[i]||[])[1]))); }
    if(nF){ M.push(''); M.push('## 每日持仓变化（按币种）'); M.push('日期 | 币种 | 当日成交笔数 | 日终持仓 | 日终名义(USD) | 当日收盘 | 距20日高点');
      const daily={}; for(const f of fills){ const k=day(f.time)+'|'+f.coin; const o=daily[k]=daily[k]||{n:0}; o.n++; o.pos=n(f.startPosition)+(f.side==='B'?1:-1)*n(f.sz); o.px=n(f.px); }
      const rows=Object.entries(daily); const step=Math.max(1,Math.ceil(rows.length/300)); rows.filter((_,i)=>i%step===0).forEach(([k,o])=>{ const [dy,cn]=k.split('|'); const m=mk[cn]; let cl='-', dd='-'; if(m&&m.d1&&m.d1.length){ const t=Date.parse(dy+'T00:00:00Z'); const i=before(m.d1,t); if(i>=0){ cl=m.d1[i][4]; const h=Math.max(...m.d1.slice(Math.max(0,i-19),i+1).map(r=>r[2])); dd=pct(cl/h-1); } } M.push(dy+' | '+cn+' | '+o.n+' | '+(+o.pos.toPrecision(6))+' | '+fm(o.pos*o.px)+' | '+cl+' | '+dd); }); }
    return {a1, a2:M.join('\n'), nFills:nF, capped, from, to, episodes:eps.length, envCsv, ctxCount:cx.length, nEvents:(typeof evs!=='undefined'?evs.length:0)};
  }
};
/* HL_SHARED_END */
if(typeof module!=='undefined') module.exports=HL;
