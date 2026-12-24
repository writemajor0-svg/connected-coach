import assert from 'node:assert/strict'
import '../src/settle.js'

const settle=globalThis.DCSettle.apply
const g={year:1,week:2,hostSchool:195,roadSchool:149,home:14,away:31}

// Native list and map handles are numbers. Handle zero must remain usable.
function setup(id,score=g) {
  const refs=[]
  const save=row=>refs.push(row)-1
  const calls=[]
  const schedule={year:1,week:2,home_team:195,away_team:149,home_score:-1,away_score:-1}
  const sh=save(schedule)
  const unrelated={year:1,week:3,home_team:195,away_team:11,home_score:-1,away_score:-1}
  const fix={...schedule,human_win:'unplayed'}
  const fh=save(fix), ta=save({uid:'149'}), th=save({uid:'195'})
  const schools=[];schools[149]=ta;schools[195]=th
  const m={gmlyear:1,gmlweek:2,gmlstage:1,gmlmyteam_id:id,gmlco_mode:1,
    gmlplayerteamindex:9,gmllast_week_regular:14,gmlop_matchlength:0,
    gmlschedule:save([sh,save(unrelated)]),gmlteamlist:save(schools)}
  const expected=id===195 ? (score.home>score.away?'win':'loss') : (score.home>score.away?'loss':'win')
  Object.assign(globalThis,{
    RBC27:{master:()=>m,online:()=>false}, RBC27Online:{busy:false},
    DynastyBoot:{active:()=>({teamId:id,year:m.gmlyear,week:m.gmlweek,slot:1})},
    ds_map_find_value:(h,k)=>refs[h]?.[k],
    ds_map_set:(h,k,v)=>{refs[h][k]=v},
    ds_list_size:h=>refs[h].length,ds_list_find_value:(h,i)=>refs[h][i],
    __yy_gml_array_create:a=>a.slice(),
    gml_Script_s_get_team_by_id:(_,__,team)=>schools[team],
    gml_Script_s_get_human_fixture_by_week:(_,__,w)=>w===fix.week?fh:-4,
    gml_Script_s_do_schedule(a,b,flag){
      assert.equal(a,m);assert.equal(b,m);assert.equal(flag,false)
      assert.equal(settle(m,id,score),false,'reentrant callback')
      assert.equal(schedule.home_score,-1)
      assert.equal(fix.home_score,-1)
      assert.equal(fix.human_win,expected)
      assert.equal(fix.op_matchlength,0)
      assert.equal(m.gmlplayerteamindex,id===195?1:0)
      assert.deepEqual(m.gmlteam,[ta,th])
      assert.deepEqual(m.gmltscore,[score.away,score.home])
      assert.equal(m.gmlqtr_scores0.reduce((a,b)=>a+b,0),score.away)
      assert.equal(m.gmlqtr_scores1.reduce((a,b)=>a+b,0),score.home)
      calls.push('schedule')
      schedule.away_score=m.gmltscore[0];schedule.home_score=m.gmltscore[1]
    },
    gml_Script_s_update_human_fixtures(a,b){
      assert.equal(a,m);assert.equal(b,m)
      calls.push('fixtures')
      fix.away_score=schedule.away_score;fix.home_score=schedule.home_score
    },
    gml_Script_s_do_next_week(a,b){
      assert.equal(a,m);assert.equal(b,m)
      calls.push('advance')
      m.gmlweek++
    }
  })
  return {m,id,refs,calls,schedule,fix,unrelated,th}
}

for (const id of [149,195]) {
  for (const score of [g,{...g,home:35,homeQuarters:[14,7,7,7],awayQuarters:[10,7,7,7,0]}]) {
    const {m,calls,fix,unrelated}=setup(id,score)
    assert.equal(settle(m,id,score),true)
    assert.equal(settle(m,id,score),true)
    assert.equal(settle({...m},id,score),false,'a different manager is not active')
    const restored={...m}
    globalThis.RBC27.master=()=>restored
    assert.equal(settle(restored,id,score),true,'restored fixture does not advance twice')
    assert.deepEqual(calls,['schedule','fixtures','advance'])
    assert.equal(m.gmlweek,3)
    assert.equal(fix.home_score,score.home);assert.equal(fix.away_score,score.away)
    assert.equal(unrelated.home_score,-1)
    if (score.homeQuarters) assert.deepEqual(m.gmlqtr_scores1,[14,7,7,7,0])
    assert.throws(()=>settle(restored,id,{...score,away:30}),/different result/)
  }
}

