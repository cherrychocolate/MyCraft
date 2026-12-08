"""Loopback-only Gemini voice transport for the Kai acceptance simulator."""
import argparse
import asyncio
import base64
import json
import time
import urllib.error
import urllib.parse
import urllib.request
from contextlib import suppress

from websockets.asyncio.client import connect
from websockets.asyncio.server import serve
from websockets.exceptions import ConnectionClosed

import model_gateway
import os_audio

ORIGIN = 'http://127.0.0.1:8910'
GOOGLE = 'generativelanguage.googleapis.com'
TRANSCRIBE = 'gemini-3.5-transcribe-live'
SPEAK = 'gemini-3.8-flash-lite-tts'
LIVE_URL = f'wss://{GOOGLE}/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent'


def api_key():
    for profile in model_gateway.profiles():
        if (profile.get('provider') == 'Gemini' and profile.get('storage') in ('keychain', 'environment')
                and profile.get('enabled') and urllib.parse.urlsplit(profile.get('baseUrl', '')).hostname == GOOGLE):
            try:
                return model_gateway.credential(profile)
            except (ValueError, OSError):
                continue
    raise ValueError('No configured Google Gemini credential')


async def emit(socket, state, **fields):
    await socket.send(json.dumps({'state': state, **fields}, ensure_ascii=False))


async def transcribe(client, key):
    setup = {'setup': {
        'model': 'models/' + TRANSCRIBE, 'generationConfig': {'responseModalities': ['TEXT']},
        'inputAudioTranscription': {'languageCodes': []},
        'realtimeInputConfig': {'automaticActivityDetection': {'disabled': True}},
    }}
    uri = LIVE_URL + '?' + urllib.parse.urlencode({'key': key})
    async with connect(uri, open_timeout=8, max_size=65_536) as upstream:
        await upstream.send(json.dumps(setup))
        started = json.loads(await asyncio.wait_for(upstream.recv(), 8))
        if 'setupComplete' not in started:
            raise ConnectionError('Google live setup was rejected')
        await emit(client, 'ready', model=TRANSCRIBE)

        async def upload():
            recording = False
            sent = 0
            async for item in client:
                if item == 'start' and not recording:
                    recording, sent = True, 0
                    data = {'activityStart': {}}
                elif item == 'end' and recording:
                    recording = False
                    data = {'activityEnd': {}}
                elif isinstance(item, bytes) and recording and 0 < len(item) <= 6400 and len(item) % 2 == 0:
                    sent += len(item)
                    if sent > 32_000 * 45:
                        raise ValueError('Audio turn exceeds 45 seconds')
                    data = {'audio': {'mimeType': 'audio/pcm;rate=16000', 'data': base64.b64encode(item).decode()}}
                else:
                    raise ValueError('Invalid local audio frame')
                await upstream.send(json.dumps({'realtimeInput': data}))

        async def download():
            async for packet in upstream:
                message = json.loads(packet)
                content = message.get('serverContent', {})
                preview = content.get('interimInputTranscription', {}).get('text')
                final = content.get('inputTranscription', {}).get('text')
                if isinstance(preview, str) and preview.strip():
                    await emit(client, 'preview', text=preview[:2000])
                if isinstance(final, str) and final.strip():
                    await emit(client, 'segment', text=final[:2000])
                # Transcribe Live reports generationComplete for manual VAD turns.
                if content.get('generationComplete'):
                    await emit(client, 'end')

        tasks = [asyncio.create_task(fn()) for fn in (upload, download)]
        try:
            done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
            for task in done:
                task.result()
        finally:
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)


def speech_frames(key, text):
    body = {
        'model': SPEAK, 'stream': True, 'response_format': {'type': 'audio'},
        'input': [{'type': 'user_input', 'content': [{'type': 'text', 'text': text}]}],
        'generation_config': {'speech_config': [{'voice': 'Kore'}]},
    }
    request = urllib.request.Request(f'https://{GOOGLE}/v1beta/interactions', json.dumps(body).encode(), {
        'Content-Type': 'application/json', 'x-goog-api-key': key,
    })
    with urllib.request.urlopen(request, timeout=12) as response:
        for line in response:
            if not line.startswith(b'data:'):
                continue
            data = line[5:].strip()
            if data == b'[DONE]':
                break
            event = json.loads(data)
            delta = event.get('delta', {})
            if event.get('event_type') == 'step.delta' and delta.get('type') == 'audio' and delta.get('data'):
                yield base64.b64decode(delta['data'], validate=True)
            elif event.get('event_type') in ('error', 'interaction.failed'):
                raise ConnectionError('Google audio generation failed')


async def speak(client, key):
    text = await asyncio.wait_for(client.recv(), 4)
    if not isinstance(text, str) or not text.strip() or len(text) > 1200:
        raise ValueError('Invalid text for speech')
    frames = speech_frames(key, text)
    sent = 0
    try:
        while client.close_code is None:
            frame = await asyncio.to_thread(next, frames, None)
            if frame is None:
                break
            sent += len(frame)
            if sent > 48_000 * 120:
                raise ValueError('Audio response too long')
            await client.send(frame)
    finally:
        frames.close()
    if not sent:
        raise ConnectionError('Google returned no audio')
    await emit(client, 'done')


async def run(port):
    lanes = {'/transcribe': (asyncio.Semaphore(1), transcribe), '/speak': (asyncio.Semaphore(2), speak),
             '/audio/transcribe': (asyncio.Semaphore(2), transcribe)}
    used_leases = {}

    async def handler(client):
        request = urllib.parse.urlsplit(client.request.path)
        route = lanes.get(request.path)
        if not route:
            await client.close(1008)
            return
        lock, operation = route
        if lock.locked():
            await emit(client, 'error', message='Google 语音通道正在使用')
            return
        if request.path == '/audio/transcribe':
            try:
                claims = os_audio.verify(urllib.parse.parse_qs(request.query).get('lease', [''])[0])
                for nonce, expiry in list(used_leases.items()):
                    if expiry < time.time():
                        del used_leases[nonce]
                if claims['nonce'] in used_leases:
                    raise ValueError('Lease already used')
                used_leases[claims['nonce']] = claims['expires']
            except (OSError, ValueError, TypeError, KeyError):
                await emit(client, 'error', message='OS 音频授权无效或已过期')
                return
        async with lock:
            try:
                await operation(client, await asyncio.to_thread(api_key))
            except ConnectionClosed as err:
                if client.close_code is None:
                    await emit(client, 'error', message=f'Google 连接中断（{err.rcvd.code if err.rcvd else "断开"}）')
            except Exception as err:
                status = getattr(err, 'code', None) or getattr(getattr(err, 'response', None), 'status_code', None)
                detail = f'HTTP {status}' if type(status) is int else type(err).__name__
                with suppress(ConnectionClosed):
                    await emit(client, 'error', message=f'Google {"转写" if operation is transcribe else "播报"}失败（{detail}）')

    async with serve(handler, '127.0.0.1', port, origins=[ORIGIN], max_size=8192, max_queue=8, compression=None):
        print(f'Kai Google voice listening on 127.0.0.1:{port}', flush=True)
        await asyncio.Future()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=8914)
    asyncio.run(run(parser.parse_args().port))
