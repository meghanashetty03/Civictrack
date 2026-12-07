const paths={grid:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',map:'m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3z M9 3v15 M15 6v15',trophy:'M8 3h8v6a4 4 0 0 1-8 0z M8 5H4v2a4 4 0 0 0 4 4 M16 5h4v2a4 4 0 0 1-4 4 M12 13v6 M8 21h8 M9 19h6',file:'M14 3H5v18h14V8z M14 3v5h5 M8 12h8 M8 16h5',check:'m5 12 4 4L19 6',shield:'m12 3 8 4v6c0 5-8 9-8 9s-8-4-8-9V7z M8 12l3 3 5-6',info:'M12 11v6 M12 7h.01 M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',pin:'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0 M15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0',search:'M16 16l5 5 M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',plus:'M12 5v14 M5 12h14',arrow:'M4 12h16 M14 6l6 6-6 6',chevron:'m9 5 7 7-7 7',down:'m7 9 5 5 5-5',close:'m6 6 12 12 M6 18 18 6',clock:'M12 7v5l3 2 M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',road:'m5 3-3 18 M19 3l3 18 M12 3v4 M12 10v4 M12 17v4',lamp:'M12 3v18 M7 21h10 M5 9h14l-3-6H8z',waste:'M4 7h16 M9 7V4h6v3 M6 7l1 14h10l1-14 M10 11v6 M14 11v6',water:'M12 3s7 8 7 12a7 7 0 1 1-14 0c0-4 7-12 7-12 M8 16c0 2 2 3 4 3',park:'m12 3-6 7h3l-5 6h7v5h2v-5h7l-5-6h3z',users:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M17 4a4 4 0 0 1 0 8 M22 21v-2a4 4 0 0 0-3-4',chart:'M4 3v18h17 M8 16l4-6 4 3 5-8',refresh:'M20 7V3l-3 3 M20 7a9 9 0 1 0 1 9',camera:'M8 5l2-2h4l2 2h5v15H3V5z M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0',locate:'M12 2v4 M12 18v4 M2 12h4 M18 12h4 M18 12a6 6 0 1 1-12 0 6 6 0 0 1 12 0'};
const icon=(name)=>`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]||paths.file}"/></svg>`;
const $=(s,root=document)=>root.querySelector(s),$$=(s,root=document)=>[...root.querySelectorAll(s)];
const esc=(s)=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const statusClass=s=>s.toLowerCase().replaceAll(' ','');
const chip=s=>`<span class="status ${statusClass(s)}">${esc(s)}</span>`;
const wardTitle=w=>`Ward ${w.ward_no??w.id} · ${w.name}`;
const categoryIcon=c=>['road','lamp','waste','water','park'][state.categories.indexOf(c)]||'file';
const fmt=iso=>new Date(iso).toLocaleDateString('en-IN',{day:'numeric',month:'short',timeZone:'Asia/Kolkata'});
const fullDate=iso=>new Date(iso).toLocaleString('en-IN',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Kolkata'});
let state=null,wardGeoJSON=null,view='welcome',statusFilter='All issues',categoryFilter='',wardFilter='',query='',page=1,selectedWard=null,mapZoom=1,auditData=null,lastFocus=null,activeModal=null,toastTimer;
const views=[['overview','grid','Overview'],['map','map','City map'],['leaderboard','trophy','Ward leaderboard'],['complaints','file','All complaints'],['verify','shield','Verify a fix']];

async function request(path,body){
  const res=await fetch('/api/'+path,body===undefined?{}:{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  const data=await res.json();
  if(!res.ok)throw new Error(data.error||'Request failed.');
  return data;
}

async function load(){
  state=await request('state');
  try{const res=await fetch('/mangaluru-5-wards.geojson');wardGeoJSON=res.ok?await res.json():null;}catch{wardGeoJSON=null;}
}

function toast(message){clearTimeout(toastTimer);const node=$('#toast');node.textContent=message;node.style.display='block';toastTimer=setTimeout(()=>node.style.display='none',4500);}
function pending(){return state.complaints.filter(c=>c.status==='Awaiting verification');}
function myPending(){
  if(!state.actor||state.actor.role!=='citizen')return [];
  return state.complaints.filter(c=>c.status==='Awaiting verification'&&String(c.reporter)===String(state.actor.id));
}
function rank(){return [...state.wards].sort((a,b)=>b.score-a.score||a.id-b.id);}
function delta(w){const old=state.snapshots.at(-8)?.scores.find(x=>x.ward===w.id)?.score??w.score;return w.score-old;}
function navButton(v,mobile=false){const officer=state.actor?.role==='admin'||state.actor?.role==='staff',label=v[0]==='complaints'&&officer?'My ward complaints':v[2];return `<button data-view="${v[0]}" class="${view===v[0]?'active':''}" ${view===v[0]?'aria-current="page"':''} title="${label}">${icon(v[1])}<span>${mobile?v[0]==='leaderboard'?'Wards':v[0]==='complaints'?'Reports':label:label}</span>${!mobile&&v[0]==='verify'?`<span class="badge">${myPending().length}</span>`:''}</button>`;}

function shell(){
  if(view==='welcome')return welcomeShell();
  if(view==='map'||view==='leaderboard'){
    $('#app').innerHTML=`<main class="focused-content" id="content">${content()}</main>`;
    bindContent();
    return;
  }
  const actor=state.actor;
  $('#app').innerHTML=`
    <aside class="sidebar">
      <div class="brand"><img src="/favicon.svg" alt=""><span>CivicTrack<span style="color:#88a36d">.</span></span></div>
      <div class="tagline">Better cities. Together.</div>
      <div class="navlabel">YOUR CITY AT A GLANCE</div>
      <nav class="nav" aria-label="Main navigation">${views.map(v=>navButton(v)).join('')}</nav>
      <nav class="nav" aria-label="More">
        <button data-view="staff" class="${view==='staff'?'active':''}" title="Ward officer demo">${icon('users')}<span>Ward officer workspace</span></button>
      </nav>
      <div class="sidebar-bottom">
        <div class="city-card">
          ${icon('park')}<strong>A small act. A better city.</strong>
          <p>Spotted something that needs fixing? Your neighborhood is counting on you.</p>
          ${view==='overview'?'<button class="tiny-link" data-action="report">Report an issue &nbsp; ↗</button>':''}
        </div>
        <div class="side-footer"><span class="dot"></span> Made for the people.</div>
      </div>
    </aside>
    <div class="workspace">
      <header class="topbar">
        <div class="location">
          <img class="mobile-brand" src="/favicon.svg" alt="CivicTrack">
          ${icon('pin')}<strong>Mangaluru</strong><span class="separator"></span>
          <span style="color:#8c9782">Your city, in the open</span>
          <span class="demo-pill">${state.supabase?'SUPABASE POSTGRESQL':'DEMO MODE'}</span>
        </div>
        <div class="topright">
          <form class="top-search" id="global-search">${icon('search')}<input aria-label="Search complaints" placeholder="Search your city…" value="${esc(query)}"></form>
          <button class="identity" data-action="identity">
            ${actor ? `<span>${esc(actor.name)}</span><span class="user-badge">${actor.role==='admin'||actor.role==='staff'?'Officer':'Citizen'}</span><span class="avatar">${actor.initials||'U'}</span>` : `<span>Sign in / Register</span><span class="avatar">G</span>`}
            ${icon('down')}
          </button>
        </div>
      </header>
      <main class="main" id="content">${content()}</main>
    </div>
    <nav class="mobile-nav" aria-label="Mobile navigation">${views.map(v=>navButton(v,true)).join('')}</nav>
  `;
  bindShell();
}

function welcomeBoundaryArt(){
  if(!wardGeoJSON)return '';
  const features=state.wards.map(w=>wardGeoJSON.features.find(f=>Number(f.properties.wardcode)===Number(w.ward_no))).filter(Boolean);
  const rings=features.flatMap(f=>wardRings(f.geometry));
  const points=rings.flat();
  if(!points.length)return '';
  const rad=Math.PI/180,project=([lon,lat])=>[lon*rad,Math.log(Math.tan(Math.PI/4+lat*rad/2))];
  const projected=points.map(project),minX=Math.min(...projected.map(p=>p[0])),maxX=Math.max(...projected.map(p=>p[0])),minY=Math.min(...projected.map(p=>p[1])),maxY=Math.max(...projected.map(p=>p[1]));
  const scale=Math.min(510/(maxX-minX),430/(maxY-minY)),offsetX=(600-(maxX-minX)*scale)/2,offsetY=(500-(maxY-minY)*scale)/2;
  const xy=point=>{const [x,y]=project(point);return [offsetX+(x-minX)*scale,500-offsetY-(y-minY)*scale];};
  const paths=rings.map(ring=>ring.map((point,i)=>{const [x,y]=xy(point);return `${i?'L':'M'}${x.toFixed(2)} ${y.toFixed(2)}`;}).join(' ')+' Z').join(' ');
  return `<svg class="welcome-map-art" viewBox="0 0 600 500" aria-hidden="true"><path class="welcome-map-shape" d="${paths}" fill-rule="evenodd"/></svg>`;
}

function welcomeShell(){
  const actor=state.actor;
  $('#app').innerHTML=`<div class="welcome-screen">
    <header class="welcome-header"><div class="welcome-location">${icon('pin')} Mangaluru, Karnataka</div><button class="welcome-signin" id="welcome-signin">${actor?esc(actor.name):'Sign in'} <span>↗</span></button></header>
    <main class="welcome-main">${welcomeBoundaryArt()}<div class="welcome-copy">
      <p class="welcome-eyebrow"><span></span> CIVIC COMPLAINTS · PUBLIC ACCOUNTABILITY</p>
      <h1>CivicTrack<span>.</span></h1>
      <p class="welcome-tagline">Your city. Your voice. Real fixes.</p>
      <p class="welcome-description">Explore local issues, follow repairs from report to resolution, and see how Mangaluru’s wards are doing.</p>
      <div class="welcome-actions"><button class="btn primary welcome-primary" id="welcome-explore">Explore Mangaluru ${icon('arrow')}</button><button class="btn welcome-secondary" id="welcome-leaderboard">View ward leaderboard ${icon('trophy')}</button></div>
      <p class="welcome-public">${icon('shield')} The map, reports and ward scores are open to everyone.</p>
    </div></main>
  </div>`;
  $('#welcome-signin').onclick=()=>authModal();
  $('#welcome-explore').onclick=()=>navigate('map');
  $('#welcome-leaderboard').onclick=()=>navigate('leaderboard');
}

function head(title,subtitle,eyebrow='THE CIVICTRACK DASHBOARD',showReport=false,showWelcomeBack=false){return `<div class="page-head"><div>${showWelcomeBack?'<button class="btn welcome-back" data-action="welcome" aria-label="Back to welcome"><span aria-hidden="true">←</span> Welcome</button>':''}<p class="eyebrow">${eyebrow}</p><h1>${title}</h1><p class="sub">${subtitle}</p></div>${showReport?`<button class="btn primary" data-action="report">${icon('plus')} Report an issue</button>`:''}</div>`;}
function footer(){return `<footer class="footer"><span>${icon('shield')} Citizen-verified fixes. Transparent by design.</span><span>Mangaluru · Supabase PostgreSQL · Scores updated ${fullDate(state.lastScoreAt)} IST</span></footer>`;}
function stats(){
  const all=state.complaints,total=all.length,closed=all.filter(c=>c.status==='Closed').length,avg=state.wards.length?Math.round(state.wards.reduce((n,w)=>n+w.score,0)/state.wards.length):0,officer=state.actor?.role==='admin'||state.actor?.role==='staff';
  return `<section class="stats" aria-label="City statistics"><div class="stat"><div class="stat-top">Issues reported ${icon('file')}</div><div class="stat-number">${total.toLocaleString()}</div><div class="stat-foot"><b>${officer?'In your ward':`Across ${state.wards.length} wards`}</b><span>submitted reports only</span></div></div><div class="stat"><div class="stat-top">Citizen-verified fixes ${icon('shield')}</div><div class="stat-number">${closed}</div><div class="stat-foot"><b>${total>0?Math.round(closed/total*100):0}% verified closed</b></div></div><div class="stat"><div class="stat-top">Awaiting your verification ${icon('clock')}</div><div class="stat-number">${myPending().length}</div><div class="stat-foot"><b>Be the final check</b><span>only reporters can verify</span></div></div><div class="stat highlight"><div class="stat-top">City accountability score ${icon('chart')}</div><div class="stat-number">${avg}<small> / 100</small></div><div class="stat-foot"><b>All five wards</b><span>public citywide comparison</span></div></div></section>`;
}

function wardRings(geometry){return geometry.type==='Polygon'?geometry.coordinates:geometry.coordinates.flat();}
function cityMap(){
  if(!wardGeoJSON)return `<div class="map-wrap"><p class="notice">The Mangaluru ward boundary file could not be loaded.</p></div>`;
  const points=wardGeoJSON.features.flatMap(f=>wardRings(f.geometry).flat());
  const rad=Math.PI/180,mercator=([lon,lat])=>[lon*rad,Math.log(Math.tan(Math.PI/4+lat*rad/2))];
  const projected=points.map(mercator),minX=Math.min(...projected.map(p=>p[0])),maxX=Math.max(...projected.map(p=>p[0])),minY=Math.min(...projected.map(p=>p[1])),maxY=Math.max(...projected.map(p=>p[1]));
  const scale=Math.min(520/(maxX-minX),320/(maxY-minY)),offsetX=(600-(maxX-minX)*scale)/2,offsetY=(370-(maxY-minY)*scale)/2;
  const xy=point=>{const [x,y]=mercator(point);return [offsetX+(x-minX)*scale,370-offsetY-(y-minY)*scale];};
  const paths=state.wards.map(w=>{
    const f=wardGeoJSON.features.find(x=>Number(x.properties.wardcode)===Number(w.ward_no));
    if(!f)return '';
    const d=wardRings(f.geometry).map(ring=>ring.map((p,i)=>{const [x,y]=xy(p);return `${i?'L':'M'}${x.toFixed(2)} ${y.toFixed(2)}`;}).join(' ')+' Z').join(' ');
    const xs=wardRings(f.geometry)[0].map(p=>xy(p)[0]),ys=wardRings(f.geometry)[0].map(p=>xy(p)[1]);
    const cx=(Math.min(...xs)+Math.max(...xs))/2,cy=(Math.min(...ys)+Math.max(...ys))/2;
    return `<path class="ward ${selectedWard===w.id?'selected':''}" fill="${w.score>=75?'#639983':w.score>=60?'#8eaf91':w.score>=50?'#b2bf98':'#d0ba90'}" d="${d}" tabindex="0" role="button" aria-label="${esc(wardTitle(w))}, score ${w.score} out of 100" data-ward="${w.id}"/><text class="map-number" x="${cx}" y="${cy}" text-anchor="middle" pointer-events="none">${w.ward_no}</text>`;
  }).join('');
  return `<div class="map-wrap"><svg class="city-map" viewBox="0 0 600 370" role="img" aria-label="Map of the five selected Mangaluru wards using supplied ward boundaries."><rect width="600" height="370" fill="#f5f6ee"/><g transform="translate(${300*(1-mapZoom)} ${185*(1-mapZoom)}) scale(${mapZoom})">${paths}</g><text x="570" y="30" text-anchor="middle" class="map-small">N ↑</text></svg><div class="map-caption">${icon('pin')} Supplied Mangaluru boundaries · Select a ward to explore</div><div class="map-controls"><button data-action="zoom-in" aria-label="Zoom in">+</button><button data-action="zoom-out" aria-label="Zoom out">−</button></div></div>`;
}

function mapPanel(){return `<section class="panel"><div class="panel-head"><div><h2>Mangaluru wards, ward by ward</h2><p>Official outlines from the supplied ward boundary file.</p></div><select class="small-select" id="map-ward" aria-label="Select ward"><option value="">All wards</option>${state.wards.map(w=>`<option value="${w.id}" ${selectedWard===w.id?'selected':''}>${esc(wardTitle(w))}</option>`).join('')}</select></div>${cityMap()}<div class="map-ward-key">${state.wards.map(w=>`<button class="map-ward-key-row ${selectedWard===w.id?'selected':''}" data-ward="${w.id}"><span class="ward-icon">${w.ward_no}</span><span>${esc(w.name)}</span><strong>${w.score}/100</strong></button>`).join('')}</div>${selectedWard?(()=>{const w=state.wards.find(w=>w.id===selectedWard);return `<div class="selected-ward"><div><strong>${esc(wardTitle(w))}</strong> · ${w.score}/100 · ${w.closed} verified fixes</div><button class="tiny-link" data-action="ward-detail" data-id="${w.id}">Explore ward ↗</button></div>`;})():''}<div class="map-footer"><div class="legend">Accountability score <span class="legend-bar"></span> 0 — 100</div><div class="live-dot"><span class="dot"></span> Updated nightly</div></div></section>`;}
function wardRow(w,i){const d=delta(w);return `<button class="ward-row" data-action="ward-detail" data-id="${w.id}"><span class="rank">${String(i+1).padStart(2,'0')}</span><span class="ward-icon">${w.ward_no}</span><span class="ward-name">${wardTitle(w)}<small>${w.closed} citizen-verified fixes</small></span><span class="score">${w.score}<small> /100</small></span><span class="trend">${d>=0?'↗':'↘'} ${Math.abs(d)}</span></button>`;}
function topWards(){return `<section class="panel"><div class="panel-head"><div><h2>Wards leading the way</h2><p>Scores use submitted reports only.</p></div>${icon('trophy')}</div><div class="ward-list">${rank().slice(0,5).map(wardRow).join('')}</div><div class="panel-bottom"><button data-view="leaderboard">Explore the full leaderboard ${icon('arrow')}</button></div></section>`;}

function filtered(){
  return state.complaints.filter(c=>(statusFilter==='All issues'||c.status===statusFilter)&&(!categoryFilter||c.category===categoryFilter)&&(!wardFilter||c.ward===+wardFilter)&&(!query||[c.title,c.id,c.description,state.wards.find(w=>w.id===c.ward)?.name].join(' ').toLowerCase().includes(query.toLowerCase()))).sort((a,b)=>+new Date(b.createdAt)-+new Date(a.createdAt));
}

function table(list,limit=6){
  const rows=list.slice((page-1)*limit,page*limit);
  return `<div class="table-scroll"><table><thead><tr><th>ISSUE</th><th>WARD</th><th>STATUS</th><th>REPORTED</th><th aria-label="Open"></th></tr></thead><tbody>${rows.length?rows.map(c=>`<tr><td class="issue"><button data-action="detail" data-id="${c.id}"><span class="issue-icon">${icon(categoryIcon(c.category))}</span><span>${esc(c.title)}<small>${c.id} &nbsp;·&nbsp; ${esc(c.category)}</small></span></button></td><td>${esc(wardTitle(state.wards.find(w=>w.id===c.ward)||{id:c.ward}))}</td><td>${chip(c.status)}</td><td>${fmt(c.createdAt)}</td><td><button class="arrow-button" data-action="detail" data-id="${c.id}" aria-label="View ${esc(c.title)}">${icon('chevron')}</button></td></tr>`).join(''):`<tr><td colspan="5" class="empty">No issues match these filters.</td></tr>`}</tbody></table></div>${list.length>limit?`<div class="pagination"><span>${(page-1)*limit+1}–${Math.min(page*limit,list.length)} of ${list.length} issues</span><div><button data-action="prev" ${page===1?'disabled':''}>Previous</button><button data-action="next" ${page*limit>=list.length?'disabled':''}>Next</button></div></div>`:''}`;
}

function issueTabs(){return `<div class="tabbar" role="tablist" aria-label="Complaint status">${['All issues','Reported','In progress','Awaiting verification','Closed'].map(s=>`<button role="tab" aria-selected="${statusFilter===s}" class="${statusFilter===s?'active':''}" data-filter="${s}">${s}<span class="count">${s==='All issues'?state.complaints.length:state.complaints.filter(c=>c.status===s).length}</span></button>`).join('')}</div>`;}
function recent(){return `<section class="panel"><div class="panel-head"><div class="section-head"><div><h2>The latest in your neighborhood</h2><p>Every issue has a story. Follow it through to a real fix.</p></div></div><button class="tiny-link" data-view="complaints">View all issues ↗</button></div>${issueTabs()}${table(filtered(),5)}</section>`;}
function filters(){const officer=state.actor?.role==='admin'||state.actor?.role==='staff',available=officer?state.wards.filter(w=>String(w.id)===String(state.actor.ward_id)):state.wards;return `<div class="filter-row"><input id="issue-query" aria-label="Search issues" placeholder="Search by issue, ID or ward…" value="${esc(query)}">${officer?'':`<select id="ward-filter" class="small-select" aria-label="Filter by ward"><option value="">All wards</option>${available.map(w=>`<option value="${w.id}" ${+wardFilter===w.id?'selected':''}>${esc(wardTitle(w))}</option>`).join('')}</select>`}<select id="category-filter" class="small-select" aria-label="Filter by category"><option value="">All categories</option>${state.categories.map(c=>`<option ${c===categoryFilter?'selected':''}>${c}</option>`).join('')}</select><button class="btn" data-action="clear">Reset</button></div>`;}

function spark(w){
  const list=state.snapshots.slice(-14).map(s=>s.scores.find(x=>x.ward===w.id)?.score??0);
  return `<svg class="sparkline" viewBox="0 0 90 30" aria-label="14-day score trend"><path d="${list.map((v,i)=>`${i?'L':'M'}${i*6.5} ${29-v*.27}`).join(' ')}" fill="none" stroke="#7d9c66" stroke-width="1.5"/></svg>`;
}

function leaderboard(){
  return `${head('Good work deserves to be seen.','Compare wards. Follow the progress. Hold your city to a higher standard.','PUBLIC ACCOUNTABILITY',false,true)}<div class="notice">Scores reflect submitted complaints and citizen verification. Simulated sample records are excluded.</div><section class="panel"><div class="panel-head"><div><h2>Ward accountability leaderboard</h2><p>${state.wards.length} selected Mangaluru wards · Current scores from submitted reports · Nightly trend history</p></div><span class="pill">${fmt(state.lastScoreAt)}</span></div><div class="table-scroll"><table class="full-table"><thead><tr><th>RANK / WARD</th><th>ACCOUNTABILITY SCORE</th><th>VERIFIED FIXES</th><th>AVG. FIX TIME</th><th>7-DAY CHANGE</th><th>TREND</th></tr></thead><tbody>${rank().map((w,i)=>`<tr><td><button class="tiny-link" data-action="ward-detail" data-id="${w.id}"><span style="color:#9aa38e;margin-right:18px">${String(i+1).padStart(2,'0')}</span>${esc(wardTitle(w))}</button></td><td><span class="bar-bg"><span style="width:${w.score}%"></span></span><strong>${w.score}</strong><span style="color:#a0aa95"> /100</span></td><td>${w.closed} / ${w.total}</td><td>${w.avgDays===null?'—':w.avgDays+' days'}</td><td class="trend">${delta(w)>=0?'↗ +':'↘ '}${delta(w)}</td><td>${spark(w)}</td></tr>`).join('')}</tbody></table></div></section>`;
}

function illustration(c){return c.photo?`<img class="photo" src="${c.photo}" alt="Reported issue photo">`:`<div class="illustration">${icon(categoryIcon(c.category))}<span style="position:absolute;bottom:8px;left:10px;font-size:8px;letter-spacing:1px">SIMULATED ISSUE · NO REAL PHOTO</span></div>`;}

function verifyPage(){
  const myComplaints = myPending();
  const list = myComplaints.filter(c=>(!wardFilter||c.ward===+wardFilter)&&(!categoryFilter||c.category===categoryFilter)&&(!query||c.title.toLowerCase().includes(query.toLowerCase())));
  const noticeText = state.actor?.role === 'citizen'
    ? 'Only the citizen who originally reported a complaint may verify the fix. Your decision settles whether the issue is closed or reopened for more work.'
    : 'Only the citizen who originally reported a complaint may verify the fix. Sign in with the citizen account that reported the complaint to verify.';
  const emptyText = (!state.actor || state.actor.role !== 'citizen')
    ? 'No repairs awaiting your verification. Sign in as the citizen who reported the complaint to verify.'
    : (myComplaints.length === 0 ? 'You have no complaints awaiting verification.' : 'No repairs awaiting verification match these filters.');

  return `${head('A fix isn’t finished until you say so.','Confirm that repairs to your reported issues are complete. Your voice closes the loop.','CITIZEN VERIFICATION')}<div class="notice">${noticeText}</div>${filters()}<div class="grid-cards">${list.map(c=>`<article class="complaint-card">${illustration(c)}<div class="card-body">${chip(c.status)}<h3>${esc(c.title)}</h3><p>${esc(c.fixNote)}</p><div class="card-meta">${icon('pin')} ${state.wards.find(w=>w.id===c.ward)?.name||'Ward '+c.ward} &nbsp;·&nbsp; Reported by you</div><button class="btn soft" data-action="detail" data-id="${c.id}">${icon('shield')} Review this fix</button></div></article>`).join('')||`<div class="empty">${emptyText}</div>`}</div>${footer()}`;
}

function staffPage(){
  const isOfficer = state.actor?.role === 'admin' || state.actor?.role === 'staff';
  if(!isOfficer){
    return `${head('The ward officer’s workspace.','Move reports forward and submit completed repairs for citizen review.','MUNICIPAL WORKSPACE')}<section class="panel info-panel"><h2>Municipal Officer Access</h2><p>This workspace is restricted to ward administrators. Sign in with a ward officer account to update complaint repair statuses and trigger score recalculation.</p><button class="btn primary" data-action="identity">Sign in as a Ward Officer</button></section>${footer()}`;
  }
  const assignedWard = state.wards.find(w=>String(w.id)===String(state.actor.ward_id));
  const assignedIssues = filtered().filter(c=>String(c.ward)===String(state.actor.ward_id));
  return `${head('Let’s get your city moving.','Review incoming issues and submit repairs. Citizens make the final call.','WARD OFFICER WORKSPACE')}<div class="notice">Logged in as <strong>${esc(state.actor.name)}</strong> (${esc(state.actor.email)}). Assigned ward: <strong>${esc(assignedWard?.name||'Not assigned')}</strong>. You can update issues in your assigned ward.</div><div class="filter-row"><button class="btn" data-action="refresh">${icon('refresh')} Refresh queue</button><button class="btn soft" data-action="recalculate">${icon('chart')} Recalculate ward scores</button><span class="refresh-time">Last calculated: ${fullDate(state.lastScoreAt)} IST</span></div>${filters()}<section class="panel">${issueTabs()}${table(assignedIssues,10)}</section>${footer()}`;
}

function content(){
  if(view==='overview')return `${head('A better city starts with us.','Report an issue. Verify a fix. See the difference your ward is making.','THE CIVICTRACK DASHBOARD',true)} ${stats()}<div class="dashboard-grid">${mapPanel()}${topWards()}</div>${recent()}${footer()}`;
  if(view==='map')return `${head('Every ward has a story.','Explore Mangaluru’s five selected ward boundaries and accountability scores.','THE PUBLIC CITY MAP',false,true)}<div class="map-page-grid">${mapPanel()}</div>`;
  if(view==='leaderboard')return leaderboard();
  if(view==='complaints'){const officer=state.actor?.role==='admin'||state.actor?.role==='staff';return `${head(officer?'Your ward’s complaints':'All complaints',officer?'Reports assigned to your ward.':'Browse reports from all five Mangaluru wards.','THE PUBLIC COMPLAINT REGISTER')}${filters()}<section class="panel">${issueTabs()}${table(filtered(),10)}</section>${footer()}`;}
  if(view==='verify')return verifyPage();
  if(view==='staff')return staffPage();
  return `${head('Page not found','Choose a page from the navigation.')}`;
}

function renderContent(){
  const focused=document.activeElement?.id,position=document.activeElement?.selectionStart;
  $('#content').innerHTML=content();
  bindContent();
  if(focused&&$('#'+focused)){
    const el=$('#'+focused);
    el.focus();
    if(el.setSelectionRange&&typeof position==='number')el.setSelectionRange(position,position);
  }
}

function navigate(next){view=next;page=1;statusFilter='All issues';query='';wardFilter='';categoryFilter='';shell();window.scrollTo({top:0,behavior:'instant'});}

function bindShell(){
  bindContent();
  $$('[data-view]').forEach(b=>b.onclick=()=>navigate(b.dataset.view));
  $$('[data-action="identity"]').forEach(b=>b.onclick=()=>authModal());
  $('#global-search').onsubmit=e=>{e.preventDefault();query=$('input',e.target).value;view='complaints';page=1;shell();};
}

function bindContent(){
  const main=$('#content');
  $$('[data-view]',main).forEach(b=>b.onclick=()=>navigate(b.dataset.view));
  $$('[data-action]',main).forEach(b=>b.onclick=()=>perform(b.dataset.action,b.dataset.id));
  $$('[data-filter]',main).forEach(b=>b.onclick=()=>{statusFilter=b.dataset.filter;page=1;renderContent();});
  $$('[data-ward]',main).forEach(b=>{
    const fn=()=>{selectedWard=+b.dataset.ward;renderContent();};
    b.onclick=fn;
    b.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();fn();}};
  });
  const sel=$('#map-ward');if(sel)sel.onchange=()=>{selectedWard=+sel.value||null;renderContent();};
  const q=$('#issue-query');if(q)q.oninput=()=>{query=q.value;page=1;renderContent();};
  const w=$('#ward-filter');if(w)w.onchange=()=>{wardFilter=w.value;page=1;renderContent();};
  const cat=$('#category-filter');if(cat)cat.onchange=()=>{categoryFilter=cat.value;page=1;renderContent();};
  $$('.sidebar [data-action="report"]').forEach(b=>b.onclick=reportModal);
}

async function perform(action,id){
  try{
    if(action==='report')return reportModal();
    if(action==='welcome'){navigate('welcome');return;}
    if(action==='identity')return authModal();
    if(action==='detail')return detailModal(id);
    if(action==='ward-detail')return wardModal(+id);
    if(action==='zoom-in'||action==='zoom-out'){mapZoom=Math.min(1.8,Math.max(1,mapZoom+(action==='zoom-in'?.2:-.2)));return renderContent();}
    if(action==='prev'||action==='next'){page+=action==='prev'?-1:1;return renderContent();}
    if(action==='clear'){query='';categoryFilter='';wardFilter='';statusFilter='All issues';page=1;return renderContent();}
    if(action==='refresh'){await load();shell();toast('Queue refreshed.');}
    if(action==='recalculate'){
      const res=await request('recalculate',{});
      await load();
      shell();
      toast('Today’s ward scores have been recalculated.');
    }
    if(action==='audit')return auditModal();
  }catch(e){toast(e.message);}
}

function modal(title,subtitle,body,wide=false){
  lastFocus=document.activeElement;
  $('#overlay').innerHTML=`<div class="modal-backdrop"><section class="modal ${wide?'wide':''}" role="dialog" aria-modal="true" aria-labelledby="modal-title"><div class="modal-head"><div><h2 id="modal-title">${title}</h2><p>${subtitle}</p></div><button class="close" id="modal-close" aria-label="Close dialog">${icon('close')}</button></div><div class="modal-body">${body}</div></section></div>`;
  activeModal=$('.modal');
  $('#modal-close').onclick=closeModal;
  $('.modal-backdrop').onclick=e=>{if(e.target===e.currentTarget)closeModal();};
  setTimeout(()=>{const el=$('input,select,button',activeModal);el?.focus();},20);
}

function closeModal(){$('#overlay').innerHTML='';activeModal=null;lastFocus?.isConnected&&lastFocus.focus();}

document.addEventListener('keydown',e=>{
  if(!activeModal)return;
  if(e.key==='Escape')closeModal();
  if(e.key==='Tab'){
    const nodes=$$('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href]',activeModal).filter(n=>n.offsetParent!==null);
    if(!nodes.length)return;
    const first=nodes[0],last=nodes.at(-1);
    if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}
    else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}
  }
});

