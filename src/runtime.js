;(function(){
'use strict';
const root=globalThis;
if(root.__connectedRuntime)return;
root.__connectedRuntime=true;
const boot=root.DynastyBoot,R=root.DCRecruit,W=root.DCWorld;
let id=null,slot=null,role=null,previous=null,stamp='',out=null,paired=false;
const active=()=>boot.active();
const manager=()=>{
 const m=root.RBC27?.master?.(),a=active();
 if(!m||!a||id===null||a.teamId!==id||slot!==a.slot)throw Error('Open your connected school in its original slot.');
 return m;
};
function status(){
 const a=active(),m=root.RBC27?.master?.();
 return {coach:a?boot.coach():null,ready:!!(root.RBC27Saves&&root.RBSaveStorage&&root.RBC27&&root.RBC27Home?.state?.ready!==false),a,stage:Number(m?.gmlstage),slots:boot.slots(),recruiting:!!root.RBC27Recruiting,defense:!!root.RBDefense,native:['start','receive','stop','switchDefender','callCoverage'].every(k=>typeof root.RBC27H2HGameplay?.[k]==='function')};
}
let detach=()=>{};
function fillNames(m){
 const api=root.RBC27Recruiting;
 if(!api||typeof api.schools!=='function'||api.schools.dcNames)return;
 const real=api.schools;
 function expanded(coach,inSeason){
  const data=real.apply(this,arguments);
  if(!inSeason||!Array.isArray(data)||coach!==m||id===null||+coach.gmlmyteam_id!==id)return data;
  const keys=new Set(data.map(o=>+o.uid));
  const all=data.slice(),get=root.ds_map_find_value;
  for(let i=0;i<root.ds_list_size(coach.gmlteamlist);i++){
   if(keys.has(i))continue;
   const entry=root.ds_list_find_value(coach.gmlteamlist,i);
   const name=get(entry,'name');
   if(typeof name!=='string'||+get(entry,'uid')!==i)continue;
   all.push({uid:i,name,tla:String(get(entry,'tla')||name),state:String(get(entry,'state')||''),prestige:+get(entry,'rb_nil_prestige')||50,needs:[],roster:[]});
  }
  return all
 }
 expanded.dcNames=true;
 if(Object.isFrozen(api))return;
 api.schools=expanded;
 detach=()=>{if(api.schools===expanded)api.schools=real}
}
function identify(opts){
 const a=active();
 if(!a||a.teamId!==opts.id||a.slot!==opts.slot)throw Error('Open the connected coach first.');
 id=a.teamId;slot=a.slot;role=opts.me;fillNames(manager());previous=null;stamp='';out=null;
 return status()
}
function read(){
 const m=manager(),year=+m.gmlyear,week=+m.gmlweek;
 const canRead=+m.gmlstage===1;
 const pool=R.read(m);
 const diff=R.delta(previous,pool);
 const tag=canRead?W.fingerprint(m):'';
 if(!tag&&!diff)return null;
 const world=tag&&tag!==stamp?W.read(m,{guest:role===1}):null;
 if(!world&&!diff)return null;
 if((!previous||previous.week!==week)&&!canRead)return null;
 out={tag,pool};
 return {teamId:id,year,week,world,pool:diff}
}
function apply({boards,world,year,week}){
 const m=manager();
 if(+m.gmlyear!==year||+m.gmlweek!==week)return {world:false,boards:false};
 let didWorld=false,didBoard=false;
 if(world&&+m.gmlstage===1){
  W.apply(m,world);stamp=W.fingerprint(m);didWorld=true
 }
 if(boards&&R.read(m)){
  R.apply(m,boards);didBoard=true
 }
 return {world:didWorld,boards:didBoard}
}
function settle(g){
 if(!g||paired||id===null||!active())return false;
 return root.DCSettle.apply(manager(),id,{...g,slot})
}
function challenge(cfg){
 if(cfg.active&&!paired){
  const m=manager();
  if(cfg.me!==role||cfg.teamId!==id||+m.gmlweek!==cfg.week||+m.gmlyear!==cfg.year)throw Error('Reopen the scheduled school.');
  const f=root.gml_Script_s_get_human_fixture_by_week(m,m,cfg.week);
  if(+root.ds_map_find_value(f,'home_team')!==cfg.home||+root.ds_map_find_value(f,'away_team')!==cfg.away)throw Error('The schedule is still syncing.');
 }
 if(!root.DCDuel)throw Error('Refresh the game to load Head 2 Head.');
 const state=root.DCDuel.set(cfg,data=>sendMatch(data));
 paired=cfg.active&&state.phase!=='idle';
 return state
}
let sendMatch=()=>{};
const api={
 status,identify,read,apply,settle,
 atTeamScreen:()=>Number(root.RBC27?.master?.()?.gmlstage)===1,
 bye:g=>!paired&&root.DCSettle.bye(manager(),id,{...g,slot}),
 snapshot:()=>boot.snapshot(),launch:v=>boot.launch(v.ini,v.id,v.recovery),save:()=>boot.checkpoint(id),
 ack:()=>{if(out?.pool)previous=out.pool;if(out?.tag)stamp=out.tag;out=null},
 disconnect:()=>{detach();id=slot=role=previous=out=null;stamp='';paired=false;root.DCDuel?.set({active:false},()=>{})},
 duel:challenge,duelStatus:()=>root.DCDuel.status()
};
root.CoachRuntime=Object.freeze({...api,
 bind:fn=>{sendMatch=fn},
 receive:data=>{if(paired)root.DCDuel.receive(data)},
 resync(){previous=null;stamp='';out=null}
});
})();
