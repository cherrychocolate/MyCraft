"""Account-scoped, durable state and replayable events for local Lego skills."""
import json
import time
import uuid
import personal_feed
import os
from pathlib import Path
import hashlib

# A local preview cannot attest remote account identities. Never carry an
# approval across server restarts, pairing replacements or profile edits.
BOOT = uuid.uuid4().hex
AGENTS = ('Muse','Gemini')


def binding(db, actor):
    if actor not in AGENTS:
        return None
    marker = BOOT + actor
    if actor == 'Muse':
        path = os.environ.get('LEGO_MUSE_PAIRING_FILE')
        if path:
            try:
                stat = Path(path).stat()
            except OSError:
                return None
            marker += str((stat.st_ino, stat.st_mtime_ns))
    elif db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='documents'").fetchone():
        marker += str([tuple(row) for row in db.execute(
            "SELECT id,revision FROM documents WHERE kind='model-profile' ORDER BY id")])
    return hashlib.sha256(marker.encode()).hexdigest()


def permissions(db, owner, session, scope):
    rows = db.execute('SELECT actor,binding FROM runtime_grants WHERE owner=? AND session=? AND scope=? AND expires>?',
                      (owner,session,scope,time.time()))
    return [actor for actor,saved in rows if saved and saved == binding(db,actor)]


def grant_version(db, owner, session, scope):
    rows = db.execute('SELECT actor,binding,expires FROM runtime_grants WHERE owner=? AND session=? AND scope=? ORDER BY actor',
                      (owner,session,scope))
    snapshot = [(actor,ref,expires,expires>time.time() and binding(db,actor)==ref)
                for actor,ref,expires in rows]
    return hashlib.sha256(encode(snapshot).encode()).hexdigest()


def set_permissions(db, owner, session, scope, actors):
    if not isinstance(actors,list) or len(actors)>len(AGENTS) or any(a not in AGENTS for a in actors):
        raise ValueError('无效的助手授权')
    db.execute('DELETE FROM runtime_grants WHERE owner=? AND session=? AND scope=?',(owner,session,scope))
    for actor in set(actors):
        ref=binding(db,actor)
        if not ref:
            raise ValueError('助手尚未连接')
        db.execute('INSERT INTO runtime_grants VALUES(?,?,?,?,?,?)',
                   (owner,session,scope,actor,ref,time.time()+3600))

from dataclasses import dataclass


@dataclass(frozen=True)
class Principal:
    owner: str
    actor: str
    scopes: frozenset


def initialize(connect):
    with connect() as db:
        db.executescript("""
        CREATE TABLE IF NOT EXISTS runtime_grants(
          owner TEXT, session TEXT, scope TEXT, actor TEXT, binding TEXT NOT NULL, expires REAL,
          PRIMARY KEY(owner,session,scope,actor));
        CREATE TABLE IF NOT EXISTS runtime_sessions(
          owner TEXT, session TEXT, skill TEXT, revision INTEGER, body TEXT,
          PRIMARY KEY(owner,session));
        CREATE TABLE IF NOT EXISTS runtime_events(
          seq INTEGER PRIMARY KEY, owner TEXT, session TEXT, actor TEXT,
          operation TEXT, command_id TEXT, request TEXT, receipt TEXT, created REAL,
          UNIQUE(owner,command_id));
        CREATE INDEX IF NOT EXISTS runtime_history ON runtime_events(owner,session,seq);
        CREATE TABLE IF NOT EXISTS runtime_jobs(
          owner TEXT, session TEXT, job TEXT, due REAL, lease TEXT, expires REAL,
          PRIMARY KEY(owner,session,job));
        CREATE INDEX IF NOT EXISTS runtime_due ON runtime_jobs(due);
        """)


def encode(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, allow_nan=False)


