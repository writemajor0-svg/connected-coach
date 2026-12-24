// Entirely local. The mock signaling switch knows only ids and descriptions.
// A separate, reliable data channel carries game packets and league requests.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as turn} from 'node:timers/promises'
import {randomBytes} from 'node:crypto'
import {runInNewContext} from 'node:vm'
import {autoPair,makeInvite,normalizeInvite} from '../src/pair.js'
import {wire} from '../src/wire.js'

const event=(target,type,values={})=>target.dispatchEvent(Object.assign(new Event(type),values))
async function until(check,what) {
  const deadline=Date.now()+3500
  while(!check()){
    if(Date.now()>deadline)assert.fail('Timed out waiting for '+what)
    await turn()
  }
}
class Link extends EventTarget {
  constructor(label='dynasty-data-v1',settings={ordered:true}){
    super()
    this.label=label;this.ordered=settings.ordered;this.readyState='connecting'
    this.bufferedAmount=0;this.frames=[];this.binaryType='blob'
  }
  open(){this.readyState='open';event(this,'open')}
  close(){if(this.readyState!=='closed'){this.readyState='closed';event(this,'close')}}
  send(data){
    assert.equal(this.readyState,'open')
    assert(data instanceof ArrayBuffer)
    assert(data.byteLength>1&&data.byteLength<=12289,'SCTP frame exceeded the agreed limit')
    this.frames.push([new Uint8Array(data)[0],data.byteLength])
    const copy=data.slice(0)
    queueMicrotask(()=>this.other.onmessage?.({data:copy}))
  }
}
function rtcAndSockets({dropReply=false,remoteError=false}={}){
  const saved={WebSocket:globalThis.WebSocket,RTCPeerConnection:globalThis.RTCPeerConnection,
    setInterval:globalThis.setInterval,clearInterval:globalThis.clearInterval}
  const pcs=[],sockets=new Map(),sent=[],beats=new Set()
  class PC extends EventTarget {
    constructor(configuration){
      super();this.num=pcs.push(this)-1
      this.iceGatheringState='new'
      this.options=configuration
    }
    createDataChannel(label,opts){return this.dc=new Link(label,opts)}
    async createOffer(){return this.sdp('offer')}
    async createAnswer(){return this.sdp('answer')}
    sdp(type){return {type,sdp:'v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=client:'+this.num+'\r\n'}}
    async setLocalDescription(desc) {
      this.localDescription={...desc}
      this.iceGatheringState='gathering'
      setImmediate(()=>{
        this.localDescription.sdp+='a=candidate:complete\r\n'
        this.iceGatheringState='complete'
        event(this,'icegatheringstatechange')
      })
    }
    async setRemoteDescription(desc) {
      if(remoteError)throw Error('The browser declined the connection description.')
      const partner=pcs[Number(desc.sdp.match(/a=client:(\d+)/)[1])]
      assert.deepEqual(partner.localDescription,desc)
      this.remoteDescription=desc
      if(desc.type!=='answer')return
      this.dc.other=partner.dc=new Link()
      partner.dc.other=this.dc
      event(partner,'datachannel',{channel:partner.dc})
      partner.dc.open();this.dc.open()
    }
    close(){this.stopped=true}
  }
  class Socket {
    constructor(address) {
      this.address=address
      this.id=new URL(address).searchParams.get('id')
      this.readyState=0
      const conflict=sockets.has(this.id)
      if(!conflict)sockets.set(this.id,this)
      queueMicrotask(()=>{
        if(this.readyState!==0)return
        this.readyState=1
        this.deliver({type:conflict?'ID-TAKEN':'OPEN'})
      })
    }
    send(value) {
      const msg=JSON.parse(value)
      sent.push({...msg,src:this.id})
      if(msg.type==='HEARTBEAT')return
      const to=sockets.get(msg.dst)
      if(dropReply&&msg.type==='ANSWER'){dropReply=false;return}
      if(to)queueMicrotask(()=>to.deliver({...msg,src:this.id}))
    }
    deliver(data){if(this.readyState===1)this.onmessage?.({data:JSON.stringify(data)})}
    close(){
      if(this.readyState===3)return
      this.readyState=3
      if(sockets.get(this.id)===this)sockets.delete(this.id)
      this.onclose?.()
    }
  }
  globalThis.WebSocket=Socket;globalThis.RTCPeerConnection=PC
  globalThis.setInterval=(fn,ms)=>{
    if(ms!==4500)return saved.setInterval(fn,ms)
    beats.add(fn);return fn
  }
  globalThis.clearInterval=h=>{if(!beats.delete(h))saved.clearInterval(h)}
  const peers=[],channels=[],errors=[],closes=[],states=[]
  function start(me,invite){
    const peer=autoPair({me,invite,onOpen:dc=>channels.push({me,dc}),
      onError:e=>errors.push(e),onClose:e=>closes.push(e),onState:s=>states.push(s)})
    peers.push(peer);return peer
  }
  return {pcs,sockets,sent,channels,errors,closes,states,start,beat:()=>[...beats].forEach(fn=>fn()),
    close(){peers.forEach(p=>p.close());Object.assign(globalThis,saved)}}
}

