/* Public-domain novels from the Chinese Wikisource Action API. */
(() => {
 const books=[
  {id:'journey',name:'西游记',siteTitle:'西遊記',author:'吴承恩',chapters:100,palette:'amber'},
  {id:'dream',name:'红楼梦',siteTitle:'紅樓夢',author:'曹雪芹',chapters:120,palette:'rose'},
  {id:'kingdoms',name:'三国演义',siteTitle:'三國演義',author:'罗贯中',chapters:120,palette:'jade'},
 ];
 const origin='https://zh.wikisource.org', shelf='reader', chapter='reader-chapter';
 const progressKey='lego-reader-progress';
 let progress={};
 try{const saved=JSON.parse(localStorage.getItem(progressKey));if(saved&&typeof saved==='object'&&!Array.isArray(saved))progress=saved;}catch{}
 const revisions=new Map();
 const channel=typeof BroadcastChannel==='function'?new BroadcastChannel('lego.reader.v2'):null;
 const conflicts=new Set();
 function stale(id){
  if(conflicts.has(id))return;
  conflicts.add(id);
  revisions.delete(id);
  if(book?.id===id&&osPage===chapter){
   const caption=document.querySelector('.reader-caption');
   if(caption&&!caption.querySelector('[data-reader-action=sync]'))
    caption.insertAdjacentHTML('beforeend','<button data-reader-action="sync" data-focus-id="reader-sync">加载新进度</button>');
   window.LegoGamepad?.notify('另一窗口已更新进度，当前阅读位置未覆盖');
  }
 }
 channel?.addEventListener('message',({data})=>{
  if(!books.some(x=>x.id===data?.book))return;
  if(data.access){
   const selector=document.querySelector('#reader-grant-book');
   if(selector?.value===data.book&&selector.closest('dialog')?.open){
    document.querySelector('#reader-grant-save').disabled=true;
    selector.closest('.feed-settings').querySelector('[role=alert]').textContent='授权已变化，请重新打开';
   }
  }else if(revisions.has(data.book)&&data.revision>revisions.get(data.book))stale(data.book);
 });
 const writes=new Map();
 const buffered=new Map();
 async function restorePosition(id){
  if(buffered.has(id)){
   clearTimeout(buffered.get(id).timer);
   buffered.get(id).flush();
  }
  await writes.get(id);
  const result=await api('runtime/reader',{book:id});
  conflicts.delete(id);
  revisions.set(id,result.revision);
  if(result.revision)progress[id]={number:result.state.chapter,scroll:result.state.scroll||0,anchor:result.state.anchor,page:result.state.page};
 }
 function persistPosition(id,position,page){
  const commandId=crypto.randomUUID();
  const previous=writes.get(id)||Promise.resolve();
  const next=previous.then(async()=>{
   if(!revisions.has(id))return;
   const payload={book:id,operation:'checkpoint',expected:revisions.get(id),commandId,
    args:{book:id,chapter:position.number,page,anchor:position.anchor,scroll:Math.round(position.scroll)}};
   const response=await fetch('/api/runtime/reader',{method:'POST',keepalive:true,
    headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
   if(!response.ok){
    const failure=await response.json();
    if(failure.error?.includes('会话已更新'))return stale(id);
    throw Error('阅读位置未保存');
   }
   const result=await response.json();
   revisions.set(id,result.revision);
   channel?.postMessage({book:id,revision:result.revision});
  }).catch(()=>{revisions.delete(id);window.LegoGamepad?.notify('进度仅保存在当前浏览器');});
  writes.set(id,next);
 }
 function flushReading(){
  for(const entry of [...buffered.values()]){
   clearTimeout(entry.timer);
   entry.flush();
  }
 }
 window.addEventListener('pagehide',flushReading);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)flushReading();});
 const cache=new Map();
 let book=null,number=1,error='',pending=null,scroll=0,originatingBook='',focusChapter=false;
 const key=()=>book.id+':'+number;
 const bounded=(value,limit)=>Math.max(1,Math.min(limit,Number.isInteger(value)?value:1));
 const heading=(title)=>'<h1>'+esc(title)+'</h1>';
 // Store a block and relative offset so a change of viewport does not skip text.
 function anchorAt(region){
  if(!region.scrollTop)return [0,0];
  const blocks=region.children,top=region.getBoundingClientRect().top;
  let lo=0,hi=blocks.length;
  while(lo<hi){
   const mid=(lo+hi)>>1;
   if(blocks[mid].getBoundingClientRect().bottom<=top)lo=mid+1;
   else hi=mid;
  }
  if(!blocks[lo])return;
  const r=blocks[lo].getBoundingClientRect();
  return [lo,Math.round(1e6*Math.max(0,top-r.top)/Math.max(1,r.height))];
 }
 function restoreBlock(region){
  const saved=progress[book.id];
  const a=saved?.number===number?saved.anchor:null;
  const block=a&&region.children[a[0]];
  if(!block||!scroll)return scroll;
  const r=block.getBoundingClientRect();
  const rect=region.getBoundingClientRect();
  return region.scrollTop+(r.top-rect.top+r.height*a[1]/1e6)*region.offsetHeight/rect.height;
 }
 function savePosition(region){
  if(!book||osPage!==chapter||!region?.isConnected||!region.clientHeight||!cache.has(key()))return;
  scroll=region.scrollTop;
  if(conflicts.has(book.id))return;
  const previous=progress[book.id];

  const id=book.id;
  const page=1+Math.floor(scroll/Math.max(1,region.clientHeight));
  const anchor=anchorAt(region);
  if(previous?.number===number&&previous.scroll===scroll&&previous.page===page&&previous.anchor&&revisions.get(id)!==0)return;
  const position=progress[id]={number,scroll,page,anchor};
  clearTimeout(buffered.get(id)?.timer);
  const flush=()=>{buffered.delete(id);persistPosition(id,position,page);};
  if(previous?.number!==number)flush();
  else buffered.set(id,{timer:setTimeout(flush,180),flush});
  try{localStorage.setItem(progressKey,JSON.stringify(progress));}catch{}
 }

 function parseMarkup(markup){
  const inert=document.createElement('template');
  inert.innerHTML=markup;
  const root=inert.content.querySelector('.mw-parser-output')||inert.content;
  const inline=new Set(['b','strong','em','i','u','s','small','ruby','rt','rp','sub','sup','br']);
  const block=new Set(['p','h2','h3','h4','blockquote','ul','ol','li','dl','dd','dt','pre','hr','figure','figcaption']);
  function clean(node){
   if(node.nodeType===Node.TEXT_NODE)return esc(node.textContent);
   if(node.nodeType!==Node.ELEMENT_NODE)return '';
   const tag=node.localName;
   if(node.matches('script,style,link,iframe,object,embed,svg,math,form,table,.navbox,.ws-noexport,.noprint,.mw-editsection,.reference,.mw-empty-elt,.printfooter,.mw-references-wrap,.licenseContainer'))return '';
   if(tag==='img'){
    try{
     const url=new URL(node.getAttribute('src'),origin);
     const width=Number(node.getAttribute('width'));
     if(url.protocol!=='https:'||url.hostname!=='upload.wikimedia.org'||width<64)return '';
     return '<img src="'+esc(url.href)+'" alt="'+esc(node.getAttribute('alt')||'')+'" loading="lazy" referrerpolicy="no-referrer">';
    }catch{return '';}
   }
   const body=Array.from(node.childNodes,clean).join('');
   if(!inline.has(tag)&&!block.has(tag))return body;
   if(['br','hr'].includes(tag))return '<'+tag+'>';
   return body.trim()?'<'+tag+'>'+body+'</'+tag+'>':'';
  }
  const html=Array.from(root.childNodes,clean).join('');
  if(html.trim().length<100)throw Error('这一回暂时没有可读正文。');
  return html;
 }

 async function load(){
  if(!book||osPage!==chapter||pending||cache.has(key()))return;
  const activeBook=book,activeNumber=number,id=key();
  const task=new AbortController();
  pending=task;
  const timeout=setTimeout(()=>task.abort(),12000);
  try{
   const title=activeBook.siteTitle+'/第'+String(activeNumber).padStart(3,'0')+'回';
   const query=new URLSearchParams({action:'parse',page:title,prop:'text',variant:'zh-hans',disableeditsection:'1',disabletoc:'1',format:'json',formatversion:'2',origin:'*'});
   const response=await fetch(origin+'/w/api.php?'+query,{signal:task.signal,credentials:'omit'});
   if(!response.ok)throw Error('维基文库暂时不可用（HTTP '+response.status+'）。');
   const data=await response.json();
   if(typeof data.parse?.text!=='string')throw Error('维基文库暂未提供这一回。');
   const html=parseMarkup(data.parse.text);
   if(cache.size>=16)cache.delete(cache.keys().next().value);
   cache.set(id,{html,source:origin+'/zh-hans/'+title.split('/').map(encodeURIComponent).join('/')});
  }catch(failure){
   if(pending===task)error=failure.name==='AbortError'?'读取超时，请重试。':failure instanceof TypeError?'无法连接维基文库，请检查网络后重试。':failure.message;
  }finally{
   clearTimeout(timeout);
   if(pending===task){pending=null;if(osPage===chapter&&key()===id)renderOS();}
  }
 }

 function go(next,restoreScroll=0){
  savePosition(document.querySelector('.reader-text'));
  pending?.abort();pending=null;
  number=bounded(next,book.chapters);
  error='';focusChapter=true;scroll=Math.max(0,Number(restoreScroll)||0);
  if(osPage===chapter)renderOS();else osNavigate(chapter);
  void load();
 }

 function renderShelf(){
  return '<section class="reader-shelf" aria-label="书架">'+'<div class="reader-caption">'+heading('阅读')+'<button data-reader-action="access" data-focus-id="reader-access">授权</button></div><div class="reader-books">'+books.map(item=>{
   const read=progress[item.id];
   return '<button class="reader-book" data-reader-book="'+item.id+'" data-focus-id="reader-book-'+item.id+'"><span class="reader-cover '+item.palette+'" aria-hidden="true">'+item.name[0]+'</span><span><strong>'+item.name+'</strong><small>'+item.author+' · '+(read?'继续第 '+bounded(read.number,item.chapters)+' 回':item.chapters+' 回')+'</small></span></button>';
  }).join('')+'<button class="reader-book" data-feed="enter" data-focus-id="personal-feed">个人头条</button></div></section>';
 }

 function renderChapter(){
  if(!book)return renderShelf();
  const content=cache.get(key());
  return '<section class="reader-chapter" aria-label="'+book.name+'">'+
   '<div class="reader-caption">'+heading(book.name)+(conflicts.has(book.id)?'<button data-reader-action="sync" data-focus-id="reader-sync">加载新进度</button>':'')+'<span>第 '+number+' / '+book.chapters+' 回</span></div>'+
   (content?'<article class="reader-text" tabindex="0" role="region" aria-label="章节正文" data-focus-scroll="reader-text" data-focus-default>'+content.html+'</article>':
    '<div class="reader-message" role="status">'+(error?esc(error)+'<button data-reader-action="retry" data-focus-id="reader-retry">重试</button>':'正在读取正文…')+'</div>')+
   '<nav class="reader-controls" aria-label="章节控制">'+
   '<button data-reader-action="previous" data-focus-id="reader-previous" '+(number===1?'disabled':'')+'>上一回</button>'+
   '<button data-reader-action="chapters" data-focus-id="reader-contents">目录</button>'+
   '<button data-reader-action="next" data-focus-id="reader-next" '+(number===book.chapters?'disabled':'')+'>下一回</button>'+
   (content?'<a href="'+esc(content.source)+'" target="_blank" rel="noopener noreferrer" data-focus-id="reader-source">维基文库 ↗</a>':'')+
   '</nav></section>';
 }

 const content=osContent;
 osContent=function(){
  if(osPage===shelf)return renderShelf();
  if(osPage===chapter)return renderChapter();
  return content();
 };
 const baseRender=renderOS;
 renderOS=function(){
  baseRender();
  if(osPage!==chapter)flushReading();
  if(osPage===chapter){
   const region=document.querySelector('.reader-text');
   if(region){
    region.scrollTop=restoreBlock(region);
    savePosition(region);
    region.addEventListener('scroll',()=>savePosition(region),{passive:true});
    if(focusChapter&&!document.querySelector('#modal')?.open){
     window.LegoGamepad?.focusElement(region,false);
     focusChapter=false;
    }
   }
  }
  if(osPage===shelf&&originatingBook){
   const button=document.querySelector('[data-reader-book="'+originatingBook+'"]');
   if(button)window.LegoGamepad?.focusElement(button,false);
   originatingBook='';
  }
 };
 const click=osClick;
 osClick=async function(event){
  const button=event.target.closest('[data-reader-book],[data-reader-action]');
  if(!button)return click(event);
  if(button.dataset.readerBook){
   const selected=books.find(item=>item.id===button.dataset.readerBook);
   try{await restorePosition(selected.id);}catch{window.LegoGamepad?.notify('使用浏览器阅读进度');}
   if(osPage!==shelf)return;
   const saved=progress[selected.id];
   book=selected;originatingBook=selected.id;
   go(saved?.number,saved?.scroll);
   return;
  }
  switch(button.dataset.readerAction){
   case 'sync':{
    const id=book.id;
    try{
     await restorePosition(id);
     if(book?.id!==id||osPage!==chapter)return;
     const saved=progress[id];
     number=saved.number;scroll=saved.scroll;
     pending?.abort();pending=null;focusChapter=true;
     renderOS();void load();
    }catch{stale(id);}
    break;
   }
   case 'access':{
    const open=async id=>{
     const {agents,version}=await api('runtime/reader',{operation:'access',book:id});
     if(osPage!==shelf)return;
     modal('分享阅读进度','<div class="feed-settings"><select id="reader-grant-book">'+books.map(b=>
      '<option value="'+b.id+'" '+(id===b.id?'selected':'')+'>'+esc(b.name)+'</option>').join('')+'</select>'+
      '<p>仅限当前书籍的章节和位置，授权一小时。取消勾选并保存可撤销。</p>'+
      ['Muse','Gemini'].map(a=>'<label><input name="agent" type="checkbox" value="'+a+'" '+(agents.includes(a)?'checked':'')+'>'+a+'</label>').join('')+
      '<button id="reader-grant-save">保存</button><p role="alert"></p></div>');
     const box=document.querySelector('.feed-settings');
     const report=e=>box.querySelector('[role=alert]').textContent=e.message;
     box.querySelector('select').onchange=e=>{
      box.querySelector('button').disabled=true;
      open(e.target.value).catch(report);
     };
     box.querySelector('button').onclick=async e=>{
      e.stopPropagation();
      try{
       await api('runtime/reader',{operation:'access',book:id,version,agents:[...box.querySelectorAll('[name=agent]:checked')].map(n=>n.value)});
       channel?.postMessage({book:id,access:true});
       closeModal();
      }catch(err){report(err);}
     };
    };
    await open(originatingBook||books[0].id).catch(e=>window.LegoGamepad?.notify(e.message));break;
   }
   case 'previous': go(number-1);break;
   case 'next': go(number+1);break;
   case 'retry': go(number,scroll);break;
   case 'chapters': {
    const groupStart=Math.floor((number-1)/20)*20+1;
    function contents(start){
     const end=Math.min(book.chapters,start+19);
     modal('目录', '<nav class="reader-index" aria-label="章节目录">'+
      '<div class="reader-index-range">'+
      '<button type="button" data-reader-range="'+(start-20)+'" '+(start===1?'disabled':'')+'>前 20 回</button>'+
      '<button type="button" data-reader-range="'+(start+20)+'" '+(end===book.chapters?'disabled':'')+'>后 20 回</button></div>'+
      Array.from({length:end-start+1},(_,index)=>'<button type="button" data-reader-number="'+(start+index)+'" '+(start+index===number?'aria-current="page" data-focus-default':'')+'>第 '+(start+index)+' 回</button>').join('')+'</nav>');
     const dialog=document.querySelector('#modal');
     dialog.querySelectorAll('[data-reader-range]').forEach(control=>control.onclick=()=>contents(Number(control.dataset.readerRange)));
     dialog.querySelectorAll('[data-reader-number]').forEach(control=>control.onclick=()=>{closeModal();go(Number(control.dataset.readerNumber));});
     const current=dialog.querySelector('[aria-current=page]')||dialog.querySelector('[data-reader-number]');
     if(current)window.LegoGamepad?.focusElement(current,false);
    }
    contents(groupStart);
    break;
   }
  }
 };
 window.LegoReader={entry:{id:shelf,name:'阅读',glyph:'book'}};
})();