class Runtime:
    def __init__(self, connect):
        self.connect = connect
        self.skills = {}
        initialize(connect)

    def register(self, skill, operations):
        if skill in self.skills:
            raise ValueError('重复技能')
        self.skills[skill] = dict(operations)

    def invoke(self, principal, session, skill, operation, args=None, *, command_id=None, expected=None):
        scope = f'{skill}.{operation}'
        if not principal.owner or scope not in principal.scopes:
            raise PermissionError('未授权操作')
        args = {} if args is None else args
        if not isinstance(args, dict) or not isinstance(session, str) or not 0 < len(session) <= 128:
            raise ValueError('无效请求')
        mutations = self.skills[skill]
        with self.connect() as db:
            if principal.actor in AGENTS and operation!='read':
                raise PermissionError('当前助手仅有读取权限')
            if skill=='feed' and principal.actor!='controller' and operation!='read':
                raise PermissionError('助手只能读取当前条目')
            if operation in mutations:
                db.execute('BEGIN IMMEDIATE')
                if not isinstance(command_id, str) or not 0 < len(command_id) <= 128:
                    raise ValueError('写入需要操作编号')
                request = encode([session, scope, args, expected, principal.actor])
                old = db.execute('SELECT request,receipt FROM runtime_events WHERE owner=? AND command_id=?',
                                 (principal.owner, command_id)).fetchone()
                if old:
                    if old[0] != request:
                        raise ValueError('操作编号已用于其他请求')
                    return json.loads(old[1])
            if operation not in mutations:
                db.execute('BEGIN')
            row = db.execute('SELECT skill,revision,body FROM runtime_sessions WHERE owner=? AND session=?',
                             (principal.owner, session)).fetchone()
            if row and row[0] != skill:
                raise ValueError('会话类型不匹配')
            revision, state = (row[1], json.loads(row[2])) if row else (0, {})
            if principal.actor in AGENTS and principal.actor not in permissions(db,principal.owner,session,scope):
                raise PermissionError('请在阅读或个人头条中授权当前助手，授权有效期一小时')
            if skill=='feed' and principal.actor!='controller':
                if operation!='read':
                    raise PermissionError('请在个人头条内授权此助手读取当前条目')
                # Project before crossing the agent boundary. Never expose the event log.
                item=state.get('current')
                row=db.execute('SELECT body FROM feed_pool WHERE owner=? AND id=?',
                               (principal.owner,item)).fetchone()
                current=None
                if row:
                    visible=personal_feed.rank(state,[json.loads(row[0])],time.time())
                    if visible:
                        current={k:visible[0][k] for k in ('title','source','video')}
                        current['offset']=state.get('offset',0)
                        media=state.get('media')
                        if media:
                            current['playback']=media['phase'] if time.time()-media['at']<12 else 'last_seen'
                return {'revision':revision,'current':current}
            if operation == 'read':
                return {'revision': revision, 'state': state}
            if operation == 'events':
                rows = db.execute('SELECT seq,actor,operation,created FROM runtime_events WHERE owner=? AND session=? AND seq>? ORDER BY seq LIMIT 100',
                                  (principal.owner, session, int(args.get('after', 0))))
                return [dict(r) for r in rows]
            if type(expected) is not int or expected != revision:
                raise ValueError('会话已更新，请重新读取')
            if skill=='feed' and operation=='share':
                set_permissions(db,principal.owner,session,'feed.read',args.get('agents'))
            if skill=='feed' and operation=='stop':
                db.execute('DELETE FROM runtime_jobs WHERE owner=? AND session=? AND job=?',
                           (principal.owner,session,'feed.refresh'))
            if skill == 'feed' and operation == 'configure':
                db.execute('INSERT OR REPLACE INTO runtime_jobs VALUES(?,?,?,?,NULL,NULL)',
                           (principal.owner,session,'feed.refresh',time.time()))
            if skill == 'feed' and operation == 'feedback':
                if not db.execute('SELECT 1 FROM feed_pool WHERE owner=? AND id=?',
                                  (principal.owner,args.get('id'))).fetchone():
                    raise ValueError('内容不可用')
            updated = mutations[operation](state, args)
            receipt = {'revision': revision+1, 'state': updated, 'commandId': command_id}
            db.execute('INSERT OR REPLACE INTO runtime_sessions VALUES(?,?,?,?,?)',
                       (principal.owner, session, skill, revision+1, encode(updated)))
            db.execute('INSERT INTO runtime_events(owner,session,actor,operation,command_id,request,receipt,created) VALUES(?,?,?,?,?,?,?,?)',
                       (principal.owner, session, principal.actor, scope, command_id, request, encode(receipt), time.time()))
            return receipt

    def schedule(self, owner, session, job, due):
        with self.connect() as db:
            db.execute('INSERT OR IGNORE INTO runtime_jobs VALUES(?,?,?,?,NULL,NULL)', (owner,session,job,due))

    def claim(self, now, lease_seconds=60, *, kind=None):
        with self.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            row = db.execute('SELECT * FROM runtime_jobs WHERE due<=? AND (expires IS NULL OR expires<=?) AND (? IS NULL OR job=?) ORDER BY due LIMIT 1',
                             (now,now,kind,kind)).fetchone()
            if row is None:
                return None
            token = uuid.uuid4().hex
            db.execute('UPDATE runtime_jobs SET lease=?,expires=? WHERE owner=? AND session=? AND job=?',
                       (token, now+lease_seconds, row['owner'], row['session'], row['job']))
            return {**dict(row), 'lease': token, 'expires': now+lease_seconds}

    def finish(self, job, next_due):
        with self.connect() as db:
            return db.execute('UPDATE runtime_jobs SET due=?,lease=NULL,expires=NULL WHERE owner=? AND session=? AND job=? AND lease=?',
                              (next_due,job['owner'],job['session'],job['job'],job['lease'])).rowcount == 1