test('Automatic pairing retries a dropped answer and leaves only a direct league connection',async()=>{
  const mock=rtcAndSockets({dropReply:true}),connections=[]
  try {
    const code=makeInvite()
    assert.equal(normalizeInvite(' #coach='+code.toLowerCase().replaceAll('-',' ')),code)
    assert.throws(()=>normalizeInvite('too short'))
    mock.start(0,code)
    await until(()=>mock.states.includes('Waiting for your friend'),'the host')
    mock.start(1,code)
    await until(()=>mock.sent.some(m=>m.type==='ANSWER'),'first answer')
    assert.equal(mock.channels.length,0)
    mock.beat()
    await until(()=>mock.channels.length===2,'both RTC channels')
    assert.equal(mock.pcs.length,2)
    assert.equal(mock.sockets.size,0)
    assert.equal(mock.errors.length,0)
    for(const packet of mock.sent){
      assert(!JSON.stringify(packet).includes(code))
      if(packet.type==='HEARTBEAT')continue
      assert(['OFFER','ANSWER','CANDIDATE'].includes(packet.type))
      assert.match(packet.payload.connectionId,/^dc_/)
      if(packet.type==='CANDIDATE'){
        assert.equal(packet.payload.candidate.candidate,'candidate:complete')
        continue
      }
      if(packet.type==='OFFER'){
        assert.equal(packet.payload.serialization,'raw')
        assert.equal(packet.payload.reliable,true)
      }
      assert.doesNotMatch(packet.payload.sdp.sdp,/a=candidate:complete/)
      assert.equal(packet.payload.metadata.tag.length,44)
    }
    const [home,away]=[0,1].map(i=>mock.channels.find(c=>c.me===i).dc)
    const host=wire(home,{handle:(op,arg)=>({op,arg}),onMatch:()=>{}})
    const guest=wire(away,{onMatch:()=>{}})
    connections.push(host,guest)
    const count=mock.sent.length
    assert.deepEqual(await guest.call('status',{team:149}),{op:'status',arg:{team:149}})
    assert.equal(mock.sent.length,count)
    for(const dc of [home,away]){
      assert.equal(dc.label,'dynasty-data-v1');assert(dc.ordered);assert.equal(dc.binaryType,'arraybuffer')
    }
    home.close();assert.equal(mock.closes.length,1)
  } finally {connections.forEach(w=>w.end());mock.close()}
})

test('A guest can be waiting before the host arrives. A second host cannot claim the invite.',async()=>{
  const mock=rtcAndSockets()
  try {
    const invite=makeInvite()
    mock.start(1,invite)
    await until(()=>mock.sent.some(m=>m.type==='OFFER'),'guest standby')
    mock.start(0,invite)
    await until(()=>mock.states.includes('Waiting for your friend'),'host standby')
    mock.start(0,invite)
    await until(()=>mock.errors.length,'occupied host detection')
    assert.match(mock.errors[0].message,/host is already open/i)
    mock.beat();await until(()=>mock.channels.length===2,'replayed offer')
    assert.equal(mock.pcs.length,2)
  } finally {mock.close()}
})

