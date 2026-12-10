/* 把 artifact 的 window.claude.use 接口接到本服务的后端。 */
(function(){
  const err = (code, extra) => Object.assign({code}, extra||{});
  async function api(method, url, body){
    let r;
    try{ r = await fetch(url, {method, headers: body!==undefined?{'Content-Type':'application/json'}:{}, body: body!==undefined?JSON.stringify(body):undefined}); }
    catch(e){ throw err('unavailable'); }
    if(r.status===413) throw err('quota_exceeded');
    if(!r.ok) throw err(r.status>=500?'unavailable':'bad_request', {status:r.status});
    return r.json();
  }
  const q = p => encodeURIComponent(p);
  const db = {
    doc(path){ return {
      async get(){ const j=await api('GET','/api/doc?path='+q(path)); return {exists:j.exists, data:()=>j.data}; },
      async set(v){ await api('PUT','/api/doc?path='+q(path), v); },
      async delete(){ await api('DELETE','/api/doc?path='+q(path)); }
    }; },
    collection(col){ const c={ limit(){ return c; }, async get(){ const rows=await api('GET','/api/list?col='+q(col)); return {docs: rows.map(x=>({id:x.id, data:()=>x.data}))}; } }; return c; }
  };
  const toB64 = f => new Promise((ok,no)=>{ const fr=new FileReader(); fr.onload=()=>ok(String(fr.result).split(',')[1]); fr.onerror=()=>no(err('bad_image')); fr.readAsDataURL(f); });
  const MT = {png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',gif:'image/gif'};
  async function call(prompt, o, asJson){
    o = o||{};
    const images = [];
    for(const f of (o.images||[])){
      const mt = (f.type && /^image\/(png|jpeg|webp|gif)$/.test(f.type)) ? f.type : MT[((f.name||'').split('.').pop()||'').toLowerCase()];
      if(!mt) throw err('bad_image');
      images.push({media_type:mt, data: await toB64(f)});
    }
    let r;
    try{ r = await fetch('/api/claude', {method:'POST', headers:{'Content-Type':'application/json'}, signal:o.signal,
      body: JSON.stringify({prompt, images, tier:o.modelTier||'default', json:!!asJson})}); }
    catch(e){ throw err(o.signal&&o.signal.aborted?'cancelled':'unavailable'); }
    if(r.status===503){ const j=await r.json().catch(()=>({})); throw err(j.error||'unavailable'); }
    if(r.status===413) throw err('prompt_too_large');
    if(!r.ok) throw err('unavailable');
    const rd = r.body.getReader(), dec = new TextDecoder(); let buf='', text='', end=null;
    try{
      for(;;){
        const {done, value} = await rd.read(); if(done) break;
        buf += dec.decode(value, {stream:true});
        let i; while((i=buf.indexOf('\n'))>=0){
          const line=buf.slice(0,i); buf=buf.slice(i+1); if(!line.trim()) continue;
          const m=JSON.parse(line);
          if(m.d){ text+=m.d; if(o.onText) try{ o.onText({text}); }catch(_){} }
          else if(m.error) throw err(m.error, {detail:m.detail});
          else if(m.done) end=m;
        }
      }
    }catch(e){ if(o.signal&&o.signal.aborted) throw err('cancelled'); throw e&&e.code?e:err('unavailable'); }
    if(!end) throw err('unavailable');
    return {text, truncated:!!end.truncated};
  }
  function parseJSON(t){
    let s=t.trim().replace(/^```(?:json)?\s*/i,'').replace(/```\s*$/,'').trim();
    try{ return JSON.parse(s); }catch(_){}
    const a=Math.min(...['{','['].map(c=>{ const i=s.indexOf(c); return i<0?1e9:i; })), b=Math.max(s.lastIndexOf('}'), s.lastIndexOf(']'));
    if(a<1e9 && b>a){ try{ return JSON.parse(s.slice(a,b+1)); }catch(_){} }
    throw err('invalid_json');
  }
  const sample = (p,o)=>call(p,o,false);
  sample.json = async (p,o)=>{ const r=await call(p,o,true); return parseJSON(r.text); };
  sample.limits = async ()=>({images:{maxCount:5}});
  const downloads = { async save({filename, data, mimeType}){ const blob = data instanceof Blob ? data : new Blob([data], {type: mimeType||'text/plain;charset=utf-8'}); const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download=filename; document.body.appendChild(a); a.click(); setTimeout(()=>{ URL.revokeObjectURL(a.href); a.remove(); }, 1000); } };
  const user = { async id(){ return 'owner'; } };
  const caps = {db, sample, user, downloads};
  window.WB_BACKEND = true;
  window.claude = { use: async n => { if(!caps[n]) throw err('not_available'); return caps[n]; } };
})();
