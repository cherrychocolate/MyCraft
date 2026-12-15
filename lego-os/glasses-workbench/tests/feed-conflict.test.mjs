import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import {randomUUID} from 'node:crypto';

test('stale video stops writing after conflict even while updates queue',async()=>{
 let reads=0,writes=0;
 const ctx={window:{},crypto:{randomUUID},document:{addEventListener(){}},
  osPage:'app',osData:{},osClick(){},osContent(){},setInterval(){},clearTimeout(){},queueMicrotask,
  async api(path,body){
   if(body.operation){writes++;throw Error('会话已更新，请重新读取')}
   return {revision:++reads,state:{current:'one',offset:55},items:[{id:'one',video:'abc'}]};
  }};
 vm.runInNewContext(fs.readFileSync(new URL('../static/os-feed.js',import.meta.url),'utf8'),ctx);
 const tick=()=>new Promise(resolve=>setImmediate(resolve));
 await tick();
 for(const offset of [10,11,12])ctx.window.LegoFeed.progress('abc',offset,'playing');
 await tick();
 ctx.window.LegoFeed.progress('abc',20,'playing');
 await tick();
 assert.equal(writes,1);assert.equal(reads,2);
});

test('short playback checkpoints the first second and retains it during buffering',async()=>{
 const state={current:'one',offset:0,media:{phase:'playing'}},writes=[];
 const ctx={window:{},crypto:{randomUUID},document:{addEventListener(){}},
  osPage:'app',osData:{},osClick(){},osContent(){},setInterval(){},clearTimeout(){},queueMicrotask,
  async api(path,body){
   if(body.operation){
    writes.push([body.args.phase,body.args.offset]);
    state.offset=body.args.offset;state.media={phase:body.args.phase};
   }
   return {revision:writes.length+1,state,items:[{id:'one',video:'abc'}]};
  }};
 vm.runInNewContext(fs.readFileSync(new URL('../static/os-feed.js',import.meta.url),'utf8'),ctx);
 const tick=()=>new Promise(resolve=>setImmediate(resolve));
 await tick();
 ctx.window.LegoFeed.progress('abc',1.2,'playing');await tick();
 ctx.window.LegoFeed.progress('abc',2,'playing');await tick();
 ctx.window.LegoFeed.progress('abc',0,'buffering');await tick();
 assert.deepEqual(writes,[['playing',1],['buffering',1]]);
});
