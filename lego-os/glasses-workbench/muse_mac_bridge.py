"""Restricted local profile for the pinned Muse Gadget macOS adapter."""
import asyncio
import base64
import hmac
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import threading
import uuid
import time

from muse_mac import host
from muse_mac.commands import DisplayState
from lego_pa_mcp import local_token, dispatch
from server import init

COMMANDS = {
    'lego.reply': {'description': 'Display the current answer in Kai. Use the request ID supplied with the turn.',
                   'required': {'request_id': {'type': 'string', 'description':'ID in the Kai message'}, 'text': {'type': 'string', 'description':'Answer to display'}}, 'optional': {}},
    'lego.draft_pomodoro': {'description': 'Prepare a local Pomodoro draft for on-screen confirmation.',
                            'required': {'request_id': {'type': 'string', 'description':'ID in the Kai message'}, 'minutes': {'type': 'integer', 'description':'Duration, 1–180 minutes'}}, 'optional': {}},
    'lego.read_pomodoro': {'description': 'Read the local countdown and phase.',
                           'required': {'request_id': {'type': 'string', 'description':'ID in the Kai message'}}, 'optional': {}},
}
lock = threading.Lock()
current = None
pending = None
side_chat = str(uuid.uuid4())


class Executor:
    def __init__(self, state):
        self.state = state

    def specs(self, **identity):
        return COMMANDS

    def run(self, command, params, timeout_ms=None):
        if command == 'lego.reply':
            text = params.get('text')
            with lock:
                if (not pending or pending['id'] != params.get('request_id')
                        or set(params) != {'text', 'request_id'} or not isinstance(text, str)
                        or not text.strip() or len(text) > 8000 or pending['done'].is_set()):
                    return {'ok': False, 'error': 'No matching pending Kai turn'}
                pending['text'] = text
                pending['done_at'] = time.monotonic()
                pending['done'].set()
            return {'ok': True}
        name = {'lego.draft_pomodoro': 'draft_pomodoro', 'lego.read_pomodoro': 'read_pomodoro'}.get(command)
        if not name:
            return {'ok': False, 'error': 'Command not supported'}
        with lock:
            if not pending or pending['id'] != params.get('request_id') or pending['done'].is_set():
                return {'ok': False, 'error': 'No matching pending Kai turn'}
            if name == 'draft_pomodoro' and pending.get('draft_created'):
                return {'ok': False, 'error': 'A draft already exists for this turn'}
            result = dispatch('tools/call', {'name': name, 'arguments': {k:v for k,v in params.items() if k != 'request_id'}}, 'pomodoro')
            if name == 'draft_pomodoro' and not result.get('isError'):
                pending['draft_created'] = True
            if not result.get('isError'):
                pending['skill_receipt'] = json.loads(result['content'][0]['text'])
        if result.get('isError'):
            return {'ok': False, 'error': result['content'][0]['text']}
        return {'ok': True, 'payload': json.loads(result['content'][0]['text'])}


class ConnectedService(host.service.Service):
    async def run(self):
        global current
        with lock:
            current = (self, asyncio.get_running_loop())
        try:
            await super().run()
        except Exception as error:
            print('Muse service exception:',type(error).__name__,flush=True)
            raise
        finally:
            with lock:
                current = None


class DiagnosticSession(host.service.LinkSession):
    async def run(self, stop):
        try:
            outcome = await super().run(stop)
            print('Muse link outcome:', outcome.value, flush=True)
            return outcome
        except Exception as error:
            print('Muse link exception:', type(error).__name__, getattr(error,'name',None) if isinstance(error,ImportError) else '', flush=True)
            raise

    def _handle(self, message):
        if message.get('id') == self._register_id and message.get('method') is None:
            print('Muse device registration:', 'rejected' if message.get('error') else 'accepted', flush=True)
        return super()._handle(message)