for (const mutate of [
  o=>o.m.gmlstage=4, o=>o.m.gmlco_mode=0, o=>o.m.gmlweek=1,
  o=>o.m.gmlyear=2, o=>o.m.gmlmyteam_id=47, o=>o.m.gmlqb_mode=1,
  ()=>globalThis.RBC27.online=()=>true, ()=>globalThis.RBC27Online.busy=true,
  ()=>globalThis.DynastyBoot.active=()=>null
]) {
  const o=setup(149);mutate(o)
  assert.equal(settle(o.m,o.id,g),false)
  assert.deepEqual(o.calls,[])
  assert.equal(o.fix.human_win,'unplayed')
}

for (const mutate of [
  o=>o.schedule.away_team=7, o=>o.fix.home_team=8, o=>o.refs[o.th].uid='100',
  o=>o.unrelated.week=2, o=>o.schedule.home_score=12,
  o=>o.fix.human_win='win', ()=>globalThis.gml_Script_s_get_human_fixture_by_week=()=>-4,
  ()=>delete globalThis.gml_Script_s_do_next_week
]) {
  const o=setup(195);mutate(o)
  assert.throws(()=>settle(o.m,o.id,g))
  assert.deepEqual(o.calls,[])
  assert.equal(o.m.gmlteam,undefined)
}
{
  const o=setup(195)
  assert.equal(settle(o.m,o.id,{...g,slot:2}),false)
  for (const away of [-1,NaN,14,'31',1000,1.5]) assert.throws(()=>settle(o.m,o.id,{...g,away}))
  assert.throws(()=>settle(o.m,o.id,{...g,hostSchool:149,roadSchool:195}))
  assert.deepEqual(o.calls,[])
}
{
  const o=setup(195)
  Object.assign(o.schedule,{home_score:14,away_score:31})
  Object.assign(o.fix,o.schedule,{human_win:'loss'})
  assert.equal(settle(o.m,o.id,g),true)
  assert.deepEqual(o.calls,['advance'])
}
{
  const o=setup(149)
  globalThis.gml_Script_s_do_schedule=()=>{o.calls.push('failure');throw Error('Native failure')}
  assert.throws(()=>settle(o.m,o.id,g),/Native failure/)
  assert.throws(()=>settle(o.m,o.id,g),/Native failure/)
  assert.deepEqual(o.calls,['failure'])
}
{
  const o=setup(149)
  globalThis.gml_Script_s_do_next_week=()=>o.calls.push('pending')
  assert.equal(settle(o.m,o.id,g),false)
  assert.equal(settle(o.m,o.id,g),false)
  o.m.gmlweek++
  assert.equal(settle(o.m,o.id,g),true)
  assert.deepEqual(o.calls,['schedule','fixtures','pending'])
}
console.log('Passed both local roles, replay, reload, delayed advance, eligibility and native call failure safeguards.')

