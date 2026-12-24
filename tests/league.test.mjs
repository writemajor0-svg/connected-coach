// Pure two-seat integration tests for the actual host authority. No server,
// browser storage, third-party code, or saved game data is required.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {openLeague} from '../src/league.js';
import '../src/world-live.js';
import '../src/recruit-live.js';
const W=globalThis.DCWorld;
const clone=structuredClone;
const project={w:0,b:0,turn:0};
const ready={ready:true,path:'native'};

async function league(notifier){
  // Mirror IndexedDB's asynchronous commit and detached reads. Reopening
  // abandons all in-memory state and reads the durable records from scratch.
  const disk=new Map(),events=[];
  let busy=false,failNext=false,api;
  const store={
    async read(){return clone(disk)},
    async write(changes){
      assert.equal(busy,false,'host started two writes at once');
      busy=true;
      try{
        await new Promise(done=>setImmediate(done));
        if(failNext){failNext=false;throw Error('Storage full')}
        for(const [key,value] of clone(changes))value===null?disk.delete(key):disk.set(key,value);
      }finally{busy=false}
    }
  };
  async function restart(){
    api=await openLeague(store,rev=>{
      assert.equal(disk.get('state').rev,rev,'published before commit');
      assert.equal(rev,events.length+1,'revision skipped or replayed');
      events.push(rev);
      return notifier?.(rev);
    });
  }
  await restart();
  const call=(me,op,value)=>api(me,op,clone(value));
  return {call,restart,events,fail(){failNext=true},
    status:(me=0)=>call(me,'status'),
    read:(me=0,q=project)=>call(me,'project',q),
    both:(op,values)=>Promise.all(values.map((value,i)=>call(i,op,value)))};
}
function synthetic(week=0,year=1) {
  const teams=Object.fromEntries(['North','South','East','West'].map((name,uid)=>[uid,{
    uid,name,tla:name[0],conference:1,division:0,active:1,wins:0,losses:0,ties:0,ranking_pos:uid+1,ranking_points:80-uid
  }]));
  // Two CPU opponents, no initial meeting between the schools. In Week 2
  // the guest hosts, exercising both seat and venue ordering independently.
  const schedule=[[1,0,2],[1,3,1],[2,3,0],[2,1,2]].map(([week,home_team,away_team])=>
    ({year,week,home_team,away_team,cid:-4,home_score:-1,away_score:-1}));
  return {year,week,last:2,seed:410+year,teams,schedule,playoffs:[]};
}
function view(world,id,week=world.week){
  const {last,seed,teams,year,schedule,playoffs}=clone(world);
  const roster=world.rosters?.[id]??[{id:'player'+id,name:'Player '+id,pos:'QB',rbSpeed:5}];
  return {year,week,last,seed,teamId:id,team:teams[id].name,teams,playoffs,roster:clone(roster),
    schedule:id?schedule.filter(g=>g.home_team===id||g.away_team===id):schedule};
}
function report(world,scheduleVersion=0,pool=null){
  const {teamId,week,year}=world;
  return {teamId,week,year,scheduleVersion,world,pool};
}
function boards(team,interest=56,status=0){
  return {v:1,team,year:1,week:0,tick:0,spent:10,rows:[{
    id:30,name:'A. Player',pos:'WR',stars:4,st:1,bars:[4,3,5,6],pots:[5,7,8,9],prefs:[],
    status,to:status?team:-1,suitors:[],booked:[],cpuVisit:[],out:[],board:1,user:interest,hours:10
  }]};
}
async function startRoom(){
  const room=await league(),base=synthetic();
  await room.call(0,'create',{teamId:0,team:'North',schools:[{id:1,name:'South'}]});
  await room.call(1,'claim',{id:1,first:'Jamie',last:'West'});
  await room.call(0,'seed','[savegame]\n'+'s'.repeat(140));
  await room.both('frame',[0,1].map(id=>report(view(base,id),0,boards(id))));
  return room;
}
function checkpoint(id,week=0){
  return {when:100+week,ini:'[savegame]\nmyteam_id="'+id+'"\nyear=1\nweek='+week+'\nstage=1\n'};
}

