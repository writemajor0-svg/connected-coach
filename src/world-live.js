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
