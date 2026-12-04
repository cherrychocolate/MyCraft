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
 const cache=new Map();
 let book=null,number=1,error='',pending=null,scroll=0,originatingBook='',focusChapter=false;
 const key=()=>book.id+':'+number;
 const bounded=(value,limit)=>Math.max(1,Math.min(limit,Number.isInteger(value)?value:1));
 const heading=(title)=>'<h1>'+esc(title)+'</h1>';
 function savePosition(region){
  if(!book||osPage!==chapter||!region||!cache.has(key()))return;
  scroll=region.scrollTop;
  const previous=progress[book.id];
  if(previous?.number===number&&previous.scroll===scroll)return;
  progress[book.id]={number,scroll};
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
  return '<section class="reader-shelf" aria-label="书架">'+heading('阅读')+'<div class="reader-books">'+books.map(item=>{
   const read=progress[item.id];
   return '<button class="reader-book" data-reader-book="'+item.id+'" data-focus-id="reader-book-'+item.id+'"><span class="reader-cover '+item.palette+'" aria-hidden="true">'+item.name[0]+'</span><span><strong>'+item.name+'</strong><small>'+item.author+' · '+(read?'继续第 '+bounded(read.number,item.chapters)+' 回':item.chapters+' 回')+'</small></span></button>';
  }).join('')+'</div></section>';
 }

 function renderChapter(){
  if(!book)return renderShelf();
  const content=cache.get(key());
  return '<section class="reader-chapter" aria-label="'+book.name+'">'+
   '<div class="reader-caption">'+heading(book.name)+'<span>第 '+number+' / '+book.chapters+' 回</span></div>'+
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
  if(osPage===chapter){
   const region=document.querySelector('.reader-text');
   if(region){
    region.scrollTop=scroll;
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
 osClick=function(event){
  const button=event.target.closest('[data-reader-book],[data-reader-action]');
  if(!button)return click(event);
  if(button.dataset.readerBook){
   const selected=books.find(item=>item.id===button.dataset.readerBook);
   const saved=progress[selected.id];
   book=selected;originatingBook=selected.id;
   go(saved?.number,saved?.scroll);
   return;
  }
  switch(button.dataset.readerAction){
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
 window.LegoHandoffs?.entries.push({id:shelf,name:'阅读',glyph:'book'});
})();