async def deliver(service, request_id, text, wav=None):
    session = service._current
    if not session or not session.registered_at:
        return False
    instructions = (
        'This is an authorized user turn from the Lego OS Kai display. '
        'When the user requests Pomodoro creation, call lego.draft_pomodoro and leave installation to the user. '
        f'For remaining time call lego.read_pomodoro. Use request_id {request_id} for skill calls. After handling the request, send the answer to Kai using '
        f'lego.reply with request_id {request_id}, and also answer normally in the user’s language. Preserve the language of the audio; do not translate it. User request follows:\n'
    )
    if hasattr(session, 'subscribe_chat'):
        from musegadget.service import _ReplyReader, send_and_wait
        native_voice=os.environ.get('LEGO_MUSE_NATIVE_VOICE')=='1'
        # A dedicated native-voice turn prevents a parentless audio reply from
        # ever being mistaken for an older turn in a reused chat.
        chat_id=request_id if native_voice else side_chat
        class Reader(_ReplyReader):
            def take(self, event):
                super().take(event)
                self.record()

            def acknowledge(self, response, *, fresh):
                super().acknowledge(response, fresh=fresh)
                self.record()

            def record(self):
                replies=[reply for reply in self.turn.replies.values() if reply.bound]
                answer = ''.join(reply.streamed for reply in replies)
                if answer.strip():
                    with lock:
                        if pending and pending['id']==request_id and not pending['done'].is_set():
                            pending['partial']=answer[:8000]

        # Reuse the SDK's acknowledgement and replay handling instead of parsing events independently.
        import musegadget.service as sdk
        original = sdk._ReplyReader
        try:
            sdk._ReplyReader = Reader
            reader = None
            class CaptureReader(Reader):
                def __init__(self,*args):
                    nonlocal reader
                    super().__init__(*args)
                    reader=self
                    self.user_events=[]
                def take(self,event):
                    if wav and event.get('event')=='message.user':
                        self.user_events.append(event)
                        self.user_events=self.user_events[-16:]
                    super().take(event)
                def record(self):
                    super().record()
                    for event in reversed(self.user_events):
                        p=event.get('payload',{})
                        if not isinstance(p,dict) or (p.get('message_id') or event.get('message_id') or p.get('id')) not in (self.user_ids or ()) or p.get('display_text_ready') is False:continue
                        value=p.get('transcript') or p.get('display_text') or p.get('text')
                        if isinstance(value,str) and value.strip() and value.strip() not in instructions and not value.startswith(instructions):
                            with lock:
                                if pending and pending['id']==request_id:pending.setdefault('transcript',value[:2000])
                            break
            sdk._ReplyReader = CaptureReader
            async def send():
                result=await (session.send_voice(wav,chat_id,message=instructions,output_modality='voice',device='mcu-wearable') if wav else session.send_chat(instructions + text, session_id=chat_id,output_modality='voice' if native_voice else 'text'))
                print('Muse send:',result.get('status'), 'voice' if native_voice else 'text',flush=True)
                return result
            receipt = await send_and_wait(session, send, chat_id, 24)
            if native_voice and reader and receipt.get('ok'):
                answer=receipt.get('reply')
                match=next((r for r in reversed(list(reader.turn.replies.values())) if r.text.strip()),None)
                with lock:
                    target=pending if pending and pending['id']==request_id else None
                print('Muse voice transcript:',bool(answer),'message:',bool(match),flush=True)
                if target and isinstance(answer,str) and answer.strip() and match and (not wav or target.get('skill_receipt') or target['done'].is_set()):
                    with lock:
                        target['partial']=answer[:8000]
                        if not target['done'].is_set():
                            target['text']=answer[:8000]
                            target['done_at']=time.monotonic()
                            target['done'].set()
                    async def audio():
                        data=bytearray()
                        async for chunk in session.stream_tts(match.message_id):
                            data.extend(chunk)
                            if len(data)>1_400_000:return
                        if data:
                            target['audio']=base64.b64encode(data).decode('ascii')
                            print('Muse audio bytes:',len(data),flush=True)
                    try:await asyncio.wait_for(audio(),6)
                    except Exception as error:
                        print('Muse audio error:', type(error).__name__,getattr(error,'status',None),flush=True)
                        target['audio_error']='Muse 原声下载超时' if isinstance(error,TimeoutError) else f'Muse 原声下载失败（{type(error).__name__}）'
        finally:
            sdk._ReplyReader = original
    else:
        receipt = await session.send_chat(instructions + text, session_id=side_chat)
    if not receipt.get('ok'):
        raise RuntimeError('Muse did not acknowledge this turn')
    return True


