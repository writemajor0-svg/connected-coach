// Apply one agreed online result to the restored local College Coach slot.
// The connection host can be either school. Home/away always follow the
// original Dynasty fixture and native score arrays use away first.
;(function (root) {
  'use strict'
  if (root.DCSettle) return
  const progress = new WeakMap(), byes = new WeakMap()
  const guard = (condition,message) => { if (!condition) throw Error(message) }
  const number = v => typeof v === 'string' && /^-?\d+$/.test(v) ? Number(v) :
    Number.isSafeInteger(v) ? v : NaN
  const valid = handle => handle != null && handle !== -4 &&
    (typeof handle==='object' || (Number.isInteger(handle) && handle>=0))
  const field = (h,k) => root.ds_map_find_value(h,k)
  const value = (h,k) => number(field(h,k))
  const sameTeams = (h,g) => valid(h) && value(h,'week')===g.week &&
    value(h,'home_team')===g.hostSchool && value(h,'away_team')===g.roadSchool
  const matches = (h,g) => value(h,'home_score')===g.home && value(h,'away_score')===g.away
  const pending = h => value(h,'home_score')===-1 && value(h,'away_score')===-1
  const mismatch = 'The restored Dynasty schedule does not match this game.'
  const different = 'This fixture already has a different result. No score was replaced.'

  function scheduled(m,g) {
    const count = root.ds_list_size(m.gmlschedule)
    guard(Number.isInteger(count) && count>0 && count<=20000,mismatch)
    let target=null
    for (let i=0;i<count;i++) {
      const h=root.ds_list_find_value(m.gmlschedule,i)
      guard(valid(h),mismatch)
      if (value(h,'week')!==g.week || value(h,'year')!==g.year) continue
      const a=value(h,'away_team'), b=value(h,'home_team')
      if (![a,b].includes(g.hostSchool) && ![a,b].includes(g.roadSchool)) continue
      guard(target===null && sameTeams(h,g),mismatch)
      target=h
    }
    guard(target!==null,mismatch)
    return target
  }

  function fixture(m,g) {
    const h=root.gml_Script_s_get_human_fixture_by_week(m,m,g.week)
    guard(sameTeams(h,g),mismatch)
    return h
  }

  function team(m,id) {
    const h=typeof root.gml_Script_s_get_team_by_id==='function'
      ? root.gml_Script_s_get_team_by_id(m,m,id)
      : root.ds_list_find_value(m.gmlteamlist,id)
    guard(valid(h) && value(h,'uid')===id,mismatch)
    return h
  }

  function quarters(total,points) {
    if (Array.isArray(points) && (points.length===4 || points.length===5) &&
        points.every(n=>Number.isInteger(n)&&n>=0) && points.reduce((a,b)=>a+b,0)===total)
      return points.length===4 ? [...points,0] : points.slice()
    // The native scheduler expects a five-slot array even if the only
    // information available from online play is a regulation final.
    return [0,0,0,total,0]
  }

  function restored(m,id,g) {
    if (!m || !g || m.gmldead || root.RBC27?.online?.() || root.RBC27Online?.busy ||
        root.global?.gmlexhibition || root.global?.rbCollegeExhibition || root.RBC27Home?.state?.away ||
        (root.RBC27?.master && root.RBC27.master()!==m) ||
        number(m.gmlmyteam_id)!==id || number(m.gmlyear)!==g.year || number(m.gmlstage)!==1 ||
        !Number(m.gmlco_mode) || Number(m.gmlqb_mode) || m.rbHS) return false
    if (root.DynastyBoot?.active) {
      const active=root.DynastyBoot.active()
      if (!active || active.teamId!==id || active.year!==g.year ||
          (g.slot!=null && g.slot!==active.slot)) return false
    }
    return true
  }

  // The season opens at zero for the whole league, even when both human
  // schools are idle. Confirm that neither side has a Week 0 assignment.
  function opening(m,g) {
    const game=scheduled(m,g), fix=fixture(m,g)
    const noBye='Both schools must have a Week 0 bye before starting this matchup.'
    const unplayed=h=>pending(h) && field(h,'human_win')==='unplayed'
    guard(pending(game) && unplayed(fix),mismatch)
    const zero=root.gml_Script_s_get_human_fixture_by_week(m,m,0)
    guard(zero==null || zero===-4 || zero===-1,noBye)
    const count=root.ds_list_size(m.gmlfixturelist)
    guard(Number.isInteger(count) && count>0 && count<=100,mismatch)
    let found=false
    for (let i=0;i<count;i++) {
      const h=root.ds_list_find_value(m.gmlfixturelist,i)
      guard(valid(h),mismatch)
      const week=value(h,'week')
      guard(week>0,noBye)
      if (week!==1) continue
      guard(!found && sameTeams(h,g) && unplayed(h),mismatch)
      found=true
    }
    guard(found,mismatch)
    let remaining=0, completed=0
    const n=root.ds_list_size(m.gmlschedule)
    for (let i=0;i<n;i++) {
      const h=root.ds_list_find_value(m.gmlschedule,i)
      if (value(h,'week')!==0 || value(h,'year')!==g.year) continue
      const a=value(h,'away_team'), b=value(h,'home_team')
      guard(a>=0 && b>=0 && a!==b,mismatch)
      guard(![a,b].includes(g.hostSchool) && ![a,b].includes(g.roadSchool),noBye)
      if (pending(h)) remaining++
      else {
        guard(value(h,'home_score')>=0 && value(h,'away_score')>=0,mismatch)
        completed++
      }
    }
    guard(!(remaining && completed),'Week 0 is only partly complete. Reopen the last saved Dynasty.')
    return remaining
  }

  function bye(m,id,match) {
    if (!Number.isInteger(match?.year)||match.year<1 || !Number.isInteger(match.slot) || match.slot<1 ||
        !root.DynastyBoot?.active || !restored(m,id,match)) return false
    const {home,away,year,slot}=match
    guard([home,away].every(v=>Number.isSafeInteger(v) && v>=0) &&
      home!==away && [home,away].includes(id) && (match.week==null || match.week===1) &&
      !match.played && number(m.gmllast_week_regular)>=1,mismatch)
    const g={hostSchool:home,roadSchool:away,week:1,year,slot}
    const previous=byes.get(m)?.year===year?byes.get(m):null
    if (previous?.busy) return false
    if (previous?.failure) throw Error(previous.failure)
    const now=number(m.gmlweek)
    if (now!==0 && now!==1) return false
    const scripts=['ds_map_find_value','ds_list_find_value','ds_list_size',
      'gml_Script_s_get_human_fixture_by_week','gml_Script_s_do_schedule',
      'gml_Script_s_update_human_fixtures','gml_Script_s_do_next_week']
    guard(scripts.every(k=>typeof root[k]==='function'),'The native Dynasty schedule is unavailable.')
    const remaining=opening(m,g)
    if (now===1) return remaining===0
    if (previous) return false
    const record={busy:true,year}
    byes.set(m,record)
    try {
      if (remaining) {
        root.gml_Script_s_do_schedule(m,m,false)
        root.gml_Script_s_update_human_fixtures(m,m)
      }
      guard(restored(m,id,g) && number(m.gmlweek)===0 && !opening(m,g),
        'The game did not finish Week 0 safely. Week advancement stopped.')
      root.gml_Script_s_do_next_week(m,m)
      const week=number(m.gmlweek)
      guard(number(m.gmlyear)===year && (week===0 || week===1) && !opening(m,g),
        'The game skipped the scheduled Week 1 matchup.')
      return week===1 && restored(m,id,g)
    } catch (err) {
      record.failure=(err?.message || 'Week 0 could not finish.') +
        ' Reopen the last saved Dynasty before retrying.'
      throw Error(record.failure)
    } finally {
      record.busy=false
    }
  }

  // A final box is optional. Career maps are restored only after online
  // play exits. Build absolute targets from those pre-schedule maps so a
  // native hook that also accumulates counters cannot add the game twice.
  function prepareBox(m,id,g) {
    const b=g.box
    if(!b || !['year','week','hostSchool','roadSchool','home','away'].every(k=>b[k]===g[k]))return
    const lines=root.DCLineups?.parseFinal?.(b.lines,g.hostSchool,g.roadSchool)
    if(!lines || !valid(m.gmlroster))return
    const count=root.ds_list_size(m.gmlroster)
    if(!Number.isInteger(count)||count<1||count>128)return
    const owned=new Map(),players=new Map()
    for(const [key,line] of lines)if(key.startsWith(id+'/'))owned.set(key.slice(key.indexOf('/')+1),line)
    if(!owned.size)return
    function identity(h){
      if(!valid(h))return null
      const uid=field(h,'rb_dynasty_id'),school=field(h,'teamid')
      if(uid==null || school!=null&&number(school)!==id)return null
      return String(uid)
    }
    for(let i=0;i<count;i++){
      const h=root.ds_list_find_value(m.gmlroster,i),uid=identity(h)
      if(!owned.has(uid))continue
      if(players.has(uid)||['rb_reserve','backup','resting','suspended','redshirt','rb_benched','injury_week'].some(k=>+field(h,k)>0))return
      players.set(uid,h)
    }
    if(players.size!==owned.size)return
    const stamp=g.year+':'+g.week,school=team(m,id),targets=[]
    const accumulate=(key,base,v)=>key.endsWith('longest')?Math.max(base,v):base+v
    const raw=field(school,'rb_dynasty_roster')
    const rows=raw?JSON.parse(raw):[]
    if(!Array.isArray(rows)||rows.length>128)return
    const roster=new Map(rows.map(row=>[String(row.id),row]))
    if(roster.size!==rows.length)return
    const updates=new Map()
    for(const [uid,h] of players) {
      const line=owned.get(uid),row=roster.get(uid)
      if(row?.rb_last_match_stamp===stamp)return
      for(const [k,v] of Object.entries(line)) {
        for(const prefix of ['stat_','season_','career_']){
          const name=prefix+k,previous=field(h,name)
          // Preserve the native field set, including optional XP counters.
          if(previous==null)continue
          const base=number(previous)
          if(!Number.isSafeInteger(base))return
          const n=prefix==='stat_'?v:accumulate(k,base,v)
          if(!Number.isSafeInteger(n))return
          targets.push([h,name,n])
        }
      }
      if(!row)continue
      // The game's serialized dynasty stats can have a different baseline
      // than the native player map. Preserve both, plus the live sync stamp.
      const update={rb_last_match_stamp:stamp,lastGame:{year:g.year,week:g.week,source:'connected',stats:line}}
      for(const fieldName of ['stats','careerStats']){
        const before=row[fieldName]||{}
        const totals=update[fieldName]={...before}
        for(const [key,v] of Object.entries(line)){
          const n=accumulate(key,number(before[key]??0),v)
          if(!Number.isSafeInteger(n))return
          totals[key]=n
        }
      }
      updates.set(uid,update)
    }
    return ()=>{
      if(number(m.gmlyear)!==g.year||number(m.gmlmyteam_id)!==id)return
      const changes=[]
      try{
        if(team(m,id)!==school||root.ds_list_size(m.gmlroster)!==count)return
        const live=new Set(Array.from({length:count},(_,i)=>root.ds_list_find_value(m.gmlroster,i)))
        for(const [uid,h] of players)if(!live.has(h)||identity(h)!==uid)return
        const edits=targets.slice()
        if(updates.size){
          const latest=JSON.parse(field(school,'rb_dynasty_roster'))
          if(!Array.isArray(latest)||latest.length!==rows.length)return
          for(const p of latest)if(updates.has(String(p.id)))Object.assign(p,updates.get(String(p.id)))
          edits.push([school,'rb_dynasty_roster',JSON.stringify(latest)])
        }
        for(const [h,key,next] of edits){
          const prev=field(h,key)
          if(prev===next)continue
          changes.push([h,key,prev])
          root.ds_map_set(h,key,next)
          if(field(h,key)!==next)throw Error('Player stats unavailable.')
        }
      }catch{
        // Unsupported stat maps should leave the score and week intact.
        for(const [h,k,v] of changes.reverse())try{root.ds_map_set(h,k,v)}catch{}
      }
    }
  }

  function apply(m,id,g) {
    if (!restored(m,id,g)) return false
    guard([g.year,g.week,g.hostSchool,g.roadSchool].every(v=>Number.isSafeInteger(v)&&v>=0) &&
      g.year>0 && g.hostSchool!==g.roadSchool && [g.hostSchool,g.roadSchool].includes(id) &&
      g.week<=64,mismatch)
    guard([g.home,g.away].every(v=>Number.isInteger(v)&&v>=0&&v<1000) && g.home!==g.away,
      'Both coaches need to confirm a final score with a winner.')
    const now=number(m.gmlweek)
    if (!Number.isInteger(now) || now<g.week) return false
    const key=[id,g.year,g.week,g.roadSchool,g.hostSchool].join('/')
    const previous=progress.get(m)
    if (previous?.key===key) {
      guard(previous.home===g.home && previous.away===g.away,different)
      if (previous.busy) return false
      if (previous.failure) throw Error(previous.failure)
      return now>g.week
    }
    const scripts=['ds_map_find_value','ds_map_set','ds_list_find_value','ds_list_size',
      'gml_Script_s_get_human_fixture_by_week','gml_Script_s_do_schedule',
      'gml_Script_s_update_human_fixtures','gml_Script_s_do_next_week']
    guard(scripts.every(k=>typeof root[k]==='function'),'The native Dynasty schedule is unavailable.')
    const game=scheduled(m,g)
    if (now>g.week) {
      guard(matches(game,g),different)
      return true
    }
    const fix=fixture(m,g)
    const outcome=(id===g.hostSchool ? g.home>g.away : g.away>g.home) ? 'win' : 'loss'
    const already=matches(game,g)
    guard(already || pending(game),different)
    const marker=field(fix,'human_win')
    guard(already ? matches(fix,g) && marker===outcome : pending(fix) && marker==='unplayed',different)
    const sides=[team(m,g.roadSchool),team(m,g.hostSchool)]
    const record={key,home:g.home,away:g.away,busy:true}
    progress.set(m,record)
    let commitBox
    if(!already&&g.box)try{commitBox=prepareBox(m,id,g)}catch{}
    try {
      if (!already) {
        const array=root.__yy_gml_array_create || (items=>items)
        const arrays={
          gmlteam:array(sides),gmltscore:array([g.away,g.home]),
          gmlqtr_scores0:array(quarters(g.away,g.awayQuarters)),
          gmlqtr_scores1:array(quarters(g.home,g.homeQuarters))
        }
        Object.assign(m,arrays)
        if ('gmlplayerteamindex' in m) m.gmlplayerteamindex=id===g.hostSchool ? 1 : 0
        root.ds_map_set(fix,'human_win',outcome)
        root.ds_map_set(fix,'difficulty','Connected')
        if (m.gmlop_matchlength!=null) root.ds_map_set(fix,'op_matchlength',m.gmlop_matchlength)
        // Let the native weekly scheduler write the result and standings.
        // Pre-writing a schedule score can make the engine skip the game.
        root.gml_Script_s_do_schedule(m,m,false)
        root.gml_Script_s_update_human_fixtures(m,m)
        const final=fixture(m,g)
        guard(matches(scheduled(m,g),g) && matches(final,g) && field(final,'human_win')===outcome,
          'The game did not record the agreed result. Week advancement stopped.')
        commitBox?.()
      }
      if (number(m.gmlyear)===g.year && number(m.gmlweek)===g.week)
        root.gml_Script_s_do_next_week(m,m)
      // Weekly rollup may already have accumulated this game. Reconcile
      // against the same absolute totals, never another increment.
      commitBox?.()
      return number(m.gmlyear)>g.year || number(m.gmlweek)>g.week
    } catch (err) {
      // Never rerun native side effects from a polling retry. A partially
      // processed week needs its original checkpoint reloaded.
      record.failure=(err?.message || 'The native schedule could not finish.') +
        ' Reopen the last saved Dynasty before retrying.'
      throw Error(record.failure)
    } finally {
      record.busy=false
    }
  }

  root.DCSettle=Object.freeze({apply,bye})
})(globalThis)
