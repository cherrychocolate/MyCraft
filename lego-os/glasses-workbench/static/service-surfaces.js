/* Shared presentation: simulator and standalone export load this same renderer. */
(function(root){
const E=root.TimetableEngine,R=root.ServiceRuntime,esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const G=root.GlassGraphics;
const button=(text,action,arg='',cls='')=>`<button class="${cls}" data-action="${action}" data-arg="${esc(arg)}">${esc(text)}</button>`;
function rows(d,s,date=s.date){const output=(d.nodes||[]).filter(n=>['O08','O03','O07','O09'].includes(n.atomId)).map(n=>s.results?.[n.id]).find(r=>r?.ok&&r.value?.data?.type==='calendar');if(output)return output.value.data.items.filter(r=>r.date===date);if(s.calendarMode==='live')return (s.calendar||[]).filter(r=>r.date===date).map((r,i)=>({...r,id:r.id||'live-'+i,start:r.start||r.time,end:r.end||'',status:'normal'}));return d.timetable?E.occurrences(d.timetable,date):[]}
function taskList(d,s,limit=Infinity,interactive=true){const tasks=(d.timetable?.tasks||[]).slice().sort((a,b)=>a.done-b.done||a.due.localeCompare(b.due));return tasks.slice(0,limit).map(t=>`<div class="sv-task">${interactive?button(t.done?'☑':'□','task',t.id):'<span>□</span>'}<div><strong>${esc(t.title)}</strong><small>${t.kind==='exam'?'考试':'作业'} · ${esc(t.due.replace('T',' '))}${!t.done&&t.due<s.date+'T'+s.clock?' · 已逾期':''}</small></div>${interactive?button('编辑','edit-task',t.id):''}</div>`).join('')||'<p class="sv-empty">暂无作业或考试</p>'}
function course(r){return `<button class="sv-course sv-timeline-item" data-action="detail" data-arg="${esc(r.id)}"><span class="course-time"><b>${esc(r.start)}</b><small>${esc(r.end)}</small></span><span class="course-line"></span><span class="course-body"><strong>${esc(r.title)}</strong>${r.location?'<span>'+G.icon('pin',24)+esc(r.location)+'</span>':''}${r.status!=='normal'?'<em>'+esc(r.status==='cancelled'?'停课':'调课')+'</em>':''}</span><span class="course-arrow">${G.icon('arrow',24)}</span></button>`}
function today(d,s){
  const list=rows(d,s), active=list.filter(r=>r.status!=='cancelled'),next=E.upcoming(active,s.clock);
  const other=list.filter(r=>r.id!==next?.id);
  const local=s.calendarMode!=='live',pending=(d.timetable?.tasks||[]).filter(t=>!t.done),p=d.presentation||{};
  return `<header class="standard-heading"><h1>${esc(p.title||'日程')}</h1><p>${esc(s.date)} · ${active.length} 项安排</p></header>
    ${next?`<section class="standard-agenda"><h2>${next.start<=s.clock?'进行中':'接下来'}</h2>${course(next)}</section>`:'<p class="standard-empty">今天没有后续日程</p>'}
    <div class="sv-shortcuts">${button('本周日程','route','week')}${local?button('待办 '+pending.length,'route','tasks'):''}</div>
    ${p.showAgenda!==false&&other.length?`<section class="standard-agenda"><h2>其他安排</h2>${other.map(course).join('')}</section>`:''}
    ${local&&p.showTasks!==false&&pending.length?`<section class="standard-agenda"><h2>待办</h2>${taskList(d,s,3)}</section>`:''}
    <div class="sv-shortcuts standard-secondary">${local?button('日程管理','manage'):''}${d.pages?.length?button('自定义页面','route','custom'):''}</div>`;
}
function calendarContent(d,s){if(s.route==='custom'||s.route?.startsWith('page:'))return layout(d,s);if(s.route==='today')return today(d,s);if(s.route==='week'){const start=E.monday(s.date);return `<h1>本周课表</h1><div class="sv-shortcuts">${button('上一周','week','-7')}${button('回到今天','reset-date')}${button('下一周','week','7')}</div>${Array.from({length:7},(_,i)=>{const date=E.add(start,i),list=rows(d,s,date);return `<h2>${['周一','周二','周三','周四','周五','周六','周日'][i]} · ${date.slice(5)}</h2>${list.length?list.map(r=>`<div data-date="${date}">${course(r)}</div>`).join(''):'<p class="sv-empty">无课程</p>'}`}).join('')}`}
if(s.route==='tasks')return `<h1>作业与考试</h1>${button('添加事项','add-task')}${taskList(d,s)}`;
if(s.route==='detail'){const r=rows(d,s,s.detailDate||s.date).find(r=>r.id===s.detailId);return r?`<h1>${esc(r.title)}</h1><section class="sv-hero"><h2>${esc(r.start)} — ${esc(r.end)}</h2><p>${esc(r.location)}</p><p>${esc(r.teacher||'')}</p><p>${esc(r.notes||r.description||'暂无备注')}</p></section>${s.calendarMode==='live'?'<p>飞书只读日程</p>':button('编辑 / 调课 / 停课','edit-course',r.id)}${button('关联作业 / 考试','add-task',r.id)}`:'<p>课程已变更，请返回今日页面。</p>'}
return today(d,s)}
function app(d,s){const html=calendarContent(d,s);return s.route==='custom'||s.route?.startsWith('page:')?html:`<section class="standard-service standard-calendar" data-design-system="optical-v2">${html}</section>`;}
function layout(d,s){const page=d.pages?.find(p=>p.id===(s.route?.startsWith('page:')?s.route.slice(5):d.startPage));return `<div class="sv-layout" style="height:${page?.scrollHeight||800}px">${(page?.elements||d.elements||[]).map(e=>{const action=e.targetPage?(e.targetPage==='back'?'back':'page'):['detail','back','next'].includes(e.action)?e.action:'';let text=e.text;if(e.binding==='calendar'){const r=E.upcoming(rows(d,s),s.clock);text=r?`${r.start} ${r.title}\n${r.location}`:'暂无课程'}if(e.binding==='weather'&&s.weather)text=s.weather.current.temperature_2m+'°';if(e.binding==='caption')text=s.caption||'等待模拟字幕';const color=v=>/^#[0-9a-f]{3,8}$|^transparent$|^white$|^black$/i.test(v||'')?v:'transparent';return `<${action?'button':'div'} class="sv-layer" ${action?`data-action="${action==='page'||action==='detail'||action==='next'?'route':'back'}" data-arg="${action==='page'?'page:'+e.targetPage:action==='detail'?'today':'week'}"`:''} style="left:${Number(e.x)||0}px;top:${Number(e.y)||0}px;width:${Number(e.w)||100}px;height:${Number(e.h)||100}px;font-size:${Number(e.fontSize)||32}px;color:${color(e.color)};background:${color(e.background)};border-radius:${Number(e.radius)||0}px">${esc(text)}</${action?'button':'div'}>`}).join('')}</div>`}
function redditData(d,s){if(d.template==='reddit'&&s.reddit)return s.reddit;if(d.template==='video')return root.VideoHub.data(d,s);return (d.nodes||[]).map(n=>s.results?.[n.id]?.value?.data||s.results?.[n.id]?.value).find(v=>['reddit','content-feed'].includes(v?.type))}
function safeMedia(url){try{const u=new URL(url);return u.protocol==='https:'&&!u.username&&!u.password&&(!u.port||u.port==='443')&&(['i.redd.it','preview.redd.it','external-preview.redd.it','i.imgur.com','v.redd.it','a.thumbs.redditmedia.com','b.thumbs.redditmedia.com'].includes(u.hostname)||/\.(ytimg\.com|googlevideo\.com|fbcdn\.net|cdninstagram\.com|hdslb\.com|bilivideo\.com|xhscdn\.com|xiaohongshu\.com)$/.test('.'+u.hostname))?esc(u.href):''}catch{return ''}}
function postMedia(post,detail=false){const m=post.media||{},images=(m.images||[]).map(safeMedia).filter(Boolean),video=safeMedia(m.video),videoPage=safeMedia(m.videoPage);if(m.sensitive)return '<div class="sv-media-empty">敏感媒体预览已隐藏</div>';let result=detail&&video?`<figure class="sv-media-frame"><video controls playsinline preload="metadata" ${images[0]?'poster="'+images[0]+'"':''} src="${video}"></video><figcaption>${esc(m.videoAudio||'视频由原帖数据源提供')}</figcaption></figure>`:'';result+=images.slice(0,detail?8:1).map((url,i)=>`<figure aria-label="原帖配图" class="sv-media-frame ${detail?'detail':'thumb'}"><img src="${url}" alt="${esc(post.title)}${detail?' · 图片 '+(i+1):''}" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.closest('figure').classList.add('is-unavailable')"><figcaption class="sv-media-fallback">${G.icon('image',32)}图片暂未加载，可在原帖查看</figcaption>${!detail&&(video||videoPage)?'<span class="media-play">'+G.icon('play',30)+'</span>':''}</figure>`).join('');if(detail&&videoPage&&!video)result+=`<a class="sv-video-link" href="${/^https:\/\/([^/]+\.)?reddit.com\//.test(post.url)?esc(post.url):videoPage}" target="_blank" rel="noopener">${G.icon('play',28)}原帖含视频 · 在 Reddit 播放 ${G.icon('arrow',24)}</a>`;return result}
function sourceURL(value){try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password?esc(u.href):'#'}catch{return '#'}}
function redditView(d,s){if(d.template==='reddit'&&root.ContentStreams)return root.ContentStreams.redditRender(d,s,postMedia);const data=redditData(d,s),items=data?.items||[],store=d.redditState||{read:[],saved:[]};if(s.route==='reddit-detail'){const post=items.find(p=>p.id===s.postId);return post?`<div class="sv-post-meta">${G.icon(d.template==='video'?'play':'news',28)}<span>${d.template==='external'?'':'r/'}${esc(post.subreddit)}</span><span>${esc(post.author)}</span></div><h1 class="sv-post-title">${esc(post.title)}</h1>${postMedia(post,true)}<section class="sv-post-excerpt"><p>${esc(post.excerpt)}</p></section><div class="sv-post-actions">${button((store.saved.includes(post.id)?'✓ 已收藏':'＋ 收藏'),'reddit-save',post.id)}${post.score!=null?'<span>↑ '+esc(post.score)+'</span>':''}${post.comments!=null?'<span>◌ '+esc(post.comments)+'</span>':''}</div><a class="sv-source-link" href="${sourceURL(post.url)}" target="_blank" rel="noopener">阅读原帖与评论 ${G.icon('arrow',24)}</a><small>摘录与媒体来自数据源；非 AI 摘要。</small>`:'<p>帖子已不在本次结果中，请返回刷新。</p>'}const filtered=s.route==='saved'?items.filter(p=>store.saved.includes(p.id)):items;return `<div class="sv-feed-heading"><div><small class="sv-overline">COMMUNITY / LIVE</small><h1>${d.template==='external'?esc(d.name):'热帖速览'}<span class="sv-live-dot"></span></h1></div><span class="sv-app-mark reddit-mark">${G.icon('news',44)}</span></div><small class="sv-feed-source">${esc(data?.source)}${data?.stale?' · 读取失败，显示上次结果':data?.cached?' · 短时缓存':''} · ${data?.at?new Date(data.at*1000).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'}):''} 更新</small><div class="sv-shortcuts sv-feed-tabs">${button('最新读取','refresh')}${button('全部','route','today')}${button('收藏 '+store.saved.length,'route','saved')}</div><div class="sv-feed">${filtered.map((post,i)=>`<article class="sv-post"><button class="sv-post-open" data-action="reddit-detail" data-arg="${esc(post.id)}">${postMedia(post)}<span class="sv-post-copy"><small>${d.template==='external'?'':'r/'}${esc(post.subreddit)} <span class="sv-read-state">${store.read.includes(post.id)?'已读':'NEW'}</span></small><strong>${esc(post.title)}</strong><span class="sv-post-footer"><span>${esc(post.author)}</span>${post.score!=null?'<b>↑ '+esc(post.score)+'</b>':G.icon('arrow',22)}</span></span></button></article>`).join('')||'<p>此列表暂无帖子。</p>'}</div><details class="sv-data-note"><summary>数据源与媒体说明</summary><small>${esc(data?.limitations||'')}${data?.stale?'<br>上次读取：'+esc(new Date(data.at*1000).toLocaleString())+' · '+esc(data.cacheReason):''}</small></details>`}

  const conditions = {0:'晴',1:'大部晴朗',2:'多云',3:'阴',45:'雾',48:'雾凇',51:'毛毛雨',53:'毛毛雨',55:'强毛毛雨',56:'冻毛毛雨',57:'强冻毛毛雨',61:'小雨',63:'中雨',65:'大雨',66:'冻雨',67:'强冻雨',71:'小雪',73:'中雪',75:'大雪',77:'雪粒',80:'阵雨',81:'阵雨',82:'强阵雨',85:'阵雪',86:'强阵雪',95:'雷暴',96:'雷暴伴冰雹',99:'强雷暴伴冰雹'};
  const degrees = v => v == null ? '—' : esc(v) + '°';
  const percent = v => v == null ? '—' : esc(v) + '%';
  const condition = v => conditions[v] || '—';

  function weatherRows(weather, hourly) {
    const values = weather[hourly ? 'hourly' : 'daily'];
    return (values?.time || [])
      .map((time, index) => ({time, index}))
      .filter(({time}) => !hourly || time >= weather.current.time)
      .slice(0, hourly ? 24 : 7)
      .map(({time, index: i}) => {
        const code = values.weather_code?.[i];
        const label = hourly ? time.slice(11, 16) : i === 0 ? '今天' : time.slice(5).replace('-', '/');
        const reading = hourly ? degrees(values.temperature_2m?.[i]) : `${degrees(values.temperature_2m_min?.[i])} / ${degrees(values.temperature_2m_max?.[i])}`;
        const rain = percent((hourly ? values.precipitation_probability : values.precipitation_probability_max)?.[i]);
        return `<li><time datetime="${esc(time)}">${esc(label)}</time>${G.weather(code, !hourly || values.is_day?.[i] !== 0, 30)}<span>${condition(code)}</span><b>${reading}</b>${hourly ? `<small>降雨 ${rain}</small>` : ''}</li>`;
      }).join('');
  }

  function forecast(weather, hourly) {
    const title = hourly ? '24 小时预报' : '七天预报';
    const content = weatherRows(weather, hourly);
    return `<section class="weather-app weather-forecast standard-service" data-design-system="optical-v2" tabindex="0" data-focus-scroll="weather-${hourly?'hourly':'daily'}" data-focus-default aria-label="${title}">
      <h1>${title}</h1>
      ${content ? `<ul class="weather-forecast-list">${content}</ul>` : '<p>暂无预报</p>'}
    </section>`;
  }

// Adapted from cherrychocolate/Beeper-Style, GlassesSurfaces.jsx and CanvasEffects.jsx.
// Keep the original 01 sky palette, volumetric cloud and arc drawing math.
function skyGradient(mood) {
  if (mood === 'evening') return 'linear-gradient(174deg, rgba(102,108,144,0.88) 0%, rgba(168,128,126,0.88) 38%, rgba(232,146,84,0.92) 72%, rgba(246,144,58,0.95) 100%)';
  if (mood === 'night') return 'linear-gradient(174deg, rgba(46,60,96,0.78) 0%, rgba(62,78,118,0.74) 55%, rgba(82,100,144,0.72) 100%)';
  if (mood === 'storm') return 'linear-gradient(174deg, rgba(64,82,118,0.88) 0%, rgba(44,62,102,0.88) 54%, rgba(36,52,90,0.90) 100%)';
  return 'linear-gradient(174deg, rgba(94,178,248,0.90) 0%, rgba(46,144,242,0.92) 55%, rgba(28,114,232,0.94) 100%)';
}

function StormCloudCanvas(canvas,variant,progress){
 const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
 const storm=variant==='storm'&&!reduced;
 const targetRef={current:Math.max(.08,Math.min(.92,progress))},currentRef={current:progress};

    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    let raf = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      const rect = {width:canvas.clientWidth,height:canvas.clientHeight};
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    };
    resize();
    const ro = new ResizeObserver(()=>{resize();if(reduced)draw(0)});
    ro.observe(canvas);

    // Pre-defined multi-lobe volumetric cumulus puff cluster (upper-right sky like Diana's Gdańsk shot)
    const puffs = [
      { ox: 0.62, oy: 0.20, rx: 0.26, ry: 0.14, speed: 0.12, phase: 0.0, alpha: 0.42 },
      { ox: 0.78, oy: 0.16, rx: 0.30, ry: 0.17, speed: 0.09, phase: 1.3, alpha: 0.50 },
      { ox: 0.50, oy: 0.25, rx: 0.20, ry: 0.11, speed: 0.15, phase: 2.1, alpha: 0.34 },
      { ox: 0.90, oy: 0.24, rx: 0.25, ry: 0.14, speed: 0.10, phase: 3.4, alpha: 0.38 },
      { ox: 0.68, oy: 0.28, rx: 0.22, ry: 0.12, speed: 0.13, phase: 4.6, alpha: 0.30 },
    ];

    let nextFlashAt = 0.9;
    let flashPeakAt = -10;

    const draw = (nowMs) => {
      const t = nowMs / 1000;
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      let flashIntensity = 0;
      if (storm) {
        if (t > nextFlashAt) {
          flashPeakAt = t;
          nextFlashAt = t + 3.0 + Math.sin(t * 7.3) * 0.9;
        }
        const dt = t - flashPeakAt;
        if (dt >= 0 && dt < 0.55) {
          // Realistic double-strike lightning envelope
          const s1 = Math.exp(-Math.pow((dt - 0.06) / 0.055, 2));
          const s2 = 0.75 * Math.exp(-Math.pow((dt - 0.22) / 0.08, 2));
          flashIntensity = Math.min(1, s1 + s2);
        }
      }

      // Dynamic sky flash illumination when lightning strikes
      if (flashIntensity > 0.01) {
        const g = ctx.createRadialGradient(w * 0.74, h * 0.36, 0, w * 0.74, h * 0.36, w * 0.85);
        g.addColorStop(0, `rgba(225, 238, 255, ${(flashIntensity * 0.42).toFixed(3)})`);
        g.addColorStop(0.55, `rgba(148, 184, 255, ${(flashIntensity * 0.18).toFixed(3)})`);
        g.addColorStop(1, 'rgba(148, 184, 255, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }

      // Soft volumetric cumulus cloud bank drifting gently
      for (const p of puffs) {
        const cx = (p.ox + Math.sin(t * p.speed + p.phase) * 0.032) * w;
        const cy = (p.oy + Math.cos(t * p.speed * 0.7 + p.phase) * 0.012) * h;
        const rad = Math.max(p.rx * w, p.ry * h);
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(1, p.ry / p.rx);
        const cg = ctx.createRadialGradient(0, -rad * 0.14, rad * 0.06, 0, 0, rad);
        const lum = storm ? Math.round(188 + flashIntensity * 65) : 255;
        const baseAlpha = storm ? p.alpha * (0.68 + flashIntensity * 0.55) : p.alpha;
        cg.addColorStop(0, `rgba(${lum}, ${lum + (storm ? 8 : 0)}, 255, ${baseAlpha.toFixed(3)})`);
        cg.addColorStop(0.52, `rgba(${lum - 24}, ${lum - 14}, 244, ${(baseAlpha * 0.48).toFixed(3)})`);
        cg.addColorStop(1, 'rgba(210, 224, 245, 0)');
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.arc(0, 0, rad, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Stylized pale-gold glowing lightning bolt on the right during storm state (Diana Larussa style)
      if (storm) {
        const boltAlpha = 0.24 + flashIntensity * 0.76;
        ctx.save();
        ctx.translate(w * 0.76, h * 0.38);
        const sc = Math.min(w, h) / 300;
        ctx.scale(sc, sc);
        ctx.shadowColor = `rgba(254, 240, 138, ${(0.55 + flashIntensity * 0.45).toFixed(2)})`;
        ctx.shadowBlur = (16 + flashIntensity * 26) * dpr;
        ctx.fillStyle = `rgba(254, 243, 182, ${boltAlpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(6, -34);
        ctx.lineTo(-16, 4);
        ctx.lineTo(-1, 4);
        ctx.lineTo(-8, 36);
        ctx.lineTo(18, -4);
        ctx.lineTo(3, -4);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      if (!reduced) raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
}
function CelestialArcCanvas(canvas,variant,progress){
 const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
 const storm=variant==='storm'&&!reduced;
 const targetRef={current:Math.max(.08,Math.min(.92,progress))},currentRef={current:progress};

    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    let raf = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      const rect = {width:canvas.clientWidth,height:canvas.clientHeight};
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    };
    resize();
    const ro = new ResizeObserver(()=>{resize();if(reduced)draw(0)});
    ro.observe(canvas);

    const draw = (nowMs) => {
      const tSec = nowMs / 1000;
      // Smooth spring-like interpolation toward target progress
      currentRef.current += (targetRef.current - currentRef.current) * 0.12;
      const p = currentRef.current;

      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      // Quadratic horizon arc spanning bottom-left to bottom-right
      const x0 = w * 0.12, y0 = h * 1.06;
      const cx = w * 0.50, cy = h * 0.04;
      const x1 = w * 0.88, y1 = h * 1.06;

      // Soft diffused wide orbital arc fading downward
      const arcGrad = ctx.createLinearGradient(0, h * 0.42, 0, h);
      const isNight = variant === 'night';
      const isEvening = variant === 'evening';
      arcGrad.addColorStop(0, isNight ? 'rgba(235, 242, 255, 0.52)' : isEvening ? 'rgba(255, 240, 212, 0.68)' : 'rgba(255, 255, 255, 0.78)');
      arcGrad.addColorStop(0.7, isNight ? 'rgba(195, 210, 240, 0.16)' : 'rgba(255, 255, 255, 0.24)');
      arcGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');

      ctx.save();
      ctx.lineCap = 'round';
      ctx.strokeStyle = arcGrad;
      ctx.lineWidth = Math.max(8, h * 0.085);
      ctx.shadowColor = isNight ? 'rgba(220, 234, 255, 0.35)' : 'rgba(255, 255, 255, 0.45)';
      ctx.shadowBlur = 12 * dpr;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(cx, cy, x1, y1);
      ctx.stroke();
      ctx.restore();

      // Exact quadratic Bezier point for Sun/Moon orb
      const ox = (1 - p) * (1 - p) * x0 + 2 * (1 - p) * p * cx + p * p * x1;
      const oy = (1 - p) * (1 - p) * y0 + 2 * (1 - p) * p * cy + p * p * y1;
      const breathe = 1 + Math.sin(tSec * 2.1) * 0.04;
      const orbR = Math.max(9, h * 0.095);

      // Wide atmospheric light scatter halo
      const haloR = orbR * 3.8 * breathe;
      const halo = ctx.createRadialGradient(ox, oy, orbR * 0.25, ox, oy, haloR);
      if (isNight) {
        halo.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
        halo.addColorStop(0.28, 'rgba(218, 232, 255, 0.52)');
        halo.addColorStop(1, 'rgba(218, 232, 255, 0)');
      } else if (isEvening) {
        halo.addColorStop(0, 'rgba(255, 252, 235, 1)');
        halo.addColorStop(0.26, 'rgba(255, 206, 118, 0.72)');
        halo.addColorStop(0.62, 'rgba(255, 152, 62, 0.24)');
        halo.addColorStop(1, 'rgba(255, 140, 50, 0)');
      } else {
        halo.addColorStop(0, 'rgba(255, 246, 178, 1)');
        halo.addColorStop(0.28, 'rgba(255, 214, 72, 0.78)');
        halo.addColorStop(0.62, 'rgba(255, 198, 56, 0.22)');
        halo.addColorStop(1, 'rgba(255, 198, 56, 0)');
      }
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(ox, oy, haloR, 0, Math.PI * 2);
      ctx.fill();

      // Bright luminous orb core
      ctx.fillStyle = isNight ? '#FFFFFF' : isEvening ? '#FFF9EB' : '#FFE875';
      ctx.beginPath();
      ctx.arc(ox, oy, orbR, 0, Math.PI * 2);
      ctx.fill();

      if (!reduced) raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
}

if(root.customElements&&!customElements.get('beeper-sky')){
 customElements.define('beeper-sky',class extends HTMLElement{
  connectedCallback(){
   const canvas=document.createElement('canvas');this.replaceChildren(canvas);
   const render=this.hasAttribute('arc')?CelestialArcCanvas:StormCloudCanvas;
   this.stop=render(canvas,this.dataset.mood,Number(this.dataset.progress));
  }
  disconnectedCallback(){this.stop?.();}
 });
}
function atmosphere(d,s,compact){
 const w=s.weather,c=w.current,days=w.daily||{},day=c.time?.slice(0,10)||s.date||'';
 const index=Math.max(0,days.time?.indexOf(day)??0);
 const clock=c.time?.slice(11,16)||s.clock||'';
 const rise=days.sunrise?.[index]?.slice(11,16),set=days.sunset?.[index]?.slice(11,16);
 const minutes=t=>t?Number(t.slice(0,2))*60+Number(t.slice(3)):NaN;
 const now=minutes(clock),a=minutes(rise),b=minutes(set);
 const code=Number(c.weather_code);
 const storm=[65,67,82,95,96,99].includes(code);
 const mood=storm?'storm':Math.abs(now-b)<=42?'evening':c.is_day===0||now<a||now>b?'night':'day';
 const ratio=mood==='night'?((now-b+1440)%1440)/(1440-b+a):(now-a)/(b-a);
 const progress=Number.isFinite(ratio)?Math.max(.08,Math.min(.92,ratio)):.5;
 const sky=skyGradient(mood),city=esc(w.location?.name||d.runtimeConfig?.locationName||'天气');
 const date=day?Number(day.slice(5,7))+'月'+Number(day.slice(8,10))+'日':'';
 const high=degrees(days.temperature_2m_max?.[index]),low=degrees(days.temperature_2m_min?.[index]);
 const alert=typeof w.alert==='string'?w.alert:storm?condition(code):'';
 const region=[w.location?.admin1,w.location?.country].filter(Boolean).map(esc).join(' · ');
 const block=`<div class="atmo-hero" data-mood="${mood}" style="--sky:${sky}">
 <beeper-sky aria-hidden="true" data-mood="${mood}"></beeper-sky>
 <div class="atmo-top"><div>${city}<small>${compact?condition(code):region}</small></div><time>${esc(clock)}<br>${esc(date)}</time></div>
 <div class="atmo-number"><strong class="standard-widget-value">${c.temperature_2m==null?'—':esc(Math.round(c.temperature_2m))}</strong><span>°C</span></div>
 ${alert?'<div class="atmo-alert">'+esc(alert)+'</div>':compact?`<div class="atmo-meta">最高 ${high} · 最低 ${low}</div>`:`<div class="atmo-meta"><span>${condition(code)} · 体感 ${degrees(c.apparent_temperature)}</span><span>H ${high} · L ${low}</span></div>`}
 </div>`;
 if(compact==='arc')return `<div class="atmo-arc" style="--sky:${sky}"><beeper-sky arc aria-hidden="true" data-mood="${mood}" data-progress="${progress}"></beeper-sky><div class="atmo-meta"><span>${city} · ${condition(code)}<br>日出 ${esc(rise||'—')} — 日落 ${esc(set||'—')}</span><span>${degrees(c.temperature_2m)}</span></div></div>`;
 if(compact)return block;
 return block+`<div class="atmo-arc" style="--sky:${sky}"><beeper-sky arc aria-hidden="true" data-mood="${mood}" data-progress="${progress}"></beeper-sky>
 <div class="atmo-meta"><span>日出 ${esc(rise||'—')} — 日落 ${esc(set||'—')}</span><span>UVI ${esc(days.uv_index_max?.[index]??'—')} · 风速 ${esc(c.wind_speed_10m??'—')} km/h</span></div></div>`;
}
function ranges(w){
 const d=w.daily||{},rows=(d.time||[]).map((time,i)=>({time,lo:d.temperature_2m_min?.[i],hi:d.temperature_2m_max?.[i],code:d.weather_code?.[i]})).filter(r=>Number.isFinite(r.lo)&&Number.isFinite(r.hi)).slice(0,7);
 const min=Math.min(...rows.map(r=>r.lo)),max=Math.max(...rows.map(r=>r.hi)),span=Math.max(1,max-min);
 return rows.map(({time,lo,hi,code},i)=>`<span class="atmo-day"><span>${i===0?'今天':i===1?'明天':esc(time.slice(5).replace('-','/'))}</span>${G.weather(code,true,24)}<span>${degrees(Math.round(lo))}</span><i><b style="left:${100*(lo-min)/span}%;width:${Math.max(1,100*(hi-lo)/span)}%"></b></i><span>${degrees(Math.round(hi))}</span></span>`).join('');
}
  function weatherView(d,s){
    const {weather:w,route,lastRefreshError,updatedAt,refreshing}=s;
    const c = w?.current;
    if (!c) return '<section class="standard-service" data-design-system="optical-v2"><h1>天气</h1><p>暂无天气数据，请检查位置或稍后重试。</p></section>';
    if (route === 'weather-hourly' || route === 'weather-daily') return forecast(w, route === 'weather-hourly');
    const daily = w.daily || {};
    return `<section class="weather-app atmo-window standard-service" data-design-system="optical-v2" data-style="01">
      ${atmosphere(d,s,false)}
      <button class="atmo-week" data-action="route" data-arg="weather-daily" data-focus-default><span>未来七日预报</span>${ranges(w)}</button>
      <div class="atmo-actions"><button data-action="route" data-arg="weather-hourly">24 小时预报</button><span>湿度 ${percent(c.relative_humidity_2m)}</span><button data-action="refresh" ${refreshing?'disabled':''}>刷新</button></div>
      ${s.weatherSource?.includes('模拟') ? '<small>模拟天气</small>' : ''}
      ${lastRefreshError ? `<small role="status">刷新失败${updatedAt ? ' · 上次更新 ' + esc(new Date(updatedAt).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})) : ''}</small>` : ''}
    </section>`;
  }

function generic(d,s){
 const html=genericBody(d,s);
 if(['weather','video','reddit','external'].includes(d.template)||s.route==='custom'||s.route?.startsWith('page:'))return html;
 return '<section class="standard-service" data-design-system="optical-v2">'+html+'</section>';
}
function genericBody(d,s){if(d.template==='video')return root.VideoHub.render(d,s);if(['reddit','external'].includes(d.template))return redditView(d,s);if(d.template==='weather')return weatherView(d,s);const data=s.weather;if(s.route==='detail'&&data)return `<h1>天气详情</h1><p>${esc(s.weatherSource)}</p>${data.daily?.time?.map((date,i)=>`<section class="sv-hero"><h2>${esc(date)}</h2><p>${esc(data.daily.temperature_2m_min[i])}° — ${esc(data.daily.temperature_2m_max[i])}°</p></section>`).join('')||'<p>此模拟数据未提供多日预报，请切换实时天气来源。</p>'}`;return `<h1>${esc(d.presentation?.title||d.name)}</h1>${data?`<section class="sv-hero"><h1>${esc(data.current?.temperature_2m)}°</h1><p>湿度 ${esc(data.current?.relative_humidity_2m)}%</p><small>${esc(data.current?.time)} · ${esc(s.weatherSource||'数据快照')}</small></section>`:''}${(d.elements||[]).map(e=>`<section class="sv-custom" style="font-size:${Math.min(64,Math.max(20,Number(e.fontSize)||32))}px"><p>${esc(e.binding==='date'?new Intl.DateTimeFormat('zh-CN-u-ca-chinese',{timeZone:'Asia/Shanghai',dateStyle:'full'}).format(new Date(s.date+'T12:00:00+08:00')):e.binding==='caption'?s.caption||'等待模拟字幕':e.binding==='weather'&&data?`${data.current.temperature_2m}° · ${data.current.time}`:e.text)}</p>${e.action==='detail'?button('查看详情','route','detail'):e.action==='back'?button('返回','back'):''}</section>`).join('')}`}
function widget(d,s,w){const size=w.size||'small',isCalendar=d.template==='calendar',next=E.upcoming(rows(d,s),s.clock);let content='',kind=d.template;
if(d.template==='weather'){
  const data=s.weather,c=data?.current;
  const title=w.kind==='forecast'?'未来天气':w.kind==='hourly'?'小时预报':'天气';
  kind=w.kind==='forecast'?'forecast':w.kind==='hourly'?'hourly':'weather';
  const top=(name,glyph)=>`<header class="standard-widget-head"><small>${esc(name)}</small>${glyph}</header>`;
  if(!c){content=top(title,G.icon('sun',32))+'<p>暂无天气数据</p>';}
  else if(kind==='forecast'||kind==='hourly'){
    const forecast=data[kind==='hourly'?'hourly':'daily'];
    const items=(forecast?.time||[]).map((time,i)=>({time,i})).filter(({time})=>kind!=='hourly'||time>=c.time).slice(0,size==='small'?2:size==='medium'?3:5);
    content=top(title,G.icon(kind==='hourly'?'clock':'sun',32))+`<ul class="standard-widget-list">${items.length?items.map(({time,i})=>`<li><time datetime="${esc(time)}">${esc(kind==='hourly'?time.slice(11,16):i===0?'今天':time.slice(5).replace('-','/'))}</time><strong>${kind==='hourly'?degrees(forecast.temperature_2m?.[i]):degrees(forecast.temperature_2m_min?.[i])+' / '+degrees(forecast.temperature_2m_max?.[i])}</strong></li>`).join(''):'<li><span>暂无预报</span></li>'}</ul>`;
  }else{
    content=atmosphere(d,s,size==='large'?'arc':true);
  }
}
else if(w.kind==='tasks'){kind='tasks';const tasks=d.timetable?.tasks||[],done=tasks.filter(t=>t.done).length;content=`<div class="widget-tasks-heading"><small>待办</small>${G.ring(tasks.length?done/tasks.length:0,(tasks.length-done)+'',size==='small'?90:64)}</div>${size==='small'?'<b class="widget-task-count" aria-label="'+(tasks.length-done)+' 项待处理">待完成</b>':tasks.filter(t=>!t.done).slice(0,size==='large'?4:1).map(t=>`<div class="widget-task"><button data-action="task" data-arg="${esc(t.id)}" aria-label="${t.done?'取消完成':'完成'} ${esc(t.title)}">${t.done?G.icon('check',28):'<span class="task-check-circle"></span>'}</button><span>${esc(t.title)}</span></div>`).join('')||'<p>暂无待办</p>'}`}
else if(['reddit','external','video'].includes(d.template)){const post=redditData(d,s)?.items?.[0],image=safeMedia(post?.media?.images?.[0]);content=`<div class="widget-reddit-label">${G.icon(d.template==='video'?'play':'news',28)}<small>${d.template==='video'?esc(post?.sourcePlatform==='bilibili'?'哔哩哔哩':'YouTube'):d.template==='external'?esc(post?.sourcePlatform||d.name):'r/'+esc(post?.subreddit||'Reddit')}</small></div>${image?'<img class="widget-reddit-image" src="'+image+'" alt="原帖配图" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.display=\'none\'">':''}<strong class="widget-post-title">${esc(post?.title||(d.template==='video'?'打开视频列表':'等待读取热帖'))}</strong>`}
else if(isCalendar){
  const list=rows(d,s).filter(r=>r.status!=='cancelled').sort((a,b)=>a.start.localeCompare(b.start));
  const current=list.find(r=>r.start<=s.clock&&r.end>s.clock);
  const upcoming=list.find(r=>r.start>s.clock),nearest=current||upcoming;
  kind='schedule';
  const row=r=>`<li class="${r.id===current?.id?'is-current':r.id===upcoming?.id?'is-upcoming':''}"><time>${esc(r.start)}</time><strong>${esc(r.title)}${r.id===current?.id?'<small class="standard-badge">进行中</small>':r.id===upcoming?.id?'<small class="standard-badge">即将开始</small>':''}</strong></li>`;
  content=`<header class="standard-widget-head"><small>${size==='large'?'今日日程':'下一项日程'}</small>${G.icon('calendar',32)}</header>
    ${size==='large'?(list.length?`<ul class="standard-widget-list">${list.map(row).join('')}</ul>`:'<p>今天没有日程</p>'):nearest?`<strong class="standard-widget-title">${esc(nearest.title)}</strong><span class="standard-widget-subtitle">${esc(nearest.start)}${nearest.end?' – '+esc(nearest.end):''}</span><small>${current?'进行中':'接下来'}</small>`:'<p>今天没有后续日程</p>'}`;
}

else content=`${G.icon('cube',56)}<strong>${esc(d.name)}</strong><small>服务摘要</small>`;
return `<article class="sv-widget ${size} widget-${kind} standard-widget" data-design-system="optical-v2" data-widget="${esc(w.id)}" role="button" tabindex="0" data-action="open-window" aria-label="${esc(d.template==='weather'?({forecast:'未来天气',hourly:'小时预报'})[kind]||'天气':kind==='schedule'?(size==='large'?'今日日程':'下一项日程'):d.name)}">${content}</article>`}

function widgets(items){const seen=new Set();return (items||[]).filter(w=>{const key=JSON.stringify([w.kind||'schedule',w.size||'small',w.variant||w.style||'']);if(seen.has(key))return false;seen.add(key);return true})}
function render(d,s){const selected=R.surfaces(d),out={...selected};if(s.steps?.length){const passed=id=>s.steps.some(x=>x.atomId===id&&x.status==='passed');out.widget=out.widget&&(passed('O07')||passed('O03'));out.window=out.window&&(passed('O08')||passed('O03'));out.voice=out.voice&&passed('O09')}const active=['ready','failed'].includes(s.status),p=d.presentation||{};const style=`--sv-accent:${/^#[0-9a-f]{6}$/i.test(p.accent||'')?p.accent:'#e43b32'};--sv-font:${Math.min(40,Math.max(26,Number(p.fontSize)||32))}px`;const wrap=(id,title,html)=>`<section class="sv-pane ${s.focus===id?'focused':''}"><header>${button(title,'focus',id)}<small>600 × 800</small></header><div class="sv-viewport"><div class="sv-screen" style="${style}"><div class="sv-system"><span>${esc(s.clock)}</span><span>◉　▰</span></div>${html}</div></div></section>`;const unavailable=label=>`<div class="sv-idle"><h2>${label}</h2><p>${s.status==='stopped'?'服务已停止，业务数据保留':s.status==='paused'?'服务已暂停':s.status==='failed'?'上游执行失败，请查看错误并重试':'运行后显示服务数据'}</p></div>`;return `<div class="sv-surfaces">${wrap('watch','系统表盘',`<div class="sv-clock">${G.dotTime(s.clock)}</div><p>${esc(s.date)}</p>${button('打开看板中心','focus','dashboard')}${active&&out.window?button(d.name,'open-window'):''}<small>静态环境背景 · 软件模拟</small>`)}${wrap('dashboard','看板中心',active&&out.widget?`<h1>看板</h1><div class="sv-widget-grid">${widgets(s.widgets).map(w=>widget(d,s,w)).join('')}</div>${!s.widgets?.length?'<p>尚未添加 Widget</p>':''}`:unavailable(selected.widget?'Widget 等待运行结果':'未选择 Widget 输出'))}${wrap('window','独立应用窗口',(active&&out.window||d.template==='video'&&selected.window)?`<nav>${button('‹ 返回','back')}${button('今日首页','route','today')}${button('收起','focus','dashboard')}</nav>${d.template==='calendar'?app(d,s):generic(d,s)}`:unavailable(selected.window?'应用等待运行结果':'未选择独立窗口输出'))}${wrap('voice','语音助手',active&&out.voice?`<h1>有什么可以帮你？</h1><p>文字代替 ASR · 规则演示</p><div class="sv-answer">${esc(s.answer||(d.template==='reddit'?'输入“今天有什么热帖”，查看本次获取的帖子标题。':'支持：今天的课、下一节课、待办、打开课表。'))}</div><form data-voice><label>模拟语音输入<input name="utterance" aria-label="模拟语音输入" required placeholder="今天有哪些课？"></label><button>发送</button></form>${button('打开服务','open-window')}<small>播报状态：${s.speaking?'模拟喇叭播放中':'空闲'} · 字幕同步显示</small>`:unavailable(selected.voice?'语音等待运行结果':'未选择语音助手容器'))}</div>`}
function answer(d,s,text){if(d.template==='reddit'){const items=redditData(d,s)?.items||[];return items.length?items.slice(0,3).map(p=>p.title).join('；'):'尚未读取帖子，请先运行服务'}if(/打开/.test(text))return '正在打开服务窗口';if(/待办|作业|考试/.test(text)){const tasks=(d.timetable?.tasks||[]).filter(t=>!t.done);return tasks.length?tasks.map(t=>t.title+'，'+t.due.replace('T',' ')).join('；'):'目前没有未完成的作业或考试'}const list=rows(d,s).filter(r=>r.status!=='cancelled');if(/下一|接下来/.test(text)){const next=E.upcoming(list,s.clock);return next?`${next.start} ${next.title}，${next.location||'地点未填写'}`:'今天没有下一节课'}if(/今天|课程|课表/.test(text))return list.length?list.map(r=>r.start+' '+r.title).join('；'):'今天没有课程';return '此模拟器支持“今天的课”“下一节课”“待办”“打开课表”；其他问题尚未接入模型理解。'}
root.ServiceSurfaces={render,rows,answer,widgets,weatherMini:(d,s)=>atmosphere(d,s,true)};
})(globalThis);
