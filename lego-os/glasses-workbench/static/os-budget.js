/* The budget card, app and Kai surface are projections of one server-owned Session. */
(function () {
  let sessions = [], current = null, card = false, edit = null, booking = null, share = false, busy = false, error = '', draft = '', refreshPending = false;
  const route = (action, fields={}) => LegoSkills.call('travel-budget',action,fields);
  const money = (amount,currency) => `${currency} ${new Intl.NumberFormat('zh-CN',{maximumFractionDigits:2}).format(amount/100)}`;
  const balance = s => s.limitMinor-s.entries.reduce((total,row)=>total+row.minor,0);
  const button = (id,text,attrs='') => `<button type="button" data-budget="${id}" ${attrs}>${esc(text)}</button>`;
  const active = () => sessions.find(s=>s.id===current);
  function upsert(s){sessions=[s,...sessions.filter(row=>row.id!==s.id)];return s;}
  function focusButton(id){requestAnimationFrame(()=>{const target=document.querySelector(`.os-display [data-budget="${id}"]`);if(target)window.LegoGamepad?.focusElement(target,false);});}
  async function refresh(){if(refreshPending)return;refreshPending=true;try{const data=await route('list');const changed=JSON.stringify(sessions.map(s=>[s.id,s.revision]))!==JSON.stringify(data.sessions.map(s=>[s.id,s.revision]));sessions=data.sessions;if(changed&&osData&&['budget','hub','dashboard'].includes(osPage)&&!edit&&!busy&&!share)renderOS();}finally{refreshPending=false;}}
  function kindCopy(s){const c=s.check;return !c.lastAt?'等待首次后台检查':`后台已检查 ${c.count} 次 · ${new Date(c.lastAt*1000).toLocaleTimeString('zh-CN',{hour12:false})}${c.status==='over'?' · 已超预算':c.status==='low'?' · 余额不足 20%':''}`;}
  function summary(s){return `<div class="budget-glass"><small>剩余额度</small><strong>${esc(money(balance(s),s.currency))}</strong><small>${esc(kindCopy(s))}</small></div>`;}
  function cards(){return sessions.filter(s=>s.pinned).map(s=>`<button type="button" class="budget-glass budget-widget" data-budget="open" data-budget-id="${esc(s.id)}" data-focus-default><span>${esc(s.title)}</span><strong>${esc(money(balance(s),s.currency))}</strong><small>${esc(kindCopy(s))}</small></button>`).join('');}
  function windowBody(){const s=active();if(!s)return '<p>找不到预算 Session</p>';
    if(edit){const r=s.entries.find(r=>r.id===edit.id);if(!r)return '<p>找不到这笔支出</p>';
      return `<h1>${esc(r.title)}</h1><div class="budget-glass"><small>金额</small><strong>${esc(money(edit.amount,s.currency))}</strong><div class="budget-buttons">${button('minus','− 50')}${button('plus','+ 50')}${button('save','保存','data-focus-default')}${button('cancel','取消')}</div></div>`;}
    if(share)return `<h1>提供给订票</h1>${summary(s)}<div class="budget-glass"><p>订票 Session 仅可读取当前剩余额度和币种。</p>${button('grant','允许读取','data-focus-default')}${button('cancel','取消')}</div>`;
    return `<h1>${esc(s.title)}</h1>${summary(s)}<div class="budget-glass"><small>总预算 ${esc(money(s.limitMinor,s.currency))}</small>${s.entries.map(r=>button('edit',`${r.title} · ${money(r.minor,s.currency)}`,`data-budget-entry="${esc(r.id)}"`)).join('')||'<p>还没有支出。可让 Kai 记一笔。</p>'}</div>${button('share','提供余额给订票')}`;
  }
  const content=osContent;
  osContent=function(){
    if(osPage==='budget')return `<section class="lego-budget">${windowBody()}${error?`<p role="alert">${esc(error)}</p>`:''}</section>`;
    if(osPage==='budget-booking')return `<section class="lego-budget"><h1>订票</h1><div class="budget-glass"><small>可用旅费</small><strong>${booking?esc(money(booking.remainingMinor,booking.currency)):'—'}</strong>${button('read','更新余额')}${button('revoke','撤销读取权限')}<small>未连接出票服务</small></div>${error?`<p role="alert">${esc(error)}</p>`:''}</section>`;
    return content();
  };
  const navigate=osNavigate;
  osNavigate=function(page){navigate(page);if(['dashboard','hub'].includes(page))void refresh().catch(()=>{});};
  function open(s){current=s.id;localStorage.setItem('lego-current-budget',current);card=false;edit=null;share=false;error='';LegoHomeUI.closeVoice(false);osNavigate('budget');}
  let bookingId;
  const click=osClick;
  osClick=async function(event){const b=event.target.closest('[data-budget]');if(!b)return click(event);
    event.preventDefault();const command=b.dataset.budget;if(busy)return;busy=true;error='';
    try{const s=active();switch(command){
      case 'open': open(upsert(await route('get',{id:b.dataset.budgetId||current})));return;
      case 'edit': {const r=s.entries.find(r=>r.id===b.dataset.budgetEntry);edit={id:r.id,amount:r.minor,revision:s.revision};focusButton('save');break;}
      case 'minus': edit.amount=Math.max(50,edit.amount-5000);break;
      case 'plus': edit.amount+=5000;break;
      case 'save': upsert(await route('amount',{id:s.id,entryId:edit.id,amount:edit.amount/100,revision:edit.revision,via:'window'}));edit=null;focusButton('edit');break;
      case 'cancel': edit=null;share=false;break;
      case 'share': if(osPage!=='budget'){open(s)}share=true;focusButton('grant');break;
      case 'grant': {const grant=await route('booking-share',{id:s.id});bookingId=grant.bookingId;booking=await route('booking-read',{bookingId});share=false;card=false;osNavigate('budget-booking');return;}
      case 'read': booking=await route('booking-read',{bookingId});break;
      case 'revoke': await route('booking-revoke',{id:s.id});booking=null;bookingId=null;osNavigate('budget');return;
    }}catch(e){error=e.message;if(command==='save'){edit=null;await route('get',{id:current}).then(upsert).catch(()=>{});}}finally{busy=false;renderOS();}
  };
  const interval=setInterval(()=>{if(osData&&!document.hidden&&['budget','hub','dashboard'].includes(osPage)&&!edit&&!share&&!busy)void refresh().catch(()=>{});},5000);
  window.addEventListener('pagehide',()=>clearInterval(interval),{once:true});
  LegoSkills.on('budget-open',id=>open(sessions.find(s=>s.id===id)));
  LegoSkills.on('budget-share',id=>{const s=sessions.find(s=>s.id===id);if(!s)return;open(s);share=true;focusButton('grant');renderOS();});
  function agentCard(){const s=active();if(card&&s?.surface)return LegoSkills.card(s.surface);return card&&s?`<section class="lego-budget budget-agent" data-session-id="${esc(s.id)}">${summary(s)}${button('open','打开账本')}${button('share','提供余额给订票')}</section>`:'';}
  function reset(){card=false;draft='';}
  async function ask(text,signal){
    card=false;
    const creating=/(创建|建立|建个|建一个|开个|做个|设[置立]|做一个).{0,30}(预算|账本)|(预算|账本).{0,10}(设为|定为)/.test(text);
    const context=current||localStorage.getItem('lego-current-budget');
    if(!creating&&!draft&&!/(旅行|旅费|出行|订票).{0,15}(预算|余额)|(预算|账本|剩余额度)/.test(text)&&!(context&&/^(?:请|帮我|给我)*\s*(记[一笔账下]|新增支出|还剩多少|花了多少|最近改了什么|后台检查)/.test(text)))return null;
    const combined=draft&&!creating?`${draft}。补充：${text}`:text;
    const r=await ModelCenter.call('agent/budget-intent',{text:combined,design:creating||!!draft});
    if(signal.aborted)return null;
    const model=`${r.provider} / ${r.model}`;
    let s;
    if(r.intent==='clarify'){draft=r.field==='operation'?'':combined;return {model,answer:({limit:'旅行总预算是多少？',title:'这趟旅行或这笔支出叫什么？',currency:'预算用哪种币种？',amount:'这笔金额是多少？'})[r.field]||'请告诉我要建立预算、记一笔支出，还是查看余额。'};}
    draft='';
    if(r.intent==='create')s=upsert(await route('create',{operationId:crypto.randomUUID(),title:r.title,currency:r.currency,limit:r.limit}));
    else if(context)s=upsert(await route('get',{id:context}));
    if(!s)return {model,answer:'还没有选中预算。你可以先创建一个，或从看板打开已有账本。'};
    if(signal.aborted)return null;
    current=s.id;localStorage.setItem('lego-current-budget',current);card=true;
    if(r.intent==='add')s=upsert(await route('add',{id:s.id,revision:s.revision,title:r.title,amount:r.amount,via:'kai'}));
    const remaining=money(balance(s),s.currency);
    if(r.intent==='create')return {model,answer:`已创建「${s.title}」，剩余 ${remaining}。已固定到看板，并开启每分钟一次的本地余额检查。`};
    if(r.intent==='add')return {model,answer:`已记下「${s.entries.at(-1).title}」，还剩 ${remaining}。`};
    if(r.intent==='booking')return {model,answer:`可用旅费 ${remaining}。确认后，订票 Session 只会收到剩余额度和币种。`};
    const last=[...s.events].reverse().find(e=>e.type==='expense.edited'||e.type==='expense.added');
    const entry=s.entries.find(e=>e.id===last?.entryId);
    return {model,answer:`「${s.title}」还剩 ${remaining}。${entry?`最近${last.type==='expense.edited'?'修改':'记录'}了「${entry.title}」：${money(entry.minor,s.currency)}。`:''}${kindCopy(s)}。`};
  }
  window.LegoBudget={boardCards:cards,ask,agentCard,reset,clearCard(){card=false;},back(){if(osPage==='budget'&&(edit||share)){edit=null;share=false;error='';renderOS();return true;}return false;}};
  void refresh().catch(()=>{});
})();
