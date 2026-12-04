/* APL is the mean linear-light luminance across the simulated display. */
(() => {
 const linear=Float64Array.from({length:256},(_,i)=>{const v=i/255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;});
 function apl(pixels){
  let y=0;
  for(let i=0;i<pixels.length;i+=4)
   y+=(.2126*linear[pixels[i]]+.7152*linear[pixels[i+1]]+.0722*linear[pixels[i+2]])*(pixels[i+3]/255);
  return 400*y/pixels.length;
 }

 const canvas=document.createElement('canvas'), frame=document.createElement('video');
 const ctx=canvas.getContext('2d',{willReadFrequently:true});
 frame.muted=true;frame.playsInline=true;
 const media=navigator.mediaDevices;
 const canCapture=Boolean(media?.getDisplayMedia&&media?.setCaptureHandleConfig&&window.RestrictionTarget?.fromElement&&frame.requestVideoFrameCallback);
 const handle=canCapture?crypto.randomUUID():null;
 let stream=null,pickerOpen=false,busy=false,notice='';
 let target=null,targetReady=false,rebinding=false;
 let reading='—',source='页面估算 · 不含环境';

 function mount(){
  const dock=document.querySelector('.os-controller-dock');
  if(!dock)return;
  let out=dock.querySelector('#os-apl');
  if(!out){
   out=document.createElement('div');out.id='os-apl';
   out.innerHTML='<strong>屏幕 APL</strong> <output aria-live="off"></output><small></small><button type="button"></button>';
   out.querySelector('button').onclick=toggleCapture;
   dock.append(out);
  }
  out.querySelector('output').textContent=reading;
  out.querySelector('small').textContent=notice||source;
  const button=out.querySelector('button');
  button.textContent=stream?'停止实际帧采样':'启用实际帧采样';
  button.disabled=pickerOpen;
  button.hidden=!canCapture;
 }

 function stopCapture(message=''){
  const active=stream;
  stream=null;target=null;targetReady=false;
  active?.getTracks().forEach(track=>track.stop());
  frame.srcObject=null;
  document.body.style.removeProperty('--apl-device-zoom');
  reading='—';
  notice=message;
  mount();
  void sample();
 }

 async function toggleCapture(){
  if(stream){stopCapture();return;}
  if(pickerOpen)return;
  let selected;
  pickerOpen=true;notice='请在浏览器选择此模拟器标签页';mount();
  try{
   media.setCaptureHandleConfig({handle,permittedOrigins:[location.origin]});
   selected=await media.getDisplayMedia({
    video:{displaySurface:'browser',frameRate:{ideal:2,max:5}},audio:false,
    preferCurrentTab:true,selfBrowserSurface:'include',surfaceSwitching:'exclude',monitorTypeSurfaces:'exclude'
   });
   const track=selected.getVideoTracks()[0];
   const isCurrentTab=()=>track?.getSettings().displaySurface==='browser'&&track.getCaptureHandle?.()?.handle===handle;
   if(!isCurrentTab())throw Error('different-tab');
   if(!track.restrictTo)throw Error('no-restriction');
   stream=selected;
   frame.srcObject=selected;
   track.addEventListener('ended',()=>{if(stream===selected)stopCapture('浏览器已停止实际帧采样');});
   track.addEventListener('capturehandlechange',()=>{
    if(stream===selected&&!isCurrentTab())stopCapture('采样已停止，请选择此模拟器标签页');
   });
   await frame.play();
   if(stream===selected)notice='';
  }catch(error){
   selected?.getTracks().forEach(track=>track.stop());
   if(stream===selected){stream=null;frame.srcObject=null;}
   notice=error.message==='different-tab'?'请选择此模拟器标签页':error.message==='no-restriction'?'此浏览器不支持隔离显示层采样':'未获得标签页采样权限';
  }finally{
   pickerOpen=false;mount();void sample();
  }
 }

 async function bindDisplay(element,active){
  rebinding=true;target=null;targetReady=false;
  try{
   const restriction=await RestrictionTarget.fromElement(element);
   if(stream!==active||!element.isConnected)return;
   await active.getVideoTracks()[0].restrictTo(restriction);
   if(stream!==active||!element.isConnected)return;
   target=element;
   frame.requestVideoFrameCallback(()=>{
    if(stream===active&&target===element)targetReady=true;
   });
  }finally{rebinding=false;}
 }

 async function sampleFrame(screen){
  const element=screen.closest('.os-frame'), stage=screen.closest('.os-stage'), device=screen.closest('.os-device');
  if(!element)return;
  if(stage&&device){
   const style=getComputedStyle(stage);
   const room=stage.clientHeight-parseFloat(style.paddingTop)-parseFloat(style.paddingBottom);
   const status=stage.querySelector('#display-environment-status:not([hidden])');
   const available=room-(status?status.getBoundingClientRect().height+8:0);
   const fit=Math.min(1,Math.max(.1,(available-2)/device.offsetHeight));
   const zoom=fit.toFixed(3);
   if(document.body.style.getPropertyValue('--apl-device-zoom')!==zoom){
    document.body.style.setProperty('--apl-device-zoom',zoom);
    stage.scrollTop=0;
    reading='—';source='正在适配采样区域';return;
   }
  }
  if(target!==element){
   reading='—';source='正在隔离眼镜显示层';
   if(!rebinding)await bindDisplay(element,stream);
   return;
  }
  if(!targetReady||frame.readyState<2||stream.getVideoTracks()[0]?.muted){
   reading='—';source='等待浏览器提供显示层画面';return;
  }
  const box=element.getBoundingClientRect(), content=screen.getBoundingClientRect();
  if(!box.width||!box.height||!content.width||!content.height)return;
  const sx=frame.videoWidth/box.width, sy=frame.videoHeight/box.height;
  // Restriction follows the frame (including overlays). Exclude the simulated bezel.
  const x=Math.max(0,Math.round((content.left-box.left)*sx));
  const y=Math.max(0,Math.round((content.top-box.top)*sy));
  const width=Math.min(frame.videoWidth-x,Math.round(content.width*sx));
  const height=Math.min(frame.videoHeight-y,Math.round(content.height*sy));
  if(width<1||height<1)return;
  canvas.width=width;canvas.height=height;
  ctx.drawImage(frame,x,y,width,height,0,0,width,height);
  reading=apl(ctx.getImageData(0,0,width,height).data).toFixed(1)+'%';
  source='显示层实际帧 · 不含环境 · 每秒更新';
 }

 async function sample(){
  const screen=document.querySelector('.os-display');
  if(document.hidden||busy||!screen||!ctx)return;
  if(stream){
   try{await sampleFrame(screen);}catch{reading='—';source='浏览器未能隔离显示层';}
   mount();return;
  }
  if(screen.querySelector('iframe,video,canvas')||screen.scrollTop||screen.scrollLeft){
   reading='—';
   source=canCapture?'视频及滚动画面需要实际帧采样':'视频及滚动画面请在桌面 Chrome 中启用实际帧采样';
   mount();return;
  }
  if(!window.GlassEditors?.captureScreen)return;
  busy=true;
  try{
   const {width,height}=osDisplaySize(), brightness=getComputedStyle(screen).filter;
   const uri=await GlassEditors.captureScreen(screen,{width,height,pixelRatio:.24,skipFonts:true,
    style:{zoom:'1',transform:'none',filter:'none'},filter:el=>!el.classList?.contains('display-environment')});
   const img=new Image();img.src=uri;await img.decode();
   if(stream||!screen.isConnected)return;
   canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;
   ctx.filter=brightness;
   ctx.drawImage(img,0,0);
   reading=apl(ctx.getImageData(0,0,canvas.width,canvas.height).data).toFixed(1)+'%';
   source='页面估算 · 不含环境';
  }catch{reading='—';source='页面估算失败';}
  finally{busy=false;mount();}
 }

 const old=renderOS;
 renderOS=function(...args){const result=old.apply(this,args);mount();return result;};
 window.addEventListener('pagehide',()=>{
  stream?.getTracks().forEach(track=>track.stop());stream=null;target=null;targetReady=false;frame.srcObject=null;
  document.body.style.removeProperty('--apl-device-zoom');
 });
 setInterval(sample,1000);
 window.LegoAPL={measure:apl,sample};
})();
