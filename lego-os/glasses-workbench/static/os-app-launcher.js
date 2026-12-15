/* Fixed rows with geometric direction-key navigation. */
(function () {
  const icons = {
    weather:'weather.svg', reddit:'reddit.png', youtube:'youtube-mark.svg', bilibili:'bilibili.svg'
  };
  const glyphs = {calendar:'calendar',video:'play',external:'link',custom:'grid','meeting-captions':'voice','meeting-translation':'voice'};
  const labels = {weather:'天气',calendar:'课表',reddit:'Reddit',youtube:'GlassTube'};
  const previews = [
    ['地图','pin'],['相册','image'],['时钟','clock'],
    ['音乐','play'],['备忘','book'],['录音','voice'],['待办','check'],
    ['智能家居','home'],['提醒','bell'],['快捷指令','bolt'],
    ['文件','cube'],['连接','link'],['工具','grid'],['航班','arrow'],
    ['联系人','voice'],['发现','sun'],['睡眠','moon'],['实时雨况','rain']
  ];
  const rowsPerPage=3;
  const collator=new Intl.Collator('zh-Hans-CN-u-co-pinyin',{numeric:true,sensitivity:'base'});
  let pageIndex=0,layoutKey='';
  let recents=[];
  try{
    const saved=JSON.parse(localStorage.getItem('lego-launcher-recents'));
    if(Array.isArray(saved))recents=saved.filter(id=>typeof id==='string').slice(0,20);
  }catch{}
  const groupSettings=()=>osData.settings.launcherGroups;

  function catalog() {
    const installed=osInstalled();
    const calendars=installed.filter(app=>app.release.snapshot.template==='calendar');
    const calendar=calendars.find(app=>app.release.snapshot.runtimeConfig?.calendarMode==='live') || calendars[0];
    const apps=installed.filter(app=>app.release.snapshot.template!=='calendar'||app===calendar);
    const real=apps.map(({id,release})=>{
      const doc=release.snapshot;
      const youtube=doc.nodes?.some(node=>node.atomId==='C_YOUTUBE_SEARCH');
      const template=youtube ? 'youtube' : doc.template;
      const kind=Object.hasOwn(icons,template)||Object.hasOwn(glyphs,template) ? template : 'custom';
      const shortName=release.name.split(' · ')[0].trim().split(/\s+/).slice(0,2).join(' ');
      return {id,kind,glyph:glyphs[kind],name:labels[kind] || (release.mode==='prototype' ? '原型' : shortName)};
    });
    for (const entry of window.LegoHandoffs?.entries || []) {
      real.push({...entry,glyph:icons[entry.id]?undefined:entry.glyph,kind:entry.id,systemPage:entry.id});
    }
    if(window.LegoReader && !real.some(a=>a.id==='reader'))real.push({...LegoReader.entry,kind:'reader',systemPage:'reader'});
    return real;
  }

  function recordRecent(id){
    recents=[id,...recents.filter(other=>other!==id)].slice(0,20);
    try{localStorage.setItem('lego-launcher-recents',JSON.stringify(recents));}catch{}
  }
  const launch=osLaunch;
  osLaunch=function(id,...args){
    if(osInstalled().some(app=>app.id===id))recordRecent(id);
    return launch.call(this,id,...args);
  };
  const navigate=osNavigate;
  osNavigate=function(id,...args){
    if(osData&&catalog().some(app=>app.systemPage===id))recordRecent(id);
    return navigate.call(this,id,...args);
  };

  function configuredGroups(apps){
    const saved=groupSettings();
    if(Array.isArray(saved))return saved;
    return [
      {id:'video',name:'视频',members:apps.filter(app=>['youtube','bilibili','video'].includes(app.kind)).map(app=>app.id)},
      {id:'social',name:'社交',members:apps.filter(app=>['reddit','chat'].includes(app.kind)).map(app=>app.id)}
    ].filter(group=>group.members.length>=2);
  }

  function visibleGroups(apps){
    const entries=new Map(apps.map(app=>[app.id,app]));
    const used=new Set();
    return configuredGroups(apps).flatMap(group=>{
      const members=[...new Set(group.members)].map(id=>entries.get(id)).filter(app=>app&&!used.has(app.id));
      if(members.length<2)return [];
      for(const member of members)used.add(member.id);
      return [{...group,members}];
    });
  }

  function sorted(entries){
    return entries.sort((a,b)=>collator.compare(a.name,b.name)||collator.compare(a.id,b.id));
  }

  function entriesWithGroups(apps){
    const groups=visibleGroups(apps);
    const grouped=new Set(groups.flatMap(group=>group.members.map(app=>app.id)));
    const entries=apps.filter(app=>!grouped.has(app.id));
    return sorted(entries.concat(groups.map(group=>({
      id:group.id,name:group.name,kind:'folder',folder:group
    }))));
  }

  function icon(app){
    const graphic=app.glyph?GlassGraphics.icon(app.glyph,62):
      `<img src="/app-icons/${icons[app.kind]}" alt="" decoding="async">`;
    return `<span class="os-app-disc orb-${app.kind}"><span class="os-app-orb-icon">${graphic}</span></span>`;
  }

  function appButton(app,row,column,lane,first){
    const mark=app.folder?
      `<span class="os-app-disc os-folder-preview" aria-hidden="true">${app.folder.members.slice(0,4).map(icon).join('')}</span>`:
      icon(app);
    const destination=app.folder?`data-app-folder="${esc(app.id)}"`:
      app.systemPage?`data-page="${esc(app.systemPage)}"`:`data-launch="${esc(app.id)}"`;
    return `<button type="button" class="os-app-orb" ${destination} data-focus-id="launcher:${lane}:${esc(app.id)}"
      data-app-row="${row}" data-app-column="${column}" aria-label="${esc(app.name)}"
      ${app.preview?'data-preview-app':''} ${first?'data-focus-default':''}>
      ${mark}<span class="os-app-name">${esc(app.name)}</span>
    </button>`;
  }

  function next(items,id,direction){
    const orbs=items.filter(item=>item.el.matches('.os-app-orb'));
    const selected=orbs.find(item=>item.id===id);
    if(!selected)return orbs[0]?.el;
    const row=Number(selected.el.dataset.appRow),column=Number(selected.el.dataset.appColumn);
    if(direction==='left'||direction==='right'){
      const target=column+(direction==='left'?-1:1);
      return orbs.find(item=>Number(item.el.dataset.appRow)===row&&Number(item.el.dataset.appColumn)===target)?.el;
    }
    const step=direction==='up'?-1:1;
    const candidates=orbs.filter(item=>Number(item.el.dataset.appRow)===row+step);
    if(candidates.length)return candidates.reduce((best,item)=>Math.abs(item.x-selected.x)<Math.abs(best.x-selected.x)?item:best).el;
    if(selected.el.closest('.os-app-folder-panel'))return;
    if(step<0&&pageIndex===0&&osPage==='center'){
      return items.find(item=>item.el.hasAttribute('data-launcher-groups'))?.el;
    }
    showPage(pageIndex+step,step,selected.x);
  }

  function showPage(index,step,x){
    const cluster=document.querySelector('.os-app-cluster');
    if(!cluster||index<0||index>=Number(cluster.dataset.appPages))return;
    pageIndex=index;
    renderOS();
    const rows=[...document.querySelectorAll('.os-app-row')].filter(row=>row.querySelector('.os-app-orb'));
    const row=step>0?rows[0]:rows.at(-1);
    const buttons=[...row.querySelectorAll('.os-app-orb')];
    const distance=button=>{const b=button.getBoundingClientRect();return Math.abs(b.left+b.width/2-x);};
    const target=x==null?buttons[0]:buttons.reduce((best,button)=>distance(button)<distance(best)?button:best);
    window.LegoGamepad?.focusElement(target,false);
  }

  function grid(apps){
    const {width,height}=osDisplaySize(),columns=width===800?6:4;
    const layout=width+':'+Boolean(window.LegoDisplay?.samples());
    if(layoutKey!==layout){pageIndex=0;layoutKey=layout;}
    const byId=new Map(apps.map(app=>[app.id,app]));
    const recent=recents.map(id=>byId.get(id)).filter(Boolean).slice(0,columns);
    const previewsOn=window.LegoDisplay?.samples();
    const library=entriesWithGroups(apps);
    if(previewsOn){
      const examples=previews.slice(0,Math.max(0,20-apps.length)).map(([name,glyph],i)=>({
        id:'preview-app-'+i,name,glyph,kind:'sample-'+i%5,preview:true
      }));
      library.push(...examples);
      sorted(library);
    }
    const firstCapacity=columns*(rowsPerPage-1);
    const pageSize=columns*rowsPerPage;
    const totalPages=1+Math.ceil(Math.max(0,library.length-firstCapacity)/pageSize);
    const page=Math.min(pageIndex,totalPages-1);
    pageIndex=page;
    const start=page===0?0:firstCapacity+(page-1)*pageSize;
    const visible=library.slice(start,start+(page===0?firstCapacity:pageSize));
    const rows=[];
    function row(entries,lane){
      const index=rows.length;
      rows.push(`<div class="os-app-row" ${lane==='recent'?'aria-label="最近使用"':''}>${
        entries.length?entries.map((app,column)=>appButton(app,index,column,lane,column===0&&(index===0||(page===0&&!recent.length&&index===1)))).join(''):
        '<span class="os-app-recent-empty">暂无最近使用</span>'
      }</div>`);
    }
    if(page===0&&(recent.length||visible.length>columns))row(recent,'recent');
    for(let start=0;start<visible.length;start+=columns)row(visible.slice(start,start+columns),'library');

    const diameter=76,tileHeight=102;
    const columnGap=Math.min(112,(width-116-columns*diameter)/Math.max(1,columns-1));
    const rowGap=Math.max(34,Math.min(86,(height-158-rows.length*tileHeight)/Math.max(1,rows.length-1)));
    const pagination=totalPages>1?`<nav class="os-app-pages" aria-label="应用分页">${Array.from({length:totalPages},(_,index)=>
      `<button type="button" data-app-page="${index}" data-v2-utility aria-label="第 ${index+1} 页"
        ${index===page?'aria-current="page"':''}></button>`).join('')}</nav>`:'';
    return `<div class="os-app-cluster" role="group" aria-label="应用入口" data-app-pages="${totalPages}"
      style="--app-diameter:${diameter}px;--app-tile-height:${tileHeight}px;--app-column-gap:${columnGap}px;--app-row-gap:${rowGap}px">
      <button type="button" class="os-launcher-groups" data-launcher-groups data-focus-id="launcher:manage">分组</button>
      <div class="os-app-viewport"><div class="os-app-matrix">${rows.join('')}</div></div>${pagination}
    </div>`;
  }

  osCenter=()=>grid(catalog());

  function openFolder(button){
    const group=visibleGroups(catalog()).find(item=>item.id===button.dataset.appFolder);
    if(!group)return;
    window.LegoGamepad?.focusElement(button,false);
    const members=sorted([...group.members]);
    const columns=osDisplaySize().width===800?5:4;
    const rows=[];
    for(let start=0;start<members.length;start+=columns){
      const row=rows.length;
      rows.push(`<div class="os-app-row">${members.slice(start,start+columns).map((app,column)=>
        appButton(app,row,column,'folder',row===0&&column===0)).join('')}</div>`);
    }
    modal(esc(group.name),`<div class="os-app-folder-panel" aria-label="${esc(group.name)}">${rows.join('')}</div>`);
    document.querySelector('#modal .dialoghead button')?.setAttribute('aria-label','关闭分组');
    const launcher=document.querySelector('.os-app-cluster');
    if(launcher)launcher.inert=true;
    const first=document.querySelector('#modal .os-app-folder-panel .os-app-orb');
    if(first)window.LegoGamepad?.focusElement(first,false);
  }

  const close=closeModal;
  closeModal=function(...args){
    const launcher=document.querySelector('.os-app-cluster');
    if(launcher?.inert)launcher.inert=false;
    return close.apply(this,args);
  };
  const render=renderOS;
  renderOS=function(...args){
    const result=render.apply(this,args);
    const launcher=document.querySelector('.os-app-cluster');
    if(launcher)launcher.inert=Boolean(document.querySelector('#modal[open] .os-app-folder-panel'));
    return result;
  };

  async function saveGroups(groups,button){
    button.disabled=true;
    const old=groupSettings();
    osData.settings.launcherGroups=groups;
    try{await persistOS();closeModal();renderOS();}
    catch(error){
      if(old===undefined)delete osData.settings.launcherGroups;
      else osData.settings.launcherGroups=old;
      button.disabled=false;
      toast(error.message);
    }
  }

  function groupManager(id){
    const apps=catalog(), groups=configuredGroups(apps);
    const group=groups.find(item=>item.id===id);
    if(id==null){
      modal('应用分组',`<div class="os-group-list">${groups.map(item=>
        `<button type="button" data-group-edit="${esc(item.id)}">${esc(item.name)}</button>`).join('')}
        <button type="button" data-group-edit="">新建分组</button></div>`);
      document.querySelectorAll('#modal [data-group-edit]').forEach(button=>button.onclick=()=>groupManager(button.dataset.groupEdit));
    }else{
      const assigned=new Set(groups.filter(item=>item.id!==id).flatMap(item=>item.members));
      const choices=sorted(apps.filter(app=>!assigned.has(app.id)));
      modal(group?'编辑分组':'新建分组',`<form id="os-group-editor">
        <label>分组名称<input name="name" maxlength="12" required value="${esc(group?.name||'')}"></label>
        <div class="os-group-members">${choices.map(app=>`<button type="button" data-group-member="${esc(app.id)}"
          aria-pressed="${group?.members.includes(app.id)||false}">${esc(app.name)}</button>`).join('')}</div>
        <p role="status" class="os-group-status"></p>
        <div class="os-group-actions"><button type="submit">保存分组</button>${group?'<button type="button" data-group-remove>移除分组</button>':''}</div>
      </form>`);
      const form=document.querySelector('#os-group-editor');
      form.querySelectorAll('[data-group-member]').forEach(button=>button.onclick=()=>button.setAttribute('aria-pressed',String(button.getAttribute('aria-pressed')!=='true')));
      const rest=groups.filter(item=>item.id!==id);
      form.onsubmit=event=>{
        event.preventDefault();
        const name=form.elements.name.value.trim(),members=[...form.querySelectorAll('[data-group-member][aria-pressed=true]')].map(button=>button.dataset.groupMember);
        const status=form.querySelector('.os-group-status');
        if(!name||members.length<2){status.textContent='填写名称并选择至少两个应用。';return;}
        if(rest.some(item=>item.name===name)){status.textContent='这个分组名已经在使用。';return;}
        void saveGroups([...rest,{id:id||crypto.randomUUID(),name,members}],form.querySelector('[type=submit]'));
      };
      const remove=form.querySelector('[data-group-remove]');
      if(remove)remove.onclick=()=>void saveGroups(rest,remove);
    }
    window.LegoGamepad?.refreshFocus(true);
  }

  const click=osClick;
  osClick=function(event){
    const pager=event.target.closest('[data-app-page]');
    if(pager){
      const index=Number(pager.dataset.appPage);
      if(index!==pageIndex)showPage(index,index>pageIndex?1:-1);
      return;
    }
    if(event.target.closest('[data-launcher-groups]')){groupManager(null);return;}
    const folder=event.target.closest('[data-app-folder]');
    if(folder){openFolder(folder);return;}
    const member=event.target.closest('.os-app-folder-panel .os-app-orb');
    if(member){
      closeModal();
      if(member.dataset.page)return osNavigate(member.dataset.page);
      return osLaunch(member.dataset.launch);
    }
    const preview=event.target.closest('[data-preview-app]');
    if(preview){
      modal(esc(preview.getAttribute('aria-label')),'<p>示例入口</p>');
      return;
    }
    return click(event);
  };

  let lastWheel=0,drag=null,suppressClickUntil=0;
  document.addEventListener('wheel',event=>{
    if(!event.target.closest('.os-app-cluster:not([inert])')||Math.abs(event.deltaY)<=Math.abs(event.deltaX))return;
    const step=Math.sign(event.deltaY);
    if(pageIndex+step<0||pageIndex+step>=Number(document.querySelector('.os-app-cluster').dataset.appPages))return;
    event.preventDefault();
    if(Date.now()-lastWheel<260)return;
    lastWheel=Date.now();
    showPage(pageIndex+step,step);
  },{passive:false});
  document.addEventListener('pointerdown',event=>{
    const field=event.target.closest('.os-app-cluster:not([inert])');
    drag=field&&event.isPrimary&&event.button===0?{field,x:event.clientX,y:event.clientY}:null;
  });
  document.addEventListener('pointerup',event=>{
    if(!drag)return;
    const {field,x,y}=drag;
    drag=null;
    if(!field.isConnected||field.inert)return;
    const dx=event.clientX-x,dy=event.clientY-y;
    if(Math.abs(dy)<28||Math.abs(dy)<Math.abs(dx))return;
    const step=-Math.sign(dy);
    if(pageIndex+step<0||pageIndex+step>=Number(field.dataset.appPages))return;
    suppressClickUntil=Date.now()+300;
    showPage(pageIndex+step,step);
  });
  document.addEventListener('pointercancel',()=>{drag=null;});
  document.addEventListener('click',event=>{
    if(event.target.closest('.os-app-cluster')&&Date.now()<suppressClickUntil){
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  },true);
  window.LegoAppLauncher={next,reset(){pageIndex=0;}};
})();