function errorBox(message){
  let el=$('#form-error');
  if(!el){
    el=document.createElement('div');
    el.id='form-error';
    el.className='form-error';
    el.setAttribute('role','alert');
    $('.modal-body').prepend(el);
  }
  el.textContent=message;
  el.scrollIntoView({block:'nearest'});
}

/**
 * Authentication Modal (Citizen vs Admin paths)
 */
function authModal(initialView = 'choose'){
  const actor = state.actor;
  if(actor){
    // Already logged in: show account details & logout
    modal('Your Account', `${actor.name} · ${actor.role === 'admin' ? 'Ward Administrator' : 'Citizen'}`, `
      <div class="notice">
        <strong>Signed in as ${esc(actor.name)}</strong><br>
        Email: ${esc(actor.email || 'N/A')}<br>
        Role: <span class="user-badge">${actor.role}</span>
        ${actor.ward_id ? `<br>Assigned Ward: ${state.wards.find(w=>w.id===actor.ward_id)?.name || 'Ward '+actor.ward_id}` : ''}
      </div>
      <div class="modal-actions">
        <button class="btn danger" id="auth-logout">Sign Out</button>
      </div>
    `);
    $('#auth-logout').onclick=async()=>{
      try {
        await request('auth/logout', {});
        await load();
        closeModal();
        shell();
        toast('You have been signed out.');
      } catch(e) {
        errorBox(e.message);
      }
    };
    return;
  }

  function renderRoleChoice(){
    modal('Welcome to CivicTrack', 'Please select how you want to sign in.', `
      <div style="display:flex; flex-direction:column; gap:12px; margin-top:10px;">
        <button class="btn primary auth-role-choice" id="auth-choose-citizen" style="padding:15px; font-size:14px; justify-content:center;">Citizen</button>
        <button class="btn auth-role-choice" id="auth-choose-admin" style="padding:15px; font-size:14px; justify-content:center;">Ward Authority</button>
      </div>
    `);
    $('#auth-choose-citizen').onclick = () => renderCitizenPath('login');
    $('#auth-choose-admin').onclick = () => renderAdminPath();
  }

  function renderCitizenPath(tab = 'login'){
    modal('Citizen Sign In', 'Sign in to your account or register as a new citizen.', `
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:16px;">
        <button class="tiny-link" id="auth-back" type="button">← Back</button>
        <span class="user-badge">Citizen</span>
      </div>
      <div class="auth-tabs">
        <button class="auth-tab ${tab==='login'?'active':''}" id="tab-login">Sign In</button>
        <button class="auth-tab ${tab==='signup'?'active':''}" id="tab-signup">Create Account</button>
      </div>
      <div id="auth-form-container"></div>
    `);

    $('#auth-back').onclick = renderRoleChoice;

    function renderCitizenTab(currentTab){
      $('#tab-login').className = `auth-tab ${currentTab==='login'?'active':''}`;
      $('#tab-signup').className = `auth-tab ${currentTab==='signup'?'active':''}`;

      if(currentTab === 'login'){
        $('#auth-form-container').innerHTML = `
          <form id="login-form">
            <div class="field">
              <label for="login-email">Email address</label>
              <input type="email" id="login-email" required placeholder="you@example.com">
            </div>
            <div class="field">
              <label for="login-password">Password</label>
              <input type="password" id="login-password" required placeholder="••••••••">
            </div>
            <div class="modal-actions">
              <button class="btn primary" type="submit">Sign In</button>
            </div>
          </form>
        `;

        $('#login-form').onsubmit = async e => {
          e.preventDefault();
          const btn = $('[type="submit"]', e.target);
          btn.disabled = true;
          try {
            const res = await request('auth/login', {
              email: $('#login-email').value.trim(),
              password: $('#login-password').value
            });
            if(res.user?.role === 'admin' || res.user?.role === 'staff'){
              await request('auth/logout', {});
              throw new Error('This is an administrator account. Please sign in through the Admin path.');
            }
            await load();
            closeModal();
            if(view==='welcome')view='overview';
            shell();
            toast(`Welcome back, ${state.actor?.name || 'Citizen'}!`);
          } catch(err) {
            errorBox(err.message);
            btn.disabled = false;
          }
        };
      } else {
        $('#auth-form-container').innerHTML = `
          <form id="signup-form">
            <div class="notice">Public registration creates a verified Citizen account to report and verify issues.</div>
            <div class="field">
              <label for="signup-name">Full name</label>
              <input type="text" id="signup-name" required minlength="2" placeholder="e.g. Maya Rao">
            </div>
            <div class="field">
              <label for="signup-email">Email address</label>
              <input type="email" id="signup-email" required placeholder="you@example.com">
            </div>
            <div class="field">
              <label for="signup-password">Password</label>
              <input type="password" id="signup-password" required minlength="6" placeholder="At least 6 characters">
            </div>
            <div class="modal-actions">
              <button class="btn primary" type="submit">Create Account</button>
            </div>
          </form>
        `;

        $('#signup-form').onsubmit = async e => {
          e.preventDefault();
          const btn = $('[type="submit"]', e.target);
          btn.disabled = true;
          try {
            await request('auth/signup', {
              name: $('#signup-name').value.trim(),
              email: $('#signup-email').value.trim(),
              password: $('#signup-password').value
            });
            await load();
            closeModal();
            if(view==='welcome')view='overview';
            shell();
            toast(`Account created! Welcome to CivicTrack, ${state.actor?.name}.`);
          } catch(err) {
            errorBox(err.message);
            btn.disabled = false;
          }
        };
      }
    }

    $('#tab-login').onclick = () => renderCitizenTab('login');
    $('#tab-signup').onclick = () => renderCitizenTab('signup');
    renderCitizenTab(tab);
  }

  function renderAdminPath(){
    modal('Admin Sign In', 'Municipal staff and ward officer access.', `
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:16px;">
        <button class="tiny-link" id="auth-back" type="button">← Back</button>
        <span class="user-badge">Admin</span>
      </div>
      <form id="admin-login-form">
        <div class="field">
          <label for="admin-login-email">Username or email</label>
          <input type="text" id="admin-login-email" required placeholder="admin.ward1@navanagar.gov">
        </div>
        <div class="field">
          <label for="admin-login-password">Password</label>
          <input type="password" id="admin-login-password" required placeholder="••••••••">
        </div>
        <div class="modal-actions">
          <button class="btn primary" type="submit">Sign In</button>
        </div>
      </form>
    `);

    $('#auth-back').onclick = renderRoleChoice;

    $('#admin-login-form').onsubmit = async e => {
      e.preventDefault();
      const btn = $('[type="submit"]', e.target);
      btn.disabled = true;
      try {
        const res = await request('auth/login', {
          email: $('#admin-login-email').value.trim(),
          password: $('#admin-login-password').value
        });
        if(res.user?.role !== 'admin' && res.user?.role !== 'staff'){
          await request('auth/logout', {});
          throw new Error('This account does not have administrator privileges. Please sign in as a Citizen.');
        }
        await load();
        closeModal();
        view = 'staff';
        shell();
        toast(`Welcome back, ${state.actor?.name || 'Officer'}!`);
      } catch(err) {
        errorBox(err.message);
        btn.disabled = false;
      }
    };
  }

  if(initialView === 'admin') renderAdminPath();
  else if(initialView === 'citizen') renderCitizenPath('login');
  else renderRoleChoice();
}

