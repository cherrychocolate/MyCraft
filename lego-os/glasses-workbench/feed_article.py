"""Read public publisher articles by catalog ID, never by client URL."""
from html.parser import HTMLParser
import json, re, urllib.request, functools

class Direct(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args):
        return None

class Article(HTMLParser):
    def __init__(self):
        super().__init__()
        self.depth=0
        self.parts=[]
        self.ld=[]
        self.buf=None
        self.script=None
    def handle_starttag(self,tag,attrs):
        attrs=dict(attrs)
        if tag=='script' and attrs.get('type')=='application/ld+json':
            self.script=[]
        if not self.depth and (tag=='article' or attrs.get('id') in ('p_content','paragraph')):
            self.root=tag
            self.depth=1
        elif self.depth and tag==self.root:
            self.depth+=1
        if self.depth and tag in ('p','h2','li','h3'):
            self.buf=[]
    def handle_data(self,data):
        if self.script is not None:self.script.append(data)
        elif self.buf is not None:self.buf.append(data)
    def handle_endtag(self,tag):
        if tag=='script' and self.script is not None:
            try:
                obj=json.loads(''.join(self.script))
                for row in (obj if isinstance(obj,list) else [obj]):
                    if isinstance(row,dict) and isinstance(row.get('articleBody'),str):
                        self.ld.append(row['articleBody'])
            except (ValueError,RecursionError):pass
            self.script=None
        if tag in ('p','h2','li','h3') and self.buf is not None:
            text=''.join(self.buf).strip()
            if text:self.parts.append(text)
            self.buf=None
        if self.depth and tag==self.root:self.depth-=1

@functools.lru_cache(maxsize=48)
def read(url):
    if not re.fullmatch(r'https://(?:www\.)?(?:ithome\.com|theverge\.com)/[^\s]+',url):
        raise ValueError('来源暂不支持全文')
    with urllib.request.build_opener(Direct).open(url,timeout=14) as r:
        raw=r.read(4000001)
        if len(raw)>4000000:raise ValueError('正文过大')
        text=raw.decode(r.headers.get_content_charset() or 'utf-8')
    parser=Article()
    parser.feed(text)
    body=max(['\n\n'.join(parser.parts),*parser.ld],key=len)
    if len(body)<80:raise ValueError('来源未提供可读正文')
    return body