test('one host, one exclusive guest claim, private checkpoints and durable revisions',async()=>{
  const room=await league();
  const {call,status}=room;
  await assert.rejects(call(1,'create',{}));
  await assert.rejects(call(2,'status'));
  await call(0,'create',{teamId:0,team:'North',schools:[{id:1,name:'South'},{id:2,name:'East'}]});
  await assert.rejects(call(0,'schools'));
  assert.equal((await call(1,'schools')).length,2);
  await assert.rejects(call(1,'claim',{id:0,first:'Jamie',last:'West'}));
  const results=await Promise.allSettled([1,2].map(id=>call(1,'claim',{id,first:'Jamie',last:'West'})));
  assert.deepEqual(results.map(r=>r.status),['fulfilled','rejected']);
  assert.equal((await status()).teams[1].id,1);
  await assert.rejects(call(1,'seed','x'.repeat(160)));
  const seed='[savegame]\n'+'a'.repeat(150);
  await call(0,'seed',seed);
  await room.restart();
  assert.equal(await call(1,'seed'),seed);
  await assert.rejects(call(0,'seed'));
  await assert.rejects(call(1,'frame',report(view(synthetic(),0))));
  await room.both('frame',[0,1].map(id=>report(view(synthetic(),id))));
  assert.equal((await status()).playing,true);
  await assert.rejects(call(1,'seed'));
  await assert.rejects(call(1,'unpair'));
  await assert.rejects(call(1,'checkpoint',checkpoint(0)));
  await assert.rejects(call(0,'checkpoint',checkpoint(0,1)));
  await room.both('checkpoint',[checkpoint(0),checkpoint(1)]);
  await room.restart();
  for(const i of [0,1]){
    assert.deepEqual(await call(i,'checkpoint'),checkpoint(i));
    assert.equal((await status(i)).backup,true);
    assert.equal((await status(i)).me,i);
  }
  assert.equal((await status()).rev,room.events.length);
});

test('checkpoint recovery follows each seat across a pending week and a host restart',async()=>{
  for(const first of [0,1]){
    const second=1-first,room=await startRoom();
    await room.both('checkpoint',[checkpoint(0),checkpoint(1)]);
    const step=i=>room.call(i,'frame',report(view(synthetic(),i,1)));
    await step(first);
    await room.restart();
    assert.equal((await room.status(first)).backup,false);
    assert.equal(await room.call(first,'checkpoint'),null);
    assert.equal((await room.status(second)).backup,true);
    assert.deepEqual(await room.call(second,'checkpoint'),checkpoint(second));
    await assert.rejects(room.call(first,'checkpoint',checkpoint(first)));
    await room.call(first,'checkpoint',checkpoint(first,1));
    await step(second);
    await room.restart();
    assert.equal((await room.status(second)).backup,false);
    assert.equal(await room.call(second,'checkpoint'),null);
    assert.equal((await room.status(first)).backup,true);
    assert.deepEqual(await room.call(first,'checkpoint'),checkpoint(first,1));
    await room.call(second,'checkpoint',checkpoint(second,1));
    await room.restart();
    for(const i of [0,1])assert.deepEqual(await room.call(i,'checkpoint'),checkpoint(i,1));
  }
});

test('lost sync and async notifications cannot invalidate either committed action',async()=>{
  const room=await league(rev=>{
    if(rev===1)throw Error('Host notice lost');
    return Promise.reject(Error('Guest notice lost'));
  });
  const created=await room.call(0,'create',{teamId:0,team:'North',schools:[{id:1,name:'South'}]});
  assert.equal(created.rev,1);
  const claimed=await room.call(1,'claim',{id:1,first:'Jamie',last:'West'});
  assert.equal(claimed.rev,2);
  await room.restart();
  assert.equal((await room.status()).teams[1].id,1);
  assert.equal((await room.status(1)).rev,2);
  assert.deepEqual(room.events,[1,2]);
});

