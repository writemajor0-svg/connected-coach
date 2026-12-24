// Independent mock of the live game's public object shapes.
import assert from 'node:assert/strict'
import '../src/recruit-live.js'
const R=globalThis.DCRecruit
const pool = (uid,tag,interest,offset) => ({
  stage:'season',week:1,year:1,
  user:{uid,alloc:{1:15},visits:[1],visitWk:{1:uid===195?5:6},spent:25},
  prospects:Array.from({length:1200},(_,i)=>({
    id:i+1,name:'Recruit '+tag+' '+i,pos:'WR',stars:4,
    st:uid===195?'NY':'TN',bars:[6,5,3,7],pots:[10,9,8,8],
    prefs:['playing','home'],dev:1,status:0,to:-1,
    user:interest,board:i===0?1:0,visit:0,scout:i%2,
    suitors:[[32+offset,41],[33+offset,47.7],[34+offset,34.9],[35+offset,52.1],[36+offset,39]],
    booked:[[35+offset,7]],
    trend:[['1',42,50]], ready:0
  }))
})
const a=pool(195,'A',50.1,160), b=pool(149,'B',63.7,0)
const manager=p=>({gmlmyteam_id:p.user.uid,gmlweek:2,gmlyear:1})
const m=manager(a),n=manager(b)
let active=a
globalThis.RBC27Recruiting={active:()=>true,pool:()=>active}
const read=(p,ctx)=>{active=p;return R.read(ctx)}
const A=read(a,m),B=read(b,n), pair=[A,B]
globalThis.RBC27Recruiting.active=()=>false
assert.equal(read(b,n).rows.length,1200)
assert.equal(R.delta(A,{...A,week:3}).rows,A.rows)
const bytes=Buffer.byteLength(JSON.stringify(A))
assert.ok(bytes<1000000)
assert.equal(R.delta(A,read(a,m)),null)
assert.equal(R.delta(null,A),A)
assert.equal(R.read(n),null)
const people=[a.prospects[0],b.prospects[0]]
const privatePlans=[a,b].map(p=>structuredClone(p.user))
const race=R.summary(pair)
assert.deepEqual(race.targets,[{id:1,name:'Recruit A 0',stars:4,position:'WR'}])
assert.equal(race.contested,1)
assert.equal(race.shared,1200)
delete globalThis.RBC27Recruiting
const clean=R.normalize(pair)
assert.deepEqual(R.normalize(clean),clean)
assert.equal(clean[0].rows[0].name,clean[1].rows[0].name)
assert.deepEqual(clean[0].rows[1].suitors,clean[1].rows[1].suitors)
assert.deepEqual(clean[0].rows[0].suitors.filter(([id])=>id===149),[[149,63.7]])
assert.deepEqual(clean[1].rows[0].suitors.filter(([id])=>id===195),[[195,50.1]])
assert.deepEqual(clean[1].rows[0].booked.filter(([id])=>id===195),[[195,5]])
assert.deepEqual(clean[0].rows[0].booked.filter(([id])=>id===149),[[149,6]])
assert.deepEqual(clean[0].rows[0].suitors.filter(([id])=>id!==149),clean[1].rows[0].suitors.filter(([id])=>id!==195))
assert.equal(B.rows[0].name,'Recruit B 0')
globalThis.RBC27Recruiting={active:()=>true,pool:()=>active}
for(const [i,ctx] of [m,n].entries()) {
  active=[a,b][i]
  assert.ok(R.apply(ctx,clean)>0)
  assert.equal(R.apply(ctx,clean),0)
  assert.equal(R.delta(pair[i],R.read(ctx)),null)
  assert.equal(active.prospects[0],people[i])
  assert.deepEqual(active.user,privatePlans[i])
  assert.equal(active.prospects[0].user,pair[i].rows[0].user)
  assert.deepEqual(active.prospects[0].trend,[['1',42,50]])
}
// One bid/visit edit produces one changed row, without re-sending a class.
b.user.alloc[1]=20
b.user.visitWk[1]=8
b.prospects[0].user=70
const B2=read(b,n)
const change=R.delta(B,B2)
assert.equal(change.changes.length,1)
assert.deepEqual(R.patch(B,change),B2)
assert.equal(B.rows[0].hours,15)
const updated=R.normalize([clean[0],R.patch(clean[1],change)])
active=a
assert.equal(R.apply(m,updated),1)
assert.equal(a.prospects[0].suitors.find(q=>q[0]===149)[1],70)
assert.equal(a.prospects[0].booked.find(q=>q[0]===149)[1],8)
assert.equal(R.delta(A,R.read(m)),null)
assert.equal(R.apply(m,updated),0)
// Both clients locally believe that the prospect has committed.
for (const p of [a,b]) { p.prospects[0].status=1; p.prospects[0].to=p.user.uid }
const contested=[read(a,m),read(b,n)]
const commitments=R.normalize(contested)
assert.deepEqual(commitments.map(x=>x.rows[0].to),[149,149])
assert.equal(R.summary(commitments).committedB,1)
assert.equal(R.summary(commitments).contested,0)
active=a
assert.equal(R.apply(m,commitments),1)
assert.equal(a.prospects[0].to,149)
assert.equal(R.apply(m,commitments),0)
assert.equal(R.delta(contested[0],R.read(m)),null)
// The following week consumes this actual object, not a stale shadow.
m.gmlweek=3
a.week++
assert.equal(R.apply(m,commitments),0)
assert.equal(read(a,m).rows[0].to,149)
assert.equal(R.apply(m,[read(a,m),read(b,n)]),0)
assert.equal(R.read(m),null)
active=a
a.stage='offseason'
assert.equal(R.read(m),null)
console.log('Recruiting live tests passed.',bytes,'bytes per mock class;',JSON.stringify(change).length,'characters per bid.')