function photoField(){
  return `<div class="field"><label for="photo">Photo evidence <span style="color:#97a289">· required</span></label><div class="photo-upload">${icon('camera')}<input id="photo" type="file" accept="image/jpeg,image/png,image/webp" required><small>JPG, PNG or WebP. The photo, category and description are sent to Groq for a relevance check before saving.</small><img id="photo-preview" class="photo-preview" alt="Photo preview" hidden><button class="btn soft" type="button" id="check-photo">Check photo relevance</button><p id="image-check-result" class="sub" role="status" aria-live="polite"></p></div></div>`;
}

function wardField(){
  return `<div class="field"><label for="report-ward">Ward responsible for this issue</label><select id="report-ward" required><option value="">Choose the ward where the issue is located</option>${state.wards.map(w=>`<option value="${w.id}">${esc(wardTitle(w))}</option>`).join('')}</select><small>You choose the ward. The location pin below is sent to its officer but never changes your ward selection.</small></div>`;
}

function issueLocationField(){
  return `<div class="field"><label>Exact issue location</label><button class="btn soft" type="button" id="use-issue-gps">${icon('locate')} Use my current location</button><small>This records the issue point only. It does not choose or change the ward.</small><div class="two-col"><div class="field"><label for="issue-lat">Latitude</label><input id="issue-lat" type="number" step="any" min="-90" max="90" required></div><div class="field"><label for="issue-lng">Longitude</label><input id="issue-lng" type="number" step="any" min="-180" max="180" required></div></div><label for="issue-location-note">Nearby landmark or location details</label><input id="issue-location-note" maxlength="300" placeholder="e.g. outside the bus stop on the north side"><p class="sub" id="issue-location-status" role="status">Enter coordinates or use your device location. You can edit the coordinates if reporting remotely.</p></div>`;
}

