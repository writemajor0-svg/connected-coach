import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {readSave,writeSave} from '../src/codec.js';
import {claim,listSchools} from '../src/claim.js';
import {test} from 'node:test';
import {join} from 'node:path';
const dir=process.env.CONNECTED_COACH_FIXTURES;
if(dir)test('Guest launch verifies the unused slot, imports once and preserves existing saves', async()=>{
const bytes = readFileSync(join(dir, 'a.rbc'));
const host=await readSave(bytes);
const t=listSchools(host).find(t=>t.name==='Tennessee') || listSchools(host)[0];
const guest=claim(host,t.id,'Glenn','Baker');
const {ini}=JSON.parse(gunzipSync(await writeSave(guest)));
const original=JSON.parse(gunzipSync(bytes)).ini;
const file='savedata3.ini',blank='savedata5.ini';
const mock = (keys=new Set(['savedata.ini','backup_savedata2.ini','savedata3.ini','savedata4.ini'])) => {
  const writes=[],reloads=[],cache = new Map([[file,original]]), revision={};
  const player={gmlmyteam_id:host.meta.teamId,gmlteamlist:123,gmlyear:1,gmlweek:0};
  const store={read:f=>cache.get(f),has:f=>cache.has(f),error:()=>'',revision:f=>revision[f] || 0,confirmed:async()=>true,unsavedWrites:()=>false};
  const read=(text,key) => new RegExp('^'+key+'="?([^"\\r\\n]+)','m').exec(text)?.[1];
  const summarize=s=>({coachSide:read(s,'rb_coach_side'),teamId:+read(s,'myteam_id'),roster:+read(s,'roster'),year:+read(s,'year'),week:+read(s,'week')});
  const row=(slot,file)=>({slot,active:slot===3,file,empty:!cache.has(file)});
  const saves={active:()=>3,list:()=>[row(1,'savedata.ini'),row(2,'savedata2.ini'),row(3,file),row(4,'savedata4.ini'),row(5,blank)],summarize,
    importInto: async (slot,blob)=>{
      const path=slot===1?'savedata.ini':'savedata'+slot+'.ini';
      assert.ok(!keys.has(path)&&!keys.has('backup_'+path)&&!cache.has(path));
      const text=await blob.text();
      writes.push({slot,text});
      cache.set(path,text);
      revision[path]=1;
      keys.add(path);
      return {ok:true,info:summarize(text),reloading:false};
    },select:(slot,...flags)=>{assert.deepEqual(flags,[false,false,false]); reloads.push(slot);return true;}};
  const db={close(){},transaction(name,mode){
    assert.equal(name,'game_files'); assert.equal(mode,'readonly');
    const tx={objectStore:()=>({getKey:k=>({result:keys.has(k)?k:undefined})})};
    queueMicrotask(()=>tx.oncomplete()); return tx;
  }};
  const page={RBC27Saves:saves,RBSaveStorage:store,RBC27:{master:()=>player},RBC27Home:{state:{ready:true}},global:{gmlg_savename1:file},
    ds_list_size:()=>703,ds_list_find_value:(list,index)=>index,ds_map_find_value:(map,k)=>k==='uid'?String(map):host.meta.team,
    gml_Script_s_savegame(a,b){assert.equal(a,player);assert.equal(b,player);revision[file]=1;return true;},
    navigator:{locks:{request:async(key,opt,fn)=>fn({})}},
    indexedDB:{open(name){assert.equal(name,'RBC27_DynastySaves');let req={result:db};queueMicrotask(()=>req.onsuccess());return req;}}
  };
  vm.runInNewContext(readFileSync(new URL('../src/boot.js',import.meta.url),'utf8'),{window:page,Blob,setTimeout});
  return {b:page.DynastyBoot,page,writes,reloads,store,cache,saves,player};
};
const {b,page,writes,reloads,store,cache,saves}=mock();
assert.deepEqual({...b.active()},{team:host.meta.team,slot:3,teamId:host.meta.teamId,week:0,year:1});
assert.equal(b.snapshot().ini,original);
assert.equal((await b.resume(host.meta.teamId,0)).teamId,host.meta.teamId);
await assert.rejects(b.resume(t.id,0));
await assert.rejects(b.checkpoint(t.id));assert.equal((await b.checkpoint(host.meta.teamId)).revision,1);
await assert.rejects(b.launch(ini,host.meta.teamId));assert.equal(writes.length,0);
await assert.rejects(b.launch('corrupt',t.id));assert.equal(writes.length,0);
const launched=await b.launch(ini,t.id);
assert.equal(launched.slot,5);assert.equal(launched.reloading,true);assert.equal(writes.length,1);
assert.equal(JSON.parse(decodeURIComponent(writes[0].text.match(/^rb_trophies="([^"]+)"/m)[1])).slot,5);
assert.equal(cache.get(file),original);
assert.deepEqual(reloads,[5]);
await b.launch(ini,t.id);assert.deepEqual(reloads,[5]);assert.equal(writes.length,1);
const full=mock(new Set(['savedata.ini','backup_savedata2.ini','savedata3.ini','savedata4.ini',blank]));
await assert.rejects(full.b.launch(ini,t.id));assert.equal(full.writes.length,0);
store.unsavedWrites=()=>true;
assert.throws(()=>b.snapshot());await assert.rejects(b.launch(ini,t.id));await assert.rejects(b.checkpoint(host.meta.teamId));
page.RBC27Home.state.ready=false;assert.equal(b.active(),null);
});
