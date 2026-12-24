// The game owns gameplay, defense, guest rendering and possession. The two
// scheduled coaches supply the transport to its existing online engine.
;(function(root){
'use strict';
if(root.DCDuel)return;
let session=null,observed=null;
const engine=()=>root.RBC27H2HGameplay;
const validScore=r=>r&&r.home!==r.away&&[r.home,r.away].every(v=>Number.isInteger(v)&&v>=0&&v<=999);
function fixture(s,c){
 try{
  if(!c||!c.gmlteam||!c.gmlteam_score||root.RBC27H2HGameplay?.nflVenue)return null;
  const ids=[0,1].map(i=>Number(root.ds_map_find_value(c.gmlteam[i],'uid')));
  if(!ids.includes(s.home)||!ids.includes(s.away))return null;
  if(!root.RBC27.online?.()&&c!==s.controller)return null;
  const home=Number(c.gmlteam_score[ids.indexOf(s.home)]),away=Number(c.gmlteam_score[ids.indexOf(s.away)]);
  return [home,away].every(v=>Number.isInteger(v)&&v>=0&&v<=999)?{home,away}:null
 }catch{return null}
}
function result(s,c){
 const r=fixture(s,c);
 if(r&&r.home!==r.away)return r
}
function capture(s){
 if(s.teamId!==s.home||s.final||s.failed||s.lastLines)return;
 // Capture before the native match-end handlers release exhibition maps.
 try{s.lastLines=root.DCLineups?.finalRows?.()||null}catch{}
}
function approvedBox(s,score,lines){
 if(!lines||!root.DCLineups?.parseFinal?.(lines,s.home,s.away,s.activeIds))return null;
 return {year:s.year,week:s.week,hostSchool:s.home,roadSchool:s.away,
   home:score.home,away:score.away,lines:lines.map(row=>row.slice())};
}
function finish(s,score){
 if(!s||s!==session||!score||s.final||s.failed)return;
 capture(s);
 s.final=score;
 if(s.teamId===s.home)s.box=approvedBox(s,score,s.lastLines);
 s.send({type:'final',score,...(s.teamId===s.home&&s.box?{box:s.box}:{})});
}
function watch(){
 const R=root.RBC27;
 if(!R?.matchEnd?.listen||observed===R.matchEnd)return;
 R.matchEnd.listen('dynasty-connected-final',{
  before(ctx){
   const s=session;
   if(!s)return;
   const score=result(s,ctx.inst||R.controller());
   if(score){capture(s);return {s,score}}
  },
  after(ctx,prior){if(prior)finish(prior.s,prior.score)}
 });
 observed=R.matchEnd
}

function emit(s,type,data={}){
 if(s===session)s.transmit({type,attempt:s.attempt,...data})
}
function closeEngine(s){
 if(!s?.launched)return;
 s.launched=false;
 try{if(engine()?.active)engine().quit(false)}catch{}
}
function fail(s,why,report=true){
 if(session!==s||s.failed||s.final)return;
 s.failed=why||'Head 2 Head did not start.';
 if(report)emit(s,'error');
 closeEngine(s);
 root.DCLineups?.clear()
}
function leave(){
 const old=session;
 if(!old)return;
 if(!old.final)emit(old,'quit');
 clearInterval(old.timer);
 session=null;
 if(!old.final)closeEngine(old);
 root.DCLineups?.clear()
}
function sendGame(s,kind,payload){
 if(s!==session||s.failed||!s.launched)return false;
 if(payload?.type==='native-game-finished')capture(s);
 emit(s,'engine',{kind,payload});s.tx++;
 if(payload?.type==='native-game-finished'&&s.teamId===s.home)finish(s,result(s,root.RBC27.controller?.()));
 return true
}
function deliver(s,msg){
 try{const ending=msg.payload?.type==='native-game-finished';const score=ending&&result(s,root.RBC27.controller?.());engine().receive(msg.payload,msg.kind);s.rx++;if(ending&&s.teamId===s.away&&s.controller)finish(s,score||result(s,s.controller))}
 catch(e){fail(s,'Head 2 Head could not read the other coach’s update. '+e.message)}
}
function launch(s){
 if(s.launched||s.failed||s.final||s!==session)return;
 try{
  s.launched=true;s.launchTime=Date.now();
  startNativeMatch(root,s,(kind,payload)=>sendGame(s,kind,payload));
  for(const msg of s.backlog.splice(0))deliver(s,msg)
 }catch(e){fail(s,'Head 2 Head could not start. '+e.message)}
}
function pulse(){
 const s=session;
 if(!s||s.failed||s.final)return;
 if(!s.launched){
  if(Date.now()-s.since>45000)return fail(s,'Pairing timed out. Rejoin the matchup with the other coach.');
  emit(s,'ready',{side:s.me,school:s.teamId,home:s.home,away:s.away,week:s.week,year:s.year})
 }else{
  if(Date.now()-s.last>18000)return fail(s,'The other coach disconnected. Retry this matchup together.');
  if(s.teamId===s.home&&engine().active){
   try{
    const display=root.DCLineups?.displayStats?.();
    let lines=[];try{lines=root.DCLineups?.box()}catch{}
    if(display?.length||lines?.length){
      const tag=JSON.stringify([display,lines]);
      if(tag!==s.lastBox||Date.now()-s.boxTime>4500){
       emit(s,'box',{lines,display});s.lastBox=tag;s.boxTime=Date.now()
      }
    }
   }catch{}
  }
  emit(s,'ping',{time:Date.now()})
 }
}
function receive(msg){
 const s=session;
 if(!s||!msg||msg.attempt!==s.attempt||s.failed)return;
 s.last=Date.now();
 switch(msg.type){
 case 'ready':
  if(msg.side!==1-s.me||msg.school!==s.opponent||msg.week!==s.week||msg.year!==s.year||msg.home!==s.home||msg.away!==s.away)
   return fail(s,'The coaches are on different fixtures. Reopen both team screens.');
  if(s.teamId===s.home&&!s.launched)emit(s,'start',{school:s.teamId});
  else if(s.teamId===s.away&&!s.launched)emit(s,'ready',{side:s.me,school:s.teamId,home:s.home,away:s.away,week:s.week,year:s.year});
  break;
 case 'start':
  if(s.teamId===s.away&&msg.school===s.opponent){launch(s);if(!s.failed)emit(s,'ack',{school:s.teamId})}
  break;
 case 'ack':
  if(s.teamId===s.home&&msg.school===s.opponent)launch(s);
  break;
 case 'engine':
  if(!['controls','events','state'].includes(msg.kind)||!msg.payload||typeof msg.payload!=='object')break;
  if(s.launched)deliver(s,msg);
  else if(s.backlog.length<64)s.backlog.push(msg);
  break;
 case 'box':
  if(s.launched&&s.teamId===s.away)try{s.stats=root.DCLineups?.showStats(msg.display);if(root.DCLineups?.applyBox(msg.lines))s.stats=true}catch{}
  break;
 case 'link':
  if(s.launched&&msg.state==='failed')fail(s,'Peer connection lost. Please retry.');
  break;
 case 'ping':emit(s,'pong',{time:msg.time});break;
 case 'pong':{
  const rtt=Date.now()-msg.time;
  if(s.launched&&Number.isSafeInteger(rtt)&&rtt>=0&&rtt<5000)engine().setNetworkRtt?.(rtt);
  break
 }
 case 'final':
  if(s.launched&&validScore(msg.score)){
   s.proposal={home:msg.score.home,away:msg.score.away};
   const b=msg.box;
   if(s.teamId===s.away&&!s.box&&b&&b.week===s.week&&b.year===s.year&&b.hostSchool===s.home&&b.roadSchool===s.away&&
      b.home===msg.score.home&&b.away===msg.score.away)s.box=approvedBox(s,msg.score,b.lines);
  }
  break;
 case 'quit':case 'error':fail(s,'The other coach left or could not start the game. Retry together.',false);break
 }
}
function set(cfg,transmit){
 if(!cfg?.active){leave();return {phase:'idle'}}
 const {home,away,me,week,year,teamId,attempt,path,opponent}=cfg;
 if(![0,1].includes(me)||![home,away,week,year].every(v=>Number.isSafeInteger(v)&&v>=0)||![home,away].includes(teamId)||
    ![home,away].includes(opponent)||opponent===teamId||!attempt||path!=='native')throw Error('That game is no longer scheduled.');
 if(session?.attempt===attempt){session.transmit=transmit;return status()}
 if(session)leave();
 const R=root.RBC27,m=R?.master();
 if(!m||+m.gmlstage!==1||+m.gmlmyteam_id!==teamId||+m.gmlweek!==week||+m.gmlyear!==year||
   R.online?.()||root.RBC27Online?.busy||root.RBC27Home?.state?.away||root.global?.gmlexhibition)
  throw Error('Return to your Dynasty team screen before opening Head 2 Head.');
 if(!engine()?.start||!engine().receive)throw Error('This release did not load Head 2 Head.');
 const s=session={me,home,away,teamId,week,year,opponent,attempt,transmit,send:msg=>emit(s,msg.type,msg),
  tx:0,rx:0,since:Date.now(),last:Date.now(),backlog:[]};
 s.activeIds=new Set();
 for(const school of [home,away]){
  const rows=cfg.rosters?.[school];
  if(Array.isArray(rows))for(const p of rows)if(p?.id!=null)s.activeIds.add(school+'/'+p.id);
 }
 watch();root.DCLineups?.arm({home,away,rosters:cfg.rosters});
 s.timer=setInterval(pulse,1000);pulse();
 return status()
}
function status(){
 const s=session;
 if(!s)return {phase:'idle'};
 const R=root.RBC27,c=R.controller?.(),g=engine();
 const out=(phase,reason='')=>({phase,reason,final:s.final||null,
  ...(s.final&&s.box&&s.box.home===s.final.home&&s.box.away===s.final.away?{box:s.box}:{}),proposal:s.proposal||null,lineups:root.DCLineups?.status?.()?.applied===true,seen:!!s.controller,
  link:s.launched?((s.tx&&s.rx?'Peer connected':'Connecting')+(root.DCLineups?.status?.()?.applied?' · Dynasty rosters':'')+(s.stats||s.lastBox?' · Player stats':'')):''});
 if(s.failed)return out('error',s.failed);
 if(s.final)return out('finished','Return to your school.');
 if(!s.launched)return out('connecting','Both coaches connected. Waiting for the game.');
 if(g?.active&&(fixture(s,c)||g.ready&&s.rx>0)){
  if(c)s.controller=c;
  if(R.matchEnd?.over?.(c))finish(s,result(s,c));
  if(s.final)return out('finished','Return to your school.');
  return out('playing','Head 2 Head · '+(g.authority?'Home':'Away'))
 }
 if(Date.now()-s.launchTime>60000&&!g?.ready||s.controller&&!g?.active){
  fail(s,'The scheduled game did not stay open. Rejoin together.');
  return out('error',s.failed)
 }
 return out('connecting','Loading the scheduled schools…')
}
// Adapter for the two public methods used by the original H2H lobby.
function startNativeMatch(w,cfg,post){
 const engine=w.RBC27H2HGameplay;
 const role=cfg.teamId===cfg.home?'host':'guest';
 const match={role,league:'college',hostTeam:cfg.home,guestTeam:cfg.away,
  hostUniform:0,guestUniform:1,hostName:'Home',guestName:'Away',
  settings:{quarters:2,evenTeams:false,difficulty:'medium'}};
 const transport={};
 function relay(key,args){
  let [msg,second]=args;
  if(typeof msg==='string'&&second&&typeof second==='object'&&['events','controls','state'].includes(msg))[msg,second]=[second,msg];
  const channel=typeof second==='string'&&['events','controls','state'].includes(second)?second:
   /control|input/i.test(key)?'controls':/state|frame|snapshot/i.test(key)?'state':'events';

  if(!msg||typeof msg!=='object')return false;
  return post(channel,msg)
 }
 for(const name of ['sendState','sendControl','sendControls','sendInput','sendEvent','sendEvents','send','sendSnapshot']){
  transport[name]=(...args)=>relay(name,args)
 }
 const link=transport;
 if(w.RBC27Home?.state?.visible)w.RBC27Home.close();
 const result=engine.start(match,link);
 if(result===false||engine.active&&!!engine.authority!==(role==='host'))throw Error('The game declined the scheduled role.');
 return result
}
root.DCDuel=Object.freeze({set,status,receive});
})(globalThis);
