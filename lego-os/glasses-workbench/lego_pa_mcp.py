"""Stdio MCP bridge for a trusted PA client running beside the local workbench.

No shell, browser, arbitrary HTTP, or other skills are exposed. Start with the
same GLASSHOUSE_DATA as the simulator. Installing a draft requires local UI.
"""
import argparse
import hmac
import json
import os
import secrets
import stat
import sys
from datetime import datetime, timezone
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from installed_skills import registry
from server import connect, init

TOOLS = {
    'draft_pomodoro': ('draft', {
        'description':'Prepare a Lego OS Pomodoro template draft. The user must confirm it inside Lego OS.',
        'inputSchema':{'type':'object','properties':{'minutes':{'type':'integer','minimum':1,'maximum':180},'title':{'type':'string','maxLength':60}},'additionalProperties':False}}),
    'read_pomodoro': ('status', {
        'description':'Read the installed Lego OS Pomodoro countdown, without personal history.',
        'inputSchema':{'type':'object','properties':{},'additionalProperties':False}}),
}
PROBE = 'probe_pomodoro_connector'
PROBE_TOOL = {'name': PROBE, 'description': 'Verify the Lego OS test connection without reading or writing user data.',
              'inputSchema': {'type': 'object', 'properties': {}, 'additionalProperties': False},
              'annotations': {'readOnlyHint': True}}


def dispatch(method, args, profile='default'):
    if method=='initialize':
        supported=('2024-11-05','2025-03-26','2025-06-18','2025-11-25')
        asked=args.get('protocolVersion')
        return {'protocolVersion':asked if asked in supported else supported[-1], 'capabilities':{'tools':{}},'serverInfo':{'name':'lego-os-pomodoro','version':'1.0.0'}}
    if method=='ping':
        return {}
    if method=='tools/list':
        return {'tools':[PROBE_TOOL] if profile=='probe' else [{'name':name,**tool} for name,(_,tool) in TOOLS.items()]}
    if method=='tools/call':
        try:
            if profile=='probe':
                if args.get('name')!=PROBE or args.get('arguments',{})!={}:
                    raise ValueError('Only the read-only connection probe is available.')
                return {'content':[{'type':'text','text':'Lego OS Pomodoro connector reachable.'}]}
            op,_=TOOLS[args.get('name')]
            params=args.get('arguments',{})
            if not isinstance(params,dict) or params.keys()-({'title','minutes'} if op=='draft' else set()):
                raise ValueError('无效的技能参数')
            value=registry.invoke(connect,{'skill':'pomodoro','operation':op,'args':params},actor='pa')
            if profile=='pomodoro':
                if op=='status':
                    timer=value.get('timer')
                    value={'timer':{k:timer[k] for k in ('phase','remaining','minutes')} if timer else None}
                else:
                    draft=value['draft']
                    value={'draft':{k:draft[k] for k in ('id','minutes','expiresAt')},'requiresKaiConfirmation':True}
            return {'content':[{'type':'text','text':json.dumps(value,ensure_ascii=False)}]}
        except (KeyError,ValueError,TypeError) as e:
            return {'isError':True,'content':[{'type':'text','text':str(e)}]}
    raise KeyError(method)


def reply_to(msg, profile='default'):
    if not isinstance(msg,dict) or msg.get('jsonrpc')!='2.0' or not isinstance(msg.get('method'),str):
        return {'jsonrpc':'2.0','id':None,'error':{'code':-32600,'message':'Invalid request'}}
    if 'id' not in msg:
        return None
    reply={'jsonrpc':'2.0','id':msg['id']}
    try:
        reply['result']=dispatch(msg['method'],msg.get('params',{}),profile)
    except (ValueError,TypeError,KeyError,AttributeError):
        reply['error']={'code':-32601,'message':'Invalid parameters or unknown method'}
    return reply


