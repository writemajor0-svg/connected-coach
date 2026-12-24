import vm from 'node:vm';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const src=readFileSync('./src/duel.js','utf8');
const lineupSource=readFileSync('./src/lineups.js','utf8');
for(const home of [10,20]){
 const away=30-home,queue=[],pulses=[],received=[],teamIds=[10,20],controllers=[],players=[],roles=[],links=[];
 const arenas=[],rosters=Object.fromEntries(teamIds.map(id=>[id,[{name:'Same Name',id:'QB'+id,pos:'QB',rbStrength:7,rbStamina:7,rbSpeed:7,rbSkill:7}]]));
 const sides=teamIds.map((id,me)=>{
  const g={active:false,start(m,t){
   assert.equal(m.hostTeam,home);assert.equal(m.guestTeam,away);
   assert.equal(m.role,id===home?'host':'guest');assert.equal(m.league,'college');
   assert(!this.active);
   this.authority=m.role==='host';this.active=true;roles.push(m.role);links[me]=t;
   root.rb_college_exh_rosters(null,null,{uid:away},{uid:home});
   t.sendEvent({type:'native-client-ready'})
  },receive(data,kind){assert(this.active);received.push({id,data,kind})},
   quit(){this.active=false},setNetworkRtt(){}};
  const m={gmlweek:2,gmlyear:1,gmlmyteam_id:id,gmlstage:1};
  const c={gmlteam:[{uid:away},{uid:home}],gmlteam_score:[0,0]};
  controllers[me]=c;
  const root={RBC27H2HGameplay:g,RBC27:{master:()=>m,controller:()=>c,online:()=>g.active,matchEnd:{listen(n,obj){players[me]=obj},over:()=>false}},
   ds_map_find_value:(map,k)=>map[k],RBC27Home:{state:{ready:true,visible:false}},global:{gmlexh_roster_p0:[{}],gmlexh_roster_p1:[{}]},
   rb_college_exh_rosters:()=>true,ds_list_size:l=>l.length,ds_list_find_value:(l,i)=>l[i],
   ds_map_set:(h,k,v)=>h[k]=v,ds_map_delete:(h,k)=>delete h[k],
   setInterval(fn){pulses.push(fn);return 1},clearInterval(){}};
  arenas[me]=root;
  vm.runInNewContext(lineupSource+'\n'+src,root);
  return root.DCDuel
 });
 function flush(){let turns=0;while(queue.length){assert(++turns<90);const [i,d]=queue.shift();sides[i].receive(d)}}
 function start(i,extra={}){
  return sides[i].set({me:i,home,away,teamId:teamIds[i],opponent:teamIds[1-i],year:1,week:2,attempt:'demo',path:'native',active:true,rosters,...extra},msg=>queue.push([1-i,structuredClone(msg)]))
 }
 assert.throws(()=>start(0,{path:'direct'}),/scheduled/);
 assert.throws(()=>start(1,{opponent:20}),/scheduled/);
 start(0);flush();assert.equal(roles.length,0);start(1);flush();pulses.forEach(f=>f());flush();
 assert.deepEqual(roles,['guest','host']);
 for(let i=0;i<2;i++){start(i);assert.equal(sides[i].status().phase,'playing')}
 assert.equal(roles.length,2);
 links[teamIds.indexOf(home)].sendState({type:'native-state',seq:4});
 links[teamIds.indexOf(away)].sendControl({type:'defender-input',x:1});
 flush();
 assert.equal(received.length,4);
 assert.deepEqual(received[2],{id:away,data:{type:'native-state',seq:4},kind:'state'});
 assert.deepEqual(received[3],{id:home,data:{type:'defender-input',x:1},kind:'controls'});
 sides[0].receive({type:'engine',attempt:'stale',payload:{type:'native-state'}});
 assert.equal(received.length,4);
 const host=teamIds.indexOf(home),guest=1-host,game=arenas[host].global;
 game.gmlexh_roster_p0[0].stat_yards=67;
 game.gmlexh_roster_p1[0].stat_yards=102;
 pulses[host]();flush();
 assert.equal(arenas[guest].global.gmlexh_roster_p0[0].stat_yards,67);
 assert.equal(sides[guest].status().box,undefined);
 // The final snap occurred between HUD ticks.
 game.gmlexh_roster_p0[0].stat_yards=95;
 game.gmlexh_roster_p1[0].stat_yards=123;
 controllers.forEach(c=>c.gmlteam_score=[13,23]);
 for(const [me,p] of players.entries()){
  const ctx={inst:controllers[me]},before=p.before(ctx);
  arenas[me].global.gmlexh_roster_p0=[];arenas[me].global.gmlexh_roster_p1=[];
  p.after(ctx,before);p.after(ctx,p.before(ctx));
 }
 assert.equal(queue.length,2);
 const sent=queue.find(([to])=>to===guest)[1],invalid=structuredClone(sent);
 assert.equal(queue.find(([to])=>to===host)[1].box,undefined);
 invalid.box.lines[0][0]=away+'/invalid';
 sides[guest].receive(invalid);
 assert.equal(sides[guest].status().box,undefined);
 flush();
 assert.deepEqual(structuredClone(sides[host].status().box),structuredClone(sides[guest].status().box));
 const box=sides[guest].status().box;
 assert.equal(box.hostSchool,home);assert.equal(box.roadSchool,away);
 const parsed=arenas[guest].DCLineups.parseFinal(box.lines,home,away);
 assert.equal(parsed.get(home+'/QB'+home).yards,123);
 assert.equal(parsed.get(away+'/QB'+away).yards,95);
 for(const side of sides){const r=side.status();assert.equal(r.phase,'finished');assert.deepEqual(structuredClone(r.final),{home:23,away:13});assert.equal(side.set({active:false}).phase,'idle')}
}
console.log('Native bridge tests passed. Home authority and away input are independent of league host. Stale packets and duplicate starts rejected.');
