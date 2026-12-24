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

export function manualPair({me,onCode,onOpen,onClose=()=>{},onError=()=>{}}) {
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
export function makeInvite(){return newId().toUpperCase().match(/.{4}/g).join('-')}
export function normalizeInvite(code){
 const raw=String(code).trim().split('#coach=').pop().toUpperCase().replace(/[\s-]/g,'');
 if(!/^[A-F0-9]{32}$/.test(raw))throw Error('Paste the 32-character invite from the host.');
 return raw.match(/.{4}/g).join('-')
}
export function autoPair({me,invite,onOpen,onClose=()=>{},onError=()=>{},onState=()=>{}}){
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
