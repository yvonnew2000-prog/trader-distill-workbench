/* PRODUCT_START */
/* 产品模块：平台 × 用户级别 × 产品类型 → 实际费率和产品费，用来把回测结果换算成用户拿到手的费后收益。
   费率来源（2026-12 查询）：
   - Hyperliquid 官方文档 Trading → Fees：永续 / 现货按 14 天成交量分 0–6 级，质押 HYPE 另有 5%–40% 折扣
   - Hyperliquid 官方文档 Vaults → For vault leaders：Vault 管理人获得 10% 利润分成
   - 币安 U 本位合约 / 现货：普通用户与 VIP 1–9（第三方整理自币安费率页），U 本位合约用 BNB 抵扣 9 折 */
const PRODUCT = (()=>{
  const HL_PERP=[[0.045,0.015],[0.040,0.012],[0.035,0.008],[0.030,0.004],[0.028,0],[0.026,0],[0.024,0]];
  const HL_SPOT=[[0.070,0.040],[0.060,0.030],[0.050,0.020],[0.040,0.010],[0.035,0],[0.030,0],[0.025,0]];
  const HL_VOL=['14 天成交量 < 500 万','> 500 万','> 2,500 万','> 1 亿','> 5 亿','> 20 亿','> 70 亿'];
  const HL_STAKE={none:['不质押',0],wood:['Wood（>10 HYPE）',5],bronze:['Bronze（>100）',10],silver:['Silver（>1,000）',15],gold:['Gold（>1 万）',20],platinum:['Platinum（>10 万）',30],diamond:['Diamond（>50 万）',40]};
  const BN_FUT=[[0.050,0.020],[0.050,0.018],[0.040,0.016],[0.032,0.012],[0.030,0.010],[0.027,0.008],[0.025,0.006],[0.022,0.004],[0.020,0.002],[0.017,0]];
  const BN_SPOT=[[0.100,0.100],[0.100,0.090],[0.100,0.080],[0.060,0.040],[0.052,0.040],[0.031,0.025],[0.029,0.020],[0.028,0.019],[0.025,0.016],[0.023,0.011]];
  const BN_LV=['普通用户','VIP 1','VIP 2','VIP 3','VIP 4','VIP 5','VIP 6','VIP 7','VIP 8','VIP 9'];
  const PLATFORMS={hl:'Hyperliquid', bn:'币安', custom:'自定义'};
  const KINDS={perp:'永续合约（自己交易）', spot:'现货（只做多、不加杠杆、无资金费）', vault:'跟投 Vault（管理人分走利润的 10%）', fund:'托管产品（管理费 + 业绩提成）'};
  function defaults(){ return {platform:'hl', kind:'perp', tier:0, stake:'none', bnb:false, maker_pct:0, mgmt:2, perf:20, custom_fee:0.045}; }
  function levels(p){ return p.platform==='bn'?BN_LV.map((l,i)=>[i,l]):p.platform==='hl'?HL_VOL.map((l,i)=>[i,'Tier '+i+'（'+l+'）']):[]; }
  /* 返回每笔成交的综合费率（百分比，如 0.045 表示 0.045%）以及说明 */
  function feeRate(p){
    p=Object.assign(defaults(), p||{}); const spot=p.kind==='spot', mk=Math.min(100,Math.max(0,+p.maker_pct||0))/100;
    if(p.platform==='custom') return {rate:+p.custom_fee||0, taker:+p.custom_fee||0, maker:+p.custom_fee||0, note:'自定义费率'};
    let t,m,note;
    if(p.platform==='hl'){ const row=(spot?HL_SPOT:HL_PERP)[Math.min(6,Math.max(0,+p.tier||0))]; const d=(HL_STAKE[p.stake]||HL_STAKE.none)[1]/100; t=row[0]*(1-d); m=row[1]*(1-d); note='Hyperliquid '+(spot?'现货':'永续')+' Tier '+(+p.tier||0)+(d?'，质押折扣 '+(d*100)+'%':''); }
    else { const i=Math.min(9,Math.max(0,+p.tier||0)); const row=(spot?BN_SPOT:BN_FUT)[i]; const d=(!spot&&p.bnb)?0.1:0; t=row[0]*(1-d); m=row[1]*(1-d); note='币安 '+(spot?'现货':'U 本位合约')+' '+BN_LV[i]+(d?'，BNB 抵扣 9 折':''); }
    return {rate:t*(1-mk)+m*mk, taker:t, maker:m, note:note+'，挂单占 '+Math.round(mk*100)+'%'};
  }
  /* 产品费：vault = 期末对盈利部分收 10% 分成；fund = 每日计提年化管理费 + 高水位之上的业绩提成（每日结算） */
  function apply(curve, p, cap0){
    p=Object.assign(defaults(), p||{}); const out=[]; let feeMgmt=0, feePerf=0;
    if(!curve.length) return {curve:out, mgmt:0, perf:0};
    if(p.kind==='vault'){
      const g=curve[curve.length-1].eq-cap0, share=g>0?g*0.10:0; feePerf=share;
      curve.forEach((pt,i)=>out.push(Object.assign({},pt,{eq:i===curve.length-1?pt.eq-share:pt.eq})));
      return {curve:out, mgmt:0, perf:feePerf};
    }
    if(p.kind==='fund'){
      const mg=(+p.mgmt||0)/100/365, pf=(+p.perf||0)/100; let net=cap0, hwm=cap0, prev=curve[0].eq;
      curve.forEach((pt,i)=>{ if(i>0){ const r=prev>0?pt.eq/prev-1:0; net*=1+r; const m=net*mg; net-=m; feeMgmt+=m; if(net>hwm){ const f=(net-hwm)*pf; net-=f; feePerf+=f; hwm=net; } } prev=pt.eq; out.push(Object.assign({},pt,{eq:net})); });
      return {curve:out, mgmt:feeMgmt, perf:feePerf};
    }
    return {curve:curve.map(pt=>Object.assign({},pt)), mgmt:0, perf:0};
  }
  /* 产品对策略的约束：现货不能做空、不能加杠杆、没有资金费 */
  function constrain(st, p){ const s=JSON.parse(JSON.stringify(st)); if((p||{}).kind==='spot'){ if(s.short) s.short.enabled=false; s.risk=Object.assign({}, s.risk||{}, {max_leverage:Math.min(1, +((s.risk||{}).max_leverage)||1)}); } return s; }
  function label(p){ p=Object.assign(defaults(), p||{}); return PLATFORMS[p.platform]+' · '+KINDS[p.kind].replace(/（.*/,'')+(p.platform==='custom'?'':' · '+((levels(p)[+p.tier||0]||[])[1]||'').replace(/（.*/,'')); }
  return {defaults, levels, feeRate, apply, constrain, label, PLATFORMS, KINDS, HL_STAKE};
})();
/* PRODUCT_END */
if(typeof module!=='undefined') module.exports=PRODUCT;
