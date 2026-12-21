// 实盘与言论冲突：只把言论标待裁决，实盘照常采纳，言论写进规则备注（模拟数据，不调用 Claude）
const { chromium } = require('playwright');
const path=require('path');
const PAGE='file://'+path.resolve(__dirname,'../index.html');
(async()=>{
 const b=await chromium.launch(); const pg=await b.newPage(); await pg.setViewportSize({width:1280,height:900});
 const errs=[]; pg.on('pageerror',e=>errs.push(e.message));
 await pg.addInitScript(()=>{
  const store=new Map(); const R='data/users/u1/ptest';
  const sc=(a,b,c,d)=>({source:a,extraction:b,cross:c,time:d});
  store.set(R,{name:'测试交易员',aliases:['魏志成paul'],step:4,checked:true,ver:0,createdAt:1,updatedAt:Date.now(),files:[
    {id:'fapi',name:'Hyperliquid 成交',sub:'A1',api:true,status:'extracted',done:[0],fmt:'文本',ident:{sub:'A1'}},
    {id:'fchat',name:'群聊',sub:'B3',status:'extracted',done:[0],fmt:'文本',ident:{sub:'B3'}}]});
  const it=(id,fid,o)=>Object.assign({id,fid,kind:'规则',sub:'B3',text:id,quote:'',speaker:'魏志成 paul',event_time:'2026-07-31',timing:'事中',asset:'BTC',dir:'多',price:null,scores:sc(70,80,70,85),causal:false,why:'',status:'pending',flags:[]},o);
  store.set(R+'/items/fapi_0',{fid:'fapi',k:0,items:[
    it('fapi_0_0','fapi',{kind:'交易',sub:'A1',scores:sc(92,90,80,90)}),
    it('fapi_0_1','fapi',{kind:'规则',sub:'A2',scores:sc(92,88,85,85)})]});
  store.set(R+'/items/fchat_0',{fid:'fchat',k:0,items:[
    it('fchat_0_0','fchat',{scores:sc(90,90,90,90)}),                       // 实时言论，原始 90 → 上限 75
    it('fchat_0_1','fchat',{timing:'事后',scores:sc(90,90,90,90)}),          // 事后 → 60
    it('fchat_0_2','fchat',{speaker:'路人甲',kind:'评价',scores:sc(90,90,90,90)}), // 他人 → 45
    it('fchat_0_3','fchat',{crossAdj:35,scores:sc(90,90,90,90)}),            // 与实盘不符 → 40
    it('fchat_0_4','fchat',{kind:'交易',sub:'A1',scores:sc(90,90,90,90)})]}); // 聊天自述成交，不算实盘 → 75
  const G=(nc)=>({observable:true,executable:true,no_future:true,no_conflict:nc});
  const rule=(id,o)=>Object.assign({id,sub:'A2',if:'x',then:'y',kind:'开仓',asset:'BTC',evidence:[],gates:G(true),weakness:false,verify:'不适用',note:'',override:null},o);
  store.set(R+'/misc/rules',{at:Date.now(),basedOn:7,rules:[
    rule('R1',{evidence:['fapi_0_1','fapi_0_0'],gates:G(false),note:'与浮亏禁加仓护栏冲突，护栏优先'}),  // 实盘支撑 + 只和护栏冲突 → 采纳
    rule('R4',{evidence:['fapi_0_1','fapi_0_0'],gates:G(false),note:'与 R5 定投加多方向相反'}),          // 和普通规则冲突 → 观察
    rule('R5',{kind:'仓位',evidence:['fapi_0_1','fapi_0_0'],gates:G(false),note:'与 R4 冲突'}),
    rule('R6',{kind:'风控',evidence:['fapi_0_0'],gates:G(false),weakness:true,note:'与 R1 冲突'}),       // 护栏 → 采纳
    rule('R7',{evidence:['fchat_0_0','fchat_0_1'],gates:G(false),note:'护栏优先'})]});                 // 只有言论 → 观察
  window.__store=store;
  const snap=(id,d)=>({id,exists:d!==undefined,data:()=>d});
  const db={doc:p=>({get:async()=>snap(p.split('/').pop(),store.get(p)),set:async d=>{ store.set(p,JSON.parse(JSON.stringify(d))); },delete:async()=>{store.delete(p)}}),
    collection:c=>({limit:()=>({get:async()=>({docs:[...store].filter(([k])=>k.startsWith(c+'/')&&!k.slice(c.length+1).includes('/')).map(([k,v])=>snap(k.split('/').pop(),v))})})})};
  const sample=async()=>({text:'x'}); sample.limits=async()=>({images:{maxCount:5}}); window.__prompts=[];
  sample.json=async(p)=>{ window.__prompts.push(p); if(/交叉核对/.test(p)) return {cross:[],flags:[],duplicates:[{keep:'fchat_0_3',drop:['fchat_0_4']}],contradictions:[{ids:['fapi_0_1','fchat_0_0'],reason:'实盘仓位 20%，自述 30%'},{ids:['fchat_0_1','fchat_0_2'],reason:'两段言论说法相反'}]};
    return {rules:[{sub:'A2',if:'A 突破',then:'做多 20%',kind:'开仓',asset:'BTC',evidence:['fapi_0_1','fchat_0_0'],gates:{observable:true,executable:true,no_future:true,no_conflict:true},note:'自述：30%；实盘：20%'}]}; };
  window.claude={use:async n=>({db,sample,user:{id:async()=>'u1'},downloads:{save:async()=>{}}})[n]||null};
 });
 await pg.goto(PAGE); await pg.waitForTimeout(600);
 const open=await pg.$('[data-act=open]'); if(open){ await open.click(); await pg.waitForTimeout(500); }
 await pg.click('[data-act=go][data-v=review]'); await pg.waitForTimeout(400);
 let bad=0; const ok=(c,m)=>{ console.log((c?'ok ':'BAD ')+m); if(!c) bad++; };
 await pg.click('[data-act=check]'); await pg.waitForTimeout(600);
 const items=await pg.evaluate(()=>{ const o={}; for(const [k,v] of window.__store) if(k.includes('/items/')) for(const i of v.items) o[i.id]=i; return o; });
 ok(items.fchat_0_4.status==='merged'&&items.fchat_0_3.corrob&&items.fchat_0_3.corrob.same===1,'重复条目合并并记录互证');
 ok(/多源互证 \+3/.test(await pg.textContent('#view')),'保留条目显示加分');
 ok(items.fapi_0_1.status!=='disputed','实盘条目不被标待裁决: '+items.fapi_0_1.status);
 ok(items.fchat_0_0.status==='disputed'&&(items.fchat_0_0.disputeVsT||[]).includes('fapi_0_1'),'言论条目标待裁决并指向实盘');
 ok((items.fapi_0_1.speechConflict||[]).some(x=>x.id==='fchat_0_0'),'实盘条目挂上言论说法');
 ok(items.fchat_0_1.status==='disputed'&&items.fchat_0_2.status==='disputed','同为言论的冲突两条都待裁决');
 ok(Object.values(items).filter(i=>i.status==='confirmed'&&i.autoOk==='auto').length>0 && items.fapi_0_0.status==='confirmed','核对后自动确认 ≥75 分条目');
 ok(items.fchat_0_0.status==='disputed','待裁决条目不会被自动确认');
 const txt=await pg.textContent('#view'); ok(/言论说法不同/.test(txt)&&/以实盘为准，对应的实盘条目照常采纳/.test(txt),'页面显示说明');
 await pg.click('[data-act=check]'); await pg.waitForTimeout(600);
 const again=await pg.evaluate(()=>{ for(const [k,v] of window.__store) if(k.endsWith('/items/fapi_0')) return v.items.find(i=>i.id==='fapi_0_1'); });
 ok((again.speechConflict||[]).length===1,'重新核对不会重复累积');
 await pg.click('[data-act=go][data-v=ident]'); await pg.waitForTimeout(400); await pg.click('[data-act=dim][data-v=macro]'); await pg.waitForTimeout(300);
 const meta=await pg.evaluate(()=>window.__store.get('data/users/u1/ptest')); ok((meta.dimsOff||[]).includes('macro'),'信息维度：关掉宏观已保存');
 await pg.evaluate(async()=>{ const b=document.createElement('button'); b.dataset.act='dorules'; document.body.appendChild(b); b.click(); });
 await pg.waitForTimeout(800);
 const rp=await pg.evaluate(()=>window.__prompts.filter(p=>/If-Then/.test(p)).pop()||'');
 ok(/与实盘不符的言论（只写进备注）/.test(rp)&&/对应实盘 fapi_0_1/.test(rp),'规则提示词带上言论备注');
 ok(/不纳入以下信息维度：宏观与政策/.test(rp),'规则提示词排除宏观');
 const evLines=rp.split('--- 条目 ---')[1].split('--- 与实盘不符')[0];
 ok(/fapi_0_1 \|/.test(evLines)&&!/fchat_0_0 \|/.test(evLines),'实盘条目是证据，言论条目不是');
 console.log('page errors:', errs.length?errs:'none', '| failures:', bad); await b.close(); process.exit(bad||errs.length?1:0);
})();