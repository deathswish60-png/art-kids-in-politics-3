/* Behaviour: pages, menu, episodes from the Spotify feed. Words and pictures live in content.js */
(function(){
'use strict';
const DATA = window.SITE_CONTENT;
let C;
const fix = o => { o.announcement=o.announcement||{on:false,text:'',link:''}; o.flowers=Object.assign({on:true,amount:'some',strength:'medium',image:''},o.flowers||{}); o.flowers.pages=Object.assign({home:true,episodes:true,episode:true,wwfio:true,about:true,hosts:true},o.flowers.pages||{}); o.wwfio=o.wwfio||{intro:'',videos:[]}; o.wwfio.videos=o.wwfio.videos||[]; return o; };
C = fix(JSON.parse(JSON.stringify(DATA)));
let FEED = {state:'idle',items:[]}, keepScroll = false, EP = [], canEdit = false, mode = 'site', tab = 'show', openEp = null, dirty = false, busy = false, toastT = null;
const root = document.getElementById('root');

const esc = s => String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const lnk = u => esc(u||'#');
const slugify = s => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'');
const fmt = d => new Date(String(d).slice(0,10)+'T12:00:00').toLocaleDateString('en-ZA',{day:'numeric',month:'long',year:'numeric'});
const parseT = t => String(t||'').split(/\n\s*\n/).map(p=>p.trim()).filter(Boolean).map(p=>{const m=p.match(/^([^:\n]{1,40}):\s*([\s\S]+)$/);return m?[m[1],m[2]]:['',p]});
const today = () => { const d=new Date(); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); };

/* title with one italic word, e.g. "Art Kids [in] Politics" */
function brand(tag){
  const t = C.show.title||'', a = C.show.accent||'';
  const i = a ? t.toLowerCase().indexOf(' '+a.toLowerCase()+' ') : -1;
  if(i<0) return esc(t);
  return esc(t.slice(0,i))+' <'+tag+'>'+esc(t.slice(i+1,i+1+a.length))+'</'+tag+'> '+esc(t.slice(i+a.length+2));
}

/* ---------- Spotify RSS feed ---------- */
const HOSTED = !(window.claude && window.claude.use);
function cleanText(h){ const t=String(h||'').replace(/<\/(p|div|li)>|<br\s*\/?>/gi,'\n\n'); const doc=new DOMParser().parseFromString(t,'text/html'); return (doc.body.textContent||'').replace(/[ \t\u00a0]+/g,' ').replace(/ *\n */g,'\n').replace(/\n{3,}/g,'\n\n').trim(); }
function shortText(t,n){ const first=String(t).split(/\n\n/)[0]; if(first.length<=n) return first; const cut=first.slice(0,n); return cut.slice(0,Math.max(cut.lastIndexOf(' '),n*.6))+'…'; }
function txt(it,tag){ const n=it.getElementsByTagName(tag)[0]; return n?(n.textContent||'').trim():''; }
function parseFeed(xml){
  const doc=new DOMParser().parseFromString(xml,'text/xml'); if(doc.getElementsByTagName('parsererror').length) throw new Error('bad feed');
  return Array.prototype.slice.call(doc.getElementsByTagName('item')).map(it=>{
    const title=txt(it,'title'), pd=new Date(txt(it,'pubDate')); if(!title||isNaN(pd)) return null;
    const enc=it.getElementsByTagName('enclosure')[0], img=it.getElementsByTagName('itunes:image')[0];
    const body=cleanText(txt(it,'content:encoded')||txt(it,'description')||txt(it,'itunes:summary'));
    return {id:'f'+(txt(it,'guid')||title), title:title, date:pd.toISOString().slice(0,10), desc:shortText(body,240), fulldesc:body.length>shortText(body,240).length?body:'',
      audio:enc?(enc.getAttribute('url')||''):'', listen:txt(it,'link'), artwork:img?(img.getAttribute('href')||''):'', fromFeed:true};
  }).filter(Boolean);
}
async function fetchFeed(){
  const u=(C.show.rss||'').trim(), urls=['/rss']; if(u){ urls.push(u); urls.push('https://api.allorigins.win/raw?url='+encodeURIComponent(u)); }
  for(const x of urls){ try{ const r=await fetch(x,{cache:'no-cache'}); if(!r.ok) continue; const t=await r.text(); if(t.indexOf('<item')>-1) return parseFeed(t); }catch(e){} }
  throw new Error('feed unreachable');
}
function refresh(){ keepScroll=true; try{ route(); }finally{ keepScroll=false; } }
async function loadFeed(){
  if(!HOSTED||!(C.show.rss||'').trim()) return;
  try{ const c=JSON.parse(localStorage.getItem('akip-feed')||'null'); if(c&&c.length){ FEED={state:'ok',items:c}; refresh(); } }catch(e){}
  if(FEED.state!=='ok') FEED.state='loading';
  try{ const items=await fetchFeed(); FEED={state:'ok',items:items}; try{ localStorage.setItem('akip-feed',JSON.stringify(items.slice(0,60))); }catch(e){} }
  catch(e){ if(FEED.state!=='ok') FEED.state='fail'; }
  refresh();
}
function emptyMsg(topic){ if(FEED.state==='loading') return '<p class="ph">Loading episodes…</p>'; if(!topic&&FEED.state==='fail') return '<p class="ph">Episodes could not be loaded right now. Please refresh in a moment.</p>'; return '<p class="ph">'+(topic?'No episodes on this topic yet.':'No episodes yet.')+'</p>'; }

