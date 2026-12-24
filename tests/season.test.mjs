import assert from 'node:assert/strict';
import '../src/world-live.js';
const W=globalThis.DCWorld;
Object.assign(globalThis,{
  ds_list_size:x=>x.length,ds_list_find_value:(x,i)=>x[i],
  ds_map_find_value:(x,k)=>x[k],ds_map_set:(x,k,v)=>x[k]=v,ds_map_delete:(x,k)=>delete x[k],
  ds_map_exists:(x,k)=>Object.hasOwn(x,k),
  gml_Script_s_create_my_fixture_list:m=>m.gmlschedule.filter(x=>x.home_team>=0&&x.away_team>=0&&[x.home_team,x.away_team].includes(m.gmlmyteam_id)).map(g=>({...g,human_win:'unplayed'}))
});
const copy=structuredClone;
function manager(id,year=1) {
  const teams=Array.from({length:4},(_,uid)=>({uid,name:'School '+uid,conference:1,division:1,active:1,
    wins:0,losses:0,ties:0,wins_cnf:0,losses_cnf:0,wins_div:0,losses_div:0,ranking_pos:uid+1,ranking_points:80-uid,
    rb_dynasty_roster:JSON.stringify([{id:'p'+uid,name:'QB '+uid,pos:'QB',age:19,stats:{games:0},careerStats:{games:0},stars:3,injuredWeeks:0,customTest:true}])}));
  const schedule=[
    {week:1,home_team:0,away_team:1,cid:-4},{week:1,home_team:2,away_team:3,cid:-4},
    {week:2,home_team:-1,away_team:-1,cid:7,cat:'sf',home_src:'tm:best_1:1',away_src:'tm:best_2:1'},
    {week:2,home_team:-1,away_team:-1,cid:8,cat:'sf',home_src:'tm:best_1:2',away_src:'tm:best_2:2'},
    {week:3,home_team:-1,away_team:-1,cid:9,cat:'f',home_src:'tm:c_win:7',away_src:'tm:c_win:8'},
  ].map(g=>({...g,year,home_score:-1,away_score:-1}));
  const m={gmlco_mode:1,gmlyear:year,gmlweek:0,gmllast_week_regular:1,gmlmyteam_id:id,gmlschedule_seed:199+year,gmlstage:1,
    gmlteamlist:teams,gmlschedule:schedule,gmlstafflist:[],gmlroster:[{rb_dynasty_id:'p'+id,fname:'QB',lname:String(id),rb_depth_pos:'QB',season_games:0,age:19}]};
  m.gmlfixturelist=globalThis.gml_Script_s_create_my_fixture_list(m);
  return m;
}
const host=manager(0),guest=manager(1);
const readPair=()=>[W.read(host),W.read(guest,{guest:true})];
const managers=[host,guest];
let state=W.combine(...readPair());
assert.equal(W.meeting(state).week,1);
assert(W.canAdvance(state,{year:1,week:2}));
assert(!W.canAdvance(state,{year:2,week:0}));
function applyBoth(){
  for(const m of managers){W.apply(m,state);assert.equal(W.apply(m,state).changed,0);}
}
function score(g,h,a){g.home_score=h;g.away_score=a}
function seed(g,h,a){g.home_team=h;g.away_team=a}
applyBoth();
for(const m of managers){
  m.gmlweek=2;
  const game=m.gmlschedule;
  score(game[0],10,13);score(game[1],27,24);
  seed(game[2],0,2);seed(game[3],1,3);
  m.gmlfixturelist[0].rb_fixture_rewards_done=1;
}
state=W.combine(...readPair(),state,{score:[10,13]});applyBoth();
assert.equal(host.gmlfixturelist.length,2);
assert.equal(guest.gmlfixturelist.length,2);
assert.equal(host.gmlfixturelist[0].rb_fixture_rewards_done,1);
assert.equal(W.fixture(state,1).away_team,3);
assert.equal(W.meeting(state).played,true);
assert(!W.canAdvance(state,{year:2,week:0}));
for(const m of managers) {
  m.gmlweek=3;
  const game=m.gmlschedule;
  score(game[2],27,24);
  if(m===host){score(game[3],7,31);seed(game[4],0,3)}
  else{score(game[3],35,31);seed(game[4],2,1)}
  const team=m.gmlteamlist[3],players=JSON.parse(team.rb_dynasty_roster);
  players[0].injuredWeeks=m===guest?2:1;
  team.rb_dynasty_roster=JSON.stringify(players);
}
const stale=readPair();
state=W.combine(...stale,state);
const sameWeek=W.combine(stale[0],stale[1],state);
assert.equal(W.fixture(sameWeek,1,2).home_score,35);
assert.equal(W.meeting(sameWeek).week,3);
assert.equal(W.meeting(state).week,3);
assert.equal(W.meeting(state).played,false);
assert.equal(W.fixture(state,1,2).home_score,35);
applyBoth();
for(const m of managers){
 assert.equal(JSON.parse(m.gmlteamlist[3].rb_dynasty_roster)[0].injuredWeeks,2);
 assert.equal(JSON.parse(m.gmlteamlist[3].rb_dynasty_roster)[0].customTest,true);
 assert.equal(m.gmlfixturelist[2].home_team,0);
 assert.equal(m.gmlfixturelist[2].away_team,1);
 assert.equal(m.gmlteamlist[1].wins,2);
 assert.equal(m.gmlteamlist[1].wins_cnf,1);
 m.gmlweek=4;score(m.gmlschedule[4],42,37)
}
const beforeFinal=copy(state);
state=W.combine(...readPair(),state,{score:[42,37]});applyBoth();
assert.equal(W.meeting(state).played,true);
assert.equal(W.meeting(state).week,3);
assert.equal(+state.teams[1].losses,1);
assert.equal(+state.teams[0].wins,2);
assert.equal(+state.teams[0].losses_cnf,1);
assert.equal(+state.teams[0].wins_cnf,0);
assert.deepEqual(W.fixture(beforeFinal,0,3).home_score,-1);
Object.assign(host,manager(0,2));Object.assign(guest,manager(1,2));
guest.gmlschedule_seed=999;
state=W.combine(...readPair(),state);applyBoth();
assert.equal(state.year,2);assert.equal(state.week,0);
assert.equal(guest.gmlschedule_seed,201);
assert.equal(guest.gmlfixturelist.length,1);
assert.equal(W.meeting(state).week,1);
console.log('Passed Week 0 byes, postseason seeding, corrected semifinal winner, CPU roster injury, rematch, finals, conference records and Year 2 rollover.');
