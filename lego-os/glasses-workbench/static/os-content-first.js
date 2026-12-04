/* Dashboard composition starts with its content; editing is a secondary action. */
(function(){if(typeof osDashboard!=='function')return;const dashboard=osDashboard;
osDashboard=function(){const tmp=document.createElement('div');tmp.innerHTML=dashboard();const grid=tmp.querySelector('.sv-widget-grid');if(grid){const first=grid.querySelector('[data-widget],button[data-launch]');first?.setAttribute('data-focus-default','true')}
const count=osVisibleNotifications().filter(n=>!n.read).length;
return `<section class="board-content"><header class="board-head"><h1>看板</h1><div><button data-page="notifications" aria-label="通知，${count}条未读">通知${count?' · '+Math.min(count,99):''}</button><button data-manage-widgets aria-label="编辑看板">编辑</button></div></header>${grid?.outerHTML||'<p>还没有固定的看板。</p>'}</section>`};
})();