def run():
    init()
    for line in sys.stdin:
        try:
            reply=reply_to(json.loads(line))
        except ValueError:
            reply={'jsonrpc':'2.0','id':None,'error':{'code':-32700,'message':'Invalid JSON'}}
        if reply is not None:
            print(json.dumps(reply,ensure_ascii=False),flush=True)


def local_token(file):
    """Keep credentials out of source, terminal output, and child process arguments."""
    flags=os.O_NOFOLLOW|os.O_CLOEXEC
    try:
        fd=os.open(file,os.O_WRONLY|os.O_CREAT|os.O_EXCL|flags,0o600)
    except FileExistsError:
        fd=os.open(file,os.O_RDONLY|os.O_NONBLOCK|flags)
        with os.fdopen(fd) as source:
            details=os.fstat(source.fileno())
            if not stat.S_ISREG(details.st_mode) or details.st_uid!=os.getuid() or details.st_mode&0o077:
                raise SystemExit('The bridge token file must be a private file owned by this user (0600).')
            return source.read(256).strip()
    with os.fdopen(fd,'w') as target:
        token=secrets.token_urlsafe(40)
        target.write(token+'\n')
        return token


def serve(port, file=None, profile='default'):
    token=local_token(file) if file else os.environ.get('LEGO_PA_BRIDGE_TOKEN','')
    if len(token)<32 or not token.isascii():
        raise SystemExit('Set a dedicated LEGO_PA_BRIDGE_TOKEN (at least 32 ASCII characters).')
    expected=('Bearer '+token).encode()

    class Handler(BaseHTTPRequestHandler):
        def log_message(self,*args): pass
        def respond(self,status,payload=None):
            data=json.dumps(payload,ensure_ascii=False).encode() if payload is not None else b''
            self.send_response(status)
            self.send_header('Cache-Control','no-store')
            if status==401:
                self.send_header('WWW-Authenticate','Bearer')
            self.send_header('Content-Length',str(len(data)))
            if data: self.send_header('Content-Type','application/json; charset=utf-8')
            self.end_headers()
            if data: self.wfile.write(data)
        def do_GET(self): self.respond(405)
        def do_POST(self):
            if self.path!='/mcp': return self.respond(404)
            if self.headers.get('Origin'): return self.respond(403)
            if not hmac.compare_digest(self.headers.get('Authorization','').encode(),expected):
                return self.respond(401)
            try:
                size=int(self.headers.get('Content-Length','0'))
                if not 0<size<=16384: return self.respond(413)
                if self.headers.get_content_type()!='application/json': return self.respond(415)
                self.connection.settimeout(5)
                msg=json.loads(self.rfile.read(size))
                reply=reply_to(msg,profile)
            except (ValueError,TimeoutError):
                return self.respond(400)
            if profile!='default' and isinstance(msg,dict) and msg.get('method')=='tools/call':
                args=msg.get('params')
                name=args.get('name') if isinstance(args,dict) else None
                name=name if isinstance(name,str) and name in [PROBE,*TOOLS] else 'unknown'
                result=(reply or {}).get('result',{})
                outcome='ok' if result and not result.get('isError') else 'rejected'
                print(f'{datetime.now(timezone.utc).isoformat()} mcp profile={profile} tool={name} result={outcome}',flush=True)
            return self.respond(202 if reply is None else 200,reply)

    if profile!='probe':
        init()
    with ThreadingHTTPServer(('127.0.0.1',port),Handler) as http:
        print(f'Lego OS PA bridge listening on http://127.0.0.1:{http.server_port}/mcp',flush=True)
        http.serve_forever()


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--http-port',type=int)
    parser.add_argument('--token-file',type=Path)
    parser.add_argument('--profile',choices=('default','probe','pomodoro'),default='default')
    args=parser.parse_args()
    if args.token_file and args.http_port is None:parser.error('--token-file requires --http-port')
    if args.profile!='default' and (args.http_port is None or not args.token_file):
        parser.error('Restricted profiles require --http-port and an independent --token-file.')
    serve(args.http_port,args.token_file,args.profile) if args.http_port is not None else run()