function bindIssueLocation(){
  const button=$('#use-issue-gps');
  if(!button)return;
  button.onclick=()=>{
    if(!navigator.geolocation){$('#issue-location-status').textContent='Location is unavailable in this browser. Enter the coordinates manually.';return;}
    button.disabled=true;$('#issue-location-status').textContent='Getting your device location…';
    navigator.geolocation.getCurrentPosition(p=>{
      $('#issue-lat').value=p.coords.latitude;$('#issue-lng').value=p.coords.longitude;
      $('#issue-location-status').textContent=`Location recorded (estimated accuracy ±${Math.round(p.coords.accuracy)} m). Check the point before submitting.`;button.disabled=false;
    },()=>{$('#issue-location-status').textContent='Location permission was denied or unavailable. Enter the issue coordinates manually.';button.disabled=false;},{enableHighAccuracy:true,timeout:15000,maximumAge:0});
  };
}

async function readPhoto(file){
  if(!file)throw new Error('Choose a photo before submitting.');
  if(!['image/jpeg','image/png','image/webp'].includes(file.type))throw new Error('Please use a JPG, PNG or WebP image.');
  if(file.size>15000000)throw new Error('Choose a photo smaller than 15 MB.');
  const url=URL.createObjectURL(file);
  try{
    const img=new Image();
    img.src=url;
    await img.decode();
    const scale=Math.min(1,1100/img.width,1100/img.height);
    const canvas=document.createElement('canvas');
    canvas.width=Math.round(img.width*scale);
    canvas.height=Math.round(img.height*scale);
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='#fff';
    ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(img,0,0,canvas.width,canvas.height);
    let photo=canvas.toDataURL('image/jpeg',.78);
    if(photo.length>940000)photo=canvas.toDataURL('image/jpeg',.45);
    if(photo.length>940000)throw new Error('Photo is too large after compression. Choose a smaller image.');
    return photo;
  }finally{URL.revokeObjectURL(url);}
}

