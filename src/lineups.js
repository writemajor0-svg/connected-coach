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
