"""Optional local gateway to a user's already authorized personal agent."""
import http.client
import json
import os
from pathlib import Path


def config():
    provider = os.environ.get('LEGO_PERSONAL_AGENT_PROVIDER', '')
    if provider not in ('Muse', 'Dot', 'Grok Bot'):
        return None
    try:
        port = int(os.environ.get('LEGO_PERSONAL_AGENT_PORT', '0'))
        key_file = Path(os.environ['LEGO_PERSONAL_AGENT_KEY_FILE'])
        if not 0 < port < 65536 or key_file.stat().st_mode & 0o077:
            return None
        key = key_file.read_text().strip()
        if not key or any(not 33 <= ord(ch) <= 126 for ch in key):
            return None
    except (OSError, KeyError, ValueError):
        return None
    return provider, port, key


def turn(payload, emit=None):
    cfg = config()
    if not cfg:
        return {'state': 'unavailable'}
    provider, port, key = cfg
    messages = payload.get('messages')
    if (not isinstance(messages, list) or not 1 <= len(messages) <= 13
            or any(not isinstance(m, dict) or m.get('role') not in ('user', 'assistant')
                   or not isinstance(m.get('content'), str) or len(m['content']) > 8000 for m in messages)
            or messages[-1]['role'] != 'user'):
        raise ValueError('对话内容无效或过长')
    client = http.client.HTTPConnection('127.0.0.1', port, timeout=2)
    try:
        try:
            client.connect()
        except OSError:
            return {'state': 'unavailable', 'provider': provider}
        client.sock.settimeout(45)
        streaming=emit is not None and provider=='Muse'
        voice=payload.get('voiceWav')
        if voice is not None and (provider!='Muse' or not streaming or not isinstance(voice,str) or len(voice)>940000):
            raise ValueError('语音输入无效')
        body = json.dumps({'model': os.environ.get('LEGO_PERSONAL_AGENT_MODEL', 'dot'), 'messages': messages, 'stream': streaming,**({'voiceWav':voice} if voice else {})}).encode()
        client.request('POST', '/v1/chat/completions', body,
                       {'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json'})
        with client.getresponse() as response:
            if response.status in (401, 403, 404):
                return {'state': 'unavailable', 'provider': provider}
            if response.status != 200:
                return {'state': 'uncertain', 'provider': provider}
            if streaming and response.getheader('Content-Type','').startswith('application/x-ndjson'):
                for _ in range(512):
                    line=response.readline(2_000_001)
                    if not line or len(line)>2_000_000:break
                    record=json.loads(line)
                    state=record.get('state')
                    if state=='transcript' and voice and isinstance(record.get('transcript'),str):
                        emit({'state':'transcript','transcript':record['transcript'][:2000]})
                        continue
                    if state in ('answered','partial'):
                        answer=record.get('answer')
                        if not isinstance(answer,str) or not answer.strip() or len(answer)>8000:break
                        value={'state':state,'provider':provider,'answer':answer}
                        if state=='answered':
                            audio=record.get('audio')
                            if provider=='Muse' and isinstance(audio,str) and 0<len(audio)<=1_900_000:
                                value['audio']=audio
                            if isinstance(record.get('audioError'),str):value['audioError']=record['audioError'][:200]
                            return value
                        emit(value)
                    elif state in ('unavailable','uncertain'):
                        return {'state':state,'provider':provider}
                    else:break
                return {'state':'uncertain','provider':provider}
            text = json.loads(response.read(262145))['choices'][0]['message']['content']
            if not isinstance(text, str) or not text.strip() or len(text) > 50000:
                return {'state': 'uncertain', 'provider': provider}
            return {'state': 'answered', 'provider': provider, 'answer': text}
    except (OSError, ValueError, KeyError, TypeError, IndexError, http.client.HTTPException):
        return {'state': 'uncertain', 'provider': provider}
    finally:
        client.close()
