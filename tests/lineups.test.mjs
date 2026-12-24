import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../src/lineups.js',import.meta.url),'utf8');
const player=(id,pos='QB',fields={})=>({
  name:'First Last'+id, id:String(id), pos, rbStrength:6, rbMaxStrength:9, rbSkill:7, rbStamina:8,
  rbSpeed:4, rbMaxSpeed:8, stats:{yards:201,games:2},careerStats:{yards:1005,games:15}, ...fields
});
const options={home:149,away:0,rosters:{
  0:[player(1),player(2,'RB',{injuredWeeks:2}),player(3,'WR',{rb_reserve:true})],
  149:[player(4,'QB',{rb_community_first:'Matt',rb_community_last:'Lee'}),player(5,'OLB'),player(6,'DB')]
}};
function arena({online=false,len=3,visible=true,home=149,away=0}={}){
  const make=()=>Array.from({length:len},(_,i)=>({fname:'Stock'+i,skill:5}));
  const m={gmlco_mode:1,gmlplayerteamindex:0,gmlroster:[{fname:'Coach QB'}],
    gmlstafflist:[{fname:'Coach'}],gmlteamlist:[{uid:String(home)},{uid:String(away)}]};
  const g={gmlexh_roster_p0:make(),gmlexh_roster_p1:make()};
  const state={ready:true,visible,away:null};
  const original=()=>12;
  const fill=()=>33;
  const api={active:online};
  const ctx=vm.createContext({global:g,RBC27H2HGameplay:api,
    RBC27:{master:()=>m,online:()=>api.active,bothHuman:()=>g.gmlexhibition&&m.gmlplayerteamindex===-1},
    RBC27Home:{get state(){return {...state}},open(){state.visible=true},close(){state.visible=false}},
    ds_list_size:l=>l.length,ds_list_find_value:(l,i)=>l[i],
    ds_map_find_value:(h,k)=>h[k],ds_map_exists:(h,k)=>Object.hasOwn(h,k),
    ds_map_set:(h,k,v)=>h[k]=v,ds_map_delete:(h,k)=>delete h[k],
    ds_exists:(h,t)=>t===2?Array.isArray(h):!!h&&typeof h==='object'&&!Array.isArray(h),
    rb_college_exh_rosters:original,RBC27CommunityRosters:{fillMatchList:fill},
    rb_college_exh_begin(){
      g.rbCollegeExhibitionSnapshot={...m};g.gmlexhibition=g.rbCollegeExhibition=true;
      g.gmlexh_fix={home_team:3,away_team:4};
    },
    rb_college_exh_exit(){
      Object.assign(m,g.rbCollegeExhibitionSnapshot);
      g.gmlexhibition=g.rbCollegeExhibition=false;g.rbCollegeExhibitionSnapshot=null;
      return 91;
    }});
  vm.runInContext(source,ctx);
  const run=(a=away,h=home)=>ctx.rb_college_exh_rosters(m,m,{uid:String(a)},{uid:String(h)});
  return {ctx,m,g,api,run,state,original,fill,L:ctx.DCLineups};
}
{
  const {L,ctx,m,g,api,run,fill,original}=arena({online:true});
  const before=structuredClone(g);
  assert.equal(L.startExhibition,undefined);
  L.arm(options);
  run(3,149);assert(!L.status().applied);assert.deepEqual(g,before);
  api.evenTeams=true;run();assert.match(L.status().reason,/Even/);assert.deepEqual(g,before);
  api.evenTeams=false;api.nflVenue=true;run();assert.match(L.status().reason,/College/);
  api.nflVenue=false;run(149,0);assert(L.status().applied);assert.equal(g.gmlexh_roster_p0[0].fname,'Matt');
  L.clear();assert.deepEqual(g,before);
  assert.equal(ctx.rb_college_exh_rosters,original);assert.equal(ctx.RBC27CommunityRosters.fillMatchList,fill);
  delete ctx.rb_college_exh_rosters;
  L.arm(options);
  assert.equal(ctx.RBC27CommunityRosters.fillMatchList(m,m,{uid:149},g.gmlexh_roster_p1),33);
  assert(!L.status().applied);assert.deepEqual(g,before);
  ctx.RBC27CommunityRosters.fillMatchList(m,m,{uid:0},g.gmlexh_roster_p0);
  assert(L.status().applied);L.clear();assert.deepEqual(g,before);
}
{
  const {L,ctx,m,g,run}=arena({online:true});
  const before=structuredClone(g),saved=structuredClone(m);
  L.arm(options);
  const put=ctx.ds_map_set;
  ctx.ds_map_set=(h,k,v)=>{if(k==='fname'&&v==='Matt')throw Error('refused');return put(h,k,v)};
  assert.equal(run(),12);assert(!L.status().applied);assert.deepEqual(g,before);
  ctx.ds_map_set=put;
  g.gmlexh_roster_p1[1]=m.gmlroster[0];
  run();assert.match(L.status().reason,/isolated/);assert.deepEqual(m,saved);
}
{
 const {L,run}=arena();L.arm(options);run();assert(!L.status().applied);
 assert.equal(L.startExhibition,undefined);
}
{
  const {L,g,run}=arena({online:true,len:2});
  L.arm(options);run();assert.match(L.status().reason,/slots/);
  const adjusted=structuredClone(options);adjusted.rosters[149][0].rb_reserve=1;
  L.arm(adjusted);run();assert(L.status().applied);
  assert.deepEqual(g.gmlexh_roster_p1.map(p=>p.rb_dynasty_id),['5','6']);
}
const files=['a','b'].map(f=>(process.env.CONNECTED_COACH_FIXTURES||'./sync')+'/'+f+'.rbc');
if(files.every(f=>existsSync(f))){
  const {readSave,unpack}=await import('../src/codec.js');
  const [left,right]=await Promise.all(files.map(f=>readSave(readFileSync(f))));
  const [away,home]=[left,right].map(d=>d.meta.teamId);
  const rosters=Object.fromEntries([left,right].map(d=>[d.meta.teamId,
    JSON.parse(unpack(d.fields['teamlist_'+d.meta.teamId]).rb_dynasty_roster)]));
  const {L,run,g}=arena({away,home,len:24,online:true});
  L.arm({home,away,rosters});run();assert(L.status().applied,L.status().reason);
  for(const [id,list] of [[away,g.gmlexh_roster_p0],[home,g.gmlexh_roster_p1]]){
    assert.equal(list.length,rosters[id].length);
    for(const [i,p] of list.entries()){
      assert.equal(p.rb_dynasty_id,rosters[id][i].id);
      assert.equal(p.rb_depth_pos,rosters[id][i].pos);
      assert.equal(p.stamina,rosters[id][i].rbStamina);
    }
  }
  console.log('Verified two full 24-player rosters from the local college examples.');
}
console.log('Native lineup adapter tests passed.');