const {bye}=globalThis.DCSettle
const opener={year:1,slot:1,home:195,away:149}
function preseason(id=195) {
  const o=setup(id)
  const {m,refs,calls,fix,schedule}=o
  m.gmlweek=0
  fix.week=schedule.week=1
  delete fix.year // native fixtures don't carry the schedule year
  const put=row=>refs.push(row)-1
  m.gmlfixturelist=put([refs.indexOf(fix)])
  const cpu={year:1,week:0,home_team:84,away_team:287,home_score:-1,away_score:-1}
  refs[m.gmlschedule].push(put(cpu))
  globalThis.gml_Script_s_do_schedule=(a,b,flag)=>{
    assert.equal(a,m);assert.equal(b,m);assert.equal(flag,false)
    assert.equal(m.gmlweek,0)
    assert.equal(bye(m,id,opener),false,'do not re-enter native simulation')
    calls.push('cpu')
    cpu.home_score=8;cpu.away_score=18
  }
  return {...o,cpu,put}
}
for (const id of [149,195]) {
  const {m,calls,schedule,fix,cpu}=preseason(id)
  assert.equal(bye(m,id,opener),true)
  assert.equal(bye(m,id,opener),true,'already at Week 1')
  assert.equal(m.gmlweek,1)
  assert.deepEqual(calls,['cpu','fixtures','advance'])
  assert.equal(cpu.home_score,8)
  assert.equal(fix.human_win,'unplayed')
  assert.equal(fix.home_score,-1);assert.equal(schedule.away_score,-1)
  assert.equal(m.gmltscore,undefined)
  assert.equal(m.gmlteam,undefined)
}
for (const mutate of [
  o=>o.m.gmlstage=4, o=>o.m.gmlco_mode=0, o=>o.m.gmlweek=2, o=>o.m.gmlyear=2,
  o=>o.m.gmlmyteam_id=149, ()=>globalThis.RBC27Online.busy=true,
  ()=>globalThis.DynastyBoot.active=()=>null, ()=>globalThis.RBC27.master=()=>null,
  ()=>delete globalThis.DynastyBoot
]) {
  const o=preseason();mutate(o)
  assert.equal(bye(o.m,o.id,opener),false)
  assert.deepEqual(o.calls,[])
}
{
  const {m,id,calls}=preseason()
  assert.equal(bye(m,id,{...opener,slot:2}),false)
  assert.equal(bye(m,id,{...opener,year:2}),false)
  assert.equal(bye(m,id,{...opener,slot:null}),false)
  for (const change of [{home:149,away:195},{away:4},{week:2},{played:true}])
    assert.throws(()=>bye(m,id,{...opener,...change}))
  assert.deepEqual(calls,[])
}
for (const mutate of [
  o=>o.cpu.away_team=149, o=>o.cpu.home_team=195, o=>o.cpu.home_score=7,
  o=>o.schedule.year=2, o=>o.schedule.home_score=4, o=>o.fix.away_score=20,
  o=>o.fix.human_win='win', o=>o.fix.away_team=173, o=>o.unrelated.week=1,
  o=>o.refs[o.m.gmlfixturelist].push(o.put({...o.fix,week:0})),
  o=>o.refs[o.m.gmlfixturelist].push(o.put({...o.fix})),
  o=>o.refs[o.m.gmlschedule].push(o.put({...o.cpu,home_team:3,away_team:4,home_score:3,away_score:0})),
  o=>globalThis.gml_Script_s_get_human_fixture_by_week=()=>o.refs.indexOf(o.fix),
  ()=>delete globalThis.gml_Script_s_update_human_fixtures
]) {
  const o=preseason();mutate(o)
  assert.throws(()=>bye(o.m,o.id,opener))
  assert.deepEqual(o.calls,[])
  assert.equal(o.m.gmlweek,0)
}
{
  const {m,id,calls,cpu}=preseason()
  cpu.home_score=8;cpu.away_score=18
  assert.equal(bye(m,id,opener),true)
  assert.deepEqual(calls,['advance'],'do not simulate completed CPU games again')
}
{
  const {m,id,calls}=preseason()
  globalThis.gml_Script_s_do_next_week=()=>calls.push('pending')
  assert.equal(bye(m,id,opener),false)
  assert.equal(bye(m,id,opener),false)
  m.gmlweek=1
  assert.equal(bye(m,id,opener),true)
  assert.deepEqual(calls,['cpu','fixtures','pending'])
}
for (const failure of ['unfinished','played','skipped','exception']) {
  const {m,id,calls,schedule}=preseason()
  if (failure==='unfinished') globalThis.gml_Script_s_do_schedule=()=>calls.push('incomplete')
  if (failure==='played') globalThis.gml_Script_s_update_human_fixtures=()=>{schedule.away_score=7}
  if (failure==='skipped') globalThis.gml_Script_s_do_next_week=()=>{calls.push('skip');m.gmlweek=2}
  if (failure==='exception') globalThis.gml_Script_s_do_schedule=()=>{calls.push('error');throw Error('simulation failed')}
  assert.throws(()=>bye(m,id,opener),/Reopen the last saved Dynasty/)
  const once=calls.slice()
  assert.throws(()=>bye(m,id,opener),/Reopen the last saved Dynasty/)
  assert.deepEqual(calls,once,'never retry a partially completed native operation')
  assert.equal(m.gmlweek,failure==='skipped'?2:0)
}
console.log('Passed shared Week 0 byes, exact Week 1 fixtures, slot guards, partial simulation, replay and skipped-week detection.')