function derive(){
  const list=(C.episodes||[]).filter(e=>e&&e.title&&e.date).map(e=>Object.assign({},e)), by={}; list.forEach(e=>{ by[slugify(e.title)]=e; });
  (FEED.items||[]).forEach(f=>{ const m=by[slugify(f.title)]; if(m){ ['audio','listen','artwork','fulldesc'].forEach(k=>{ if(!m[k]) m[k]=f[k]; }); if(!m.desc) m.desc=f.desc; } else list.push(Object.assign({topics:[],people:[],transcript:'',watch:'',full:''},f)); });
  const raw = list.map((e,i)=>Object.assign({},e,{_i:i}));
  raw.sort((a,b)=>String(a.date).localeCompare(String(b.date))||a._i-b._i);
  const seen = {};
  raw.forEach((e,i)=>{
    e.n = String(i+1).padStart(2,'0');
    let s = slugify(e.title)||('episode-'+e.n); if(seen[s]) s += '-'+e.n; seen[s]=1; e.slug = s;
    e.full = e.full||e.title; e.desc = e.desc||''; e.people = e.people||[]; e.topics = e.topics||[];
    if(e.fromFeed && !e.topics.length){ const hay=(e.title+' '+e.desc).toLowerCase(); e.topics=C.topics.filter(t=>t.name&&hay.indexOf(t.name.toLowerCase())>-1).map(t=>t.name); }
    e.tr = parseT(e.transcript);
  });
  EP = raw.reverse();
}

/* ---------------- site views ---------------- */
const btns = e => { const l = e.listen||C.show.spotify; const lab = e.listen&&/spotify\.com|anchor\.fm/.test(e.listen)?'Listen on Spotify':'Listen now'; return `<div class="btns">${l&&l!=='#'?`<a class="btn fill" href="${lnk(l)}">${lab}</a>`:''}${e.watch?`<a class="btn" href="${lnk(e.watch)}">Watch</a>`:''}</div>`; };
const row = e => `<a class="row" href="#/episode/${e.slug}"><div class="n">${e.n}</div><div><div class="eyebrow">${e.topics.map(esc).join(' · ')}</div><h3 style="margin-top:10px">${esc(e.title)}</h3><p>${esc(e.desc)}</p></div><div class="meta">${fmt(e.date)}<br>${e.people.map(esc).join(', ')}</div></a>`;
const host = h => `<div><div class="arch">${h.photo?`<img src="${esc(h.photo)}" alt="${esc(h.name)}">`:esc((h.name||'?')[0])}</div><h3>${esc(h.name)}</h3><div class="eyebrow role">${esc(h.role)}</div><p>${esc(h.bio)}</p></div>`;
const topicLinks = () => C.topics.map(t=>`<a href="#/episodes/${encodeURIComponent(t.name)}"><h3>${esc(t.name)}</h3><span>${esc(t.desc)}</span></a>`).join('');

