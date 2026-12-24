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
export function wire(dc,{handle,onMatch,onRev=()=>{},onError=()=>{}}){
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