function bindPhoto(){
  const input=$('#photo');
  input.onchange=async()=>{
    try{
      resetImageApproval();
      const image=await readPhoto(input.files[0]);
      $('#photo-preview').src=image;
      $('#photo-preview').hidden=false;
    }catch(e){input.value='';$('#photo-preview').hidden=true;errorBox(e.message);}
  };
  const description=$('#description'),category=$('#category');
  description?.addEventListener('input',resetImageApproval);
  category?.addEventListener('change',resetImageApproval);
  $('#check-photo').onclick=checkReportImage;
  const submit=$('#report-form [type="submit"]');
  if(submit)submit.disabled=true;
}

function resetImageApproval(){
  const form=$('#report-form');
  if(!form)return;
  form.dataset.imageApproval='';
  const submit=$('#report-form [type="submit"]');
  if(submit)submit.disabled=true;
  const result=$('#image-check-result');
  if(result)result.textContent='Update the photo, category or description, then run the check again.';
}

async function checkReportImage(){
  const button=$('#check-photo'),result=$('#image-check-result');
  if(!button||!result)return;
  if(!$('#report-form').reportValidity())return;
  button.disabled=true;
  result.textContent='Checking whether the photo matches the category and description…';
  try{
    const photo=await readPhoto($('#photo').files[0]);
    const verdict=await request('report/image-check',{category:$('#category').value,description:$('#description').value,photo});
    const submit=$('#report-form [type="submit"]');
    if(verdict.decision==='relevant'&&verdict.imageApproval){
      $('#report-form').dataset.imageApproval=verdict.imageApproval;
      result.textContent=`Photo appears relevant. ${verdict.reason} Please check the preview before submitting.`;
      submit.disabled=false;
    }else if(verdict.decision==='unrelated'){
      result.textContent=`This photo appears unrelated: ${verdict.reason} Choose another photo and check again.`;
      submit.disabled=true;
    }else{
      result.textContent=`The photo could not be checked confidently: ${verdict.reason} Try a clearer photo or contact staff for review.`;
      submit.disabled=true;
    }
  }catch(error){
    result.textContent=`Photo check failed: ${error.message} Retry the check before submitting.`;
    $('#report-form [type="submit"]').disabled=true;
  }finally{
    if(button.isConnected)button.disabled=false;
  }
}

