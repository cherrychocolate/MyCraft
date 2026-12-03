/* Shared same-origin skill client and reduced A2UI renderer. */
(function () {
  const call=(skill,operation,args={})=>api('lego-skills',{skill,operation,args});
  const policy={
    kai:['budget-open','budget-share','youtube-resume','pomodoro-open','pomodoro-install','pomodoro-start','pomodoro-pause','pomodoro-reset'],
    home:['pomodoro-open'], widget:['pomodoro-open'], window:['pomodoro-start','pomodoro-pause','pomodoro-reset']
  };
  const allowed=new Set(Object.values(policy).flat());
  function card(v, scope='kai', ids=null){
    if(v?.version!==1||v.type!=='summary'||!Object.hasOwn(policy,scope))return '';
    const actions=(v.actions||[]).filter(x=>policy[scope].includes(x.id)&&(!ids||ids.includes(x.id)));
    const compact=scope==='home'||scope==='widget';
    const timer=v.sessionId==='pomodoro';
    const body=`<strong>${esc(v.title)}</strong>${v.value?`<b${timer?' data-timer-value':''}>${esc(v.value)}</b>`:''}${scope!=='home'&&v.detail?`<small${timer?' data-timer-phase':''}>${esc(v.detail)}</small>`:''}`;
    const attrs=x=>`data-skill-action="${x.id}" data-skill-session="${esc(v.sessionId)}"`;
    return compact&&actions.length===1?`<button class="lego-a2ui lego-a2ui-${scope}" ${attrs(actions[0])}>${body}</button>`:
      `<section class="lego-a2ui lego-a2ui-${scope}" aria-label="${esc(v.title)}">${body}${actions.length?`<div class="lego-a2ui-commands">${actions.map(x=>`<button type="button" ${attrs(x)}>${esc(x.label)}</button>`).join('')}</div>`:''}</section>`;
  }
  const handlers=new Map();
  function on(id, handler){if(allowed.has(id)&&!handlers.has(id))handlers.set(id,handler);}
  const previous=osClick;
  osClick=async function(e){const b=e.target.closest('[data-skill-action]'), run=handlers.get(b?.dataset.skillAction);if(!run)return previous(e);e.preventDefault();try{await run(b.dataset.skillSession);}catch(error){toast(error.message);}};
  window.LegoSkills={call,card,on};
})();
