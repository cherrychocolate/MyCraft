"""Opt-in local subscriptions. Never put user interests or history in source requests."""
import concurrent.futures
import datetime
import email.utils
import hashlib
import html
import json
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

SOURCES = {
    'IT之家': 'https://www.ithome.com/rss/',
    'The Verge': 'https://www.theverge.com/rss/index.xml',
    'Two Minute Papers': 'https://www.youtube.com/feeds/videos.xml?channel_id=UCbfYPyITQ-7l4upoX8nvctg',
    'Linus Tech Tips': 'https://www.youtube.com/feeds/videos.xml?channel_id=UCXuqSBlHAE6Xw-yeJA0Tunw',
}
TOPICS = {'AI': r'\bai\b|人工智能|大模型|智能体|chatgpt|gemini|openai|claude|deepseek|gpt-|机器人|machine learning',
          '眼镜': r'眼镜|glasses|\bxr\b|vision pro|headset|\bvr\b',
          '手机': r'iphone|android|手机|小米|华为|galaxy|pixel',
          '游戏': r'游戏|steam|switch|gaming|playstation|xbox'}
SESSION = 'feed/personal'


def parse(source, data):
    if len(data)>2000000 or b'<!ENTITY' in data.upper():
        raise ValueError('订阅源格式异常')
    root = ET.fromstring(data)
    for node in root.findall('./channel/item') + root.findall('{*}entry'):
        title = html.unescape(node.findtext('{*}title','')).strip()[:180]
        link = node.find('{*}link')
        video = node.findtext('{*}videoId','')
        if not title or link is None:
            continue
        url = link.get('href') or link.text or ''
        if video:
            if not re.fullmatch('[A-Za-z0-9_-]{11}',video):
                continue
            url = 'https://www.youtube.com/watch?v='+video
        host = urllib.parse.urlsplit(url).hostname
        if not host or not url.startswith('https://') or not any(
                host==h or host.endswith('.'+h) for h in ('ithome.com','theverge.com','youtube.com')):
            continue
        stamp = node.findtext('{*}published') or node.findtext('pubDate','')
        try:
            date = (datetime.datetime.fromisoformat(stamp) if 'T' in stamp[:12]
                    else email.utils.parsedate_to_datetime(stamp)).timestamp()
        except (TypeError,ValueError,OverflowError):
            continue
        summary = node.findtext('description') or node.findtext('{*}summary') or node.findtext('{*}group/{*}description','')
        media = node.find('{*}enclosure')
        src = media.get('url','') if media is not None else ''
        img = re.search(r"""<img[^>]*?src=["'](https://[^"']+)""", html.unescape(summary+' '+node.findtext('{*}content','')),re.I)
        if img:src=img[1]
        if not re.match(r'https://(?:[a-z0-9-]+\.)*(?:ithome\.com|theverge\.com|vox-cdn\.com|wccftech\.com)/',src):
            src=''
        summary = re.sub(r'\s+',' ',re.sub('<[^>]*>',' ',html.unescape(summary))).strip()[:320]
        tags = [tag for tag,pattern in TOPICS.items() if re.search(pattern,title+' '+summary,re.I|re.ASCII)]
        if source=='Two Minute Papers' and 'AI' not in tags:
            tags.append('AI')
        yield dict(id=hashlib.sha256(url.encode()).hexdigest()[:24],title=title,url=url,
                   summary=summary,image=src,source=source,video=video,tags=tags or ['科技'],published=date)


def fetch(source):
    with urllib.request.urlopen(SOURCES[source],timeout=6) as response:
        rows = list(parse(source,response.read(2000001)))
    if not rows:
        raise ValueError('订阅源没有可用内容')
    return rows[:60]


def draft(text):
    if not isinstance(text,str) or not 0<len(text.strip())<=300:
        raise ValueError('请输入需求')
    include,exclude=[],[]
    for clause in re.split('[，,。；;]|(?=不要|排除|屏蔽|不看)',text):
        dest = exclude if re.search('不要|排除|屏蔽|不看',clause) else include
        dest.extend(k for k,v in TOPICS.items() if re.search(v,clause,re.I|re.ASCII))
    return dict(include=sorted(set(include)-set(exclude)),exclude=sorted(set(exclude)),
                sources=list(SOURCES),background=False)


