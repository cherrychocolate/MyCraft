"""Loopback audio relay for an explicitly selected, paired Muse Gadget VM."""
import argparse
import asyncio
from contextlib import suppress
import json
import logging
import time

from musegadget import __version__, config, identity, muse_api, server_hosts, tls
from musegadget.link_client import DeviceDescription, LinkSession
from musegadget.voice_call import (
    FRAME_BYTES, ResponseDone, TranscriptDelta, TranscriptDone, VoiceCall, Working,
)
from websockets.asyncio.server import serve
from websockets.exceptions import ConnectionClosed


class BrowserAudio:
    def __init__(self):
        self.input = asyncio.Queue(maxsize=8)
        self.output = asyncio.Queue(maxsize=48)

    async def frames(self):
        while True:
            try:
                captured, pcm = await asyncio.wait_for(self.input.get(), .04)
            except asyncio.TimeoutError:
                yield bytes(FRAME_BYTES)
            else:
                if time.monotonic() - captured < .32:
                    yield pcm

    def receive(self, pcm):
        if self.input.full():
            self.input.get_nowait()
        self.input.put_nowait((time.monotonic(), pcm))

    def event(self, state, **fields):
        self.output.put_nowait(json.dumps({'state': state, **fields}, ensure_ascii=False))

    def write(self, pcm):
        self.output.put_nowait(pcm)

    def flush(self):
        kept = []
        while not self.output.empty():
            item = self.output.get_nowait()
            if isinstance(item, str) and json.loads(item)['state'] in ('ready', 'working'):
                kept.append(item)
        for item in kept:
            self.output.put_nowait(item)
        self.event('flush')

    def voice_event(self, event):
        if isinstance(event, (TranscriptDelta, TranscriptDone)):
            self.event('text', text=event.text, final=isinstance(event, TranscriptDone),
                       responseId=event.response_id)
        elif isinstance(event, Working):
            self.event('working', active=event.working)
        elif isinstance(event, ResponseDone):
            self.event('response_done', status=event.status, responseId=event.response_id)

    async def send_to(self, ws):
        while True:
            await ws.send(await self.output.get())


async def open_voice_session(vm_id, pairing, report=None):
    vms, status = await asyncio.wait_for(asyncio.to_thread(
        muse_api.fetch_vms_with_status, pairing['access_token'],
        muse_api.api_root(pairing.get('api_url_v2', '')),
    ), muse_api.FETCH_TIMEOUT_S)
    if report:
        await report('vm_lookup', status=status)
    matches = [vm for vm in vms if vm.get('vm_id') and (vm_id is None or vm['vm_id'] == vm_id)]
    if status != 200 or len(matches) != 1:
        raise ConnectionError('The selected Muse device is unavailable')
    node = identity.load_or_create().node_id
    session = LinkSession(
        noise_host=server_hosts.noise_host(pairing.get('noise_host')),
        vm_id=matches[0]['vm_id'], vm_auth_token=matches[0]['vm_auth_token'], app_id='hatch-web',
        register_device=False,
        device=DeviceDescription(node, 'Lego OS voice', __version__, {}),
        run_command=lambda *_: {'ok': False, 'error': 'Unsupported command'},
    )
    return session, node


async def bridge(ws, call, audio):
    async def receive():
        async for message in ws:
            if isinstance(message, bytes) and len(message) == FRAME_BYTES:
                if call.ready.is_set():
                    audio.receive(message)
            elif message == 'interrupt' and call.ready.is_set():
                await call.barge_in()
            else:
                if message == 'interrupt':
                    continue
                await ws.close(1003, 'Expected a 40 ms PCM frame')
                return

    async def ready():
        await call.ready.wait()
        audio.event('ready')

    async def run_call():
        await call.run(audio.frames(), audio, realtime_input=True)
        if not call.ready.is_set():
            raise ConnectionError("Muse closed the call without confirming admission")

    tasks = [asyncio.create_task(coro()) for coro in (receive, run_call)]
    tasks.append(asyncio.create_task(audio.send_to(ws)))
    readiness = asyncio.create_task(ready())
    try:
        done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        for task in done:
            task.result()
    finally:
        readiness.cancel()
        for task in tasks:
            task.cancel()
        await asyncio.gather(readiness, *tasks, return_exceptions=True)


