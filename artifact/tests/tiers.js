// 第 4 步证据层级、层级上限、可调权重的测试（模拟数据，不调用 Claude）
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
    {id:'fchat',name:'群聊',sub:'B3',status:'extracted',done:[0],fmt:'文本',ident:{sub:'B3'}},
    {id:'fart',name:'文章',sub:'B1',status:'extracted',done:[0],fmt:'文本',ident:{sub:'B1'}}]});
  const it=(id,fid,o)=>Object.assign({id,fid,kind:'规则',sub:'B3',text:id,quote:'',speaker:'魏志成 paul',event_time:'2026-07-31',timing:'事中',asset:'BTC',dir:'多',price:null,scores:sc(70,80,70,85),causal:false,why:'',status:'pending',flags:[]},o);
  store.set(R+'/items/fapi_0',{fid:'fapi',k:0,items:[
    it('fapi_0_0','fapi',{kind:'交易',sub:'A1',scores:sc(92,90,80,90)}),
    it('fapi_0_1','fapi',{kind:'规则',sub:'A2',scores:sc(92,88,85,85)})]});
  store.set(R+'/items/fchat_0',{fid:'fchat',k:0,items:[
    it('fchat_0_0','fchat',{scores:sc(90,90,90,90)}),                       // 实时言论，原始 90 → 上限 75
    it('fchat_0_1','fchat',{timing:'事后',scores:sc(90,90,90,90)}),          // 事后 → 60
    it('fchat_0_2','fchat',{speaker:'路人甲',kind:'评价',scores:sc(90,90,90,90)}), // 他人 → 45
    it('fchat_0_3','fchat',{crossAdj:35,scores:sc(90,90,90,90)}),            // 与实盘不符 → 40
    it('fchat_0_4','fchat',{kind:'交易',sub:'A1',scores:sc(90,90,90,90)}),   // 聊天自述成交，不算实盘 → 75
    it('fchat_0_5','fchat',{vsTrade:'一致',causal:true,scores:sc(90,90,90,90)}), // 与实盘一致：+10，上限放宽到 85，因果不卡 60
    it('fchat_0_6','fchat',{vsTrade:'不符',scores:sc(45,45,45,45)})]});        // 与实盘不符：-10 → 35
  store.set(R+'/items/fart_0',{fid:'fart',k:0,items:[it('fart_0_0','fart',{timing:'事后',scores:sc(60,60,60,60)})]});  // 另一份资料里的未验证条目
  const G=(nc)=>({observable:true,executable:true,no_future:true,no_conflict:nc});
  const rule=(id,o)=>Object.assign({id,sub:'A2',if:'x',then:'y',kind:'开仓',asset:'BTC',evidence:[],gates:G(true),weakness:false,verify:'不适用',note:'',override:null},o);
  store.set(R+'/misc/rules',{at:Date.now(),basedOn:7,rules:[
    rule('R1',{evidence:['fapi_0_1','fapi_0_0'],gates:G(false),note:'与浮亏禁加仓护栏冲突，护栏优先'}),  // 实盘支撑 + 只和护栏冲突 → 采纳
    rule('R4',{evidence:['fapi_0_1','fapi_0_0'],gates:G(false),note:'与 R5 定投加多方向相反'}),          // 和普通规则冲突 → 观察
    rule('R5',{kind:'仓位',evidence:['fapi_0_1','fapi_0_0'],gates:G(false),note:'与 R4 冲突'}),
    rule('R6',{kind:'风控',evidence:['fapi_0_0'],gates:G(false),weakness:true,note:'与 R1 冲突'}),       // 护栏 → 采纳
    rule('R7',{evidence:['fchat_0_0','fchat_0_1'],gates:G(false),note:'护栏优先'}),
    rule('R8',{evidence:['fchat_0_2','fchat_0_3']}),                                                    // 两条未验证 = 折算 1 条 → 观察
    rule('R9',{evidence:['fapi_0_0','fapi_0_1','fchat_0_0'],gates:G(false),note:'与 R10 冲突'}),          // 证据更强 → 采纳
    rule('R10',{evidence:['fchat_0_0','fchat_0_2'],gates:G(false),note:'与 R9 冲突'}),
    rule('R11',{evidence:['fchat_0_2','fart_0_0']})]});                                                  // 两条未验证但来自不同资料 → 互证，采纳                  // 证据更弱 → 观察                 // 只有言论 → 观察
  window.__store=store;
  const snap=(id,d)=>({id,exists:d!==undefined,data:()=>d});
  const db={doc:p=>({get:async()=>snap(p.split('/').pop(),store.get(p)),set:async d=>{ store.set(p,JSON.parse(JSON.stringify(d))); },delete:async()=>{store.delete(p)}}),
    collection:c=>({limit:()=>({get:async()=>({docs:[...store].filter(([k])=>k.startsWith(c+'/')&&!k.slice(c.length+1).includes('/')).map(([k,v])=>snap(k.split('/').pop(),v))})})})};
  const sample=async()=>({text:'x'}); sample.limits=async()=>({images:{maxCount:5}}); sample.json=async()=>({});
  window.claude={use:async n=>({db,sample,user:{id:async()=>'u1'},downloads:{save:async()=>{}}})[n]||null};
 });
 await pg.goto(PAGE); await pg.waitForTimeout(600);
 const open=await pg.$('[data-act=open]'); if(open){ await open.click(); await pg.waitForTimeout(500); }
 await pg.click('[data-act=go][data-v=review]'); await pg.waitForTimeout(400);
 const read=async()=>pg.$$eval('.item',els=>els.map(e=>({tag:e.querySelector('.tag.acc').textContent, v:+e.querySelector('.score').firstChild.textContent, text:e.querySelector('p').textContent})));
 const want={fapi_0_0:['T1',null],fapi_0_1:['T2',null],fchat_0_0:['S1',75],fchat_0_1:['S2',60],fchat_0_2:['S3',45],fchat_0_3:['S1',40],fchat_0_4:['S1',75],fart_0_0:['S2',null],fchat_0_5:['S1',85],fchat_0_6:['S1',35]};
 let rows=await read(), bad=0;
 for(const r of rows){ const [t,v]=want[r.text]; const ok=r.tag.startsWith(t)&&(v==null||r.v===v); if(!ok) bad++; console.log(ok?'ok ':'BAD', r.text, r.tag, r.v); }
 const heads=await pg.$$eval('#view h3',h=>h.map(x=>x.textContent.split(' ')[0]).filter(x=>/^(T|S|P)/.test(x)));
 console.log('group order', heads.join(' ')); if(heads.join(' ')!=='T1 T2 S1 S2 S3') bad++;
 // 调整权重和上限
 await pg.click('[data-act=togglew]'); await pg.fill('input[name=c_S1]','50'); await pg.fill('input[name=w_source]','0'); await pg.click('#wform button[type=submit]'); await pg.waitForTimeout(300);
 rows=await read(); const s1=rows.find(r=>r.text==='fchat_0_0'); console.log('S1 cap 50 ->', s1.v); if(s1.v!==50) bad++;
 const t1=rows.find(r=>r.text==='fapi_0_0'); const exp=Math.round((20*90+30*80+20*90)/70); console.log('T1 w/o source ->', t1.v, 'expect', exp); if(t1.v!==exp) bad++;
 const meta=await pg.evaluate(()=>window.__store.get('data/users/u1/ptest')); console.log('saved', JSON.stringify(meta.weights), JSON.stringify(meta.caps));
 await pg.click('[data-act=resetw]'); await pg.waitForTimeout(300); rows=await read(); if(rows.find(r=>r.text==='fchat_0_0').v!==75) bad++;
 // 手动改层级
 await pg.click('[data-act=edit][data-id=fchat_0_4]'); await pg.selectOption('select[name=tierOv]','T1'); await pg.click('form.item button[type=submit]'); await pg.waitForTimeout(300);
 rows=await read(); const m=rows.find(r=>r.text==='fchat_0_4'); console.log('manual', m.tag, m.v); if(!m.tag.startsWith('T1')) bad++;
 await pg.screenshot({path:path.join(require('os').tmpdir(),'tiers.png'),fullPage:true});
 // 第 5 步：实盘支撑的开仓规则不因护栏而进观察区
 await pg.click('[data-act=go][data-v=rules]'); await pg.waitForTimeout(400);
 const rr=await pg.$$eval('.rule',els=>els.map(e=>({id:e.querySelector('.num').textContent, t:e.textContent})));
 const tierOf=id=>{ const r=rr.find(x=>x.id===id); return !r?'?':/受护栏约束|证据达标|弱点改写/.test(r.t)?'in':/冲突|证据不足/.test(r.t)?'watch':'?'; };
 const wantR={R1:'in',R4:'watch',R6:'in',R7:'watch',R8:'watch',R9:'in',R10:'watch',R11:'in'};
 for(const [id,t] of Object.entries(wantR)){ const got=tierOf(id); console.log(got===t?'ok ':'BAD', id, got); if(got!==t) bad++; }
 const r1=rr.find(x=>x.id==='R1'); console.log('R1 why has guard note:', /受护栏约束（R6 优先）/.test(r1.t)); if(!/受护栏约束（R6 优先）/.test(r1.t)) bad++;
 const r8=rr.find(x=>x.id==='R8'), r9=rr.find(x=>x.id==='R9'), r10=rr.find(x=>x.id==='R10');
 console.log('R8 折算:', /折算后 1 条/.test(r8.t), '| R9 优先:', /本条证据更强/.test(r9.t), '| R10 让位:', /对方证据更强/.test(r10.t)); if(!/折算后 1 条/.test(r8.t)||!/本条证据更强/.test(r9.t)||!/对方证据更强/.test(r10.t)) bad++;
 console.log('page errors:', errs.length?errs:'none', '| failures:', bad); await b.close(); process.exit(bad||errs.length?1:0);
})();