def serve(token, port):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def output(self, status, value):
            body = json.dumps(value, ensure_ascii=False).encode()
            self.send_response(status)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(body)))
            self.send_header('Cache-Control', 'no-store')
            self.end_headers()
            try:
                self.wfile.write(body)
            except OSError:
                pass

        def do_POST(self):
            global pending
            streaming=False
            if self.path != '/v1/chat/completions':
                return self.output(404, {})
            if self.headers.get('Origin') or not hmac.compare_digest(self.headers.get('Authorization', '').encode(), ('Bearer ' + token).encode()):
                return self.output(401, {})
            try:
                self.connection.settimeout(4)
                size = int(self.headers.get('Content-Length', '0'))
                if not 0 < size <= 1_000_000:
                    return self.output(400, {})
                payload = json.loads(self.rfile.read(size))
                wav=base64.b64decode(payload['voiceWav'],validate=True) if payload.get('voiceWav') else None
                if wav and (len(wav)>700000 or wav[:4]!=b'RIFF' or wav[8:12]!=b'WAVE'):
                    return self.output(400,{})
                message = payload['messages'][-1]
                text = message['content']
                if message['role'] != 'user' or not isinstance(text, str) or (not wav and not text.strip()) or len(text) > 8000:
                    return self.output(400, {})
            except (OSError, ValueError, TypeError, KeyError, IndexError):
                return self.output(400, {})
            queued = {'id': str(uuid.uuid4()), 'done': threading.Event()}
            with lock:
                target = current
                busy = pending is not None
                if target and not busy:
                    pending = queued
            if not target or busy:
                return self.output(409 if busy else 404, {})
            try:
                reply = asyncio.run_coroutine_threadsafe(deliver(target[0], queued['id'], text, wav), target[1])
                if payload.get('stream'):
                    self.send_response(200)
                    self.send_header('Content-Type','application/x-ndjson')
                    self.send_header('Cache-Control','no-store')
                    self.end_headers()
                    streaming=True
                    last=''; heard=''
                    deadline=time.monotonic()+39
                    def emit(record):
                        self.wfile.write((json.dumps(record,ensure_ascii=False)+'\n').encode())
                        self.wfile.flush()
                    while time.monotonic()<deadline:
                        if queued.get('transcript') and queued['transcript']!=heard:
                            heard=queued['transcript'];emit({'state':'transcript','transcript':heard})
                        if queued['done'].is_set() and (os.environ.get('LEGO_MUSE_NATIVE_VOICE')!='1' or reply.done() or queued['done_at']+7<time.monotonic()):break
                        part=queued.get('partial','')
                        if queued['done'].is_set() and not part:part=queued['text']
                        if part!=last:
                            emit({'state':'partial','answer':part});last=part
                        if reply.done() and not reply.result():
                            emit({'state':'unavailable'});return
                        queued['done'].wait(.035)
                    if queued['done'].is_set():
                        emit({'state':'answered','answer':queued['text'],**({'audio':queued['audio']} if queued.get('audio') else {'audioError':queued.get('audio_error','Muse 未返回可播放的原声')} )})
                    elif queued.get('skill_receipt'):
                        record=queued['skill_receipt']
                        d=record.get('draft');timer=record.get('timer')
                        status=f"已准备好 {d['minutes']} 分钟番茄草稿，请确认。" if d else (f"番茄时钟还剩 {timer['remaining']} 秒。" if timer else "还没有安装番茄时钟。")
                        emit({'state':'answered','answer':status})
                    else:emit({'state':'uncertain'})
                    return
                if not reply.result(timeout=15):
                    return self.output(404, {})
                if not queued['done'].wait(24):
                    return self.output(504, {})
                return self.output(200, {'choices': [{'message': {'content': queued['text']}}]})
            except Exception:
                if streaming:
                    try:emit({'state':'uncertain'})
                    except OSError:pass
                    return
                return self.output(504, {})
            finally:
                with lock:
                    if pending is queued:
                        pending = None

    server = ThreadingHTTPServer(('127.0.0.1', port), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


if __name__ == '__main__':
    init()
    host.service.Service = ConnectedService
    host.service.LinkSession = DiagnosticSession
    token = local_token(Path(os.environ['LEGO_PERSONAL_AGENT_KEY_FILE']))
    server = serve(token, int(os.environ['LEGO_PERSONAL_AGENT_PORT']))
    try:
        raise SystemExit(host.main(host.Application(state_factory=DisplayState, executor_factory=Executor, command_specs=COMMANDS)))
    finally:
        server.shutdown()
        server.server_close()
