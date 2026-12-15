"""Local OS Session state and its first registered service: travel budget."""
from session_core import load, put, event
import json
import logging
import re
import threading
import time
import uuid
from decimal import Decimal, InvalidOperation

BUDGET = 'lego-budget-session'
BOOKING = 'lego-booking-session'
KINDS = (BUDGET, BOOKING)
INTERVAL = 60
MAX_MINOR = 100_000_000_000


def minor(value):
    try:
        number = Decimal(str(value))
        if number.is_finite() and 0 < number <= MAX_MINOR / 100 and number * 100 == (number * 100).to_integral_value():
            return int(number * 100)
    except (InvalidOperation, ValueError):
        pass
    raise ValueError('请输入有效金额，最多两位小数')


def label(value):
    if not isinstance(value, str) or not value.strip() or len(value.strip()) > 60:
        raise ValueError('请输入 1–60 字的名称')
    return value.strip()


def remaining(doc):
    return doc['limitMinor'] - sum(row['minor'] for row in doc['entries'])


def route(connect, p, now=None):
    now = time.time() if now is None else now
    action = p.get('action')
    with connect() as c:
        if action == 'booking-read':
            c.execute('BEGIN')
        elif action not in ('list','get'):
            c.execute('BEGIN IMMEDIATE')
        if action == 'list':
            rows = c.execute('SELECT body,revision FROM documents WHERE kind=? ORDER BY updated DESC', (BUDGET,))
            return {'sessions': [{**d,'revision':r['revision']} for r in rows if (d := json.loads(r['body']))]}
        if action == 'create':
            request = p.get('operationId')
            if not isinstance(request,str) or not re.fullmatch('[0-9a-f-]{36}', request):
                raise ValueError('缺少创建操作编号')
            ident = 'budget-' + request
            if c.execute('SELECT 1 FROM documents WHERE id=? AND kind=?',(ident,BUDGET)).fetchone():
                doc, rev = load(c,ident,BUDGET)
                return {**doc,'revision':rev}
            currency = p.get('currency')
            if currency not in ('CNY','USD','HKD','TWD','JPY','EUR','GBP'):
                raise ValueError('请选择支持的预算币种')
            doc = {'id':ident,'title':label(p.get('title')), 'currency':currency, 'limitMinor':minor(p.get('limit')), 'entries':[], 'pinned':True,
                   'check':{'interval':INTERVAL,'nextAt':now+INTERVAL,'count':0},'createdAt':now}
            event(doc,'budget.created',now)
            return put(c,doc,BUDGET,0,now)
        if action == 'booking-read':
            booking,_ = load(c,p.get('bookingId'),BOOKING)
            if booking['scope'] != 'budget.remaining:read':
                raise ValueError('没有读取余额的授权')
            doc,_ = load(c,booking['budgetId'],BUDGET)
            # The complete projection. Never pass through the ledger or its metadata.
            return {'remainingMinor':remaining(doc), 'currency':doc['currency']}
        doc,rev = load(c,p.get('id'),BUDGET)
        if action == 'get':
            return {**doc,'revision':rev}
        if action == 'booking-share':
            ident = 'booking-' + doc['id'].removeprefix('budget-')
            if not c.execute('SELECT 1 FROM documents WHERE id=? AND kind=?',(ident, BOOKING)).fetchone():
                put(c,{'id':ident,'budgetId':doc['id'],'scope':'budget.remaining:read'},BOOKING,0,now)
            return {'bookingId':ident}
        if action == 'booking-revoke':
            c.execute('DELETE FROM documents WHERE id=? AND kind=?',('booking-'+doc['id'].removeprefix('budget-'),BOOKING))
            return {'ok':True}
        if p.get('revision') != rev:
            raise ValueError('账本已更新，请重新打开这笔支出')
        if action == 'amount':
            value = minor(p.get('amount'))
            row = next((r for r in doc['entries'] if r['id']==p.get('entryId')), None)
            if not row:
                raise ValueError('支出不存在')
            row['minor'] = value
            event(doc,'expense.edited',now,entryId=row['id'],via=p.get('via') if p.get('via') in ('kai','window') else 'window')
        elif action == 'add':
            if len(doc['entries']) >= 200:
                raise ValueError('当前账本已达到 200 笔')
            row = {'id':str(uuid.uuid4()),'title':label(p.get('title')),'minor':minor(p.get('amount'))}
            doc['entries'].append(row)
            event(doc,'expense.added',now,entryId=row['id'],via=p.get('via') if p.get('via') in ('kai','window') else 'window')
        else:
            raise ValueError('此 Session 不支持该操作')
        return put(c,doc,BUDGET,rev,now)


def tick(connect, now=None):
    now = time.time() if now is None else now
    with connect() as c:
        c.execute('BEGIN IMMEDIATE')
        rows = c.execute('SELECT body,revision FROM documents WHERE kind=?',(BUDGET,)).fetchall()
        for row in rows:
            doc=json.loads(row['body']); check=doc['check']
            if check['nextAt'] > now:
                continue
            balance=remaining(doc)
            check.update(nextAt=now+check['interval'],lastAt=now,count=check['count']+1,
                         remainingMinor=balance,status='over' if balance<0 else 'low' if balance*5<=doc['limitMinor'] else 'ok')
            event(doc,'budget.checked',now,status=check['status'])
            put(c,doc,BUDGET,row['revision'],now)


def start_worker(connect, log=None):
    def run():
        while True:
            try:
                tick(connect)
            except Exception:
                (log or logging.getLogger(__name__)).exception('Budget check failed')
            time.sleep(1)
    threading.Thread(target=run,name='lego-session-worker',daemon=True).start()