async def run(args):
    lock = asyncio.Lock()

    async def handler(ws):
        if ws.request.path != '/voice':
            await ws.close(1008, 'Invalid route')
            return
        if lock.locked():
            await ws.close(1013, 'Kai already has an active Muse call')
            return
        async with lock:
            stop = asyncio.Event()
            connection = None
            call = None
            started = time.monotonic()
            phase = 'pairing'

            async def report(stage, **fields):
                ms = round((time.monotonic() - started) * 1000)
                logging.warning('Muse realtime +%s ms %s %s', ms, stage, fields)
                await ws.send(json.dumps({'state':'trace', 'stage':stage, 'ms':ms, **fields}))

            try:
                await report('relay')
                pairing = config.load_json(config.PAIRING_FILE)
                if not pairing or not pairing.get('access_token'):
                    await ws.send(json.dumps({'state':'error','message':'请先配对你的 Muse Gadget'}))
                    return
                phase = 'vm_lookup'
                opening = asyncio.create_task(open_voice_session(args.vm_id, pairing, report))
                closed = asyncio.create_task(ws.wait_closed())
                try:
                    done, _ = await asyncio.wait((opening, closed), return_when=asyncio.FIRST_COMPLETED)
                    if closed in done:
                        return
                    session, node = opening.result()
                finally:
                    opening.cancel()
                    closed.cancel()
                    await asyncio.gather(opening, closed, return_exceptions=True)
                connection = asyncio.create_task(session.run(stop))
                phase = 'transport'
                await session.wait_transport_ready(8)
                if ws.close_code is not None:
                    return
                audio = BrowserAudio()
                call = VoiceCall(session, device_id=node, thread_id=args.thread_id,
                                 half_duplex=not args.full_duplex, on_event=audio.voice_event)
                phase = 'admission'
                await report('transport_ready')
                await bridge(ws, call, audio)
            except ConnectionClosed:
                pass
            except Exception as error:
                status = getattr(error, 'status', None)
                logging.warning('Muse voice failed: %s (status %s)', type(error).__name__,
                                status if isinstance(status, int) else 'unavailable')
                if call is not None and status == 404 and not call.ready.is_set():
                    message = 'Muse 设备已连接，实时语音入口返回 404。麦克风音频尚未上传。'
                elif call is not None and call.ready.is_set():
                    message = 'Muse 实时通话已中断。'
                else:
                    message = '无法建立 Muse 实时通话，请检查已配对设备的连接。'
                with suppress(ConnectionClosed):
                    await report('failed', phase=phase, status=status if isinstance(status, int) else None,
                                 error=type(error).__name__)
                    await ws.send(json.dumps({'state': 'error', 'message': message,
                                              'status': status if isinstance(status, int) else None}))
            finally:
                stop.set()
                if connection:
                    try:
                        await asyncio.wait_for(connection, 3)
                    except Exception:
                        connection.cancel()

    async with serve(handler, '127.0.0.1', args.port, origins=[args.origin],
                     max_size=4096, max_queue=8, compression=None):
        print(f'Muse audio relay ready on 127.0.0.1:{args.port}', flush=True)
        await asyncio.Future()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--vm-id', help='Select a leased VM explicitly when the device has more than one')
    threads = parser.add_mutually_exclusive_group(required=True)
    threads.add_argument('--thread-id', help='An existing isolated Muse thread for this simulator')
    threads.add_argument('--main-thread', action='store_true', help='Explicitly use the main Muse conversation')
    parser.add_argument('--origin', default='http://127.0.0.1:8910')
    parser.add_argument('--port', type=int, default=8911)
    parser.add_argument('--full-duplex', action='store_true', help='Use headphones or browser echo cancellation')
    args = parser.parse_args()
    logging.getLogger('websockets').setLevel(logging.WARNING)
    if not config.load_json(config.PAIRING_FILE):
        parser.exit(1, 'No official SDK pairing found in the selected state directory.\n')
    tls.client_context()
    asyncio.run(run(args))


if __name__ == '__main__':
    main()
