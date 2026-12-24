import {manualPair,autoPair,makeInvite,normalizeInvite} from './pair.js'
import {wire} from './wire.js'
import {openLeague,database} from './league.js'
import {listSchools,claim} from './claim.js'
import {parseInitialINI,initialINI} from './codec.js'

const KEY='connected-coach.v1'
const turn=(s)=>s.year*100+s.week
function starter(){
 const {ini,...info}=globalThis.CoachRuntime.snapshot()
 if(info.year!==1||info.week!==0)throw Error('Open a fresh College Head Coach save in Year 1, Week 0.')
 const data=parseInitialINI(ini.replace(/^\uFEFF/,''),{...info,format:'rbc27-save',version:1})
 return {info,data,list:listSchools(data)}
}
export function remembered(){
 try{return JSON.parse(localStorage.getItem(KEY)||'[]')}catch{return []}
}
export function activeRecord(){
 try{return remembered().find(r=>r.invite===sessionStorage.getItem(KEY))}catch{return null}
}
export function session(change,game=globalThis.CoachRuntime){
 let config=null,store,league,peer,link,state=null,held=null,revision=0,identity=false,auto=true;
 let action=Promise.resolve(),busy=false,cycle=0,retry=0,startedAt=0,paired=false,consent=false;
 let projected=0,boardRev=0,world=null,phase=null,races=[],saveAt=0,backupAt=0,saveNeeded=false;
 let pendingImport=false,lastBackup=0,notice='',error='',network='',offer='',choices=[],canRecover=false;
 let lastRead=0,lastStatus=0,lockFree,dirty=0,previousReady=false;
 const me=()=>config?.me,ready=()=>!!link&&identity&&state?.playing;
 const scheduled=()=>!!(state?.playing&&state.match&&!state.match.played&&!state.score&&
  (state.week===state.match.week||state.opening)&&(!state.done.some(Boolean)||state.opening&&state.attempt))
 function paint(open){
  const s=state;
  const waiting=!!(s?.done?.[me()]&&!paired);
  const blocked=identity&&config?.slot&&(!link||!s?.playing||waiting||consent&&!paired&&game.atTeamScreen()&&!error)&&!canRecover&&!pendingImport;
  const hold=blocked?(waiting?'Week complete. Waiting for the other coach.':!link?'Waiting for the other device.':!s?.playing?'Setting up both schools…':consent?'Waiting for kickoff…':'Syncing the league…'):''
  change({config,s,network,notice,error,phase,offer,choices,races,manual:!auto,link:!!link,identity,hold,
    scheduled:scheduled(),consent,canRecover,pendingImport,open,paired,lastBackup,busy})
 }
 function persist(){
  if(!config)return;
  const list=remembered().filter(x=>x.invite!==config.invite)
  localStorage.setItem(KEY,JSON.stringify([{...config},...list].slice(0,12)))
  sessionStorage.setItem(KEY,config.invite)
 }
 function fail(e,show=true){error=e?.message||String(e);paint(show?true:undefined)}
 function request(op,arg=null){
  if(!config)throw Error('Open a league first.')
  if(!me())return league(0,op,arg)
  if(!link)throw Error('Waiting for the host.')
  return link.call(op,arg)
 }
 function operate(fn){
  const id=cycle;
  const done=action.then(async()=>{
   if(id!==cycle)return;
   busy=true;
   try{await fn()}catch(e){if(id===cycle||!config)fail(e)}finally{busy=false;paint()}
  })
  action=done.catch(()=>{});return done
 }
 function stopGame(){
  if(paired)game.duel({active:false})
  paired=false;phase=null;consent=false
 }
 function closePeer(){
  cycle++;clearTimeout(retry);stopGame();
  const previous=peer,channel=link;peer=link=null;
  previous?.close();channel?.end();
  revision=0;network='';offer='';lastStatus=0
 }
 function resetProjection(){identity=false;projected=boardRev=0;world=null;races=[];canRecover=false;game.resync()}
 function leave(){
  closePeer();game.disconnect();resetProjection();
  sessionStorage.removeItem(KEY);lockFree?.();lockFree=null;
  store?.close();store=league=config=state=held=null;error=notice='';choices=[];
  saveAt=backupAt=lastBackup=dirty=0;saveNeeded=pendingImport=previousReady=false;auto=true;paint(true)
 }
 async function hostDB(){
  const id=config.invite;
  if(navigator.locks?.request)await new Promise((ok,no)=>{
   navigator.locks.request('cc-'+id,{ifAvailable:true},lock=>{
    if(!lock)return no(Error('This league is already open on this computer.'))
    return new Promise(release=>{lockFree=release;ok()})
   }).catch(no)
  })
  store=await database(id)
  league=await openLeague(store,rev=>{revision=Math.max(revision,rev);link?.notify(rev)})
 }
 async function start(record){
  if(config)leave()
  notice=error='';previousReady=false;
  try{
   if(record){
    config={...record,invite:normalizeInvite(record.invite)}
    if(!config.me){await hostDB();state=await request('status')}
   }else{
    const {info,data,list}=starter();
    if(!list.length)throw Error('No other schools were available for this save.')
    config={me:0,invite:makeInvite(),team:info.team,slot:info.slot,school:info.teamId,coach:data.fields.rb_trophy_id}
    held=data;await hostDB();
    state=await request('create',{teamId:info.teamId,team:info.team,schools:list})
   }
   persist();connect(true)
  }catch(e){leave();throw e}
 }
 function connect(useAuto=true,rejoining=false){
  closePeer();auto=useAuto;error=notice='';resetProjection();
  const id=cycle;
  if(!config)return;
  network=auto?'Connecting…':'Preparing manual pairing…'
  const lost=(why)=>{
   if(id!==cycle||!config)return;
   closePeer();network='Offline';error=String(why);paint(true)
   if(auto){
    const next=cycle;
    retry=setTimeout(()=>{if(config&&cycle===next)connect(true,true)},8000)
   }
  }
  const events={me:me(),
   onOpen:dc=>{
    if(id!==cycle)return dc.close()
    clearTimeout(retry);network='Direct connection';offer=error=notice='';
    link=wire(dc,{
     handle:me()?null:(op,arg)=>{
      if(!['status','schools','claim','seed','project','vote','huddle','confirm','checkpoint','frame'].includes(op))throw Error('Unsupported league action.')
      if(op==='seed'&&arg!=null)throw Error('Only the host creates a starting team.')
      return league(1,op,arg)
     },
     onMatch:pkt=>{if(paired&&pkt.attempt===state?.attempt)game.receive(pkt)},
     onRev:n=>{revision=Math.max(revision,n)},onError:e=>lost(e.message)
    })
    startedAt=Date.now();lastRead=0;paint();operate(async()=>{
     if(!me()&&state?.attempt&&!state.score)await request('unpair')
     state=await request('status')
     if(me()&&!state.claim)choices=await request('schools')
     else if(me()&&!state.playing&&!config.slot)config.launch=true
     persist();await sync()
    })
   },
   onClose:reason=>lost(auto?'Reconnecting to the other device…':reason),
   onError:e=>lost(e.message)
  }
  if(auto)peer=autoPair({...events,invite:config.invite,onState:msg=>{if(id===cycle){network=msg;paint()}}})
  else {
   network=me()?'Paste the host’s offer':'Gathering network addresses…'
   peer=manualPair({...events,onCode:code=>{if(id===cycle){
    offer=code;network=me()?'Send your answer to the host':'Send your offer to the guest';paint(true)
   }}})
  }
  paint(rejoining?undefined:true)
 }
 async function chooseSchool(id,first,last){
  const info=game.status()
  if(!info.ready)throw Error('Tap to start the original game first.')
  if(!info.slots.length)throw Error('You need an unused College Coach slot. Your existing saves have been left alone.')
  state=await request('claim',{id,first:first.trim(),last:last.trim()})
  config.school=id;config.team=state.teams[1].name;config.launch=true;persist()
 }
 async function launch(ini,recovery=0){
  const id=state.teams[me()].id;
  pendingImport=true;notice='Opening your school in an unused slot…';paint(true)
  const slotHook=globalThis.CoachBeforeSelect;
  globalThis.CoachBeforeSelect=slot=>{
   Object.assign(config,{slot,school:id,team:state.teams[me()].name,launch:false,coach:ini.match(/^rb_trophy_id="?([^"\r\n]+)/m)?.[1]})
   persist()
  }
  try{
   const result=await game.launch({ini,id,recovery})
   globalThis.CoachBeforeSelect(result.slot)
   notice='Open '+config.team+' in Coach slot '+result.slot+'.'
  }finally{globalThis.CoachBeforeSelect=slotHook;pendingImport=false}
 }
 async function identify(){
  if(identity)return true
  const team=state.teams[me()],info=game.status()
  if(!info.ready)return false
  if(!me()&&!state.playing&&!state.seedReady){
   held??=starter().data
   if(held.meta.teamId!==team.id)throw Error('Open the host school to set up this league.')
   notice='Preparing '+state.teams[1].name+'…';paint()
   const guest=claim(held,state.claim.id,state.claim.first,state.claim.last)
   state=await request('seed',initialINI(guest));held=null;notice=''
  }
  if(me()&&!state.playing&&config.launch){
   if(!state.seedReady){notice='Waiting for the host’s starting save…';return false}
   notice='Receiving your school…';paint()
   await launch(await request('seed'));return false
  }
  const a=info.a
  if(!a||a.teamId!==team.id||a.slot!==config.slot||config.coach&&info.coach&&info.coach!==config.coach){
   canRecover=!!state.backup;notice='Open '+team.name+(config.slot?' in Coach slot '+config.slot:' in College Coach Mode')+'.'
   return false
  }
  if(state.playing&&turn(a)<turn(state)){
   canRecover=!!state.backup;notice='This slot is behind the league. Restore your latest checkpoint.';return false
  }
  game.identify({id:team.id,slot:a.slot,me:me()})
  identity=true;notice='';canRecover=false
  return true
 }
 async function project(){
  const s=state
  if(!s.playing||s.done[me()]||projected===s.w&&boardRev===s.b)return
  // Keep receiving recruiting changes while the coach is in a submenu.
  // Only transfer a new world when the native game can actually apply it.
  const screen=game.atTeamScreen()
  if(!screen&&boardRev===s.b)return
  const updates=await request('project',{w:screen?projected:s.w,b:boardRev,turn:world?turn(world):0})
  const {boards,world:next}=updates
  if(next&&turn(next)!==turn(s)){lastStatus=0;return}
  const ok=game.apply({boards,world:next,year:s.year,week:s.week})
  if(ok.world){
   const different=!world||turn(next)!==turn(world)
   projected=updates.w;world=next
   if(different){saveNeeded=true;backupAt=Date.now()+2400}
  }
  if(ok.boards||!boards){
   if(boards)races=globalThis.DCRecruit.summary(boards).targets.slice(0,14)
   else if(boardRev!==updates.b)races=[]
   boardRev=updates.b
  }
  if(ok.world||ok.boards)saveAt=Date.now()+1700
 }
 async function submit(){
  const frame=game.read()
  if(!frame)return
  const before=turn(state)
  state=await request('frame',{...frame,w:projected,scheduleVersion:state.scheduleVersion})
  game.ack();dirty=Date.now();saveAt=dirty+2200
  if(turn(frame)!==before){saveNeeded=true;backupAt=dirty+500}
 }
 async function save(force=false){
  if(!identity||paired||!state.playing)return
  const now=Date.now()
  if(!force&&(!saveAt||now<saveAt)&&(!saveNeeded||now<backupAt))return
  if(!game.atTeamScreen()){if(force)throw Error('Return to the team screen to save a checkpoint.');return}
  try{
   await game.save();saveAt=0
   if(force||saveNeeded&&now>=backupAt){
    const a=game.snapshot()
    if(turn(a)!==(state.done[me()]||turn(state)))return
    state=await request('checkpoint',{when:turn(a),ini:a.ini})
    saveNeeded=false;lastBackup=Date.now();if(force)notice='Both the slot and league checkpoint are saved.'
   }
  }catch(e){saveAt=backupAt=Date.now()+8000;if(force)throw e;notice='Checkpoint pending. '+e.message}
 }
 async function huddle(on){
  if(!on){state=await request('huddle',{ready:false});stopGame();return}
  if(!ready()||!scheduled())throw Error('Wait for your scheduled matchup.')
  const info=game.status()
  if(!info.native)throw Error('Head 2 Head has not loaded. Return to Coach Mode and try again.')
  if(info.stage!==1||!info.a||info.a.week!==state.week)throw Error('Return to your school’s team screen to play.')
  await submit();await project()
  if(!scheduled())throw Error('The scheduled game has changed.')
  state=await request('huddle',{ready:true,path:'native'});consent=true;paint(false)
 }
 async function matchup(){
  if(state.score){
   const box=state.box||phase?.box
   if(paired||consent)stopGame()
   if(!state.done[me()]){
    const ok=game.settle({...state.score,box,year:state.year,hostSchool:state.match.home,roadSchool:state.match.away})
    if(!ok){notice='Final confirmed. Exit Head 2 Head to return to Coach Mode.';return true}
    notice='';saveNeeded=true;backupAt=Date.now()+1000
   }
   return false
  }
  if(!scheduled()){if(paired||consent)stopGame();return false}
  // Both coaches already opted in to this specific opener. If the link
  // drops between the two bye commits, finish the outstanding bye on resume.
  if(state.opening&&state.attempt&&state.huddle.every(Boolean)&&state.done.some(Boolean))consent=true
  if(!consent)return false
  if(!state.attempt)return true
  const {year,week,match:{home,away},attempt}=state
  if(state.opening){
   if(!state.done[me()]&&!game.bye({year,home,away}))throw Error('Return to your team screen to advance the opening bye.')
   return false
  }
  if(!paired){
   await project()
   if(!world?.rosters||projected!==state.w)return false
   await game.save()
   phase=game.duel({active:true,home,away,attempt,year,week,me:me(),teamId:state.teams[me()].id,
    opponent:state.teams[1-me()].id,rosters:world.rosters,path:'native'})
   paired=true;paint(false)
  }else phase=game.duelStatus()
  if(phase.phase==='error'){error=phase.reason;paint(true);return true}
  if(phase.final&&!state.confirmed[me()])state=await request('confirm',{roomId:state.roomId,...phase.final,box:phase.box})
  if(state.disputed||state.proposal&&!state.confirmed[me()]&&!phase.final)paint(true)
  return true
 }
 async function sync(){
  if(!config||!link||!state)return
  const now=Date.now()
  if(revision>state.rev||now-lastStatus>4500){state=await request('status');lastStatus=now}
  if(!state.claim||!await identify())return
  if(state.playing&&!state.score&&!paired&&(!world||turn(world)!==turn(state)||state.attempt&&projected!==state.w))await project()
  if(!await matchup()){
   if(!state.done[me()]&&(now-lastRead>650||state.opening&&state.attempt)){lastRead=now;await submit()}
   await project()
   if(!paired)await save()
  }
  if(!previousReady&&ready()&&world){previousReady=true;notice='';paint(scheduled())}
  if(!phase||phase.phase!=='error')error=''
 }
 function run(op,arg){
  return operate(async()=>{
   error=notice=''
   if(op==='host')return start()
   if(op==='join')return start(remembered().find(r=>r.invite===normalizeInvite(arg)&&r.me===1)||{me:1,invite:normalizeInvite(arg)})
   if(op==='resume')return start(arg)
   if(op==='leave')return leave()
   if(op==='reconnect')return connect(true)
   if(op==='manual')return connect(false)
   if(op==='exchange')return peer.accept(arg)
   if(op==='claim')return chooseSchool(...arg)
   if(op==='vote'){state=await request('vote',{week:arg});await project()}
   if(op==='huddle')return huddle(true)
   if(op==='cancel')return huddle(false)
   if(op==='confirm'){state=await request('confirm',{roomId:state.roomId,...state.proposal,box:phase?.box});return}
   if(op==='save'){await submit();await project();return save(true)}
   if(op==='restore'){
    const b=await request('checkpoint')
    if(!b||b.when!==(state.done[me()]||turn(state)))throw Error('No current checkpoint. Open your original save to rejoin.')
    return launch(b.ini,b.when)
   }
  })
 }
 game.bind(packet=>{if(link&&!link.match(packet))game.receive({type:'link',attempt:packet.attempt,state:'failed'})})
 let backoff=0
 const interval=setInterval(()=>{
  if(busy||!link||Date.now()<backoff)return
  operate(async()=>{try{await sync()}catch(e){
   backoff=Date.now()+2800
   if(/recruiting update/.test(e.message))game.resync()
   if(/different weeks|before advancing|current league week|one scheduled week|scheduled Head 2 Head/.test(e.message))canRecover=!!state?.backup
   if(error!==e.message)throw e
  }})
 },380)
 return {run,paint,close:()=>{clearInterval(interval);leave()}}
}