test('simultaneous recruiting and roster edits preserve both owners and agree on one commitment',async()=>{
  const room=await startRoom();
  const initial=await room.read();
  assert.equal((await room.status()).contested,1);
  const reports=[0,1].map(i=>{
    const side=view(initial.world,i);
    side.roster[0].rbSpeed=8+i;
    side.teams[1-i].wins=77; // a stale local simulation of the other school
    return report(side,0,boards(i,70+i,1));
  });
  await room.both('frame',reports);
  const data=await room.read(1);
  assert.deepEqual(data.boards.map(b=>b.rows[0].to),[1,1]);
  assert.deepEqual((await room.status()).signed,[0,1]);
  assert.deepEqual([0,1].map(i=>data.world.rosters[i][0].rbSpeed),[8,9]);
  assert.deepEqual([0,1].map(i=>data.world.teams[i].wins),[0,0]);
  const unchanged=await room.read(0,{w:data.w,b:data.b,turn:100});
  assert.equal(unchanged.world,null);assert.equal(unchanged.boards,null);
  const rev=(await room.status()).rev;
  await assert.rejects(room.call(0,'frame',{...reports[0],pool:boards(1)}));
  assert.equal((await room.status()).rev,rev);
  await room.restart();
  assert.deepEqual(await room.read(),data);
});

test('failed schedule write rolls back, retry commits once and stale schedules cannot overwrite it',async()=>{
  const room=await startRoom();
  const before=await room.read();
  assert.deepEqual((await room.status()).choices,[1,2]);
  await room.call(0,'vote',{week:2});
  room.fail();
  await assert.rejects(room.call(1,'vote',{week:2}),/Storage full/);
  assert.deepEqual((await room.status()).votes,[2,0]);
  assert.deepEqual(await room.read(),before);
  await room.restart();
  const voted=await room.call(1,'vote',{week:2});
  assert.equal(voted.scheduleVersion,1);
  assert.deepEqual([voted.match.week,voted.match.home,voted.match.away],[2,1,0]);
  await assert.rejects(room.call(1,'frame',report(view(before.world,1),0)));
  await assert.rejects(room.call(0,'vote',{week:2}));
  assert.equal((await room.status()).rev,voted.rev);
});

test('opening byes preserve pairing, and abandoning an attempt invalidates its room ID',async()=>{
  const room=await startRoom();
  await room.both('vote',[{week:1},{week:1}]);
  await room.both('huddle',[ready,ready]);
  const pending=await room.status();
  assert.ok(pending.opening&&pending.attempt);
  assert.equal(pending.roomId,null);
  const {world}=await room.read();
  await room.both('frame',[0,1].map(i=>report(view(world,i,1),1)));
  const week1=await room.status();
  assert.equal(week1.week,1);
  assert.equal(week1.roomId,pending.attempt);
  await room.call(0,'unpair');
  const left=await room.status();
  assert.equal(left.roomId,null);assert.deepEqual(left.huddle,[false,false]);
  await room.both('huddle',[ready,ready]);
  assert.notEqual((await room.status()).roomId,week1.roomId);
  await assert.rejects(room.call(1,'confirm',{roomId:week1.roomId,home:24,away:21}));
});