def checkpoint(state, args):
    if 'scroll' in args and (type(args['scroll']) is not int or not 0 <= args['scroll'] <= 10000000):
        raise ValueError('阅读位置无效')
    if 'anchor' in args:
        anchor = args['anchor']
        if (not isinstance(anchor, list) or len(anchor) != 2 or
                any(type(x) is not int or not 0 <= x <= 1000000 for x in anchor)):
            raise ValueError('段落位置无效')
    if set(args) - {'scroll', 'anchor'} != {'book','chapter','page'} or not isinstance(args['book'], str) or not 0 < len(args['book']) <= 100:
        raise ValueError('缺少书名或进度')
    if any(type(args[k]) is not int or not 1 <= args[k] <= 100000 for k in ('chapter','page')):
        raise ValueError('章节或页码无效')
    return dict(args)


def open_runtime(connect):
    runtime = Runtime(connect)
    personal_feed.init(runtime)
    runtime.register('reader', {'checkpoint': checkpoint})
    return runtime


def reader_request(runtime, actor, payload):
    books = ('journey', 'dream', 'kingdoms')
    book = payload.get('book')
    if not isinstance(book,str) or book not in books:
        raise ValueError('无效的书籍编号')
    if actor not in ('controller',*AGENTS):
        raise PermissionError('未知助手')
    if payload.get('operation')=='access':
        if actor!='controller':
            raise PermissionError('仅控制器可授权')
        with runtime.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            target=('local-preview','reader/'+book,'reader.read')
            if 'agents' in payload:
                if 'version' in payload and payload['version']!=grant_version(db,*target):
                    raise ValueError('授权已变化，请重新打开授权面板')
                set_permissions(db,*target,payload['agents'])
            return {'agents':permissions(db,*target),'version':grant_version(db,*target)}
    if payload.get('operation') == 'checkpoint' and (not isinstance(payload.get('args'), dict) or payload['args'].get('book') != book):
        raise ValueError('书籍和进度不匹配')
    scopes = {'reader.read'}
    if actor == 'controller':
        scopes.add('reader.checkpoint')
    principal = Principal('local-preview', actor, scopes)
    return runtime.invoke(principal, 'reader/'+book, 'reader', payload.get('operation', 'read'),
                          payload.get('args'), command_id=payload.get('commandId'),
                          expected=payload.get('expected'))


