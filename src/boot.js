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
