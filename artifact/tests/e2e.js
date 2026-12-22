const { chromium } = require('playwright');
const fs=require('fs'), path=require('path'), os=require('os');
const PAGE='file://'+path.resolve(__dirname,'../index.html'); const TMP=fs.mkdtempSync(path.join(os.tmpdir(),'wb-'));
(async()=>{ let ok0;
 const px=process.env.HTTPS_PROXY||process.env.https_proxy;
 const b=await chromium.launch({executablePath:'/opt/pw-browsers/chromium-1243/chrome-linux64/chrome', proxy:px?{server:px}:undefined, args:['--ignore-certificate-errors']});
 const ctx=await b.newContext({acceptDownloads:true, ignoreHTTPSErrors:true});
 const pg=await ctx.newPage(); await pg.setViewportSize({width:1280,height:900});
 const errs=[]; pg.on('pageerror',e=>errs.push(e.message));
 await pg.route('https://api.hyperliquid.xyz/**', r=>r.abort());
 let helper=null; await pg.exposeFunction('__save', d=>{ helper=d; });
 await pg.addInitScript(()=>{
  const store=new Map(); const R='data/users/u1/ptest';
  const g={observable:true,executable:true,no_future:true,no_conflict:true};
  store.set(R,{name:'测试交易员',aliases:[],step:5,files:[],ver:1,createdAt:1,updatedAt:Date.now(),hl:[{address:'0xb317',from:Date.parse('2025-10-20'),to:Date.parse('2026-01-31')}]});
  store.set(R+'/misc/rules',{at:Date.now(),basedOn:3,rules:[{id:'R1',if:'ETH 7 日跌超 10%',then:'分 3 批做多',asset:'ETH',evidence:[],sub:'A1',kind:'开仓',gates:g,weakness:false,verify:'不适用'},{id:'R2',if:'CPI 前',then:'不开仓',asset:'ETH',evidence:[],sub:'D1',kind:'回避',gates:g,weakness:false,verify:'不适用'}]});
  store.set(R+'/skills/v1',{v:1,md:'# 测试',report:'',at:Date.now(),cutoff:'2026-01-31',nRules:2,nWatch:0,pct:20});
  window.__store=store;
  const snap=(id,d)=>({id,exists:d!==undefined,data:()=>d});
  const db={doc:p=>({get:async()=>snap(p.split('/').pop(),store.get(p)),set:async d=>{ const n=JSON.stringify(d).length; if(n>262144) throw {code:'too_large'}; store.set(p,JSON.parse(JSON.stringify(d))); },delete:async()=>{store.delete(p)}}),
    collection:c=>({limit:()=>({get:async()=>({docs:[...store].filter(([k])=>k.startsWith(c+'/')&&!k.slice(c.length+1).includes('/')).map(([k,v])=>snap(k.split('/').pop(),v))})})})};
  const sample=async()=>({text:'x'}); sample.limits=async()=>({images:{maxCount:5}});
  sample.json=async(p)=>{ window.__prompt=p; return {strategy:{asset:'ETH',timeframe:'1d',long:{enabled:true,entry:{all:[{feature:'ret_7',op:'<',value:-0.1},{feature:'dd_20',op:'<',value:-0.15}]},tranches:3,tranche_gap_bars:2,size_per_tranche:0.5},short:{enabled:false},exit:{take_profit:0.12,stop_loss:0.08,max_hold_bars:20},risk:{max_leverage:3,cooldown_after_stop_bars:3}},mapped:[{rule:'R1',how:'ret_7<-10% 且 dd_20<-15%'}],untranslatable:[{rule:'R2',why:'需要宏观日历'}],notes:'止损为保守假设'}; };
  window.claude={use:async n=>({db,sample,user:{id:async()=>'u1'},downloads:{save:async o=>window.__save(o.data)}})[n]||null};
 });
 await pg.goto(PAGE); await pg.waitForTimeout(800);
 await pg.click('[data-act=go][data-v=later]'); await pg.waitForSelector('[data-act=btconvert]');
 await pg.click('[data-act=btconvert]'); await pg.waitForSelector('#btjson');
 await pg.click('[data-act=btrun]'); await pg.waitForTimeout(300);
 console.log('no-data err:', (await pg.textContent('#view')).includes('还没有 ETH 的行情数据'));
 await pg.click('[data-act=mktfetch]'); await pg.waitForSelector('[data-act=mkthelper]',{timeout:15000});
 await pg.screenshot({path:path.join(TMP,'1.png'),fullPage:true});
 await pg.click('[data-act=mkthelper]'); await pg.waitForTimeout(300);
 fs.writeFileSync(path.join(TMP,'helper.html'), helper);
 const hp=await ctx.newPage(); hp.on('pageerror',e=>console.log('HELPERERR',e.message));
 const dlP=hp.waitForEvent('download',{timeout:240000}); await hp.goto('file://'+path.join(TMP,'helper.html'));
 const dl=await dlP; await dl.saveAs(path.join(TMP,'mkt.json')); console.log('HELPER LOG:', (await hp.textContent('#log')).split('\n').slice(-3).join(' | '));
 const [fc]=await Promise.all([pg.waitForEvent('filechooser'), pg.click('[data-act=mktpick]')]); await fc.setFiles(path.join(TMP,'mkt.json')); await pg.waitForTimeout(800);
 console.log('notice:', await pg.textContent('#notice'));
 await pg.click('[data-act=btrun]'); await pg.waitForSelector('svg[aria-label="策略权益与买入持有对比"]',{timeout:20000});
 await pg.screenshot({path:path.join(TMP,'2.png'),fullPage:true});
 const txt=await pg.textContent('#view'); console.log(['全周期','记录期间','记录期外','无法回测 1'].map(k=>k+':'+txt.includes(k)).join(' '));
 // 风控文档：全局必有，默认策略自动；改一项 → 保存 → 回测显示用户设定
 ok0=(await pg.textContent('#view')).includes('风控文档已执行'); const ph=await pg.getAttribute('input[name=g_halt_drawdown]','placeholder');
 await pg.fill('input[name=g_halt_drawdown]','5'); await pg.click('#rdform button[type=submit]'); await pg.waitForTimeout(300);
 await pg.click('[data-act=btrun]'); await pg.waitForTimeout(1500);
 const rtxt=await pg.textContent('#view'); console.log('risk doc:', ok0, /^自动 \d/.test(ph), rtxt.includes('1 项为用户设定'), /停机/.test(rtxt));
 // 版本 / 变量对照 / 归因
 await pg.click('[data-act=varrun]'); await pg.waitForTimeout(4000); await pg.click('[data-act=vartest]'); await pg.waitForTimeout(1500);
 const ltxt=await pg.textContent('#view'); console.log('lab:', ltxt.includes('稳定版'), ltxt.includes('样本组：一致率 ≥30%'), ltxt.includes('规则实际收益'));
 console.log(await pg.$$eval('#view table',ts=>{ const t=ts.find(x=>/已实现回撤/.test(x.textContent)&&/风险等级/.test(x.textContent)); return t?[...t.querySelectorAll('tr')].map(r=>r.textContent.replace(/\s+/g,' ')).join('\n'):'NO VTABLE'; }));
 const vp=await pg.$('[data-act=varpick][data-k=aggr]'); if(vp){ await vp.click(); await pg.waitForTimeout(300); } console.log('variant pick:', !!vp);
 await pg.selectOption('#prodform select[name=platform]','bn'); await pg.waitForTimeout(300);
 await pg.selectOption('#prodform select[name=tier]','3'); await pg.waitForTimeout(300);
 await pg.click('[data-act=btrun]'); await pg.waitForTimeout(1500);
 const ptxt=await pg.textContent('#view'); console.log('product:', ptxt.includes('费后收益 · 币安'), ptxt.includes('用户到手'), ptxt.includes('VIP 3'));
 await pg.screenshot({path:path.join(TMP,'3.png'),fullPage:true});
 // CSV import
 fs.writeFileSync(path.join(TMP,'x.csv'),'date,coin,open,high,low,close\n'+Array.from({length:200},(_,i)=>{const d=new Date(Date.UTC(2025,0,1)+i*864e5).toISOString().slice(0,10); const c=100+10*Math.sin(i/9); return [d,'AAPL',c,c*1.01,c*0.99,c].join(',');}).join('\n'));
 const [fc2]=await Promise.all([pg.waitForEvent('filechooser'), pg.click('[data-act=mktpick]')]); await fc2.setFiles(path.join(TMP,'x.csv')); await pg.waitForTimeout(500);
 console.log('csv notice:', await pg.textContent('#notice'));
 // reload persistence (same store)
 const sizes=await pg.evaluate(()=>[...window.__store].map(([k,v])=>k.split('/').slice(3).join('/')+':'+JSON.stringify(v).length));
 console.log(sizes.join(' '));
 console.log('page errors:', errs.length?errs:'none');
 await b.close();
})().catch(e=>{console.error('FAIL',e); process.exit(1);});
