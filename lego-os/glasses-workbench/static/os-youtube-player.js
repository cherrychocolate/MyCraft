/* YouTube provides the media. Lego OS owns focus, controls and playback feedback. */
(function () {
  const scripts = 'https://www.youtube.com/iframe_api';
  let apiRequest;
  let active;
  const labels = {
    play: '播放', back: '快退 10 秒', forward: '快进 10 秒',
    next: '下一条', captions: '字幕', sound: '开启声音', fill: '扩大画面'
  };
  const symbols = {play:'▶',back:'↶₁₀',forward:'↷₁₀',next:'⏭',captions:'CC',sound:'◖))',fill:'⛶'};
  function control(action, extra = '') {
    return `<button type="button" data-action="yt-${action}" aria-label="${labels[action]}" title="${labels[action]}" ${extra}><span aria-hidden="true">${symbols[action]}</span><small>${labels[action]}</small></button>`;
  }
  function render(post, nextAvailable, details, store, nextItems = []) {
    return `<section class="lego-yt" data-video-id="${esc(post.id)}" data-has-next="${nextAvailable}" data-resume="${Math.max(0,store.history[VideoHub.key(post)]?.position||0)}">
      <header class="lego-yt-crumb"><small>正在播放</small><span>${esc(post.author||'')}</span></header>
      <div class="lego-yt-screen"><div class="lego-yt-frame"></div><div class="lego-yt-poster" ${post.media?.images?.[0]?'':'hidden'}>${post.media?.images?.[0]?'<img alt="" src="'+safeUrl(post.media.images[0])+'">':''}</div></div>
      <div class="lego-yt-meter"><div class="lego-yt-progress" aria-hidden="true"><i></i></div><time data-yt-time>0:00</time></div>
      <header class="lego-yt-title"><b>${esc(post.title)}</b><small>${esc(post.author||'')}</small></header>
      <div class="lego-yt-transport">
        <nav aria-label="视频播控">
          ${control('back')}${control('play','data-focus-default')}${control('forward')}
          <button data-action="video-react" data-arg="like" aria-label="点赞" aria-pressed="${store.liked.includes(VideoHub.key(post))}"><span aria-hidden="true">♥</span><small>点赞</small></button>
          <button data-action="video-react" data-arg="later" aria-label="稍后观看" aria-pressed="${store.saved.includes(VideoHub.key(post))}"><span aria-hidden="true">＋</span><small>稍后</small></button>
        </nav>
        <nav class="lego-yt-secondary" aria-label="更多播控">${control('next',nextAvailable?'':'disabled')}${control('captions','aria-pressed="false"')}${control('sound','aria-pressed="false"')}${control('fill','aria-pressed="false"')}</nav>
        <div class="lego-yt-feedback"><span data-yt-state role="status">正在加载播放器…</span></div>
        <div class="lego-yt-recovery" hidden><a href="https://www.youtube.com/watch?v=${esc(post.id)}" target="_blank" rel="noopener noreferrer" data-focus-id="yt-original">在 YouTube 登录或播放 ↗</a></div>
      </div>
      ${details}
      ${nextItems.length?`<section class="glasstube-shelf"><h2>接下来播放</h2><div class="glasstube-rail" data-glass-group="horizontal">${nextItems.map(i=>tile(i,true,false,'接下来')).join('')}</div></section>`:''}
    </section>`;
  }
  const topics = [['AI 与大模型','◎','ai'],['编程演讲','λ','talks'],['系统与底层','⌬','sys'],['数学可视化','∑','math'],['科学','⚛','sci'],['人生与思考','❋','life']];
  const tabs = [['home','首页'],['foryou','为你推荐'],['topics','话题'],['library','片库'],['search','搜索']];
  const catalog = () => window.GlassTubeCatalog || [];
  function tile(item, rail = false, initial = false, shelf = '') {
    return `<article class="video-card"><button class="video-tile" data-action="video-detail" data-arg="${esc(VideoHub.key(item))}"
      data-focus-id="${esc(shelf+':'+item.id)}" ${initial?'data-focus-default':''} aria-label="${esc(item.title)}">
      ${item.media?.images?.[0]?`<img class="video-thumbnail" src="${safeUrl(item.media.images[0])}" alt="" loading="lazy">`:'<span class="video-thumbnail video-no-cover" aria-hidden="true">▶</span>'}
      <span class="glasstube-copy"><strong>${esc(item.title)}</strong><span class="video-author">${esc(item.author||'')}</span></span>
    </button></article>`;
  }
  function renderList(items, query, tab, busy, preferences, topic, hasMore) {
    const tabsUI = `<nav class="glasstube-tabs" aria-label="GlassTube 导航">${tabs.map(([id,label])=>
      `<button data-action="video-tab" data-arg="${id}" aria-pressed="${tab===id}" ${tab===id?'data-focus-default':''}>${label}</button>`).join('')}</nav>`;
    const likedIds = new Set(preferences.liked || []);
    const history = Object.values(preferences.history || {}).reverse();
    const saved = preferences.saved.map(id=>preferences.items[id]).filter(Boolean);
    const liked = [...likedIds].map(id=>preferences.items[id]).filter(Boolean);
    const visible = catalog().filter(item=>!(preferences.hidden||[]).includes(VideoHub.key(item)));
    const shelf = (title,list) => list.length ? `<section class="glasstube-shelf"><h2>${title}</h2><div class="glasstube-rail" data-glass-group="horizontal">${list.map(i=>tile(i,true,false,title)).join('')}</div></section>` : '';
    const rows = (list, name) => `<div class="video-feed glasstube-feed" data-glass-group="vertical">${list.map(i=>tile(i,false,false,name)).join('')}</div>`;
    const authors = new Set([...liked,...saved,...history].map(item=>item.author));
    const ranked = [...visible].sort((a,b)=>Number(authors.has(b.author))-Number(authors.has(a.author))).slice(0,12);
    let body = '';
    if(tab==='home')body=shelf('继续观看',history)+shelf('HN 经典精选',visible.slice(0,10))+topics.map(([label,,id])=>shelf(label,visible.filter(i=>i.topic===id))).join('');
    if(tab==='foryou'&&ranked.length)body='<div class="glasstube-hero" data-glass-group="horizontal">'+tile(ranked[0],true,false,'为你推荐')+'</div><h2 class="glasstube-section-label">更多推荐</h2>'+rows(ranked.slice(1),'推荐');
    if(tab==='library')body=shelf('稍后观看',saved)+shelf('已点赞',liked)+shelf('观看历史',history)||'<p>片库还是空的</p>';
    if(tab==='topics')body=topic?rows(visible.filter(i=>i.topic===topic),'话题'):`<div class="glasstube-topic-grid">${topics.map(([label,glyph,id])=>`<button data-action="video-collection" data-arg="${id}"><i aria-hidden="true">${glyph}</i>${label}</button>`).join('')}</div>`;
    if(tab==='search')body=`<form class="glasstube-search" data-video-search data-glass-group="horizontal"><input type="search" name="query" aria-label="视频搜索词" value="${esc(query)}" placeholder="搜索视频" enterkeyhint="search"><button type="submit" data-action="video-search">搜索</button></form><div class="glasstube-topics" data-glass-group="horizontal">${['Karpathy','3Blue1Brown','Bret Victor','Rich Hickey','Strange Loop'].map(term=>`<button data-action="video-topic" data-arg="${term}">${term}</button>`).join('')}</div>${rows(items,'搜索')}${busy?'<p role="status">正在搜索…</p>':!items.length&&query?'<p>暂无搜索结果</p>':''}${hasMore?'<button data-action="stream-video-more" data-glass-group="horizontal">加载更多</button>':''}`;
    return `<section class="video-app" data-glasstube aria-busy="${busy}">${tabsUI}${body}</section>`;
  }
  function sdk() {
    if (window.YT?.Player) return Promise.resolve(window.YT);
    if (apiRequest) return apiRequest;
    apiRequest = new Promise((resolve, reject) => {
      const tag = document.createElement('script');
      tag.src = scripts;
      tag.async = true;
      const timer = setInterval(() => {
        if (!window.YT?.Player) return;
        clearInterval(timer);
        clearTimeout(deadline);
        resolve(window.YT);
      }, 100);
      const fail = () => {
        clearInterval(timer);
        clearTimeout(deadline);
        tag.remove();
        reject(Error('无法连接 YouTube 播放器'));
      };
      const deadline = setTimeout(fail, 10000);
      tag.onerror = fail;
      document.head.append(tag);
    }).catch(e => { apiRequest = null; throw e; });
    return apiRequest;
  }
  function clock(seconds) {
    const t = Math.max(0, Math.floor(Number(seconds) || 0));
    return Math.floor(t/60)+':'+String(t%60).padStart(2,'0');
  }
  function time(view) {
    const t = view.player?.getCurrentTime?.() || 0;
    const end = view.player?.getDuration?.() || 0;
    view.currentTime = t;
    if(view.state==='playing'&&t>0&&performance.now()-(view.lastPositionSave||0)>10000){view.lastPositionSave=performance.now();VideoHub.markWatched(view.root.dataset.videoId,end&&end-t<3?0:t);}
    view.root.querySelector('[data-yt-time]').textContent = end ? `${clock(t)} / ${clock(end)}` : clock(t);
    view.root.querySelector('.lego-yt-progress i').style.width = (end ? Math.min(100,t/end*100) : 0)+'%';
  }
  function message(view, state, text) {
    if (active !== view) return;
    view.state = state;
    view.root.dataset.playback = state;
    view.root.querySelector('[data-yt-state]').textContent = text;
    view.root.querySelector('.lego-yt-recovery').hidden = !['error','blocked'].includes(state);
    const toggle = view.root.querySelector('[data-action=yt-play]');
    const playing = state==='playing' || state==='buffering';
    const retry=state==='error'||state==='blocked';
    toggle.setAttribute('aria-label',retry?'重试播放':playing?'暂停':'播放');
    toggle.title=toggle.getAttribute('aria-label');toggle.lastElementChild.textContent=toggle.title;
    if(toggle.classList.contains('device-focus'))window.LegoGamepad?.notify('焦点：'+toggle.title);
    toggle.firstElementChild.textContent=retry?'↻':playing?'❚❚':'▶';
    for (const action of ['back','forward','captions','sound']) {
      view.root.querySelector(`[data-action=yt-${action}]`).disabled = !view.ready || state==='error';
    }
  }
  function errorText(code) {
    if ([101,150].includes(code)) return '这条视频不允许在此嵌入播放。可到 YouTube 观看，或切下一条。';
    if (code===153) return '播放器未收到网页来源标识。可在浏览器重开模拟器或在 YouTube 播放。';
    if (code===100) return '这条视频已下架或设为私密。';
    return 'YouTube 暂时无法在这里播放。可重试、到原站验证登录，或切下一条。';
  }
  function deadline(view) {
    clearTimeout(view.deadline);
    view.deadline = setTimeout(() => {
      if (!['playing','paused','ended'].includes(view.state)) {
        message(view,'error',view.ready?'视频缓冲超时。可重试、到原站播放或切下一条。':'播放器连接超时。可重试或到 YouTube 播放。');
      }
    }, 12500);
  }
  function stop() {
    if (!active) return;
    const previous = active;
    active = null;
    clearTimeout(previous.deadline);
    clearInterval(previous.tick);
    previous.observer?.disconnect();
    previous.player?.destroy?.();
  }
  function start(view) {
    if (active!==view || !view.ready || !view.visible || !view.wantsPlay) return;
    view.wantsPlay = false;
    message(view,'loading','正在尝试播放…');
    deadline(view);
    view.player.playVideo();
  }
  async function connect(root, options = {}) {
    stop();
    for (const attr of ['sdkMs','frameMs','readyMs','playMs','errorCode']) delete root.dataset[attr];
    const view = active = {root, ready:false, visible:false, wantsPlay:options.play!==false,
      muted:options.muted!==false, captions:!!options.captions, currentTime:options.start??Number(root.dataset.resume||0)};
    message(view,'loading','正在加载播放器…');
    deadline(view);
    try {
      const ready = sdk();
      view.started=performance.now();
      const frame = document.createElement('iframe');
      const params = new URLSearchParams({enablejsapi:1,origin:location.origin,playsinline:1,controls:0,start:Math.floor(view.currentTime)});
      if (view.captions) params.set('cc_load_policy','1');
      frame.addEventListener('load',()=>{root.dataset.frameMs=Math.round(performance.now()-view.started);},{once:true});
      frame.src = 'https://www.youtube.com/embed/'+root.dataset.videoId+'?'+params;
      frame.title = 'YouTube 视频';
      frame.tabIndex = -1;
      frame.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
      frame.referrerPolicy = 'strict-origin-when-cross-origin';
      root.querySelector('.lego-yt-frame').replaceChildren(frame);
      view.observer = new IntersectionObserver(([entry]) => {
        view.visible = entry.intersectionRatio >= .5;
        start(view);
      },{threshold:[.5]});
      view.observer.observe(frame);
      const YT = await ready;
      if (active!==view || !root.isConnected) return;
      root.dataset.sdkMs=Math.round(performance.now()-view.started);
      view.player = new YT.Player(frame,{events:{
        onReady(event) {
          if (active!==view) return;
          event.target && (view.player ||= event.target);
          view.ready = true;
          root.dataset.readyMs=Math.round(performance.now()-view.started);
          if (view.muted) event.target.mute();
          else event.target.unMute();
          if (!view.wantsPlay) {clearTimeout(view.deadline); message(view,'paused','已就绪');}
          start(view);
        },
        onStateChange(event) {
          if (active!==view) return;
          if (event.data===1 && !root.dataset.playMs) {root.dataset.playMs=Math.round(performance.now()-view.started);VideoHub.markWatched(root.dataset.videoId);}
          const state = {0:['ended','播放完毕'],1:['playing','播放中'],2:['paused','已暂停'],3:['buffering','正在缓冲…']}[event.data];
          if (state) {
            if (event.data===3) deadline(view);
            else clearTimeout(view.deadline);
            message(view,...state);
          }
          time(view);
        },
        onError(event) {
          if (active!==view) return;
          clearTimeout(view.deadline);
          root.dataset.errorCode=event.data;
          message(view,'error',errorText(event.data));
        },
        onAutoplayBlocked() {
          clearTimeout(view.deadline);
          message(view,'blocked','浏览器拦住了自动播放。按确认再试，或在 YouTube 打开。');
        }
      }});
      view.tick = setInterval(() => { if(view.ready)time(view); },500);
      root.querySelector('[data-action=yt-captions]').setAttribute('aria-pressed',view.captions);
      updateSound(view);
    } catch(e) { clearTimeout(view.deadline); message(view,'error',e.message+'。可以重试或在 YouTube 播放。'); }
  }
  function updateSound(view) {
    const b=view.root.querySelector('[data-action=yt-sound]');
    b.setAttribute('aria-pressed',!view.muted);
    b.setAttribute('aria-label',view.muted?'开启声音':'静音');
    b.title=b.getAttribute('aria-label');
    b.firstElementChild.textContent=view.muted?'◖×':'◖))';
  }
  function exitFill() {
    const root=active?.root;
    if (!root?.hasAttribute('data-fill') || !root.isConnected) return false;
    root.removeAttribute('data-fill');
    const b=root.querySelector('[data-action=yt-fill]');
    b.setAttribute('aria-pressed',false);
    window.LegoGamepad?.focusElement(b);
    return true;
  }
  function action(button) {
    const root=button.closest('.lego-yt');
    if (active?.root!==root) return;
    const view=active, name=button.dataset.action.slice(3);
    if (name==='fill') {
      if (!exitFill()) {
        root.setAttribute('data-fill','');
        button.setAttribute('aria-pressed',true);
        window.LegoGamepad?.focusElement(button);
      }
      return;
    }
    if (name==='play'&&view.state==='error') {
      connect(root,{captions:view.captions,muted:view.muted,start:view.currentTime});
      window.LegoGamepad?.focusElement(root.querySelector('[data-action=yt-play]'));
      return;
    }
    if (!view.ready) return;
    if (name==='play') {
      if (['playing','buffering'].includes(view.state)) view.player.pauseVideo();
      else {view.wantsPlay=true;start(view);}
    } else if (name==='back' || name==='forward') {
      const end=view.player.getDuration() || Infinity;
      view.player.seekTo(Math.max(0,Math.min(end,view.player.getCurrentTime()+(name==='back'?-10:10))),true);
      time(view);
    } else if (name==='sound') {
      view.muted=!view.muted;
      if(view.muted)view.player.mute();
      else view.player.unMute();
      updateSound(view);
    } else if (name==='captions') {
      // The documented IFrame parameter forces captions on; unset follows YouTube preferences.
      const captions=!view.captions;
      connect(root,{captions,muted:view.muted,start:view.player.getCurrentTime(),play:['playing','buffering'].includes(view.state)});
      window.LegoGamepad?.notify(captions?'已请求显示 YouTube 字幕（视视频可用性）':'字幕跟随 YouTube 默认设置');
    }
  }
  const previousRender = renderOS;
  renderOS = function () {
    const before=active?.root;
    const state=active && {start:active.currentTime,muted:active.muted,captions:active.captions,play:['playing','buffering','loading'].includes(active.state)};
    const filled=before?.hasAttribute('data-fill');
    previousRender();
    if ($("[data-glasstube]")) sdk().catch(()=>{});
    const root=$('.os-display .lego-yt');
    if (!root || $('.kai-hud')) { stop(); return; }
    if (root===before) return;
    if (before?.dataset.videoId===root.dataset.videoId && filled) root.setAttribute('data-fill','');
    const details=root.querySelector('.lego-yt-details');
    const comments=root.querySelector('[data-yt-comments]');
    if (details&&comments) details.addEventListener('toggle',async () => {
      if (!details.open || comments.dataset.loaded) return;
      comments.dataset.loaded='pending';
      comments.textContent='正在加载评论…';
      try {
        const result=await connectorAPI('youtube/detail',{videoId:root.dataset.videoId});
        if (!root.isConnected) return;
        comments.innerHTML=window.ContentStreams.comments(result);
        comments.dataset.loaded='true';
        const description=details.querySelector(':scope > p');
        if (description&&result.description) description.textContent=result.description;
      } catch(error) {
        comments.textContent=error.message+'。可收起后重试。';
        delete comments.dataset.loaded;
      }
    });
    connect(root,before?.dataset.videoId===root.dataset.videoId?state:undefined);
  };
  function navigateFocus(item, candidates, direction) {
    const source=item?.closest('[data-glasstube],.lego-yt');
    if (!source) return null;
    if(source.matches('[data-glasstube]')&&!item.closest('.glasstube-topic-grid')){
      const groups=[...source.querySelectorAll('.glasstube-tabs,[data-glass-group]')].map(group=>({group,entries:candidates.filter(x=>group.contains(x.el))})).filter(row=>row.entries.length);
      const index=groups.findIndex(row=>row.entries.some(x=>x.el===item));
      if(index<0)return null;
      const row=groups[index];
      const horizontal=direction==='left'||direction==='right';
      const step=direction==='left'||direction==='up'?-1:1;
      const entry=row.entries.findIndex(x=>x.el===item);
      if (horizontal) return {target:row.group.dataset.glassGroup==='vertical'?null:row.entries[entry+step]};
      if(row.group.dataset.glassGroup==='vertical'&&row.entries[entry+step])return {target:row.entries[entry+step]};
      const adjacent=groups[index+step];
      if(!adjacent&&source.querySelector('.glasstube-topic-grid'))return null;
      return {target:adjacent?.entries.reduce((best,x)=>!best||Math.abs(x.x-row.entries[entry].x)<Math.abs(best.x-row.entries[entry].x)?x:best,null)};
    }
    const selectors=source.matches('.lego-yt')?
      ['.lego-yt-transport nav:not(.lego-yt-secondary)','.lego-yt-secondary','.lego-yt-recovery','.lego-yt-details','.glasstube-rail']:
      ['.glasstube-tabs','.glasstube-topics','.glasstube-feed','[data-action=stream-video-more]'];
    const groups=selectors.map(selector=>candidates.filter(x=>source.contains(x.el)&&x.el.closest(selector))).filter(group=>group.length);
    const current=groups.findIndex(group=>group.some(x=>x.el===item));
    if (current<0) return null;
    const row=groups[current], index=row.findIndex(x=>x.el===item);
    const step=direction==='up'||direction==='left'?-1:1;
    if(source.matches('[data-glasstube]')&&item.closest('.glasstube-feed')){
      if (direction==='left'||direction==='right') return {target:null};
      if(row[index+step])return {target:row[index+step]};
    } else if(direction==='left'||direction==='right') return {target:row[index+step]};
    const adjacent=groups[current+step], anchor=row[index];
    return {target:adjacent?.reduce((best,x)=>!best||Math.abs(x.x-anchor.x)<Math.abs(best.x-anchor.x)?x:best,null)};
  }
  function mediaCommand(command) {
    const root=active?.root;
    const button=root?.querySelector(`[data-action=yt-${{play:'play',next:'next',prev:'back'}[command]}]`);
    if (!root?.isConnected || !button) return false;
    if (button.disabled) window.LegoGamepad?.notify(command==='next'?'原列表已看完':'播放器暂不可用');
    else button.click();
    return true;
  }
  window.LegoYouTubePlayer={render,renderList,catalog,action,exitFill,mediaCommand,navigateFocus};
})();
