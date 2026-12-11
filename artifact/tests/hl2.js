const { chromium } = require('playwright');
const fs=require('fs'), path=require('path'), os=require('os');
const PAGE='file://'+path.resolve(__dirname,'../index.html'); const TMP=fs.mkdtempSync(path.join(os.tmpdir(),'wb-'));
(async()=>{
 const px=process.env.HTTPS_PROXY||process.env.https_proxy;
 const b = await chromium.launch({executablePath:'/opt/pw-browsers/chromium-1243/chrome-linux64/chrome', proxy: px?{server:px}:undefined, args:['--ignore-certificate-errors']});
 const ctx=await b.newContext({acceptDownloads:true, ignoreHTTPSErrors:true});
 const pg = await ctx.newPage(); pg.setViewportSize({width:1200,height:900});
 pg.on('pageerror', e=>console.log('PAGEERROR', e.message));
 await pg.route('https://api.hyperliquid.xyz/**', r=>r.abort());   // simulate sandbox CSP
 let helper=null;
 await pg.exposeFunction('__saveHelper', d=>{ helper=d; });
 await pg.addInitScript(()=>{
  const store=new Map(); const snap=(id,d)=>({id,exists:d!==undefined,data:()=>d,metadata:{fromCache:false}});
  const db={doc:p=>({get:async()=>snap(p.split('/').pop(),store.get(p)),set:async d=>{store.set(p,JSON.parse(JSON.stringify(d)))},delete:async()=>{store.delete(p)}}),
    collection:c=>({limit:()=>({get:async()=>({docs:[...store].filter(([k])=>k.startsWith(c+'/')&&!k.slice(c.length+1).includes('/')).map(([k,v])=>snap(k.split('/').pop(),v))})})})};
  const sample=async()=>({text:'x'}); sample.limits=async()=>({}); sample.json=async()=>({});
  window.claude={use:async n=>({db, sample, user:{id:async()=>'u1'}, downloads:{save:async o=>window.__saveHelper(o.data)}})[n]||null};
 });
 await pg.goto(PAGE); await pg.waitForTimeout(600);
 await pg.fill('#pname','测试'); await pg.click('#newp button[type=submit]'); await pg.waitForTimeout(400);
 await pg.fill('#hlin','https://hyperbot.network/trader/0xdAe4DF7207feB3B350e4284C8eFe5f7DAc37f637'); await pg.click('#hlf button[type=submit]'); await pg.waitForTimeout(1500);
 await pg.screenshot({path:'h1.png'});
 await pg.click('[data-act=hlhelper]'); await pg.waitForTimeout(300);
 fs.writeFileSync(path.join(TMP,'helper.html'), helper);
 // open helper
 const hp=await ctx.newPage(); hp.on('pageerror', e=>console.log('HELPERERR', e.message));
 const dlP=hp.waitForEvent('download',{timeout:120000});
 await hp.goto('file://'+path.join(TMP,'helper.html'));
 const dl=await dlP; await dl.saveAs(path.join(TMP,'hl-out.json')); console.log('LOG', await hp.textContent('#log'));
 await hp.screenshot({path:'h2.png'});
 // import into workbench
 const [fc]=await Promise.all([pg.waitForEvent('filechooser'), pg.click('#hlf [data-act=hlimport]')]);
 await fc.setFiles(path.join(TMP,'hl-out.json')); await pg.waitForTimeout(800);
 console.log('NOTE1', await pg.textContent('#notice'));
 const [fc2]=await Promise.all([pg.waitForEvent('filechooser'), pg.click('#hlf [data-act=hlimport]')]);
 await fc2.setFiles(path.join(TMP,'hl-out.json')); await pg.waitForTimeout(800);
 console.log('NOTE2', await pg.textContent('#notice'));
 console.log('FILES', await pg.$$eval('.file span[title]', els=>els.map(e=>e.title).join(' / ')));
 await b.close();
})();