def feed_request(runtime, payload, owner='local-preview'):
    op=payload.get('operation','read')
    if op=='watch':
        # Compare opaque versions only. No event bodies, prompts or reading history.
        with runtime.connect() as db:
            db.execute('BEGIN')
            session=personal_feed.SESSION
            row=db.execute('SELECT revision FROM runtime_sessions WHERE owner=? AND session=?',(owner,session)).fetchone()
            updated=db.execute('SELECT updated FROM feed_sync WHERE owner=?',(owner,)).fetchone()
            return {'revision':row[0] if row else 0,'updated':updated[0] if updated else None,
                    'agents':permissions(db,owner,session,'feed.read')}
    if op=='draft':
        return personal_feed.draft(payload.get('text'))
    controller=Principal(owner,'controller',{'feed.read','feed.configure','feed.feedback','feed.share','feed.policy','feed.stop'})
    session=personal_feed.SESSION
    if op=='refresh':
        with runtime.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            if not db.execute('SELECT 1 FROM runtime_sessions WHERE owner=? AND session=?',(owner,session)).fetchone():
                raise ValueError('请先订阅')
            db.execute("""INSERT INTO runtime_jobs VALUES(?,?,?, ?,NULL,NULL)
                ON CONFLICT(owner,session,job) DO UPDATE SET due=excluded.due WHERE lease IS NULL""",
                       (owner,session,'feed.refresh',time.time()))
    elif op!='read':
        runtime.invoke(controller,session,'feed',op,payload.get('args'),
                       command_id=payload.get('commandId'),expected=payload.get('expected'))
    result=runtime.invoke(controller,session,'feed','read')
    state=result['state']
    if not state:
        return dict(result,items=[],sources=list(personal_feed.SOURCES),topics=list(personal_feed.TOPICS))
    with runtime.connect() as db:
        state['agents']=permissions(db,owner,session,'feed.read')
        rows=personal_feed.rows_for(db,owner)
        sync=db.execute('SELECT updated,failures FROM feed_sync WHERE owner=?',(owner,)).fetchone()
        job=db.execute('SELECT due,expires FROM runtime_jobs WHERE owner=? AND session=? AND job=?',
                       (owner,session,'feed.refresh')).fetchone()
        health={row[0]:{'success':row[1],'issue':row[2]} for row in db.execute(
            'SELECT source,success,issue FROM feed_source_state WHERE owner=?',(owner,))
            if row[0] in state['config']['sources']}
        pending=bool(job and job[0]<=time.time())
        hidden=[{'id':r['id'],'title':r['title']} for r in rows
                if state.get('feedback',{}).get(r['id'])=='hide' and r['source'] in state['config']['sources']]
    ranked=personal_feed.rank(state,rows,time.time())
    visible=ranked[:100]
    visible.extend(r for r in ranked[100:] if r['id']==state.get('current') or r['id'] in state.get('favorites',{}))
    return dict(result,items=visible,hidden=hidden,health=health,nextRefresh=job[0] if job else None,
                refreshing=bool(job and job[1] and job[1]>time.time()),
                updated=sync[0] if sync else None,failed=json.loads(sync[1]) if sync else [],
                pending=bool(pending),sources=list(personal_feed.SOURCES),topics=list(personal_feed.TOPICS))


def feed_current(runtime, actor, owner='local-preview'):
    if actor not in ('Muse','Gemini'):
        raise PermissionError('未知助手')
    return runtime.invoke(Principal(owner,actor,{'feed.read'}),personal_feed.SESSION,'feed','read')
