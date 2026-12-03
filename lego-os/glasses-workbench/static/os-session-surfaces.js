/* Kai routes known intents to installed skills; it never invents business state. */
(function () {
  const {call,card,on}=LegoSkills;
  let timer=null, shown=null, pendingResume=false, busy=false, playbackWrite=Promise.resolve();
  const isYoutube=r=>r.snapshot.template==='video'&&r.snapshot.videoConfig?.youtubeProvider==='official';
  const youtubeRelease=()=>osInstalled().find(({release})=>isYoutube(release));
  const tt=s=>`${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`;
  const updateTimer=r=>{timer=r.timer?r:null;return r;};
  async function readTimer(){return updateTimer(await call('pomodoro','status'));}
  function tick(){
    if(!timer)return;
    const t=timer.timer, seconds=t.deadline?Math.max(0,Math.ceil(t.deadline-Date.now()/1000)):t.remaining;
    const value=tt(seconds).padStart(5,'0');
    document.querySelectorAll('[data-timer-value]').forEach(n=>{if(n.textContent!==value)n.textContent=value;});
    if(t.deadline&&!seconds&&!busy){busy=true;void readTimer().then(()=>{if(shown?.sessionId==='pomodoro')shown=timer?.surface;renderOS();}).catch(()=>{}).finally(()=>{busy=false;});}
  }
  setInterval(tick,500);
  void readTimer().then(()=>{if(osData&&['home','hub','dashboard','center'].includes(osPage))renderOS();}).catch(()=>{});
  window.addEventListener('pagehide',()=>window.LegoGlassSource?.flush());
  const previousRender=renderOS;
  renderOS=function(){window.LegoGlassSource?.flush();return previousRender();};
  const home=()=>timer?card(timer.surface,'home',['pomodoro-open']):'';
  const content=osContent;
  osContent=function(){
    if(osPage==='pomodoro')return timer?card(timer.surface,'window',['pomodoro-start','pomodoro-pause','pomodoro-reset']):'';
    return content();
  };
  const center=osCenter;
  osCenter=function(){return center()+(timer?`<div class="lego-a2ui-board">${card(timer.surface,'widget',['pomodoro-open'])}</div>`:'');};
  on('pomodoro-open',async()=>{await readTimer();LegoHomeUI.closeVoice(false);osNavigate('pomodoro');});
  on('pomodoro-install',async id=>{if(busy)return;busy=true;try{const r=updateTimer(await call('pomodoro','install',{draftId:id}));shown=r.surface;if(osVoiceState)osVoiceState.answer='已添加到首页、看板和应用中心。';renderOS();}finally{busy=false;}});
  async function timerAction(op){if(busy)return;busy=true;try{const r=updateTimer(await call('pomodoro',op));if(shown?.sessionId==='pomodoro')shown=r.surface;renderOS();return r;}finally{busy=false;}}
  for(const op of ['start','pause','reset'])on('pomodoro-'+op,()=>timerAction(op));
  async function ytRead(){await playbackWrite;return call('youtube','status');}
  function playerBinding(videoId,title){
    const selection=crypto.randomUUID();let seq=0,last=-1;
    const selected=playbackWrite.then(()=>call('youtube','select',{videoId,title,selection}));
    playbackWrite=selected.catch(()=>{});
    return (position,force=false)=>{
      position=Math.trunc(position);
      if(!Number.isFinite(position)||position<0||(!force&&Math.abs(position-last)<3))return;
      if(last===position)return;
      last=position;
      const payload={skill:'youtube',operation:'checkpoint',args:{videoId,selection,position,sequence:++seq}};
      const write=playbackWrite.then(()=>selected).then(()=>fetch('/api/lego-skills',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),keepalive:true}));
      playbackWrite=write.catch(()=>{});
    };
  }
  async function restoreVideo(initial){
    const explicit=pendingResume;
    pendingResume=false;
    const i=osInstance(osActive);
    if(initial&&i?.s.videoHandoff===initial)i.s.videoHandoff=null;
    const saved=(await ytRead()).video;
    if(initial&&initial!==saved?.videoId)return null;
    return saved?{...saved,autoplay:!!explicit||!!initial}:null;
  }
  on('youtube-resume',async()=>{
    const release=youtubeRelease();if(!release)throw Error('没有安装 YouTube 官方服务');
    const saved=(await ytRead()).video;if(!saved)throw Error('没有已保存的播放进度');
    pendingResume=true;
    const i=osInstance(release.id);
    if(i){i.s.route='today';i.s.videoPost=null;}
    LegoHomeUI.closeVoice(false);await osLaunch(release.id);
  });
  async function ask(text,signal){
    shown=null;
    if(/番茄(时钟|钟|计时)|专注计时/.test(text)||/^(开始|暂停|继续|重置)(专注|计时)[。！]?$/.test(text)){
      if(/(创建|做个|做一个|建一个|添加|生成|帮我做)/.test(text)){
        const raw=text.match(/(\d{1,3})\s*(分钟|分)/)?.[1];const result=await call('pomodoro','draft',{minutes:raw?Number(raw):25});
        if(signal.aborted)return null;shown=result.surface;return {answer:'已准备好番茄时钟。确认后，它会同时出现在首页、看板和应用中心。'};
      }
      if(/(草稿|待确认)/.test(text)){
        const r=await call('pomodoro','latest-draft');shown=r.surface;return {answer:r.draft?'找到了待确认的番茄时钟。':'没有待确认的番茄时钟。'};
      }
      const op=/暂停/.test(text)?'pause':/重置/.test(text)?'reset':/(开始|继续)/.test(text)?'start':null;
      const r=await (op?timerAction(op):readTimer());if(signal.aborted)return null;
      shown=r?.surface;return {answer:r?.timer?`${r.surface.detail}，剩余 ${tt(r.timer.remaining)}。`:'还没有添加番茄时钟。你可以说「帮我建一个 25 分钟的番茄时钟」。'};
    }
    if(/(继续|接着|恢复|上次|刚才|进度|看到哪)/.test(text)&&/(视频|播放|观看|YouTube|看)/i.test(text)){
      const res=await ytRead();if(signal.aborted)return null;
      shown=res.surface;return {answer:res.video?`上次看到《${res.video.title}》 ${tt(res.video.position)}。确认「继续观看」就能回到那里。`:'还没有 YouTube 观看记录。'};
    }
    return null;
  }
  async function latestDraft(){return call('pomodoro','latest-draft');}
  async function showExternalPomodoro(text,previousDraft,signal){
    if(!/番茄|专注|还剩|剩余/.test(text))return;
    const r=await latestDraft();
    if(signal.aborted)return;
    if(r.draft&&r.draft.id!==previousDraft){shown=r.surface;return;}
    if(/还剩|剩余|进度|状态/.test(text)){
      const status=await readTimer();
      if(!signal.aborted)shown=status?.surface||null;
    }
  }
  window.LegoSessionSurfaces={home,boardCard:()=>timer?card(timer.surface,'widget',['pomodoro-open']):'',ask,restoreVideo,playerBinding,latestDraft,showExternalPomodoro,agentCard:()=>shown?card(shown):'',reset:()=>{shown=null;}};
})();
