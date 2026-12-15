"""Gemini text and read-only tool adapter for the local runtime pilot."""
import json
import runtime_v2

BOOKS = {'journey':'西游记', 'dream':'红楼梦', 'kingdoms':'三国演义'}


def turn(runtime, messages, generate=None):
    if not isinstance(messages,list) or not 1 <= len(messages) <= 13 or any(
        not isinstance(m,dict) or m.get('role') not in ('assistant','user')
        or not isinstance(m.get('content'),str) or len(m['content']) > 8000 for m in messages
    ) or messages[-1]['role'] != 'user':
        raise ValueError('无效的请求')
    if generate is None:
        import model_gateway
        profile = next((p for p in model_gateway.profiles() if p.get('enabled')
                        and p.get('provider') == 'Gemini' and p.get('storage') in ('keychain','environment')
                        and not any(s in p['model'].lower() for s in ('image','tts','transcribe'))), None)
        if not profile:
            raise ValueError('需要启用 Gemini 文本模型')
        def generate(history):
            return model_gateway.raw(profile,history,structured=True)[0]
    system = ('你是 Kai，支持阅读进度查询、个人头条当前条目和普通问答。查询个人头条当前条目时输出 {"tool":"feed.current"}。仅输出 JSON。'
              '用户要查询进度则输出 {"tool":"reader.progress","book":"journey"}，书名对应 '+json.dumps(BOOKS,ensure_ascii=False)+
              '。没有书名时请询问。其他请求输出 {"answer":"回复正文"}，不得声称执行过操作。')
    raw = generate([{'role':'system','content':system},*messages])
    plan = json.loads(raw.strip().removeprefix('```json').removeprefix('```').removesuffix('```').strip())
    if not isinstance(plan,dict):
        raise ValueError('无效的模型输出')
    result = {'state':'answered','provider':'Gemini'}
    if plan=={'tool':'feed.current'}:
        try:
            receipt=runtime_v2.feed_current(runtime,'Gemini')
        except PermissionError as error:
            return {**result,'answer':str(error)}
        item=receipt['current']
        answer=f"上次打开的是{item['source']}《{item['title']}》。" if item else '当前没有可恢复的条目。'
        return {**result,'tool':'feed.current','revision':receipt['revision'],'answer':answer}
    if set(plan)=={'tool','book'} and plan['tool']=='reader.progress':
        book=plan['book']
        try:
            receipt=runtime_v2.reader_request(runtime,'Gemini',{'book':book})
        except PermissionError as error:
            return {**result,'answer':str(error)}
        state=receipt['state']
        result['answer'] = (f"《{BOOKS[book]}》读到第 {state['chapter']} 回，第 {state['page']} 页。"
                            if state else f"《{BOOKS[book]}》还没有保存阅读进度。")
        result['tool']='reader.progress'
        result['revision']=receipt['revision']
        return result
    if set(plan)!={'answer'} or not isinstance(plan['answer'],str) or not plan['answer'].strip():
        raise ValueError('模型请求了不可用的操作')
    return {**result,'answer':plan['answer'][:8000]}
