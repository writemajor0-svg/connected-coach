import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {setImmediate as tick} from 'node:timers/promises';
import {manualPair} from '../src/pair.js';

// Fake RTC endpoints only. The SDP is intentionally short and gets candidates
// asynchronously so sending a pre-gathering offer would fail these checks.
const fire=(target,type,data={})=>target.dispatchEvent(Object.assign(new Event(type),data));
class Channel extends EventTarget {
  constructor(label,config) {
    super();Object.assign(this,{label,...config,readyState:'connecting',binaryType:'blob'});
  }
  open(){this.readyState='open';fire(this,'open')}
  close(){if(this.readyState!=='closed'){this.readyState='closed';fire(this,'close')}}
  send(data){assert.equal(this.readyState,'open');fire(this.other,'message',{data})}
}
function session(gather=true){
  const all=[];
  const old=globalThis.RTCPeerConnection;
  globalThis.RTCPeerConnection=class Browser extends EventTarget {
    constructor(options){
      super();
      assert(options.iceServers.some(x=>x.urls.startsWith('stun:')));
      this.index=all.push(this)-1;
      this.iceGatheringState='new';this.iceConnectionState='new';this.connectionState='new';
    }
    createDataChannel(label,opts){
      assert.deepEqual(opts,{ordered:true});
      assert.equal(label,'dynasty-data-v1');
      return this.dc=new Channel(label,opts);
    }
    async createOffer(){return this.desc('offer')}
    async createAnswer(){return this.desc('answer')}
    desc(type){return {type,sdp:'v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=pc:'+this.index+'\r\n'}}
    async setLocalDescription(desc) {
      this.localDescription=desc;this.iceGatheringState='gathering';
      if(gather)setImmediate(()=>this.complete());
    }
    complete() {
      this.localDescription.sdp+='a=candidate:final\r\n';
      this.iceGatheringState='complete';
      if(this.index%2)fire(this,'icecandidate',{candidate:null});
      else fire(this,'icegatheringstatechange');
    }
    async setRemoteDescription(desc){
      assert.match(desc.sdp,/a=candidate:final/);
      this.remoteDescription=desc;
      const remote=all[Number(desc.sdp.match(/a=pc:(\d+)/)[1])];
      assert.deepEqual(desc,remote.localDescription);
      if(desc.type==='answer'){
        const dc=this.dc,other=remote.dc=new Channel(dc.label,{ordered:true});
        dc.other=other;other.other=dc;
        fire(remote,'datachannel',{channel:other});
        dc.open();other.open();
      }
    }
    close(){this.closed=true}
  };
  const codes=[[],[]],channels=[[],[]],closures=[[],[]],errors=[[],[]];
  const peers=[0,1].map(me=>manualPair({me,
    onCode:code=>codes[me].push(code),onOpen:dc=>channels[me].push(dc),
    onClose:reason=>closures[me].push(reason),onError:e=>errors[me].push(e)
  }));
  return {all,peers,codes,channels,closures,errors,stop(){peers.forEach(p=>p.close());globalThis.RTCPeerConnection=old}};
}
async function waitFor(fn) {
  for(let i=0;i<1000;i++){if(fn())return;await tick()}
  assert.fail('Timed out while waiting for a connection code.');
}

test('Complete ICE codes, both reliable raw channels, recovery and one close notification',async()=>{
  const S=session(false);
  try {
    const {peers:[home,guest],all,codes,channels,closures,errors}=S;
    await tick();assert(!codes[0].length);
    all[0].complete();
    await waitFor(()=>codes[0].length);
    const offer=codes[0][0];
    assert.match(offer,/^DC1\.OFFER\./);
    await assert.rejects(home.accept(offer),/answer code/);
    await assert.rejects(guest.accept(offer.slice(0,37)));
    const response=guest.accept('  '+offer.slice(0,70)+'\n'+offer.slice(70)+' ');
    await waitFor(()=>all[1]?.localDescription);
    assert(!codes[1].length);
    all[1].complete();
    await response;
    assert.match(codes[1][0],/^DC1\.ANSWER\./);
    await guest.accept(offer);
    assert.equal(codes[1][0],codes[1][1]);assert.equal(all.length,2);
    await home.accept(codes[1][0]);
    assert.deepEqual(channels.map(list=>list.length),[1,1]);
    channels.forEach(([dc],me)=>{
      assert.equal(dc,all[me].dc);
      assert.equal(dc.binaryType,'arraybuffer');
      assert.equal(dc.ordered,true);
    });
    const log=[];
    all[1].dc.addEventListener('message',e=>log.push(e.data));
    all[0].dc.addEventListener('message',e=>log.push(e.data));
    const payload=new Uint8Array([0,12,31,149]).buffer;
    all[0].dc.send(payload);all[1].dc.send('reply');
    assert.deepEqual(log,[payload,'reply']);
    await assert.rejects(home.accept(codes[1][0]),/already connected/);
    all[0].iceConnectionState='disconnected';fire(all[0],'iceconnectionstatechange');
    all[0].iceConnectionState='connected';fire(all[0],'iceconnectionstatechange');
    assert.equal(closures[0].length,0);
    all[0].connectionState='failed';fire(all[0],'connectionstatechange');
    assert.equal(closures[0].length,1);assert(all[0].closed);
    all[1].dc.close();assert.equal(closures[1].length,1);
    assert.deepEqual(errors,[[],[]]);
  } finally {S.stop()}
});

test('Rejects foreign answer, media tracks, oversize input and stale codes after close',async()=>{
  const S=session();
  let second;
  try {
    let another;
    second=manualPair({me:0,onCode:code=>another=code,onOpen:()=>assert.fail('Unexpected peer')});
    await waitFor(()=>another&&S.codes[0].length);
    const [a,b]=S.peers;
    function plain(sdp) {return 'DC1.OFFER.P.'+Buffer.from(JSON.stringify(['a'.repeat(32),sdp])).toString('base64url')}
    await assert.rejects(b.accept(plain('m=application 9 Data\r\nm=audio 9 RTP\r\n')));
    await assert.rejects(b.accept(plain('m=video 9 RTP\r\n')));
    await assert.rejects(b.accept('Z'.repeat(300000)));
    await b.accept(S.codes[0][0]);
    await assert.rejects(second.accept(S.codes[1][0]),/different offer/);
    await a.accept(S.codes[1][0]);
    a.close();a.close();
    await assert.rejects(a.accept(S.codes[1][0]),/closed/);
    assert.deepEqual(S.closures,[[],[]]);
  } finally {second?.close();S.stop()}
});

test('Cancels a pending ICE exchange and reports when WebRTC is unavailable',async()=>{
  const S=session(false);
  try {
    await tick();
    S.peers[0].close();
    S.all[0].complete();await tick();
    assert.equal(S.codes[0].length,0);assert(S.all[0].closed);
    globalThis.RTCPeerConnection=undefined;
    let error;
    const offline=manualPair({me:0,onCode:()=>assert.fail(),onOpen:()=>assert.fail(),onError:e=>error=e});
    await tick();assert.match(error.message,/WebRTC/);offline.close();
  } finally {S.stop()}
});