def configure(state,args):
    if set(args)!={'include','exclude','sources','background'} or type(args['background']) is not bool:
        raise ValueError('无效的订阅配置')
    for key,allowed in [('include',TOPICS),('exclude',TOPICS),('sources',SOURCES)]:
        vals=args[key]
        if not isinstance(vals,list) or len(vals)>len(allowed) or any(not isinstance(v,str) or v not in allowed for v in vals):
            raise ValueError('无效的订阅条件')
    if not args['sources'] or set(args['include']) & set(args['exclude']):
        raise ValueError('请选择来源并消除冲突')
    return {**state,'config':args}


def stop_background(state,args):
    if args or 'config' not in state:
        raise ValueError('缺少订阅')
    return {**state,'config':{**state['config'],'background':False}}


def share(state,args):
    if not state or set(args)!={'agents'} or not isinstance(args['agents'],list) or any(
            a not in ('Gemini','Muse') for a in args['agents']):
        raise ValueError('授权无效')
    return dict(state)


def policy(state,args):
    if not state or set(args)!={'topic','until'} or type(args['until']) is not int:
        raise ValueError('无效临时规则')
    if args['topic'] is None:
        return {**state,'temporary':None}
    if args['topic'] not in TOPICS or not time.time()<args['until']<=time.time()+86400:
        raise ValueError('临时规则最长一天')
    return {**state,'temporary':args}


def feedback(state,args):
    item=args.get('id')
    if not isinstance(item,str) or not re.fullmatch('[a-f0-9]{24}',item):
        raise ValueError('无效条目')
    action=args.get('action')
    if action not in ('like','undo','hide','resume','skip','save','unsave','dwell','forget'):
        raise ValueError('无效反馈')
    if action in ('dwell','forget'):
        history=dict(state.get('history',{}))
        if action=='forget':
            history.pop(item,None)
        else:
            seconds=args.get('seconds')
            if type(seconds) is not int or not 1<=seconds<=600 or item!=state.get('current'):
                raise ValueError('无效阅读时长')
            history[item]={'seconds':seconds,'at':time.time()}
        return {**state,'history':dict(sorted(history.items(),key=lambda pair:pair[1]['at'])[-100:])}
    if action=='resume':
        offset=args.get('offset',0)
        if type(offset) is not int or not 0<=offset<=86400:
            raise ValueError('无效位置')
        result={**state,'current':item,'offset':offset}
        phase=args.get('phase')
        if phase is not None:
            if item!=state.get('current') or phase not in ('loading','playing','buffering','paused','ended','failed'):
                raise ValueError('播放状态无效')
            result['media']={'phase':phase,'at':time.time()}
        else:
            result.pop('media',None)
        return result
    key='favorites' if action in ('save','unsave') else 'feedback'
    values=dict(state.get(key,{}))
    if action in ('undo','unsave'):
        values.pop(item,None)
    else:
        values[item]=action
    return {**state,key:values}


def rank(state,rows,now):
    cfg=state['config']
    weights={}
    feedbacks=state.get('feedback',{})
    for row in rows:
        strength={'like':3,'skip':-1}.get(feedbacks.get(row['id']),0)
        event=state.get('history',{}).get(row['id'])
        if event and not strength:
            strength=min(1.5,event['seconds']/30)*0.5**(max(0,now-event['at'])/604800)
        if row['id'] in state.get('favorites',{}):
            strength+=2
        for tag in row['tags']:
            weights[tag]=weights.get(tag,0)+strength
    temporary=state.get('temporary') or {}
    candidates=[]
    for r in rows:
        tags=set(r['tags'])
        if temporary.get('until',0)>now and temporary['topic'] not in tags:
            continue
        if (r['source'] not in cfg['sources'] or tags.intersection(cfg['exclude'])
                or feedbacks.get(r['id'])=='hide'):
            continue
        hits=sorted(tags.intersection(cfg['include']))
        affinity=max(-4,min(4,sum(weights.get(t,0) for t in tags)))
        score=10*bool(hits)+affinity+2**(-max(0,now-r['published'])/86400)
        reason='订阅 '+ '、'.join(hits) if hits else '来源更新'
        if affinity>0:
            reason+=' · 同类互动'
        candidates.append((score,r['published'],r['id'],dict(r,reason=reason)))
    seen=set()
    out=[]
    for *_,r in sorted(candidates,reverse=True):
        key=re.sub(r'\W','',r['title'].casefold())
        if key and key not in seen:
            seen.add(key)
            out.append(r)
    return out


