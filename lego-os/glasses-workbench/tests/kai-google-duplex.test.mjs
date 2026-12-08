import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const code = readFileSync(new URL('../static/kai-google-live.js',import.meta.url),'utf8');

async function simulator() {
 const sockets=[], requests=[], output=[], interrupts=[];
 const voice={busy:false,transcript:'',answer:''};
 let frameAt=0, worklet;
 class Socket {
  constructor(url){this.url=url;this.sent=[];sockets.push(this);}
  send(data){this.sent.push(data);}
  close(){this.closed=true;this.onclose?.();}
  event(state,fields={}){this.onmessage({data:JSON.stringify({state,...fields})});}
 }
 const node=()=>({connect(target){return target;},gain:{value:0}});
 class Context {
  constructor({sampleRate}){this.sampleRate=sampleRate;this.currentTime=0;this.destination=node();this.audioWorklet={addModule:async()=>{}};}
  async resume(){}
  async close(){}
  createGain(){return node();}
  createMediaStreamSource(){return node();}
  createBuffer(_,size){return {duration:size/24000,getChannelData:()=>new Float32Array(size)};}
  createBufferSource(){
   const result={...node(),start(){output.push(this);},stop(){this.stopped=true;},disconnect(){}};
   return result;
  }
 }
 const globals={window:{}, location:{origin:'http://127.0.0.1:8910',search:'?voiceqa=1'}, URLSearchParams, ArrayBuffer,
  WebSocket:Socket, AudioContext:Context, AudioWorkletNode:class {constructor(){worklet=this;this.port={};this.connect=node().connect;}},
  navigator:{mediaDevices:{getUserMedia:async()=>({getTracks:()=>[]})}},
  osVoiceState:voice, osData:{settings:{}}, osVoiceConfig:{},renderOS(){},addEventListener(){},setTimeout(){},clearTimeout(){},
  performance:{now:()=>frameAt}, KaiLatency:{start:()=>({}),write(){}},
  PersonalAgent:{interruptForSpeech(){interrupts.push(voice.busy);voice.busy=false;voice.answer='';voice.transcript='';},
   async ask(text,{onMuseDone}){voice.busy=true;requests.push({text,onMuseDone});}},
 };
 vm.runInNewContext(code,globals);
 const kai=globals.window.KaiGoogleLive;
 await kai.toggle();
 const mic=sockets[0];
 mic.event('ready');
 const frames=(count,level)=>{
  for(let i=0;i<count;i++){
   frameAt+=80;
   worklet.port.onmessage({data:new Int16Array(1280).fill(level).buffer});
  }
 };
 return {kai,mic,sockets,requests,voice,output,interrupts,frames};
}

test('the mic interrupts active Flash-Lite playback and immediately shows the replacement caption',async()=>{
 const {kai,mic,sockets,requests,voice,output,frames}=await simulator();
 frames(4,1600);frames(8,0);
 mic.event('segment',{text:'Old question'});mic.event('end');
 assert.equal(requests.length,1);
 voice.busy=false;
 requests[0].onMuseDone('Old answer');
 const speaker=sockets[1];speaker.onopen();speaker.onmessage({data:new ArrayBuffer(480)});
 assert.equal(kai.playing(),true);
 frames(2,1600);
 assert.equal(kai.recording(),true);
 assert.equal(kai.playing(),false);
 assert.equal(output[0].stopped,true);
 assert.equal(speaker.closed,true);
 mic.event('preview',{text:'New question'});
 assert.equal(voice.transcript,'New question');
 assert.equal(mic.sent.filter(item=>item==='start').length,2);
});

test('speech during final transcription is buffered and the superseded result stays out of Muse',async()=>{
 const {mic,requests,voice,frames}=await simulator();
 frames(4,1600);frames(8,0);
 frames(4,1600);
 assert.equal(mic.sent.filter(item=>item==='start').length,1);
 mic.event('segment',{text:'Obsolete'});mic.event('end');
 assert.equal(requests.length,0);
 assert.equal(voice.transcript,'');
 assert.equal(mic.sent.filter(item=>item==='start').length,2);
 assert.ok(mic.sent.at(-1) instanceof ArrayBuffer);
 frames(8,0);
 mic.event('segment',{text:'Keep this'});mic.event('end');
 assert.equal(requests[0].text,'Keep this');
});
