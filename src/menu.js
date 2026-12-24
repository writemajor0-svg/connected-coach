import {session,remembered,activeRecord} from './session.js'
const escapeHTML=x=>String(x??'').replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'})[c])
const esc=escapeHTML
const btn=(op,label,theme='')=>`<button type="button" data-op="${op}" class="${theme}">${esc(label)}</button>`
const helmet=color=>`<svg viewBox="0 0 18 16" shape-rendering="crispEdges" aria-hidden="true"><path fill="#120f24" d="M5 0h6v1h2v1h2v2h1v2h1v3h-4v2h5v5h-7v-1H4v-1H2v-2H1V4h1V2h2V1h1Z"/><path fill="${color}" d="M5 1h6v1h2v1h1v2h1v2h-4v3h-1v4H4v-2H3v-2H2V5h1V3h2Z"/><path fill="#fff" d="M8 1h2v1h2v1h1v2h1v2h-2V5h-1V3H9V2H8Z"/><path fill="#211933" d="M5 7h4v4H5Z"/><path fill="#fff" d="M6 8h2v2H6Z"/><path fill="#d2cfdf" d="M10 11h2v1h5v3h-5v-1h4v-1h-6Z"/></svg>`
export function mount(css){
 const el=document.createElement('div')
 el.id='connected-coach'
 const root=el.attachShadow({mode:'open'}),$=s=>root.querySelector(s)
 root.innerHTML=`<style>${css}</style>
 <div id="rail"><button id="kick" class="gold" hidden>Play Head 2 Head</button><button id="toggle">Connected Coach</button></div>
 <div id="shade" hidden><div id="hold"><div></div>${btn('menu','Open league','gold')}</div></div>
 <aside role="dialog" aria-label="Connected Coach" hidden><header><strong><svg width="27" height="24" viewBox="0 0 27 24" aria-hidden="true"><path fill="#80edbc" d="M0 1h4v10h7V4h5v7h7V1h4v14H16v8h-5v-8H0Z"/></svg>CONNECTED <em>COACH</em></strong><button class="plain" data-op="close" aria-label="Close league">×</button></header>
 <main><div id="err" role="alert" hidden></div><div id="msg" role="status" hidden></div><section class="stack"></section></main></aside>`
 document.body.append(el)
 let opened=false,v,last='',oldOffer='',lastMatch='',keepFocus=null
 const game=globalThis.CoachRuntime
 const ui=session(refresh,game)
 function toggle(show){
  if(show&&!opened){keepFocus=document.activeElement;last=''}
  opened=show;refresh(v)
  if(!opened&&!v.hold)try{keepFocus?.focus({preventScroll:true})}catch{}
 }
 function refresh(next){
  if(!next)return
  v=next
  const {config:c,s,network,offer,link,hold,scheduled,consent,phase,paired,open,error,notice}=v
  if(open!==undefined)opened=open
  v.open=undefined
  const match=scheduled?[c.invite,s.year,s.match.week].join('/'):''
  if(match&&match!==lastMatch&&v.identity&&!consent){opened=true;lastMatch=match}
  if(!match)lastMatch=''
  const live=link&&s?.playing&&v.identity
  $('#toggle').textContent=paired?(phase?.phase==='finished'?'Final · League':(s.teams[c.me].id===s.match.home?'Home':'Away')+' · H2H'):
   !c?'Connected Coach':error?'League · Check':!link?'Pairing…':!live?'Setting up…':s.done[c.me]?'Week complete':s.teams[c.me].name+' · W'+s.week
  $('#toggle').classList.toggle('live',!!live)
  $('#kick').hidden=!(scheduled&&!consent&&live)
  $('#rail').hidden=opened
  $('#shade').hidden=!opened&&!hold
  $('#hold').hidden=opened||!hold
  $('#hold div').textContent=hold
  $('aside').hidden=!opened
  $('#err').hidden=!error;$('#err').textContent=error
  $('#msg').hidden=!notice;$('#msg').textContent=notice
  if(!opened)return
  const key=JSON.stringify([c,s?.year,s?.week,s?.claim,s?.playing,s?.done,s?.votes,s?.match,s?.huddle,s?.score,s?.confirmed,s?.proposal,s?.disputed,s?.prospects,s?.signed,s?.contested,s?.overview,s?.lastFinal,s?.backup,network,offer,link,v.choices.length,v.manual,v.identity,v.canRecover,v.pendingImport,phase?.phase,phase?.reason,phase?.link,consent,v.races,v.lastBackup])
  if(key===last)return
  const main=$('section'),top=$('aside').scrollTop
  const old=Object.fromEntries([...main.querySelectorAll('[name]')].map(field=>[field.name,field.value]))
  last=key
  main.innerHTML=body()
  for(const field of main.querySelectorAll('[name]'))if(old[field.name]&&field.tagName!=='SELECT')field.value=old[field.name]
  if($('#filter'))filter()
  for(const field of main.querySelectorAll('select'))if(old[field.name]&&[...field.options].some(opt=>opt.value===old[field.name]))field.value=old[field.name]
  $('aside').scrollTop=top
 }
 function body(){
  const {config:c,s,network,offer,manual,choices,link,identity,consent,scheduled,phase,races,canRecover}=v
  const url=location.protocol==='https:'&&globalThis.__ccPage
  const invite=c&&(url?url+'#coach='+c.invite:c.invite)
  const leave=btn('leave','Disconnect','plain')
  if(!c){
   const saves=remembered()
   const a=game.status().a
   return `<div class="banner">${helmet('#ffb735')}${helmet('#79eabb')}</div>
    <div class="tag">College • 2 coaches • Peer to peer</div>
    <h2>Share a dynasty</h2>
    ${saves.map((save,i)=>btn('resume-'+i,(save.me?'Rejoin ':'Host again · ')+(save.team||'league')+(save.slot?' · Slot '+save.slot:''),'mint')).join('')}
    <p>${a?'Open school · <b>'+esc(a.team)+'</b> · Year '+a.year+', Week '+a.week:'To host, start a College Head Coach save and open your team in Year 1, Week 0.'}</p>
    ${btn('host','Host new league','gold')}
    <hr><form id="join"><label>Join a friend<input name="code" autocomplete="off" required maxlength="512" placeholder="Paste their invite"></label><button>Join league</button></form>
    <details><summary>How it works</summary><p>The host keeps one shared league on this device. Keep both games open. Your friend takes a different program in an empty Coach slot. A private code pairs both games. Each week opens once both schools finish.</p><p>Use the gold Head 2 Head button when your teams meet. Both coaches can recruit and change their own lineup.</p></details>
    ${btn('close','Back to game','plain')}`
  }
  const top=`<div class="row"><span class="tag">${c.me?'Guest':'Host'} · P2P</span><span class="small ${link?'green':''}">${esc(network)}</span></div>`
  if(!link)return top+`<h2>${c.me?'Join your host':'Invite a coach'}</h2>`+
   (!c.me?`<p>Send this private invite to your friend. They can open it on their phone or paste it in Connected Coach.</p><textarea id="code" readonly rows="2">${esc(invite)}</textarea>${btn('copy',url?'Copy invite link':'Copy invite','gold')}${url&&navigator.share?btn('share','Share invite'):''}<p class="small">Anyone with this invite can control the second school. Only share it with your friend.</p>`:'<p>Keep the host’s game open while your devices connect.</p>')+
   (manual?`<hr><h3>Manual pairing</h3><p>Open the same invite and choose manual pairing on both devices. The host sends an offer, then the guest sends the answer back.</p>
   ${offer?`<textarea id="offer" rows="3" readonly>${esc(offer)}</textarea>${btn('copy-offer',c.me?'Copy answer':'Copy offer','gold')}`:''}
   ${!c.me||!offer?`<form id="exchange"><label>${c.me?'Host offer':'Guest answer'}<textarea name="exchange" rows="3" required placeholder="Paste the full code"></textarea></label><button class="mint">Connect</button></form>`:''}`:
   btn('manual','Use manual pairing'))+(manual?btn('manual','Restart manual pairing'):'')+btn('reconnect','Retry automatic pairing','plain')+leave
  if(!s)return top+'<p>Checking the league…</p>'+leave
  if(c.me&&!s.claim)return top+`<h2>Choose a school</h2><p>${esc(s.teams[0].name)} has a coach. Pick another school for your new save.</p>
   <form id="claim"><input name="filter" id="filter" placeholder="Find a school" aria-label="Find a school" autocomplete="off"><select name="team" required aria-label="School"></select>
   <div class="grid"><label>First name<input name="first" required maxlength="24"></label><label>Last name<input name="last" required maxlength="24"></label></div>
   <p class="small">This uses an empty Coach slot on this device. Your existing saves stay in place.</p><button class="gold">Take the job</button></form>`+leave
  if(!s.playing||!identity)return top+`<h2>${esc(s.teams[c.me]?.name||'League setup')}</h2><p>${!s.claim?'Your friend is choosing a school.':!s.playing?'Keep both games open while the schools sync.':'Open your connected Coach save to resume.'}</p>`+
    (canRecover?btn('restore','Restore in an empty slot','gold'):'')+btn('close','Back to game')+leave
  const rival=s.teams[1-c.me].name
  const score=s.proposal||phase?.proposal
  const teams=s.teams.map((t,i)=>{
   const o=s.overview?.[i],rec=o?.record||[0,0]
   return `<div class="card team ${i===c.me?'mine':''}"><small>${i===c.me?'Your team':'Opponent'} · ${s.done[i]?'Finished':s.huddle[i]?'Ready':'Active'}</small><b>${esc(t.name)}</b><div class="tag ${i===c.me?'live':''}">${o?.rank>0&&o.rank<=25?'#'+o.rank+' • ':''}${rec.slice(0,rec[2]?3:2).join('–')}</div><small>${o?.opponent?(o.home?'vs ':'at ')+esc(o.opponent):'Bye week'}</small></div>`
  }).join('')
  return top+`<h2>Year ${s.year} · Week ${s.week}</h2><div class="grid">${teams}</div>`+
   (s.done[c.me]?`<p>Waiting for ${esc(rival)} to finish. The host has your result.</p>`:s.score?`<div class="card">Final · Away ${s.score.away} – Home ${s.score.home}</div>`:
    scheduled?`<div class="card stack"><h3>Head 2 Head · Week ${s.match.week}</h3><p>${esc(phase?.reason||(consent?'Waiting for '+rival+'…':s.opening?'Both schools have an opening bye. Join together to kick off Week 1.':'Use this button for your matchup. Playing the CPU separately will block advancement.'))}</p>
    ${phase?.link?'<small>'+esc(phase.link)+'</small>':''}
    ${score&&(!s.confirmed[c.me]||s.disputed)?btn('confirm','Confirm away '+score.away+' – home '+score.home,'mint'):''}
    ${consent?btn('cancel','Leave matchup'):btn('huddle',s.huddle[1-c.me]?'Join '+rival:'Play Head 2 Head','gold')}</div>`:
    '<p>Manage your school and play your game normally. The week advances together.</p>')+
   btn('close',scheduled?'Return to team':'Back to game','mint')+
   `<hr><h3>Recruiting</h3><p>${s.prospects?s.prospects.toLocaleString()+' prospects · '+s.contested+' contested':'Open recruiting at both schools to sync the class.'}</p>
   ${races.map(p=>'<div class="row small"><span>'+esc(p.position)+' · '+esc(p.name)+'</span><em>'+esc(p.stars)+' ★</em></div>').join('')}
   ${!scheduled&&!s.done.some(Boolean)&&!s.match&&s.choices.length?`<hr><h3>Schedule a matchup</h3><form id="vote"><select aria-label="Proposed week" name="week">${s.choices.map(w=>`<option value="${w}" ${w===(s.votes[1-c.me]||s.votes[c.me])?'selected':''}>Week ${w}</option>`).join('')}</select><button>Vote for this week</button><small>Both coaches must agree. You · ${s.votes[c.me]||'—'} &nbsp; Other coach · ${s.votes[1-c.me]||'—'}</small></form>`:!scheduled&&s.match?'<hr><p>Head 2 Head · Week '+s.match.week+(s.match.played?' · Away '+s.match.scoreAway+' – Home '+s.match.scoreHome:'')+'</p>':''}
   <hr><small>${s.backup?'League checkpoint saved':'Checkpoint pending'} · Coach slot ${c.slot}</small>`+
   (!v.paired&&!s.done[c.me]?btn('save','Save checkpoint'):'')+(canRecover?btn('restore','Restore in an empty slot','gold'):'')+leave
 }
 function filter(){
  const q=$('#filter').value.toLowerCase().trim()
  const a=v.choices.filter(t=>(t.name+' '+t.abbr).toLowerCase().includes(q))
  $('select[name=team]').innerHTML=(a.length===1?'':'<option value="">Choose a program</option>')+a.map(t=>`<option value="${+t.id}">${esc(t.name)} · ${esc(t.abbr)}</option>`).join('')
 }
 root.addEventListener('input',e=>{if(e.target.id==='filter')filter()})
 root.addEventListener('submit',e=>{
  e.preventDefault();const f=new FormData(e.target),id=e.target.id
  ui.run(id,id==='join'?f.get('code'):id==='claim'?[+f.get('team'),f.get('first'),f.get('last')]:id==='vote'?+f.get('week'):f.get('exchange'))
 })
 root.addEventListener('click',async e=>{
  const b=e.target.closest('button');if(!b)return
  const op=b.dataset.op
  if(b.id==='toggle'||op==='menu')return toggle(true)
  if(b.id==='kick')return ui.run('huddle')
  if(op==='close')return toggle(false)
  if(op==='share'){try{await navigator.share({title:'Connected Coach',url:$('#code').value})}catch{}return}
  if(op==='copy'||op==='copy-offer'){
   const input=$(op==='copy'?'#code':'#offer');input.select()
   try{await navigator.clipboard.writeText(input.value);b.textContent='Copied'}catch{b.textContent='Selected · Use Copy'}
   return
  }
  if(op?.startsWith('resume-'))return ui.run('resume',remembered()[+op.slice(7)])
  if(op){b.disabled=true;try{await ui.run(op)}finally{b.disabled=false}}
 })
 for(const name of ['keydown','keyup','pointerdown','pointerup','mousedown','mouseup','touchstart','touchend'])root.addEventListener(name,e=>{
  e.stopPropagation();if(name==='keydown'&&e.key==='Escape')toggle(false)
 })
 $('#shade').addEventListener('click',e=>{if(e.target===$('#shade')&&opened)toggle(false)})
 ui.paint(false)
 const record=activeRecord()
 const invite=globalThis.__ccJoin
 if(invite){
  globalThis.__ccJoin=null
  ui.run('join',invite)
 }else if(record)ui.run('resume',record)
 return {show:()=>toggle(true),element:el}
}