function reportModal(){
  if(!state.actor){
    authModal('citizen');
    toast('Please sign in or register to report an issue.');
    return;
  }
  if(state.actor.role!=='citizen'){
    toast('Only citizen accounts can report new issues. Please sign in as a citizen.');
    return;
  }

  modal('Let’s make it better.','Tell us what needs attention. Your report will be visible to the community.',`
    <form id="report-form">
      <div class="field"><label for="title">What’s the issue?</label><input id="title" placeholder="e.g. Deep pothole near Kavoor bus stop" minlength="5" maxlength="100" required></div>
      <div class="field"><label for="category">Category</label><select id="category" required><option value="">Select a category</option>${state.categories.map(c=>`<option>${c}</option>`).join('')}</select></div>
      <div class="field"><label for="description">A little more detail</label><textarea id="description" placeholder="Describe the issue and a nearby landmark…" required minlength="15" maxlength="2000"></textarea></div>
      ${photoField()}
      ${wardField()}
      ${issueLocationField()}
      <div class="modal-actions">
        <button class="btn" type="button" id="cancel-report">Cancel</button>
        <button class="btn primary" type="submit">${icon('plus')} Submit report</button>
      </div>
    </form>
  `);
  bindPhoto();
  bindIssueLocation();
  $('#cancel-report').onclick=closeModal;
  $('#report-form').onsubmit=async e=>{
    e.preventDefault();
    const btn=$('[type="submit"]',e.target);
    btn.disabled=true;
    try{
      const data={
        title:$('#title').value,
        description:$('#description').value,
        category:$('#category').value,
        ward:+$('#report-ward').value,
        lat:+$('#issue-lat').value,
        lng:+$('#issue-lng').value,
        locationNote:$('#issue-location-note').value.trim(),
        photo:await readPhoto($('#photo').files[0]),
        imageApproval:e.target.dataset.imageApproval
      };
      const c=await request('report',data);
      await load();
      closeModal();
      view='complaints';
      query='';
      wardFilter='';
      categoryFilter='';
      statusFilter='All issues';
      page=1;
      shell();
      toast(`Report ${c.id} saved. Your ward officer can now review it.`);
    }catch(error){errorBox(error.message);btn.disabled=false;}
  };
}

