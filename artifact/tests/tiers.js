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
 const want={fapi_0_0:['T1',null],fapi_0_1:['T2',null],fchat_0_0:['S1',75],fchat_0_1:['S2',60],fchat_0_2:['S3',45],fchat_0_3:['S1',40],fchat_0_4:['S1',75]};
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
 console.log('page errors:', errs.length?errs:'none', '| failures:', bad); await b.close(); process.exit(bad||errs.length?1:0);
})();
