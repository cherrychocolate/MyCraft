/* One safe content renderer for complete answers and streaming updates. No HTML from models. */
(function(root){
 const escape=text=>String(text??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
 function render(text,collect){
  const value=String(text??''),pattern=/\[([^\]\n]+)\]\((https?:\/\/[^\s<>]+)\)|(https?:\/\/[^\s<>"'，。；！]+)/g;
  let html='',offset=0;
  for(const match of value.matchAll(pattern)){
   html+=escape(value.slice(offset,match.index));
   const url=match[2]||match[3],label=match[1]||url;
   try{const parsed=new URL(url);const valid=['https:','http:'].includes(parsed.protocol)&&!parsed.username&&!parsed.password;
    if(valid&&typeof collect==='function')collect({url:parsed.href,title:label});
    html+=valid?`<a href="${escape(url)}" target="_blank" rel="noopener noreferrer">${escape(label)}</a>`:escape(match[0]);}
   catch{html+=escape(match[0]);}
   offset=match.index+match[0].length;
  }
  return (html+escape(value.slice(offset))).split(/(<a [^>]*>.*?<\/a>)/g).map((part,n)=>n%2?part:part.replace(/\*\*([^*\n]+)\*\*/g,'<strong>$1</strong>').replace(/^#{1,5} +(.+)$/gm,'<strong>$1</strong>').replace(/^\s*[-*] +/gm,'• ')).join('');
 }
 function links(text){
  const entries=new Map();
  render(text,link=>{if(!entries.has(link.url))entries.set(link.url,link);});
  return [...entries.values()];
 }
 root.LegoReplyContent={render,links};
})(globalThis);