async function detailModal(id){
  const c=state.complaints.find(c=>c.id===id);
  if(!c)return;
  modal('The story of this issue.',`${c.id} · ${esc(state.wards.find(w=>w.id===c.ward)?.name||'Ward '+c.ward)} · Reported ${fmt(c.createdAt)}`,`
    <div class="detail-grid">
      <div>
        ${chip(c.status)}
        <h3 class="detail-title">${esc(c.title)}</h3>
        <div class="detail-meta"><span>${esc(c.category)}</span><span>·</span><span>${c.simulated?'Simulated report':'Citizen report'}</span></div>
        <p class="detail-copy">${esc(c.description)}</p>
        ${illustration(c)}
        <div class="detail-meta">${icon('pin')} ${c.lat!=null&&c.lng!=null?`Issue point: <a href="https://www.google.com/maps?q=${encodeURIComponent(`${c.lat},${c.lng}`)}" target="_blank" rel="noopener">${Number(c.lat).toFixed(6)}, ${Number(c.lng).toFixed(6)} · Open map ↗</a>`:'No real issue coordinates for this simulated report'}</div>
        ${c.locationNote?`<p class="detail-copy"><strong>Location details:</strong> ${esc(c.locationNote)}</p>`:''}
        ${c.fixNote?`<div class="evidence"><h3>Repair evidence</h3><p class="detail-copy">${esc(c.fixNote)}</p>${c.fixPhoto?`<img class="photo" src="${c.fixPhoto}" alt="Repair evidence">`:'<p class="sub">Simulated repair · no real photo provided.</p>'}</div>`:''}
      </div>
      <div>
        <div class="timeline" id="detail-history"><h3>Status history</h3><p class="sub">Loading hash-chained log…</p></div>
        <div id="detail-actions" style="margin-top:20px">${detailActions(c)}</div>
      </div>
    </div>
  `,true);
  bindDetail(c);
  try{
    auditData=await request('audit');
    if(!activeModal||!$('#detail-history'))return;
    const events=auditData.events.filter(e=>e.complaint===c.id);
    $('#detail-history').innerHTML=`<h3>Status history <span class="pill">${auditData.valid?'Chain verified':'Integrity issue'}</span></h3>${events.map(e=>`<div class="timeline-entry"><strong>${esc(e.action)}</strong><small>${esc(e.actorName || state.people.find(p=>p.id===e.actor)?.name||e.actor)} · ${fullDate(e.at)}</small>${e.detail?`<small>${esc(e.detail)}</small>`:''}<div class="hash">${e.hash.slice(0,18)}…</div></div>`).join('')}`;
  }catch(e){if($('#detail-history'))$('#detail-history').innerHTML=`<p class="sub">History could not load. ${esc(e.message)}</p>`;}
}

