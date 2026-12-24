// Run with node --test recruit-*.test.mjs. To include two local game exports
// pass the host and guest .rbc paths to node recruit-network.test.mjs.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import '../src/recruit-live.js'
const R=globalThis.DCRecruit
const live=(team,tag)=>({
  user:{uid:team,visits:[],visitWk:{},alloc:{},spent:0},
  stage:'season',year:1,week:1,prospects:[{
    id:4,name:tag,pos:'QB',stars:3,st:0,bars:[4,6,7,8],pots:[6,7,9,9],
    prefs:[0,3],dev:1,gem:'rare',status:0,to:-1,user:70,board:0,visit:0,
    suitors:[[10,55],[11,61],[12,20],[13,35],[14,10]],booked:[[10,3],[11,2]],
    cpuVisit:[11,21,22,23,24,25,26,27],out:[[12,2]]
  }]
})
const context=p=>({gmlyear:p.year,gmlweek:2,gmlmyteam_id:p.user.uid,pool:p})
globalThis.RBC27Recruiting={active:()=>true,ensure:m=>m.pool}
const pair=(a,b)=>[R.read(a),R.read(b)]
const head=side=>side.rows[0]
const copy=structuredClone

// A delta never rebases to another recruiting turn or another player's ID.
{
  const a=context(live(0,'Alpha')), row=a.pool.prospects[0], initial=R.read(a)
  const turn={...initial,tick:2}
  assert.equal(R.delta(initial,turn),turn)
  const two=copy(initial)
  two.rows.push({...two.rows[0],id:5})
  row.user=73
  const altered=R.read(a)
  altered.rows.push(two.rows[1])
  const delta=R.delta(two,altered)
  assert.equal(delta.changes.length,1)
  assert.deepEqual(R.patch(two,delta,true),altered)
  for (const bad of [
    {...delta,week:3}, {...delta,team:1}, {...delta,tick:2}, {...delta,year:2},
    {...delta,changes:[delta.changes[0],delta.changes[0]]},
    {...delta,changes:[[1,delta.changes[0][1]]]},
    {...two,rows:[head(two),head(two)]}, {...two,week:1},
    {...two,rows:[null]}, {...two,rows:[]}, {...two,rows:[{id:-1}]}
  ]) {
    assert.equal(R.patch(two,bad),two)
    assert.equal(R.patch(two,bad,true),null)
  }
  assert.equal(R.patch(turn,initial,true),null)
  assert.ok(R.patch(initial,{...turn,year:2,week:0,tick:0},true))
  a.gmlyear=2
  assert.equal(R.read(a),null)
  a.gmlyear=1
  a.pool.prospects.push({...row,kind:'T'})
  assert.equal(R.read(a).rows.length,1)
  a.pool.prospects.push({...row})
  assert.equal(R.read(a),null)
}

// Preserve the first coach's target, project each visit once and keep CPU
// opponents identical even when only one human has recruited this player.
{
  const a=context(live(0,'Alpha')), b=context(live(9,'Bravo'))
  const p=b.pool.prospects[0]
  p.board=1
  b.pool.user.visits=[4]
  b.pool.user.visitWk[4]=5
  const first=R.normalize(pair(a,b))
  assert.equal(head(first[0]).name,'Bravo')
  assert.equal(head(first[0]).st,0)
  assert.deepEqual(head(first[0]).prefs,[0,3])
  assert.deepEqual(head(first[0]).suitors.filter(([i])=>i!==9),head(first[1]).suitors)
  assert.deepEqual(head(first[0]).booked,[[10,3],[9,5]])
  assert.deepEqual(R.normalize(first),first)
  p.visit=1
  const done=R.normalize(pair(a,b),first)
  assert.equal(head(done[0]).cpuVisit.at(-1),9)
  assert.equal(head(done[0]).cpuVisit.length,8)
  assert.deepEqual(head(done[0]).booked,[[10,3]])
  assert.deepEqual(R.normalize(done),done)
  p.board=p.visit=0
  b.pool.user.visits=[]
  const removed=R.normalize(pair(a,b),done)
  assert.equal(head(removed[0]).name,'Bravo')
  assert.equal(head(removed[0]).suitors.length,5)
  assert.equal(head(removed[0]).suitors.some(([i])=>i===9),false)
  assert.ok(R.apply(a,removed))
  assert.equal(a.pool.prospects[0].name,'Bravo')
  assert.deepEqual(R.read(a).rows[0].prefs,[0,3])
}