test('guest first, restart midweek, conflicting scores, retry after storage failure and next season',async()=>{
  const room=await startRoom();
  const {call,status}=room;
  await room.both('vote',[{week:2},{week:2}]);
  const initial=(await room.read()).world;
  function week2(id){
    const s=view(initial,id,2);
    for(const g of s.schedule)if(g.week===1){
      g.home_score=id?13:27;g.away_score=id?20:3;
    }
    return report(s,1);
  }
  const waiting=await call(1,'frame',week2(1));
  assert.equal(waiting.week,0);assert.deepEqual(waiting.done,[0,102]);
  await call(1,'checkpoint',checkpoint(1,2));
  await room.restart();
  assert.deepEqual((await status()).done,[0,102]);
  assert.deepEqual(await call(1,'checkpoint'),checkpoint(1,2));
  await assert.rejects(call(0,'frame',report(view(initial,0,1),1)));
  await assert.rejects(call(1,'frame',report(view(initial,1),1)));
  await call(0,'frame',week2(0));
  const week2World=(await room.read()).world;
  assert.equal(W.fixture(week2World,0,1).home_score,27);
  assert.equal(W.fixture(week2World,1,1).away_score,20);
  await assert.rejects(call(1,'frame',week2(0)));
  await assert.rejects(call(0,'frame',report(view(initial,0),1)));
  const after=[0,1].map(i=>{
    const s=view(week2World,i,3);
    for(const g of s.schedule)if(g.week===2){
      g.home_score=i?17:10;g.away_score=i?0:33;
    }
    return report(s,1);
  });
  await assert.rejects(call(0,'frame',after[0]));
  await room.both('huddle',[ready,ready]);
  const {roomId}=await status();
  const final={roomId,home:28,away:17};
  await assert.rejects(call(0,'confirm',{...final,away:28}));
  await call(1,'confirm',final);
  await assert.rejects(call(1,'frame',after[1]));
  const dispute=await call(0,'confirm',{...final,away:14});
  assert.equal(dispute.disputed,true);assert.equal(dispute.score,null);
  await room.restart();
  assert.deepEqual((await status()).proposal,{home:28,away:17});
  const approved=await call(0,'confirm',final);
  assert.deepEqual(approved.score,{week:2,home:28,away:17});
  await assert.rejects(call(1,'confirm',{...final,home:7}));
  await call(1,'frame',after[1]);
  const pending=await status();
  room.fail();
  await assert.rejects(call(0,'frame',after[0]),/Storage full/);
  assert.deepEqual(await status(),pending);
  await room.restart();
  const advanced=await call(0,'frame',after[0]);
  assert.equal(advanced.week,3);
  assert.deepEqual(advanced.done,[0,0]);
  assert.equal(advanced.roomId,null);
  assert.deepEqual(advanced.lastFinal,{year:1,week:2,homeId:1,awayId:0,home:28,away:17});
  await assert.rejects(call(1,'confirm',final));
  const saved=await room.read();
  assert.deepEqual(W.meeting(saved.world),{week:2,home:1,away:0,scoreHome:28,scoreAway:17,played:true});
  assert.deepEqual(advanced.overview.map(t=>t.record),[[1,1,0],[2,0,0]]);
  // One side can change a lineup immediately even while the other report
  // still has a stale locally simulated score cached at the host.
  const edit=view(saved.world,1);
  edit.roster[0].rbSpeed=10;
  await call(1,'frame',report(edit,1));
  assert.equal((await room.read()).world.rosters[1][0].rbSpeed,10);
  await room.both('frame',[0,1].map(i=>report(view(synthetic(0,2),i),1)));
  await room.restart();
  const next=await status();
  assert.equal(next.year,2);assert.equal(next.week,0);assert.equal(next.match,null);
  assert.equal(next.prospects,0);
  assert.deepEqual(next.overview.map(t=>t.record),[[0,0,0],[0,0,0]]);
});