function direct(handle){
  const a=new Link(),b=new Link(),errors=[],game=[[],[]],revs=[]
  a.other=b;b.other=a;a.open();b.open()
  const host=wire(a,{handle,onMatch:p=>game[0].push(p),onError:e=>errors.push(e)})
  const guest=wire(b,{onRev:r=>revs.push(r),onMatch:p=>game[1].push(p),onError:e=>errors.push(e)})
  return {a,b,host,guest,errors,game,revs,close(){host.end();guest.end()}}
}
test('Chunked multi-megabyte save round trip, throttled output, ordered mutations and error replies',async()=>{
  const calls=[]
  const link=direct(async(op,arg)=>{
    calls.push(op)
    if(op==='bad')throw Error('This fixture changed.')
    if(op==='checkpoint'){await turn();return arg}
    return {rev:9}
  })
  try {
    const {host,guest,a,b}=link
    b.bufferedAmount=480000
    const bytes=randomBytes(1750000).toString('base64')
    const original={year:2,week:5,ini:'[savegame]\n'+bytes+'🏈\n'}
    const slow=guest.call('checkpoint',original)
    const next=guest.call('status')
    await turn();assert.equal(b.frames.length,0)
    b.bufferedAmount=0;b.onbufferedamountlow()
    assert.deepEqual(await slow,original)
    assert.deepEqual(await next,{rev:9})
    assert.deepEqual(calls,['checkpoint','status'])
    assert(a.frames.length>100&&b.frames.length>100)
    assert.equal(b.frames[0][0],2)
    await assert.rejects(guest.call('bad'),/fixture changed/)
    assert.deepEqual(await guest.call('status'),{rev:9})
    await host.notify(12);await until(()=>link.revs.length,'revision')
    assert.deepEqual(link.revs,[12]);assert.deepEqual(link.errors,[])
    b.bufferedAmount=480000
    const waiting=guest.call('status')
    guest.end('Closed in test');await assert.rejects(waiting,/Closed in test/)
  } finally {link.close()}
})

test('Ordered H2H packets preserve sliced binary views, null leaves and cross-context buffers',async()=>{
  const l=direct(()=>null)
  try {
    const {host,guest,a,game}=l
    const bytes=Uint8Array.from({length:200014},(_,i)=>i%251)
    const foreign=runInNewContext('({velocity:new Int16Array([1,-2]),flags:new Uint8Array([7,8,9]).subarray(1)})')
    const state={attempt:'x',type:'engine',kind:'state',payload:{missing:null,nil:undefined,nan:NaN,
      samples:new Uint16Array(bytes.buffer,8,98000),view:new DataView(bytes.buffer,13,47),
      extra:[null,new Uint8Array(0),foreign],end:bytes.slice(40,48).buffer}}
    const copy=structuredClone(state)
    a.bufferedAmount=500000
    assert(host.match(state))
    assert(host.match({attempt:'x',type:'ping',time:123}))
    assert(guest.match({attempt:'x',type:'engine',kind:'controls',payload:{side:'away',key:'🔥'}}))
    bytes.fill(0)
    assert.equal(a.frames.length,0)
    a.bufferedAmount=0;a.onbufferedamountlow()
    await until(()=>game[1].length===2&&game[0].length===1,'ordered game messages')
    const [first,second]=game[1],payload=first.payload
    assert.deepEqual(second,{attempt:'x',type:'ping',time:123})
    assert.equal(payload.samples.buffer.byteLength,196000)
    assert.deepEqual(payload.samples,copy.payload.samples)
    assert.equal(payload.view.buffer.byteLength,47)
    assert.deepEqual(new Uint8Array(payload.view.buffer),new Uint8Array(copy.payload.view.buffer,13,47))
    assert.equal(payload.nil,null);assert.equal(payload.nan,null);assert.equal(payload.missing,null)
    assert.deepEqual(payload.extra,copy.payload.extra)
    assert.equal(payload.extra[2].flags.buffer.byteLength,2)
    assert.deepEqual(payload.end,copy.payload.end)
    assert.equal(game[0][0].payload.key,'🔥')
    assert.deepEqual(l.errors,[])
  } finally {l.close()}
})

test('Authenticated offer rejection releases the occupied host address and triggers one retry notice',async()=>{
  const mock=rtcAndSockets({remoteError:true})
  try {
    const invite=makeInvite()
    mock.start(0,invite)
    await until(()=>mock.states.includes('Waiting for your friend'),'host standby')
    mock.start(1,invite)
    await until(()=>mock.errors.length,'RTC error notification')
    assert.match(mock.errors[0].message,/declined the connection/)
    assert.equal(mock.errors.length,1)
    assert.equal(mock.channels.length,0)
    assert(!Array.from(mock.sockets.keys()).some(s=>s.startsWith('coach-')))
  } finally {mock.close()}
})

test('Closing a link during decompression cancels the stale mutation',async()=>{
  const calls=[],l=direct(op=>calls.push(op))
  const {gzipSync}=await import('node:zlib')
  try {
    const bytes=gzipSync(JSON.stringify({op:'frame',id:9,arg:'long'.repeat(15000)}))
    l.a.onmessage({data:Uint8Array.from([130,...bytes]).buffer})
    await Promise.resolve()
    l.host.end()
    await new Promise(done=>setTimeout(done,60))
    assert.deepEqual(calls,[]);assert.deepEqual(l.errors,[])
  } finally {l.close()}
})