const vlist = () => (C.wwfio.videos||[]).filter(v=>v&&v.title).slice().sort((a,b)=>String(b.date).localeCompare(String(a.date)));
const vcard = v => `<a class="vid" ${v.url?`href="${lnk(v.url)}"`:''}><div class="th">${v.thumb?`<img src="${esc(v.thumb)}" alt="${esc(v.title)}">`:'▶'}</div><div class="eyebrow">${v.date?fmt(v.date):''}</div><h3>${esc(v.title)}</h3><p>${esc(v.desc)}</p>${v.url?'<span class="chip">Watch on YouTube →</span>':'<span class="ph">Link coming soon</span>'}</a>`;
function wwfio(){
  const vs = vlist(), f = vs[0], rest = vs.slice(1);
  return `<div class="wrap page-h"><div class="eyebrow">Short commentary</div><h1>While We Figure It Out</h1><p class="intro" style="max-width:620px">${esc(C.wwfio.intro)}</p></div>
  <div class="wrap" style="padding-bottom:84px">${f?`<div class="eyebrow w" style="margin-bottom:20px">Latest video</div><div class="vgrid" style="grid-template-columns:minmax(0,560px);margin-bottom:56px">${vcard(f)}</div>`:'<p class="ph">No videos yet.</p>'}
  ${rest.length?`<div class="sh"><h2>Archive</h2></div><div class="vgrid">${rest.map(vcard).join('')}</div>`:''}</div>`;
}
function home(){
  const PG = C.pages, S = C.show, l = EP[0];
  const latest = l ? `<section><div class="wrap"><div class="latest">${l.artwork?`<img class="art" src="${esc(l.artwork)}" alt="${esc(l.title)}">`:`<div class="num">${l.n}</div>`}<div>
  <div class="eyebrow w">Latest episode</div><h3>${esc(l.full)}</h3><p>${esc(l.desc)}</p>
  <div class="meta">${fmt(l.date)} &nbsp;·&nbsp; ${l.people.map(esc).join(', ')}</div>${btns(l)}
  <div class="btns" style="margin-top:12px"><a class="chip" href="#/episode/${l.slug}">Read transcript →</a></div></div></div></div></section>` : '';
  const A = C.announcement, ann = A&&A.on&&A.text ? `<div class="ann">${esc(A.text)}${A.link?` <a href="${lnk(A.link)}">Find out more</a>`:''}</div>` : '';
  return `${ann}<div class="wrap hero"><div class="eyebrow">A student podcast</div>
  <h1>${brand('em')}</h1><div class="tag">${esc(S.tagline)}</div><p class="intro">${esc(S.intro)}</p>
  <div class="btns"><a class="btn fill" href="${lnk(S.spotify)}">Listen now</a><a class="btn" href="${lnk(S.youtube)}">Watch</a></div></div>
  ${latest}
  <section><div class="wrap about2"><div><div class="eyebrow">About the podcast</div><h2 style="font-size:44px;margin-top:16px">${esc(PG.homeAboutHeading)} <i>${esc(PG.homeAboutItalic)}</i></h2></div>
  <div class="prose"><p>${esc(PG.homeAboutP1)}</p><p>${esc(PG.homeAboutP2)}</p><a class="chip" href="#/about">Read more</a></div></div></section>
  ${vlist()[0]?`<section><div class="wrap"><div class="sh"><h2>While We Figure It Out</h2><a href="#/wwfio">All videos →</a></div><div class="vgrid" style="grid-template-columns:minmax(0,560px)">${vcard(vlist()[0])}</div></div></section>`:''}
  <section><div class="wrap"><div class="sh"><h2>Explore episodes</h2><a href="#/episodes">All episodes →</a></div>${EP.slice(0,4).map(row).join('')}</div></section>
  <section><div class="wrap"><div class="sh"><h2>Topics</h2></div><div class="topics">${topicLinks()}</div></div></section>
  <section><div class="wrap"><div class="sh"><h2>Meet the hosts</h2><a href="#/hosts">Full profiles →</a></div><div class="hosts">${C.hosts.map(host).join('')}</div></div></section>`;
}
function episodes(topic){
  const list = topic ? EP.filter(e=>e.topics.includes(topic)) : EP;
  return `<div class="wrap page-h"><div class="eyebrow">The archive</div><h1>Episodes</h1></div>
  <div class="wrap" style="padding-bottom:84px"><div class="chips" style="margin-bottom:36px"><a class="chip ${topic?'':'on'}" href="#/episodes">All</a>${C.topics.map(t=>`<a class="chip ${t.name===topic?'on':''}" href="#/episodes/${encodeURIComponent(t.name)}">${esc(t.name)}</a>`).join('')}</div>
  ${list.length?list.map(row).join(''):emptyMsg(topic)}</div>`;
}
function episode(slug){
  const e = EP.find(x=>x.slug===slug); if(!e) return episodes();
  const rel = EP.filter(x=>x!==e && x.topics.some(t=>e.topics.includes(t))).slice(0,3);
  return `<div class="wrap page-h ep-h"><a class="eyebrow" href="#/episodes">← All episodes</a><div class="eyebrow w" style="margin-top:28px">Episode ${e.n} · ${fmt(e.date)}</div><h1>${esc(e.full)}</h1>
  <div class="tag" style="font-size:24px;max-width:680px">${esc(e.desc)}</div></div>
  <div class="wrap" style="padding-bottom:84px"><div class="player"><div class="eyebrow">Listen</div>
  ${e.audio?`<audio controls src="${esc(e.audio)}"></audio>`:'<p class="ph" style="margin:12px 0 0">Audio coming soon. Use the listen button below.</p>'}
  ${btns(e)}</div>
  <div class="ep-cols"><div class="transcript">${e.fulldesc?`<div class="prose" style="margin-bottom:40px"><div class="eyebrow" style="margin-bottom:14px">About this episode</div>${e.fulldesc.split(/\n\n+/).map(x=>`<p>${esc(x).replace(/\n/g,'<br>')}</p>`).join('')}</div>`:''}<div class="eyebrow">Transcript</div>${e.tr.length?e.tr.map(t=>`${t[0]?`<b>${esc(t[0])}</b>`:''}<p>${esc(t[1]).replace(/\n/g,'<br>')}</p>`).join(''):'<p class="ph">Transcript coming soon.</p>'}</div>
  <aside class="side">${e.artwork?`<div><img class="art" src="${esc(e.artwork)}" alt="${esc(e.title)}"></div>`:''}<div><h4>In conversation</h4>${e.people.map(esc).join('<br>')}</div>
  <div><h4>Topics</h4><div class="chips">${e.topics.map(t=>`<a class="chip" href="#/episodes/${encodeURIComponent(t)}">${esc(t)}</a>`).join('')}</div></div>
  <div><h4>Related episodes</h4>${rel.length?rel.map(r=>`<a href="#/episode/${r.slug}" style="display:block;margin-bottom:14px;font:500 22px/1.15 var(--serif)">${r.n} — ${esc(r.title)}</a>`).join(''):'<span class="ph">More coming soon.</span>'}</div></aside></div></div>`;
}
function about(){
  const PG = C.pages;
  return `<div class="wrap page-h"><div class="eyebrow">About</div><h1>About</h1></div>
  <div class="wrap about2" style="padding-bottom:84px"><div class="pull">${esc(PG.aboutPull)}</div>
  <div class="prose"><div class="eyebrow" style="margin-bottom:12px">What it is</div><p>${esc(PG.aboutWhat)}</p>
  <div class="eyebrow" style="margin:36px 0 12px">Why we made it</div><p>${esc(PG.aboutWhy)}</p>
  <div class="eyebrow" style="margin:36px 0 12px">What we talk about</div><p>${esc(PG.aboutTalk)}</p>
  <div class="eyebrow" style="margin:36px 0 12px">Who it's for</div><p>${esc(PG.aboutFor)}</p>
  <div class="btns"><a class="btn fill" href="#/episodes">Start listening</a></div></div></div>`;
}
function hosts(){
  return `<div class="wrap page-h"><div class="eyebrow">The people</div><h1>Hosts</h1></div>
  <div class="wrap hostlist" style="padding-bottom:84px">${C.hosts.map(h=>`<div class="h"><div class="arch">${h.photo?`<img src="${esc(h.photo)}" alt="${esc(h.name)}">`:esc((h.name||'?')[0])}</div><div><h2 style="font-size:56px">${esc(h.name)}</h2><div class="eyebrow" style="margin:12px 0 20px">${esc(h.role)}</div><div class="prose"><p>${esc(h.bio)}</p></div></div></div>`).join('')}</div>`;
}
function footerHTML(){
  const S = C.show, L = [['Spotify',S.spotify],['Apple Podcasts',S.apple],['YouTube',S.youtube]], F = [['Instagram',S.instagram],['TikTok',S.tiktok],['X / Twitter',S.x]];
  const ls = a => a.filter(x=>x[1]).map(x=>`<a href="${lnk(x[1])}">${x[0]}</a>`).join('');
  return `<div class="wrap fgrid"><div><div class="logo" style="margin-bottom:14px;display:block">${brand('i')}</div>${esc(S.footerBlurb)}</div>
  <div><h5>Listen</h5>${ls(L)}</div><div><h5>Follow</h5>${ls(F)}</div>
  <div><h5>Contact</h5>${S.email?`<a href="mailto:${esc(S.email)}">${esc(S.email)}</a>`:''}</div></div>`;
}

