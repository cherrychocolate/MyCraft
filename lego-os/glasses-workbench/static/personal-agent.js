/* Shared agent services. The same device runtime drives apps and conversation surfaces. */
(function(){
 const call=(path,p)=>ModelCenter.call(path,p),baseAPI=api;
 api=async function(path,p){if(path==='voice-config')return call('voice/config',p);if(path==='speech-asr'||path==='speech-tts'){const r=await call('voice/'+path.slice(7),p);for(const field of ['url','urls'])if(r[field])r[field]=Array.isArray(r[field])?r[field].map(u=>u.startsWith('/api/models/')?ModelCenter.assetURL(u):u):r[field].startsWith('/api/models/')?ModelCenter.assetURL(r[field]):r[field];return r;}return baseAPI(path,p)};
 configureVoice=async function(){modal('个人助手 · 模型与语音','<p>正在读取已保存的连接…</p>');try{const [cfg,models]=await Promise.all([call('voice/config'),ModelCenter.load()]);if(!$('#modal').open)return;const usable=models.profiles.filter(p=>p.enabled&&!/image/.test(p.model));modal('个人助手 · 模型与语音',`<p>对话、语音识别、播报分别验证。语音可以引用已保存的百炼凭据，留空不会删除 Key。</p><form id="agent-config"><label>对话与技能决策<select name="chatProfile">${usable.map(p=>`<option value="${esc(p.id)}" ${models.routing.chat===p.id?'selected':''}>${esc(p.name)} · ${esc(p.model)}</option>`).join('')}</select></label><label>语音凭据<select name="speechProfileId"><option value="">使用原语音会话凭据</option>${cfg.profiles.map(p=>`<option value="${esc(p.id)}" ${cfg.speechProfileId===p.id?'selected':''}>${esc(p.name)} · ${p.credentialConfigured?'已记住凭据':'缺少凭据'}</option>`).join('')}</select></label><p class="agent-key-status">${cfg.speechKeyConfigured?'语音凭据已配置':'语音凭据待选择'} · 不向页面返回完整 Key</p><label>区域<select name="region"><option value="cn" ${cfg.region==='cn'?'selected':''}>中国内地</option><option value="intl" ${cfg.region==='intl'?'selected':''}>国际</option></select></label><label>Workspace ID<input name="workspaceId" value="${esc(cfg.workspaceId||'')}"></label><label>识别模型<input name="asrModel" value="${esc(cfg.asrModel||'qwen3-asr-flash')}" required></label><label>播报模型<input name="ttsModel" value="${esc(cfg.ttsModel||'qwen3-tts-flash')}" required></label><label>音色<input name="voice" value="${esc(cfg.voice||'Cherry')}" required></label><label><input name="autoSpeak" type="checkbox" ${cfg.autoSpeak?'checked':''}>自动播报回答</label><button type="button" id="agent-preset">使用 Qwen 兼容语音参数</button><button type="submit" class="primary">保存助手配置</button><button type="button" id="agent-test-chat">测试对话与技能结构</button><button type="button" id="agent-test-speech">测试播报 → 识别闭环</button><div id="agent-config-result" role="status"></div></form><a href="/?models=1" target="_blank">管理模型与密钥</a>`);
 let revision=cfg.revision;const form=$('#agent-config'),out=$('#agent-config-result');const save=async()=>{const p=Object.fromEntries(new FormData(form));p.autoSpeak=form.elements.autoSpeak.checked;await call('bind',{role:'chat',profileId:p.chatProfile});const next=await call('voice/config',{...p,expected:revision});revision=next.revision;if(typeof osVoiceConfig!=='undefined')osVoiceConfig=next;return next};
 form.onsubmit=async e=>{e.preventDefault();try{await save();out.textContent='配置已记住。请分别测试对话和语音；保存不等于调用成功。'}catch(e){out.textContent=e.message}};
 $('#agent-preset').onclick=()=>{form.elements.asrModel.value='qwen3-asr-flash';form.elements.ttsModel.value='qwen3-tts-flash';form.elements.voice.value='Cherry';out.textContent='已填入 Qwen-ASR / Qwen-TTS HTTP 协议参数，尚未保存。'};
 async function test(kind,fn){form.querySelectorAll('button').forEach(b=>b.disabled=true);out.textContent='正在真实测试 '+kind+'…';try{await save();await fn()}catch(e){out.textContent='未通过：'+e.message}finally{form.querySelectorAll('button').forEach(b=>b.disabled=false)}}
 $('#agent-test-chat').onclick=()=>test('对话',async()=>{const r=await call('agent/turn',{text:'连接诊断，请只回答连接成功，不执行工具。'});out.textContent=`真实对话成功 · ${r.provider} / ${r.model}：${r.answer} · 工具结构已校验`});
 $('#agent-test-speech').onclick=()=>test('语音闭环',async()=>{out.textContent='1/3 正在合成真实测试音频…';const t=await api('speech-tts',{text:'你好，乐高系统，语音连接测试成功。'});const response=await fetch(t.url);if(!response.ok)throw Error('合成音频读取失败');const blob=await response.blob();out.textContent='2/3 音频已生成，正在送入真实识别…';const audio=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).replace(/^data:[^;]*;/,'data:audio/wav;'));r.onerror=reject;r.readAsDataURL(blob)});const a=await api('speech-asr',{audio});out.innerHTML=`<p>3/3 真实 TTS → ASR 成功</p><p>${esc(t.model)} → ${esc(a.model)}</p><p>实际识别：${esc(a.text)}</p><audio controls src="${esc(t.url)}"></audio><small>使用合成的诊断语句，不代表麦克风录音已验收。</small>`});
 }catch(e){modal('助手连接不可用',`<p>${esc(e.message)}</p>`)}};
 if(typeof osAskModel!=='function')return;
 const localDate=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 let turnQuery='';
 const guest=window.LegoSite?.guest;
 const sessionStore=guest?sessionStorage:localStorage;
 const sessionKey=guest?'lego-agent-guest:'+guest:'lego-agent-session';
 let sessionId=sessionStore.getItem(sessionKey)||'',token=0,shown=null,trace=[],catalog=[],controller=null,notice='';
 let latencyTrace;
 const replySurfaces=new Map();
 function showSurface(surface){
  shown=surface;
  const key=surface.board?'board':surface.page||surface.id;
  replySurfaces.set(key,surface);
 }
 function clearSurfaces(){shown=null;replySurfaces.clear()}
 function interruptForSpeech(){
  token++;
  controller?.abort();
  controller=null;
  osAudioPlayer?.pause();
  window.KaiLatency?.write(latencyTrace,'新语音已打断上一轮','',{end:true});
  clearSurfaces();
  LegoHomeUI.resetTurn();
  trace=[];notice='';
  Object.assign(osVoiceState,{answer:'',transcript:'',error:'',speechError:'',audio:null,
   audioParts:[],busy:false,synthesizing:false,stage:'正在聆听 · Google Live'});
 }
 const runtime=()=>({page:osPage,localDate:localDate(),display:typeof osDisplaySize==='function'?osDisplaySize():undefined,
  handoffTrip:shown?.page==='travel'?window.LegoHandoffs.trip():undefined,
  services:osInstalled().map(({id,release})=>({id,releaseId:release.id,name:release.name,status:osInstance(id)?.s.status})),
  activeService:(()=>{const id=shown?.id||osActive,i=id?osInstance(id):null;return i?{id,releaseId:i.release.id,name:i.doc.name,...facts(i)}:null})(),
  visibleUI:$('.kai-reply .agent-card')?.innerText?.slice(0,5000)||'',results:trace.slice(-4).map(x=>({tool:x.type,status:x.status,error:x.error})),
  browser:window.LegoBrowser?{url:LegoBrowser.current(),bookmarks:LegoBrowser.bookmarks}:undefined,
  surface:shown?{id:shown.id,page:shown.page,surface:shown.surface,videoQuery:shown.video?.query}:null});
 function facts(i){if(!i)return null;const output=Object.values(i.s.results||{}).filter(r=>r.ok).map(r=>r.value?.data||r.value);let data=output.find(v=>['calendar','weather','reddit','content-feed'].includes(v?.type))||null;if(data&&['reddit','content-feed'].includes(data.type))data={...data,items:(data.items||[]).slice(0,8).map(x=>({id:x.id,title:x.title,excerpt:String(x.excerpt||'').slice(0,300)}))};return {updatedAt:i.s.updatedAt||null,cached:!!i.s.fromCache,refreshError:i.s.lastRefreshError||'',route:i.s.route,status:i.s.status,error:i.s.error||'',data,tasks:i.doc.timetable?.tasks?.slice(0,12)||[]}}
 function friendlyError(e){return /handshake|urlopen|_ssl/.test(String(e))?'上游连接超时，未获取到真实数据':String(e)}
 function videoList(feed,serviceId){
  const bilibili=feed.platform==='bilibili';
  const title=bilibili?'B 站视频':feed.podcasts?'YouTube 相关播客':feed.ranking==='recent_popular'?'近 7 天热门':'YouTube 视频';
  return `<section class="agent-video-list" aria-label="${title}"><header>${bilibili?GlassGraphics.icon('play',34):'<img src="/app-icons/youtube.png" alt="" width="34" height="34">'}<strong>${title}</strong></header>
   ${feed.items.map(item=>`<button data-agent-video="${esc(item.id)}" data-agent-video-service="${esc(serviceId)}" aria-label="${item.reference?'打开原站':'开始观看'} ${esc(item.title)}">
    ${item.media?.images?.[0]?`<img src="${safeUrl(item.media.images[0])}" alt="" loading="lazy">`:GlassGraphics.icon('play',38)}
    <span><strong>${esc(item.title)}</strong><small>${esc(item.author)}</small></span></button>`).join('')||'<p>这次没有匹配的视频。</p>'}</section>`;
 }
 async function watchVideo(videoId,serviceId){
  const surface=serviceId?replySurfaces.get(serviceId):[...replySurfaces.values()].find(item=>item.video);
  if(!surface?.video)return;
  const {id,video}=surface;
  const reference=video.items.find(item=>item.id===videoId&&item.reference);
  if(video.platform==='bilibili'&&reference&&/^BV[A-Za-z0-9]{10}$/.test(videoId)){
   window.open('https://www.bilibili.com/video/'+videoId,'_blank','noopener,noreferrer');
   return;
  }
  try{
   LegoHomeUI.closeVoice(false);
   if(video.platform==='bilibili')window.LegoGlassTubeBili.play(videoId);
   else await VideoHub.playFromAssistant(id,video,videoId);
  }catch(e){notice=e.message;LegoHomeUI.showVoice();}
 }
 function renderSurface(surface){
  if(surface.links)return `<section class="agent-card" aria-label="相关链接"><header><strong>相关链接</strong></header>
   <ul class="agent-reference-list">${surface.links.map(({url,title})=>`<li><a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(title)}<small>${esc(new URL(url).hostname)}</small></a></li>`).join('')}</ul></section>`;
  if(surface.video)return videoList(surface.video,surface.id);
  if(surface.board){
   const cards=osInstalled().map(({id})=>osInstance(id))
    .filter(i=>i&&i.release.mode!=='prototype'&&ServiceRuntime.surfaces(i.doc).widget)
    .map(i=>LegoReplyCards.service(i,{},'',localDate())).filter(Boolean);
   return cards.join('')||'<p class="agent-notice">暂无可读取的看板。</p>';
  }
  if(surface.page){
   const entry=window.LegoHandoffs?.entry(surface.page);
   if(!entry)return '';
   return `<section class="agent-handoff">${window.LegoHandoffs.render(entry,true)}</section>`;
  }
  const instance=osInstance(surface.id);
  const cardInstance=surface.weather&&instance ? {...instance,s:{...instance.s,weather:surface.weather,lastRefreshError:''}} : instance;
  return cardInstance ? LegoReplyCards.service(cardInstance,surface,turnQuery,localDate()) : '';
 }
 function fragment(){if(translationOffer)return '<button data-kai-translate>确认并打开</button>';return `${notice?'<p class="agent-notice" role="status">'+esc(notice)+'</p>':''}<div class="agent-tools">${trace.filter(t=>!['succeeded','cancelled'].includes(t.status)).slice(-4).map(t=>`<small class="agent-tool-${t.status}">${esc(({run_service:'读取服务',present_service:'展示界面',service_action:'切换视图',open_service:'打开应用',navigate:'系统导航',present_entry:'准备操作',search_videos:'搜索视频'})[t.type]||t.type)} · ${esc(t.status==='running'?'执行中':t.status==='succeeded'?'已完成':t.status==='blocked'?'需要确认':t.status==='cancelled'?'已取消':'未成功')}${t.error?' · '+esc(friendlyError(t.error)):''}</small>`).join('')}</div>${[...replySurfaces.values()].map(renderSurface).join('')} `}
 function controls(){return `${osVoiceState.audio?'<button data-agent="play" type="button">播放回答</button>':''}<div class="agent-session-controls">${guest?'':'<button data-agent="sessions">会话与技能</button>'}<button data-agent="new">新对话</button>${osVoiceState.busy||osVoiceState.synthesizing?'<button data-agent="cancel">取消任务</button>':''}</div>`}
 async function syncRegistry(){await osSaving;const fresh=await api('os');osData=fresh.state;osRevision=fresh.revision;osReleases=fresh.releases}
 async function presentSchedule(instance,action,runToken){
  const {doc,s}=instance;
  const today=localDate();
  const range=action.range||LegoReplyCards.calendarRange(action,action.museQuery||turnQuery,today);
  const clock=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date());
  const options={id:action.serviceId,range,clock};
  try{
   let data;
   if(range.view==='tasks'){
    if(!doc.timetable)throw Error('当前课表没有待办数据');
    data={type:'tasks',items:(doc.timetable.tasks||[]).filter(task=>!task.done)};
   }else if(s.calendarMode==='live'||doc.runtimeConfig?.calendarMode==='live'){
    if(!DeviceNavigation.online(osData.settings))throw Error('设备当前离线');
    data=await readLiveCalendar(doc,range.start,range.end);
   }else{
    if(!doc.timetable)throw Error('当前课表没有可读取的数据');
    const dates=Array.from({length:range.days},(_,index)=>TimetableEngine.add(range.start,index));
    data={type:'calendar',source:'本地课表',items:dates.flatMap(date=>TimetableEngine.occurrences(doc.timetable,date))};
   }
   if(runToken!==token)return {status:'cancelled',error:'任务已取消'};
   if(range.view!=='tasks'){
    options.calendar=data.items.filter(event=>event.date>=range.start&&event.date<=range.end);
    if(range.view==='upcoming')options.calendar=options.calendar
     .filter(event=>event.status!=='cancelled'&&(event.date!==today||(event.end||event.start)>=clock))
     .sort((a,b)=>(a.date+a.start).localeCompare(b.date+b.start)).slice(0,1);
    data.items=options.calendar;
   }
   showSurface(options);renderOS();
   return {status:'succeeded',result:{range,data}};
  }catch(error){
   if(runToken!==token)return {status:'cancelled',error:'任务已取消'};
   options.calendarError=friendlyError(error.message);
   showSurface(options);renderOS();
   return {status:'failed',error:options.calendarError};
  }
 }
 async function execute(a,runToken){const i=a.serviceId?osInstance(a.serviceId):null;if(a.serviceId&&(!i||i.release.id!==a.releaseId))throw Error('服务版本已更新，请重新请求');if(a.requiresConfirmation){const agreed=await new Promise(resolve=>{modal('服务调用需要确认',`<p>${esc(i.doc.name)} 使用外部付费连接器，是否执行？</p>`,'<button id="agent-allow">本次执行</button><button id="agent-deny">取消</button>');$('#modal').addEventListener('close',()=>resolve(false),{once:true});$('#agent-allow').onclick=()=>{closeModal();resolve(true)};$('#agent-deny').onclick=()=>{closeModal();resolve(false)};$('#modal .dialoghead button').onclick=()=>{closeModal();resolve(false)}});if(!agreed)return {status:'cancelled',error:'用户取消，未执行'}}if(runToken!==token)return {status:'cancelled',error:'任务已取消'};
 if(a.type==='run_service'){await osRun(a.serviceId);if(i.s.lastRefreshError)throw Error('刷新失败，保留缓存：'+i.s.lastRefreshError);if(i.s.status!=='ready')throw Error(i.s.error||'服务没有就绪');return {status:'succeeded',result:facts(i)}}
 if((a.type==='present_schedule'||a.type==='present_service')&&i.doc.template==='calendar'){
  return presentSchedule(i,a,runToken);
 }
 if(a.type==='present_service'){
  const view=a.view||replySurfaces.get(a.serviceId)?.view;
  const options={id:a.serviceId,surface:a.surface,view,days:a.days,offset:a.offset,hours:a.hours,metrics:a.metrics};
  const card=renderSurface(options);
  if(!card)return {status:'blocked',error:'该服务暂未提供对话卡片数据'};
  showSurface(options);
  renderOS();
  return {status:i.s.error?'failed':'succeeded',result:{surface:a.surface,...facts(i)},error:i.s.error||''};
 }
 if(a.type==='present_board'){
  showSurface({board:true});renderOS();
  return {status:'succeeded',result:{services:osInstalled().map(({id})=>osInstance(id))
   .filter(i=>i&&ServiceRuntime.surfaces(i.doc).widget).map(i=>({name:i.doc.name,status:i.s.status}))}};
 }
 if(a.type==='open_service'){await osLaunch(a.serviceId);return {status:i.s.status==='ready'?'succeeded':'failed',result:facts(i),error:i.s.error}}
 if(a.type==='present_entry'){
  if(!window.LegoHandoffs?.entry(a.page))throw Error('当前设备没有该入口');
  if(a.page==='travel')window.LegoHandoffs.updateTrip(a.fields);
  showSurface({page:a.page});renderOS();
  return {status:'succeeded',result:{page:a.page,entryPresented:true,trip:a.page==='travel'?window.LegoHandoffs.trip():undefined,bookingStatus:'尚未预订'}};
 }
 if(a.type==='search_videos'){
  if(!i?.doc.nodes?.some(n=>n.atomId==='C_YOUTUBE_SEARCH'))throw Error('没有可用的 YouTube 官方服务');
  if(!DeviceNavigation.online(osData.settings))throw Error('设备当前离线');
  const pageSize=8;
  const response=await connectorAPI('youtube/search',{query:a.query,ranking:a.ranking,maxResults:pageSize});
  const video={...response,pageSize:response.pageSize||pageSize};
  if(runToken!==token)return {status:'cancelled',error:'已取消'};
  showSurface({id:a.serviceId,video});renderOS();
  return {status:'succeeded',result:{ranking:video.ranking,count:video.items.length,items:video.items.map(item=>item.title)}};
 }
 if(a.type==='open_browser'){if(!window.LegoBrowser)throw Error('浏览器未安装');return {status:'succeeded',result:LegoBrowser.open(a.url)}}
 if(a.type==='navigate'){osNavigate(a.page,true);return {status:'succeeded',result:{page:osPage}}}
 if(a.type==='service_action'){
  if(osPage==='app'&&osActive===a.serviceId)ServiceRuntime.navigate(i.s,a.value);
  const view=i.doc.template==='calendar'&&['today','week','tasks'].includes(a.value)?a.value:undefined;
  showSurface({id:a.serviceId,surface:'widget',view});renderOS();
  return {status:'succeeded',result:{...facts(i),route:a.value}};
 }throw Error('未实现的设备工具')}
 async function runMuseTool(request, runToken){
  const {service,query,days,start,video_ids}=request;
  const duringTurn=()=>runToken===token;
  if(!duringTurn())throw Error('当前轮已结束');
  const phrase=String(query||'').trim();
  const count=Number.isInteger(days)?Math.min(7,Math.max(1,days)):undefined;
  const date=typeof start==='string'&&/^20[0-9]{2}-[0-9]{2}-[0-9]{2}$/.test(start)&&Number.isFinite(Date.parse(start))?start:undefined;
  const question=turnQuery||osVoiceState.transcript;
  const installed=osInstalled();
  const find=template=>installed.find(item=>item.release.mode!=='prototype'&&item.release.snapshot.template===template);
  if(service==='calendar'){
   const entry=find('calendar');
   if(!entry)throw Error('没有安装课表与日程');
   const inferred=LegoReplyCards.calendarRange({date,days:count},phrase||question,localDate());
   const first=date||inferred.start;
   const requestRange=count&&!['tasks','upcoming'].includes(inferred.view)
    ? {view:count>1?'week':'today',start:first,end:TimetableEngine.add(first,count-1),days:count,label:'课表与日程'}
    : null;
   const receipt=await presentSchedule(osInstance(entry.id),{serviceId:entry.id,date,days:count,museQuery:phrase,range:requestRange},runToken);
   if(receipt.status!=='succeeded')throw Error(receipt.error);
   const {range,data}=receipt.result;
   return {ok:true,card:'calendar',range,count:data.items.length,items:data.items.slice(0,24).map(item=>({
    title:String(item.title||'').slice(0,120), date:item.date, start:item.start, end:item.end, due:item.due
   }))};
  }
  if(!DeviceNavigation.online(osData.settings))throw Error('设备当前离线');
  if(service==='weather'){
   const entry=find('weather');
   if(!entry)throw Error('没有安装天气服务');
   const {runtimeConfig:cfg={}}=osInstance(entry.id).doc;
   let target={lat:cfg.lat??22.54,lon:cfg.lon??114.06,locationName:cfg.locationName||'深圳'};
   if(phrase){
    const match=(await api('cities',{name:phrase})).results?.[0];
    if(!match)throw Error('没有找到这个城市');
    target={lat:match.latitude,lon:match.longitude,locationName:match.name};
   }
   const result=await api('weather',target);
   if(!duringTurn())throw Error('当前轮已结束');
   const weather={...result.result,location:result.location};
   const details=weather.daily||{};
   const dates=details.time||[];
   const offset=date?dates.indexOf(date):/后天/.test(question)?2:/明天/.test(question)?1:0;
   const daily=!!date||count>1||offset>0;
   if(daily&&(offset<0||offset>=dates.length))throw Error('这个日期超出了可查询的预报范围');
   const shownDays=daily?Math.min(dates.length-offset,count||1):1;
   showSurface({id:entry.id,weather,view:daily?'daily':'current',days:shownDays,offset});renderOS();
   return {ok:true,card:'weather',city:target.locationName,
    current:daily?undefined:weather.current,
    days:daily?dates.slice(offset,offset+shownDays).map((date,index)=>{
     const i=offset+index;
     return {date,low:details.temperature_2m_min?.[i],high:details.temperature_2m_max?.[i],rain:details.precipitation_probability_max?.[i],code:details.weather_code?.[i]};
    }):undefined};
  }
  const pattern=service==='bilibili'?/^BV[A-Za-z0-9]{10}$/:/^[A-Za-z0-9_-]{11}$/;
  const ids=typeof video_ids==='string'?[...new Set(video_ids.split(',').map(value=>value.trim()).filter(value=>pattern.test(value)))].slice(0,5):[];
  if(!phrase&&!ids.length)throw Error('请输入视频搜索词或已找到的视频编号');
  if(service==='youtube'){
   const entry=installed.find(item=>item.release.snapshot.nodes?.some(node=>node.atomId==='C_YOUTUBE_SEARCH'));
   if(!entry)throw Error('没有安装 YouTube 视频连接器');
   if(ids.length){
    const video=await connectorAPI('youtube/videos',{ids,query:phrase});
    if(!duringTurn())throw Error('当前轮已结束');
    if(!video.items.length)throw Error('提供的 YouTube 视频无法嵌入播放');
    showSurface({id:entry.id,video});renderOS();
    return {ok:true,card:'youtube',count:video.items.length,items:video.items.map(item=>item.title)};
   }
   const receipt=await execute({type:'search_videos',serviceId:entry.id,releaseId:entry.release.id,query:phrase,ranking:'relevance'},runToken);
   if(receipt.status!=='succeeded')throw Error(receipt.error);
   return {ok:true,card:'youtube',...receipt.result};
  }
  if(service==='bilibili'&&window.LegoGlassTubeBili){
   const response=ids.length
    ? {items:(await Promise.allSettled(ids.map(id=>api('personal-agent/bilibili-video',{id})))).flatMap(row=>row.status==='fulfilled'&&row.value.item?[row.value.item]:[])}
    : await api('personal-agent/bilibili-search',{query:phrase.slice(0,80)});
   if(!duringTurn())throw Error('当前轮已结束');
   const validated=(response.items||[]).filter(item=>/^BV[A-Za-z0-9]{10}$/.test(item.id)).slice(0,8)
    .map(item=>({...item,media:{images:item.cover?[item.cover]:[]}}));
   const references=ids.filter(id=>!validated.some(item=>item.id===id)).map(id=>({
    id,reference:true,title:id,author:'打开 B 站原页 · 本地播放未验证'
   }));
   const items=[...validated,...references];
   showSurface({id:'glasstube-bili',video:{platform:'bilibili',items}});renderOS();
   return {ok:true,card:'bilibili',count:items.length,localPlaybackCount:validated.length,
    items:validated.map(item=>String(item.title||'').slice(0,180)),referenceIds:references.map(item=>item.id)};
  }
  throw Error('没有可用的本地工具');
 }
 async function podcastCard(text, runToken, signal, log){
  if(!/播客|podcasts?\b/i.test(text)||!/搜|找|推荐|列|有(?:什么|哪些|没有)|search|find|recommend/i.test(text)||/bilibili|哔哩|(?:\bB|Ｂ)\s*站|spotify|小宇宙|apple podcasts|顺便|另外|再帮我|also\s+(?:check|find|show)/i.test(text))return;
  const topic=text.replace(/^(?:(?:请|帮我|能不能|能否|给我)\s*)+|(?:找|搜索|推荐)(?:一下|一些|几个|几期|几档)?|最近|最新|关于|相关|有哪些|有什么|的播客|播客|podcasts?\b|[。！？，,.?!]/gi,' ').replace(/\s+/g,' ').trim();
  if(!topic)return;
  const entry=osInstalled().find(item=>item.release.snapshot.nodes?.some(node=>node.atomId==='C_YOUTUBE_SEARCH'));
  if(!entry||!DeviceNavigation.online(osData.settings))return;
  const started=performance.now();
  log('本地播客搜索开始','YouTube',{background:true});
  try{
   const video=await connectorAPI('youtube/search',{query:topic.slice(0,125)+' podcast',ranking:'relevance',maxResults:8});
   if(signal.aborted||runToken!==token)return;
   log('本地播客搜索完成',`${video.items.length} 条 · ${Math.round(performance.now()-started)} ms`,{background:true});
   if(!video.items.length||replySurfaces.get(entry.id)?.video?.items.length)return;
   showSurface({id:entry.id,video:{...video,podcasts:true}});renderOS();
   log('卡片已渲染','YouTube 相关播客',{background:true});
   return video.items.slice(0,8).map(item=>({id:item.id,title:String(item.title).slice(0,160),channel:String(item.author||'').slice(0,100)}));
  }catch{if(!signal.aborted&&runToken===token)log('本地播客搜索失败',`${Math.round(performance.now()-started)} ms`,{background:true});}
 }
 function addReferences(answer){
  if([...replySurfaces.values()].some(item=>!item.video||item.video.items.length))return;
  const links=LegoReplyContent.links(answer).slice(0,8);
  if(links.length)showSurface({id:'muse-references',links});
 }
 let translationOffer;
 async function ask(text,{keepBackground=false,voiceWav,noteTrace,onMuseDone}={}){
 if(window.KaiMuseLive?.active()||window.LegoMuseAgent?.enabled&&osVoiceState.busy)return;
 if(translationOffer&&/^(可以|好[的啊]?|确认|启动|开始|打开|现在启动)[。！!]*$/.test(text.trim())){
   const lang=translationOffer;translationOffer=null;
   try{await OsMeetings.openTranslation(lang);}
   catch(err){osVoiceState.error=err.message;LegoHomeUI.showVoice();}
   return;
 }
 translationOffer=null;
 if(window.OsMeetings&&/(实时|同声|对话|现场|边说|会议|即时).{0,16}(翻译|传译|口译)|字幕翻译|翻译.{0,12}(实时|对话)/.test(text)&&!/(不要|取消|停止|关闭)/.test(text)){
   const ready=osInstalled().some(i=>i.id==='beeper-meeting-translation');
   translationOffer=/韩|朝鲜语/.test(text)?'ko':/日语|日文/.test(text)?'ja':/成中文|为中文/.test(text)?'zh':'en';
   clearSurfaces();LegoHomeUI.resetTurn();
   Object.assign(osVoiceState,{transcript:text,answer:(ready?'可以，现在就能打开字幕翻译。':'可以，先帮你安装字幕翻译。')+'确认后选择目标语言，点「开始字幕」授权麦克风。音频会交给 Google 转写和翻译。',error:'',speechError:'',busy:false,audio:null});
   LegoHomeUI.showVoice();renderOS();return;
 }
 const watch=text.trim().match(/^(?:开始观看|开始播放|播放|观看)(?:第?([1-8一二三四五六七八])(?:条|个)?)?[。！!]?$/);
 const availableVideo=watch&&[...replySurfaces.values()].find(item=>item.video)?.video;
 if(availableVideo?.items.length){
  const index=watch[1]?Number(watch[1])||'一二三四五六七八'.indexOf(watch[1])+1:1;
  const video=availableVideo.items[index-1];
  if(video)return watchVideo(video.id);
 }
const previousContext=runtime();if(osVoiceState.busy){const oldSession=sessionId;sessionId='';sessionStore.removeItem(sessionKey);if(oldSession)void call('agent/cancel',{sessionId:oldSession}).catch(()=>{});}clearSurfaces();turnQuery=text;LegoHomeUI.resetTurn();const v=osVoiceState,runToken=++token;if(osRecorder)osRecorder.stop();notice='';v.busy=true;v.error='';v.speechError='';v.answer='';v.audio=null;v.audioParts=[];v.transcript=text;v.synthesizing=false;v.timing={started:performance.now()};v.stage='正在理解请求';trace=[];osAudioPlayer?.pause();if(keepBackground)renderOS();else LegoHomeUI.showVoice();requestAnimationFrame(()=>{if(runToken===token){v.timing.feedbackMs=Math.round(performance.now()-v.timing.started);$('.lego-voice-panel')?.setAttribute('data-feedback-ms',v.timing.feedbackMs)}});controller?.abort();controller=new AbortController();let results=[];try{
 if(!guest&&window.LegoMuseAgent?.enabled){
  const started=v.timing.started;
  const diagnostic=latencyTrace=noteTrace||KaiLatency.start(voiceWav?'note':'text','开始发送',started);
  const log=(stage,detail,options)=>KaiLatency.write(diagnostic,stage,detail,options);
  if(noteTrace)log(voiceWav?'开始发送 Muse 语音留言':'开始把转写交给 Muse');
  let replyFrame=0;
  const show=part=>{
   if(runToken!==token||!part.answer?.trim())return;
   v.answer=part.answer;v.agentModel=part.provider||'Muse';v.stage='正在回答';
   if(v.timing.firstTextMs==null){
    v.timing.firstTextMs=Math.round(performance.now()-started);
    v.timing.textSource=part.textSource;
    v.timing.museProviderFirstTextMs=part.firstTextMs;
    log('首段文本到达',part.firstTextMs!=null?`Muse 桥 ${part.firstTextMs} ms${part.textSource==='delta'?' · 增量':''}`:'');
    renderOS();
    requestAnimationFrame(()=>{if(runToken===token){
     v.timing.firstTextFrameMs=Math.round(performance.now()-started);
     $('.lego-voice-panel')?.setAttribute('data-muse-first-text-frame-ms',v.timing.firstTextFrameMs);
     log('首段文本已绘制','',{background:true});
    }});
   }else if(!replyFrame){
    replyFrame=requestAnimationFrame(()=>{
     replyFrame=0;
     if(runToken!==token)return;
     const answer=$('.lego-voice-answer');
     if(answer&&!answer.hidden)answer.innerHTML=LegoReplyContent.render(v.answer);
    });
   }
  };
  v.stage=voiceWav?'正在提交 Muse 语音留言':'正在处理';renderOS();
  const signal=controller.signal;
  // Give fast local results a short head start. A slow connector still renders independently.
  const localEvidence=voiceWav?undefined:await Promise.race([podcastCard(text,runToken,signal,log),new Promise(resolve=>setTimeout(resolve,1500))]);
  if(signal.aborted||runToken!==token)return;
  log(localEvidence?'本地结果已附给 Muse':'正在发送给 Muse');
  const result=await LegoMuseAgent.turn(text,{signal,voiceWav,localEvidence,osContext:{clientId:window.BeeperContextId,page:previousContext.page, appId:previousContext.page==="app"?osActive:null, recording:window.OsMeetings?.recording()||false},onPartial:show,onTrace:log,onTool:request=>runMuseTool(request,runToken),
   onAck:record=>{if(runToken===token){v.timing.museAckMs=record.ackMs;v.timing.museSendStartMs=record.sendStartMs;
    log('Muse 已接收，等待首段',`桥内发送→确认 ${Math.max(0,record.ackMs-record.sendStartMs)} ms`);}},
   onTranscript:value=>{if(runToken===token){v.transcript=value;log('转写已返回','',{background:true});renderOS();}}});
  if(runToken!==token)return;
  show(result);
  addReferences(result.answer);
  v.answer=result.answer;v.agentModel=result.provider||'Muse';v.stage='已回答';v.busy=false;
  v.timing.answerMs=Math.round(performance.now()-started);
  log('文本已完成',replySurfaces.size?`${replySurfaces.size} 张卡片`:'本轮未收到可展示的工具结果或链接',{end:!onMuseDone&&(!voiceWav||!result.audio)});
  v.history.push({role:'user',content:result.transcript||text},{role:'assistant',content:v.answer});
  v.history=v.history.slice(-12);renderOS();
  onMuseDone?.(v.answer);
  if(voiceWav&&result.audio&&(osVoiceConfig?.autoSpeak??true)){
   log('Muse 原声音频已返回');
   v.audio='data:audio/mpeg;base64,'+result.audio;v.audioParts=[v.audio];
   const player=new Audio(v.audio);osAudioPlayer=player;player.volume=(osData.settings.volume??60)/100;
   player.addEventListener('playing',()=>{if(runToken!==token){player.pause();return}
    v.timing.audioMs??=Math.round(performance.now()-started);v.stage='正在播报';renderOS();
    log('原声已开始播放','',{end:true});
   },{once:true});
   await player.play().catch(()=>{if(runToken===token){v.stage='Muse 原声已就绪，请点击播放';log('浏览器要求手动播放','',{end:true});}});
  }else if(voiceWav){
   if(result.audioError)v.speechError=result.audioError;
   log(result.audio?'原声就绪，自动播放关闭':'Muse 未返回原声','',{end:true});
  }
  return;
 }

 const explicitVideo=text.trim().match(/^(?:请\s*)?(?:用\s*(?:GlassTube|YouTube)\s*)?(?:搜索|查找)\s*(?:GlassTube|YouTube)\s*(?:的\s*)?([^，。！？\n]{1,200})/i);
 if(explicitVideo){
  const service=osInstalled().find(({release})=>release.snapshot.nodes?.some(node=>node.atomId==='C_YOUTUBE_SEARCH'));
  if(!service)throw Error('没有可用的 YouTube 官方服务');
  v.stage='正在搜索视频';renderOS();
  const receipt=await execute({type:'search_videos',serviceId:service.id,releaseId:service.release.id,query:explicitVideo[1].trim(),ranking:'relevance'},runToken);
  if(runToken!==token)return;
  v.answer=receipt.result.count?'找到 '+receipt.result.count+' 条视频。':'没有找到匹配的视频。';
  v.stage='已回答';renderOS();
 }else for(let round=0;round<4;round++){if(runToken!==token)return;v.stage=round?'正在根据真实执行结果回答':'正在理解请求与选择技能';renderOS();const request={text,sessionId:sessionId||undefined,context:round===0?previousContext:runtime(),toolResults:results};const r=await AgentStream.turn(request,(kind,data)=>{if(runToken!==token)return;if(kind==='accepted'){v.timing.ackMs=Math.round(performance.now()-v.timing.started);$('.lego-voice-panel')?.setAttribute('data-ack-ms',v.timing.ackMs)}if(kind==='answer'&&data.text){if(v.timing.firstTextMs==null)v.timing.firstTextMs=Math.round(performance.now()-v.timing.started);v.answer=data.text;v.stage='正在回答';const answer=$('.lego-voice-answer');if(answer){const reply=$('.kai-reply');if(reply)reply.hidden=false;const input=$('.kai-bubble[data-turn=input]');if(input)input.hidden=true;answer.hidden=false;answer.innerHTML=LegoReplyContent.render(data.text);LegoHomeUI.scrollVoice()}}},controller.signal);if(runToken!==token)return;sessionId=r.sessionId;sessionStore.setItem(sessionKey,sessionId);v.answer=r.answer;v.agentModel=r.provider+' / '+r.model;v.stage='已回答';renderOS();if(!r.actions.length)break;if(round===3)throw Error('本轮工具次数达到上限，已停止继续执行');results=[];await syncRegistry();for(const a of r.actions){const t={...a,status:'running'};trace.push(t);v.stage='正在执行技能';renderOS();let receipt;try{receipt=await execute(a,runToken)}catch(e){receipt={status:'failed',error:e.message}}if(runToken!==token)return;Object.assign(t,receipt);results.push({id:a.id,...receipt});renderOS()}}
 if(runToken!==token)return;v.history.push({role:'user',content:text},{role:'assistant',content:v.answer});v.history=v.history.slice(-12);if(!osVoiceConfig)osVoiceConfig=await api('voice-config');v.busy=false;v.timing.answerMs=Math.round(performance.now()-v.timing.started);if(osVoiceConfig.autoSpeak&&osVoiceConfig.speechKeyConfigured){v.synthesizing=true;v.stage='正在生成语音';renderOS();await osSpeak(false);if(runToken===token)v.synthesizing=false}else if(osVoiceConfig.autoSpeak)v.stage+=' · 未配置播报';
 }catch(e){if(runToken===token){if(window.LegoMuseAgent?.enabled)KaiLatency.write(latencyTrace,'本轮失败','',{end:true});if(v.answer||replySurfaces.size)notice=e.message;else v.error=e.message;v.stage='执行未完成';if(sessionId&&!window.LegoMuseAgent?.enabled)await call('agent/cancel',{sessionId}).catch(()=>{})}}finally{if(runToken===token){v.busy=false;v.synthesizing=false;renderOS()}}};
 // The message dictation lane is independent of a model request running in the background.
 let recordingEpoch=0;
 async function recognizeSpeech(blob){
  const audio=await new Promise((resolve,reject)=>{
   const reader=new FileReader();
   reader.onload=()=>resolve(reader.result);
   reader.onerror=reject;
   reader.readAsDataURL(blob);
  });
  return api('speech-asr',{audio});
 }
 function cancelCapture(){
  window.KaiGoogleLive?.stop();
  window.KaiMuseLive?.stop();
  recordingEpoch++;
  if(osRecorder){
   osRecorder.onstop=null;
   if(osRecorder.state!=='inactive')osRecorder.stop();
  }
  osRecordingStream?.getTracks().forEach(track=>track.stop());
  osRecorder=null;
  osRecordingStream=null;
  clearTimeout(osRecordTimer);
 }
 osTranscribe=async function(blob,captureToken,captureTrace){
  const requestToken=captureToken??++token,v=osVoiceState;
  if(requestToken!==token)return;
  const muse=!guest&&window.LegoMuseAgent?.enabled;
  v.busy=true;v.error='';v.stage=muse?'正在封装录音':'正在调用 Qwen ASR';
  renderOS();
  const noteTrace=muse?(latencyTrace=captureTrace||KaiLatency.start('note','开始封装录音')):null;
  try{
   if(muse){
    const started=performance.now();
    const voiceWav=await LegoMuseAgent.encodeVoice(blob);
    if(requestToken!==token)return;
    KaiLatency.write(noteTrace,'录音已封装',`${Math.round(performance.now()-started)} ms`);
    v.busy=false;
    await ask('',{keepBackground:true,voiceWav,noteTrace});
    return;
   }
   const result=await recognizeSpeech(blob);
   if(requestToken!==token)return;
   v.busy=false;
   if(!result.text?.trim())throw Error('没有识别到语音，请重试');
   await ask(result.text,{keepBackground:true});
  }catch(e){
   if(requestToken===token){window.KaiLatency?.write(noteTrace,'录音处理失败','',{end:true});v.busy=false;v.error=e.message;v.stage=muse?'录音处理失败':'语音识别失败';renderOS()}
  }
 };
 osToggleRecord=async function(hooks){
  if(!hooks&&!guest&&window.KaiGoogleLive?.enabled)return window.KaiGoogleLive.toggle();
  if(!hooks&&!guest&&window.KaiMuseLive?.enabled)return window.KaiMuseLive.toggle();
  if(osRecorder){if(osRecorder.state!=='inactive')osRecorder.stop();return}
  if(osVoiceState.busy&&!hooks)return;
  const capture=++recordingEpoch;
  const request=hooks ? null : ++token;
  const valid=()=>recordingEpoch===capture&&(hooks||request===token);
  const fail=message=>{
   if(!valid())return;
   if(hooks)hooks.error(message);
   else {osVoiceState.busy=false;osVoiceState.error=message;renderOS()}
  };
  if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){
   fail('此设备未提供麦克风录音接口');return;
  }
  let stream;
  try{
   osAudioPlayer?.pause();
   stream=await navigator.mediaDevices.getUserMedia({audio:true});
   if(!valid()){stream.getTracks().forEach(track=>track.stop());return}
   osRecordingStream=stream;
   const recorder=new MediaRecorder(stream),chunks=[];
   osRecorder=recorder;
   recorder.ondataavailable=e=>chunks.push(e.data);
   recorder.onstop=async()=>{
    clearTimeout(osRecordTimer);
    stream.getTracks().forEach(track=>track.stop());
    if(osRecorder===recorder){osRecorder=null;osRecordingStream=null}
    if(!valid())return;
    const captureTrace=!hooks&&!guest&&window.LegoMuseAgent?.enabled?(latencyTrace=KaiLatency.start('note','录音结束，正在转换 WAV')):null;
    if(hooks)hooks.state('processing');
    else {osVoiceState.busy=true;osVoiceState.stage='正在转换录音';renderOS()}
    try{
     const wav=await wavFromRecording(new Blob(chunks,{type:recorder.mimeType}));
     if(valid())await (hooks ? hooks.done(wav) : osTranscribe(wav,request,captureTrace));
    }catch(e){window.KaiLatency?.write(captureTrace,'WAV 转换失败','',{end:true});fail('录音处理失败：'+e.message)}
   };
   recorder.start();
   osRecordTimer=setTimeout(()=>{if(osRecorder===recorder&&recorder.state!=='inactive')recorder.stop()},60000);
   if(hooks)hooks.state('listening');
   else {osVoiceState.stage='录音中';osVoiceState.error='';LegoHomeUI.showVoice()}
  }catch(e){
   stream?.getTracks().forEach(track=>track.stop());
   if(valid()){osRecorder=null;osRecordingStream=null;fail('麦克风不可用：'+e.message)}
  }
 };
 const oldClick=osClick;osClick=async function(e){
 if(e.target.closest('[data-kai-translate]'))return ask('确认');
  if(window.KaiGoogleLive?.active()&&e.target.closest('[data-os=stop-audio]')){window.KaiGoogleLive.interrupt();return;}
  if(window.KaiMuseLive?.active()&&e.target.closest('[data-os=stop-audio]')){window.KaiMuseLive.interrupt();return;}
  if(window.LegoMuseAgent?.enabled&&osVoiceState.agentModel==='Muse'&&e.target.closest('[data-os=speak]')){
   if(osVoiceState.audio)await osAudioPlayer?.play().catch(()=>{});
   return;
  }const video=e.target.closest('[data-agent-video]');if(video){if(!osVoiceState.busy)await watchVideo(video.dataset.agentVideo,video.dataset.agentVideoService);return}if(e.target.closest('[data-os=stop-audio]')&&osVoiceState.synthesizing){token++;vCancel();return}const b=e.target.closest('[data-agent]');if(b){const kind=b.dataset.agent;if(kind==='play'){try{await osAudioPlayer?.play()}catch(e){toast('音频未能播放：'+e.message)}return}if(kind==='cancel'){token++;vCancel();return}if(kind==='new'){window.LegoMuseAgent?.clear();token++;vCancel();sessionId='';sessionStore.removeItem(sessionKey);clearSurfaces();trace=[];osVoiceState.answer='';osVoiceState.transcript='';osVoiceState.history=[];notice='新对话已开始；个人记忆按启用状态保留。';renderOS();return}if(kind==='sessions'){await sessions();return}}
 await oldClick(e)};
 function vCancel(){controller?.abort();window.KaiLatency?.write(latencyTrace,'已取消','',{end:true});osVoiceState.synthesizing=false;notice='已取消后续执行。已开始的模型请求仍可能产生用量。';cancelCapture();if(sessionId)call('agent/cancel',{sessionId}).catch(()=>{});osAudioPlayer?.pause();osVoiceState.busy=false;osVoiceState.stage='已取消';osVoiceState.error='';for(const t of trace)if(t.status==='running')t.status='cancelled';renderOS()}
 async function sessions(){try{const [list,tools,memory]=await Promise.all([call('agent/sessions'),call('agent/catalog'),call('agent/memories')]);catalog=tools.services;modal('会话与已安装技能',`<button id="agent-audio-e2e">完整语音链路自检</button><p id="agent-audio-proof"></p><h3>当前可调用服务 · ${catalog.length}</h3>${catalog.map(s=>`<p>${esc(s.name)} · v${s.version}<small> ${esc(s.surfaces.join(' / '))} · ${esc(s.routes.join(' / '))}</small></p>`).join('')}<h3>个人记忆</h3><p>只有你明确保存的内容会跨会话使用。停用可恢复。</p><input id="agent-memory-new" aria-label="新的个人记忆" placeholder="例如：天气默认看深圳"><button id="agent-memory-add">保存个人记忆</button>${memory.memories.map(m=>`<div><input data-memory-text="${esc(m.id)}" aria-label="编辑个人记忆" value="${esc(m.text)}"><button data-memory-save="${esc(m.id)}">保存修改</button><button data-memory-toggle="${esc(m.id)}">${m.deleted?'恢复':'停用'}</button></div>`).join('')}<h3>本地会话</h3><p>只带入当前会话最近消息；重新读取实时数据。新对话隔离上下文。</p>${list.sessions.map(s=>`<button data-agent-resume="${esc(s.id)}">${esc(s.title)} · ${s.turn} 轮</button>`).join('')||'<p>尚无会话</p>'}`);$('#agent-memory-add').onclick=async()=>{try{await call('agent/memory',{text:$('#agent-memory-new').value});await sessions()}catch(e){toast(e.message)}};$$('[data-memory-save],[data-memory-toggle]').forEach(b=>b.onclick=async()=>{try{const id=b.dataset.memorySave||b.dataset.memoryToggle,m=memory.memories.find(x=>x.id===id),text=$('[data-memory-text="'+id+'"]').value;await call('agent/memory',{id,text,expected:m.revision,deleted:b.dataset.memoryToggle?!m.deleted:m.deleted});await sessions()}catch(e){toast(e.message)}});$('#agent-audio-e2e').onclick=async()=>{const b=$('#agent-audio-e2e'),out=$('#agent-audio-proof');b.disabled=true;out.textContent='正在生成诊断语音并送入真实 ASR…';try{const r=await api('speech-tts',{text:'请读取我的日程，并在对话中展示周课表。'}),response=await fetch(r.url);if(!response.ok)throw Error('测试音频不可读');const blob=await response.blob(),audio=await new Promise(resolve=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).replace(/^data:[^;]*;/,'data:audio/wav;'));reader.readAsDataURL(blob)}),a=await api('speech-asr',{audio});closeModal();await osAskModel(a.text)}catch(e){out.textContent=e.message;b.disabled=false}};$$('[data-agent-resume]').forEach(b=>b.onclick=async()=>{const r=await call('agent/session?id='+encodeURIComponent(b.dataset.agentResume));sessionId=r.id;sessionStore.setItem(sessionKey,sessionId);clearSurfaces();trace=[];osVoiceState.history=r.history;osVoiceState.answer=r.answer;osVoiceState.transcript=r.title;closeModal();renderOS()})}catch(e){toast(e.message)}}
 osAskModel=ask;
 window.PersonalAgent={ask,fragment,interruptForSpeech,clearReplySurfaces:clearSurfaces,hasReplySurface:()=>replySurfaces.size>0,videoCount:()=>[...replySurfaces.values()].find(x=>x.video)?.video?.items?.length||0,videoVisible:()=>!!shown?.video?.items.length,controls,recognizeSpeech,cancelCapture,generation:()=>token};
})();