// Simultaneous claims resolve by real interest, hours and ID, independently
// of network arrival order. A CPU cannot commit in another coach's name.
{
  const a=context(live(0,'Alpha')), b=context(live(9,'Bravo'))
  const x=a.pool.prospects[0], y=b.pool.prospects[0]
  const raw=pair(a,b)
  x.status=1;x.to=9
  assert.equal(head(R.normalize(pair(a,b))[0]).to,-1)
  x.to=0
  const firstHost=R.normalize(pair(a,b))
  y.status=1;y.to=9
  b.pool.user.alloc[4]=20
  const firstGuest=R.normalize([raw[0],R.read(b)])
  const together=pair(a,b)
  const winner=R.normalize(together,firstHost)
  assert.deepEqual(winner.map(t=>head(t).to),[9,9])
  assert.deepEqual(R.normalize(together,firstGuest).map(t=>head(t).to),[9,9])
  a.pool.user.alloc[4]=20
  assert.deepEqual(R.normalize(pair(a,b)).map(t=>head(t).to),[0,0])
  x.user=71
  const next=pair(a,b).map(d=>({...d,week:3,tick:2}))
  const keep=R.normalize(next,winner)
  assert.deepEqual(keep.map(t=>head(t).to),[9,9])
  assert.deepEqual(R.normalize(next,keep),keep)
  assert.deepEqual(R.normalize(keep),keep)
  // Losing coach's projected destination cannot contaminate the next signing.
  assert.ok(R.apply(a,winner))
  assert.equal(x.to,9)
  assert.equal(head(R.read(a)).to,0)
  x.status=2
  assert.equal(head(R.read(a)).to,9)
  y.status=2
  const signed=R.normalize(pair(a,b))
  assert.deepEqual(R.normalize(raw,signed).map(t=>head(t).to),[9,9])
  const nextYear=raw.map(r=>({...r,year:2}))
  assert.deepEqual(R.normalize(nextYear,signed).map(t=>head(t).to),[-1,-1])
  const closed=copy(raw)
  head(closed[0]).status=3
  for(const side of closed) head(side).board=1
  assert.equal(R.summary(R.normalize(closed)).contested,0)
  assert.equal(head(R.normalize(closed)[1]).status,3)
}
console.log('Passed stale packet, visit, class identity, commitment, signing and new-year tests.')

// Inspect only the relevant fields of an optional, local pair of exported
// saves. No exports are included with the tests or transmitted anywhere.
function fromFixture(path){
  const {ini}=JSON.parse(gunzipSync(readFileSync(path)).toString('utf8'))
  const read=k=>ini.split('\n').find(s=>s.startsWith(k+'=')).trim().slice(k.length+1).replace(/^["']|["']$/g,'')
  const [meta,hours,visits,...rows]=read('rbc27_recruit_pool').split('|')
  const [,year,,week,stage,team,spent]=meta.split(',')
  const tab=(t,scale=1)=>t?t.split(' ').map(i=>i.split(':').map((v,j)=>+v/(j?scale:1))):[]
  const positions=['QB','RB','WR','TE','OL','DL','OLB','MLB','DB','S','K','P']
  const m=context({stage,year:+year,week:+week,user:{uid:+team,spent:+spent,
    visits:tab(visits).map(a=>a[0]),visitWk:Object.fromEntries(tab(visits)),alloc:Object.fromEntries(tab(hours))},
    prospects:rows.filter(r=>/^\d+,/.test(r)).map(r=>{
      const v=r.split(',')
      return {id:+v[0],name:v[15],pos:positions[+v[1]],stars:+v[2],st:+v[12],bars:v.slice(3,7).map(Number),
        pots:v.slice(7,11).map(Number),prefs:v.slice(13,15).map(Number),dev:+v[11],gem:v[36],
        status:+v[16],to:+v[17],board:+v[20],scout:+v[27],user:+v[18]/10,
        suitors:tab(v[21],10),booked:tab(v[30])}
    })})
  m.gmlweek=+read('week')
  return m
}
if (process.argv[2] && process.argv[3]) {
  const clients=process.argv.slice(2,4).map(fromFixture)
  const plans=clients.map(m=>copy(m.pool.user))
  const raw=pair(...clients), linked=R.normalize(raw)
  assert.equal(R.summary(linked).shared,1200)
  assert.deepEqual(R.normalize(linked),linked)
  for (const [i,m] of clients.entries()) {
    assert.ok(R.apply(m,linked)>0)
    assert.equal(R.apply(m,linked),0)
    assert.equal(R.delta(raw[i],R.read(m)),null)
    assert.deepEqual(m.pool.user,plans[i])
    const active=raw[1].rows.find(r=>r.hours>0 && r.invite>0)
    const target=m.pool.prospects.find(p=>p.id===active.id)
    assert.equal(target.name,active.name)
    if (!i) {
      assert.ok(target.suitors.some(([id,u])=>id===raw[1].team && u===active.user))
      assert.ok(target.booked.some(([id,w])=>id===raw[1].team && w===active.invite))
    }
  }
  console.log('Passed 1,200-prospect local export projection with preserved hours, visits and spending.')
}
