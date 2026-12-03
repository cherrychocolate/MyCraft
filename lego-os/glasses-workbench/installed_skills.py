"""Built-in Lego skills. Browser and external PA have different server-side roles."""
import math
import re
import time
import uuid

import session_runtime as budget
from session_core import Registry, event, optional, panel, put

YT, TIMER, DRAFT = 'lego-youtube-session', 'lego-pomodoro-session', 'lego-service-draft'
KINDS = (*budget.KINDS,YT,TIMER,DRAFT)
OS, PA = ('os',), ('pa',)
registry = Registry()


def budget_handler(connect, op, args):
    # Legacy action strings map to one registered skill without exposing another service's scope.
    result = budget.route(connect, {**args,'action':op})
    if op in ('get','create','add','amount'):
        result['surface'] = panel(result['id'],result['title'],value=f"{result['currency']} {budget.remaining(result)/100:,.2f}".rstrip('0').rstrip('.'),
                                  actions=(('budget-open','打开账本'),('budget-share','提供余额给订票')))
    return result


def youtube(connect, op, a):
    now = time.time()
    # The same logical video session is used by the installed YouTube window and Kai.
    ident = 'youtube-playback'
    with connect() as c:
        if op != 'status':
            c.execute('BEGIN IMMEDIATE')
        d, rev = optional(c,ident,YT)
        if op == 'select':
            video, token = a.get('videoId'),a.get('selection')
            if not isinstance(video,str) or not re.fullmatch(r'[\w-]{11}',video,re.ASCII) or not isinstance(token,str) or not re.fullmatch(r'[\da-f-]{36}',token):
                raise ValueError('无效的 YouTube 视频或选择编号')
            title = a.get('title')
            if not isinstance(title,str) or not title.strip():
                raise ValueError('缺少视频标题')
            old = d or {}
            position = old.get('position',0) if old.get('videoId')==video else 0
            d = {'id':ident,'videoId':video,'title':title.strip()[:240],'position':position,'selection':token,'updatedAt':now,'events':old.get('events',[]),'sequence':0}
            event(d,'video.selected',now)
            put(c,d,YT,rev,now)
        elif op == 'checkpoint':
            if not d or d['selection']!=a.get('selection') or d['videoId']!=a.get('videoId'):
                return {'saved':False}
            sec, seq = a.get('position'),a.get('sequence')
            if type(sec) not in (int,float) or not math.isfinite(sec) or not 0<=sec<=604800 or type(seq) is not int or not 1<=seq<=10**9:
                raise ValueError('无效的播放进度')
            if seq<=d.get('sequence',0):
                return {'saved':False}
            d.update(position=int(sec),sequence=seq,updatedAt=now)
            put(c,d,YT,rev,now)
            return {'saved':True}
    if not d:
        return {'video':None}
    v = {k:d[k] for k in ('videoId','title','position','updatedAt')}
    return {'video':v,'surface':panel(ident,v['title'],value=f"{v['position']//60}:{v['position']%60:02}",actions=(('youtube-resume','继续观看'),))}


def timer_status(d, now):
    seconds = max(0,math.ceil(d['deadline']-now)) if d['phase']=='running' else d['remaining']
    phase = 'ended' if d['phase']=='running' and not seconds else d['phase']
    commands = {'running':('pomodoro-pause','暂停'),'paused':('pomodoro-start','继续'),'ready':('pomodoro-start','开始'),'ended':('pomodoro-start','重新开始')}
    a = [commands[phase],('pomodoro-reset','重置'),('pomodoro-open','打开番茄时钟')]
    return {'timer':{'id':d['id'],'title':d['title'],'phase':phase,'remaining':seconds,'minutes':d['minutes'],'deadline':d['deadline'] if phase=='running' else None},
            'surface':panel(d['id'],d['title'],value=f'{seconds//60:02}:{seconds%60:02}',detail={'running':'专注中','paused':'已暂停','ready':'待开始','ended':'专注完成'}[phase],actions=a)}


def pomodoro(connect, op, a):
    now = time.time()
    with connect() as c:
        if op!='status':
            c.execute('BEGIN IMMEDIATE')
        d, rev = optional(c,'pomodoro',TIMER)
        if op=='draft':
            minutes = a.get('minutes',25)
            if type(minutes) is not int or not 1<=minutes<=180:
                raise ValueError('专注时长必须为 1–180 分钟')
            title = budget.label(a.get('title','番茄时钟'))
            draft = {'id':'draft-'+str(uuid.uuid4()),'title':title,'minutes':minutes,'expiresAt':now+86400,'template':'pomodoro','templateVersion':1}
            put(c,draft,DRAFT,0,now)
            return {'draft':draft,'surface':panel(draft['id'],title,value=f'{minutes} 分钟',detail='首页组件 · 看板 · 全窗口',actions=(('pomodoro-install','确认添加'),))}
        if op=='latest-draft':
            row=c.execute('SELECT body FROM documents WHERE kind=? AND updated>? ORDER BY updated DESC LIMIT 1',(DRAFT,now-86400)).fetchone()
            if not row:
                return {'draft':None}
            import json
            draft=json.loads(row['body'])
            return {'draft':draft,'surface':panel(draft['id'],draft['title'],value=f"{draft['minutes']} 分钟",detail='首页组件 · 看板 · 全窗口',actions=(('pomodoro-install','确认添加'),))}
        if op=='install':
            draft,_=optional(c,a.get('draftId'),DRAFT)
            if not draft or draft['expiresAt']<=now:
                raise ValueError('草稿已失效，请先创建')
            if d and timer_status(d,now)['timer']['phase'] in ('running','paused'):
                raise ValueError('请先完成或重置当前计时')
            d={'id':'pomodoro','template':'pomodoro','templateVersion':1,'title':draft['title'],'minutes':draft['minutes'],'phase':'ready','remaining':draft['minutes']*60,'deadline':None,'events':[]}
            event(d,'timer.installed',now)
            put(c,d,TIMER,rev,now)
            c.execute('DELETE FROM documents WHERE id=? AND kind=?',(draft['id'],DRAFT))
        if not d:
            return {'timer':None}
        if op in ('start','pause','reset'):
            state=timer_status(d,now)['timer']
            if op=='start' and state['phase']!='running':
                d.update(phase='running',deadline=now+(state['remaining'] if state['phase']=='paused' else d['minutes']*60))
            elif op=='pause' and state['phase']=='running':
                d.update(phase='paused',remaining=state['remaining'],deadline=None)
            elif op=='reset':
                d.update(phase='ready',remaining=d['minutes']*60,deadline=None)
            else:
                return timer_status(d,now)
            event(d,'timer.'+op,now)
            put(c,d,TIMER,rev,now)
        return timer_status(d,now)


registry.register('travel-budget',('kai','widget','window'),{op:(OS,'read' if op in ('list','get','booking-read') else 'confirm' if op in ('booking-share','booking-revoke') else 'write') for op in ('list','get','create','add','amount','booking-share','booking-read','booking-revoke')},budget_handler)
registry.register('youtube',('kai','window'),{'status':(OS,'read'),'select':(OS,'write'),'checkpoint':(OS,'write')},youtube)
registry.register('pomodoro',('kai','home','widget','window'),{'draft':(OS+PA,'draft'),'status':(OS+PA,'read'),'latest-draft':(OS,'read'),'install':(OS,'confirm'),**{op:(OS,'write') for op in ('start','pause','reset')}},pomodoro)
