/* Video service: one selected upstream per explicit read; local interactions never impersonate account writes. */
(function(){const ids={youtube:'C_APIFY_YOUTUBE_SEARCH',bilibili:'C_APIFY_BILIBILI_SEARCH'},names={youtube:'YouTube',bilibili:'Bilibili'};
const channel=s=>s.videoChannel||'youtube';
function data(d,s){const q=s.videoQuery||d.videoConfig?.query||'AR glasses',cached=s.videoFeeds?.[channel(s)];return (cached?.query===q?cached:null)||Object.values(s.results||{}).map(r=>r.value?.data||r.value).find(v=>v?.type==='content-feed'&&v.platform===channel(s)&&v.query===q)}
function library(d){const l=d.videoState??={};l.saved??=[];l.following??=[];l.items??={};l.liked??=[];l.hidden??=[];l.history??={};return l}
const key=p=>p.sourcePlatform+':'+p.id;
function embed(p){try{const u=new URL(p.url);let id;if(['www.youtube.com','youtube.com','m.youtube.com'].includes(u.hostname))id=u.searchParams.get('v')||u.pathname.split('/').filter(Boolean).at(-1);if(u.hostname==='youtu.be')id=u.pathname.slice(1);if(p.sourcePlatform==='youtube'&&/^[\w-]{11}$/.test(id||''))return 'https://www.youtube-nocookie.com/embed/'+id;if(p.sourcePlatform==='bilibili'&&['www.bilibili.com','bilibili.com','m.bilibili.com'].includes(u.hostname)){const b=u.pathname.match(/BV[A-Za-z0-9]+/);if(b)return 'https://player.bilibili.com/player.html?bvid='+encodeURIComponent(b[0])+'&autoplay=0'}}catch{}return ''}
function allVideos(d,s){const l=library(d);return [...(data(d,s)?.items||[]),...Object.values(l.items),...Object.values(l.history),...(window.GlassTubeCatalog||[])]}
function playlist(d,s){if(s.videoTab==='search'||!s.videoQueue)return data(d,s)?.items||[];const all=allVideos(d,s);return s.videoQueue.map(id=>all.find(p=>key(p)===id)).filter(Boolean)}
function chooseVideo(s,arg){
 if(s.route!=='video-detail')s.videoOrigin=s.route;
 s.videoAutoPlay=null;
 s.videoPost=arg;
 ServiceRuntime.navigate(s,'video-detail');
}
function render(d,s){const c=channel(s),feed=data(d,s),store=library(d),items=feed?.items||[],saved=Object.values(store.items).filter(p=>store.saved.includes(key(p))),isSaved=s.route==='saved',list=isSaved?saved:items,post=allVideos(d,s).find(p=>key(p)===s.videoPost),detail=s.route==='video-detail'&&post;
const b=(text,a,arg='',extra='')=>`<button data-action="${a}" data-arg="${esc(arg)}" ${extra}>${esc(text)}</button>`;
if(typeof osPage!=='undefined'&&c==='youtube'&&d.videoConfig?.youtubeProvider==='official'){
 const id=detail&&/^[A-Za-z0-9_-]{11}$/.test(post.id)?'?video='+post.id:'';
 return '<div class="lego-source-host"><iframe data-glass-source title="GlassTube" allow="autoplay; encrypted-media; fullscreen" src="/glasstube/'+id+'"></iframe></div>';
}
if(detail&&post.sourcePlatform==='youtube'&&/^[a-zA-Z0-9_-]{11}$/.test(post.id)&&embed(post)&&window.LegoYouTubePlayer){
 const queue=playlist(d,s), index=queue.findIndex(x=>key(x)===s.videoPost);
 const hasNext=index>=0&&(index<queue.length-1||(s.videoTab==='search'&&d.videoConfig?.youtubeProvider==='official'&&!!feed?.nextPageToken));
 const details=`<details class="lego-yt-details"><summary>视频信息</summary><p>${esc(post.excerpt||'暂无简介')}</p>${d.videoConfig?.youtubeProvider==='official'?'<div data-yt-comments></div>':''}<div class="video-detail-actions">${b(store.saved.includes(key(post))?'取消本地收藏':'本地收藏','video-save',key(post))}${b(store.following.includes(post.author)?'取消本地关注':'本地关注','video-follow',post.author)}</div></details>`;
 return window.LegoYouTubePlayer.render(post,hasNext,details,store,queue.slice(index+1,index+9));
}
if(!detail&&c==='youtube'&&window.LegoYouTubePlayer)return window.LegoYouTubePlayer.renderList(list,s.videoQuery||d.videoConfig?.query||'',isSaved?'library':s.videoTab||'home',!!(s.refreshing||s.status==='running'),store,s.route==='video-topic-detail'?s.videoTopic:'',!!(feed?.nextPageToken&&d.videoConfig?.youtubeProvider==='official'));
const title=names[c]||'视频',query=s.videoQuery||d.videoConfig?.query||'AR glasses';
let html=`<section class="video-app" aria-busy="${!!(s.refreshing||s.status==='running')}"><header class="video-app-head"><div><h1>${esc(title)}</h1><p>${detail?'视频详情':isSaved?'本地收藏 · '+saved.length:esc(query)}</p></div><div class="video-head-actions">${b('搜索','video-search-open','','aria-label="搜索视频"')}${b('⋯','video-menu','','aria-label="视频更多选项"')}</div></header>`;
if(detail){const player=embed(post),youtube=post.sourcePlatform==='youtube',url=player?new URL(player):null;if(youtube&&url){url.searchParams.set('enablejsapi','1');const origin=globalThis.location?.origin||'http://127.0.0.1:8765';url.searchParams.set('origin',origin);url.searchParams.set('widget_referrer',origin+'/');if(s.videoAutoPlay===post.id){url.searchParams.set('autoplay','1');url.searchParams.set('mute','1')}}html+=`<section class="video-player">${url?`<iframe title="${esc(names[post.sourcePlatform])} 官方播放器" src="${esc(url.href)}" referrerpolicy="strict-origin-when-cross-origin" allow="autoplay; fullscreen; encrypted-media; picture-in-picture" allowfullscreen style="width:100%;height:310px;border:0"></iframe>${post.sourcePlatform==='youtube'?b('播放','video-play','','data-focus-default aria-label="播放视频"')+b('暂停','video-pause','','aria-label="暂停视频"'):''}${b('全屏','video-fullscreen','','aria-label="全屏播放"')}`:'<p>当前视频仅支持在原平台播放。</p>'}</section><h2 class="video-detail-title">${esc(post.title)}</h2><p class="video-author">${esc(post.author||'作者未提供')}</p><div class="video-detail-actions">${b(store.saved.includes(key(post))?'取消本地收藏':'本地收藏','video-save',key(post))}${b(store.following.includes(post.author)?'取消本地关注':'本地关注','video-follow',post.author)}</div><p class="sv-post-excerpt">${esc(post.excerpt||'暂无简介')}</p><a class="video-source-link" href="${safeUrl(post.url)}" target="_blank" rel="noopener">${youtube?'在 YouTube 打开 ↗':'在原平台观看 ↗'}</a><h3>同一搜索的其他视频</h3>${items.filter(p=>key(p)!==s.videoPost).slice(0,4).map(p=>b(p.title,'video-detail',key(p),'class="video-related"')).join('')}`}
else html+=`<div class="video-feed">${list.map((p,index)=>`<article class="video-card"><button class="video-tile" data-action="video-detail" data-arg="${esc(key(p))}" ${index===0?'data-focus-default':''} aria-label="${esc(p.title)}">${p.media?.images?.[0]?`<img src="${safeUrl(p.media.images[0])}" alt="" class="video-thumbnail" loading="lazy" referrerpolicy="no-referrer">`:'<span class="video-thumbnail video-no-cover" aria-hidden="true">▶</span>'}<strong>${esc(p.title)}</strong><span class="video-author">${esc(p.author||'作者未提供')}</span></button></article>`).join('')||`<div class="video-empty"><p>${s.status==='running'||s.refreshing?'正在查找视频…':isSaved?'还没有本地收藏':'还没有视频结果'}</p>${isSaved?b('查看搜索结果','route','today'):b('读取内容','video-load')}</div>`}</div>${list.length?'<p class="video-end">本次共 '+list.length+' 条'+(isSaved?'收藏':'结果')+'</p>':''}`;
return html+'</section>'}

const handlers=runtimeHandlers;runtimeHandlers=function(d,s){const h=handlers(d,s);if(d.template!=='video')return h;for(const [c,id]of Object.entries(ids)){const original=h[id];h[id]=async(n,input)=>{if(c!==channel(s))return {type:'content-feed',items:[],platform:c,inactive:true};const cfg=await connectorLoad();if(!cfg.config.configured)throw Error('Apify 尚未配置；打开“连接器与授权”填写 Token，当前未启动付费任务');const query=s.videoQuery||d.videoConfig?.query||'AR glasses',params={...connectorCatalog.find(e=>e.id===id).defaults,...JSON.parse(n.config||'{}')};params[c==='youtube'?'searchQueries':'keywords']=[query];const result={...await original({...n,config:JSON.stringify(params)},input),query};s.videoFeeds={...s.videoFeeds,[c]:result};return result}}h.F03=(_,input)=>input.find(v=>v.platform===channel(s)&&!v.inactive)||{type:'content-feed',platform:channel(s),items:[]};return h};
function bMenu(text,action,arg=''){return `<button class="video-menu-item" data-action="${action}" data-arg="${esc(arg)}">${esc(text)}</button>`}
async function act(e,os){const b=e.target.closest('[data-action^="video-"],[data-action^="yt-"]');if(!b){if(e.target.closest('.video-menu-item[data-action=route]'))closeModal();return false;}const id=b.closest('[data-owner]')?.dataset.owner||(os?osActive:current?.id),i=os?osInstance(id):null,d=os?i?.doc:current,s=os?i?.s:runtimeSession();if(d?.template!=='video')return false;const a=b.dataset.action,arg=b.dataset.arg,save=()=>{if(os)osSaveBusiness(i);else{checkpoint();saveCurrent(true)}},draw=()=>os?renderOS():renderRuntime();if(['video-load','video-refresh','video-search','video-topic'].includes(a)&&(s.status==='running'||s.refreshing))return toast('正在读取，请稍后重试'),true;
if(a==='video-tab'||a==='video-collection'){
 if(a==='video-tab'){s.videoTab=arg;s.videoTopic='';s.route='today';s.stack=[];}
 else {if(os)window.LegoGamepad?.focusElement(b,false);s.videoTopic=arg;ServiceRuntime.navigate(s,'video-topic-detail');}
 draw();if(os)window.LegoGamepad?.focusElement(a==='video-collection'?$('.os-display .video-tile'):$('.os-display .glasstube-tabs [aria-pressed=true]'));
 return true;
}
if(a==='video-react'){
 const l=library(d),p=allVideos(d,s).find(p=>key(p)===s.videoPost),list=arg==='like'?l.liked:l.saved;
 if(!p)return true;const id=key(p),index=list.indexOf(id);if(index>=0)list.splice(index,1);else{list.push(id);l.items[id]=p;}save();b.setAttribute('aria-pressed',String(index<0));return true;
}
if(a==='yt-next'){
 if(s.videoAdvancing)return true;
 s.videoAdvancing=true;
 const selected=s.videoPost,feed=data(d,s);
 try{
  let queue=playlist(d,s), index=queue.findIndex(x=>key(x)===selected);
  if(index>=0&&index===queue.length-1&&s.videoTab==='search'&&feed?.nextPageToken&&d.videoConfig?.youtubeProvider==='official'){
   const next=await connectorAPI('youtube/search',{query:feed.query,ranking:feed.ranking||'relevance',maxResults:feed.pageSize||5,pageToken:feed.nextPageToken});
   if(osPage!=='app'||osActive!==id||s.route!=='video-detail'||s.videoPost!==selected)return true;
   const seen=new Set(queue.map(key));
   queue=[...queue,...next.items.filter(v=>!seen.has(key(v)))];
   s.videoFeeds={...s.videoFeeds,youtube:{...next,items:queue}};
  }
  if(index>=0&&queue[index+1]){chooseVideo(s,key(queue[index+1]));draw();window.LegoGamepad?.focusElement($('.lego-yt [data-action=yt-play]'))}
  else {b.disabled=true;window.LegoGamepad?.notify('原列表已看完');window.LegoGamepad?.focusElement($('.lego-yt [data-action=yt-play]'))}
 }catch(error){toast(error.message)}
 finally{s.videoAdvancing=false}
 return true;
}
if(a.startsWith('yt-')){window.LegoYouTubePlayer?.action(b);return true;}
if(a==='video-search-open'){modal('搜索视频',`<form data-video-search><label>搜索内容<input aria-label="视频搜索词" data-focus-default value="${esc(s.videoQuery||d.videoConfig?.query||'')}" placeholder="输入关键词"></label><button type="submit" data-action="video-search">搜索</button></form>`);$('#modal').querySelectorAll('[data-action]').forEach(button=>button.onclick=ev=>{ev.preventDefault();ev.stopPropagation();(os?osClick:runtimeClick)(ev)});if(os)window.LegoGamepad?.refreshFocus(true);return true}
if(a==='video-menu'){const feed=data(d,s);modal('视频选项',`${bMenu('搜索结果','route','today')}${bMenu('本地收藏 '+library(d).saved.length,'route','saved')}${bMenu('刷新内容',channel(s)==='youtube'&&d.videoConfig?.youtubeProvider==='official'?'video-refresh':'video-load')}${(d.videoConfig?.channels||Object.keys(ids)).length>1?Object.keys(ids).map(k=>bMenu(names[k],'video-channel',k)).join(''):''}<details><summary>数据来源与说明</summary><p>${esc(feed?.source||'尚未读取')} ${feed?.at?esc(new Date(feed.at*1000).toLocaleString('zh-CN')):''}</p><p>收藏与关注保存在本地服务内，不修改平台账号。当前为搜索结果，不是个性化推荐。</p></details>`);$('#modal').querySelectorAll('[data-action]').forEach(button=>button.onclick=ev=>{ev.preventDefault();ev.stopPropagation();(os?osClick:runtimeClick)(ev)});if(os)window.LegoGamepad?.refreshFocus(true);return true}
if(a==='video-discover'||a==='video-library'){s.route=a==='video-library'?'saved':'today';s.stack=[];draw();window.LegoGamepad?.focusElement($('.os-display .video-tile')||$('.os-display [data-action='+a+']'));return true;}
const searchValue=a==='video-topic'?arg:a==='video-search'?b.closest('[data-video-search]')?.querySelector('input')?.value.trim():null;
if(b.closest('#modal'))closeModal();
if(a==='video-channel'){s.videoChannel=arg;s.route='today';draw()}if(a==='video-search'||a==='video-topic'){s.videoRanking=a==='video-topic'?'recent_popular':'relevance';s.videoQuery=searchValue||'';s.videoTab='search';s.videoQueue=null;if(!s.videoQuery)return toast('请输入搜索词'),true;d.videoConfig={...d.videoConfig,query:s.videoQuery};s.videoFeeds={...s.videoFeeds,[channel(s)]:null};s.route='today';save();draw();if(channel(s)==='youtube'&&d.videoConfig?.youtubeProvider==='official'){if(os){const query=s.videoQuery;await osRun(id);if(osPage==='app'&&osActive===id&&s.route==='today'&&s.videoQuery===query&&data(d,s)?.items?.length)window.LegoGamepad?.focusElement($('.os-display .video-tile'))}else runSimulation()}else toast('搜索词已保存，请点击“读取当前频道”确认运行')}if((a==='video-load'||a==='video-refresh'||a==='video-search')&&s.status==='running')return toast('正在读取，请等待本次完成'),true;if(a==='video-load'){if(!(channel(s)==='youtube'&&d.videoConfig?.youtubeProvider==='official')&&!confirm('这会读取当前频道的真实数据，可能产生 Apify 费用，上限 0.05 美元。是否继续？'))return true;os?osRun(id):runSimulation()}if(a==='video-refresh'){s.videoForceRefresh=true;os?osRun(id):runSimulation()}if(a==='video-detail'){if(os)window.LegoGamepad?.focusElement(b,false);if(s.route!=='video-detail')s.videoQueue=[...(b.closest('[data-glass-group]')?.querySelectorAll('[data-action=video-detail]')||[])].map(el=>el.dataset.arg);chooseVideo(s,arg);draw();if(os)window.LegoGamepad?.focusElement($('.lego-yt [data-action=yt-play]'))}if(a==='video-save'){const store=library(d),p=allVideos(d,s).find(p=>key(p)===arg);if(store.saved.includes(arg)){store.saved=store.saved.filter(x=>x!==arg)}else if(p){store.saved.push(arg);store.items[arg]=p}save();draw()}if(a==='video-follow'){const store=library(d);if(!arg)return toast('数据源未提供作者，无法关注'),true;store.following=store.following.includes(arg)?store.following.filter(x=>x!==arg):[...store.following,arg];save();draw()}if(a==='video-play'||a==='video-pause'){const frame=b.parentElement.querySelector('iframe');if(frame){const origin=new URL(frame.src).origin;frame.contentWindow.postMessage(JSON.stringify({event:'command',func:a==='video-play'?'playVideo':'pauseVideo',args:[]}),origin)}}if(a==='video-fullscreen'){const frame=b.parentElement.querySelector('iframe');if(!frame)return true;const marker=document.createComment('video-player'),layer=document.createElement('div'),close=document.createElement('button');frame.before(marker);layer.className='video-fullscreen-layer';layer.setAttribute('role','dialog');layer.setAttribute('aria-label','沉浸视频播放');layer.style.cssText='position:fixed;inset:0;z-index:99999;background:#000;display:flex;flex-direction:column;padding:16px';close.textContent='退出全屏播放';close.style.cssText='align-self:flex-end;margin-bottom:12px';const restore=()=>{marker.replaceWith(frame);frame.style.cssText='width:100%;height:310px;border:0;background:#000';layer.remove();document.removeEventListener('keydown',escape)};const escape=e=>{if(e.key==='Escape')restore()};close.onclick=restore;layer.append(close,frame);frame.style.cssText='width:100%;flex:1;min-height:0;border:0;background:#000';document.body.append(layer);document.addEventListener('keydown',escape);close.focus()}return true}
if(typeof osClick==='function'){const old=osClick;osClick=async e=>{if(!await act(e,true))return old(e)};const business=osSaveBusiness;osSaveBusiness=function(i){business(i);osData.userdata[i.release.sourceId].videoState=i.doc.videoState;persistOS()};const instance=osInstance;osInstance=function(id){const i=instance(id);if(i&&!i.s.videoRestored){i.s.videoRestored=true;if(osData.userdata[id]?.videoState)i.doc.videoState=structuredClone(osData.userdata[id].videoState)}return i};}
else {const inspect=renderRuntimeInspector;renderRuntimeInspector=function(){inspect();if(current?.template==='video')$('#rightpanel')?.insertAdjacentHTML('afterbegin','<section class="step"><h3>视频连接器与授权</h3><p>支持切换频道和编辑搜索词；YouTube 官方数据使用 Google 配额，Apify 需单独授权。</p><button onclick="openConnectorCenter()">打开 Apify 连接器</button></section>')};const click=runtimeClick;runtimeClick=async e=>{if(!await act(e,false))return click(e)};const home=renderHome;renderHome=function(){home();$('#body .content')?.insertAdjacentHTML('afterbegin','<div class="workspace-banner"><b>视频双频道</b><a href="/os.html?service=bilibili">打开 Bilibili 模拟器</a><button onclick="createVideoHub()">创建 YouTube / Bilibili 服务</button><button onclick="openConnectorCenter()">连接器与授权</button></div>')};const settings=renderSettings;renderSettings=function(){settings();$('#body .connections')?.insertAdjacentHTML('afterbegin','<div class="workspace-banner"><b>外部数据源</b><button onclick="openConnectorCenter()">连接器与授权（视频 / Apify）</button></div>')};const publish=publishService;publishService=async function(){if(current?.template!=='video')return publish();const s=runtimeSession();if(!(current.videoConfig?.channels||Object.keys(ids)).every(k=>s.videoFeeds?.[k]?.items?.length))return modal('尚未达到发布条件','<p>请完成此服务各频道的真实读取并检查播放。未授权、空结果或仅保存草稿不能当作已验收。</p>');if(await saveCurrent(true)===false)return;const r=await api('publish',{id:current.id,expected:current._revision,mode:'service'});modal('已发布',`<p>版本 ${r.release.version}</p><a href="/os.html?launch=${esc(current.id)}">在 OS 打开</a>`)}}
window.createVideoHub=async function(){await connectorLoad();const official=(await connectorAPI('youtube/config')).configured;const specs=[official?'C_YOUTUBE_SEARCH':ids.youtube,ids.bilibili,'F03','O07','O08','O09'],nodes=specs.map((id,i)=>{const a=atoms().find(a=>a.id===id);if(!a)throw Error('缺少原子能力 '+id);return {id:uid(),atomId:id,snapshot:structuredClone(a),x:80+(i%3)*280,y:80+Math.floor(i/3)*180,mode:'required',config:''}}),edges=[{from:nodes[0].id,to:nodes[2].id},{from:nodes[1].id,to:nodes[2].id},...nodes.slice(3).map(n=>({from:nodes[2].id,to:n.id}))].map(e=>({...e,mapping:''}));const d=await put({id:uid(),name:'YouTube / Bilibili 视频中心',description:'双频道按需读取，官方嵌入播放，本地收藏与关注；账号写入、评论与个性化推荐未接入',template:'video',kind:'service',videoConfig:{query:'AR glasses',youtubeProvider:official?'official':'apify'},runtimeConfig:{maxChargeUsd:.05},nodes,edges,elements:[],messages:[],presentation:{widgets:[{id:'videos',kind:'feed',size:'medium'}]}},'service');openService(d.id);view='runtime';renderEditor();toast('双频道草稿已创建；尚未读取、收费或发布')};if(typeof document!=='undefined')document.addEventListener('submit',e=>{const form=e.target.closest('form[data-video-search]');if(form){e.preventDefault();form.querySelector('[data-action=video-search]')?.click()}},true);
async function playFromAssistant(serviceId,feed,videoId){
 const i=osInstance(serviceId), video=feed.items.find(item=>item.id===videoId);
 if(!i||!video||!i.doc.nodes?.some(node=>node.atomId==='C_YOUTUBE_SEARCH'))throw Error('这条视频已不可用，请重新搜索');
 i.s.status='ready';
 i.s.updatedAt=feed.at*1000;
 i.s.lastRefreshError='';
 function selectTarget(){
  i.s.videoChannel='youtube';
  i.s.videoTab='search';
  i.s.videoQueue=null;
  i.s.videoQuery=feed.query;
  i.s.videoRanking=feed.ranking;
  i.s.videoFeeds={...i.s.videoFeeds,youtube:feed};
  i.s.route='today';
  chooseVideo(i.s,key(video));
  i.s.videoAutoPlay=video.id;
 }
 selectTarget();
 // A direct launch already has a target. Mount once, without a stale list snapshot.
 i.explicitVideoTarget=video.id;
 try{await osLaunch(serviceId);}finally{delete i.explicitVideoTarget;}
 if(i.s.videoQuery!==feed.query||i.s.videoPost!==key(video)||i.s.route!=='video-detail'){
  selectTarget();
  renderOS();
 }
 window.LegoGamepad?.focusElement?.($('.lego-yt [data-action=yt-play]'));
}
function markWatched(id, position){
 if(typeof osInstance!=='function'||!osActive)return;const i=osInstance(osActive);if(!i||i.s.videoPost!=='youtube:'+id)return;
 const p=allVideos(i.doc,i.s).find(item=>key(item)===i.s.videoPost);if(!p)return;const l=library(i.doc),k=key(p);if(position!==undefined){if(!l.history[k])return;l.history[k].position=position;osSaveBusiness(i);return;}const old=l.history[k];delete l.history[k];l.history[k]={...p,position:old?.position||0};
 const entries=Object.keys(l.history);while(entries.length>60)delete l.history[entries.shift()];osSaveBusiness(i);
}
if(typeof osPage!=='undefined')window.LegoGlassSource={
 item(id){const i=osInstance(osActive);return i&&allVideos(i.doc,i.s).find(p=>p.id===id);},
 async search(query){return connectorAPI('youtube/search',{query,ranking:'relevance',maxResults:12});},
 key(key){if(document.querySelector('.lego-voice-panel,.os-overlay,#modal[open]'))return false;return !!document.querySelector('[data-glass-source]')?.contentWindow?.LegoSourceControls?.key(key);},
 leave(key){if(key==='Home')window.LegoGamepad?.home();else window.LegoGamepad?.back();}
};
window.VideoHub={render,embed,key,data,playFromAssistant,markWatched};
})();
