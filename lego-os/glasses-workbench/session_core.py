"""Shared local session storage, skill capabilities, and A2UI contract."""
import json


def load(c, ident, kind):
    row = c.execute('SELECT body,revision FROM documents WHERE id=? AND kind=?', (ident, kind)).fetchone()
    if not row:
        raise ValueError('此 Session 不存在或没有对应权限')
    return json.loads(row['body']), row['revision']


def put(c, doc, kind, rev, now):
    data = json.dumps(doc, ensure_ascii=False)
    if rev:
        c.execute('UPDATE documents SET body=?,revision=?,updated=? WHERE id=? AND kind=?', (data, rev+1, now, doc['id'], kind))
    else:
        c.execute('INSERT INTO documents VALUES(?,?,?,?,?)', (doc['id'],kind,data,1,now))
    return {**doc, 'revision':rev+1}


def optional(c, ident, kind):
    row = c.execute('SELECT body,revision FROM documents WHERE id=? AND kind=?',(ident,kind)).fetchone()
    return (json.loads(row['body']),row['revision']) if row else (None,0)


def event(doc, name, now, **fields):
    doc['events'] = [*doc.get('events', []), {'type':name, 'at':now, **fields}][-50:]


def panel(session_id, title, *, value=None, detail=None, actions=()):
    """UI data only. No script, layout coordinates, URLs or caller-owned attributes."""
    return {'version':1,'type':'summary','sessionId':session_id,'title':title,
            'value':value,'detail':detail,'actions':[{'id':a,'label':label} for a,label in actions]}


class Registry:
    def __init__(self):
        self.skills = {}

    def register(self, name, surfaces, operations, handler):
        if name in self.skills:
            raise ValueError('技能重复注册')
        self.skills[name] = (tuple(surfaces),operations,handler)

    def catalog(self, actor):
        return [{'name':name,'version':1,'surfaces':surfaces,'operations':{
            op:{'effect':effect} for op,(audience,effect) in ops.items() if actor in audience}}
            for name,(surfaces,ops,_) in self.skills.items() if any(actor in group for group,_ in ops.values())]

    def invoke(self, connect, request, *, actor):
        if request.get('operation')=='catalog':
            return {'skills':self.catalog(actor)}
        ident, operation = request.get('skill'), request.get('operation')
        args = request.get('args',{})
        if not isinstance(ident,str) or not isinstance(operation,str) or not isinstance(args,dict):
            raise ValueError('无效的技能请求')
        skill = self.skills.get(ident)
        rule = skill[1].get(operation) if skill else None
        if not rule or actor not in rule[0]:
            raise ValueError('此调用方没有该技能权限')
        return skill[2](connect, operation, args)
