import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {runtime} from './runtime.mjs';

test('official YouTube app targets a published, same-origin GlassTube surface', async t => {
  const r=runtime();t.after(r.close);
  const get=path=>r.call(path,{user:null});
  const script=await get('/video-hub.js');
  assert.equal(script.status,200);
  const post={sourcePlatform:'youtube',id:'jNQXAC9IVRw',url:'https://www.youtube.com/watch?v=jNQXAC9IVRw'};
  const ctx={window:{event:null},osPage:true,osClick(){},osSaveBusiness(){},osInstance(){},runtimeHandlers:()=>({}),document:{addEventListener(){}},esc:String};
  vm.runInNewContext(await script.text(),ctx);
  const doc={template:'video',videoConfig:{youtubeProvider:'official'}};
  const session={videoFeeds:{youtube:{query:'AR glasses',items:[post]}},route:'video-detail',videoPost:'youtube:'+post.id};
  const iframe=ctx.window.VideoHub.render(doc,session);
  const [,src]=iframe.match(/src="([^"]+)"/);
  assert.equal(src,'/glasstube/?video='+post.id);
  for(const path of [src,'/glasstube/']){
    const response=await get(path);
    assert.equal(response.status,200,path);
    assert.match(response.headers.get('Content-Type'),/^text\/html/);
    assert.equal(response.headers.get('Referrer-Policy'),'strict-origin-when-cross-origin');
    const body=await response.text();
    assert.match(body,/LegoSourceControls/);
    assert.match(body,/youtube\.com\/iframe_api/);
    assert.match(body,/frame\.referrerPolicy\s*=\s*'strict-origin-when-cross-origin'/);
  }
  for(const path of ['/glasstube/index.html','/index.html','/workbench','/architecture/index.html']){
    assert.equal((await get(path)).status,404,path);
  }
  const rejected=await r.call('/glasstube/',{user:null,method:'POST',body:{}});
  assert.equal(rejected.status,404);
});