def init(runtime):
    runtime.register('feed',{'configure':configure,'feedback':feedback,'share':share,'policy':policy,'stop':stop_background})
    with runtime.connect() as db:
        db.execute('CREATE TABLE IF NOT EXISTS feed_pool(owner TEXT,id TEXT,source TEXT,body TEXT,PRIMARY KEY(owner,id))')
        db.execute('CREATE TABLE IF NOT EXISTS feed_source_state(owner TEXT,source TEXT,attempt REAL,success REAL,issue TEXT,PRIMARY KEY(owner,source))')
        db.execute('CREATE TABLE IF NOT EXISTS feed_sync(owner TEXT PRIMARY KEY,updated REAL,failures TEXT)')


def rows_for(db,owner):
    return [json.loads(r[0]) for r in db.execute('SELECT body FROM feed_pool WHERE owner=?',(owner,))]


def run_once(runtime,load=fetch):
    job=runtime.claim(time.time(),kind='feed.refresh')
    if not job:
        return False
    owner=job['owner']
    def config(db):
        row=db.execute('SELECT body FROM runtime_sessions WHERE owner=? AND session=?',(owner,SESSION)).fetchone()
        return json.loads(row[0])['config'] if row else None
    with runtime.connect() as db:
        cfg=config(db)
    if not cfg:
        return False
    failures=[]
    lock=(owner,SESSION,job['job'],job['lease'])
    where=' WHERE owner=? AND session=? AND job=? AND lease=?'
    def valid(db):
        return db.execute('SELECT 1 FROM runtime_jobs'+where+' AND expires>?',(*lock,time.time())).fetchone() and config(db)==cfg
    # Publish each successful source as soon as it completes. Never hold a DB
    # transaction during network I/O, and fence every commit against cancellation.
    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        futures={pool.submit(load,s):s for s in cfg['sources']}
        for future in concurrent.futures.as_completed(futures):
            source=futures[future]
            issue=None
            items=[]
            try:
                items=future.result()
                if not items:
                    issue='暂无数据'
            except urllib.error.HTTPError as exc:
                issue='HTTP '+str(exc.code)
            except (TimeoutError,urllib.error.URLError) as exc:
                issue='超时' if isinstance(getattr(exc,'reason',exc),TimeoutError) else '连接失败'
            except (ValueError,ET.ParseError):
                issue='内容格式异常'
            except Exception:
                issue='读取失败'
            if issue:
                failures.append(source)
            with runtime.connect() as db:
                db.execute('BEGIN IMMEDIATE')
                if not valid(db):
                    return False
                now=time.time()
                db.executemany('INSERT OR REPLACE INTO feed_pool VALUES(?,?,?,?)',
                               [(owner,i['id'],source,json.dumps(i)) for i in items])
                db.execute("""INSERT INTO feed_source_state VALUES(?,?,?,?,?)
                            ON CONFLICT(owner,source) DO UPDATE SET attempt=excluded.attempt,
                            success=COALESCE(excluded.success,success),issue=excluded.issue""",
                           (owner,source,now,None if issue else now,issue))
                db.execute('INSERT OR REPLACE INTO feed_sync VALUES(?,?,?)',
                           (owner,now,json.dumps(sorted(failures))))
    with runtime.connect() as db:
        db.execute('BEGIN IMMEDIATE')
        if not valid(db):
            return False
        # Bound the cache but retain explicitly saved and currently open media.
        body=json.loads(db.execute('SELECT body FROM runtime_sessions WHERE owner=? AND session=?',(owner,SESSION)).fetchone()[0])
        keep=set(body.get('favorites',{})) | {body.get('current')}
        for row in sorted(rows_for(db,owner),key=lambda r:r['published'],reverse=True)[300:]:
            if row['id'] not in keep:
                db.execute('DELETE FROM feed_pool WHERE owner=? AND id=?',(owner,row['id']))
        db.execute('INSERT OR REPLACE INTO feed_sync VALUES(?,?,?)',(owner,time.time(),json.dumps(failures)))
        if cfg['background']:
            db.execute('UPDATE runtime_jobs SET lease=NULL,expires=NULL,due=?'+where,(time.time()+1800,*lock))
        else:
            db.execute('DELETE FROM runtime_jobs'+where,lock)
    return True


def worker(runtime):
    def loop():
        while True:
            try:
                run_once(runtime)
            except Exception:
                import logging
                logging.exception('feed refresh failed')
            time.sleep(2)
    threading.Thread(target=loop,daemon=True,name='feed-refresh').start()
