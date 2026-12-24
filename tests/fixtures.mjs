// Optional, read-only integration with a local export folder. The files are
// provided outside this project. Never write to the source or log the data.
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {readSave,unpack,initialINI} from '../src/codec.js';
import {listSchools,claim} from '../src/claim.js';

function manager({fields:f}){
  const list=(key,prefix=key)=>Array.from({length:+f[key]},(_,i)=>unpack(f[prefix+'_'+i]));
  return {gmlco_mode:1,gmlyear:+f.year,gmlweek:+f.week,gmlstage:+f.stage,
    gmlmyteam_id:+f.myteam_id,gmlschedule_seed:+f.rbc27_schedule_seed,
    gmllast_week_regular:+f.last_week_regular,gmlteamlist:list('teamlist'),
    gmlschedule:list('schedule'),gmlfixturelist:list('fixturelist','fixture'),
    gmlstafflist:list('stafflist'),gmlroster:list('roster')};
}
export async function localPair(path){
  const open=async name=>readSave(await readFile(join(path,name+'.rbc')));
  const [a,afterHost,afterGuest]=await Promise.all(['a','a2','t2'].map(open));
  const guest=claim(a,afterGuest.meta.teamId,'Visiting','Coach');
  const schools=listSchools(a);
  // Each object is independent, just as it is in two separate clients.
  return {schools,seed:initialINI(guest),start:[manager(a),manager(guest)],
    after:[manager(afterHost),manager(afterGuest)]};
}
export function mockHandles(){
  Object.assign(globalThis,{
    ds_list_size:list=>list.length,ds_list_find_value:(list,i)=>list[i],
    ds_map_find_value:(map,k)=>map[k],ds_map_exists:(map,k)=>Object.hasOwn(map,k),
    ds_map_set:(map,k,v)=>{map[k]=v},ds_map_delete:(map,k)=>delete map[k]
  });
}