function detailActions(c){
  if(c.status==='Closed')return `<div class="notice">${icon('shield')} Closed after the reporting citizen confirmed the fix.</div>`;
  const isOfficer = state.actor?.role === 'admin' || state.actor?.role === 'staff';
  if(isOfficer){
    if(state.actor.ward_id == null || String(state.actor.ward_id) !== String(c.ward))return `<div class="notice">This complaint is assigned to another ward. Only its ward officer can update it.</div>`;
    if(c.status==='Reported')return `<button class="btn primary" id="start-work">Start work on this issue</button>`;
    if(c.status==='In progress')return `<button class="btn primary" id="submit-fix">${icon('camera')} Submit a completed repair</button>`;
    if(c.status==='Awaiting verification')return `<div class="notice">Waiting for the reporter to verify</div>`;
    return `<div class="notice">Citizens must verify this repair. Staff cannot close complaints.</div>`;
  }
  if(c.status==='Awaiting verification'){
    const isReporter = state.actor?.role === 'citizen' && String(state.actor.id) === String(c.reporter);
    if(isReporter){
      const alreadyVoted = c.votes && c.votes.some(v => String(v.actor) === String(state.actor.id));
      if(alreadyVoted) return '<div class="notice">You have already submitted your decision for this repair.</div>';
      return `<div class="notice">A repair has been submitted for your report. Did this fix the issue?</div><form id="verify-form"><div class="modal-actions"><button class="btn danger" type="submit" name="vote" value="no">Not fixed</button><button class="btn primary" type="submit" name="vote" value="yes">${icon('check')} Confirm fixed</button></div></form>`;
    }
    return `<div class="notice">Waiting for the reporter to verify</div>`;
  }
  return `<p class="sub">The ward officer will update this report as work progresses.</p>`;
}

function bindDetail(c){
  if($('#choose-persona'))$('#choose-persona').onclick=()=>authModal('citizen');
  if($('#start-work'))$('#start-work').onclick=async()=>{
    try{
      await request('status',{id:c.id,status:'In progress'});
      await load();
      shell();
      detailModal(c.id);
      toast('Work started. The status log has been updated.');
    }catch(e){errorBox(e.message);}
  };
  if($('#submit-fix'))$('#submit-fix').onclick=()=>fixModal(c);
  if($('#verify-form'))$('#verify-form').onsubmit=async e=>{
    e.preventDefault();
    const buttons=$$('button[type="submit"]',e.target);
    buttons.forEach(b=>b.disabled=true);
    try{
      const confirmed = e.submitter.value==='yes';
      const result=await request('verify',{
        id:c.id,
        confirmed
      });
      await load();
      shell();
      detailModal(c.id);
      toast(result.status==='Closed'?'Fix confirmed. This complaint is now closed.':'Issue marked as not fixed. The complaint has been reopened.');
    }catch(error){errorBox(error.message);buttons.forEach(b=>b.disabled=false);}
  };
}

function fixModal(c){
  modal('A repair ready for a second look.','Add evidence of the fix. The original reporter will decide whether it is complete.',`
    <form id="fix-form">
      <div class="notice">${esc(c.title)} · ${c.id}</div>
      <div class="field"><label for="fix-note">What was repaired?</label><textarea id="fix-note" required minlength="10" maxlength="2000" placeholder="Describe the work completed…"></textarea></div>
      ${photoField()}
      <div class="modal-actions"><button class="btn primary" type="submit">Request reporter verification ${icon('arrow')}</button></div>
    </form>
  `);
  bindPhoto();
  $('#fix-form').onsubmit=async e=>{
    e.preventDefault();
    const btn=$('[type="submit"]',e.target);
    btn.disabled=true;
    try{
      await request('status',{
        id:c.id,
        status:'Awaiting verification',
        note:$('#fix-note').value,
        photo:await readPhoto($('#photo').files[0])
      });
      await load();
      closeModal();
      shell();
      toast('Repair submitted. The reporting citizen can now verify the fix.');
    }catch(error){errorBox(error.message);btn.disabled=false;}
  };
}

function wardModal(id){
  const w=state.wards.find(w=>w.id===id);
  if(!w)return;
  const points=state.snapshots.slice(-30).map((s,i)=>({x:20+i*16,y:130-(s.scores.find(x=>x.ward===id)?.score??0),day:s.day}));
  modal(`${w.name}, in the open.`,`Ward ${w.ward_no} · ${w.total} reported issues`, `
    <div class="two-col">
      <div><p class="eyebrow">ACCOUNTABILITY SCORE</p><div class="stat-number" style="font-size:52px">${w.score}<small> / 100</small></div><p class="sub">${delta(w)>=0?'+':''}${delta(w)} points over 7 days</p></div>
      <div><p class="detail-copy">${w.closed} citizen-verified fixes<br>${w.pending} issues still open<br>${w.avgDays===null?'No closed issues yet':w.avgDays+' days average fix time'}<br>${w.rate}% of reports verified closed</p></div>
    </div>
    <div class="evidence">
      <h3>30-day score trend</h3>
      <svg class="chart" viewBox="0 0 500 160" role="img" aria-label="30-day accountability trend for ${w.name}">
        <path d="M20 30H485 M20 80H485 M20 130H485" stroke="#e7ecdd"/>
        <text x="0" y="32" font-size="8" fill="#a0ab94">100</text>
        <text x="0" y="82" font-size="8" fill="#a0ab94">50</text>
        <text x="0" y="132" font-size="8" fill="#a0ab94">0</text>
        <path d="M${points[0]?.x||20} 130 ${points.map(p=>`L${p.x} ${p.y}`).join(' ')} L${points.at(-1)?.x||485} 130Z" fill="#e6eed9"/>
        <path d="${points.map((p,i)=>`${i?'L':'M'}${p.x} ${p.y}`).join(' ')}" stroke="#6e9160" fill="none" stroke-width="2"/>
        <text x="20" y="153" font-size="9" fill="#9aa48d">${points[0]?fmt(points[0].day+'T00:00:00Z'):'Day 1'}</text>
        <text x="455" y="153" font-size="9" fill="#9aa48d">Today</text>
      </svg>
      <p class="sub">Historical trends show daily accountability scores.</p>
    </div>
    ${w.liveScore!==w.score?`<p class="pending-note">Current live metrics calculate to ${w.liveScore}. The public score updates nightly.</p>`:''}
    <div class="modal-actions"><button class="btn primary" id="ward-issues">Explore ${w.name} issues ${icon('arrow')}</button></div>
  `);
  $('#ward-issues').onclick=()=>{closeModal();view='complaints';wardFilter=String(w.id);page=1;query='';statusFilter='All issues';shell();};
}

async function auditModal(){
  modal('A trace you can check.','Every report, transition and vote is cryptographically linked by SHA-256.',`<div id="audit-result" class="notice">Checking the server’s status log…</div>`);
  try{
    const data=await request('audit');
    if(!$('#audit-result'))return;
    $('#audit-result').innerHTML=`<strong>${data.valid?'✓ Status chain verified':'Integrity check failed'}</strong><p>${data.checked} linked entries checked${data.brokenAt?`, first mismatch at entry ${data.brokenAt}`:''}.</p><p class="hash">Latest hash: ${data.head||'unavailable'}</p><p>All entries in <code>complaint_status_log</code> are protected with database triggers preventing any updates or deletions.</p>`;
  }catch(e){if($('#audit-result'))$('#audit-result').textContent=e.message;}
}

try{await load();shell();}catch(e){$('#app').innerHTML=`<div class="empty"><h1>CivicTrack couldn’t connect.</h1><p>${esc(e.message)}</p><button class="btn" onclick="location.reload()">Try again</button></div>`;}
