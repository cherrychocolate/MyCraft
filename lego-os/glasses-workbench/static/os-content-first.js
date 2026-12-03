/* One board owns the layout and focus; services only supply card content. */
(function(){
 const available=()=>osInstalled().map(({id})=>({id,i:osInstance(id)})).filter(({i})=>i&&ServiceRuntime.surfaces(i.doc).widget&&i.release.mode!=='prototype');
 const labels={tasks:'待办',forecast:'未来天气',hourly:'小时预报'};
 const label=(i,w)=>labels[w.kind]||(i.doc.template==='calendar'?(w.size==='large'?'今日日程':'下一项日程'):i.doc.template==='weather'?'当前天气':i.doc.name);
 const hasPin=(id,w)=>!Array.isArray(osData.settings.dashboardWidgetPins?.[id])||osData.settings.dashboardWidgetPins[id].includes(w.id);
 const isSessionPinned=id=>osData.settings.dashboardSessionPins?.[id]!==false;
 const attr=(id,name)=>`data-focus-id="${esc(id)}" aria-label="${esc(name)}"`;
 function instanceCard(id,i,w){
  const key=`widget:${id}:${w.id}`,name=label(i,w);
  if(i.s.status==='ready'){
   const tpl=document.createElement('template');tpl.innerHTML=ServiceSurfaces.widget(i.doc,i.s,w);
   const el=tpl.content.firstElementChild;
   el.dataset.focusId=key;el.setAttribute('aria-label',name);
   // A glanceable card owns exactly one action; task completion is in the app.
   el.querySelectorAll('button').forEach(b=>{const dot=document.createElement('span');dot.className='board-task-dot';dot.setAttribute('aria-hidden','true');b.replaceWith(dot);});
   if(w.kind==='schedule'&&w.size==='large'&&i.doc.template==='calendar')el.classList.add('board-agenda');
   return `<div class="board-slot" data-owner="${esc(id)}">${el.outerHTML}</div>`;
  }
  const icon=GlassGraphics.icon(i.doc.template==='weather'?'sun':i.doc.template==='calendar'?'calendar':'cube',36);
  return `<div class="board-slot"><button class="board-pending" data-launch="${esc(id)}" ${attr(key,name)}>${icon}<strong>${esc(name)}</strong><small>${i.s.status==='running'?'正在更新':i.s.status==='failed'?'暂未更新':'尚未更新'}</small></button></div>`;
 }
 function sessionCards(){
  const t=document.createElement('template');t.innerHTML=(window.LegoSessionSurfaces?.boardCard()||'')+(window.LegoBudget?.boardCards()||'');
  return [...t.content.children].map(el=>{const id=el.dataset.budgetId?'budget:'+el.dataset.budgetId:'pomodoro';el.removeAttribute('data-focus-default');el.dataset.focusId='widget:'+id;return {id,name:el.querySelector('span,strong')?.textContent||'旅行预算',html:`<div class="board-slot">${el.outerHTML}</div>`};});
 }
 function rows(){
  const compact=[],wide=[];
  for(const {id,i} of available())for(const w of ServiceSurfaces.widgets(i.s.widgets)){
   if(!hasPin(id,w))continue;
   const entry={html:instanceCard(id,i,w),priority:i.doc.template==='calendar'&&w.kind==='schedule'?0:i.doc.template==='weather'&&!['forecast','hourly'].includes(w.kind)?1:4};
   (w.size==='large'?wide:compact).push(entry);
  }
  compact.push(...sessionCards().filter(s=>isSessionPinned(s.id)).map(s=>({...s,priority:2})));
  compact.sort((a,b)=>a.priority-b.priority);wide.sort((a,b)=>a.priority-b.priority);
  const result=[];
  const pair=()=>result.push({cards:compact.splice(0,2),wide:false});
  if(compact.length>=2)pair();
  if(wide.length)result.push({cards:[wide.shift()],wide:true});
  while(compact.length)pair();
  for(const card of wide)result.push({cards:[card],wide:true});
  return result;
 }
 osDashboard=function(){
  const count=osVisibleNotifications().filter(n=>!n.read).length;
  const lanes=rows();
  if(lanes[0])lanes[0].cards[0].html=lanes[0].cards[0].html.replace('data-focus-id=', 'data-focus-default data-focus-id=');
  return `<section class="board-content lego-widget-board" aria-label="看板"><header class="board-head"><h1>看板</h1><div><button data-page="notifications" ${attr('board:notifications',`通知，${count}条未读`)}>通知${count?' · '+Math.min(count,99):''}</button><button data-manage-widgets ${attr('board:edit','编辑看板')}>编辑</button></div></header>${lanes.length?`<div class="board-deck">${lanes.map(({cards,wide})=>`<div class="board-row${wide?' is-wide':''}">${cards.map(c=>c.html).join('')}</div>`).join('')}</div>`:'<div class="board-empty">还没有固定的看板</div>'}</section>`;
 };
 function editor(){
  const groups=available().map(({id,i})=>({name:i.doc.name,items:ServiceSurfaces.widgets(i.s.widgets).map(w=>({service:id,id:w.id,name:label(i,w),size:w.size,checked:hasPin(id,w)}))}));
  const sessions=sessionCards();if(sessions.length)groups.push({name:'会话',items:sessions.map(s=>({...s,checked:isSessionPinned(s.id)}))});
  modal('编辑看板',`<div class="board-editor">${groups.filter(g=>g.items.length).map(g=>`<section><h3>${esc(g.name)}</h3>${g.items.map(x=>`<button type="button" data-board-pin="${esc(x.id)}" data-board-service="${esc(x.service||'')}" ${attr(`pin:${x.service||'session'}:${x.id}`,x.name)} aria-pressed="${x.checked}"><span>${esc(x.name)}</span><small>${x.size==='large'?'整行':'半行'}</small><b aria-hidden="true">${x.checked?'✓':'＋'}</b></button>`).join('')}</section>`).join('')}</div>`, '<button id="widget-pins-save">完成</button>');
  const dialog=$('#modal');dialog.querySelectorAll('[data-board-pin]').forEach(b=>b.onclick=()=>{const on=b.getAttribute('aria-pressed')!=='true';b.setAttribute('aria-pressed',String(on));b.querySelector('b').textContent=on?'✓':'＋';});
  dialog.querySelector('#widget-pins-save').onclick=async()=>{
   const oldPins=osData.settings.dashboardWidgetPins,oldSession=osData.settings.dashboardSessionPins,pins={...oldPins},sp={...oldSession};
   const buttons=[...dialog.querySelectorAll('[data-board-pin]')];for(const b of buttons)if(b.dataset.boardService)pins[b.dataset.boardService]=[];
   for(const b of buttons){const {boardPin:id,boardService:service}=b.dataset,on=b.getAttribute('aria-pressed')==='true';if(service){if(on)pins[service].push(id);}else sp[id]=on;}
   osData.settings.dashboardWidgetPins=pins;osData.settings.dashboardSessionPins=sp;
   try{await persistOS();closeModal();renderOS();}catch(e){osData.settings.dashboardWidgetPins=oldPins;osData.settings.dashboardSessionPins=oldSession;toast('未能保存看板，请重试');}
  };LegoGamepad.refreshFocus(true);
 }
 const click=osClick;osClick=async function(e){if(e.target.closest('.lego-widget-board [data-manage-widgets]')){editor();return;}return click(e);};
 function move(item,list,direction){
  const board=item?.el.closest('.lego-widget-board');if(!board)return null;
  const rows=[board.querySelector('.board-head'),...board.querySelectorAll('.board-row')];
  const r=rows.findIndex(e=>e?.contains(item.el));
  if(r<0)return null;const inRow=i=>list.filter(x=>rows[i]?.contains(x.el));
  if(direction==='left'||direction==='right'){
   const line=inRow(r);return {target:line[line.indexOf(item)+(direction==='left'?-1:1)]};
  }
  for(let i=r+(direction==='up'?-1:1);i>=0&&i<rows.length;i+=direction==='up'?-1:1){const candidates=inRow(i);if(candidates.length)return {target:candidates.sort((a,b)=>Math.abs(a.x-item.x)-Math.abs(b.x-item.x))[0]};}
  return {};
 }
 window.LegoWidgetBoard={move};
})();
