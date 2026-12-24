// In-memory bridge. The game owns budgets, spending, scouting, progression
// and the actual recruiting turn. No game files or save slots are read here.
;(function (root) {
  'use strict'
  const shadows = new WeakMap()
  const maxRows = 1600
  const clamp = (v,limit=1000) => Math.max(0,Math.min(Number(v)||0,limit))
  const uid = v => Number.isInteger(v) && v >= 0 && v < 10000
  const recruitId = v => Number.isSafeInteger(v) && v >= 0
  const list = x => Array.isArray(x) ? x : []
  const vector = x => list(x).slice(0,4).map(n=>clamp(n,10))
  const word = (s,max=36) => String(s??'').replace(/[<>&"=,;|#\u0000-\u001f]/g,'').slice(0,max)
  const pairs = (items,max=8) => list(items).slice(0,max)
    .filter(x=>Array.isArray(x) && uid(+x[0]) && Number.isFinite(+x[1]))
    .map(x=>[+x[0],clamp(x[1],100)])
  const copy = x => Array.isArray(x) ? x.map(copy) : x
  const same = (x,y) => x === y || (Array.isArray(x) && Array.isArray(y) &&
    x.length === y.length && x.every((part,i)=>same(part,y[i])))
  const onBoard = x => !!(x.board || +x.hours || +x.invite || +x.visit)
  const rank = (a,b) => b[1]-a[1] || a[0]-b[0]
  const identity = ['name','pos','stars','st','bars','pots','prefs','dev','gem']
  // Some builds store compact numeric indices instead of labels. Keep the
  // type, including zero, so an index still works after saving and loading.
  const label = (s,max) => Number.isFinite(s) ? s : word(s,max)
  const stampMatches = (x,y) => x.team===y.team && x.year===y.year &&
    x.week===y.week && x.tick===y.tick
  function validHeader(t) {
    return uid(t?.team) && Number.isSafeInteger(t.year) && t.year>=0 &&
      Number.isSafeInteger(t.week) && t.week>=0 && Number.isSafeInteger(t.tick)
  }
  function validRows(rows) {
    if (!Array.isArray(rows) || !rows.length || rows.length>maxRows) return false
    const ids=new Set()
    for (const p of rows) {
      if (!recruitId(p?.id) || ids.has(p.id)) return false
      ids.add(p.id)
    }
    return true
  }

  function current(manager) {
    const api=root.RBC27Recruiting
    if (!manager || !api) return null
    // A live board can survive a temporary change in the active screen.
    // Only the creation path requires the normal activation check.
    let pool=api.pool?.()
    if (!pool && (!api.active || api.active(manager))) pool=api.ensure?.(manager)
    if (!pool?.user || pool.stage!=='season' || +pool.user.uid!==+manager.gmlmyteam_id ||
        (manager.gmlyear!=null && +manager.gmlyear!==+pool.year) ||
        !Array.isArray(pool.prospects) || !pool.prospects.length || pool.prospects.length>maxRows) return null
    const stamp=[pool.year,pool.week,manager.gmlweek,pool.user.uid].join('/')
    let memo=shadows.get(pool)
    if (!memo || memo.stamp!==stamp) {
      memo={stamp,edits:new WeakMap()}
      shadows.set(pool,memo)
    }
    return {pool,memo}
  }

  function prospect(p) {
    return {
      id:+p.id, name:word(p.name,64), pos:word(p.pos,6), stars:clamp(p.stars,5),
      st:label(p.st,4), bars:vector(p.bars), pots:vector(p.pots),
      prefs:list(p.prefs).slice(0,2).map(s=>label(s,16)), dev:clamp(p.dev,4), gem:label(p.gem),
      status:clamp(p.status,3), to:p.to!=null && p.to!=='' && uid(+p.to)? +p.to : -1,
      suitors:pairs(p.suitors), booked:pairs(p.booked),
      cpuVisit:list(p.cpuVisit).filter(uid).slice(0,8), out:pairs(p.out,12),
      cut:clamp(p.cut,10), cutWk:clamp(p.cutWk,100)
    }
  }

  function read(manager) {
    const live=current(manager)
    if (!live) return null
    const {pool,memo}=live, u=pool.user, invited=new Set(list(u.visits).map(Number))
    // Transfer portal records can have unrelated IDs. Leave them to the
    // native roster logic instead of counting them in the high school class.
    const rows=pool.prospects.filter(p=>p && p.kind!=='T').map(p=>{
      const row=prospect(p)
      // Projected opponent data must not bounce back as a new local input.
      const edits=memo.edits.get(p)
      // The status and destination form one decision. If a commitment
      // became a signing while its destination stayed constant, a stale
      // shadow of the losing proposal must not resurrect a second signing.
      if (edits?.decision && (row.status!==edits.decision.status || row.to!==edits.decision.to)) {
        edits.delete('status')
        edits.delete('to')
        delete edits.decision
      }
      if (edits) for (const [key,edit] of edits) {
        if (same(row[key],edit.after)) row[key]=copy(edit.before)
        else edits.delete(key)
      }
      row.user=clamp(p.user,100)
      row.board=Number(!!p.board)
      row.hours=clamp(u.alloc?.[p.id])
      row.invite=invited.has(+p.id) ? clamp(u.visitWk?.[p.id],100) || -1 : 0
      row.visit=clamp(p.visit,100)
      return row
    })
    if (!validRows(rows)) return null
    return {v:1,team:+u.uid,year:+pool.year,week:+manager.gmlweek,tick:+pool.week||0,
      spent:clamp(u.spent,100000),rows}
  }

  function delta(prev,next) {
    if (!next || !prev || !stampMatches(prev,next) ||
        prev.rows.length!==next.rows.length) return next
    const {rows,...header}=next, changes=[]
    for (let i=0;i<rows.length;i++) {
      const x=prev.rows[i], y=rows[i]
      if (x.id!==y.id) return next
      if (x!==y && Object.keys(y).some(k=>!same(x[k],y[k]))) changes.push([i,y])
    }
    if (!changes.length && Object.keys(header).every(k=>header[k]===prev[k])) return null
    return changes.length>rows.length/2 ? next : {...header,changes}
  }
  // Older clients use the unchanged snapshot on a bad packet. The room
  // uses strict mode so it cannot acknowledge a lost or stale bid as saved.
  function patch(prev,diff,strict=false) {
    if (!diff) return prev
    const reject=strict?null:prev
    if (!validHeader(diff) || (prev && (prev.team!==diff.team || diff.year<prev.year ||
        (diff.year===prev.year && (diff.week<prev.week || (diff.week===prev.week && diff.tick<prev.tick)))))) return reject
    if (Array.isArray(diff.rows)) return validRows(diff.rows) ? diff : reject
    if (!prev || !stampMatches(prev,diff) || !validRows(prev.rows) ||
        !Array.isArray(diff.changes) || diff.changes.length>prev.rows.length) return reject
    const rows=prev.rows.slice(), seen=new Set()
    for (const update of diff.changes) {
      if (!Array.isArray(update)) return reject
      const [i,row]=update
      if (!Number.isInteger(i) || i<0 || i>=rows.length || seen.has(i) || row?.id!==rows[i].id) return reject
      seen.add(i)
      rows[i]=row
    }
    return {v:1,team:prev.team,year:prev.year,week:diff.week,tick:diff.tick,spent:diff.spent,rows}
  }

  function participants(shared) {
    const [a,b]=Array.isArray(shared)?shared:[shared?.a??shared?.host,shared?.b??shared?.guest]
    if (![a,b].every(t=>validHeader(t) && validRows(t.rows)) ||
        a.team===b.team || a.year!==b.year || a.week!==b.week || a.tick!==b.tick) return null
    return [a,b]
  }

  // A manager's own outcome takes precedence over the other client's
  // simulation for that school. Break simultaneous commits by interest,
  // then by actual weekly hours and finally the school ID.
  function result(x,y,a,b,previous,settled=false) {
    // A completed signing survives a reload of either coach. A provisional
    // commitment may be withdrawn by its owner. Do not let a simulated bid
    // flip it while that owner still reports the same decision.
    if (previous?.status===2 && uid(previous.to)) return {status:2,to:previous.to}
    if (settled && previous?.status===1 && uid(previous.to)) {
      const owner=previous.to===a ? x : previous.to===b ? y : null
      if (owner && owner.to===previous.to && [1,2].includes(owner.status) &&
          ![x,y].some(p=>p.status===2 && p.to!==owner.to)) {
        return {status:owner.status,to:previous.to}
      }
    }
    const options=[]
    for (const [p,owner,other] of [[x,a,b],[y,b,a]]) {
      if ((p.status!==1 && p.status!==2) || !uid(p.to) || p.to===other) continue
      const human=p.to===owner
      options.push({status:p.status,to:p.to,human,
        points:human?clamp(p.user,100):pairs(p.suitors).find(v=>v[0]===p.to)?.[1]||0,
        hours:human?clamp(p.hours):0})
    }
    options.sort((l,r)=>r.status-l.status || r.human-l.human || r.points-l.points ||
      r.hours-l.hours || l.to-r.to)
    if (options.length) return options[0]
    const terminal=Math.max(...[x,y].map(p=>p.status===3?3:p.status===2&&!uid(p.to)?2:0))
    return {status:terminal,to:-1}
  }

  function summary(shared) {
    const out={shared:0,contested:0,committedA:0,committedB:0,targets:[]}
    const pair=participants(shared)
    if (!pair) return out
    const [a,b]=pair, guests=new Map(b.rows.map(y=>[y?.id,y]))
    for (const x of a.rows) {
      const y=guests.get(x?.id)
      if (!x || !y) continue
      out.shared++
      const r=result(x,y,a.team,b.team)
      if (r.to===a.team) out.committedA++
      else if (r.to===b.team) out.committedB++
      else if (!r.status && onBoard(x) && onBoard(y)) {
        out.contested++
        out.targets.push({id:x.id,name:word(x.name,64),position:word(x.pos,6),stars:clamp(x.stars,5)})
      }
    }
    return out
  }

  function view(x,y,a,b,mine,prior,settled) {
    const h=prospect(x), g=prospect(y)
    const r=result(x,y,a,b,prior,settled), them=mine===a?b:a, remote=mine===a?y:x
    const projection={status:r.status,to:r.to}
    // Names, positions and states can vary between schools for the same
    // prospect ID. Preserve existing targets when first linking the class.
    // Once linked, keep that identity even if the coach removes the target.
    const subject=prior ? prospect(prior) : (r.to===b || (!onBoard(x) && onBoard(y) && r.to!==a)) ? g : h
    for (const key of identity) projection[key]=subject[key]
    const cpu=new Map(), visits=new Map(), cuts=new Map(), seen=new Set()
    const isCpu=id=>id!==a && id!==b
    for (const [row,team] of [[h,a],[g,b]]) {
      for (const [id,value] of row.suitors)
        if (isCpu(id) && !cpu.has(id)) cpu.set(id,value)
      for (const [id,w] of row.booked)
        if (isCpu(id) && !visits.has(id)) visits.set(id,w)
      for (const id of row.cpuVisit) if (isCpu(id)) seen.add(id)
      for (const [id,w] of row.out)
        if ((isCpu(id) || id===team) && !cuts.has(id)) cuts.set(id,w)
    }
    const include=onBoard(remote) || r.to===them
    const reserve=Number(onBoard(x) || onBoard(y) || r.to===a || r.to===b)
    const capacity=Math.min(5,Math.max(h.suitors.length,g.suitors.length,1,reserve+Number(cpu.size>0)))
    const ordered=[...cpu].sort((l,z)=>Number(z[0]===r.to)-Number(l[0]===r.to) || rank(l,z))
    // Both screens must simulate the same CPU challengers even if just
    // one of the coaches has added the recruit to their board.
    const rivals=ordered.slice(0,capacity-reserve)
    if (include) rivals.push([them,clamp(remote.user,100)])
    projection.suitors=rivals.sort(rank)
    const inRace=new Set(rivals.map(v=>v[0]))
    projection.booked=[...visits].filter(([id])=>inRace.has(id)&&!seen.has(id)).slice(0,7)
    if (+remote.invite>0 && !remote.visit) projection.booked.push([them,clamp(remote.invite,100)])
    projection.cpuVisit=[...seen].slice(0,8-Number(!!x.visit || !!y.visit))
    if (remote.visit) projection.cpuVisit.push(them)
    projection.out=[...cuts].sort((l,z)=>Number(isCpu(l[0]))-Number(isCpu(z[0])) || l[0]-z[0]).slice(0,12)
    projection.cut=h.cut
    projection.cutWk=h.cutWk
    return projection
  }

  // A worker can persist this pair directly. Each private overlay keeps its
  // own interest, hours, board, visits and spending. The competitive fields
  // are the same race viewed from the two schools.
  function normalize(shared,previous) {
    const pair=participants(shared)
    if (!pair) return shared
    const [a,b]=pair
    const host=new Map(a.rows.map(p=>[p?.id,p]))
    const guest=new Map(b.rows.map(p=>[p?.id,p]))
    const earlier=participants(previous)
    const prior=earlier && earlier[0].team===a.team && earlier[1].team===b.team &&
      earlier[0].year===a.year && earlier[0].week<=a.week && earlier[0].tick<=a.tick
      ? new Map(earlier[0].rows.map(p=>[p.id,p])) : null
    return pair.map(side=>({...side,rows:side.rows.map(row=>{
      const x=host.get(row?.id), y=guest.get(row?.id)
      if (!x || !y) return row
      const old=prior?.get(row.id)
      // Compare competing offers during the same recruiting turn regardless
      // of packet arrival order. Preserve the winner on later turns.
      const settled=old && (old.settled || earlier[0].week<a.week || earlier[0].tick<a.tick)
      const next={...row,...view(x,y,a.team,b.team,side.team,old,settled)}
      if (settled && old.status===1 && next.status===1 && next.to===old.to) next.settled=1
      else if (old || next.status!==1) delete next.settled
      return next
    })}))
  }

  function apply(manager,shared) {
    const pair=participants(shared)
    if (!pair) return 0
    const live=current(manager)
    if (!live) return 0
    const {pool,memo}=live, [a,b]=pair, mine=+pool.user.uid
    if ((mine!==a.team && mine!==b.team) || +pool.year!==a.year || +manager.gmlweek!==a.week ||
        (+pool.week||0)!==a.tick) return 0
    const host=new Map(a.rows.map(x=>[x?.id,x])),guest=new Map(b.rows.map(x=>[x?.id,x]))
    let count=0
    for (const p of pool.prospects) {
      const x=host.get(+p.id), y=guest.get(+p.id)
      if (!x || !y || p.kind==='T' || p.status>=2) continue
      const changes=view(x,y,a.team,b.team,mine)
      if (!changes.name || !/^[A-Z]{1,4}$/.test(changes.pos) || changes.bars.length!==4 ||
          changes.pots.length!==4 || changes.prefs.length!==2) continue
      const local=prospect(p)
      let touched=false
      let edits=memo.edits.get(p)
      for (const [key,value] of Object.entries(changes)) {
        if (same(local[key],value)) continue
        if (!edits) memo.edits.set(p,edits=new Map())
        const old=edits.get(key)
        const before=old && same(local[key],old.after) ? old.before : local[key]
        if (same(before,value)) edits.delete(key)
        else edits.set(key,{before,after:copy(value)})
        if ((key==='gem' && !value) || ((key==='cut' || key==='cutWk') && !value) ||
            (['out','booked','cpuVisit'].includes(key) && !value.length)) delete p[key]
        else p[key]=copy(value)
        touched=true
      }
      if (edits?.has('status') || edits?.has('to')) edits.decision={status:changes.status,to:changes.to}
      if (touched) count++
    }
    return count
  }

  root.DCRecruit=Object.freeze({read,apply,delta,patch,summary,normalize})
})(globalThis)
