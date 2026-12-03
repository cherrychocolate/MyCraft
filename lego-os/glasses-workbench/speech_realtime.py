"""Short, local-only leases for sending PCM to DashScope in real time."""
import base64,json,time,threading,uuid
from contextlib import closing
import voice_backend
_lock=threading.Lock()
_leases={}
def send(ws,kind,**kw):
 ws.send(json.dumps({'event_id':uuid.uuid4().hex,'type':kind,**kw},ensure_ascii=False))
def event(ws, timeout=8):
 d=json.loads(ws.recv(timeout=timeout))
 if d['type']=='error':raise ValueError('百炼实时接口未接受请求：'+str(d.get('error',{}).get('code','unknown')))
 return d
def wait(ws,target):
 end=time.monotonic()+8
 while time.monotonic()<end:
  d=event(ws,max(.001,end-time.monotonic()))
  if d['type']==target:return d
 raise TimeoutError('实时语音连接超时')
def socket(cfg,key,model):
 from websockets.sync.client import connect
 url=voice_backend.base(cfg).replace('https:','wss:',1)+'/api-ws/v1/realtime?model='+model
 return connect(url,additional_headers={'Authorization':'Bearer '+key},open_timeout=6,close_timeout=1,max_size=2_000_000)
def asr_open(cfg,key):
 ident=uuid.uuid4().hex
 with _lock:
  if len(_leases)>=4:raise ValueError('实时语音通道忙')
  row={'ws':None,'bytes':0,'gate':threading.Lock(),'done':threading.Event(),'text':'','final':''};_leases[ident]=row
 try:
  ws=row['ws']=socket(cfg,key,'qwen3-asr-flash-realtime')
  wait(ws,'session.created')
  send(ws,'session.update',session={'modalities':['text'],'input_audio_format':'pcm','sample_rate':16000,'turn_detection':None})
  wait(ws,'session.updated')
 except Exception:
  close(ident);raise
 def receive():
  try:
   while True:
    d=event(ws,65)
    kind=d['type']
    if kind=='conversation.item.input_audio_transcription.text':
     row['text']=(d.get('text','')+d.get('stash',''))[:8000]
    elif kind=='conversation.item.input_audio_transcription.completed':
     row['final']=d.get('transcript','').strip()[:8000]
     row['done'].set()
     return
    elif kind=='session.finished':break
  except Exception:pass
  finally:row['done'].set()
 threading.Thread(target=receive,daemon=True).start()
 timer=threading.Timer(70,close,args=(ident,));timer.daemon=True;timer.start()
 return {'id':ident}
def close(ident):
 with _lock:row=_leases.pop(ident,None)
 if row and row['ws']:row['ws'].close()
def asr_write(ident,audio):
 with _lock:row=_leases.get(ident)
 if not row:raise ValueError('录音通道已关闭')
 if not isinstance(audio,str) or len(audio)>180000:raise ValueError('实时录音分片大小无效')
 data=base64.b64decode(audio,validate=True)
 with row['gate']:
  if len(data)%2 or row['bytes']+len(data)>1920000:raise ValueError('录音超过 60 秒或 PCM 格式无效')
  send(row['ws'],'input_audio_buffer.append',audio=audio)
  row['bytes']+=len(data)
 return {'ok':True,'partial':row['text']}
def asr_finish(ident):
 with _lock:row=_leases.pop(ident,None)
 if not row:raise ValueError('录音通道已关闭')
 with row['gate'], closing(row['ws']) as ws:
  send(ws,'input_audio_buffer.commit')
  send(ws,'session.finish')
  if row['done'].wait(12) and row['final']:
   return {'text':row['final'],'model':'qwen3-asr-flash-realtime'}
 raise ValueError('未识别到语音')
def tts(cfg,key,text,emit):
 if not isinstance(text,str) or not 0<len(text.strip())<=1500:raise ValueError('实时播报文字长度无效')
 model='qwen3-tts-flash-realtime'
 # Realtime TTS has a dedicated regional endpoint.
 with closing(socket({**cfg,'workspaceId':''},key,model)) as ws:
  wait(ws,'session.created')
  send(ws,'session.update',session={'voice':cfg['voice'],'mode':'commit','response_format':'pcm','sample_rate':24000})
  wait(ws,'session.updated')
  send(ws,'input_text_buffer.append',text=text)
  send(ws,'input_text_buffer.commit')
  end=time.monotonic()+30
  total=0
  while time.monotonic()<end:
   d=event(ws,min(8,max(.001,end-time.monotonic())))
   if d['type']=='response.audio.delta':
    total+=len(d['delta'])
    if total>6000000:raise ValueError('播报音频过长')
    emit('pcm',{'audio':d['delta']})
   if d['type']=='response.done':
    if not total or d.get('response',{}).get('status') in ('failed','cancelled','incomplete'):raise ValueError('实时播报未完成')
    send(ws,'session.finish')
    return
 raise TimeoutError('实时播报超时')
