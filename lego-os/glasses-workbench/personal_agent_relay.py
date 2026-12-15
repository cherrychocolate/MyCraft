"""Optional local gateway to a user's already authorized personal agent."""
import http.client
import json
import os
from pathlib import Path
import re


def muse_chat_id(value):
    if value is None:
        return None
    if not isinstance(value, str) or not re.fullmatch(
        r'[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}', value
    ):
        raise ValueError('Muse 会话标识无效')
    return value.lower()


def muse_timing(record):
    return {
        key: record[key]
        for key in ('sendStartMs', 'ackMs', 'firstTextMs', 'textDoneMs')
        if type(record.get(key)) is int and 0 <= record[key] <= 45000
    }


def muse_local_evidence(value):
    if not isinstance(value, list) or len(value) > 8:
        return []
    return [
        {'id': item['id'], 'title': item['title'][:160], 'channel': item['channel'][:100]}
        for item in value if isinstance(item, dict)
        and isinstance(item.get('id'), str) and re.fullmatch(r'[A-Za-z0-9_-]{11}', item['id'])
        and isinstance(item.get('title'), str) and isinstance(item.get('channel'), str)
    ]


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
        return {'state': 'unavailable', 'reason': 'bridge_not_configured'}
    provider, port, key = cfg
    messages = payload.get('messages')
    if (not isinstance(messages, list) or not 1 <= len(messages) <= 13
            or any(not isinstance(m, dict) or m.get('role') not in ('user', 'assistant')
                   or not isinstance(m.get('content'), str) or len(m['content']) > 8000 for m in messages)
            or messages[-1]['role'] != 'user'):
        raise ValueError('对话内容无效或过长')
    chat_id = muse_chat_id(payload.get('museChatId')) if provider == 'Muse' else None
    client = http.client.HTTPConnection('127.0.0.1', port, timeout=2)
    try:
        try:
            client.connect()
        except OSError:
            return {'state': 'unavailable', 'provider': provider, 'reason': 'bridge_unreachable'}
        client.sock.settimeout(45)
        streaming=emit is not None and provider=='Muse'
        voice=payload.get('voiceWav')
        if voice is not None and (provider!='Muse' or not streaming or not isinstance(voice,str) or len(voice)>940000):
            raise ValueError('语音输入无效')
        request = {'model': os.environ.get('LEGO_PERSONAL_AGENT_MODEL', 'dot'), 'messages': messages, 'stream': streaming}
        turn_id = muse_chat_id(payload.get('clientTurnId')) if streaming else None
        if turn_id:
            request['clientTurnId'] = turn_id
        if voice:
            request['voiceWav'] = voice
        if streaming and payload.get('osTools') is True:
            request['osTools'] = True
            context = payload.get('osContext')
            if isinstance(context, dict):
                request['osContext'] = context
            if not voice:
                request['localEvidence'] = muse_local_evidence(payload.get('localEvidence'))
        if chat_id:
            request['museChatId'] = chat_id
        body = json.dumps(request).encode()
        client.request('POST', '/v1/chat/completions', body,
                       {'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json'})
        with client.getresponse() as response:
            if turn_id and response.status in (409, 410):
                return {'state': 'busy' if response.status == 409 else 'cancelled', 'provider': provider}
            if response.status in (401, 403):
                return {'state': 'unavailable', 'provider': provider, 'reason': 'bridge_auth_rejected'}
            if response.status == 404:
                try:
                    detail = json.loads(response.read(2048))
                except (ValueError, UnicodeError):
                    detail = None
                reason = (detail.get('reason') if isinstance(detail, dict)
                          and detail.get('reason') in ('bridge_session_missing','cloud_502') else 'bridge_404')
                return {'state': 'unavailable', 'provider': provider, 'reason': reason}
            if response.status != 200:
                return {'state': 'uncertain', 'provider': provider}
            if streaming and response.getheader('Content-Type','').startswith('application/x-ndjson'):
                for _ in range(512):
                    line=response.readline(2_000_001)
                    if not line or len(line)>2_000_000:break
                    record=json.loads(line)
                    state=record.get('state')
                    if state == 'tool' and request.get('osTools'):
                        emit(record)
                        continue
                    if state == 'ack' and record.get('modality') in ('text', 'voice'):
                        emit({'state': state, 'provider': provider, 'modality': record['modality'], **muse_timing(record)})
                        continue
                    if state == 'text_done' and record.get('modality') in ('text', 'voice'):
                        emit({'state': state, 'modality': record['modality'], **muse_timing(record)})
                        continue
                    if state=='transcript' and voice and isinstance(record.get('transcript'),str):
                        emit({'state':'transcript','transcript':record['transcript'][:2000]})
                        continue
                    if state in ('answered','partial'):
                        answer=record.get('answer')
                        if not isinstance(answer,str) or not answer.strip() or len(answer)>8000:break
                        value={'state':state,'provider':provider,'answer':answer}
                        value.update(muse_timing(record))
                        if record.get('textSource') in ('delta', 'message'):
                            value['textSource'] = record['textSource']
                        if state=='answered':
                            audio=record.get('audio')
                            if provider=='Muse' and isinstance(audio,str) and 0<len(audio)<=1_900_000:
                                value['audio']=audio
                            if isinstance(record.get('audioError'),str):value['audioError']=record['audioError'][:200]
                            return value
                        emit(value)
                    elif state in ('unavailable','uncertain','cancelled'):
                        value = {'state':state,'provider':provider}
                        if state == 'unavailable' and record.get('reason') in ('device_not_registered','cloud_502'):
                            value['reason'] = record['reason']
                        return value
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


def tool_result(payload):
    return send_control('/v1/os-tool-result', payload)


def cancel_turn(payload):
    turn_id = muse_chat_id(payload.get('clientTurnId'))
    return bool(turn_id and send_control('/v1/cancel-turn', {'clientTurnId': turn_id}))


def send_control(path, payload):
    cfg = config()
    if not cfg or cfg[0] != 'Muse':
        return False
    body = json.dumps(payload, ensure_ascii=False).encode()
    if len(body) > 20000:
        return False
    _, port, key = cfg
    client = http.client.HTTPConnection('127.0.0.1', port, timeout=2)
    try:
        client.request('POST', path, body, {
            'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json',
        })
        with client.getresponse() as response:
            return response.status == 200
    except (OSError, http.client.HTTPException):
        return False
    finally:
        client.close()
