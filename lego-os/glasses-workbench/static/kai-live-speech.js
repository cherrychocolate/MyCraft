/* Real microphone PCM and streamed synthesis; cloud credentials stay in the local gateway. */
(() => {
const call=(action,p)=>ModelCenter.call('voice/live/'+action,p);
function encode(bytes){
 let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));
 return btoa(s);
}
function wav(chunks){
 const size=chunks.reduce((n,c)=>n+c.byteLength,0), header=new DataView(new ArrayBuffer(44));
 const tag=(n,s)=>[...s].forEach((c,i)=>header.setUint8(n+i,c.charCodeAt(0)));
 tag(0,'RIFF');header.setUint32(4,size+36,true);tag(8,'WAVE');tag(12,'fmt ');header.setUint32(16,16,true);header.setUint16(20,1,true);header.setUint16(22,1,true);header.setUint32(24,16000,true);header.setUint32(28,32000,true);header.setUint16(32,2,true);header.setUint16(34,16,true);tag(36,'data');header.setUint32(40,size,true);
 return new Blob([header.buffer,...chunks],{type:'audio/wav'});
}
async function capture(stream,{onPartial,onFrame,nativeOnly=false}={}){
 const context=new AudioContext({sampleRate:16000});
 if(context.sampleRate!==16000){await context.close();throw Error('麦克风无法提供 16 kHz 音频')}
 try{
  await context.audioWorklet.addModule('/kai-pcm-worklet.js');
  if(context.state==='suspended')await context.resume();
  const mic=context.createMediaStreamSource(stream),node=new AudioWorkletNode(context,'kai-pcm',{outputChannelCount:[1]});
  let id,failed=false,stopped=false,staged=[],pending,flush;
  const chunks=[];
  pending=nativeOnly?Promise.resolve():call('open',{}).then(r=>{id=r.id}).catch(()=>{failed=true});
  function sendBatch(){
   if(!staged.length||nativeOnly)return;
   const batch=staged;staged=[];
   pending=pending.then(async()=>{
    if(failed)return;
    const bytes=new Uint8Array(batch.reduce((n,c)=>n+c.byteLength,0));let offset=0;
    for(const c of batch){bytes.set(new Uint8Array(c),offset);offset+=c.byteLength;}
    const receipt=await call('chunk',{id,audio:encode(bytes)});
    if(!stopped&&receipt.partial)onPartial?.(receipt.partial);
   }).catch(()=>{failed=true});
  }
  node.port.onmessage=e=>{if(e.data==='flushed'){flush?.();return;}if(stopped&&!flush)return;const include=stopped||onFrame?.(new Int16Array(e.data))!==false;if(!include)return;if(nativeOnly&&chunks.length>=125)chunks.shift();chunks.push(e.data);if(!nativeOnly){staged.push(e.data);sendBatch();}};
  const mute=context.createGain();mute.gain.value=0;mic.connect(node).connect(mute).connect(context.destination);
  return {async stop(cancel=false){
   if(stopped)return;stopped=true;
   if(!cancel)await new Promise(resolve=>{flush=resolve;node.port.postMessage('flush');setTimeout(resolve,150);});
   flush=null;mic.disconnect();await context.close();
   if(cancel){void pending.then(()=>id&&call('close',{id}).catch(()=>{}));return;}
   sendBatch();await pending;
   if(!failed&&id){try{return {result:await call('finish',{id}),transport:'stream'};}catch{}}
   if(id)void call('close',{id}).catch(()=>{});
   return {blob:wav(chunks),transport:'http-fallback'};
  }};
 }catch(error){await context.close();throw error;}
}
let playback;
function cancelPlayback(){if(playback){playback.abort();playback=null;}}
async function speak(text,whenPlaying){
 cancelPlayback();
 const abort=new AbortController();playback=abort;
 const context=new AudioContext();
 abort.signal.addEventListener('abort',()=>{void context.close().catch(()=>{});},{once:true});
 let next=0,started=false,lastSource,firstTimer;
 try{
  await context.resume();
  const response=await fetch(ModelCenter.assetURL('voice/live/speak'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text}),signal:abort.signal});
  if(!response.ok)throw Error('实时播报连接不可用');
  let pending='',done=false;
  const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
  function consume(line){
   const d=JSON.parse(line);
   if(d.kind==='error')throw Error(d.error);
   if(d.kind==='done'){done=true;return;}
   if(d.kind!=='pcm')return;
   const raw=atob(d.audio),buffer=context.createBuffer(1,raw.length>>1,24000),pcm=buffer.getChannelData(0);
   for(let i=0;i<pcm.length;i++){const x=raw.charCodeAt(i*2)|(raw.charCodeAt(i*2+1)<<8);pcm[i]=(x<<16>>16)/32768;}
   const source=context.createBufferSource(),gain=context.createGain();source.buffer=buffer;
   gain.gain.value=(osData.settings.volume??60)/100;source.connect(gain).connect(context.destination);
   next=Math.max(next,context.currentTime+.04);source.start(next);
   if(!started){started=true;firstTimer=setTimeout(()=>{if(!abort.signal.aborted)whenPlaying();},Math.max(0,(next-context.currentTime)*1000)+(context.outputLatency||0)*1000);}
   next+=buffer.duration;lastSource=source;
  }
  try{for(;;){const part=await reader.read();if(part.done)break;pending+=part.value;let i;while((i=pending.indexOf('\n'))>=0){if(i)consume(pending.slice(0,i));pending=pending.slice(i+1);}}}finally{await reader.cancel().catch(()=>{});}
  if(!done||!started)throw Error('实时播报未返回完整音频');
  if(context.currentTime<next)await new Promise(resolve=>{lastSource.onended=resolve;abort.signal.addEventListener('abort',resolve,{once:true});});
 }catch(error){if(started)error.started=true;throw error;}
 finally{clearTimeout(firstTimer);if(playback===abort)playback=null;if(context.state!=='closed')await context.close().catch(()=>{});}
}
window.KaiLiveSpeech={capture,speak,cancelPlayback};
})();