function rng(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
function mix(a,b,t){return a.map((v,i)=>Math.round(v+(b[i]-v)*t));}
function drawPeony(cv,r){
  const S=cv.width=cv.height=520, x=cv.getContext('2d'); if(!x) return; x.translate(S/2,S/2);
  for(let i=0;i<5;i++){ x.save(); x.rotate(r()*6.283); const L=170+r()*80; x.beginPath(); x.moveTo(0,0); x.quadraticCurveTo(L*.5,-L*.3,L,0); x.quadraticCurveTo(L*.5,L*.3,0,0);
    const g=x.createLinearGradient(0,0,L,0); g.addColorStop(0,'rgba(20,24,21,.95)'); g.addColorStop(1,'rgba(52,62,54,.85)'); x.fillStyle=g; x.fill();
    x.strokeStyle='rgba(120,140,125,.25)'; x.lineWidth=1; x.beginPath(); x.moveTo(0,0); x.lineTo(L*.9,0); x.stroke(); x.restore(); }
  const layers=[[9,150],[8,126],[8,102],[7,80],[6,58],[5,38],[4,20]];
  layers.forEach((ly,li)=>{ const t=li/(layers.length-1), n=ly[0], len=ly[1], off=r()*6.283;
    const edge=mix([176,134,166],[110,66,100],t), mid=mix([118,70,106],[72,34,64],t), base=mix([54,24,46],[30,12,26],t);
    for(let k=0;k<n;k++){ x.save(); x.rotate(off+k*6.283/n+(r()-.5)*.35); const l=len*(.9+r()*.2), w=.78+r()*.35;
      x.beginPath(); x.moveTo(0,0); x.bezierCurveTo(l*.25,-l*.62*w,l*1.06,-l*.58*w,l,-l*.04); x.bezierCurveTo(l*1.06,l*.58*w,l*.25,l*.62*w,0,0);
      const g=x.createLinearGradient(0,0,l,0); g.addColorStop(0,'rgb('+base+')'); g.addColorStop(.55,'rgb('+mid+')'); g.addColorStop(1,'rgb('+edge+')');
      x.fillStyle=g; x.fill(); x.strokeStyle='rgba(222,190,212,'+(.12+.1*(1-t))+')'; x.lineWidth=1.2; x.stroke(); x.restore(); } });
  const c=x.createRadialGradient(0,0,0,0,0,26); c.addColorStop(0,'rgba(200,185,159,.55)'); c.addColorStop(1,'rgba(200,185,159,0)'); x.fillStyle=c; x.beginPath(); x.arc(0,0,26,0,6.283); x.fill();
}
function decorate(){
  document.querySelectorAll('.bloomwrap').forEach(n=>n.remove());
  const F = C.flowers, pk = location.hash.replace('#/','').split('/')[0]||'home';
  if(!F||!F.on||F.pages[pk]===false) return;
  const prob = {few:.25,some:.5,lots:.85}[F.amount]||.5, cnt = {few:1,some:2,lots:3}[F.amount]||2, mul = {faint:.6,medium:1,strong:1.7}[F.strength]||1;
  const T = Array.prototype.slice.call(document.querySelectorAll('.hero,.page-h,section,footer'));
  T.forEach((el,idx)=>{
    if(el.querySelector('.topics')) return;
    const always = el.classList.contains('hero')||el.classList.contains('page-h');
    if(!always && Math.random()>prob) return;
    const wrap=document.createElement('div'); wrap.className='bloomwrap'; wrap.setAttribute('aria-hidden','true');
    const count = always ? cnt : 1; let side = Math.random()<.5;
    for(let b=0;b<count;b++){
      const cv=document.createElement(F.image?'img':'canvas'); cv.className='bloom'; if(F.image){ cv.src=F.image; cv.alt=''; } const sz=Math.round(300+Math.random()*180);
      cv.style.width=sz+'px'; cv.style[side?'right':'left']=(-sz*(.18+Math.random()*.3))+'px'; cv.style.top=(-sz*.25+Math.random()*(el.offsetHeight*.55||200))+'px';
      cv.style.transform='rotate('+Math.round(Math.random()*360)+'deg)'; cv.style.opacity=Math.min(.85,(.26+Math.random()*.16)*mul).toFixed(2);
      wrap.appendChild(cv); if(!F.image) try{ drawPeony(cv,rng((Math.random()*4294967296)>>>0)); }catch(e){} side=!side;
    }
    el.insertBefore(wrap,el.firstChild);
  });
}
function shell(){
  root.innerHTML = `<header><div class="wrap nav"><a class="logo" href="#/">${brand('i')}</a>
  <nav><a href="#/" data-p="home">Home</a><a href="#/episodes" data-p="episodes">Episodes</a><a href="#/wwfio" data-p="wwfio">While We Figure It Out</a><a href="#/about" data-p="about">About</a><a href="#/hosts" data-p="hosts">Hosts</a></nav></div></header>
  <main id="mainview"></main><footer id="foot"></footer><div id="ed" class="ed" hidden></div><div id="ui"></div>`;
  document.getElementById('foot').innerHTML = footerHTML();
  bindEditor();
}
function route(){
  const [p,a] = location.hash.replace('#/','').split('/');
  derive();
  const main = document.getElementById('mainview');
  const topic = a ? decodeURIComponent(a) : '';
  main.innerHTML = p==='episodes'?episodes(topic):p==='episode'?episode(a):p==='wwfio'?wwfio():p==='about'?about():p==='hosts'?hosts():home();
  document.querySelectorAll('nav a').forEach(x=>x.classList.toggle('on',x.dataset.p===(p==='episode'?'episodes':(p||'home'))));
  const cur = EP.find(x=>x.slug===a);
  document.title = (p==='episode'&&cur?cur.title+' — ':'')+(C.show.title||'');
  if(p!=='edit' && !keepScroll) window.scrollTo(0,0);
  decorate();
  paintEditor();
}
function renderAll(){ shell(); route(); }

/* ---------------- editor ---------------- */
function getPath(p){ return p.split('.').reduce((o,k)=>o==null?o:o[k],C); }
function setPath(p,v){ const k=p.split('.'); let o=C; for(let i=0;i<k.length-1;i++) o=o[k[i]]; o[k[k.length-1]]=v; }
function touch(){ dirty = true; saveDraft(); }
function saveDraft(){ try{ localStorage.setItem('akip-draft',JSON.stringify(C)); }catch(e){} }
function clearDraft(){ try{ localStorage.removeItem('akip-draft'); }catch(e){} }
function toast(msg){ const ui=document.getElementById('ui'); if(!ui) return; let t=ui.querySelector('.toast'); if(!t){ t=document.createElement('div'); t.className='toast'; t.setAttribute('role','status'); ui.appendChild(t); } t.textContent=msg; clearTimeout(toastT); toastT=setTimeout(()=>{ if(t.parentNode) t.parentNode.removeChild(t); },6000); }
function pageMB(){ try{ return new Blob([JSON.stringify(C)]).size/1048576; }catch(e){ return 0; } }

const fld = (lab,path,val,o)=>{ o=o||{}; const k=o.k?` data-k="${o.k}"`:''; const v=o.k==='list'?(val||[]).join(', '):val;
  return `<label class="fl"><span>${esc(lab)}</span>${o.rows?`<textarea rows="${o.rows}" data-p="${path}"${k}>${esc(v)}</textarea>`:`<input type="${o.type||'text'}" value="${esc(v)}" data-p="${path}"${k}${o.type==='text'||!o.type?' autocomplete="off"':''}>`}${o.hint?`<small>${esc(o.hint)}</small>`:''}</label>`; };
const upl = (lab,path,val,kind,hint)=>{
  const has = !!val, isData = has && String(val).indexOf('data:')===0;
  let cur = '';
  if(kind==='image' && has) cur = `<img src="${esc(val)}" alt="">`;
  if(kind==='audio' && isData) cur = `<small style="margin:0 0 10px">Uploaded audio file (${(val.length*0.75/1048576).toFixed(1)} MB)</small>`;
  const link = (kind==='audio' && !isData) ? `<input type="text" value="${esc(val||'')}" data-p="${path}" placeholder="https://… (link to an .mp3 file)" autocomplete="off" style="margin-bottom:10px">` : '';
  return `<div class="fl"><span>${esc(lab)}</span>${cur}${link}<input type="file" accept="${kind==='image'?'image/*':'audio/*'}" data-up="${path}" data-kind="${kind}">${has&&(kind==='image'||isData)?`<div class="acts"><button class="chip" type="button" data-act="clearfield" data-p="${path}">Remove</button></div>`:''}${hint?`<small>${esc(hint)}</small>`:''}</div>`; };

function epCard(e,i){
  const p = 'episodes.'+i+'.';
  const tn = C.topics.map(t=>`<label class="chk"><input type="checkbox" data-k="topicchk" data-ep="${i}" data-name="${esc(t.name)}" ${(e.topics||[]).includes(t.name)?'checked':''}><span>${esc(t.name)}</span></label>`).join('');
  return `<details class="card" data-id="${esc(e.id)}" ${e.id===openEp?'open':''}><summary>${esc(e.title||'Untitled episode')}<small>${esc(e.date||'')}</small></summary>
  ${fld('Title',p+'title',e.title,{hint:'An episode needs a title and a date to appear on the site.'})}
  ${fld('Full title (optional)',p+'full',e.full,{hint:'Shown as the headline on the episode page. Leave empty to reuse the title.'})}
  ${fld('Date',p+'date',e.date,{type:'date'})}
  ${fld('Description',p+'desc',e.desc,{rows:3})}
  ${fld('People / guests',p+'people',e.people,{k:'list',hint:'Separate names with commas.'})}
  <div class="fl"><span>Topics</span>${tn||'<small>Add topics on the Topics tab first.</small>'}</div>
  ${fld('Listen link',p+'listen',e.listen,{hint:'Spotify, Apple or any link for the Listen now button. Empty uses the main Spotify link.'})}
  ${fld('Watch link',p+'watch',e.watch)}
  ${upl('Audio',p+'audio',e.audio,'audio','Paste a link to an .mp3, or upload a short file (under 8 MB). Full episodes are best linked.')}
  ${upl('Episode artwork',p+'artwork',e.artwork,'image','Shown on the home page and the episode page. Resized automatically.')}
  ${fld('Transcript',p+'transcript',e.transcript,{rows:10,hint:'Separate paragraphs with a blank line. Start a paragraph with "Name:" to show a speaker label.'})}
  <div class="acts"><button class="chip danger" type="button" data-act="delep" data-i="${i}" data-confirm="1">Remove episode</button></div></details>`;
}
function panel(){
  if(tab==='show'){ const S='show.';
    return `<h2>Show</h2><p class="lead">The title, tagline, links and contact details.</p>
    ${fld('Podcast title',S+'title',C.show.title)}${fld('Italic word in the title',S+'accent',C.show.accent,{hint:'One word of the title that is shown in italics, such as "in". Leave empty for none.'})}
    ${fld('Tagline',S+'tagline',C.show.tagline)}${fld('Introduction',S+'intro',C.show.intro,{rows:3})}${fld('Footer text',S+'footerBlurb',C.show.footerBlurb,{rows:2})}
    ${fld('Email',S+'email',C.show.email)}${fld('Spotify RSS feed link',S+'rss',C.show.rss,{hint:'New episodes are pulled from this feed automatically on the live site.'})}
    ${fld('Spotify link',S+'spotify',C.show.spotify)}${fld('Apple Podcasts link',S+'apple',C.show.apple)}${fld('YouTube link',S+'youtube',C.show.youtube)}
    ${fld('Instagram link',S+'instagram',C.show.instagram)}${fld('TikTok link',S+'tiktok',C.show.tiktok)}${fld('X / Twitter link',S+'x',C.show.x)}
    <label class="chk"><input type="checkbox" data-k="annon" ${C.announcement.on?'checked':''}><span>Show an announcement banner on the home page</span></label>
    ${fld('Announcement text','announcement.text',C.announcement.text)}${fld('Announcement link (optional)','announcement.link',C.announcement.link)}
    <p class="note">Page size: ${pageMB().toFixed(1)} MB of 16 MB. Images are shrunk automatically, so you will rarely get close.</p>`; }
  if(tab==='flowers'){ const F=C.flowers;
    const sel=(lab,path,val,opts)=>`<label class="fl"><span>${lab}</span><select data-p="${path}">${opts.map(o=>`<option value="${o[0]}" ${o[0]===val?'selected':''}>${o[1]}</option>`).join('')}</select></label>`;
    const names=[['home','Home'],['episodes','Episodes'],['episode','Episode pages'],['wwfio','While We Figure It Out'],['about','About'],['hosts','Hosts']];
    return `<h2>Flowers</h2><p class="lead">The peonies in the background. Use Preview to see the result. The flowers are placed randomly each time a page opens.</p>
    <label class="chk"><input type="checkbox" data-k="flon" ${F.on?'checked':''}><span>Show flowers</span></label>
    ${sel('How many','flowers.amount',F.amount,[['few','A few'],['some','Some'],['lots','Lots']])}
    ${sel('How visible','flowers.strength',F.strength,[['faint','Faint'],['medium','Medium'],['strong','Strong']])}
    <div class="fl"><span>Show on these pages</span>${names.map(n=>`<label class="chk"><input type="checkbox" data-k="flpg" data-pg="${n[0]}" ${F.pages[n[0]]!==false?'checked':''}><span>${n[1]}</span></label>`).join('')}</div>
    ${upl('Your own flower picture (optional)','flowers.image',F.image,'image','Use a PNG with a transparent background for the best look. When set, it replaces the drawn peonies everywhere.')}`; }
  if(tab==='videos'){
    const vs=C.wwfio.videos.map((v,i)=>[v,i]).sort((a,b)=>String(b[0].date).localeCompare(String(a[0].date)));
    return `<h2>Videos</h2><p class="lead">The While We Figure It Out series. The newest video is featured, older ones go in the archive automatically.</p>
    ${fld('Page introduction','wwfio.intro',C.wwfio.intro,{rows:3})}
    ${vs.map(x=>{const v=x[0],i=x[1],q='wwfio.videos.'+i+'.';return `<details class="card" data-id="${esc(v.id)}" ${v.id===openEp?'open':''}><summary>${esc(v.title||'Untitled video')}<small>${esc(v.date||'')}</small></summary>
    ${fld('Title',q+'title',v.title)}${fld('Date',q+'date',v.date,{type:'date'})}${fld('Description',q+'desc',v.desc,{rows:3})}
    ${fld('YouTube link',q+'url',v.url,{hint:'Paste the video link. Visitors tap it to watch on YouTube.'})}
    ${upl('Thumbnail',q+'thumb',v.thumb,'image','A 16:9 picture works best.')}
    <div class="acts"><button class="chip danger" type="button" data-act="delvid" data-i="${i}" data-confirm="1">Remove video</button></div></details>`;}).join('')}
    <div class="acts"><button class="btn sm" type="button" data-act="addvid">Add a video</button></div>`; }
  if(tab==='about'){ const P='pages.', g=C.pages;
    return `<h2>About</h2><p class="lead">The text on the home page About section and the About page.</p>
    ${fld('Home heading',P+'homeAboutHeading',g.homeAboutHeading)}${fld('Home heading, italic ending',P+'homeAboutItalic',g.homeAboutItalic)}
    ${fld('Home paragraph 1',P+'homeAboutP1',g.homeAboutP1,{rows:3})}${fld('Home paragraph 2',P+'homeAboutP2',g.homeAboutP2,{rows:3})}
    ${fld('About page: pull quote',P+'aboutPull',g.aboutPull,{rows:2})}${fld('What it is',P+'aboutWhat',g.aboutWhat,{rows:4})}
    ${fld('Why we made it',P+'aboutWhy',g.aboutWhy,{rows:4})}${fld('What we talk about',P+'aboutTalk',g.aboutTalk,{rows:4})}${fld("Who it's for",P+'aboutFor',g.aboutFor,{rows:4})}`; }
  if(tab==='topics'){
    return `<h2>Topics</h2><p class="lead">Topics appear on the home page and as filters on the Episodes page. Renaming a topic updates your episodes.</p>
    ${C.topics.map((t,i)=>`<div class="card"><label class="fl"><span>Topic name</span><input type="text" value="${esc(t.name)}" data-k="tname" data-old="${esc(t.name)}" autocomplete="off"></label>
    ${fld('Short description','topics.'+i+'.desc',t.desc)}<div class="acts"><button class="chip danger" type="button" data-act="deltopic" data-i="${i}" data-confirm="1">Remove topic</button></div></div>`).join('')}
    <div class="acts"><button class="btn sm" type="button" data-act="addtopic">Add a topic</button></div>`; }
  if(tab==='hosts'){
    return `<h2>Hosts</h2><p class="lead">Names, roles, biographies and photos.</p>
    ${C.hosts.map((h,i)=>`<div class="card">${fld('Name','hosts.'+i+'.name',h.name)}${fld('Role','hosts.'+i+'.role',h.role)}${fld('Biography','hosts.'+i+'.bio',h.bio,{rows:4})}
    ${upl('Photo','hosts.'+i+'.photo',h.photo,'image','A portrait works best. It is cropped to the arch shape.')}
    <div class="acts"><button class="chip" type="button" data-act="hostup" data-i="${i}">Move up</button><button class="chip" type="button" data-act="hostdown" data-i="${i}">Move down</button><button class="chip danger" type="button" data-act="delhost" data-i="${i}" data-confirm="1">Remove host</button></div></div>`).join('')}
    <div class="acts"><button class="btn sm" type="button" data-act="addhost">Add a host</button></div>`; }
  const order = C.episodes.map((e,i)=>[e,i]).sort((a,b)=>String(b[0].date).localeCompare(String(a[0].date)));
  return `<h2>Episodes</h2><p class="lead">Newest first. Tap an episode to edit it. Numbers are assigned automatically by date.</p>
  ${order.map(x=>epCard(x[0],x[1])).join('')}<div class="acts"><button class="btn sm" type="button" data-act="addep">Add an episode</button></div>`;
}
function edHTML(){
  const tabs=[['show','Show'],['videos','Videos'],['about','About'],['topics','Topics'],['hosts','Hosts'],['episodes','Episodes'],['flowers','Flowers']];
  return `<div class="edtop"><div class="tabs">${tabs.map(t=>`<button class="chip ${t[0]===tab?'on':''}" type="button" data-act="tab" data-v="${t[0]}">${t[1]}</button>`).join('')}</div>
  <div class="tabs"><button class="chip" type="button" data-act="preview">Preview</button><button class="btn fill sm" type="button" data-act="publish">Publish</button></div></div><div class="edbody">${panel()}</div>`;
}
function redraw(){ const ed=document.getElementById('ed'); const s=ed.scrollTop; ed.innerHTML=edHTML(); ed.scrollTop=s; }
function paintEditor(){
  const ed = document.getElementById('ed'), ui = document.getElementById('ui'); if(!ed||!ui) return;
  const old = ui.querySelector('.toast');
  let h = '';
  if(canEdit && mode==='edit'){ ed.hidden=false; document.body.style.overflow='hidden'; redraw(); }
  else { ed.hidden=true; document.body.style.overflow=''; }
  if(canEdit && mode!=='edit'){
    h = dirty ? `<div class="bar"><div class="eyebrow">Previewing unpublished changes</div><button class="chip" type="button" data-act="edit">Keep editing</button><button class="btn fill sm" type="button" data-act="publish">Publish</button><button class="chip danger" type="button" data-act="discard" data-confirm="1">Discard changes</button></div>`
              : `<button class="btn fab sm" type="button" data-act="edit">Edit site</button>`;
  }
  ui.innerHTML = h; if(old) ui.appendChild(old);
}

function shrink(file,max,q,png){ return new Promise((res,rej)=>{ const url=URL.createObjectURL(file), img=new Image();
  img.onload=()=>{ let w=img.naturalWidth,h=img.naturalHeight; const s=Math.min(1,max/Math.max(w,h)); w=Math.max(1,Math.round(w*s)); h=Math.max(1,Math.round(h*s));
    const c=document.createElement('canvas'); c.width=w; c.height=h; const x=c.getContext('2d'); if(!png){ x.fillStyle='#11100f'; x.fillRect(0,0,w,h); } x.drawImage(img,0,0,w,h); URL.revokeObjectURL(url); res(png?c.toDataURL('image/png'):c.toDataURL('image/jpeg',q)); };
  img.onerror=()=>{ URL.revokeObjectURL(url); rej(new Error('That file could not be read as an image.')); }; img.src=url; }); }
function readData(file){ return new Promise((res,rej)=>{ const r=new FileReader(); r.onload=()=>res(r.result); r.onerror=()=>rej(new Error('That file could not be read.')); r.readAsDataURL(file); }); }

function bindEditor(){
  const ed = document.getElementById('ed'), ui = document.getElementById('ui');
  ed.addEventListener('toggle',ev=>{ if(ev.target.tagName==='DETAILS'&&ev.target.open) openEp=ev.target.dataset.id; },true);
  ed.addEventListener('input',e=>{ const t=e.target, p=t.dataset.p; if(!p||t.type==='file'||t.type==='checkbox') return;
    let v=t.value; if(t.dataset.k==='list') v=v.split(',').map(s=>s.trim()).filter(Boolean); setPath(p,v); touch(); });
  ed.addEventListener('change',async e=>{ const t=e.target;
    if(t.dataset.k==='tname'){ const old=t.dataset.old, nu=t.value.trim(); if(!nu||nu===old){ t.value=old; return; }
      if(C.topics.some(x=>x.name===nu)){ toast('You already have a topic with that name.'); t.value=old; return; }
      C.topics.forEach(x=>{ if(x.name===old) x.name=nu; }); C.episodes.forEach(ep=>{ ep.topics=(ep.topics||[]).map(x=>x===old?nu:x); }); t.dataset.old=nu; touch(); return; }
    if(t.dataset.k==='flon'){ C.flowers.on=t.checked; touch(); return; }
    if(t.dataset.k==='flpg'){ C.flowers.pages[t.dataset.pg]=t.checked; touch(); return; }
    if(t.dataset.k==='annon'){ C.announcement.on=t.checked; touch(); return; }
    if(t.dataset.k==='topicchk'){ const ep=C.episodes[+t.dataset.ep], n=t.dataset.name; ep.topics=(ep.topics||[]).filter(x=>x!==n); if(t.checked) ep.topics.push(n); touch(); return; }
    if(t.type==='file'&&t.files&&t.files[0]){ const f=t.files[0], path=t.dataset.up;
      try{
        if(t.dataset.kind==='image'){ toast('Processing image…'); setPath(path, path==='flowers.image' ? await shrink(f,640,.9,true) : await shrink(f, /photo$/.test(path)?800:1200, .82)); }
        else { if(f.size>8*1048576){ toast('That audio file is '+(f.size/1048576).toFixed(1)+' MB. Upload limit is 8 MB, so paste a link to it instead.'); t.value=''; return; } toast('Reading audio…'); setPath(path, await readData(f)); }
        if(pageMB()>14){ toast('The page is getting too large ('+pageMB().toFixed(1)+' MB of 16 MB). Remove some images or audio.'); }
        else toast('Added');
        touch(); redraw();
      }catch(err){ toast(err.message||'Upload failed.'); }
    } });
}
const armed = new WeakSet();
document.addEventListener('click',e=>{
  const t=e.target.closest('[data-act]'); if(!t) return; const act=t.dataset.act, i=+t.dataset.i;
  if(t.dataset.confirm && !armed.has(t)){ armed.add(t); const o=t.textContent; t.textContent='Tap again to confirm'; setTimeout(()=>{ armed.delete(t); t.textContent=o; },3500); return; }
  if(act==='tab'){ tab=t.dataset.v; redraw(); document.getElementById('ed').scrollTop=0; }
  else if(act==='edit'){ mode='edit'; paintEditor(); }
  else if(act==='preview'){ mode='site'; renderAll(); }
  else if(act==='discard'){ C=JSON.parse(JSON.stringify(DATA)); dirty=false; clearDraft(); mode='site'; renderAll(); toast('Changes discarded'); }
  else if(act==='publish'){ publish(); }
  else if(act==='clearfield'){ setPath(t.dataset.p,''); touch(); redraw(); }
  else if(act==='addtopic'){ C.topics.push({name:'New topic',desc:''}); touch(); redraw(); }
  else if(act==='deltopic'){ const n=C.topics[i].name; C.topics.splice(i,1); C.episodes.forEach(ep=>{ ep.topics=(ep.topics||[]).filter(x=>x!==n); }); touch(); redraw(); }
  else if(act==='addhost'){ C.hosts.push({name:'New host',role:'Host',bio:'',photo:''}); touch(); redraw(); }
  else if(act==='delhost'){ C.hosts.splice(i,1); touch(); redraw(); }
  else if(act==='hostup'&&i>0){ const h=C.hosts.splice(i,1)[0]; C.hosts.splice(i-1,0,h); touch(); redraw(); }
  else if(act==='hostdown'&&i<C.hosts.length-1){ const h=C.hosts.splice(i,1)[0]; C.hosts.splice(i+1,0,h); touch(); redraw(); }
  else if(act==='addep'){ const id='e'+Date.now().toString(36); C.episodes.push({id:id,title:'New episode',full:'',date:today(),desc:'',people:[],topics:[],listen:'',watch:'',audio:'',artwork:'',transcript:''}); openEp=id; touch(); redraw(); }
  else if(act==='addvid'){ const id='v'+Date.now().toString(36); C.wwfio.videos.push({id:id,title:'New video',date:today(),desc:'',url:'',thumb:''}); openEp=id; touch(); redraw(); }
  else if(act==='delvid'){ C.wwfio.videos.splice(i,1); touch(); redraw(); }
  else if(act==='delep'){ C.episodes.splice(i,1); touch(); redraw(); }
});

function buildDoc(){
  const reset = Array.prototype.map.call(document.head.querySelectorAll('style'),s=>s).filter(s=>s.id!=='design')[0];
  const json = JSON.stringify(C).replace(/</g,'\\u003c');
  const title = ((C.show.title||'Podcast')+' — A student podcast').replace(/&/g,'&amp;').replace(/</g,'&lt;');
  const links = Array.prototype.map.call(document.querySelectorAll('link[data-keep]'),l=>l.outerHTML).join('');
  return '<!doctype html><html><head><meta charset=utf8><meta name=viewport content="width=device-width,initial-scale=1,viewport-fit=cover"><style>'+(reset?reset.textContent:'')+'</style></head><body>'
    +'<title>'+title+'</title>'+links
    +'<style id="design">'+document.getElementById('design').textContent+'</style>'
    +'<div id="root"></div>'
    +'<script type="application/json" id="content">'+json+'<\/script>'
    +'<script id="app">'+document.getElementById('app').textContent+'<\/script>'
    +'</body></html>';
}
function msgFor(err){
  const c = err && err.code;
  if(c==='conflict') return 'Someone published a newer version first. Your edits are kept as a draft. Reload this page, then publish again.';
  if(c==='not_writer'||c==='not_granted') return 'Only the site owner can publish. Open the site from your own account.';
  return (err&&err.message)||'Publishing failed. Your edits are kept as a draft.';
}
async function publish(){
  if(busy) return; busy=true;
  try{
    const art = (window.claude && window.claude.use) ? await window.claude.use('artifact') : null;
    if(!art){ toast('Publishing is not available in this view. Open the published site and try again.'); busy=false; return; }
    const html = buildDoc(), mb = new Blob([html]).size/1048576;
    if(mb>15.5){ toast('The page is '+mb.toFixed(1)+' MB and the limit is 16 MB. Remove some images or audio.'); busy=false; return; }
    toast('Publishing…'); clearDraft();
    await art.publish(html);
    dirty=false; toast('Published'); busy=false;
  }catch(err){ saveDraft(); toast(msgFor(err)); busy=false; }
}

/* ---------------- start ---------------- */
if(location.hash==='#/edit' && !HOSTED){ canEdit=true; mode='edit'; try{ history.replaceState(null,'','#/'); }catch(e){} }
renderAll();
window.addEventListener('hashchange',route);
loadFeed();
(async function(){
  try{
    const u = (window.claude && window.claude.use) ? await window.claude.use('user') : null;
    if(u){ const ok = (u.canEdit && await u.canEdit()) || (u.isOwner && await u.isOwner()); if(ok) canEdit = true; }
  }catch(e){}
  if(canEdit){
    try{ const d = localStorage.getItem('akip-draft'); if(d && d!==JSON.stringify(DATA)){ C=fix(JSON.parse(d)); dirty=true; toast('Restored your unpublished edits'); } }catch(e){}
    renderAll();
  }
})();
})();
