// Connected Coach • This add-on contains no original game files.
;(()=>{
'use strict';
if (window!==window.top || !(location.origin==='https://vitrilx.github.io'||window.__ccPage===location.href.split(/[?#]/)[0]||['localhost','127.0.0.1'].includes(location.hostname)))return;
if(window.__coachPanel?.element?.isConnected){window.__coachPanel.show();return}
if(window.__coachLoading)return;
window.__coachLoading=true;
const modules=Object.create(null);
modules["boot"]=(()=>{
// Native College Coach integration. Runs in the game's page world. It never
// handles a league access key. The coach panel owns pairing and resume.
;(() => {
  'use strict';
  const page = window;
  if (page.DynastyBoot) return;
  let busy = false, pending = null, lastSlot = null;
  const fail = message => { throw new Error(message); };
  const number = n => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n :
    typeof n === 'string' && /^\d{1,6}$/.test(n) ? Number(n) : null;
  const filename = slot => 'savedata' + (slot === 1 ? '' : slot) + '.ini';
  const delay = ms => new Promise(resolve => setTimeout(resolve,ms));
  function runtime() {
    const saves = page.RBC27Saves, store = page.RBSaveStorage;
    if (!saves || !store || page.RBC27Home?.state?.ready === false) return null;
    const slot = number(saves.active());
    if (!slot) return null;
    return {saves,store,slot};
  }
  function master() {
    const m = page.RBC27?.master?.() ||
      (page.GetWithArray && page.YYASSET_REF && page.GetWithArray(page.YYASSET_REF(0x62))?.[0]);
    return m && !m.gmldead ? m : null;
  }
  function school(m,id) {
    const count = page.ds_list_size(m.gmlteamlist);
    if (!Number.isInteger(count) || count < 1 || count > 2500) return '';
    const get = index => {
      const team = page.ds_list_find_value(m.gmlteamlist,index);
      if (team == null || team === -4 || number(page.ds_map_find_value(team,'uid')) !== id) return '';
      const name = page.ds_map_find_value(team,'name');
      return typeof name === 'string' ? name.trim() : '';
    };
    if (id < count) {
      const direct = get(id);
      if (direct) return direct;
    }
    for (let i=0; i<count; i++) {
      const name = get(i);
      if (name) return name;
    }
    return '';
  }
  function liveCoach() {
    const r = runtime(), m = master();
    if (!r || !m || r.slot > 5 || page.RBC27Home?.state?.away || page.RBC27?.online?.() ||
        page.RBC27Online?.busy || page.RBC27Career?.inCareerSave?.()) return null;
    const {slot,store,saves} = r, file = filename(slot);
    if ((page.global?.gmlg_savename1 && page.global.gmlg_savename1 !== file) ||
        !store.has(file) || store.error?.(file) || number(m.gmlqb_mode) === 1) return null;
    const rev = store.revision(file);
    // The native summary scans large saves. Cache just that small summary and
    // invalidate on the game's own revision counter, never on a timer.
    if (lastSlot?.file !== file || lastSlot.rev !== rev || lastSlot.store !== store) {
      const info = saves.summarize(store.read(file));
      lastSlot = {file,rev,store,info};
    }
    const info = lastSlot.info;
    if (!info || info.career || info.franchise || info.school || info.coachSide !== 'college' || !(info.roster > 0)) return null;
    const teamId = number(m.gmlmyteam_id), week = number(m.gmlweek), year = number(m.gmlyear);
    if (teamId === null || teamId !== number(info.teamId) || week === null || !year) return null;
    const team = school(m,teamId);
    if (!team) return null;
    return {...r,m,file,info,coach:{teamId,team,slot,year,week}};
  }
  function active() {
    try { return liveCoach()?.coach || null; } catch { return null; }
  }
  function coach(){
    const c=liveCoach();
    if(!c)return '';
    if(lastSlot.coach===undefined)lastSlot.coach=c.store.read(c.file).match(/^rb_trophy_id="?([^"\r\n]+)/m)?.[1]||'';
    return lastSlot.coach;
  }
  function snapshot() {
    const c = liveCoach();
    if (!c) fail('Open a saved College Coach dynasty first.');
    if (c.store.unsavedWrites() || page.rbDynastyResultAwaitingCommit ||
        c.coach.year !== number(c.info.year) || c.coach.week !== number(c.info.week)) {
      fail('The game is still saving. Wait for it to finish and try again.');
    }
    return {...c.coach,ini:c.store.read(c.file)};
  }
  function available(r) {
    if (!r) return [];
    return r.saves.list('dynasty').filter(row => {
      const n = number(row.slot), file = row.file;
      if (!n || n > 5 || n === r.slot || row.active || !row.empty || row.career || row.careerSlot ||
          row.locked || row.franchise || file !== filename(n) || page.RBC27Career?.hsSaved?.(file)) return false;
      return [file,'backup_' + file].every(f => !r.store.has(f) && !r.store.error?.(f));
    });
  }
  // Candidate numbers only. Launch also checks the physical key because retired
  // Franchise slots can intentionally appear empty to the Coach menu.
  function slots() {
    try { return available(runtime()).map(r => number(r.slot)); } catch { return []; }
  }
  async function unused(rows) {
    if (!rows.length) return null;
    return new Promise((resolve,reject) => {
      const error = () => reject(new Error('Could not verify a free game slot. No save was changed.'));
      const open = page.indexedDB.open('RBC27_DynastySaves');
      open.onerror = open.onblocked = error;
      open.onupgradeneeded = () => open.transaction.abort();
      open.onsuccess = () => {
        const db = open.result;
        try {
          const tx = db.transaction('game_files','readonly'), store = tx.objectStore('game_files');
          // Never read another save. Check key existence for proposed targets only.
          const checks = rows.map(row => ({
            row, main:store.getKey(row.file), backup:store.getKey('backup_' + row.file)
          }));
          tx.onabort = tx.onerror = error;
          tx.oncomplete = () => resolve(checks.find(c =>
            c.main.result === undefined && c.backup.result === undefined)?.row || null);
        } catch { error(); } finally { db.close(); }
      };
    });
  }
  function checkSeed(saves,ini,id,recovery) {
    if (typeof ini !== 'string' || !/^\[savegame\]\r?\n/.test(ini) || ini.length > 96 * 1024 * 1024 ||
        id === null || id > 2499) fail('Invalid league starting data.');
    const summary = saves.summarize(ini);
    if (!summary || summary.career || summary.school || summary.franchise || summary.coachSide !== 'college' ||
        number(summary.teamId) !== id || (recovery ? number(summary.year)*100+number(summary.week)!==recovery : number(summary.year)!==1||number(summary.week)!==0) ||
        (recovery ? !(number(summary.roster)>0&&number(summary.roster)<=128) : number(summary.roster)!==24) || !/^co_mode="?1"?\r?$/m.test(ini) ||
        !/^stage="?1"?\r?$/m.test(ini) || !/^schedule_0="?93010000/m.test(ini) ||
        !(recovery ? /^roster_0="?93010000/m.test(ini) : /^roster_23="?93010000/m.test(ini)) || !new RegExp('^teamlist_' + id + '="?93010000','m').test(ini)) {
      fail('The starting world does not match your selected school or is already in progress.');
    }
  }
  function fixSlot(ini,slot) {
    return ini.replace(/^(rb_trophies=)(["']?)([^\r\n]+?)\2(?=\r?$)/m, (_,field,q,encoded) => {
      const record = JSON.parse(decodeURIComponent(encoded));
      if (!record || typeof record !== 'object' || Array.isArray(record)) fail('Invalid coach trophy record.');
      record.slot = slot;
      return field + q + encodeURIComponent(JSON.stringify(record)) + q;
    });
  }
  async function launch(ini,expectedTeamId,recovery=0) {
    if (busy) fail('A league operation is already in progress.');
    busy = true;
    try {
      const id = number(expectedTeamId);
      const start = async lock => {
        if (!lock) fail('Another tab is starting a team. Wait until it finishes.');
        const r = runtime();
        if (!r) fail('Wait for the game to finish loading.');
        if (r.store.unsavedWrites() || page.rbDynastyResultAwaitingCommit || page.RBC27?.online?.() ||
            page.RBC27Online?.busy || page.RBC27Home?.state?.away) fail('Finish your game and wait for it to save.');
        checkSeed(r.saves,ini,id,recovery);
        // A repeated button press while Chrome is navigating must never
        // consume a second slot. Resume the already verified selection instead.
        if (pending) {
          if (pending.id !== id) fail('A different school is already starting. Reopen the game.');
          return select(r,pending);
        }
        const row = await unused(available(r));
        if (!row) fail('No unused Coach slot is available. Existing saves and backups were left alone.');
        const slot = number(row.slot);
        const seed = fixSlot(ini,slot);
        if (r.saves.active() !== r.slot || r.store.unsavedWrites() ||
            !available(r).some(s => s.file === row.file)) fail('The slot list changed. Try again.');
        // The official coach import accepts a bare INI Blob. Pick an inactive,
        // unused slot so it never triggers the active-slot automatic reload.
        const outcome = await r.saves.importInto(slot,new Blob([seed],{type:'text/plain;charset=utf-8'}));
        if (!outcome?.ok) fail(outcome?.reason || 'The game could not verify the new slot.');
        if (r.store.read(row.file) !== seed || number(outcome.info?.teamId) !== id) {
          fail('The new slot could not be verified. Check the game before trying again.');
        }
        pending = {slot,id,file:row.file,rev:r.store.revision(row.file)};
        if (outcome.reloading) return {slot,teamId:id,reloading:true};
        return select(r,pending);
      };
      if (page.navigator?.locks?.request) {
        return await page.navigator.locks.request('dynasty-connected-guest-start',{ifAvailable:true},start);
      }
      return await start(true);
    } finally { busy = false; }
  }
  function select(r,target) {
    if (target.rev !== r.store.revision(target.file)) fail('This slot changed. Reopen your new Coach save.');
    if (target.requested || r.saves.active() === target.slot) return {slot:target.slot,teamId:target.id,reloading:true};
    page.CoachBeforeSelect?.(target.slot);
    const ok = r.saves.select(target.slot,false,false,false);
    if (ok !== true) fail('Your team is safe in slot ' + target.slot + '. Open it through the Coach menu.');
    target.requested = true;
    return {slot:target.slot,teamId:target.id,reloading:true};
  }
  async function checkpoint(expectedTeamId) {
    if (busy) fail('A league operation is already in progress.');
    busy = true;
    try {
      const id = number(expectedTeamId), c = liveCoach();
      if (id === null || !c || c.coach.teamId !== id) fail('Open your connected college team before saving.');
      if (page.rbDynastyResultAwaitingCommit || c.store.unsavedWrites()) fail('The game is still saving. Try again shortly.');
      const before = c.store.revision(c.file);
      if (typeof page.gml_Script_s_savegame !== 'function' || page.gml_Script_s_savegame(c.m,c.m) === false) {
        fail('The game has not accepted this checkpoint.');
      }
      const next = c.store.revision(c.file);
      if (next <= before || !(await c.store.confirmed(c.file,next)) ||
          c.saves.active() !== c.slot || c.store.error?.(c.file)) fail('The game has not verified this checkpoint.');
      return {slot:c.slot,teamId:id,revision:next};
    } finally { busy = false; }
  }
  async function resume(expectedTeamId,timeout=20000) {
    const id = number(expectedTeamId);
    if (id === null) fail('Select a college team.');
    const until = Date.now() + Math.min(Math.max(Number(timeout)||0,0),60000);
    do {
      const current = active();
      if (current?.teamId === id) return current;
      if (Date.now() >= until) break;
      await delay(250);
    } while (true);
    fail('Open your connected Coach slot before resuming.');
  }
  page.DynastyBoot = Object.freeze({active,coach,slots,snapshot,launch,checkpoint,resume});
})();

return {}})();
modules["world-live"]=(()=>{
// Public live GameMaker handles on the page, plain serializable league state
// elsewhere. All scheduling/merging functions are independent of the DOM.
(function (root) {
'use strict';
const teamColumns=('uid name tla conference division active offense defense wins losses ties wins_cnf losses_cnf wins_div losses_div ranking_points ranking_points_prev ranking_points_season ranking_pos ranking_pos_prev ranking_pos_season rb_poll_snap rb_poll_start rb_poll_from rb_poll_drop rb_poll_wk rb_nil_prestige reputation rb_coach_q rb_coach_rep rb_coach_since rb_dynasty_sim_stamp').split(' ');
const gameColumns=('year week away_team home_team away_score home_score cid kickoff_day rivalry_name neutral_site fcs_guarantee midweek').split(' ');
const playoffColumns=[...gameColumns,'cat','mid','home_src','away_src','seed_time','show','notify','history_rec','victory_show','reward','reputation'];
const bracketKey=g=>[+g.week,g.cat,g.cid,g.mid??''].join('/');
const assigned=g=>+g.home_team>=0&&+g.away_team>=0;
const allGames=s=>s.schedule.concat((s.playoffs||[]).filter(assigned));
const numbers=new Set(teamColumns.slice(6));
const stats='games attempts complete yards touchdowns int rush_attempts rush_yards rush_touchdowns sacks tackles fumbles'.split(' ');
const check=(ok,message)=>{if(!ok)throw Error(message)};
const same=(g,id)=>+g.away_team===+id||+g.home_team===+id;
const other=(g,id)=>+g.home_team===+id?+g.away_team:+g.home_team;
const done=g=>!!g && +g.home_score>=0 && +g.away_score>=0;
const key=g=>[+g.week,+g.away_team,+g.home_team].join(':');
const pair=(a,b)=>Math.min(a,b)+':'+Math.max(a,b);
const clone=x=>JSON.parse(JSON.stringify(x));
function teamsOf(s){return [+(s.hostId??s.teamId),+s.guestId]}
function fixture(s,id=s.teamId,week=s.week){
  const rows=+week>+s.last?s.playoffs:s.schedule;
  return rows?.find(x=>+x.week===+week&&assigned(x)&&same(x,id))||null;
}
function canAdvance(prev,next){
  if(!prev||!Number.isInteger(next?.week)||!Number.isInteger(next?.year))return false;
  const from=+prev.week,to=+next.week;
  if(+next.year===+prev.year+1){
    const final=(prev.playoffs||[]).reduce((n,g)=>Math.max(n,+g.week),+prev.last+1);
    return from>=final&&to===0;
  }
  if(+next.year!==+prev.year||to<from||to>64)return false;
  if(to<=from+1)return true;
  // The engine can skip a bye on entry or after a played fixture.
  // Never combine two human games per school in a single advance.
  return teamsOf(prev).every(id=>{
    const games=allGames(prev).filter(g=>same(g,id)&&+g.week>=from&&+g.week<to);
    return games.length<=1 && (!games.length||+games[0].week===from||+games[0].week===to-1);
  });
}
function meeting(s) {
  const [a,b]=teamsOf(s);
  const matches=allGames(s).filter(x=>same(x,a)&&same(x,b)).sort((x,y)=>+x.week-+y.week);
  const g=matches.find(x=>!done(x)&&+x.week>=+s.week)||matches.at(-1);
  return g?{week:+g.week,home:+g.home_team,away:+g.away_team,scoreHome:+g.home_score,scoreAway:+g.away_score,played:done(g)}:null;
}
function choices(s) {
  const [a,b]=teamsOf(s),out=new Map(),seen=new Set(),venues=new Map();
  if(!Number.isInteger(b)||a===b||meeting(s))return out;
  for(const g of allGames(s)){
    const h=+g.home_team,v=+g.away_team;
    seen.add(pair(h,v));
    venues.set(h,(venues.get(h)||0)+1);venues.set(v,(venues.get(v)||0)-1);
  }
  for(let w=Math.max(1,+s.week);w<=+s.last;w++){
    const x=fixture(s,a,w),y=fixture(s,b,w);
    if(!x||!y||x===y||[x,y].some(g=>done(g)||+g.cid!==-4))continue;
    const u=other(x,a),v=other(y,b);
    if(new Set([a,b,u,v]).size!==4 || seen.has(pair(u,v))) continue;
    // A swap must preserve the number of conference and division games
    // for all four teams. League standings depend on those counts.
    const type=(i,j)=>{
      const p=s.teams[i],q=s.teams[j];
      return +p.conference!==+q.conference?0:+p.division!==+q.division?1:2;
    };
    if(new Set([type(a,u),type(b,v),type(a,b),type(u,v)]).size!==1)continue;
    const both=(+x.home_team===a)===(+y.home_team===b);
    const homeA=both?venues.get(a)<=venues.get(b):+x.home_team===a;
    const homeU=both?venues.get(u)<=venues.get(v):+x.home_team===u;
    out.set(w,[[x,homeA?a:b,homeA?b:a],[y,homeU?u:v,homeU?v:u]]);
  }
  return out;
}
function availableWeeks(s){return Array.from(choices(s).keys())}
function reschedule(s,week) {
  if(meeting(s)?.week===+week)return clone(s);
  const swaps=choices(s).get(+week);
  check(swaps,'Choose a week without a bye, a repeat opponent or an existing matchup.');
  const result=clone(s);
  for(const [old,h,a] of swaps) {
    const g=result.schedule[s.schedule.indexOf(old)];
    g.home_team=h;g.away_team=a;g.kickoff_day='Saturday';
    for(const k of ['rivalry_name','neutral_site','fcs_guarantee','midweek'])delete g[k];
  }
  return result;
}
function verify(s,partial=false){
  check(s && Number.isInteger(s.teamId) && Number.isInteger(s.year) && s.year>=1 && Number.isInteger(s.week) &&
    Number.isInteger(s.last) && s.last>=1 && s.last<=32 && s.week>=0 && s.week<=64 &&
    s.teams?.[s.teamId] && Array.isArray(s.schedule)&&s.schedule.length<=18000 &&
    (s.playoffs==null||Array.isArray(s.playoffs)&&s.playoffs.length<=2000),'Open your College Coach dynasty.');
  const taken=new Set(),slots=new Set();
  const visit=(g,bracket)=>{
    check(+g.year===s.year && Number.isInteger(+g.week) && (bracket?+g.week>s.last&&+g.week<=64:+g.week>=0&&+g.week<=s.last) &&
      [g.away_score,g.home_score].every(n=>n!=null&&Number.isInteger(+n)&&+n>=-1&&+n<1000) &&
      (+g.away_score<0)===(+g.home_score<0),'Incomplete game on the league schedule.');
    if(bracket){
      const slot=bracketKey(g);
      check(!slots.has(slot)&&(!done(g)||assigned(g)),'Invalid postseason bracket.');
      slots.add(slot);
    }
    for(const id of [+g.home_team,+g.away_team]){
      if(bracket&&id===-1)continue;
      const entry=+g.week+':'+id;
      check(Number.isInteger(id)&&id>=0&&id<2000&&(partial||s.teams[id])&&!taken.has(entry),'Invalid or duplicate matchup in Week '+g.week+'.');
      taken.add(entry);
    }
  };
  s.schedule.forEach(g=>visit(g,false));
  s.playoffs?.forEach(g=>visit(g,true));
}
function updatePoll(s,changed) {
  const byTier=new Map();
  for(const t of Object.values(s.teams)) {
    if(!(+t.ranking_pos>0))continue;
    const tier=Math.min(3,Math.floor(+t.conference/20));
    if(!byTier.has(tier))byTier.set(tier,[]);
    byTier.get(tier).push(t);
  }
  for(const group of byTier.values()){
    const edits=group.filter(t=>changed.has(+t.uid));
    if(!edits.length)continue;
    const order=group.filter(t=>!changed.has(+t.uid)).sort((x,y)=>+x.ranking_pos-+y.ranking_pos);
    const cmp=(x,y)=>+y.ranking_points-+x.ranking_points||+x.ranking_pos-+y.ranking_pos||+x.uid-+y.uid;
    for(const t of edits.sort(cmp)){
      const i=order.findIndex(y=>cmp(t,y)<0);order.splice(i<0?order.length:i,0,t);
    }
    order.forEach((t,i)=>{t.ranking_pos=+(i+1+(+t.ranking_pos%1)).toFixed(6)});
  }
}
function recount(s,ids) {
  for(const id of ids){
    const t=s.teams[id], totals={wins:0,losses:0,ties:0,wins_cnf:0,losses_cnf:0,wins_div:0,losses_div:0};
    for(const g of allGames(s)) {
      if(!done(g)||!same(g,id))continue;
      const diff=(+g.home_score-+g.away_score)*(+g.home_team===id?1:-1);
      const kind=diff>0?'wins':diff<0?'losses':'ties';
      const opponent=s.teams[other(g,id)];totals[kind]++;
      if(diff&&+g.week<=s.last&&+t.conference===+opponent.conference){
        totals[kind+'_cnf']++;
        if(+t.division===+opponent.division)totals[kind+'_div']++;
      }
    }
    Object.assign(t,totals);
  }
}
function validateHistory(prior,host,guest) {
  const history=new Map(prior.schedule.map(g=>[key(g),g]));
  check(host.schedule.length===history.size,'The league schedule changed.');
  const pending=new Map((prior.playoffs||[]).map(g=>[bracketKey(g),g]));
  for(const view of [host,guest]){
    const seen=new Set();
    for(const g of view.schedule){
      const before=history.get(key(g));seen.add(key(g));
      check(before,'A coach has a different Week '+g.week+' schedule.');
      if(+g.week<+prior.week||+g.week>=host.week)check(+g.home_score===+before.home_score&&+g.away_score===+before.away_score,'A score changed outside this week.');
      if(+g.week<host.week)check(done(g),'Finish all games in Week '+g.week+' first.');
    }
    if(view===guest)for(const g of prior.schedule)if(same(g,guest.teamId))check(seen.has(key(g)),'The other coach’s fixture list is incomplete.');
    for(const g of view.playoffs||[]){
      const before=pending.get(bracketKey(g));
      if(!before)continue;
      if(done(before)||+before.week<+prior.week){
        check(key(g)===key(before)&&+g.home_score===+before.home_score&&+g.away_score===+before.away_score,'A completed postseason game changed.');
      }else if(assigned(before)&&+g.week<host.week&&[host.teamId,guest.teamId].some(id=>same(before,id))){
        check(key(g)===key(before)&&done(g),'Finish the scheduled postseason matchup before advancing.');
      }
    }
    for(const [slot,g] of pending)if(done(g)&&view===host)check(view.playoffs?.some(x=>bracketKey(x)===slot),'The postseason history is incomplete.');
  }
}
function feedWinners(s){
  // Bracket IDs are unique per playoff division. A conference champion
  // and a Division II semifinal winner can have unrelated opponents.
  const winners=new Map();
  for(const g of s.playoffs||[])if(done(g)&&+g.away_score!==+g.home_score){
    const winner=+g.home_score>+g.away_score?g.home_team:g.away_team;
    if(g.mid)winners.set(g.cid+'/tm:m_win:'+g.mid,winner);
    else winners.set('tm:c_win:'+g.cid,winner);
  }
  for(const g of s.playoffs||[])if(!done(g)){
    for(const side of ['away','home']){
      const src=g[side+'_src'],value=winners.get(src)??winners.get(g.cid+'/'+src);
      if(value==null)continue;
      // Avoid prematurely seeding a slot the game hasn't opened yet.
      if(+g[side+'_team']>=0||+g.week===s.week)g[side+'_team']=value;
    }
  }
}
function combine(host,guest,prior=null,options={}){
  verify(host);verify(guest,true);
  const a=host.teamId,b=guest.teamId,w=host.week;
  check(a!==b && host.teams[b] && guest.teams[b]?.name===host.teams[b].name,'Choose two different schools from the same league.');
  check(w===guest.week && host.year===guest.year && host.last===guest.last,'Both coaches need to finish the same week.');
  const fresh=!prior || prior.guestId==null;
  const newSeason=!fresh && host.year===+prior.year+1;
  if(!fresh){
    check(+prior.teamId===a && +prior.guestId===b,'These are not the two linked coaches.');
    check(canAdvance(prior,host),'Finish one scheduled week at a time.');
    // After a merge the service still holds the unprojected reports.
    // Same-week roster edits only touch the owners' rows and cannot commit
    // a schedule, so ignore stale CPU simulations until each side advances.
    if(!newSeason&&w!==+prior.week){
      check(+host.seed===+prior.seed&&+guest.seed===+prior.seed,'Reload your connected schedule before checking in.');
      validateHistory(prior,host,guest);
    }
  } else check(w===0,'Connect two new schools before the first game.');
  const {cpu,...base}=host;
  const out=clone(base);
  out.hostId=a;out.guestId=b;out.rosters={[a]:clone(host.roster||[]),[b]:clone(guest.roster||[])};
  const sameWeek=!fresh && !newSeason && w===+prior.week;
  const source=sameWeek?prior:host;
  if(sameWeek){out.seed=prior.seed;out.schedule=clone(prior.schedule);out.teams=clone(prior.teams);out.playoffs=clone(prior.playoffs||[])}
  if(source.cpu)out.cpu={...source.cpu};
  const updated=new Set([a,b]);
  const advanced=!fresh&&!sameWeek&&!newSeason;
  const played=advanced?allGames(out).filter(g=>+g.week>=+prior.week&&+g.week<w&&same(g,b)):[];
  check(played.length<=1,'Advance one scheduled game per school at a time.');
  const match=played[0],together=match&&same(match,a);
  for(const input of [host,guest]){
    const id=input.teamId, row=clone(input.teams[id]);
    if(sameWeek||together)for(const k of numbers){
      if(!/^(?:wins|losses|ties|ranking|rb_poll)(?:_|$)/.test(k))continue;
      if(Object.hasOwn(source.teams[id],k))row[k]=source.teams[id][k];else delete row[k];
    }
    out.teams[id]=row;
    if(out.cpu)delete out.cpu[id];
  }
  if(match){
    const theirGame=fixture(guest,b,+match.week),opp=other(match,b);
    check(theirGame&&key(match)===key(theirGame)&&done(theirGame)&&done(match),'Both coaches must finish the scheduled game.');
    if(together){
      const score=Array.isArray(options)?options:options.score;
      if(score!=null){
        check(Array.isArray(score)&&score.length===2 && score.every(n=>Number.isInteger(n)&&n>=0&&n<=999) && score[0]!==score[1],'Enter a final score with a winner.');
        const old=Math.sign(+match.home_score-+match.away_score);
        const homeA=+match.home_team===a;
        match.home_score=+score[homeA?0:1];match.away_score=+score[homeA?1:0];
        if(old && old!==Math.sign(match.home_score-match.away_score)) {
          const delta=[a,b].map(id=>+out.teams[id].ranking_points-+out.teams[id].ranking_points_prev);
          if(delta.every(Number.isFinite))[a,b].forEach((id,i)=>{
            const t=out.teams[id],correction=delta[1-i]-delta[i];
            t.ranking_points=+t.ranking_points+correction;
            if(Number.isFinite(+t.ranking_points_season))t.ranking_points_season=+t.ranking_points_season+correction;
          });
        }
      } else check(+match.home_score===+theirGame.home_score && +match.away_score===+theirGame.away_score,'Confirm a single head-to-head result.');
    } else {
      check(guest.teams[opp]?.name===host.teams[opp]?.name,'The away coach is missing the opponent record.');
      match.home_score=+theirGame.home_score;match.away_score=+theirGame.away_score;
      out.teams[opp]=clone(guest.teams[opp]);updated.add(opp);
      if(out.cpu&&guest.cpu?.[opp])out.cpu[opp]=guest.cpu[opp];
    }
  }
  if(advanced){
    feedWinners(out);recount(out,updated);updatePoll(out,updated);
  }
  verify(out);
  return out;
}
const size=l=>+root.ds_list_size(l);
const at=(l,i)=>root.ds_list_find_value(l,i);
const get=(h,k)=>root.ds_map_find_value(h,k);
const has=(h,k)=>typeof root.ds_map_exists==='function'?!!root.ds_map_exists(h,k):get(h,k)!==undefined;
const pick=(h,keys)=>{
  const o={};for(const k of keys){const n=get(h,k);if(typeof n==='string'||typeof n==='boolean'||Number.isFinite(n))o[k]=n}
  return o;
};
function active(m) {
  check(m&&m.gmlco_mode&&!m.gmlqb_mode&&!m.rbHS&&!root.global?.gmlexhibition,'Open College Coach Mode and return to your school.');
  check(Number.isInteger(+m.gmlmyteam_id)&&Number.isInteger(+m.gmlweek)&&
    typeof root.ds_list_size==='function'&&typeof root.ds_map_find_value==='function'&&
    size(m.gmlteamlist)>+m.gmlmyteam_id&&size(m.gmlschedule)>0,'Wait for the schedule to finish loading.');
}
const samples=new WeakMap();
function fingerprint(m) {
  if(!m||!m.gmlco_mode||m.gmlqb_mode||m.rbHS||root.global?.gmlexhibition)return '';
  const tag=[m.gmlmyteam_id,m.gmlyear,m.gmlweek,m.gmlstage,m.gmlschedule_seed,m.gmlteamlist,m.gmlroster,m.gmlmatchcount,m.gmlcoach_credit,m.gmlrecruitment_credits].join('.');
  const now=Date.now(),cached=samples.get(m);
  if(cached&&cached.tag===tag&&now-cached.time<500)return cached.value;
  try {
    const parts=[tag];
    for(const list of [m.gmlroster,m.gmlstafflist]){
      if(list==null)continue;
      const n=size(list);if(n<0||n>128)return '';
      for(let i=0;i<n;i++){
        const h=at(list,i);
        for(const k of ['rb_dynasty_id','fname','lname','rb_depth_pos','speed','skill','stamina','strength','xp','rating','rb_reserve','injury_week','season_games','age','rb_nil_cost','condition','resting','suspended','attitude','percent_grade','xp_level','skill_points','max_speed','max_skill','max_stamina','max_strength'])parts.push(get(h,k));
      }
    }
    const value=parts.join('|');samples.set(m,{tag,time:now,value});return value;
  } catch {return ''}
}
function readRoster(m,id) {
  const r=at(m.gmlteamlist,id),raw=get(r,'rb_dynasty_roster');
  const base=typeof raw==='string'&&raw?JSON.parse(raw):[],index=new Map(base.map(p=>[p.id,p]));
  const n=size(m.gmlroster);check(n>0&&n<=128,'Wait for the roster to finish loading.');
  const roster=[];
  for(let i=0;i<n;i++) {
    const h=at(m.gmlroster,i),player=get(h,'rb_dynasty_id'),name=[get(h,'fname'),get(h,'lname')].filter(Boolean).join(' ').trim();
    const old=index.get(player)||base.find(p=>p.name===name && p.pos===get(h,'rb_depth_pos'));
    const p={...old,id:player||old?.id,name,pos:get(h,'rb_depth_pos')||old?.pos};
    check(p.id&&p.name&&p.pos,'The selected program lacks a complete dynasty roster.');
    const tier=+get(h,'rb_roster_star_tier')||old?.rb_talent_tier||+get(h,'rb_nil_stars')||1;
    if(!old||tier!==old.rb_talent_tier||!Number.isFinite(+old.stars))p.stars=tier;
    p.rb_talent_tier=tier;p.potential=Math.max(+p.stars,+p.potential||+get(h,'rb_recruit_potential_tier')||tier);
    p.nil=has(h,'rb_nil_cost')?+get(h,'rb_nil_cost'):old?.nil||0;p.age=+get(h,'age')||old?.age||18;
    p.joined=+get(h,'signed_year')||p.joined||+m.gmlyear;
    p.progress=+p.progress||0;p.rb_reserve=!!+get(h,'rb_reserve');p.injuredWeeks=Math.max(0,+get(h,'injury_week')||0);
    for(const k of ['skin','face_x','face_y','rb_facescan_id','condition','resting','suspended','attitude','percent_grade','xp','xp_level','skill_points'])if(has(h,k))p[k]=get(h,k);
    for(const k of ['Speed','Strength','Skill','Stamina']){
      p['rb'+k]=+get(h,k.toLowerCase());p['rbMax'+k]=+get(h,'max_'+k.toLowerCase());
    }
    if(!p.stats||+p.stats.games>+get(h,'season_games')&&+m.gmlweek===0)p.stats=Object.fromEntries(stats.map(k=>[k,0]));
    if(!p.careerStats)p.careerStats={...p.stats};
    const stamp=m.gmlyear+':'+(+m.gmlweek-1);
    if(+m.gmlweek>0 && +get(h,'season_games')>+p.stats.games && p.rb_last_match_stamp!==stamp) {
      for(const k of stats){
        const delta=k==='games'?1:+get(h,'stat_'+k)||0;
        p.stats[k]=(+p.stats[k]||0)+delta;p.careerStats[k]=(+p.careerStats[k]||0)+delta;
      }
      p.rb_last_match_stamp=stamp;
      p.lastGame={year:+m.gmlyear,week:+m.gmlweek-1,source:'connected',
        stats:Object.fromEntries(stats.map(k=>[k,k==='games'?1:+get(h,'stat_'+k)||0]))};
    }
    roster.push(p);
  }
  return roster;
}
// Save CPU player statistics and injuries as well as the two live lineups.
// A compact column order removes repeated names from 16,000+ players.
// Keep one string per school so a server merging the weekly reports can
// substitute the guest opponent without materializing 700 nested rosters.
const cpuKeys=('id name pos stars age nil joined skin face_x face_y injuredWeeks progress potential stats careerStats rbSpeed rbMaxSpeed rbStrength rbMaxStrength rbSkill rbMaxSkill rbStamina rbMaxStamina rb_talent_tier rb_prior_seeded rb_reserve rb_community_position rb_community_roster rb_community_first rb_community_last rb_facescan_id rb_last_match_stamp lastGame').split(' ');
const cpuFields=new Set(cpuKeys),columns=new Set(stats);
const vector=(obj,keys,set)=>{
  const vec=keys.map(k=>obj[k]??null);
  const extras=Object.keys(obj).filter(k=>!set.has(k));
  if(extras.length)vec.push(Object.fromEntries(extras.map(k=>[k,obj[k]])));
  return vec;
};
const restore=(v,keys)=>{
  check(Array.isArray(v)&&v.length>=keys.length&&v.length<=keys.length+1,'Incomplete CPU roster data.');
  return {...v[keys.length],...Object.fromEntries(keys.flatMap((k,i)=>v[i]===null?[]:[[k,v[i]]]))};
};
function compact(raw){
  const roster=JSON.parse(raw);
  check(Array.isArray(roster)&&roster.length<=128,'Invalid CPU roster size.');
  return JSON.stringify(roster.map(p=>{
    const row=vector(p,cpuKeys,cpuFields);
    for(const i of [13,14])if(row[i])row[i]=vector(row[i],stats,columns);
    if(p.lastGame?.stats)row[32]={...p.lastGame,stats:vector(p.lastGame.stats,stats,columns)};
    return row;
  }));
}
function expand(raw){
  check(typeof raw==='string'&&raw.length<=512000,'Invalid CPU roster.');
  const rows=JSON.parse(raw);
  check(Array.isArray(rows)&&rows.length<=128,'Invalid CPU roster size.');
  return JSON.stringify(rows.map(row=>{
    const p=restore(row,cpuKeys);
    for(const k of ['stats','careerStats'])if(p[k])p[k]=restore(p[k],stats);
    if(p.lastGame?.stats)p.lastGame.stats=restore(p.lastGame.stats,stats);
    return p;
  }));
}
const synced=new WeakMap();
const marker=(m,seed)=>[m.gmlyear,m.gmlweek,m.gmlmyteam_id,typeof m.gmlteamlist==='number'?m.gmlteamlist:'',seed].join('/');
function read(m,options={}) {
  active(m);
  const id=+m.gmlmyteam_id,year=+m.gmlyear,week=+m.gmlweek,last=+m.gmllast_week_regular||14;
  const guest=!!options?.guest;
  const teams={},schedule=[],playoffs=[],needed=new Set([id]),count=size(m.gmlteamlist),n=size(m.gmlschedule);
  check(n<=20000&&count<=2000,'Unsupported league size.');
  for(let i=0;i<n;i++) {
    const ref=at(m.gmlschedule,i);
    if(+get(ref,'year')!==year)continue;
    if(+get(ref,'week')>last){
      const g=pick(ref,playoffColumns);
      playoffs.push(g);
      if(guest&&assigned(g)&&same(g,id))needed.add(other(g,id));
      continue;
    }
    if(guest&&+get(ref,'home_team')!==id&&+get(ref,'away_team')!==id)continue;
    const g=pick(ref,gameColumns);
    schedule.push(g);
    if(guest)needed.add(other(g,id));
  }
  const seed=+m.gmlschedule_seed||0;
  const cpu=(year>1||week>0)&&synced.get(m)!==marker(m,seed)?{}:null;
  for(let i=0;i<count;i++) {
    if(guest&&!needed.has(i))continue;
    const h=at(m.gmlteamlist,i),t=pick(h,teamColumns);
    check(+t.uid===i&&t.name,'League schools are still loading.');teams[i]=t;
    if(cpu&&i!==id){
      const raw=get(h,'rb_dynasty_roster');
      if(typeof raw==='string'&&raw)cpu[i]=compact(raw);
    }
  }
  const state={teamId:id,team:teams[id].name,year,week,last,seed,teams,schedule,playoffs,roster:readRoster(m,id)};
  if(cpu)state.cpu=cpu;
  verify(state,guest);
  return state;
}
function apply(m,state) {
  active(m);verify(state);
  const id=+m.gmlmyteam_id,last=+m.gmllast_week_regular||14;
  check(teamsOf(state).includes(id),'Open the school you claimed in this league.');
  check(+m.gmlyear===state.year&&+m.gmlweek===state.week&&last===state.last,'Both coaches must be at the same point in the season.');
  check(m.gmlstage==null||+m.gmlstage===1,'Return to the team home screen before syncing.');
  check(typeof root.ds_map_set==='function','This game build cannot apply team updates.');
  const edits=[],refs=[],bracket=new Map(),fixtures=[],n=size(m.gmlschedule),count=size(m.gmlteamlist);
  const change=(h,k,value)=>{
    const old=get(h,k);
    if(old===value)return;
    if(value===undefined && (!has(h,k)||typeof root.ds_map_delete!=='function'))return;
    check(value===undefined||typeof value==='string'||typeof value==='boolean'||Number.isFinite(value),'Unexpected data in a league field.');
    edits.push([h,k,value,old,has(h,k)]);
  };
  for(let i=0;i<n;i++){
    const h=at(m.gmlschedule,i);
    if(+get(h,'year')!==state.year)continue;
    if(+get(h,'week')<=last)refs.push(h);
    else bracket.set(bracketKey(pick(h,['week','cat','cid','mid'])),h);
  }
  check(refs.length===state.schedule.length,'League schedule sizes differ. Reopen the connected programs.');
  const applyCPU=state.cpu&&synced.get(m)!==marker(m,state.seed);
  const editedRosters=state.rosters||{[state.teamId]:state.roster};
  for(let i=0;i<count;i++){
    const h=at(m.gmlteamlist,i),row=state.teams[i];
    check(row&&+row.uid===i && String(get(h,'name'))===row.name,'This slot uses a different school database.');
    for(const k of numbers)if(Object.hasOwn(row,k))change(h,k,row[k]);
    if(Object.hasOwn(editedRosters,i)){
      const roster=editedRosters[i];
      check(teamsOf(state).includes(i)&&Array.isArray(roster)&&roster.length>0&&roster.length<=128,'Invalid linked school roster.');
      change(h,'rb_dynasty_roster',JSON.stringify(roster));change(h,'rb_dynasty_roster_year',state.year);
    }else if(applyCPU&&Object.hasOwn(state.cpu,i)){
      change(h,'rb_dynasty_roster',expand(state.cpu[i]));change(h,'rb_dynasty_roster_year',state.year);
    }
  }
  for(let i=0;i<refs.length;i++){
    const h=refs[i],g=state.schedule[i];
    for(const k of gameColumns)change(h,k,g[k]);
    if(same(g,id))fixtures.push(g);
  }
  for(const g of state.playoffs||[]){
    const h=bracket.get(bracketKey(g));
    check(h!=null,'The two coaches have different postseason formats.');
    for(const k of playoffColumns)change(h,k,g[k]);
    if(assigned(g)&&same(g,id))fixtures.push(g);
  }
  fixtures.sort((x,y)=>+x.week-+y.week);
  const oldFixtures=m.gmlfixturelist, fn=size(oldFixtures), indexed=[];
  for(let i=0;i<fn;i++){
    const h=at(oldFixtures,i);
    if(+get(h,'week')<=last||state.playoffs)indexed.push(h);
  }
  indexed.sort((x,y)=>+get(x,'week')-+get(y,'week'));
  const rebuild=fixtures.length!==indexed.length;
  if(rebuild)check(typeof root.gml_Script_s_create_my_fixture_list==='function','The game needs to rebuild your fixture list. Reopen the connected school.');
  if(!rebuild)fixtures.forEach((g,i)=>{
    const h=indexed[i];
    for(const k of ['week','away_team','home_team','away_score','home_score','cid','cat','mid'])change(h,k,g[k]);
    const margin=(+g.home_score-+g.away_score)*(+g.home_team===id?1:-1);
    change(h,'human_win',done(g)?(margin>0?'win':margin<0?'loss':'tie'):'unplayed');
  });
  const oldSeed=m.gmlschedule_seed;
  let written=0;
  try{
    for(const [h,k,value] of edits){
      if(value===undefined)root.ds_map_delete(h,k);else root.ds_map_set(h,k,value);
      written++;
    }
    m.gmlschedule_seed=state.seed;
    if(rebuild) {
      const history=new Map();
      for(const h of indexed)history.set(key(pick(h,['week','home_team','away_team'])),pick(h,['difficulty','op_matchlength','rb_fixture_rewards_done']));
      const replacement=root.gml_Script_s_create_my_fixture_list(m,m);
      check(replacement!=null&&size(replacement)===fixtures.length,'Could not create the connected fixture list.');
      for(let i=0;i<fixtures.length;i++){
        const h=at(replacement,i),tag=key(pick(h,['week','home_team','away_team']));
        const game=fixtures.find(g=>key(g)===tag);
        check(game,'Could not verify the new fixture list.');
        const margin=(+game.home_score-+game.away_score)*(+game.home_team===id?1:-1);
        root.ds_map_set(h,'human_win',done(game)?(margin>0?'win':margin<0?'loss':'tie'):'unplayed');
        for(const [k,value] of Object.entries(history.get(tag)||{}))root.ds_map_set(h,k,value);
      }
      m.gmlfixturelist=replacement;
    }
  }catch(error){
    m.gmlschedule_seed=oldSeed;m.gmlfixturelist=oldFixtures;
    for(let i=written-1;i>=0;i--){
      const [h,k,,old,had]=edits[i];
      if(had)root.ds_map_set(h,k,old);else root.ds_map_delete?.(h,k);
    }
    throw error;
  }
  samples.delete(m);synced.set(m,marker(m,state.seed));
  return {teamId:id,year:state.year,week:state.week,changed:edits.length};
}
root.DCWorld=Object.freeze({read,apply,combine,canAdvance,fingerprint,fixture,meeting,availableWeeks,reschedule});
})(globalThis);

return {}})();
modules["recruit-live"]=(()=>{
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

return {}})();
modules["lineups"]=(()=>{
// Connected Dynasty: project the two approved depth charts into temporary
// native College exhibition lists only. No storage, career or simulation calls.
;(function (root) {
  'use strict';
  if (root.DCLineups) return;
  const roles={QB:1,RB:2,TE:3,WR:4,OL:5,DL:6,LB:7,OLB:7,MLB:7,DB:8,CB:8,S:9,K:10,P:10};
  const counters='games attempts complete yards longest touchdowns fumbles int sacks tackles rush_attempts rush_yards rush_longest rush_touchdowns return_yards return_longest return_tds return_attempts attempts_XP complete_XP'.split(' ');
  const get=(map,key)=>root.ds_map_find_value(map,key);
  const put=(map,key,value)=>root.ds_map_set(map,key,value);
  const valid=(h,type)=>h!=null && h!==-1 && h!==-4 && (!root.ds_exists || root.ds_exists(h,type));
  const requireValue=(value,msg)=>{if(!value)throw Error(msg)};
  const flag=n=>n===true || Number(n)===1;
  const num=(value,fallback=0)=>Number.isFinite(+value)? +value : fallback;
  const stat=(data,k)=>Math.max(-1000000,Math.min(1000000,num(data?.[k])));
  const attr=n=>Math.max(1,Math.min(10,num(n,1)));
  const attrs=['Speed','Strength','Skill','Stamina'];
  let current=null, info={applied:false,reason:'No matchup selected.'};
  const status=()=>({...info});
  function entries(list) {
    requireValue(valid(list,2),'Waiting for native exhibition lists.');
    const n=root.ds_list_size(list);
    requireValue(Number.isInteger(n) && n>=0 && n<=128,'Unrecognized exhibition roster size.');
    return Array.from({length:n},(_,i)=>root.ds_list_find_value(list,i));
  }
  function nativePlayer(p,id) {
    const name=String(p.name||'').trim(), cut=name.lastIndexOf(' ');
    const pos=String(p.pos||'').toUpperCase();
    requireValue(name && name.length<=120 && Object.hasOwn(roles,pos) && p.id!=null &&
      attrs.every(k=>Number.isFinite(+p['rb'+k])), 'A linked player has incomplete ratings.');
    const reserve=flag(p.rb_reserve), hurt=Math.max(0,num(p.injuredWeeks));
    const benched=flag(p.benched)||flag(p.rb_benched)||flag(p.suspended)||flag(p.resting);
    const inactive=reserve || hurt>0 || benched || flag(p.backup) || flag(p.redshirt);
    const row={
      fname:String(p.rb_community_first||(cut<0?'':name.slice(0,cut))),
      lname:String(p.rb_community_last||(cut<0?name:name.slice(cut+1))),
      teamid:id,position:roles[pos],rb_depth_pos:pos,rb_dynasty_id:String(p.id),
      rb_community_exhibition_uid:id,rb_h2h_even_roster:0,
      age:num(p.age,18),skin:num(p.skin),face_x:num(p.face_x),face_y:num(p.face_y),
      rb_facescan_id:String(p.rb_facescan_id||''),rb_year1_real_roster:+flag(p.rb_community_roster),
      rb_nil_stars:Math.min(5,Math.max(1,Math.round(num(p.stars,1)))),
      rb_roster_star_tier:num(p.rb_talent_tier,num(p.stars,1)),
      rb_reserve:+reserve,backup:inactive,rb_benched:+benched,redshirt:+flag(p.redshirt),
      suspended:+flag(p.suspended),resting:+flag(p.resting),injured:+(hurt>0),injuredWeeks:hurt,
      condition:hurt ? -hurt : Math.max(0,Math.min(100,num(p.condition,100))),
      injury_week:hurt ? Math.max(1,num(p.injury_week,hurt)) : 0
    };
    for(const suffix of attrs) {
      const k=suffix.toLowerCase();
      row[k]=attr(p['rb'+suffix]);
      row['max_'+k]=Math.max(row[k],attr(p['rbMax'+suffix]??row[k]));
    }
    // Match counters start at zero. Past production belongs to season and
    // career counters only, never to the first possession of a new matchup.
    for(const k of counters){
      row['stat_'+k]=0;
      row['season_'+k]=stat(p.stats,k);
      row['career_'+k]=stat(p.careerStats,k);
    }
    return row;
  }
  function chart(players,id){
    requireValue(Array.isArray(players)&&players.length>0&&players.length<=128,'Both schools need a current roster.');
    const output=players.map(p=>nativePlayer(p,id));
    requireValue(new Set(output.map(p=>p.rb_dynasty_id)).size===output.length,'Repeated player in the connected depth chart.');
    return output;
  }
  function protectedMaps(s){
    const result=new Set(s?.protected);
    const owner=root.RBC27?.master?.(), saved=root.global?.rbCollegeExhibitionSnapshot;
    for(const obj of [owner,saved,saved?.master]){
      for(const k of ['gmlroster','gmlstafflist']){
        const list=obj?.[k];
        if(valid(list,2))for(const h of entries(list))result.add(h);
      }
    }
    return result;
  }
  function undo(changes){
    for(let i=changes.length-1;i>=0;i--){
      const [h,k,old,exists]=changes[i];
      if(!exists&&typeof root.ds_map_delete==='function')root.ds_map_delete(h,k);
      else put(h,k,old);
    }
  }
  function restore(s){
    const saved=s?.saved;
    if(!saved)return;
    s.saved=null;
    try{
      const protectedSet=protectedMaps(s);
      // A native screen change may already have disposed/recycled the lists.
      // Do not touch maps outside the original temporary lists.
      const safe=new Set();
      for(const [list,maps] of saved.lists){
        if(!valid(list,2))continue;
        if(![root.global?.gmlexh_roster_p0,root.global?.gmlexh_roster_p1].includes(list))continue;
        const live=new Set(entries(list));
        for(const [h,id] of maps)if(live.has(h)&&!protectedSet.has(h)&&valid(h,1)&&get(h,'rb_dynasty_id')===id)safe.add(h);
      }
      undo(saved.changes.filter(([h])=>safe.has(h)));
    }catch{}
  }
  function inject(s,participants){
    if(s!==current)return;
    const api=root.RBC27H2HGameplay;
    const online=root.RBC27?.online?.()||api?.active||root.RBC27Online?.busy;
    {
      requireValue(online,'Waiting for the native online matchup.');
      requireValue(!api?.nflVenue,'Choose College Head to Head.');
      requireValue(!api?.evenTeams,'Disable Even Teams to use dynasty ratings.');
    }
    requireValue(participants[0]!==participants[1]&&participants.every(id=>s.charts.has(id)),
      'Select the two scheduled schools in the native lobby.');
    const lists=[root.global?.gmlexh_roster_p0,root.global?.gmlexh_roster_p1];
    requireValue(lists[0]!==lists[1],'Waiting for separate home and away lineups.');
    const used=protectedMaps(s), planned=[], savedLists=new Map();
    for(let i=0;i<2;i++){
      const handles=entries(lists[i]), rows=s.charts.get(participants[i]);
      // Prefer all active athletes, preserve the selected depth order, and
      // keep injured and reserve flags on any inactive slots the engine exposes.
      const ordered=rows.length>handles.length ? [...rows.filter(p=>!p.backup),...rows.filter(p=>p.backup)] : rows;
      requireValue(handles.length>0 && handles.length>=ordered.filter(p=>!p.backup).length,
        'This native lineup does not expose enough active player slots.');
      const originals=new Map();
      handles.forEach((h,j)=>{
        requireValue(valid(h,1)&&!used.has(h),'The game did not provide isolated exhibition players.');
        used.add(h);
        const row=ordered[j]||{backup:true,rb_reserve:1,rb_benched:1};
        originals.set(h,row.rb_dynasty_id??get(h,'rb_dynasty_id'));
        for(const [k,v] of Object.entries(row)){
          const old=get(h,k);
          if(old===v)continue;
          const exists=typeof root.ds_map_exists==='function'?root.ds_map_exists(h,k):old!==undefined;
          planned.push([h,k,old,exists,v]);
        }
      });
      savedLists.set(lists[i],originals);
    }
    const changes=[];
    try{
      for(const edit of planned){
        const [h,k,,,v]=edit;
        put(h,k,v);
        changes.push(edit);
        requireValue(get(h,k)===v,'The native lineup is read-only.');
      }
    }catch(error){undo(changes);throw error}
    s.actors.clear();
    s.saved={changes,lists:savedLists};
    info={applied:true,reason:'Both dynasty lineups are active.'};
  }
  function attempt(s,ids){
    try{inject(s,ids)}
    catch(e){info={applied:false,reason:e.message||'Native lineup bridge unavailable.'}}
  }
  function wrap(s,owner,key,outer){
    const original=owner?.[key];
    if(typeof original!=='function')return;
    function wrapped(...args){
      if(current!==s||s.inside)return original.apply(this,args);
      const index=outer ? -1 : [root.global?.gmlexh_roster_p0,root.global?.gmlexh_roster_p1].indexOf(args[3]);
      if(!outer&&(index<0||args[3]==null))return original.apply(this,args);
      restore(s);
      info={applied:false,reason:'Waiting for both native lineups.'};
      s.inside=true;
      let result;
      try{result=original.apply(this,args)}finally{s.inside=false}
      if(current!==s)return result;
      try{
        if(outer){
          s.pending=[];
          attempt(s,[Number(get(args[2],'uid')),Number(get(args[3],'uid'))]);
        }else{
          s.pending[index]={id:Number(get(args[2],'uid')),list:args[3]};
          const [a,b]=s.pending;
          if(a&&b&&a.list===root.global?.gmlexh_roster_p0&&b.list===root.global?.gmlexh_roster_p1){
            s.pending=[];
            attempt(s,[a.id,b.id]);
          }
        }
      }catch{info={applied:false,reason:'The game did not expose both exhibition teams.'}}
      return result;
    }
    try{
      owner[key]=wrapped;
      if(owner[key]===wrapped)s.cleanups.push(()=>{if(owner[key]===wrapped)owner[key]=original});
    }catch{}
  }
  function clear(){
    const s=current;current=null;
    if(s){
      for(const release of s.cleanups)try{release()}catch{}
      restore(s);
    }
    info={applied:false,reason:'No matchup selected.'};
    return status();
  }
  function arm(options={}){
    clear();
    try{
      const home=Number(options.home),away=Number(options.away);
      requireValue(home!==away&&[home,away].every(id=>Number.isInteger(id)&&id>=0),'Choose two different schools.');
      requireValue(['ds_list_size','ds_list_find_value','ds_map_find_value','ds_map_set']
        .every(k=>typeof root[k]==='function'),'Waiting for the native roster interface.');
      const charts=new Map([home,away].map(id=>[id,chart(options.rosters?.[id],id)]));
      const active=new Set();
      for(const [id,rows] of charts)for(const p of rows)if(!p.backup)active.add(id+'/'+p.rb_dynasty_id);
      const s=current={charts,active,actors:new Map(),pending:[],cleanups:[],saved:null,inside:false,protected:protectedMaps()};
      bindBanner(s);
      wrap(s,root,'rb_college_exh_rosters',true);
      wrap(s,root.RBC27CommunityRosters,'fillMatchList',false);
      requireValue(s.cleanups.length>0,'This build has no supported College lineup hook.');
      info={applied:false,reason:'Waiting for the scheduled schools in Head to Head.'};
    }catch(e){clear();info={applied:false,reason:e.message}}
    return status();
  }
  // The native guest receives field state but the player stat banner reads
  // the temporary GameMaker roster. Only mirror the active match counters.
  const fields=counters.map(name=>'stat_'+name);
  function livePlayers(){
    const s=current, rows=new Map();
    if(!s?.saved||!root.RBC27H2HGameplay?.active)return rows;
    const protectedSet=protectedMaps(s);
    for(const [list,maps] of s.saved.lists){
      if(![root.global.gmlexh_roster_p0,root.global.gmlexh_roster_p1].includes(list)||!valid(list,2))continue;
      const live=new Set(entries(list));
      for(const [h,id] of maps){
        if(id==null||!live.has(h)||protectedSet.has(h)||!valid(h,1)||get(h,'rb_dynasty_id')!==id)continue;
        const team=Number(get(h,'teamid'));
        if(!s.active.has(team+'/'+id))continue;
        rows.set(team+'/'+id,h)
      }
    }
    return rows
  }
  function box(){
    if(!root.RBC27H2HGameplay?.authority)return null;
    const lines=[];
    for(const [key,h] of livePlayers()){
      const row=fields.map(field=>{const n=Number(get(h,field));return Number.isSafeInteger(n)&&Math.abs(n)<=100000?n:0});
      if(row.some(Boolean))lines.push([key,...row])
    }
    return lines
  }
  // The final ledger has a stricter format than the temporary HUD. Every
  // included athlete is an active member of one approved depth chart.
  function parseFinal(lines,home,away,chart=null){
    if(!Array.isArray(lines)||!lines.length||lines.length>256)return null;
    const checked=new Map();
    for(const row of lines){
      if(!Array.isArray(row)||row.length!==counters.length+1||typeof row[0]!=='string'||
         row[0].length>160||checked.has(row[0])||chart&&!chart.has(row[0]))return null;
      const [school,player,...extra]=row[0].split('/');
      if(!player||extra.length||![String(home),String(away)].includes(school)||row[1]!==1)return null;
      const stats={};
      for(let i=0;i<counters.length;i++){
        const k=counters[i],v=row[i+1],yards=k==='yards'||k.endsWith('_yards');
        if(!Number.isSafeInteger(v)||v<(yards?-10000:0)||v>(yards?10000:1000))return null;
        stats[k]=v;
      }
      checked.set(row[0],stats);
    }
    return checked;
  }
  function finalRows(){
    const s=current;
    if(!s?.saved||!root.RBC27H2HGameplay?.authority)return null;
    // Some builds use a dedicated map for each on-field player. Use a
    // complete copy only if the original roster row has no match production.
    displayStats();
    const rows=new Map(s.actors);
    for(const [key,h] of livePlayers()){
      const stats=fields.map(k=>num(get(h,k)));
      if(!rows.has(key)||stats.slice(1).some(Boolean))rows.set(key,stats);
    }
    const lines=Array.from(rows,([key,values])=>[key,1,...values.slice(1)]);
    const [home,away]=s.charts.keys();
    return parseFinal(lines,home,away,s.active)?lines:null;
  }
  function applyBox(lines){
    if(!root.RBC27H2HGameplay?.active||root.RBC27H2HGameplay.authority||!Array.isArray(lines)||!lines.length||lines.length>256)return false;
    const live=livePlayers(),edits=[],seen=new Set();
    for(const row of lines){
      if(!Array.isArray(row)||row.length!==fields.length+1||!live.has(row[0])||seen.has(row[0]))return false;
      const h=live.get(row[0]);seen.add(row[0]);
      for(let i=0;i<fields.length;i++){
        const n=row[i+1],k=fields[i];
        if(!Number.isSafeInteger(n)||Math.abs(n)>100000)return false;
        const prev=get(h,k);
        if(prev!==n)edits.push([h,k,prev,root.ds_map_exists?.(h,k)??(prev!==undefined),n])
      }
    }
    const changes=[];
    try{for(const [h,k,prev,exists,n] of edits){
      put(h,k,n);changes.push([h,k,prev,exists])
    }}catch{undo(changes);return false}
    const saved=current.saved;
    for(const change of changes){
      if(!saved.changes.some(([h,k])=>h===change[0]&&k===change[1]))saved.changes.push(change)
    }
    return true
  }
  // On the field the engine can copy a roster entry to a fresh player map.
  // Match by possession side, position and name even when the native copy
  // does not retain the dynasty identifier. Never transmit game-map handles.
  const displayFields=fields.concat('morale');
  function displayId(c,actor){
    const h=actor?.gmlpmap;
    if(h==null||h===-4||h===-1||!valid(h,1))return '';
    const poss=Number(c?.gmlpossession),side=poss===0||poss===1?(actor.gmloffense?poss:1-poss):'';
    const name=String(get(h,'fname')||'')+' '+String(get(h,'lname')||'');
    if(!name.trim()||name.length>140)return '';
    return JSON.stringify([side,Number(get(h,'position')||actor.gmlposition),name])
  }
  function readActor(s,c,actor){
    const h=actor?.gmlpmap;
    if(s.saved&&valid(h,1)){
      // Name-based banner matching is visual only. Career stats require
      // the exact injected team and dynasty id on the field actor.
      const key=get(h,'teamid')+'/'+get(h,'rb_dynasty_id');
      if(s.active.has(key)){
        const row=fields.map(k=>num(get(h,k)));
        if(row.slice(1).some(Boolean))s.actors.set(key,row);
      }
    }
    const id=displayId(c,actor);if(!id)return;
    const values=displayFields.map(k=>{
      const v=get(actor.gmlpmap,k);
      return typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<=100000?v:null
    });
    if(values.some(v=>v!==null))s.display.set(id,values)
  }
  function bindBanner(s){
    s.display=new Map();
    const original=root.rb_hud_draw_player;
    if(typeof original!=='function')return;
    function draw(c,other,actor){
      const changes=[];
      if(current===s&&root.RBC27H2HGameplay?.active){
        try{
          if(root.RBC27H2HGameplay.authority)readActor(s,c,actor);
          else{
            const row=s.display.get(displayId(c,actor));
            if(row)for(let i=0;i<displayFields.length;i++){
              const k=displayFields[i],v=row[i],h=actor.gmlpmap,old=get(h,k);
              if(v===null||v===old||typeof old!=='number')continue;
              changes.push([h,k,old,true]);put(h,k,v)
            }
          }
        }catch{}
      }
      try{return original.apply(this,arguments)}finally{undo(changes)}
    }
    root.rb_hud_draw_player=draw;
    s.cleanups.push(()=>{if(root.rb_hud_draw_player===draw)root.rb_hud_draw_player=original})
  }
  function displayStats(){
    const s=current;
    if(!s||!root.RBC27H2HGameplay?.authority||!root.RBC27H2HGameplay.active)return null;
    const c=root.RBC27.controller?.();
    if(c&&root.GetWithArray&&root.YYASSET_REF){
      for(const obj of [root.RBC27.ASSET?.OFFENSE,root.RBC27.ASSET?.DEFENSE]){
        if(obj==null)continue;
        try{
          const list=root.GetWithArray(root.YYASSET_REF(obj));
          for(const player of Object.values(list||{})){
            if(player&&!player.gmldead)readActor(s,c,player)
          }
        }catch{}
      }
    }
    return Array.from(s.display).slice(0,100)
  }
  function showStats(rows){
    const s=current;
    if(!s||!root.RBC27H2HGameplay?.active||root.RBC27H2HGameplay.authority||
       !Array.isArray(rows)||!rows.length||rows.length>100)return false;
    const next=new Map();
    for(const row of rows){
      if(!Array.isArray(row)||row.length!==2||typeof row[0]!=='string'||row[0].length>340||
         !Array.isArray(row[1])||row[1].length!==displayFields.length||
         !row[1].every(n=>n===null||Number.isFinite(n)&&Math.abs(n)<=100000))return false;
      next.set(row[0],row[1])
    }
    s.display=next;return true
  }
  root.DCLineups=Object.freeze({arm,clear,status,box,applyBox,displayStats,showStats,parseFinal,finalRows});
})(globalThis);

return {}})();
modules["settle"]=(()=>{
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

return {}})();
modules["duel"]=(()=>{
// The game owns gameplay, defense, guest rendering and possession. The two
// scheduled coaches supply the transport to its existing online engine.
;(function(root){
'use strict';
if(root.DCDuel)return;
let session=null,observed=null;
const engine=()=>root.RBC27H2HGameplay;
const validScore=r=>r&&r.home!==r.away&&[r.home,r.away].every(v=>Number.isInteger(v)&&v>=0&&v<=999);
function fixture(s,c){
 try{
  if(!c||!c.gmlteam||!c.gmlteam_score||root.RBC27H2HGameplay?.nflVenue)return null;
  const ids=[0,1].map(i=>Number(root.ds_map_find_value(c.gmlteam[i],'uid')));
  if(!ids.includes(s.home)||!ids.includes(s.away))return null;
  if(!root.RBC27.online?.()&&c!==s.controller)return null;
  const home=Number(c.gmlteam_score[ids.indexOf(s.home)]),away=Number(c.gmlteam_score[ids.indexOf(s.away)]);
  return [home,away].every(v=>Number.isInteger(v)&&v>=0&&v<=999)?{home,away}:null
 }catch{return null}
}
function result(s,c){
 const r=fixture(s,c);
 if(r&&r.home!==r.away)return r
}
function capture(s){
 if(s.teamId!==s.home||s.final||s.failed||s.lastLines)return;
 // Capture before the native match-end handlers release exhibition maps.
 try{s.lastLines=root.DCLineups?.finalRows?.()||null}catch{}
}
function approvedBox(s,score,lines){
 if(!lines||!root.DCLineups?.parseFinal?.(lines,s.home,s.away,s.activeIds))return null;
 return {year:s.year,week:s.week,hostSchool:s.home,roadSchool:s.away,
   home:score.home,away:score.away,lines:lines.map(row=>row.slice())};
}
function finish(s,score){
 if(!s||s!==session||!score||s.final||s.failed)return;
 capture(s);
 s.final=score;
 if(s.teamId===s.home)s.box=approvedBox(s,score,s.lastLines);
 s.send({type:'final',score,...(s.teamId===s.home&&s.box?{box:s.box}:{})});
}
function watch(){
 const R=root.RBC27;
 if(!R?.matchEnd?.listen||observed===R.matchEnd)return;
 R.matchEnd.listen('dynasty-connected-final',{
  before(ctx){
   const s=session;
   if(!s)return;
   const score=result(s,ctx.inst||R.controller());
   if(score){capture(s);return {s,score}}
  },
  after(ctx,prior){if(prior)finish(prior.s,prior.score)}
 });
 observed=R.matchEnd
}

function emit(s,type,data={}){
 if(s===session)s.transmit({type,attempt:s.attempt,...data})
}
function closeEngine(s){
 if(!s?.launched)return;
 s.launched=false;
 try{if(engine()?.active)engine().quit(false)}catch{}
}
function fail(s,why,report=true){
 if(session!==s||s.failed||s.final)return;
 s.failed=why||'Head 2 Head did not start.';
 if(report)emit(s,'error');
 closeEngine(s);
 root.DCLineups?.clear()
}
function leave(){
 const old=session;
 if(!old)return;
 if(!old.final)emit(old,'quit');
 clearInterval(old.timer);
 session=null;
 if(!old.final)closeEngine(old);
 root.DCLineups?.clear()
}
function sendGame(s,kind,payload){
 if(s!==session||s.failed||!s.launched)return false;
 if(payload?.type==='native-game-finished')capture(s);
 emit(s,'engine',{kind,payload});s.tx++;
 if(payload?.type==='native-game-finished'&&s.teamId===s.home)finish(s,result(s,root.RBC27.controller?.()));
 return true
}
function deliver(s,msg){
 try{const ending=msg.payload?.type==='native-game-finished';const score=ending&&result(s,root.RBC27.controller?.());engine().receive(msg.payload,msg.kind);s.rx++;if(ending&&s.teamId===s.away&&s.controller)finish(s,score||result(s,s.controller))}
 catch(e){fail(s,'Head 2 Head could not read the other coach’s update. '+e.message)}
}
function launch(s){
 if(s.launched||s.failed||s.final||s!==session)return;
 try{
  s.launched=true;s.launchTime=Date.now();
  startNativeMatch(root,s,(kind,payload)=>sendGame(s,kind,payload));
  for(const msg of s.backlog.splice(0))deliver(s,msg)
 }catch(e){fail(s,'Head 2 Head could not start. '+e.message)}
}
function pulse(){
 const s=session;
 if(!s||s.failed||s.final)return;
 if(!s.launched){
  if(Date.now()-s.since>45000)return fail(s,'Pairing timed out. Rejoin the matchup with the other coach.');
  emit(s,'ready',{side:s.me,school:s.teamId,home:s.home,away:s.away,week:s.week,year:s.year})
 }else{
  if(Date.now()-s.last>18000)return fail(s,'The other coach disconnected. Retry this matchup together.');
  if(s.teamId===s.home&&engine().active){
   try{
    const display=root.DCLineups?.displayStats?.();
    let lines=[];try{lines=root.DCLineups?.box()}catch{}
    if(display?.length||lines?.length){
      const tag=JSON.stringify([display,lines]);
      if(tag!==s.lastBox||Date.now()-s.boxTime>4500){
       emit(s,'box',{lines,display});s.lastBox=tag;s.boxTime=Date.now()
      }
    }
   }catch{}
  }
  emit(s,'ping',{time:Date.now()})
 }
}
function receive(msg){
 const s=session;
 if(!s||!msg||msg.attempt!==s.attempt||s.failed)return;
 s.last=Date.now();
 switch(msg.type){
 case 'ready':
  if(msg.side!==1-s.me||msg.school!==s.opponent||msg.week!==s.week||msg.year!==s.year||msg.home!==s.home||msg.away!==s.away)
   return fail(s,'The coaches are on different fixtures. Reopen both team screens.');
  if(s.teamId===s.home&&!s.launched)emit(s,'start',{school:s.teamId});
  else if(s.teamId===s.away&&!s.launched)emit(s,'ready',{side:s.me,school:s.teamId,home:s.home,away:s.away,week:s.week,year:s.year});
  break;
 case 'start':
  if(s.teamId===s.away&&msg.school===s.opponent){launch(s);if(!s.failed)emit(s,'ack',{school:s.teamId})}
  break;
 case 'ack':
  if(s.teamId===s.home&&msg.school===s.opponent)launch(s);
  break;
 case 'engine':
  if(!['controls','events','state'].includes(msg.kind)||!msg.payload||typeof msg.payload!=='object')break;
  if(s.launched)deliver(s,msg);
  else if(s.backlog.length<64)s.backlog.push(msg);
  break;
 case 'box':
  if(s.launched&&s.teamId===s.away)try{s.stats=root.DCLineups?.showStats(msg.display);if(root.DCLineups?.applyBox(msg.lines))s.stats=true}catch{}
  break;
 case 'link':
  if(s.launched&&msg.state==='failed')fail(s,'Peer connection lost. Please retry.');
  break;
 case 'ping':emit(s,'pong',{time:msg.time});break;
 case 'pong':{
  const rtt=Date.now()-msg.time;
  if(s.launched&&Number.isSafeInteger(rtt)&&rtt>=0&&rtt<5000)engine().setNetworkRtt?.(rtt);
  break
 }
 case 'final':
  if(s.launched&&validScore(msg.score)){
   s.proposal={home:msg.score.home,away:msg.score.away};
   const b=msg.box;
   if(s.teamId===s.away&&!s.box&&b&&b.week===s.week&&b.year===s.year&&b.hostSchool===s.home&&b.roadSchool===s.away&&
      b.home===msg.score.home&&b.away===msg.score.away)s.box=approvedBox(s,msg.score,b.lines);
  }
  break;
 case 'quit':case 'error':fail(s,'The other coach left or could not start the game. Retry together.',false);break
 }
}
function set(cfg,transmit){
 if(!cfg?.active){leave();return {phase:'idle'}}
 const {home,away,me,week,year,teamId,attempt,path,opponent}=cfg;
 if(![0,1].includes(me)||![home,away,week,year].every(v=>Number.isSafeInteger(v)&&v>=0)||![home,away].includes(teamId)||
    ![home,away].includes(opponent)||opponent===teamId||!attempt||path!=='native')throw Error('That game is no longer scheduled.');
 if(session?.attempt===attempt){session.transmit=transmit;return status()}
 if(session)leave();
 const R=root.RBC27,m=R?.master();
 if(!m||+m.gmlstage!==1||+m.gmlmyteam_id!==teamId||+m.gmlweek!==week||+m.gmlyear!==year||
   R.online?.()||root.RBC27Online?.busy||root.RBC27Home?.state?.away||root.global?.gmlexhibition)
  throw Error('Return to your Dynasty team screen before opening Head 2 Head.');
 if(!engine()?.start||!engine().receive)throw Error('This release did not load Head 2 Head.');
 const s=session={me,home,away,teamId,week,year,opponent,attempt,transmit,send:msg=>emit(s,msg.type,msg),
  tx:0,rx:0,since:Date.now(),last:Date.now(),backlog:[]};
 s.activeIds=new Set();
 for(const school of [home,away]){
  const rows=cfg.rosters?.[school];
  if(Array.isArray(rows))for(const p of rows)if(p?.id!=null)s.activeIds.add(school+'/'+p.id);
 }
 watch();root.DCLineups?.arm({home,away,rosters:cfg.rosters});
 s.timer=setInterval(pulse,1000);pulse();
 return status()
}
function status(){
 const s=session;
 if(!s)return {phase:'idle'};
 const R=root.RBC27,c=R.controller?.(),g=engine();
 const out=(phase,reason='')=>({phase,reason,final:s.final||null,
  ...(s.final&&s.box&&s.box.home===s.final.home&&s.box.away===s.final.away?{box:s.box}:{}),proposal:s.proposal||null,lineups:root.DCLineups?.status?.()?.applied===true,seen:!!s.controller,
  link:s.launched?((s.tx&&s.rx?'Peer connected':'Connecting')+(root.DCLineups?.status?.()?.applied?' · Dynasty rosters':'')+(s.stats||s.lastBox?' · Player stats':'')):''});
 if(s.failed)return out('error',s.failed);
 if(s.final)return out('finished','Return to your school.');
 if(!s.launched)return out('connecting','Both coaches connected. Waiting for the game.');
 if(g?.active&&(fixture(s,c)||g.ready&&s.rx>0)){
  if(c)s.controller=c;
  if(R.matchEnd?.over?.(c))finish(s,result(s,c));
  if(s.final)return out('finished','Return to your school.');
  return out('playing','Head 2 Head · '+(g.authority?'Home':'Away'))
 }
 if(Date.now()-s.launchTime>60000&&!g?.ready||s.controller&&!g?.active){
  fail(s,'The scheduled game did not stay open. Rejoin together.');
  return out('error',s.failed)
 }
 return out('connecting','Loading the scheduled schools…')
}
// Adapter for the two public methods used by the original H2H lobby.
function startNativeMatch(w,cfg,post){
 const engine=w.RBC27H2HGameplay;
 const role=cfg.teamId===cfg.home?'host':'guest';
 const match={role,league:'college',hostTeam:cfg.home,guestTeam:cfg.away,
  hostUniform:0,guestUniform:1,hostName:'Home',guestName:'Away',
  settings:{quarters:2,evenTeams:false,difficulty:'medium'}};
 const transport={};
 function relay(key,args){
  let [msg,second]=args;
  if(typeof msg==='string'&&second&&typeof second==='object'&&['events','controls','state'].includes(msg))[msg,second]=[second,msg];
  const channel=typeof second==='string'&&['events','controls','state'].includes(second)?second:
   /control|input/i.test(key)?'controls':/state|frame|snapshot/i.test(key)?'state':'events';

  if(!msg||typeof msg!=='object')return false;
  return post(channel,msg)
 }
 for(const name of ['sendState','sendControl','sendControls','sendInput','sendEvent','sendEvents','send','sendSnapshot']){
  transport[name]=(...args)=>relay(name,args)
 }
 const link=transport;
 if(w.RBC27Home?.state?.visible)w.RBC27Home.close();
 const result=engine.start(match,link);
 if(result===false||engine.active&&!!engine.authority!==(role==='host'))throw Error('The game declined the scheduled role.');
 return result
}
root.DCDuel=Object.freeze({set,status,receive});
})(globalThis);

return {}})();
modules["runtime"]=(()=>{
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
 return {coach:a?boot.coach():null,ready:!!(root.RBC27Saves&&root.RBSaveStorage&&root.RBC27&&root.RBC27Home?.state?.ready!==false),a,stage:Number(m?.gmlstage),slots:boot.slots(),recruiting:!!root.RBC27Recruiting,defense:!!root.RBDefense,native:['start','receive'].every(k=>typeof root.RBC27H2HGameplay?.[k]==='function')};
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

return {}})();
modules["codec"]=(()=>{
// Byte codec for exported rbc27-save v1 files. No game or network dependencies.
const RBC_MB = 1024 * 1024;
const RBC_GZIP = 24 * RBC_MB, RBC_PLAIN = 96 * RBC_MB, RBC_MAP = 8 * RBC_MB;
const rbcEncoder = new TextEncoder();
const rbcDecoder = new TextDecoder('utf-8', {fatal:true, ignoreBOM:true});
const rbcHex = Array.from({length:256}, (_,i) => i.toString(16).toUpperCase().padStart(2,'0'));
const rbcNibble = new Int8Array(128).fill(-1);
for (let i=0; i<16; i++) {
  rbcNibble[i.toString(16).charCodeAt(0)] = i;
  rbcNibble[i.toString(16).toUpperCase().charCodeAt(0)] = i;
}
function rbcGuard(ok, message='Invalid or unsupported save data.') {
  if (!ok) throw new Error(message);
}
function rbcFromHex(s) {
  rbcGuard(typeof s === 'string' && s.length >= 16 && s.length <= 2 * RBC_MAP && !(s.length % 2), 'Invalid map length.');
  if (typeof Uint8Array.fromHex === 'function') return Uint8Array.fromHex(s);
  const b = new Uint8Array(s.length / 2);
  for (let i=0; i<b.length; i++) {
    const hi = rbcNibble[s.charCodeAt(2*i)], lo = rbcNibble[s.charCodeAt(2*i+1)];
    rbcGuard(hi >= 0 && lo >= 0, 'Invalid hex digit.');
    b[i] = hi * 16 + lo;
  }
  return b;
}
function unpack(hex) {
  const b = rbcFromHex(hex), view = new DataView(b.buffer,b.byteOffset,b.byteLength);
  let at = 0;
  function u32() {
    rbcGuard(at + 4 <= b.length, 'Truncated map header.');
    const n = view.getUint32(at,true); at += 4;
    return n;
  }
  function value() {
    const type = u32();
    if (type === 5) return undefined;
    if (type === 1) {
      const n = u32();
      rbcGuard(at+n <= b.length, 'Truncated map string.');
      const s = rbcDecoder.decode(b.subarray(at,at+n));
      at += n;
      return s;
    }
    rbcGuard(type === 0 || type === 13, 'Unsupported map value type ' + type + '.');
    rbcGuard(at + 8 <= b.length, 'Truncated map number.');
    const n = view.getFloat64(at,true); at += 8;
    rbcGuard(Number.isFinite(n), 'Invalid map number.');
    if (type === 13) {
      rbcGuard(n === 0 || n === 1, 'Invalid boolean in save.');
      return !!n;
    }
    return n;
  }
  rbcGuard(u32() === 403, 'Expected a GameMaker map.');
  const count = u32();
  rbcGuard(count <= 65536 && count*12 <= b.length - at, 'Invalid map entry count.');
  const out = {};
  for (let i=0; i<count; i++) {
    const key = value();
    rbcGuard(typeof key === 'string' && !Object.hasOwn(out,key), 'Invalid or duplicate map key.');
    Object.defineProperty(out,key,{value:value(),enumerable:true,writable:true,configurable:true});
  }
  rbcGuard(at === b.length, 'Unexpected data at end of map.');
  return out;
}
function pack(obj) {
  rbcGuard(obj && typeof obj === 'object' && !Array.isArray(obj) &&
    [Object.prototype,null].includes(Object.getPrototypeOf(obj)), 'Expected a map object.');
  const keys = Object.keys(obj), parts = [];
  let size = 8;
  rbcGuard(keys.length <= 65536, 'Too many map entries.');
  function add(v) {
    if (typeof v === 'string') {
      rbcGuard(v.length <= RBC_MAP, 'Map string is too long.');
      const b = rbcEncoder.encode(v);
      size += 8 + b.length;
      parts.push(b);
    } else {
      rbcGuard(v === undefined || typeof v === 'boolean' || Number.isFinite(v), 'Unsupported map value.');
      parts.push(v);
      size += v === undefined ? 4 : 12;
    }
    rbcGuard(size <= RBC_MAP, 'Map is too large.');
  }
  for (const key of keys) { add(key); add(obj[key]); }
  const b = new Uint8Array(size), view = new DataView(b.buffer);
  let at = 0;
  function u32(v) { view.setUint32(at,v,true); at += 4; }
  u32(403); u32(keys.length);
  for (const part of parts) {
    if (part === undefined) u32(5);
    else if (part instanceof Uint8Array) {
      u32(1); u32(part.length); b.set(part,at); at += part.length;
    } else {
      u32(typeof part === 'boolean' ? 13 : 0);
      view.setFloat64(at,Number(part),true); at += 8;
    }
  }
  if (typeof b.toHex === 'function') return b.toHex().toUpperCase();
  const chunks = [];
  for (let i=0; i<size; i += 8192) {
    let chunk = '';
    for (let j=i; j<Math.min(i+8192,size); j++) chunk += rbcHex[b[j]];
    chunks.push(chunk);
  }
  return chunks.join('');
}
async function rbcStream(bytes, compress) {
  const limit = compress ? RBC_GZIP : RBC_PLAIN;
  const transform = compress ? new CompressionStream('gzip') : new DecompressionStream('gzip');
  const reader = new Blob([bytes]).stream().pipeThrough(transform).getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const {done,value} = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel();
      throw new Error('Save file exceeds size limit.');
    }
    chunks.push(value);
  }
  const result = new Uint8Array(total);
  let offset = 0;
  for (const b of chunks) { result.set(b,offset); offset += b.byteLength; }
  return result;
}
function rbcCheckMeta(meta) {
  rbcGuard(meta?.format === 'rbc27-save' && meta.version === 1, 'Select an exported .rbc save (version 1).');
  for (const key of ['year','week','teamId']) {
    rbcGuard(Number.isSafeInteger(meta[key]) && meta[key] >= 0, 'Invalid save metadata for ' + key + '.');
  }
  rbcGuard(typeof meta.team === 'string' && meta.team.length <= 256, 'Invalid save team.');
}
async function readSave(input) {
  const bytes = input instanceof ArrayBuffer ? new Uint8Array(input) : input;
  rbcGuard(bytes instanceof Uint8Array && bytes.length <= RBC_GZIP && bytes[0] === 31 && bytes[1] === 139,
    'Select a valid compressed .rbc save under 24 MB.');
  const {ini,...meta} = JSON.parse(rbcDecoder.decode(await rbcStream(bytes,false)));
  return parseInitialINI(ini,meta)
}
function parseInitialINI(ini,meta){
  rbcCheckMeta(meta);
  rbcGuard(typeof ini === 'string' && /^\[savegame\]\r?\n/.test(ini), 'Missing savegame section.');
  const fields = Object.create(null), layout = [];
  let start = 0;
  while (start < ini.length) {
    rbcGuard(layout.length < 100000, 'Too many lines in save.');
    const next = ini.indexOf('\n',start);
    const end = next === -1 ? ini.length : next;
    const cr = next !== -1 && ini[end-1] === '\r';
    const line = ini.slice(start,cr ? end-1 : end);
    const eol = next === -1 ? '' : cr ? '\r\n' : '\n';
    start = end + 1;
    if (!layout.length || !line || /^[;#]/.test(line)) { layout.push({line,eol}); continue; }
    const sep = line.indexOf('='), key = line.slice(0,sep), first = line[sep+1];
    rbcGuard(sep > 0 && sep <= 512 && !Object.hasOwn(fields,key), 'Invalid or duplicate field in save.');
    // Some in-season fields are raw JSON when the text contains both quote styles.
    const quote = first === '"' || first === "'" ? first : '';
    if (quote) rbcGuard(line.length >= sep+3 && line.endsWith(quote), 'Invalid quoting for ' + key + '.');
    fields[key] = quote ? line.slice(sep+2,-1) : line.slice(sep+1);
    layout.push({key,quote,eol});
  }
  rbcGuard(Object.hasOwn(fields,'year') && Object.hasOwn(fields,'week') && Object.hasOwn(fields,'myteam_id'), 'Incomplete dynasty save.');
  return {meta,fields,layout};
}
function initialINI(doc) {
  const {meta,fields,layout} = doc;
  rbcCheckMeta(meta);
  rbcGuard(Array.isArray(layout) && fields && layout[0]?.line === '[savegame]', 'Expected the original save layout.');
  const lines = [], seen = new Set();
  let length = 0;
  function add(key,quote,eol) {
    const v = fields[key];
    rbcGuard(typeof v === 'string' && !/[\r\n\0]/.test(v), 'Invalid text for field ' + key + '.');
    // Keep the source field's delimiter unless an edit would close it prematurely.
    // Exports use raw JSON when a value contains both apostrophes and double quotes.
    if ((quote && v.includes(quote)) || (!quote && /^['"]/.test(v))) {
      quote = !v.includes('"') ? '"' : !v.includes("'") ? "'" : '';
      rbcGuard(quote || !/^['"]/.test(v), 'Cannot safely quote field ' + key + '.');
    }
    length += key.length + v.length + 3 + eol.length;
    rbcGuard(length <= RBC_PLAIN, 'Save file exceeds size limit.');
    lines.push(key+'='+quote+v+quote+eol);
    seen.add(key);
  }
  for (const {line,key,quote,eol} of layout) {
    if (line !== undefined) lines.push(line+eol);
    else if (Object.hasOwn(fields,key)) add(key,quote,eol);
  }
  for (const key of Object.keys(fields)) if (!seen.has(key)) {
    rbcGuard(/^[A-Za-z_][A-Za-z_0-9]{0,511}$/.test(key), 'Invalid new field name.');
    if (!lines.at(-1).endsWith('\n')) lines.push(layout[0].eol);
    add(key,typeof fields[key] === 'string' && fields[key].includes('"') ? "'" : '"',layout[0].eol);
  }
  return lines.join('');
}

async function writeSave(doc) {
  const plain=rbcEncoder.encode(JSON.stringify({...doc.meta,ini:initialINI(doc)}));
  rbcGuard(plain.length<=RBC_PLAIN,'Save file exceeds size limit.');
  return rbcStream(plain,true);
}

return {unpack,pack,readSave,parseInitialINI,initialINI,writeSave}})();
modules["merge"]=(()=>{
const {unpack, pack}=modules["codec"];

// Work on new maps of immutable strings. Coach settings, records, roster, staff,
// recruits and facilities stay with each coach. No input bytes are changed.
function check(ok, message) {
  if (!ok) throw new Error(message);
}

function integer(value, label, min = 0, max = 100000) {
  const n = Number(value);
  check(value !== null && value !== '' && Number.isSafeInteger(n) && n >= min && n <= max,
    'Invalid ' + label + ' in the exported save.');
  return n;
}

function header(doc) {
  const {meta, fields: f} = doc;
  check(meta && f && f.co_mode === '1' && f.rb_coach_side === 'college',
    'Both saves must be College Coach Mode exports.');
  const count = integer(f.teamlist, 'team list size', 2, 2000);
  const id = integer(f.myteam_id, 'school ID', 0, count - 1);
  const year = integer(f.year, 'season', 1);
  const week = integer(f.week, 'week', 0, 100);
  const last = integer(f.last_week_regular, 'regular season length', 1, 50);
  check(year === +meta.year && week === +meta.week && id === +meta.teamId,
    'This export’s header and save slot disagree. Export the slot again.');
  check(f.rbc27_schedule_seed && f.schedule && f['teamlist_' + id],
    'The team or schedule is missing from this export.');
  check(week <= last + 1, 'Postseason games cannot be merged. Keep the last synced pair.');
  return {id, count, year, week, last};
}

function keyOf(game) {
  return [+game.week, +game.away_team, +game.home_team, game.cid, game.mid].join('/');
}

function includes(game, id) {
  return +game.home_team === id || +game.away_team === id;
}

function played(game) {
  return +game.home_score >= 0 && +game.away_score >= 0;
}

function schedule(doc, context) {
  const f = doc.fields, {count, year, last} = context;
  const length = integer(f.schedule, 'schedule length', 1, 30000);
  const meetings = new Set(), rows = [], byKey = new Map();
  let latest = -1, postseason = false;
  const fixed = [], conferenceSeeds = [];
  for (let i = 0; i < length; i++) {
    const field = 'schedule_' + i;
    check(f[field], 'Incomplete schedule. Export a complete save from the game.');
    const game = unpack(f[field]);
    const w = integer(game.week, 'fixture week', 0, 100);
    check(+game.year === year, 'The schedule is from another season.');
    // Postseason bracket placeholders can repeat, and remain host-owned.
    if (w > last) {
      // The annual Army–Navy game is hardwired before either coach plays.
      if (game.cat === 'an' && game.home_src === 'tm:teams:' + game.home_team &&
          game.away_src === 'tm:teams:' + game.away_team && !played(game)) fixed.push({game, field});
      // One conference final can be seeded as early as Week 13. Its CPU
      // participants belong to the host schedule. Never replace either
      // coach’s own championship assignment or an already played contest.
      else if (game.cat === 'cc' && +game.home_score === -1 && +game.away_score === -1) {
        const home=integer(game.home_team,'championship home school',-1,count-1);
        const away=integer(game.away_team,'championship away school',-1,count-1);
        check(!includes(game,context.id) && (home < 0 || home !== away),
          'A coach’s postseason bracket is already seeded. Keep both original exports.');
        conferenceSeeds.push({field,game});
      }
      else if (+game.home_team >= 0 || +game.away_team >= 0 || +game.home_score >= 0 || +game.away_score >= 0) postseason = true;
      continue;
    }
    const home = integer(game.home_team, 'home school', 0, count - 1);
    const away = integer(game.away_team, 'away school', 0, count - 1);
    for (const id of [home, away]) {
      const key = w + ':' + id;
      check(!meetings.has(key), 'A school appears twice in Week ' + w + '. Check the schedule.');
      meetings.add(key);
    }
    const h = integer(game.home_score, 'home score', -1, 999);
    const a = integer(game.away_score, 'away score', -1, 999);
    check((h < 0) === (a < 0), 'Incomplete score in Week ' + w + '.');
    if (h >= 0) latest = Math.max(latest, w);
    const row = {game, field};
    rows.push(row);
    byKey.set(keyOf(game), row);
  }
  check(rows.length > 0, 'No regular-season games found.');
  check(!postseason && !+f.playoffs, 'The postseason bracket is already seeded. Keep your original exports.');
  return {rows, byKey, latest, fixed, conferenceSeeds};
}

function fixtureResult(game, id) {
  if (!played(game)) return 'unplayed';
  const margin = (+game.home_score - +game.away_score) * (+game.home_team === id ? 1 : -1);
  return margin > 0 ? 'win' : margin < 0 ? 'loss' : 'tie';
}

function writeFixtures(doc, rows) {
  const f = doc.fields, id = +f.myteam_id;
  const games = rows.map(r => r.game).filter(g => includes(g, id)).sort((x,y) => +x.week - +y.week);
  check(games.length > 0, 'This school has no games on the league schedule.');
  const history = new Map();
  const n = integer(f.fixturelist, 'fixture count', 0, 100);
  for (let i = 0; i < n; ++i) {
    const fixture = unpack(f['fixture_' + i]);
    check(+fixture.week <= +f.last_week_regular || fixture.cat === 'an', 'A postseason game has already been assigned.');
    history.set(keyOf(fixture), fixture);
  }
  const fixtures = games.map(game => pack({
    ...history.get(keyOf(game)),
    week: game.week, away_team: game.away_team, home_team: game.home_team,
    away_score: game.away_score, home_score: game.home_score,
    human_win: fixtureResult(game, id), cid: game.cid, mid: game.mid, cat: game.cat
  }));
  for (const key of Object.keys(f)) if (/^fixture_\d+$/.test(key) && +key.slice(8) >= fixtures.length) delete f[key];
  f.fixturelist = String(fixtures.length);
  fixtures.forEach((raw, i) => { f['fixture_' + i] = raw; });
  return doc;
}

// Validate the fresh host schedule and assign fixtures to the new coach.
function rebuildFixtures(doc) {
  const ctx = header(doc);
  const board = schedule(doc, ctx);
  return writeFixtures(doc, [...board.rows, ...board.fixed]);
}

return {rebuildFixtures}})();
modules["claim"]=(()=>{
// Create a second coach from the unplayed league, using only its exported data.
const {unpack, pack}=modules["codec"];
const {rebuildFixtures}=modules["merge"];

function requireClaim(ok, message) {
  if (!ok) throw new Error(message);
}

const claimPositions = {QB:1,RB:2,TE:3,WR:4,OL:5,DL:6,OLB:7,MLB:7,DB:8,S:9,K:10,P:10};

function requireStarter(doc) {
  const f = doc?.fields;
  requireClaim(f && f.co_mode === '1' && f.rb_coach_side === 'college' &&
    +f.year === 1 && +f.week === 0 && f.stage === '1' &&
    +doc.meta?.year === 1 && +doc.meta?.week === 0 && +doc.meta?.teamId === +f.myteam_id &&
    +f.matchcount === 0 && +f.gamestarts === 0 && +f.roster === 24 && +f.stafflist === 2 &&
    Number.isInteger(+f.teamlist) && +f.teamlist > 32 && +f.teamlist <= 2000,
    'Open a fresh Year 1, Week 0 College Head Coach save with its starting 24-player roster.');
  requireClaim(!JSON.parse(f.rb_coach_mode || '{}').role,
    'Select a head coach slot to start the league.');
  return f;
}

function availableSchool(team, id, owner) {
  return id !== +owner && id === +team.uid && +team.active === 1 && team.name &&
    +team.rb_dynasty_roster_year === 1 && +team.rb_dynasty_initial_size === 24 &&
    typeof team.rb_dynasty_roster === 'string';
}

function listSchools(doc) {
  const f = requireStarter(doc), schools = [];
  for (let id=0; id < +f.teamlist; ++id) {
    const t = unpack(f['teamlist_' + id]);
    if (availableSchool(t, id, f.myteam_id)) schools.push({id, name:t.name, abbr:t.tla || ''});
  }
  return schools.sort((a,b) => a.name.localeCompare(b.name,'en'));
}

function starterName(value) {
  const name = typeof value === 'string' ? value.trim() : '';
  requireClaim(/^[\p{L}\p{M} .’'\-]{1,24}$/u.test(name) && /\p{L}/u.test(name),
    'Enter first and last names of up to 24 letters each. Spaces, periods, apostrophes and hyphens are allowed.');
  return name;
}

function nativePlayer(template, player, school, previous) {
  const position = claimPositions[player.pos];
  requireClaim(position && template.rb_depth_pos === player.pos &&
      typeof player.name === 'string' && typeof player.id === 'string' &&
      player.id.startsWith(school.uid + '-') && player.name.trim().includes(' ') &&
      Number.isFinite(player.stars) && Number.isFinite(player.nil) &&
      player.age >= 18 && player.age <= 24,
    'The exported roster or depth chart is incomplete. Choose another school or use a fresh export.');
  const name = player.name.trim(), split = name.lastIndexOf(' ');
  const real = +player.rb_community_roster === 1;
  const tier = player.rb_talent_tier ?? player.stars;
  const band = Math.max(1, Math.min(5, Math.round(tier)));
  const result = {...template,
    fname: player.rb_community_first || name.slice(0,split),
    lname: player.rb_community_last || name.slice(split+1),
    position, age: player.age, teamid: real ? +school.uid : String(school.uid),
    skin: player.skin, face_x: player.face_x, face_y: player.face_y,
    injury_week: player.injuredWeeks || 0, signed_year: player.joined || 1,
    hof: false, kr: false, resting: 0, suspended: 0, meetingdone: 0,
    xp: 0, xp_level: 1, skill_points: 0, xp_gain: 0, condition: 100,
    rb_depth_pos: player.pos, rb_dynasty_id: player.id, rb_reserve: 0,
    rb_nil_stars: band, rb_roster_star_tier: tier,
    rb_recruit_potential_tier: band, rb_stat_band_v2: band,
    rb_nil_cost: player.nil, rc_cost: player.nil,
    rb_facescan_id: player.rb_facescan_id || '', rb_year1_real_roster: real ? 1 : 0,
    rb_native_rating_source: real ? 'community_csv' : 'procedural_prestige',
    curriculum_vitae: String(template.curriculum_vitae || '').split(previous.name).join(school.name)
  };
  for (const attr of ['Speed','Stamina','Strength','Skill']) {
    const current = player['rb'+attr], max = player['rbMax'+attr];
    requireClaim(Number.isFinite(current) && Number.isFinite(max) && current >= 0 && max >= current && max <= 10,
      'This player is missing a valid rating. Choose a fresh roster.');
    result[attr.toLowerCase()] = current;
    result['max_'+attr.toLowerCase()] = max;
  }
  for (const key of Object.keys(result)) {
    if (key.startsWith('stat_')) result[key] = 0;
    if (key.startsWith('season_')) result[key] = player.stats?.[key.slice(7)] ?? 0;
    if (key.startsWith('career_')) result[key] = player.careerStats?.[key.slice(7)] ?? 0;
  }
  return result;
}

function claim(doc, schoolId, firstName, lastName) {
  const source = requireStarter(doc), id = Number(schoolId);
  requireClaim(Number.isInteger(id) && id >= 0 && id < +source.teamlist, 'Choose a school from this league.');
  const target = unpack(source['teamlist_' + id]);
  requireClaim(availableSchool(target, id, source.myteam_id), 'Choose a different active college program.');
  const first = starterName(firstName), last = starterName(lastName);
  const host = unpack(source['teamlist_' + source.myteam_id]);
  const players = JSON.parse(target.rb_dynasty_roster);
  requireClaim(Array.isArray(players) && players.length === 24 && new Set(players.map(p => p.id)).size === 24,
    'This school lacks a full 24-player starter roster.');
  const f = Object.assign(Object.create(null), source);
  // An independent slot and trophy collection keep the original coach intact.
  const slot = +doc.meta.slot === 1 ? 2 : 1;
  const guest = {...doc, fields:f, meta:{...doc.meta,teamId:id,team:target.name,slot}};
  const uid = Array.from(crypto.getRandomValues(new Uint8Array(12)), x => (x%36).toString(36)).join('');
  const trophies = JSON.parse(decodeURIComponent(f.rb_trophies));
  Object.assign(trophies,{id:uid,slot,name:Array.from(first)[0]+'. '+last,at:{y:1,w:0},
    seasons:[],awards:[],records:[],career:null});
  Object.assign(f,{
    myteam_id: String(id), fname_coach:first, lname_coach:last, fname:first, lname:last,
    rb_trophy_id: uid, rb_trophies: encodeURIComponent(JSON.stringify(trophies)),
    rb_people:'', rb_portal_moods:'', rb_coach_decisions:'', rbc27_recruit_pool:'',
    rbc27_coordinator_scout_reports:'', rb_past_champs:'', rb_nfl_state:'',
    prematch_dilemma_done:'0', purchased_credit:'0', season_credits_purchased:'0',
    recruitment_credits: f.recruitment_credits_cap, rc_season_earned:f.recruitment_credits_cap,
    rc_lifetime_earned:'0', rc_lifetime_spent:'0'
  });
  // Non-roster details (staff, facilities, recruitment cap, cosmetic and
  // academic templates) are shared starting conditions, then evolve separately.
  const zero = unpack(f.teamlist_0);
  const staff = {};
  for (let j=0; j<+f.stafflist; ++j) {
    const person = unpack(f['stafflist_'+j]);
    staff[+person.position === 101 ? 'DC' : 'OC'] = [person.fname + ' ' + person.lname,person.age];
  }
  zero.rb_coach_people = JSON.stringify({v:1,next:1,c:{},start:1,st:{[id]:staff}});
  delete zero.rb_job_security;
  delete zero.rb_news;
  f.teamlist_0 = pack(zero);
  target.rb_year1_native_seeded = 1;
  f['teamlist_'+id] = pack(target);
  // Depth-chart edits can change the host's roster ordering before the
  // invite. Never use a QB's position-specific template for a defender.
  const byPosition = new Map();
  for (let i=0; i<+source.roster; i++) {
    const template=unpack(source['roster_'+i]), position=template.rb_depth_pos;
    if (!byPosition.has(position)) byPosition.set(position,[]);
    byPosition.get(position).push(template);
  }
  players.forEach((player,i) => {
    const template=byPosition.get(player.pos)?.shift();
    requireClaim(template, 'The starting depth chart has changed. Use a new College Head Coach team.');
    f['roster_'+i] = pack(nativePlayer(template, player, target, host));
  });
  return rebuildFixtures(guest);
}

return {listSchools,claim}})();
modules["league"]=(()=>{
// The host's league is the only authority. Inputs from both coaching seats
// are serialized into one durable commit before the next revision is visible.
const fail=(ok,message)=>{if(!ok)throw Error(message)}
const stamp=o=>Number(o.year)*100+Number(o.week)
function summary(s,me){
 const {reports=[],...shared}=s
 const confirmed=[!!reports[0],!!reports[1]];
 return {...shared,me,proposal:reports[1-me]||null,roomCode:s.roomCode??null,roomId:s.roomId??null,
  confirmed,disputed:confirmed.every(Boolean)&&!s.score,
  backup:s.saved?.[me]===(s.done[me]||stamp(s))}
}
function clearRoom(s){
 s.roomCode=null;s.roomId=null;s.reports=[null,null];s.box=null
}
function resetPair(s){
 clearRoom(s);s.paths=[null,null];s.attempt=null
}
function currentMatch(s){
 const m=s.match;
 return !!(s.playing&&m&&!m.played&&(m.week===s.week||s.opening)&&!s.score&&!s.done.some(Boolean)&&
   m.home!==m.away&&s.teams.length===2&&s.teams.every(t=>t.id===m.home||t.id===m.away))
}
function validScore(f){
 return [f?.home,f?.away].every(v=>Number.isInteger(v)&&v>=0&&v<1000)&&f.home!==f.away
}
function confirmResult(s,me,f){
 fail(s.roomId&&f?.roomId===s.roomId,'That matchup has expired. Rejoin the scheduled game.');
 fail(validScore(f),'Enter both final scores after overtime.');
 if(s.score){
  fail(s.score.home===f.home&&s.score.away===f.away,'The confirmed result is already final.');
  return
 }
 fail(!s.opening&&currentMatch(s)&&s.roomCode&&s.huddle.every(Boolean),'The matchup is no longer active.');
 const box=f.box
 if(s.teams[me].id===s.match.home){
  s.box=box&&box.year===s.year&&box.week===s.week&&box.home===f.home&&box.away===f.away&&
   box.hostSchool===s.match.home&&box.roadSchool===s.match.away&&
   globalThis.DCLineups?.parseFinal?.(box.lines,s.match.home,s.match.away)?
   {year:s.year,week:s.week,home:f.home,away:f.away,hostSchool:s.match.home,roadSchool:s.match.away,lines:box.lines}:null
 }
 s.reports[me]={home:f.home,away:f.away};
 const other=s.reports[1-me];
 if(other&&other.home===f.home&&other.away===f.away){
  s.score={week:s.week,home:f.home,away:f.away};
  s.roomCode=null
 }
}
function updateInfo(s,w){
 const W=globalThis.DCWorld
 const next=W.meeting(w);
 if(['home','away','week','played'].some(k=>s.match?.[k]!==next?.[k])){
  resetPair(s);s.huddle=[false,false];s.score=null
 }
 s.opening=!!(+w.week===0&&next?.week===1&&!next.played&&!W.fixture(w,+w.hostId,0)&&!W.fixture(w,+w.guestId,0));
 s.overview=s.teams.map(({id})=>{
  const t=w.teams[id],g=W.fixture(w,id,w.week),opp=g?w.teams[+g.home_team===id?+g.away_team:+g.home_team]:null;
  return {record:[+t.wins||0,+t.losses||0,+t.ties||0],rank:Math.floor(+t.ranking_pos||0),abbr:String(t.tla||t.name).slice(0,5),
    opponent:opp?.name||'',home:g?+g.home_team===id:false,players:w.rosters?.[id]?.length||0}
 });
 s.match=next;s.choices=s.match?[]:W.availableWeeks(w);s.w++;
}
function acceptFrame(db,s,me,f){
 const W=globalThis.DCWorld,R=globalThis.DCRecruit;
 let final=s.score,fixture=s.match;
 const now=stamp(s),turn=stamp(f),next=turn>now,other=1-me;
 fail(s.claim&&Number(f.teamId)===s.teams[me].id,'This school belongs to another coach.');
 fail(Number.isInteger(f.week)&&Number.isInteger(f.year)&&f.week>=0&&f.week<=64&&f.year>0&&turn>=now&&
   (!next||s.playing&&W.canAdvance(db.get('world'),f)),'Rejoin at the current league week.');
 if(next&&fixture&&!fixture.played&&f.year*100+f.week>s.year*100+fixture.week){
   fail(s.score&&s.score.week===fixture.week,'Play the scheduled Head 2 Head match together before advancing.');
 }
 if(next&&s.done[other]&&turn!==s.done[other]){
   fail(false,'The two saves have reached different weeks. Reopen your last shared checkpoint.');
 }
 fail(!s.done[me]||s.done[me]===turn,'Waiting for the other coach to finish.');
 const bye=!!(s.opening&&next&&+f.week===1);
 if(s.opening&&next&&s.attempt)fail(bye,'Both schools need to finish the Week 0 bye before Game 1.');
 if(next&&!bye&&(s.roomId||s.attempt))fail(s.score,'Both coaches must confirm the native result before advancing.');

 if(f.world){
  fail(stamp(f.world)===turn&&Number(f.world.teamId)===s.teams[me].id,'Mismatched school view.');
  fail(!s.playing||f.scheduleVersion===s.scheduleVersion,'A schedule change is arriving.');
  db.put((next?'next':'school')+me,f.world)
 }
 if(next)fail(f.world,'Finish a week with a game result.');
 const key=(next?'poolNext':'pool')+me;
 if(f.pool){
  const base=db.get(key)||db.get('pool'+me)
  const pool=R.patch(base,f.pool,true);
  fail(pool&&Number(pool.team)===s.teams[me].id&&pool.week===f.week&&pool.year===f.year&&pool.rows.length<=5000,'Bad recruiting update.');
  db.put(key,pool)
 }
 let merged=false;
 if(next){
  s.done[me]=turn;
  if(s.done[other]){
   for(let i=0;i<2;i++){
    const n=db.get('next'+i);
    fail(n&&stamp(n)===turn,'Waiting for the other game.');
    db.put('school'+i,n);db.write('next'+i,null);
    db.put('pool'+i,db.get('poolNext'+i));db.write('poolNext'+i,null)
   }
   s.year=+f.year;s.week=+f.week;s.votes=[0,0];s.done=[0,0];s.score=null;
   if(!bye||!s.attempt){s.huddle=[false,false];resetPair(s)}
   else if(s.paths?.[0]==='native'){s.roomId=s.attempt;s.roomCode='P2P';s.reports=[null,null]}
   merged=true
  }
 }
 if((!next&&f.world)||merged){
  const a=db.get('school0'),b=db.get('school1');
  if(a&&b&&stamp(a)===stamp(b)){
   const prev=db.get('world');
   const joint=W.combine(a,b,prev,merged&&final?{score:fixture.home===a.teamId?[final.home,final.away]:[final.away,final.home]}:{});
   fail(joint&&joint.hostId!=null&&joint.guestId!=null,'The league is still connecting.');
   if(merged&&final){
    s.lastFinal={...final,year:prev.year,homeId:fixture.home,awayId:fixture.away};
   }
   db.put('world',joint);updateInfo(s,joint);s.playing=true;s.seedReady=false;db.write('seed',null)
  }
 }
 if((!next&&f.pool)||merged){
  const pair=[db.get('pool0'),db.get('pool1')];
  if(pair.every(Boolean)){
   const shared=R.normalize(pair,db.get('boards'));
   if(!shared||!R.summary(shared).shared)return;
   const info=R.summary(shared);
   s.signed=[info.committedA,info.committedB];s.prospects=info.shared;s.contested=info.contested;
   db.put('boards',shared);s.b++
  }else if(merged&&db.get('boards')?.[0]?.year!==s.year){db.write('boards',null);s.b++;s.prospects=0;s.signed=[0,0];s.contested=0}
 }
}
function mutate(db,op,s,me,f,data=f){
 if(op==='claim'){
  fail(me===1&&!s.claim,'This coach is already connected.');
  const team=db.get('schools').find(x=>+x.id===+f.id);
  fail(team&&team.id!==s.teams[0].id,'Choose a different school.');
  for(const k of ['first','last'])fail(typeof f[k]==='string'&&/^[\p{L}\p{M} .’'\-]{1,24}$/u.test(f[k])&&/\p{L}/u.test(f[k]),'Enter a first and last name.');
  s.teams.push({id:+team.id,name:team.name});s.claim={id:team.id,first:f.first,last:f.last}
 }else if(op==='seed'){
  fail(me===0&&s.claim&&!s.playing&&typeof data==='string'&&data.length>=128&&data.length<=96000000,'Invalid school setup.');
  db.put('seed',data);s.seedReady=true;
 }else if(op==='frame')acceptFrame(db,s,me,f)
 else if(op==='vote'){
  fail(s.playing&&!s.done.some(Boolean)&&!s.match&&s.choices.includes(f.week),'Choose an available matchup week.');
  s.votes[me]=f.week;
  if(s.votes[0]===s.votes[1]){
   const w=globalThis.DCWorld.reschedule(db.get('world'),f.week);
   db.put('world',w);
   for(let i=0;i<2;i++){
    const old=db.get('school'+i);
    if(old?.schedule){old.schedule=i?w.schedule.filter(x=>+x.home_team===old.teamId||+x.away_team===old.teamId):w.schedule;db.put('school'+i,old)}
   }
   updateInfo(s,w);s.votes=[0,0];s.scheduleVersion++
  }
 }else if(op==='huddle'){
  fail(currentMatch(s),'No open head-to-head game this week.');
  fail(typeof f?.ready==='boolean','Missing readiness flag.');
  const path=f.ready?(f.path??null):null;
  fail(!f.ready||path==='native','Join through Play Head 2 Head.');
  s.paths??=[null,null];
  if(!f.ready||path!==s.paths[me]){clearRoom(s);s.attempt=null}
  s.paths[me]=path;s.huddle[me]=f.ready;
  if(path&&s.paths.every(p=>p===path)&&!s.attempt){
   s.attempt=crypto.randomUUID();
   if(path==='native'&&!s.opening){
    s.roomId=s.attempt;s.roomCode='P2P';s.reports=[null,null]
   }
  }
 }else if(op==='confirm'){
  confirmResult(s,me,f)
 }else throw Error('Unknown action.')
}
function create(db,f){
 fail(Number.isInteger(f.teamId)&&Array.isArray(f.schools)&&f.schools.length>0&&f.schools.length<2001,'Invalid league setup.');
 db.put('schools',f.schools);
 return {saved:[0,0],teams:[{id:f.teamId,name:f.team}],week:0,year:1,claim:null,seedReady:false,playing:false,rev:0,done:[0,0],votes:[0,0],scheduleVersion:0,match:null,choices:[],prospects:0,contested:0,huddle:[false,false],paths:[null,null],attempt:null,score:null,w:0,b:0}
}

// Only the host runs this class. record changes are copy-on-write, so a failed
// native report or failed IndexedDB commit cannot advance either player's week.
async function openLeague(store,notify=()=>{}){
 const entries=await store.read();
 let tail=Promise.resolve();
 async function perform(me,op,value){
  fail(me===0||me===1,'Unknown coach.');
  const dirty=new Map();
  const get=k=>dirty.has(k)?dirty.get(k):entries.get(k)??null;
  const put=(k,v)=>dirty.set(k,v);
  const db={get,put,write:put};
  let state=structuredClone(get('state'));
  if(!state){
   fail(op==='create'&&!me,'The host must open their league.');
   state=create(db,value);
  }else{
   if(op==='status')return summary(state,me);
   if(op==='schools'){fail(me===1&&!state.claim,'School already selected.');return get('schools')}
   if(op==='seed'&&value==null){fail(me===1&&state.seedReady,'Waiting for the host to prepare your team.');return get('seed')}
   if(op==='checkpoint'&&value==null){
    const saved=get('save'+me);
    // A coach waiting for a merge has already moved to the next turn.
    // Keep an older save on disk but never import it as the current one.
    return saved?.when===(state.done[me]||stamp(state))?{...saved}:null;
   }
   if(op==='project'){
    const {w,b,turn}=value,world=w!==state.w?get('world'):null;
    const boards=b!==state.b?get('boards'):null;
    // Avoid transferring every CPU roster when only one coach made a change.
    if(world&&turn===stamp(state)){
     const {cpu,...light}=world;return {w:state.w,b:state.b,world:light,boards};
    }
    return {w:state.w,b:state.b,world,boards};
   }
   if(op==='checkpoint'){
    const {when,ini}=value;
    fail(state.playing&&when===(state.done[me]||stamp(state)),'Save belongs to another week.');
    fail(typeof ini==='string'&&ini.length<=96000000&&ini.startsWith('[savegame]'),'Check your coach slot.');
    const n=k=>Number(new RegExp('^'+k+'="?([0-9]+)','m').exec(ini)?.[1]);
    fail(n('myteam_id')===state.teams[me].id&&n('year')*100+n('week')===when&&n('stage')===1,'Check your coach slot and week.');
    put('save'+me,{ini,when});state.saved[me]=when;
   }else if(op==='unpair'){
    fail(!me,'Only the host can disconnect the session.');
    if(!state.score&&!state.done.some(Boolean)&&!state.reports?.some(Boolean)){
     resetPair(state);state.huddle=[false,false];
    }
   }else{
    fail(['frame','vote','claim','seed','huddle','confirm'].includes(op),'Unsupported league request.');
    if(op==='vote')for(let i=0;i<2;i++)put('school'+i,structuredClone(get('school'+i)));
    mutate(db,op,state,me,value);
   }
  }
  state.rev++;
  put('state',state);
  await store.write(dirty);
  for(const [k,v] of dirty)if(v===null)entries.delete(k);else entries.set(k,v);
  // A dropped peer notification must not reject or stall a committed turn.
  // A reconnect obtains the durable revision with a fresh status request.
  try{Promise.resolve(notify(state.rev)).catch(()=>{})}catch{}
  return summary(state,me)
 }
 return (me,op,value)=>{
  const task=tail.then(()=>perform(me,op,value));tail=task.catch(()=>{});return task
 }
}

async function database(id) {
 const db=await new Promise((ok,no)=>{
  const req=indexedDB.open('ConnectedCoach-v1',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('saves');
  req.onsuccess=()=>ok(req.result);
  req.onerror=()=>no(req.error)
 });
 const prefix=id+'/';
 function transaction(mode,fn){
  return new Promise((ok,no)=>{
   const tx=db.transaction('saves',mode),st=tx.objectStore('saves');
   let result;
   tx.oncomplete=()=>ok(result);
   tx.onabort=()=>no(tx.error||Error('Could not save the league. Check available storage.'));
   try{result=fn(st)}catch(e){tx.abort();no(e)}
  })
 }
 return {read:()=>transaction('readonly',st=>{
   const m=new Map(),query=st.openCursor(IDBKeyRange.bound(prefix,prefix+'\uffff'));
   query.onsuccess=()=>{const row=query.result;if(row){m.set(row.key.slice(prefix.length),row.value);row.continue()}};
   return m
  }),write:updates=>transaction('readwrite',st=>{
   for(const [k,v] of updates)v===null?st.delete(prefix+k):st.put(v,prefix+k)
  }),close:()=>db.close()}
}

return {openLeague,database}})();
modules["pair"]=(()=>{
// Manual, data-only WebRTC setup. Exchange one completed offer and one
// completed answer. The application receives the real ordered RTCDataChannel.
const label='dynasty-data-v1';
const maximum=128*1024;
const text=new TextEncoder();
const decode=new TextDecoder('utf-8',{fatal:true});
const invalid=()=>new Error('Paste the entire connection code, including its beginning.');
function newId(){
  return Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join('');
}
function dataOnly(sdp) {
  if(typeof sdp!=='string'||sdp.length>maximum)return false;
  const media=sdp.split(/\r\n|\r|\n/).filter(line=>/^\s*m=/i.test(line));
  return media.length===1 && /^m=application\s/i.test(media[0]);
}
async function transform(bytes,stream) {
  const reader=new Blob([bytes]).stream().pipeThrough(stream).getReader();
  const pieces=[];let total=0;
  for(;;) {
    const {value,done}=await reader.read();
    if(done)break;
    total+=value.length;
    if(total>maximum){await reader.cancel();throw invalid()}
    pieces.push(value);
  }
  return new Uint8Array(await new Blob(pieces).arrayBuffer());
}
async function encodeCode(me,id,sdp) {
  if(!dataOnly(sdp))throw Error('The browser did not produce a data-only connection.');
  let bytes=text.encode(JSON.stringify([id,sdp])),format='P';
  if(bytes.length>maximum)throw Error('The browser generated an oversized connection code.');
  if(typeof CompressionStream==='function'&&typeof DecompressionStream==='function') {
    try {
      const compressed=await transform(bytes,new CompressionStream('gzip'));
      if(compressed.length<bytes.length){bytes=compressed;format='Z'}
    } catch {} // An uncompressed exchange still works.
  }
  let raw='';
  for(let i=0;i<bytes.length;i+=8192)raw+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return 'DC1.'+(me?'ANSWER':'OFFER')+'.'+format+'.'+btoa(raw).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
async function decodeCode(value,me) {
  if(typeof value!=='string'||value.length>maximum*2)throw invalid();
  const m=/^DC1\.(OFFER|ANSWER)\.([PZ])\.([A-Za-z0-9_-]+)$/.exec(value.replace(/\s+/g,''));
  if(!m)throw invalid();
  if(m[1]!== (me?'OFFER':'ANSWER'))throw Error(me?'Paste the host’s offer code.':'Paste the second coach’s answer code.');
  if(m[2]==='Z'&&typeof DecompressionStream!=='function')throw Error('Open this invitation in a current version of Chrome, Safari or Firefox.');
  try {
    let bytes=Uint8Array.from(atob(m[3].replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
    if(bytes.length>maximum)throw invalid();
    if(m[2]==='Z')bytes=await transform(bytes,new DecompressionStream('gzip'));
    const pair=JSON.parse(decode.decode(bytes));
    if(!Array.isArray(pair)||pair.length!==2||typeof pair[0]!=='string'||!/^[a-f0-9]{32}$/.test(pair[0])||!dataOnly(pair[1]))throw invalid();
    return {id:pair[0],sdp:pair[1]};
  }catch{throw invalid()}
}

function manualPair({me,onCode,onOpen,onClose=()=>{},onError=()=>{}}) {
  if(![0,1].includes(me)||[onCode,onOpen,onClose,onError].some(fn=>typeof fn!=='function'))
    throw Error('Choose the host or guest coach before connecting.');
  let active=null,closed=false,busy=false;
  const current=s=>!closed&&active===s;
  function release(s) {
    if(!s||s!==active)return;
    active=null;
    clearTimeout(s.disconnect);clearTimeout(s.connection);
    s.cancelGather?.();
    for(const off of s.off)off();
    try{s.dc?.close()}catch{}
    try{s.pc.close()}catch{}
  }
  function failed(s,reason) {
    if(!current(s))return;
    const wasOpen=s.open;
    release(s);
    if(wasOpen)onClose(reason);
    else onError(Error(reason));
  }
  function listen(s,obj,event,fn) {
    if(typeof obj.addEventListener==='function'){
      obj.addEventListener(event,fn);
      s.off.push(()=>obj.removeEventListener(event,fn));
    } else {
      obj['on'+event]=fn;
      s.off.push(()=>{if(obj['on'+event]===fn)obj['on'+event]=null});
    }
  }
  function channel(s,dc) {
    if(!current(s)||s.dc||dc.label!==label||dc.ordered===false||dc.maxRetransmits!=null||dc.maxPacketLifeTime!=null) {
      try{dc.close()}catch{}
      if(current(s)&&!s.dc)failed(s,'The other coach needs the same version of the game add-on.');
      return;
    }
    s.dc=dc;
    dc.binaryType='arraybuffer';
    function opened(){
      if(!current(s)||s.open)return;
      s.open=true;
      clearTimeout(s.connection);
      onOpen(dc);
    }
    listen(s,dc,'open',opened);
    listen(s,dc,'close',()=>failed(s,'The other coach disconnected. Exchange fresh codes to reconnect.'));
    listen(s,dc,'error',()=>failed(s,'The direct connection was interrupted. Exchange fresh codes.'));
    if(dc.readyState==='open')opened();
  }
  function create(id) {
    if(typeof RTCPeerConnection!=='function')throw Error('This browser cannot open a direct WebRTC connection.');
    const pc=new RTCPeerConnection({iceServers:[
      {urls:'stun:stun.cloudflare.com:3478'},{urls:'stun:stun.l.google.com:19302'}
    ]});
    const s=active={pc,id,off:[],open:false,gathered:false};
    // A temporary Wi-Fi change may recover without a new offer. Leave
    // connectivity checks running while the ICE agent still has a route.
    function connection() {
      if(!current(s))return;
      const states=[pc.connectionState,pc.iceConnectionState];
      if(states.includes('failed')||states.includes('closed'))
        return failed(s,'Direct pairing failed. Exchange fresh codes or try another network.');
      if(states.includes('disconnected')){
        s.disconnect??=setTimeout(()=>failed(s,'The connection timed out. Exchange fresh codes.'),15000);
      } else {clearTimeout(s.disconnect);s.disconnect=null}
    }
    listen(s,pc,'connectionstatechange',connection);
    listen(s,pc,'iceconnectionstatechange',connection);
    listen(s,pc,'icecandidate',e=>{if(!e.candidate){s.gathered=true;s.complete?.()}});
    listen(s,pc,'icegatheringstatechange',()=>{if(pc.iceGatheringState==='complete')s.complete?.()});
    if(me)listen(s,pc,'datachannel',event=>channel(s,event.channel));
    else channel(s,pc.createDataChannel(label,{ordered:true}));
    return s;
  }
  async function publish(s,desc) {
    if(!current(s))return;
    await s.pc.setLocalDescription(desc);
    if(!current(s))return;
    if(!s.gathered&&s.pc.iceGatheringState!=='complete') {
      await new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error('Network discovery timed out. Start a new direct connection.')),55000);
        s.complete=s.cancelGather=()=>{clearTimeout(timer);resolve()};
      });
    }
    if(!current(s))return;
    // Use localDescription after gathering, not the initial SDP returned by
    // createOffer or createAnswer. The latter lacks the connection candidates.
    const code=await encodeCode(me,s.id,s.pc.localDescription?.sdp);
    if(!current(s))return;
    s.code=code;
    onCode(code);
  }
  async function accept(code) {
    if(closed)throw Error('This connection has closed. Start another one.');
    if(busy)throw Error('The current connection code is still loading.');
    if(active?.open)throw Error('Both coaches are already connected.');
    busy=true;
    let next;
    try {
      const input=await decodeCode(code,me);
      if(closed)return;
      if(!me) {
        const s=active;
        if(!s?.code)throw Error('Wait for your offer code first.');
        if(s.id!==input.id)throw Error('That answer belongs to a different offer. Send your current code again.');
        if(s.remote===input.sdp)return;
        if(s.remote)throw Error('This offer already has an answer. Start a new direct connection.');
        await s.pc.setRemoteDescription({type:'answer',sdp:input.sdp});
        if(!current(s))return;
        s.remote=input.sdp;
        if(!s.open)s.connection=setTimeout(()=>failed(s,'No direct route to the other coach. Try a different network.'),40000);
      } else {
        if(active?.id===input.id&&active.remote===input.sdp&&active.code){
          onCode(active.code);return;
        }
        if(active)release(active);
        next=create(input.id);
        await next.pc.setRemoteDescription({type:'offer',sdp:input.sdp});
        if(!current(next))return;
        next.remote=input.sdp;
        await publish(next,await next.pc.createAnswer());
      }
    }catch(error){
      if(next)release(next);
      if(!closed)throw error;
    }finally{busy=false}
  }
  if(!me)queueMicrotask(async()=>{
    if(closed)return;
    let s;
    try{
      s=create(newId());
      await publish(s,await s.pc.createOffer());
    }catch(error){
      if(closed||s&&s!==active)return;
      release(active);onError(error);
    }
  });
  return Object.freeze({accept,close(){closed=true;release(active)}});
}

// An invite is a random shared capability. Only a derived address and signed
// SDP offers/answers go to the PeerServer. Save data never uses its socket.
function makeInvite(){return newId().toUpperCase().match(/.{4}/g).join('-')}
function normalizeInvite(code){
 const raw=String(code).trim().split('#coach=').pop().toUpperCase().replace(/[\s-]/g,'');
 if(!/^[A-F0-9]{32}$/.test(raw))throw Error('Paste the 32-character invite from the host.');
 return raw.match(/.{4}/g).join('-')
}
function autoPair({me,invite,onOpen,onClose=()=>{},onError=()=>{},onState=()=>{}}){
 const key=normalizeInvite(invite);
 let ws,endpoint,alive=true,joined=false,accepting=false,timer,beat,remote,last,local,name,auth;
 const close=()=>{alive=false;clearInterval(beat);clearTimeout(timer);ws?.close();collecting.clear();endpoint?.close()};
 function lost(reason){if(!alive)return;close();if(joined)onClose(reason);else onError(Error(reason))}
 function connected(dc){
  if(!alive||joined)return;
  joined=true;clearTimeout(timer);clearInterval(beat);ws.close();onOpen(dc)
 }
 const schedule=(ms,why)=>{clearTimeout(timer);timer=setTimeout(()=>lost(why),ms)};
 const send=(type,payload)=>{if(ws?.readyState===1)ws.send(JSON.stringify({type,payload,dst:remote}))};
 // Relay the description and its ICE candidates as separate PeerServer
 // messages. Authenticate the complete description before opening a seat.
 const collecting=new Map()
 function announce(){
  const {description,candidates}=last
  send(me?'OFFER':'ANSWER',description)
  for(const candidate of candidates)send('CANDIDATE',candidate)
 }
 function packets(id,desc,tag){
  const connectionId='dc_'+id,lines=desc.sdp.split('\r\n')
  const mid=lines.find(l=>l.startsWith('a=mid:'))?.slice(6)||'0'
  const candidates=[],indices=[],base=[]
  for(const [i,line] of lines.entries()){
   if(!line.startsWith('a=candidate:')){base.push(line);continue}
   indices.push(i)
   candidates.push({type:'data',connectionId,candidate:{candidate:line.slice(2),sdpMLineIndex:0,sdpMid:mid}})
  }
  const description={type:'data',connectionId,sdp:{type:desc.type,sdp:base.join('\r\n')},metadata:{tag,indices}}
  if(me)Object.assign(description,{label,serialization:'raw',reliable:true})
  return {connectionId,description,candidates}
 }
 function assembled(msg){
  const p=msg.payload,ref=p?.connectionId
  if(!/^dc_[a-f0-9]{32}$/.test(ref)||p?.type!=='data')return
  if(me&&ref!==last?.connectionId)return
  const key=msg.src+'/'+ref
  if(msg.type==='CANDIDATE'){
   const batch=collecting.get(key),line=p.candidate?.candidate
   if(!batch||typeof line!=='string'||!line.startsWith('candidate:')||line.length>2048||/[\n\r]/.test(line))return
   batch.rows.push('a='+line)
   if(batch.rows.length!==batch.header.metadata.indices.length)return
   collecting.delete(key)
   const {header,rows}=batch,lines=header.sdp.sdp.split('\r\n')
   header.metadata.indices.forEach((offset,i)=>lines.splice(offset,0,rows[i]))
   return {...header,sdp:{type:header.sdp.type,sdp:lines.join('\r\n')}}
  }
  const ix=p?.metadata?.indices
  if(!Array.isArray(ix)||ix.length>96||!ix.every(n=>Number.isInteger(n)&&n>0&&n<8192)||!dataOnly(p.sdp?.sdp))return
  if(!ix.length)return p
  if(collecting.size>=8)collecting.delete(collecting.keys().next().value)
  collecting.set(key,{header:p,rows:[]})
 }
 const mac=(id,src,dest,sdp)=>text.encode(JSON.stringify([id,src,dest,sdp.type,sdp.sdp]));
 async function publish(code){
  const {id,sdp}=await decodeCode(code,me);
  const desc={type:me?'offer':'answer',sdp};
  const signature=await crypto.subtle.sign('HMAC',auth,mac(id,local,remote,desc));
  const tag=btoa(String.fromCharCode(...new Uint8Array(signature)));
  if(!alive||joined)return;
  last=packets(id,desc,tag);
  announce();
  onState('Finding a direct route…');
  schedule(36000,'No direct route yet. Retry or use manual pairing.');
 }
 const make=()=>manualPair({me:1-me,onCode:code=>publish(code).catch(e=>lost(e.message)),onOpen:connected,onClose:lost,onError:e=>lost(e.message)});
 async function receive(msg){
  if(!alive||joined)return;
  if(msg.type==='OPEN'){
   clearTimeout(timer);
   onState(me?'Contacting the host…':'Waiting for your friend');
   if(me&&!endpoint){remote=name;endpoint=make()}
   return
  }
  if(msg.type==='ID-TAKEN')return lost('A host is already open. Close its other window and retry.');
  if(msg.type==='ERROR')return lost('The pairing service is unavailable. Try manual pairing.');
  if((msg.type!==(me?'ANSWER':'OFFER')&&msg.type!=='CANDIDATE')||typeof msg.src!=='string'||(me&&msg.src!==name))return;
  const decoded=assembled(msg)
  if(!decoded)return
  const {connectionId,sdp,metadata}=decoded,id=connectionId.slice(3);
  if(!/^[a-f0-9]{32}$/.test(id)||!dataOnly(sdp?.sdp)||sdp.type!==(me?'answer':'offer')||typeof metadata?.tag!=='string'||metadata.tag.length!==44)return;
  const sig=Uint8Array.from(atob(metadata.tag),c=>c.charCodeAt(0));
  if(!await crypto.subtle.verify('HMAC',auth,sig,mac(id,msg.src,local,sdp))||!alive||joined)return;
  if(me&&connectionId!==last?.connectionId)return;
  if(!me){
   if(remote===msg.src&&last?.connectionId===connectionId){announce();return}
   if(remote&&remote!==msg.src)return;
   remote=msg.src;
   endpoint??=make()
  }
  // A repeated offer can arrive while ICE candidates are still gathering.
  // Ignore the duplicate, but surface a real browser rejection after the
  // message is authenticated so the session can retry with a fresh peer.
  if(accepting)return;
  accepting=true;
  try {
   const code=await encodeCode(me,id,sdp.sdp);
   if(alive&&!joined)await endpoint.accept(code)
  }catch(e){
   if(alive&&!joined)lost(e?.message||'Direct pairing failed. Retry or use manual pairing.')
  }finally{accepting=false}
 }
 async function init(){
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',text.encode('cc1/'+key)));
  name='coach-'+Array.from(digest.slice(0,16),v=>v.toString(16).padStart(2,'0')).join('');
  auth=await crypto.subtle.importKey('raw',text.encode(key),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
  local=me?'visitor-'+newId():name;
  if(!alive)return;
  onState('Opening pairing service…');
  schedule(14000,'Pairing service unavailable. Use manual pairing.');
  ws=new WebSocket('wss://0.peerjs.com/peerjs?key=peerjs&id='+local+'&token='+newId()+'&version=1.5.5');
  ws.onmessage=e=>{if(typeof e.data==='string'&&e.data.length<200000)try{receive(JSON.parse(e.data)).catch(()=>{})}catch{}};
  ws.onclose=e=>{if(!joined&&alive)lost('Pairing service closed'+(e?.code?' ('+e.code+')':'')+'. Retrying automatically.')};
  beat=setInterval(()=>{
   if(ws.readyState!==1)return;
   ws.send('{"type":"HEARTBEAT"}');
   if(me&&last&&!joined)announce()
  },4500)
 }
 init().catch(e=>lost(e.message));
 return {close}
}

return {manualPair,makeInvite,normalizeInvite,autoPair}})();
modules["wire"]=(()=>{
const utf8=new TextEncoder();
const decoder=new TextDecoder('utf-8',{fatal:true});
// Native messages share the reliable, ordered connection. Ordinary JSON
// uses its own text frame prefix. A message containing buffers carries a
// small JSON description followed by their bytes, never the surrounding
// bytes of a DataView or a typed array's larger backing allocation.
const arrays=new Map(['ArrayBuffer','DataView','Uint8Array','Uint8ClampedArray',
  'Int8Array','Uint16Array','Int16Array','Uint32Array','Int32Array','Float16Array',
  'Float32Array','Float64Array','BigInt64Array','BigUint64Array']
  .filter(name=>typeof globalThis[name]==='function').map(name=>[name,globalThis[name]]));
function plainObject(value){
  if(!value||typeof value!=='object'||Array.isArray(value))return false;
  // A record from an iframe has a different Object.prototype.
  const proto=Object.getPrototypeOf(value);
  return proto===null||Object.getPrototypeOf(proto)===null;
}
const kindOK=k=>typeof k==='string'||Number.isFinite(k)||plainObject(k);
const maxViews=65536,maxData=4*1024*1024;
function nativeData(kind,payload){
  if(!kindOK(kind))return null;
  const parts=[],description=[];
  let length=0,nulls=0;
  // Count null leaves in JSON traversal order. The decoder sees those same
  // leaves in the same order. No object property or string is reserved.
  const json=JSON.stringify([kind,payload],(key,v)=>{
    if(v===undefined||v===null||typeof v==='number'&&!Number.isFinite(v)){nulls++;return null}
    if(typeof v==='object'){
      const view=ArrayBuffer.isView(v);
      const name=Object.prototype.toString.call(v).slice(8,-1);
      if(view||name==='ArrayBuffer'){
        if(!arrays.has(name)||description.length>=maxViews||(length+=v.byteLength)>maxData)
          throw Error('Unsupported native data.');
        const bytes=view?new Uint8Array(v.buffer,v.byteOffset,v.byteLength):new Uint8Array(v);
        parts.push(bytes);
        description.push([nulls++,name,bytes.length]);
        return null;
      }
      if(!Array.isArray(v)&&!plainObject(v))throw Error('Expected JSON data.');
    }else if(!['string','boolean'].includes(typeof v)&&!Number.isFinite(v))throw Error('Expected JSON data.');
    return v;
  });
  if(json.length+length>maxData)return null;
  if(!parts.length)return json;
  const head=utf8.encode(JSON.stringify(description)+'\n'+json);
  if(4+head.length+length>maxData)return null;
  const bytes=new Uint8Array(4+head.length+length);
  new DataView(bytes.buffer).setUint32(0,head.length);
  bytes.set(head,4);
  let offset=4+head.length;
  for(const part of parts){bytes.set(part,offset);offset+=part.length}
  return bytes;
}
function parseNative(bytes){
  let offset=4+new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(0);
  if(offset>bytes.length)return null;
  const head=decoder.decode(bytes.subarray(4,offset)),cut=head.indexOf('\n');
  if(cut<1)return null;
  const desc=JSON.parse(head.slice(0,cut));
  if(!Array.isArray(desc)||!desc.length||desc.length>maxViews)return null;
  let nulls=0,part=0;
  const result=JSON.parse(head.slice(cut+1),(key,v)=>{
    if(v!==null||nulls++!==desc[part]?.[0])return v;
    const row=desc[part++];
    if(!Array.isArray(row)||row.length!==3)throw Error('Invalid native data.');
    const [,name,n]=row,Type=arrays.get(name);
    if(!Type||!Number.isInteger(n)||n<0||n>bytes.length-offset)throw Error('Invalid native buffer.');
    const raw=bytes.slice(offset,offset+n).buffer;
    offset+=n;
    return name==='ArrayBuffer'?raw:new Type(raw);
  });
  return offset===bytes.length&&part===desc.length?result:null;
}


// Reliable ordered messages. Chunks are bounded below the conservative SCTP
// payload limit. Compression applies to large league transfers only.
const limit=112*1024*1024,chunk=12288;
async function streamBytes(bytes,unzip=false){
 const r=new Blob([bytes]).stream().pipeThrough(unzip?new DecompressionStream('gzip'):new CompressionStream('gzip')).getReader();
 let n=0;const parts=[];
 for(;;){const {value,done}=await r.read();if(done)break;if((n+=value.length)>limit){await r.cancel();throw Error('League save too large.')}parts.push(value)}
 return new Uint8Array(await new Blob(parts).arrayBuffer())
}
function wire(dc,{handle,onMatch,onRev=()=>{},onError=()=>{}}){
 dc.binaryType='arraybuffer';dc.bufferedAmountLowThreshold=65536;
 let sending=Promise.resolve(),receiving=Promise.resolve(),seq=0,closed=false,total=0,format=0,parts=[],out=[],bytes=0;
 const pending=new Map();
 function end(reason){
  if(closed)return;closed=true;clearInterval(pump);
  for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error(reason||'Coach disconnected.'))}
  pending.clear();out=[];parts=[];dc.onmessage=dc.onbufferedamountlow=null;
  if(dc.readyState!=='closed')dc.close()
 }
 function fail(e){if(!closed){end(e.message);onError(e)}}
 function flush(){
  if(closed||dc.readyState!=='open')return;
  try{while(out.length&&dc.bufferedAmount<384*1024){const part=out.shift();bytes-=part.length;dc.send(part.buffer)}}catch(e){fail(e)}
 }
 function queue(data,f){
  if(closed||!data?.length||bytes+data.length>limit)throw Error('Peer connection is busy or disconnected.');
  for(let i=0;i<data.length;i+=chunk){
   const piece=data.subarray(i,i+chunk),frame=new Uint8Array(piece.length+1);
   frame[0]=f+(i+chunk>=data.length?128:0);frame.set(piece,1);out.push(frame);bytes+=frame.length
  }
  flush();return true
 }
 function send(value){
  const job=sending.then(async()=>{
   if(closed)return;
   const data=utf8.encode(JSON.stringify(value));
   if(data.length>limit)throw Error('League message too large.');
   if(data.length>16000){
    const compressed=await streamBytes(data);
    if(!closed)return queue(compressed,2);
    return
   }
   return queue(data,1)
  });
  sending=job.catch(fail);return job
 }
 function match(pkt){
  try{
   const data=nativeData('match',pkt);
   return typeof data==='string'?queue(utf8.encode(data),3):queue(data,4)
  }catch(e){fail(e);return false}
 }
 function call(op,arg=null){
  const id=++seq;
  return new Promise((resolve,reject)=>{
   if(closed)return reject(Error('Reconnect to the other coach.'));
   const timer=setTimeout(()=>{pending.delete(id);reject(Error('No reply from the host. Reconnect to retry.'))},65000);
   pending.set(id,{resolve,reject,timer});send({op,id,arg})
  })
 }
 async function processMessage(data,type){
  if(closed)return;
  const obj=type===4?parseNative(data):JSON.parse(decoder.decode(type===2?await streamBytes(data,true):data));
  // The guest may have disconnected while a save was inflating. Never
  // apply a stale RPC to the next session or its restored checkpoint.
  if(closed)return;
  if(type>=3){if(obj?.[0]==='match'&&obj[1]?.attempt)onMatch(obj[1]);return}
  if(Number.isInteger(obj?.rev))return onRev(obj.rev);
  if(!Number.isSafeInteger(obj?.id))return;
  if(handle&&typeof obj.op==='string'){
   try{await send({id:obj.id,result:await handle(obj.op,obj.arg)})}
   catch(e){if(!closed)await send({id:obj.id,error:String(e.message).slice(0,280)})}
  }else if(!handle&&pending.has(obj.id)){
   const p=pending.get(obj.id);pending.delete(obj.id);clearTimeout(p.timer);
   if(obj.error)p.reject(Error(String(obj.error)));else p.resolve(obj.result)
  }
 }
 dc.onmessage=e=>{
  if(closed)return;
  try{
   const row=new Uint8Array(e.data),f=row[0]&127;
   if(f<1||f>4||row.length<2||row.length>chunk+1||(format&&format!==f)||parts.length>9900||(total+=row.length-1)>(f===2?30000000:limit))throw Error('Unexpected peer packet.');
   format=f;parts.push(row.subarray(1));
   if(!(row[0]&128))return;
   const data=new Uint8Array(total);let i=0;
   for(const part of parts){data.set(part,i);i+=part.length}
   total=format=0;parts=[];
   receiving=receiving.then(()=>processMessage(data,f)).catch(fail)
  }catch(e){fail(e)}
 };
 dc.onbufferedamountlow=flush;
 const pump=setInterval(flush,100);
 return {call,match,notify:rev=>send({rev}),end}
}

return {wire}})();
modules["session"]=(()=>{
const {manualPair,autoPair,makeInvite,normalizeInvite}=modules["pair"];
const {wire}=modules["wire"];
const {openLeague,database}=modules["league"];
const {listSchools,claim}=modules["claim"];
const {parseInitialINI,initialINI}=modules["codec"];

const KEY='connected-coach.v1'
const turn=(s)=>s.year*100+s.week
function starter(){
 const {ini,...info}=globalThis.CoachRuntime.snapshot()
 if(info.year!==1||info.week!==0)throw Error('Open a fresh College Head Coach save in Year 1, Week 0.')
 const data=parseInitialINI(ini.replace(/^\uFEFF/,''),{...info,format:'rbc27-save',version:1})
 return {info,data,list:listSchools(data)}
}
function remembered(){
 try{return JSON.parse(localStorage.getItem(KEY)||'[]')}catch{return []}
}
function activeRecord(){
 try{return remembered().find(r=>r.invite===sessionStorage.getItem(KEY))}catch{return null}
}
function session(change,game=globalThis.CoachRuntime){
 let config=null,store,league,peer,link,state=null,held=null,revision=0,identity=false,auto=true;
 let action=Promise.resolve(),busy=false,cycle=0,retry=0,startedAt=0,paired=false,consent=false;
 let projected=0,boardRev=0,world=null,phase=null,races=[],saveAt=0,backupAt=0,saveNeeded=false;
 let pendingImport=false,lastBackup=0,notice='',error='',network='',offer='',choices=[],canRecover=false;
 let lastRead=0,lastStatus=0,lockFree,dirty=0,previousReady=false;
 const me=()=>config?.me,ready=()=>!!link&&identity&&state?.playing;
 const scheduled=()=>!!(state?.playing&&state.match&&!state.match.played&&!state.score&&
  (state.week===state.match.week||state.opening)&&(!state.done.some(Boolean)||state.opening&&state.attempt))
 function paint(open){
  const s=state;
  const waiting=!!(s?.done?.[me()]&&!paired);
  const blocked=identity&&config?.slot&&(!link||!s?.playing||waiting||consent&&!paired&&game.atTeamScreen()&&!error)&&!canRecover&&!pendingImport;
  const hold=blocked?(waiting?'Week complete. Waiting for the other coach.':!link?'Waiting for the other device.':!s?.playing?'Setting up both schools…':consent?'Waiting for kickoff…':'Syncing the league…'):''
  change({config,s,network,notice,error,phase,offer,choices,races,manual:!auto,link:!!link,identity,hold,
    scheduled:scheduled(),consent,canRecover,pendingImport,open,paired,lastBackup,busy})
 }
 function persist(){
  if(!config)return;
  const list=remembered().filter(x=>x.invite!==config.invite)
  localStorage.setItem(KEY,JSON.stringify([{...config},...list].slice(0,12)))
  sessionStorage.setItem(KEY,config.invite)
 }
 function fail(e,show=true){error=e?.message||String(e);paint(show?true:undefined)}
 function request(op,arg=null){
  if(!config)throw Error('Open a league first.')
  if(!me())return league(0,op,arg)
  if(!link)throw Error('Waiting for the host.')
  return link.call(op,arg)
 }
 function operate(fn){
  const id=cycle;
  const done=action.then(async()=>{
   if(id!==cycle)return;
   busy=true;
   try{await fn()}catch(e){if(id===cycle||!config)fail(e)}finally{busy=false;paint()}
  })
  action=done.catch(()=>{});return done
 }
 function stopGame(){
  if(paired)game.duel({active:false})
  paired=false;phase=null;consent=false
 }
 function closePeer(){
  cycle++;clearTimeout(retry);stopGame();
  const previous=peer,channel=link;peer=link=null;
  previous?.close();channel?.end();
  revision=0;network='';offer='';lastStatus=0
 }
 function resetProjection(){identity=false;projected=boardRev=0;world=null;races=[];canRecover=false;game.resync()}
 function leave(){
  closePeer();game.disconnect();resetProjection();
  sessionStorage.removeItem(KEY);lockFree?.();lockFree=null;
  store?.close();store=league=config=state=held=null;error=notice='';choices=[];
  saveAt=backupAt=lastBackup=dirty=0;saveNeeded=pendingImport=previousReady=false;auto=true;paint(true)
 }
 async function hostDB(){
  const id=config.invite;
  if(navigator.locks?.request)await new Promise((ok,no)=>{
   navigator.locks.request('cc-'+id,{ifAvailable:true},lock=>{
    if(!lock)return no(Error('This league is already open on this computer.'))
    return new Promise(release=>{lockFree=release;ok()})
   }).catch(no)
  })
  store=await database(id)
  league=await openLeague(store,rev=>{revision=Math.max(revision,rev);link?.notify(rev)})
 }
 async function start(record){
  if(config)leave()
  notice=error='';previousReady=false;
  try{
   if(record){
    config={...record,invite:normalizeInvite(record.invite)}
    if(!config.me){await hostDB();state=await request('status')}
   }else{
    const {info,data,list}=starter();
    if(!list.length)throw Error('No other schools were available for this save.')
    config={me:0,invite:makeInvite(),team:info.team,slot:info.slot,school:info.teamId,coach:data.fields.rb_trophy_id}
    held=data;await hostDB();
    state=await request('create',{teamId:info.teamId,team:info.team,schools:list})
   }
   persist();connect(true)
  }catch(e){leave();throw e}
 }
 function connect(useAuto=true,rejoining=false){
  closePeer();auto=useAuto;error=notice='';resetProjection();
  const id=cycle;
  if(!config)return;
  network=auto?'Connecting…':'Preparing manual pairing…'
  const lost=(why)=>{
   if(id!==cycle||!config)return;
   closePeer();network='Offline';error=String(why);paint(true)
   if(auto){
    const next=cycle;
    retry=setTimeout(()=>{if(config&&cycle===next)connect(true,true)},8000)
   }
  }
  const events={me:me(),
   onOpen:dc=>{
    if(id!==cycle)return dc.close()
    clearTimeout(retry);network='Direct connection';offer=error=notice='';
    link=wire(dc,{
     handle:me()?null:(op,arg)=>{
      if(!['status','schools','claim','seed','project','vote','huddle','confirm','checkpoint','frame'].includes(op))throw Error('Unsupported league action.')
      if(op==='seed'&&arg!=null)throw Error('Only the host creates a starting team.')
      return league(1,op,arg)
     },
     onMatch:pkt=>{if(paired&&pkt.attempt===state?.attempt)game.receive(pkt)},
     onRev:n=>{revision=Math.max(revision,n)},onError:e=>lost(e.message)
    })
    startedAt=Date.now();lastRead=0;paint();operate(async()=>{
     if(!me()&&state?.attempt&&!state.score)await request('unpair')
     state=await request('status')
     if(me()&&!state.claim)choices=await request('schools')
     else if(me()&&!state.playing&&!config.slot)config.launch=true
     persist();await sync()
    })
   },
   onClose:reason=>lost(auto?'Reconnecting to the other device…':reason),
   onError:e=>lost(e.message)
  }
  if(auto)peer=autoPair({...events,invite:config.invite,onState:msg=>{if(id===cycle){network=msg;paint()}}})
  else {
   network=me()?'Paste the host’s offer':'Gathering network addresses…'
   peer=manualPair({...events,onCode:code=>{if(id===cycle){
    offer=code;network=me()?'Send your answer to the host':'Send your offer to the guest';paint(true)
   }}})
  }
  paint(rejoining?undefined:true)
 }
 async function chooseSchool(id,first,last){
  const info=game.status()
  if(!info.ready)throw Error('Tap to start the original game first.')
  if(!info.slots.length)throw Error('You need an unused College Coach slot. Your existing saves have been left alone.')
  state=await request('claim',{id,first:first.trim(),last:last.trim()})
  config.school=id;config.team=state.teams[1].name;config.launch=true;persist()
 }
 async function launch(ini,recovery=0){
  const id=state.teams[me()].id;
  pendingImport=true;notice='Opening your school in an unused slot…';paint(true)
  const slotHook=globalThis.CoachBeforeSelect;
  globalThis.CoachBeforeSelect=slot=>{
   Object.assign(config,{slot,school:id,team:state.teams[me()].name,launch:false,coach:ini.match(/^rb_trophy_id="?([^"\r\n]+)/m)?.[1]})
   persist()
  }
  try{
   const result=await game.launch({ini,id,recovery})
   globalThis.CoachBeforeSelect(result.slot)
   notice='Open '+config.team+' in Coach slot '+result.slot+'.'
  }finally{globalThis.CoachBeforeSelect=slotHook;pendingImport=false}
 }
 async function identify(){
  if(identity)return true
  const team=state.teams[me()],info=game.status()
  if(!info.ready)return false
  if(!me()&&!state.playing&&!state.seedReady){
   held??=starter().data
   if(held.meta.teamId!==team.id)throw Error('Open the host school to set up this league.')
   notice='Preparing '+state.teams[1].name+'…';paint()
   const guest=claim(held,state.claim.id,state.claim.first,state.claim.last)
   state=await request('seed',initialINI(guest));held=null;notice=''
  }
  if(me()&&!state.playing&&config.launch){
   if(!state.seedReady){notice='Waiting for the host’s starting save…';return false}
   notice='Receiving your school…';paint()
   await launch(await request('seed'));return false
  }
  const a=info.a
  if(!a||a.teamId!==team.id||a.slot!==config.slot||config.coach&&info.coach&&info.coach!==config.coach){
   canRecover=!!state.backup;notice='Open '+team.name+(config.slot?' in Coach slot '+config.slot:' in College Coach Mode')+'.'
   return false
  }
  if(state.playing&&turn(a)<turn(state)){
   canRecover=!!state.backup;notice='This slot is behind the league. Restore your latest checkpoint.';return false
  }
  game.identify({id:team.id,slot:a.slot,me:me()})
  identity=true;notice='';canRecover=false
  return true
 }
 async function project(){
  const s=state
  if(!s.playing||s.done[me()]||projected===s.w&&boardRev===s.b)return
  // Keep receiving recruiting changes while the coach is in a submenu.
  // Only transfer a new world when the native game can actually apply it.
  const screen=game.atTeamScreen()
  if(!screen&&boardRev===s.b)return
  const updates=await request('project',{w:screen?projected:s.w,b:boardRev,turn:world?turn(world):0})
  const {boards,world:next}=updates
  if(next&&turn(next)!==turn(s)){lastStatus=0;return}
  const ok=game.apply({boards,world:next,year:s.year,week:s.week})
  if(ok.world){
   const different=!world||turn(next)!==turn(world)
   projected=updates.w;world=next
   if(different){saveNeeded=true;backupAt=Date.now()+2400}
  }
  if(ok.boards||!boards){
   if(boards)races=globalThis.DCRecruit.summary(boards).targets.slice(0,14)
   else if(boardRev!==updates.b)races=[]
   boardRev=updates.b
  }
  if(ok.world||ok.boards)saveAt=Date.now()+1700
 }
 async function submit(){
  const frame=game.read()
  if(!frame)return
  const before=turn(state)
  state=await request('frame',{...frame,w:projected,scheduleVersion:state.scheduleVersion})
  game.ack();dirty=Date.now();saveAt=dirty+2200
  if(turn(frame)!==before){saveNeeded=true;backupAt=dirty+500}
 }
 async function save(force=false){
  if(!identity||paired||!state.playing)return
  const now=Date.now()
  if(!force&&(!saveAt||now<saveAt)&&(!saveNeeded||now<backupAt))return
  if(!game.atTeamScreen()){if(force)throw Error('Return to the team screen to save a checkpoint.');return}
  try{
   await game.save();saveAt=0
   if(force||saveNeeded&&now>=backupAt){
    const a=game.snapshot()
    if(turn(a)!==(state.done[me()]||turn(state)))return
    state=await request('checkpoint',{when:turn(a),ini:a.ini})
    saveNeeded=false;lastBackup=Date.now();if(force)notice='Both the slot and league checkpoint are saved.'
   }
  }catch(e){saveAt=backupAt=Date.now()+8000;if(force)throw e;notice='Checkpoint pending. '+e.message}
 }
 async function huddle(on){
  if(!on){state=await request('huddle',{ready:false});stopGame();return}
  if(!ready()||!scheduled())throw Error('Wait for your scheduled matchup.')
  const info=game.status()
  if(!info.native)throw Error('Head 2 Head has not loaded. Return to Coach Mode and try again.')
  if(info.stage!==1||!info.a||info.a.week!==state.week)throw Error('Return to your school’s team screen to play.')
  await submit();await project()
  if(!scheduled())throw Error('The scheduled game has changed.')
  state=await request('huddle',{ready:true,path:'native'});consent=true;paint(false)
 }
 async function matchup(){
  if(state.score){
   const box=state.box||phase?.box
   if(paired||consent)stopGame()
   if(!state.done[me()]){
    const ok=game.settle({...state.score,box,year:state.year,hostSchool:state.match.home,roadSchool:state.match.away})
    if(!ok){notice='Final confirmed. Exit Head 2 Head to return to Coach Mode.';return true}
    notice='';saveNeeded=true;backupAt=Date.now()+1000
   }
   return false
  }
  if(!scheduled()){if(paired||consent)stopGame();return false}
  // Both coaches already opted in to this specific opener. If the link
  // drops between the two bye commits, finish the outstanding bye on resume.
  if(state.opening&&state.attempt&&state.huddle.every(Boolean)&&state.done.some(Boolean))consent=true
  if(!consent)return false
  if(!state.attempt)return true
  const {year,week,match:{home,away},attempt}=state
  if(state.opening){
   if(!state.done[me()]&&!game.bye({year,home,away}))throw Error('Return to your team screen to advance the opening bye.')
   return false
  }
  if(!paired){
   await project()
   if(!world?.rosters||projected!==state.w)return false
   await game.save()
   phase=game.duel({active:true,home,away,attempt,year,week,me:me(),teamId:state.teams[me()].id,
    opponent:state.teams[1-me()].id,rosters:world.rosters,path:'native'})
   paired=true;paint(false)
  }else phase=game.duelStatus()
  if(phase.phase==='error'){error=phase.reason;paint(true);return true}
  if(phase.final&&!state.confirmed[me()])state=await request('confirm',{roomId:state.roomId,...phase.final,box:phase.box})
  if(state.disputed||state.proposal&&!state.confirmed[me()]&&!phase.final)paint(true)
  return true
 }
 async function sync(){
  if(!config||!link||!state)return
  const now=Date.now()
  if(revision>state.rev||now-lastStatus>4500){state=await request('status');lastStatus=now}
  if(!state.claim||!await identify())return
  if(state.playing&&!state.score&&!paired&&(!world||turn(world)!==turn(state)||state.attempt&&projected!==state.w))await project()
  if(!await matchup()){
   if(!state.done[me()]&&(now-lastRead>650||state.opening&&state.attempt)){lastRead=now;await submit()}
   await project()
   if(!paired)await save()
  }
  if(!previousReady&&ready()&&world){previousReady=true;notice='';paint(scheduled())}
  if(!phase||phase.phase!=='error')error=''
 }
 function run(op,arg){
  return operate(async()=>{
   error=notice=''
   if(op==='host')return start()
   if(op==='join')return start(remembered().find(r=>r.invite===normalizeInvite(arg)&&r.me===1)||{me:1,invite:normalizeInvite(arg)})
   if(op==='resume')return start(arg)
   if(op==='leave')return leave()
   if(op==='reconnect')return connect(true)
   if(op==='manual')return connect(false)
   if(op==='exchange')return peer.accept(arg)
   if(op==='claim')return chooseSchool(...arg)
   if(op==='vote'){state=await request('vote',{week:arg});await project()}
   if(op==='huddle')return huddle(true)
   if(op==='cancel')return huddle(false)
   if(op==='confirm'){state=await request('confirm',{roomId:state.roomId,...state.proposal,box:phase?.box});return}
   if(op==='save'){await submit();await project();return save(true)}
   if(op==='restore'){
    const b=await request('checkpoint')
    if(!b||b.when!==(state.done[me()]||turn(state)))throw Error('No current checkpoint. Open your original save to rejoin.')
    return launch(b.ini,b.when)
   }
  })
 }
 game.bind(packet=>{if(link&&!link.match(packet))game.receive({type:'link',attempt:packet.attempt,state:'failed'})})
 let backoff=0
 const interval=setInterval(()=>{
  if(busy||!link||Date.now()<backoff)return
  operate(async()=>{try{await sync()}catch(e){
   backoff=Date.now()+2800
   if(/recruiting update/.test(e.message))game.resync()
   if(/different weeks|before advancing|current league week|one scheduled week|scheduled Head 2 Head/.test(e.message))canRecover=!!state?.backup
   if(error!==e.message)throw e
  }})
 },380)
 return {run,paint,close:()=>{clearInterval(interval);leave()}}
}

return {remembered,activeRecord,session}})();
modules["menu"]=(()=>{
const {session,remembered,activeRecord}=modules["session"];
const escapeHTML=x=>String(x??'').replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'})[c])
const esc=escapeHTML
const btn=(op,label,theme='')=>`<button type="button" data-op="${op}" class="${theme}">${esc(label)}</button>`
const helmet=color=>`<svg viewBox="0 0 18 16" shape-rendering="crispEdges" aria-hidden="true"><path fill="#120f24" d="M5 0h6v1h2v1h2v2h1v2h1v3h-4v2h5v5h-7v-1H4v-1H2v-2H1V4h1V2h2V1h1Z"/><path fill="${color}" d="M5 1h6v1h2v1h1v2h1v2h-4v3h-1v4H4v-2H3v-2H2V5h1V3h2Z"/><path fill="#fff" d="M8 1h2v1h2v1h1v2h1v2h-2V5h-1V3H9V2H8Z"/><path fill="#211933" d="M5 7h4v4H5Z"/><path fill="#fff" d="M6 8h2v2H6Z"/><path fill="#d2cfdf" d="M10 11h2v1h5v3h-5v-1h4v-1h-6Z"/></svg>`
function mount(css){
 const el=document.createElement('div')
 el.id='connected-coach'
 const root=el.attachShadow({mode:'open'}),$=s=>root.querySelector(s)
 root.innerHTML=`<style>${css}</style>
 <div id="rail"><button id="kick" class="gold" hidden>Play Head 2 Head</button><button id="toggle">Connected Coach</button></div>
 <div id="shade" hidden><div id="hold"><div></div>${btn('menu','Open league','gold')}</div></div>
 <aside role="dialog" aria-label="Connected Coach" hidden><header><strong><svg width="27" height="24" viewBox="0 0 27 24" aria-hidden="true"><path fill="#80edbc" d="M0 1h4v10h7V4h5v7h7V1h4v14H16v8h-5v-8H0Z"/></svg>CONNECTED <em>COACH</em></strong><button class="plain" data-op="close" aria-label="Close league">×</button></header>
 <main><div id="err" role="alert" hidden></div><div id="msg" role="status" hidden></div><section class="stack"></section></main></aside>`
 document.body.append(el)
 let opened=false,v,last='',oldOffer='',lastMatch='',keepFocus=null
 const game=globalThis.CoachRuntime
 const ui=session(refresh,game)
 function toggle(show){
  if(show&&!opened){keepFocus=document.activeElement;last=''}
  opened=show;refresh(v)
  if(!opened&&!v.hold)try{keepFocus?.focus({preventScroll:true})}catch{}
 }
 function refresh(next){
  if(!next)return
  v=next
  const {config:c,s,network,offer,link,hold,scheduled,consent,phase,paired,open,error,notice}=v
  if(open!==undefined)opened=open
  v.open=undefined
  const match=scheduled?[c.invite,s.year,s.match.week].join('/'):''
  if(match&&match!==lastMatch&&v.identity&&!consent){opened=true;lastMatch=match}
  if(!match)lastMatch=''
  const live=link&&s?.playing&&v.identity
  $('#toggle').textContent=paired?(phase?.phase==='finished'?'Final · League':(s.teams[c.me].id===s.match.home?'Home':'Away')+' · H2H'):
   !c?'Connected Coach':error?'League · Check':!link?'Pairing…':!live?'Setting up…':s.done[c.me]?'Week complete':s.teams[c.me].name+' · W'+s.week
  $('#toggle').classList.toggle('live',!!live)
  $('#kick').hidden=!(scheduled&&!consent&&live)
  $('#rail').hidden=opened
  $('#shade').hidden=!opened&&!hold
  $('#hold').hidden=opened||!hold
  $('#hold div').textContent=hold
  $('aside').hidden=!opened
  $('#err').hidden=!error;$('#err').textContent=error
  $('#msg').hidden=!notice;$('#msg').textContent=notice
  if(!opened)return
  const key=JSON.stringify([c,s?.year,s?.week,s?.claim,s?.playing,s?.done,s?.votes,s?.match,s?.huddle,s?.score,s?.confirmed,s?.proposal,s?.disputed,s?.prospects,s?.signed,s?.contested,s?.overview,s?.lastFinal,s?.backup,network,offer,link,v.choices.length,v.manual,v.identity,v.canRecover,v.pendingImport,phase?.phase,phase?.reason,phase?.link,consent,v.races,v.lastBackup])
  if(key===last)return
  const main=$('section'),top=$('aside').scrollTop
  const old=Object.fromEntries([...main.querySelectorAll('[name]')].map(field=>[field.name,field.value]))
  last=key
  main.innerHTML=body()
  for(const field of main.querySelectorAll('[name]'))if(old[field.name]&&field.tagName!=='SELECT')field.value=old[field.name]
  if($('#filter'))filter()
  for(const field of main.querySelectorAll('select'))if(old[field.name]&&[...field.options].some(opt=>opt.value===old[field.name]))field.value=old[field.name]
  $('aside').scrollTop=top
 }
 function body(){
  const {config:c,s,network,offer,manual,choices,link,identity,consent,scheduled,phase,races,canRecover}=v
  const url=location.protocol==='https:'&&globalThis.__ccPage
  const invite=c&&(url?url+'#coach='+c.invite:c.invite)
  const leave=btn('leave','Disconnect','plain')
  if(!c){
   const saves=remembered()
   const a=game.status().a
   return `<div class="banner">${helmet('#ffb735')}${helmet('#79eabb')}</div>
    <div class="tag">College • 2 coaches • Peer to peer</div>
    <h2>Share a dynasty</h2>
    ${saves.map((save,i)=>btn('resume-'+i,(save.me?'Rejoin ':'Host again · ')+(save.team||'league')+(save.slot?' · Slot '+save.slot:''),'mint')).join('')}
    <p>${a?'Open school · <b>'+esc(a.team)+'</b> · Year '+a.year+', Week '+a.week:'To host, start a College Head Coach save and open your team in Year 1, Week 0.'}</p>
    ${btn('host','Host new league','gold')}
    <hr><form id="join"><label>Join a friend<input name="code" autocomplete="off" required maxlength="512" placeholder="Paste their invite"></label><button>Join league</button></form>
    <details><summary>How it works</summary><p>The host keeps one shared league on this device. Keep both games open. Your friend takes a different program in an empty Coach slot. A private code pairs both games. Each week opens once both schools finish.</p><p>Use the gold Head 2 Head button when your teams meet. Both coaches can recruit and change their own lineup.</p></details>
    ${btn('close','Back to game','plain')}`
  }
  const top=`<div class="row"><span class="tag">${c.me?'Guest':'Host'} · P2P</span><span class="small ${link?'green':''}">${esc(network)}</span></div>`
  if(!link)return top+`<h2>${c.me?'Join your host':'Invite a coach'}</h2>`+
   (!c.me?`<p>Send this private invite to your friend. They can open it on their phone or paste it in Connected Coach.</p><textarea id="code" readonly rows="2">${esc(invite)}</textarea>${btn('copy',url?'Copy invite link':'Copy invite','gold')}${url&&navigator.share?btn('share','Share invite'):''}<p class="small">Anyone with this invite can control the second school. Only share it with your friend.</p>`:'<p>Keep the host’s game open while your devices connect.</p>')+
   (manual?`<hr><h3>Manual pairing</h3><p>Open the same invite and choose manual pairing on both devices. The host sends an offer, then the guest sends the answer back.</p>
   ${offer?`<textarea id="offer" rows="3" readonly>${esc(offer)}</textarea>${btn('copy-offer',c.me?'Copy answer':'Copy offer','gold')}`:''}
   ${!c.me||!offer?`<form id="exchange"><label>${c.me?'Host offer':'Guest answer'}<textarea name="exchange" rows="3" required placeholder="Paste the full code"></textarea></label><button class="mint">Connect</button></form>`:''}`:
   btn('manual','Use manual pairing'))+(manual?btn('manual','Restart manual pairing'):'')+btn('reconnect','Retry automatic pairing','plain')+leave
  if(!s)return top+'<p>Checking the league…</p>'+leave
  if(c.me&&!s.claim)return top+`<h2>Choose a school</h2><p>${esc(s.teams[0].name)} has a coach. Pick another school for your new save.</p>
   <form id="claim"><input name="filter" id="filter" placeholder="Find a school" aria-label="Find a school" autocomplete="off"><select name="team" required aria-label="School"></select>
   <div class="grid"><label>First name<input name="first" required maxlength="24"></label><label>Last name<input name="last" required maxlength="24"></label></div>
   <p class="small">This uses an empty Coach slot on this device. Your existing saves stay in place.</p><button class="gold">Take the job</button></form>`+leave
  if(!s.playing||!identity)return top+`<h2>${esc(s.teams[c.me]?.name||'League setup')}</h2><p>${!s.claim?'Your friend is choosing a school.':!s.playing?'Keep both games open while the schools sync.':'Open your connected Coach save to resume.'}</p>`+
    (canRecover?btn('restore','Restore in an empty slot','gold'):'')+btn('close','Back to game')+leave
  const rival=s.teams[1-c.me].name
  const score=s.proposal||phase?.proposal
  const teams=s.teams.map((t,i)=>{
   const o=s.overview?.[i],rec=o?.record||[0,0]
   return `<div class="card team ${i===c.me?'mine':''}"><small>${i===c.me?'Your team':'Opponent'} · ${s.done[i]?'Finished':s.huddle[i]?'Ready':'Active'}</small><b>${esc(t.name)}</b><div class="tag ${i===c.me?'live':''}">${o?.rank>0&&o.rank<=25?'#'+o.rank+' • ':''}${rec.slice(0,rec[2]?3:2).join('–')}</div><small>${o?.opponent?(o.home?'vs ':'at ')+esc(o.opponent):'Bye week'}</small></div>`
  }).join('')
  return top+`<h2>Year ${s.year} · Week ${s.week}</h2><div class="grid">${teams}</div>`+
   (s.done[c.me]?`<p>Waiting for ${esc(rival)} to finish. The host has your result.</p>`:s.score?`<div class="card">Final · Away ${s.score.away} – Home ${s.score.home}</div>`:
    scheduled?`<div class="card stack"><h3>Head 2 Head · Week ${s.match.week}</h3><p>${esc(phase?.reason||(consent?'Waiting for '+rival+'…':s.opening?'Both schools have an opening bye. Join together to kick off Week 1.':'Use this button for your matchup. Playing the CPU separately will block advancement.'))}</p>
    ${phase?.link?'<small>'+esc(phase.link)+'</small>':''}
    ${score&&(!s.confirmed[c.me]||s.disputed)?btn('confirm','Confirm away '+score.away+' – home '+score.home,'mint'):''}
    ${consent?btn('cancel','Leave matchup'):btn('huddle',s.huddle[1-c.me]?'Join '+rival:'Play Head 2 Head','gold')}</div>`:
    '<p>Manage your school and play your game normally. The week advances together.</p>')+
   btn('close',scheduled?'Return to team':'Back to game','mint')+
   `<hr><h3>Recruiting</h3><p>${s.prospects?s.prospects.toLocaleString()+' prospects · '+s.contested+' contested':'Open recruiting at both schools to sync the class.'}</p>
   ${races.map(p=>'<div class="row small"><span>'+esc(p.position)+' · '+esc(p.name)+'</span><em>'+esc(p.stars)+' ★</em></div>').join('')}
   ${!scheduled&&!s.done.some(Boolean)&&!s.match&&s.choices.length?`<hr><h3>Schedule a matchup</h3><form id="vote"><select aria-label="Proposed week" name="week">${s.choices.map(w=>`<option value="${w}" ${w===(s.votes[1-c.me]||s.votes[c.me])?'selected':''}>Week ${w}</option>`).join('')}</select><button>Vote for this week</button><small>Both coaches must agree. You · ${s.votes[c.me]||'—'} &nbsp; Other coach · ${s.votes[1-c.me]||'—'}</small></form>`:!scheduled&&s.match?'<hr><p>Head 2 Head · Week '+s.match.week+(s.match.played?' · Away '+s.match.scoreAway+' – Home '+s.match.scoreHome:'')+'</p>':''}
   <hr><small>${s.backup?'League checkpoint saved':'Checkpoint pending'} · Coach slot ${c.slot}</small>`+
   (!v.paired&&!s.done[c.me]?btn('save','Save checkpoint'):'')+(canRecover?btn('restore','Restore in an empty slot','gold'):'')+leave
 }
 function filter(){
  const q=$('#filter').value.toLowerCase().trim()
  const a=v.choices.filter(t=>(t.name+' '+t.abbr).toLowerCase().includes(q))
  $('select[name=team]').innerHTML=(a.length===1?'':'<option value="">Choose a program</option>')+a.map(t=>`<option value="${+t.id}">${esc(t.name)} · ${esc(t.abbr)}</option>`).join('')
 }
 root.addEventListener('input',e=>{if(e.target.id==='filter')filter()})
 root.addEventListener('submit',e=>{
  e.preventDefault();const f=new FormData(e.target),id=e.target.id
  ui.run(id,id==='join'?f.get('code'):id==='claim'?[+f.get('team'),f.get('first'),f.get('last')]:id==='vote'?+f.get('week'):f.get('exchange'))
 })
 root.addEventListener('click',async e=>{
  const b=e.target.closest('button');if(!b)return
  const op=b.dataset.op
  if(b.id==='toggle'||op==='menu')return toggle(true)
  if(b.id==='kick')return ui.run('huddle')
  if(op==='close')return toggle(false)
  if(op==='share'){try{await navigator.share({title:'Connected Coach',url:$('#code').value})}catch{}return}
  if(op==='copy'||op==='copy-offer'){
   const input=$(op==='copy'?'#code':'#offer');input.select()
   try{await navigator.clipboard.writeText(input.value);b.textContent='Copied'}catch{b.textContent='Selected · Use Copy'}
   return
  }
  if(op?.startsWith('resume-'))return ui.run('resume',remembered()[+op.slice(7)])
  if(op){b.disabled=true;try{await ui.run(op)}finally{b.disabled=false}}
 })
 for(const name of ['keydown','keyup','pointerdown','pointerup','mousedown','mouseup','touchstart','touchend'])root.addEventListener(name,e=>{
  e.stopPropagation();if(name==='keydown'&&e.key==='Escape')toggle(false)
 })
 $('#shade').addEventListener('click',e=>{if(e.target===$('#shade')&&opened)toggle(false)})
 ui.paint(false)
 const record=activeRecord()
 const invite=globalThis.__ccJoin
 if(invite){
  globalThis.__ccJoin=null
  ui.run('join',invite)
 }else if(record)ui.run('resume',record)
 return {show:()=>toggle(true),element:el}
}

return {mount}})();
function mountIfReady(){
 if(!document.body||!window.RBC27||!window.RBC27Saves||!window.RBSaveStorage||!window.RBC27Home)return;
 if(window.RBC27Home.state?.ready===false)return;
 if([...document.querySelectorAll('button')].some(b=>b.textContent.trim().toUpperCase()==='TAP TO START'&&b.getClientRects().length))return;
 clearInterval(check);
 window.__coachLoading=false;
 window.__coachPanel=modules.menu.mount(":host{all:initial;--bg:#20182e;--ink:#fffaf5;--text:#cbc2dc;--line:#574766;--gold:#ffbf58;--mint:#7aebbc;position:fixed;z-index:2147483646;inset:0;pointer-events:none;color:var(--ink);font:15px/1.42 -apple-system,BlinkMacSystemFont,system-ui,sans-serif;color-scheme:dark}\n*{box-sizing:border-box}[hidden]{display:none!important}\nbutton,select,input,textarea{font:inherit;color:inherit;padding:11px 13px;border-radius:5px;border:1px solid #78628c;background:#352945;min-width:0;max-width:100%}\nbutton{font-weight:760;cursor:pointer;line-height:1.2;box-shadow:0 3px 0 #100b18}\nbutton:hover{filter:brightness(1.15)}button:active{transform:translateY(2px)}button:disabled{opacity:.55;pointer-events:none}\n:focus-visible{outline:3px solid var(--mint);outline-offset:2px}\n.gold{background:var(--gold);color:#2a1a16;border-color:#ffda8e;box-shadow:0 3px #af631e}\n.mint{background:var(--mint);color:#122821;border-color:#baffde;box-shadow:0 3px #277759}\n.plain{background:none;box-shadow:none;border:0;font-size:13px;color:var(--text);padding:9px}\n#rail{pointer-events:auto;position:fixed;right:10px;top:max(6px,env(safe-area-inset-top));max-width:calc(100vw - 20px);display:flex;gap:5px;align-items:center}\n#rail button{font-size:12px;line-height:1.1;padding:9px 12px;letter-spacing:.02em;max-width:50vw;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}\n#toggle{background:#211833f5;border-color:#ae91c6;box-shadow:0 2px 0 #120b20}\n#toggle:before{content:'';width:8px;height:8px;display:inline-block;background:var(--gold);margin:0 8px 1px 0;box-shadow:0 0 0 2px #100b18}\n#toggle.live:before{background:var(--mint)}\n#shade{position:fixed;inset:0;pointer-events:auto;background:#10091ec7;display:grid;place-items:center}\n#hold{max-width:400px;margin:28px;text-align:center;display:grid;gap:16px;font-size:19px;font-weight:750;line-height:1.35}\naside{pointer-events:auto;position:absolute;right:12px;top:12px;bottom:12px;width:min(420px,calc(100vw - 24px));background:var(--bg);overflow:auto;border:1px solid #876f9e;border-radius:11px;box-shadow:0 16px 80px #0a0519c9;overscroll-behavior:contain}\nheader,.row{display:flex;align-items:center;gap:10px;justify-content:space-between}header{padding:11px 17px;background:#2e2241;border-bottom:1px solid var(--line);position:sticky;top:0;z-index:3}\nheader strong{font-size:15px;font-weight:900;letter-spacing:-.015em;display:flex;align-items:center;gap:5px}header svg{margin-right:6px}header button.plain{font-size:23px;padding:0 5px}\nmain,.stack,form{display:grid;gap:13px;min-width:0}\nmain{padding:18px 19px 22px;align-content:start}\nh2,h3,p{margin:0}h2{font-size:25px;letter-spacing:-.04em;line-height:1.1}h3{font-size:16px;line-height:1.3}p{color:var(--text);font-size:14px}\nem{font-style:normal;color:var(--gold)}.green{color:var(--mint)}\nsmall,.small{color:var(--text);font-size:12px;line-height:1.45}\n.tag{font:750 11px/1.4 ui-monospace,Menlo,monospace;text-transform:uppercase;letter-spacing:.07em;color:var(--gold)}\n.tag.live{color:var(--mint)}\n.grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px}\n.card{background:#31263f;padding:13px;border:1px solid var(--line);border-radius:6px;min-width:0;overflow-wrap:anywhere}\n.team{border-top:3px solid var(--gold);display:grid;align-content:start;gap:7px}\n.team.mine{border-top-color:var(--mint)}\n.team b{font-weight:850;font-size:18px;line-height:1.05;letter-spacing:-.025em}\nhr{border:0;border-top:1px solid var(--line);width:100%;margin:2px 0}\ninput,textarea,select{background:#171022;width:100%;display:block;font-size:14px;min-height:40px}\ntextarea,textarea[readonly]{font:13px/1.43 ui-monospace,monospace;resize:vertical;user-select:text}\nlabel{display:grid;gap:5px;font-size:13px;font-weight:650;min-width:0}\n#msg,#err{padding:10px 12px;border:1px solid #4f7768;background:#1b3b35;font-size:13px;border-radius:5px;overflow-wrap:anywhere}\n#err{border-color:#955960;background:#552e43}\n.banner{background:repeating-linear-gradient(90deg,transparent 0 42px,#ffffff12 42px 44px),#154e42;position:relative;height:92px;overflow:hidden;display:flex;align-items:center;justify-content:center;gap:34px;border:2px solid #468278;border-radius:5px}\n.banner:before,.banner:after{content:'';position:absolute;width:100%;top:10px;bottom:10px;border-top:2px dashed #cbfff94a;border-bottom:2px dashed #cbfff94a}\n.banner:after{border:1px solid #e7fff95e;width:1px;background:#d1f7e525;top:0;bottom:0}\n.banner svg{width:64px;filter:drop-shadow(0 4px #11282966)}\n.banner svg:last-child{transform:scaleX(-1)}\ndetails{padding:6px 0}summary{cursor:pointer;font-weight:700;font-size:14px}details p{margin-top:8px;font-size:13px}\n@media(max-height:510px),(max-width:480px){aside{right:0;top:0;bottom:0;width:min(420px,100vw);border-radius:0}header{padding:7px 13px}main{padding:13px}.banner{height:70px}#rail button{padding:7px 10px}}\n:host{font-size:16px}p,input,select,textarea,textarea[readonly]{font-size:16px}.tag,.plain,#rail button{font-size:14px}label{font-size:14px}\nselect{appearance:none;padding-right:35px;background:#171022 url(\"data:image/svg+xml,%3Csvg width='16' height='10' xmlns='http://www.w3.org/2000/svg'%3E%3Cpath d='M1 1l7 7 7-7' fill='none' stroke='%23ffbf58' stroke-width='2'/%3E%3C/svg%3E\") no-repeat right 12px center}\n@media(pointer:coarse){button{min-height:44px}#rail{right:max(7px,env(safe-area-inset-right))}aside{padding-right:env(safe-area-inset-right);padding-bottom:env(safe-area-inset-bottom)}header{padding-top:max(8px,env(safe-area-inset-top))}}\n")
}
const check=setInterval(mountIfReady,350);mountIfReady();
})();