{
 const home=arena({online:true}),visiting=arena({online:true});
 home.api.authority=true;visiting.api.authority=false;
 for(const side of [home,visiting]){side.L.arm(options);side.run()}
 const a=home.g.gmlexh_roster_p1[0],b=visiting.g.gmlexh_roster_p1[0];
 const snapshot=structuredClone(visiting.m);
 a.stat_attempts=2;a.stat_complete=1;a.stat_yards=8;
 const wire=structuredClone(home.L.box());assert(wire.length);
 assert(!home.L.applyBox(wire));assert(!visiting.L.box());
 assert(visiting.L.applyBox(wire));assert(visiting.L.applyBox(wire));
 assert.equal(b.stat_attempts,2);assert.equal(b.stat_complete,1);assert.equal(b.stat_yards,8);
 assert(!visiting.L.applyBox([[wire[0][0],12]]));
 assert(!visiting.L.applyBox([[wire[0][0],123456,...wire[0].slice(2)]]));
 assert.deepEqual(visiting.m,snapshot);
 visiting.L.clear();assert.equal(b.stat_attempts,undefined);assert(!visiting.L.applyBox(wire));
 console.log('Mirrored host QB attempts, completions and yardage in the guest match only.');
}

{
 const a=arena({online:true}),b=arena({online:true});
 a.api.authority=true;b.api.authority=false;
 const c={gmlpossession:0};
 const actor={gmloffense:1,gmlpmap:{fname:'Test',lname:'Quarterback',position:1,stat_attempts:3,stat_yards:13,morale:62}};
 const copy=structuredClone(actor);copy.gmlpmap.stat_attempts=0;copy.gmlpmap.morale=49;
 for(const team of [a,b]){
   team.ctx.rb_hud_draw_player=(c,other,x)=>[x.gmlpmap.stat_attempts,x.gmlpmap.morale];
   team.L.arm(options);team.run()
 }
 assert.deepEqual(a.ctx.rb_hud_draw_player(c,null,actor),[3,62]);
 assert(b.L.showStats(structuredClone(a.L.displayStats())));
 assert.deepEqual(b.ctx.rb_hud_draw_player(c,null,copy),[3,62]);
 assert.equal(copy.gmlpmap.stat_attempts,0);assert.equal(copy.gmlpmap.morale,49);
 assert.deepEqual(b.ctx.rb_hud_draw_player({gmlpossession:1},null,copy),[0,49]);
 b.L.clear();assert.deepEqual(b.ctx.rb_hud_draw_player(c,null,copy),[0,49]);
 console.log('Guest native banner displays host stats on matching active players only. Original maps restored after drawing.')
}


{
 const {ctx,api,g,L,run}=arena({online:true});
 api.authority=true;
 ctx.rb_hud_draw_player=()=>{};
 L.arm(options);run();
 const qb=g.gmlexh_roster_p1[0];
 qb.stat_attempts=13;qb.stat_complete=11;qb.stat_yards=124;
 // A genuine copy on the field may be the only map with a player's totals.
 const fieldCopy={...g.gmlexh_roster_p0[0],stat_attempts:3,stat_yards:44};
 ctx.rb_hud_draw_player({gmlpossession:0},null,{gmloffense:1,gmlpmap:fieldCopy});
 ctx.rb_hud_draw_player({gmlpossession:0},null,{gmloffense:1,gmlpmap:{...fieldCopy,rb_dynasty_id:'wrong',stat_yards:999}});
 const lines=structuredClone(L.finalRows()),totals=L.parseFinal(lines,149,0);
 assert.equal(totals.size,4);
 assert.equal(totals.get('149/4').yards,124);
 assert.equal(totals.get('0/1').yards,44);
 assert.equal(totals.get('149/5').games,1);
 assert(!totals.has('0/2')&&!totals.has('0/3'),'inactive athletes must be excluded');
 assert(!L.parseFinal([...lines,lines[0]],149,0));
 assert(!L.parseFinal(lines,10,20));
 assert(!L.parseFinal([[lines[0][0],2,...lines[0].slice(2)]],149,0));
 assert(!L.parseFinal([['149/4',1,-1,...lines[0].slice(3)]],149,0));
 L.clear();assert.equal(L.finalRows(),null);
}
