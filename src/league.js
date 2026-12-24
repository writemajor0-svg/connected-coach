// The host's league is the only authority. Inputs from both coaching seats
// are serialized into one durable commit before the next revision is visible.
const fail=(ok,message)=>{if(!ok)throw Error(message)}
const stamp=o=>Number(o.year)*100+Number(o.week)
function summary(s,me){
 const {reports=[],...shared}=s
 const confirmed=[!!reports[0],!!reports[1]];
 return {...shared,me,proposal:reports[1-me]||null,roomCode:s.roomCode??null,roomId:s.roomId??null,
  confirmed,disputed:confirmed.every(Boolean)&&!s.score,
  backup:s.saved?.[me]===(s.done[me]||stamp(s))}
}
function clearRoom(s){
 s.roomCode=null;s.roomId=null;s.reports=[null,null];s.box=null
}
function resetPair(s){
 clearRoom(s);s.paths=[null,null];s.attempt=null
}
function currentMatch(s){
 const m=s.match;
 return !!(s.playing&&m&&!m.played&&(m.week===s.week||s.opening)&&!s.score&&!s.done.some(Boolean)&&
   m.home!==m.away&&s.teams.length===2&&s.teams.every(t=>t.id===m.home||t.id===m.away))
}
function validScore(f){
 return [f?.home,f?.away].every(v=>Number.isInteger(v)&&v>=0&&v<1000)&&f.home!==f.away
}
function confirmResult(s,me,f){
 fail(s.roomId&&f?.roomId===s.roomId,'That matchup has expired. Rejoin the scheduled game.');
 fail(validScore(f),'Enter both final scores after overtime.');
 if(s.score){
  fail(s.score.home===f.home&&s.score.away===f.away,'The confirmed result is already final.');
  return
 }
 fail(!s.opening&&currentMatch(s)&&s.roomCode&&s.huddle.every(Boolean),'The matchup is no longer active.');
 const box=f.box
 if(s.teams[me].id===s.match.home){
  s.box=box&&box.year===s.year&&box.week===s.week&&box.home===f.home&&box.away===f.away&&
   box.hostSchool===s.match.home&&box.roadSchool===s.match.away&&
   globalThis.DCLineups?.parseFinal?.(box.lines,s.match.home,s.match.away)?
   {year:s.year,week:s.week,home:f.home,away:f.away,hostSchool:s.match.home,roadSchool:s.match.away,lines:box.lines}:null
 }
 s.reports[me]={home:f.home,away:f.away};
 const other=s.reports[1-me];
 if(other&&other.home===f.home&&other.away===f.away){
  s.score={week:s.week,home:f.home,away:f.away};
  s.roomCode=null
 }
}
function updateInfo(s,w){
 const W=globalThis.DCWorld
 const next=W.meeting(w);
 if(['home','away','week','played'].some(k=>s.match?.[k]!==next?.[k])){
  resetPair(s);s.huddle=[false,false];s.score=null
 }
 s.opening=!!(+w.week===0&&next?.week===1&&!next.played&&!W.fixture(w,+w.hostId,0)&&!W.fixture(w,+w.guestId,0));
 s.overview=s.teams.map(({id})=>{
  const t=w.teams[id],g=W.fixture(w,id,w.week),opp=g?w.teams[+g.home_team===id?+g.away_team:+g.home_team]:null;
  return {record:[+t.wins||0,+t.losses||0,+t.ties||0],rank:Math.floor(+t.ranking_pos||0),abbr:String(t.tla||t.name).slice(0,5),
    opponent:opp?.name||'',home:g?+g.home_team===id:false,players:w.rosters?.[id]?.length||0}
 });
 s.match=next;s.choices=s.match?[]:W.availableWeeks(w);s.w++;
}
function acceptFrame(db,s,me,f){
 const W=globalThis.DCWorld,R=globalThis.DCRecruit;
 let final=s.score,fixture=s.match;
 const now=stamp(s),turn=stamp(f),next=turn>now,other=1-me;
 fail(s.claim&&Number(f.teamId)===s.teams[me].id,'This school belongs to another coach.');
 fail(Number.isInteger(f.week)&&Number.isInteger(f.year)&&f.week>=0&&f.week<=64&&f.year>0&&turn>=now&&
   (!next||s.playing&&W.canAdvance(db.get('world'),f)),'Rejoin at the current league week.');
 if(next&&fixture&&!fixture.played&&f.year*100+f.week>s.year*100+fixture.week){
   fail(s.score&&s.score.week===fixture.week,'Play the scheduled Head 2 Head match together before advancing.');
 }
 if(next&&s.done[other]&&turn!==s.done[other]){
   fail(false,'The two saves have reached different weeks. Reopen your last shared checkpoint.');
 }
 fail(!s.done[me]||s.done[me]===turn,'Waiting for the other coach to finish.');
 const bye=!!(s.opening&&next&&+f.week===1);
 if(s.opening&&next&&s.attempt)fail(bye,'Both schools need to finish the Week 0 bye before Game 1.');
 if(next&&!bye&&(s.roomId||s.attempt))fail(s.score,'Both coaches must confirm the native result before advancing.');

 if(f.world){
  fail(stamp(f.world)===turn&&Number(f.world.teamId)===s.teams[me].id,'Mismatched school view.');
  fail(!s.playing||f.scheduleVersion===s.scheduleVersion,'A schedule change is arriving.');
  db.put((next?'next':'school')+me,f.world)
 }
 if(next)fail(f.world,'Finish a week with a game result.');
 const key=(next?'poolNext':'pool')+me;
 if(f.pool){
  const base=db.get(key)||db.get('pool'+me)
  const pool=R.patch(base,f.pool,true);
  fail(pool&&Number(pool.team)===s.teams[me].id&&pool.week===f.week&&pool.year===f.year&&pool.rows.length<=5000,'Bad recruiting update.');
  db.put(key,pool)
 }
 let merged=false;
 if(next){
  s.done[me]=turn;
  if(s.done[other]){
   for(let i=0;i<2;i++){
    const n=db.get('next'+i);
    fail(n&&stamp(n)===turn,'Waiting for the other game.');
    db.put('school'+i,n);db.write('next'+i,null);
    db.put('pool'+i,db.get('poolNext'+i));db.write('poolNext'+i,null)
   }
   s.year=+f.year;s.week=+f.week;s.votes=[0,0];s.done=[0,0];s.score=null;
   if(!bye||!s.attempt){s.huddle=[false,false];resetPair(s)}
   else if(s.paths?.[0]==='native'){s.roomId=s.attempt;s.roomCode='P2P';s.reports=[null,null]}
   merged=true
  }
 }
 if((!next&&f.world)||merged){
  const a=db.get('school0'),b=db.get('school1');
  if(a&&b&&stamp(a)===stamp(b)){
   const prev=db.get('world');
   const joint=W.combine(a,b,prev,merged&&final?{score:fixture.home===a.teamId?[final.home,final.away]:[final.away,final.home]}:{});
   fail(joint&&joint.hostId!=null&&joint.guestId!=null,'The league is still connecting.');
   if(merged&&final){
    s.lastFinal={...final,year:prev.year,homeId:fixture.home,awayId:fixture.away};
   }
   db.put('world',joint);updateInfo(s,joint);s.playing=true;s.seedReady=false;db.write('seed',null)
  }
 }
 if((!next&&f.pool)||merged){
  const pair=[db.get('pool0'),db.get('pool1')];
  if(pair.every(Boolean)){
   const shared=R.normalize(pair,db.get('boards'));
   if(!shared||!R.summary(shared).shared)return;
   const info=R.summary(shared);
   s.signed=[info.committedA,info.committedB];s.prospects=info.shared;s.contested=info.contested;
   db.put('boards',shared);s.b++
  }else if(merged&&db.get('boards')?.[0]?.year!==s.year){db.write('boards',null);s.b++;s.prospects=0;s.signed=[0,0];s.contested=0}
 }
}
function mutate(db,op,s,me,f,data=f){
 if(op==='claim'){
  fail(me===1&&!s.claim,'This coach is already connected.');
  const team=db.get('schools').find(x=>+x.id===+f.id);
  fail(team&&team.id!==s.teams[0].id,'Choose a different school.');
  for(const k of ['first','last'])fail(typeof f[k]==='string'&&/^[\p{L}\p{M} .’'\-]{1,24}$/u.test(f[k])&&/\p{L}/u.test(f[k]),'Enter a first and last name.');
  s.teams.push({id:+team.id,name:team.name});s.claim={id:team.id,first:f.first,last:f.last}
 }else if(op==='seed'){
  fail(me===0&&s.claim&&!s.playing&&typeof data==='string'&&data.length>=128&&data.length<=96000000,'Invalid school setup.');
  db.put('seed',data);s.seedReady=true;
 }else if(op==='frame')acceptFrame(db,s,me,f)
 else if(op==='vote'){
  fail(s.playing&&!s.done.some(Boolean)&&!s.match&&s.choices.includes(f.week),'Choose an available matchup week.');
  s.votes[me]=f.week;
  if(s.votes[0]===s.votes[1]){
   const w=globalThis.DCWorld.reschedule(db.get('world'),f.week);
   db.put('world',w);
   for(let i=0;i<2;i++){
    const old=db.get('school'+i);
    if(old?.schedule){old.schedule=i?w.schedule.filter(x=>+x.home_team===old.teamId||+x.away_team===old.teamId):w.schedule;db.put('school'+i,old)}
   }
   updateInfo(s,w);s.votes=[0,0];s.scheduleVersion++
  }
 }else if(op==='huddle'){
  fail(currentMatch(s),'No open head-to-head game this week.');
  fail(typeof f?.ready==='boolean','Missing readiness flag.');
  const path=f.ready?(f.path??null):null;
  fail(!f.ready||path==='native','Join through Play Head 2 Head.');
  s.paths??=[null,null];
  if(!f.ready||path!==s.paths[me]){clearRoom(s);s.attempt=null}
  s.paths[me]=path;s.huddle[me]=f.ready;
  if(path&&s.paths.every(p=>p===path)&&!s.attempt){
   s.attempt=crypto.randomUUID();
   if(path==='native'&&!s.opening){
    s.roomId=s.attempt;s.roomCode='P2P';s.reports=[null,null]
   }
  }
 }else if(op==='confirm'){
  confirmResult(s,me,f)
 }else throw Error('Unknown action.')
}
function create(db,f){
 fail(Number.isInteger(f.teamId)&&Array.isArray(f.schools)&&f.schools.length>0&&f.schools.length<2001,'Invalid league setup.');
 db.put('schools',f.schools);
 return {saved:[0,0],teams:[{id:f.teamId,name:f.team}],week:0,year:1,claim:null,seedReady:false,playing:false,rev:0,done:[0,0],votes:[0,0],scheduleVersion:0,match:null,choices:[],prospects:0,contested:0,huddle:[false,false],paths:[null,null],attempt:null,score:null,w:0,b:0}
}

// Only the host runs this class. record changes are copy-on-write, so a failed
// native report or failed IndexedDB commit cannot advance either player's week.
export async function openLeague(store,notify=()=>{}){
 const entries=await store.read();
 let tail=Promise.resolve();
 async function perform(me,op,value){
  fail(me===0||me===1,'Unknown coach.');
  const dirty=new Map();
  const get=k=>dirty.has(k)?dirty.get(k):entries.get(k)??null;
  const put=(k,v)=>dirty.set(k,v);
  const db={get,put,write:put};
  let state=structuredClone(get('state'));
  if(!state){
   fail(op==='create'&&!me,'The host must open their league.');
   state=create(db,value);
  }else{
   if(op==='status')return summary(state,me);
   if(op==='schools'){fail(me===1&&!state.claim,'School already selected.');return get('schools')}
   if(op==='seed'&&value==null){fail(me===1&&state.seedReady,'Waiting for the host to prepare your team.');return get('seed')}
   if(op==='checkpoint'&&value==null){
    const saved=get('save'+me);
    // A coach waiting for a merge has already moved to the next turn.
    // Keep an older save on disk but never import it as the current one.
    return saved?.when===(state.done[me]||stamp(state))?{...saved}:null;
   }
   if(op==='project'){
    const {w,b,turn}=value,world=w!==state.w?get('world'):null;
    const boards=b!==state.b?get('boards'):null;
    // Avoid transferring every CPU roster when only one coach made a change.
    if(world&&turn===stamp(state)){
     const {cpu,...light}=world;return {w:state.w,b:state.b,world:light,boards};
    }
    return {w:state.w,b:state.b,world,boards};
   }
   if(op==='checkpoint'){
    const {when,ini}=value;
    fail(state.playing&&when===(state.done[me]||stamp(state)),'Save belongs to another week.');
    fail(typeof ini==='string'&&ini.length<=96000000&&ini.startsWith('[savegame]'),'Check your coach slot.');
    const n=k=>Number(new RegExp('^'+k+'="?([0-9]+)','m').exec(ini)?.[1]);
    fail(n('myteam_id')===state.teams[me].id&&n('year')*100+n('week')===when&&n('stage')===1,'Check your coach slot and week.');
    put('save'+me,{ini,when});state.saved[me]=when;
   }else if(op==='unpair'){
    fail(!me,'Only the host can disconnect the session.');
    if(!state.score&&!state.done.some(Boolean)&&!state.reports?.some(Boolean)){
     resetPair(state);state.huddle=[false,false];
    }
   }else{
    fail(['frame','vote','claim','seed','huddle','confirm'].includes(op),'Unsupported league request.');
    if(op==='vote')for(let i=0;i<2;i++)put('school'+i,structuredClone(get('school'+i)));
    mutate(db,op,state,me,value);
   }
  }
  state.rev++;
  put('state',state);
  await store.write(dirty);
  for(const [k,v] of dirty)if(v===null)entries.delete(k);else entries.set(k,v);
  // A dropped peer notification must not reject or stall a committed turn.
  // A reconnect obtains the durable revision with a fresh status request.
  try{Promise.resolve(notify(state.rev)).catch(()=>{})}catch{}
  return summary(state,me)
 }
 return (me,op,value)=>{
  const task=tail.then(()=>perform(me,op,value));tail=task.catch(()=>{});return task
 }
}

export async function database(id) {
 const db=await new Promise((ok,no)=>{
  const req=indexedDB.open('ConnectedCoach-v1',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('saves');
  req.onsuccess=()=>ok(req.result);
  req.onerror=()=>no(req.error)
 });
 const prefix=id+'/';
 function transaction(mode,fn){
  return new Promise((ok,no)=>{
   const tx=db.transaction('saves',mode),st=tx.objectStore('saves');
   let result;
   tx.oncomplete=()=>ok(result);
   tx.onabort=()=>no(tx.error||Error('Could not save the league. Check available storage.'));
   try{result=fn(st)}catch(e){tx.abort();no(e)}
  })
 }
 return {read:()=>transaction('readonly',st=>{
   const m=new Map(),query=st.openCursor(IDBKeyRange.bound(prefix,prefix+'\uffff'));
   query.onsuccess=()=>{const row=query.result;if(row){m.set(row.key.slice(prefix.length),row.value);row.continue()}};
   return m
  }),write:updates=>transaction('readwrite',st=>{
   for(const [k,v] of updates)v===null?st.delete(prefix+k):st.put(v,prefix+k)
  }),close:()=>db.close()}
}