// Optional integration. CONNECTED_COACH_FIXTURES points to an external
// directory containing a.rbc (host), a2.rbc and t2.rbc (both in Week 2).
const exportFolder=process.env.CONNECTED_COACH_FIXTURES;
if(exportFolder)test('two real save views, a full league projection, confirmed head-to-head and reconnect',async()=>{
  const {localPair,mockHandles}=await import('./fixtures.mjs');
  const {schools,seed,start,after}=await localPair(exportFolder);
  mockHandles();
  const room=await league();
  const {call,status}=room;
  const readPair=clients=>clients.map((m,i)=>W.read(m,{guest:i===1}));
  const initial=readPair(start);
  const ids=initial.map(v=>v.teamId);
  await call(0,'create',{teamId:ids[0],team:initial[0].team,schools});
  assert.ok((await call(1,'schools')).every(t=>t.id!==ids[0]));
  await call(1,'claim',{id:ids[1],first:'Visiting',last:'Coach'});
  await call(0,'seed',seed);
  await room.restart();
  assert.ok(await call(1,'seed')===seed,'guest seed must survive reopening');
  await room.both('frame',initial.map(s=>report(s)));
  const setup=await status();
  assert.equal(setup.playing,true);
  assert.deepEqual(setup.overview.map(row=>row.players),[24,24]);
  assert.ok(setup.choices.includes(2));
  await room.both('vote',[{week:2},{week:2}]);
  const selected=(await room.read()).world;
  assert.equal(Object.keys(selected.teams).length,703);
  assert.equal(selected.schedule.length+selected.playoffs.length,3841);
  const match=W.meeting(selected);
  assert.equal(match.week,2);
  for(const m of start){
    W.apply(m,selected);
    const g=m.gmlfixturelist.find(g=>+g.week===2);
    assert.equal(+g.home_team,match.home);
    assert.equal(+g.away_team,match.away);
  }
  // The recorded Week 2 exports predate this schedule vote. Project the
  // unplayed schedule only, preserving every real completed game.
  for(const m of after){
    const future=selected.schedule.filter(g=>+g.week>=2);
    let index=0;
    m.gmlschedule=m.gmlschedule.map(g=>+g.week>=2&&+g.week<=selected.last?clone(future[index++]):g);
    assert.equal(index,future.length);
  }
  const reports=readPair(after).map(s=>report(s,1));
  const first=await call(0,'frame',reports[0]);
  assert.deepEqual(first.done,[102,0]);
  await room.restart();
  const joined=await call(1,'frame',reports[1]);
  assert.equal(joined.week,2);
  const {world}=await room.read(1);
  const before=W.fixture(reports[0].world,ids[0],1);
  assert.ok(before&&+before.home_score>=0&&+before.away_score>=0);
  assert.equal(W.fixture(world,ids[0],1).home_score,before.home_score);
  assert.equal(W.fixture(world,ids[0],1).away_score,before.away_score);
  assert.equal(W.fixture(world,ids[1],1),null);
  assert.equal(world.rosters[ids[0]][0].stats.yards,after[0].gmlroster[0].stat_yards);
  assert.equal(Object.keys(world.cpu).length,701);
  const lightweight=await room.read(1,{...project,turn:102});
  assert.equal(lightweight.world.cpu,undefined);
  for(const m of after){
    W.apply(m,world);
    assert.equal(W.apply(m,world).changed,0);
  }
  for(let i=0;i<after[0].gmlteamlist.length;i++){
    const a=after[0].gmlteamlist[i],b=after[1].gmlteamlist[i];
    assert.ok(a.rb_dynasty_roster===b.rb_dynasty_roster,'CPU and human rosters must converge');
    assert.equal(+a.wins,+b.wins);assert.equal(+a.losses,+b.losses);
  }
  await room.both('huddle',[ready,ready]);
  const {roomId}=await status();
  const final={roomId,home:14,away:31};
  await room.both('confirm',[final,final]);
  // Simulate a native report mismatch on purpose. Both schools already
  // acknowledged the same online result, which must take precedence.
  for(const [i,m] of after.entries()){
    m.gmlweek=3;
    for(const g of m.gmlschedule)if(+g.week===2){
      g.home_score=i?17:21;g.away_score=i?3:7;
    }
  }
  await room.both('frame',readPair(after).map(s=>report(s,1)));
  await room.restart();
  const finalState=await status(),saved=(await room.read()).world;
  assert.equal(finalState.week,3);
  assert.deepEqual(W.meeting(saved),{...match,played:true,scoreHome:14,scoreAway:31});
  assert.equal(+saved.teams[match.away].wins,+world.teams[match.away].wins+1);
  assert.equal(+saved.teams[match.home].losses,+world.teams[match.home].losses+1);
  for(const m of after){
    W.apply(m,saved);
    const g=m.gmlfixturelist.find(g=>+g.week===2);
    assert.deepEqual([+g.home_score,+g.away_score],[14,31]);
    assert.equal(g.human_win,m.gmlmyteam_id===match.home?'loss':'win');
  }
});