await import('../src/lineups.js')
const statNames='games attempts complete yards longest touchdowns fumbles int sacks tackles rush_attempts rush_yards rush_longest rush_touchdowns return_yards return_longest return_tds return_attempts attempts_XP complete_XP'.split(' ')
function statSetup(id){
  const o=setup(id),{m,refs}=o
  const put=x=>refs.push(x)-1
  const owner=refs[refs[m.gmlteamlist][id]]
  const rival=refs[refs[m.gmlteamlist][id===149?195:149]]
  const qb={teamid:String(id),rb_dynasty_id:'qb',season_games:2,career_games:11,stat_attempts:6,season_attempts:9,
    career_attempts:35,stat_yards:98,season_yards:203,career_yards:704,stat_longest:35,season_longest:42,career_longest:61,
    stat_rush_yards:14,season_rush_yards:10,career_rush_yards:140,rb_reserve:0}
  const wr={teamid:id,rb_dynasty_id:'wr',season_games:1,career_games:25,stat_yards:31,season_yards:100,career_yards:675}
  const inactive={teamid:id,rb_dynasty_id:'bench',season_games:1,career_games:1,rb_reserve:1}
  m.gmlroster=put([put(wr),put(inactive),put(qb)])
  owner.rb_dynasty_roster=JSON.stringify([
    {id:'qb',stats:{games:2,yards:120},careerStats:{games:8,yards:600},unchanged:true},
    {id:'wr',stats:{games:1,yards:100},careerStats:{games:25,yards:675}},
    {id:'bench',stats:{games:1},careerStats:{games:1}}
  ])
  rival.rb_dynasty_roster='unchanged'
  const data=(team,uid,stats)=>[team+'/'+uid,...statNames.map(k=>k==='games'?1:stats[k]||0)]
  const box={...g,lines:[data(id,'qb',{attempts:12,complete:9,yards:151,longest:49,rush_yards:-6}),
    data(id,'wr',{yards:19}),data(id===149?195:149,'qb',{attempts:10,yards:237})]}
  return {...o,qb,wr,inactive,owner,rival,box}
}
for(const id of [149,195]){
  const {m,owner,rival,qb,wr,inactive,box}=statSetup(id)
  const score={...g,box}
  const advance=globalThis.gml_Script_s_do_next_week
  globalThis.gml_Script_s_do_next_week=(...args)=>{
    // A native rollup also adds the final line. The matching absolute
    // targets should prevent doubling and preserve unrelated updates.
    qb.season_games++;qb.career_games++
    qb.season_yards+=qb.stat_yards;qb.career_yards+=qb.stat_yards
    const rows=JSON.parse(owner.rb_dynasty_roster)
    rows[0].stats.yards+=qb.stat_yards;rows[0].condition=78
    owner.rb_dynasty_roster=JSON.stringify(rows)
    advance(...args)
  }
  assert.equal(settle(m,id,score),true)
  assert.equal(settle(m,id,score),true)
  const restored={...m};globalThis.RBC27.master=()=>restored
  assert.equal(settle(restored,id,score),true)
  assert.equal(qb.season_games,3);assert.equal(qb.career_games,12)
  assert.equal(qb.season_attempts,21);assert.equal(qb.career_attempts,47)
  assert.equal(qb.stat_yards,151);assert.equal(qb.season_yards,354);assert.equal(qb.career_yards,855)
  assert.equal(qb.season_longest,49);assert.equal(qb.career_longest,61)
  assert.equal(qb.season_rush_yards,4);assert.equal(qb.career_rush_yards,134)
  assert.equal(wr.stat_yards,19);assert.equal(wr.season_yards,119);assert.equal(wr.career_yards,694)
  assert.equal(inactive.season_games,1);assert.equal(rival.rb_dynasty_roster,'unchanged')
  const [row]=JSON.parse(owner.rb_dynasty_roster)
  assert.equal(row.stats.games,3);assert.equal(row.careerStats.games,9)
  assert.equal(row.stats.yards,271);assert.equal(row.careerStats.yards,751)
  assert.equal(row.rb_last_match_stamp,'1:2')
  assert.equal(row.lastGame.stats.rush_yards,-6)
  assert(row.unchanged);assert.equal(row.condition,78)
}
for(const corrupt of [
 o=>o.box.home++,o=>o.box.week++,o=>o.box.year++,o=>o.box.hostSchool=7,
 o=>o.box.lines.push(o.box.lines[0]),o=>o.box.lines[0][0]='195/unknown',
 o=>o.box.lines[0][0]='195/bench',o=>o.box.lines[0][1]=2,
 o=>o.box.lines[0][2]=-1,o=>o.box.lines[0][4]=1e10,o=>o.box.lines[0][3]=NaN,
 o=>o.box.lines[0].pop(),o=>o.qb.teamid=149,o=>o.wr.rb_dynasty_id='qb',
 o=>{const r=JSON.parse(o.owner.rb_dynasty_roster);r[0].rb_last_match_stamp='1:2';o.owner.rb_dynasty_roster=JSON.stringify(r)}
]){
 const o=statSetup(195);corrupt(o)
 const state=()=>structuredClone([o.qb,o.wr,o.inactive,o.owner,o.rival])
 const before=state()
 assert.equal(settle(o.m,o.id,{...g,box:o.box}),true)
 assert.deepEqual(state(),before)
}
{
 const o=statSetup(195)
 const previous=globalThis.ds_map_set
 globalThis.ds_map_set=(h,key,value)=>{if(key==='season_yards')throw Error('read only');previous(h,key,value)}
 const before=structuredClone([o.qb,o.wr,o.owner])
 assert.equal(settle(o.m,o.id,{...g,box:o.box}),true)
 assert.deepEqual([o.qb,o.wr,o.owner],before)
}
console.log('Passed owner-only box scores, independent native and dynasty baselines, exact-once rollups, guarded retries and invalid stat rejection.')
