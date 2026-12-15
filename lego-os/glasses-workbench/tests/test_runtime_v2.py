import sqlite3
import tempfile
import unittest
from contextlib import contextmanager
from concurrent.futures import ThreadPoolExecutor
from runtime_v2 import Principal, open_runtime


class RuntimeTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)

        @contextmanager
        def connect():
            db = sqlite3.connect(folder.name+'/sessions.db')
            db.row_factory = sqlite3.Row
            try:
                with db:
                    yield db
            finally:
                db.close()

        self.connect = connect
        self.runtime = open_runtime(connect)
        self.scopes = frozenset({'reader.checkpoint','reader.read','reader.events'})
        self.os = Principal('owner','controller',self.scopes)
        self.progress = dict(book='西游记',chapter=2,page=9)

    def write(self, idx):
        return self.runtime.invoke(self.os,'reading','reader','checkpoint',self.progress,
                                   command_id=str(idx),expected=idx)

    def test_replay_and_isolation(self):
        with ThreadPoolExecutor(max_workers=4) as pool:
            receipts = list(pool.map(self.write,[0]*4))
        self.assertEqual(len({r['revision'] for r in receipts}),1)
        self.runtime = open_runtime(self.connect)
        for actor in ('Muse','Gemini'):
            from runtime_v2 import set_permissions
            with self.connect() as db:
                set_permissions(db,'owner','reading','reader.read',[actor])
            user = Principal('owner',actor,{'reader.read'})
            self.assertEqual(self.runtime.invoke(user,'reading','reader','read')['state'],self.progress)
            with self.assertRaises(PermissionError):
                self.runtime.invoke(user,'reading','reader','checkpoint',self.progress,command_id='a',expected=1)
        other = Principal('visitor','Muse',self.scopes)
        with self.assertRaises(PermissionError):
            self.runtime.invoke(other,'reading','reader','read')
        with self.assertRaises(ValueError):
            self.runtime.invoke(self.os,'reading','reader','checkpoint',self.progress,command_id='stale',expected=0)
        self.progress['page']=10
        with self.assertRaises(ValueError):
            self.write(0)

    def test_long_history(self):
        for i in range(105):
            self.write(i)
        events = self.runtime.invoke(self.os,'reading','reader','events')
        self.assertEqual(len(events),100)
        self.assertEqual(len(self.runtime.invoke(self.os,'reading','reader','events',{'after':events[-1]['seq']})),5)

    def test_crash_recovery(self):
        self.runtime.schedule('owner','reading','refresh',1)
        old = self.runtime.claim(2)
        self.runtime = open_runtime(self.connect)
        self.assertIsNone(self.runtime.claim(10))
        new = self.runtime.claim(63)
        self.assertFalse(self.runtime.finish(old,100))
        self.assertTrue(self.runtime.finish(new,100))
        self.assertIsNone(self.runtime.claim(99))

    def test_reader_adapter_and_model_permissions(self):
        import runtime_agent
        from runtime_v2 import reader_request
        payload = dict(book='journey', operation='checkpoint', expected=0, commandId='read1',
                       args=dict(book='journey',chapter=7,page=3,scroll=850))
        reader_request(self.runtime,'controller',payload)
        reader_request(self.runtime,'controller',dict(book='journey',operation='access',agents=['Muse','Gemini']))
        result = runtime_agent.turn(self.runtime,[dict(role='user',content='西游记进度')],
                                    lambda _: '{"tool":"reader.progress","book":"journey"}')
        self.assertIn('第 7 回，第 3 页',result['answer'])
        self.assertEqual(reader_request(self.runtime,'Muse',{'book':'journey'})['state']['scroll'],850)
        with self.assertRaises(PermissionError):
            reader_request(self.runtime,'Muse',payload)
        with self.assertRaises(ValueError):
            runtime_agent.turn(self.runtime,[dict(role='user',content='修改进度')],
                               lambda _: '{"tool":"reader.checkpoint","book":"journey"}')

    def test_anchor_reopen_and_reject_invalid_offsets(self):
        from runtime_v2 import checkpoint
        args = dict(self.progress, anchor=[25,400000])
        self.runtime.invoke(self.os,'reading','reader','checkpoint',args,command_id='pos',expected=0)
        restored = open_runtime(self.runtime.connect).invoke(self.os,'reading','reader','read')
        self.assertEqual(restored['state'], args)
        for bad in ([True,0],[0,1000001],[-1,5],{},[3],None):
            with self.assertRaises(ValueError):
                checkpoint({},dict(args,anchor=bad))

    def test_feed_recovery_feedback_and_scoped_read(self):
        from runtime_v2 import feed_request,feed_current
        import personal_feed as feed
        import runtime_agent
        config=feed.draft('我要看AI，排除游戏')
        config.update(sources=['IT之家'],background=True)
        self.assertEqual(config['include'],['AI'])
        self.assertEqual(config['exclude'],['游戏'])
        def row(n,topic):
            return dict(id=str(n)*24,source='IT之家',title='新闻'+str(n),published=n,
                        tags=[topic],video='')
        rows=[row(1,'手机'),row(2,'眼镜'),row(3,'AI'),row(4,'游戏')]
        def apply(op,args,rev):
            return feed_request(self.runtime,dict(operation=op,args=args,expected=rev,commandId='cmd'+str(rev)))
        apply('configure',config,0)
        self.runtime=open_runtime(self.connect)
        self.assertTrue(feed.run_once(self.runtime,lambda _:rows))
        self.assertFalse(feed.run_once(self.runtime,lambda _:rows))
        def order(v):
            return [i['title'] for i in v['items']]
        self.assertEqual(order(feed_request(self.runtime,{})),['新闻3','新闻2','新闻1'])
        item=rows[0]['id']
        liked=apply('feedback',dict(id=item,action='like'),1)
        self.assertEqual(order(liked),['新闻3','新闻1','新闻2'])
        self.assertEqual(apply('feedback',dict(id=item,action='like'),1)['revision'],2)
        apply('feedback',dict(id=item,action='resume',offset=41),2)
        with self.assertRaises(PermissionError):
            feed_current(self.runtime,'Muse')
        apply('share',dict(agents=['Muse','Gemini']),3)
        self.assertEqual(feed_current(self.runtime,'Muse')['current']['offset'],41)
        result=runtime_agent.turn(self.runtime,[dict(role='user',content='我在看什么')],
                                  lambda _: '{"tool":"feed.current"}')
        self.assertIn('新闻1',result['answer'])
        with self.assertRaises(PermissionError):
            feed_current(self.runtime,'Muse','visitor')
        self.assertNotIn('新闻1',order(apply('feedback',dict(id=item,action='hide'),4)))
        self.assertIsNone(feed_current(self.runtime,'Muse')['current'])
        self.assertIn('新闻1',order(apply('feedback',dict(id=item,action='undo'),5)))
        apply('share',dict(agents=[]),6)
        with self.assertRaises(PermissionError):
            feed_current(self.runtime,'Muse')

    def test_cancel_inflight_refresh_and_keep_stale_results(self):
        import personal_feed as feed
        from runtime_v2 import feed_request
        cfg=feed.draft('科技')
        cfg['sources']=['IT之家']
        def save(rev):
            feed_request(self.runtime,dict(operation='configure',args=cfg,expected=rev,commandId=str(rev)))
        save(0)
        def delayed(_):
            save(1)
            return []
        self.assertFalse(feed.run_once(self.runtime,delayed))
        self.assertTrue(feed.run_once(self.runtime,lambda _:[dict(id='c'*24,title='标题',tags=['科技'],source='IT之家',published=5)]))
        feed_request(self.runtime,dict(operation='refresh'))
        def fail(_):
            raise TimeoutError()
        self.assertTrue(feed.run_once(self.runtime,fail))
        result=feed_request(self.runtime,{})
        self.assertEqual(result['failed'],['IT之家'])
        self.assertEqual(result['items'][0]['title'],'标题')

    def test_dwell_memory_expiry_and_hard_exclusion(self):
        import personal_feed as feed
        import time
        now=int(time.time())
        a,b=('a'*24,'b'*24)
        rows=[dict(id=a,source='IT之家',title='眼镜',tags=['眼镜'],published=now-10),
              dict(id=b,source='IT之家',title='手机',tags=['手机'],published=now)]
        state={'config':feed.draft('科技'),'current':a}
        self.assertEqual(feed.rank(state,rows,now)[0]['id'],b)
        learned=feed.feedback(state,dict(id=a,action='dwell',seconds=40))
        self.assertEqual(feed.rank(learned,rows,now)[0]['id'],a)
        clean=feed.feedback(learned,dict(id=a,action='forget'))
        self.assertEqual(feed.rank(clean,rows,now)[0]['id'],b)
        temp=feed.policy(learned,dict(topic='手机',until=now+300))
        self.assertEqual(len(feed.rank(temp,rows,now)),1)
        self.assertEqual(len(feed.rank(temp,rows,now+300)),2)
        temp['config']['exclude']=['手机']
        self.assertEqual(feed.rank(temp,rows,now),[])

    def test_binding_change_expiry_and_revocation(self):
        from unittest.mock import patch
        from runtime_v2 import reader_request
        grant=dict(book='journey',operation='access',agents=['Muse'])
        with self.assertRaises(PermissionError):
            reader_request(self.runtime,'Muse',grant)
        reader_request(self.runtime,'controller',grant)
        reader_request(self.runtime,'Muse',dict(book='journey'))
        with self.assertRaises(PermissionError):
            reader_request(self.runtime,'Muse',dict(book='dream'))
        with patch('runtime_v2.BOOT','other-connection'),self.assertRaises(PermissionError):
            reader_request(self.runtime,'Muse',dict(book='journey'))
        with patch('runtime_v2.time.time',return_value=5000000000),self.assertRaises(PermissionError):
            reader_request(self.runtime,'Muse',dict(book='journey'))
        reader_request(self.runtime,'controller',dict(grant,agents=[]))
        with self.assertRaises(PermissionError):
            reader_request(self.runtime,'Muse',dict(book='journey'))

    def test_reader_grant_stale_form_cannot_restore_revoked_permission(self):
        from runtime_v2 import reader_request
        def access(**extra):
            return reader_request(self.runtime,'controller',dict(book='dream',operation='access',**extra))
        opened=access(agents=['Gemini'])
        access(agents=[],version=opened['version'])
        with self.assertRaises(ValueError):
            access(agents=['Gemini'],version=opened['version'])
        self.assertEqual(access()['agents'],[])

    def test_feed_watch_projection_and_stale_playback(self):
        import personal_feed as feed
        from runtime_v2 import feed_request,feed_current
        from unittest.mock import patch
        import time
        owner='test'
        def read():
            return feed_request(self.runtime,{},owner)
        def apply(op,args):
            rev=read()['revision']
            return feed_request(self.runtime,dict(operation=op,args=args,expected=rev,commandId=str(rev)),owner)
        cfg=feed.draft('眼镜')
        cfg.update(sources=['IT之家'],background=True)
        apply('configure',cfg)
        item='a'*24
        feed.run_once(self.runtime,lambda _:[dict(id=item,source='IT之家',title='测试',tags=['眼镜'],published=4,video='a'*11)])
        self.assertGreater(read()['nextRefresh'],time.time())
        apply('feedback',dict(id=item,action='resume'))
        apply('share',dict(agents=['Muse']))
        apply('feedback',dict(id=item,action='resume',phase='playing',offset=23))
        self.assertEqual(feed_current(self.runtime,'Muse',owner)['current']['playback'],'playing')
        with patch('runtime_v2.time.time',return_value=time.time()+20):
            self.assertEqual(feed_current(self.runtime,'Muse',owner)['current']['playback'],'last_seen')
        signal=feed_request(self.runtime,dict(operation='watch'),owner)
        self.assertEqual(set(signal),{'updated','revision','agents'})
        self.assertEqual(signal['agents'],['Muse'])
        self.assertEqual(feed_request(self.runtime,dict(operation='watch'),'other')['revision'],0)
        self.assertEqual(apply('feedback',dict(id=item,action='hide'))['hidden'][0]['id'],item)
        self.assertEqual(apply('feedback',dict(id=item,action='undo'))['hidden'],[])
        apply('share',dict(agents=[]))
        self.assertEqual(feed_request(self.runtime,dict(operation='watch'),owner)['agents'],[])

    def test_cancel_during_fetch_cannot_restart_or_replace_cache(self):
        import personal_feed as feed
        from runtime_v2 import feed_request
        cfg=feed.draft('新闻')
        cfg.update(sources=['IT之家'],background=True)
        feed_request(self.runtime,dict(operation='configure',args=cfg,commandId='create',expected=0))
        def stop(_):
            feed_request(self.runtime,dict(operation='stop',args={},commandId='stop',expected=1))
            return [dict(id='a'*24)]
        self.assertFalse(feed.run_once(self.runtime,stop))
        restored=feed_request(open_runtime(self.connect),{})
        self.assertIsNone(restored['nextRefresh'])
        self.assertFalse(restored['state']['config']['background'])
        self.assertEqual(restored['items'],[])

    def test_slow_source_does_not_block_first_results(self):
        import threading
        import time
        import personal_feed as feed
        from runtime_v2 import feed_request
        cfg=feed.draft('新闻')
        cfg.update(sources=['IT之家','The Verge'])
        feed_request(self.runtime,dict(operation='configure',args=cfg,commandId='create',expected=0))
        release=threading.Event()
        def load(source):
            if source=='IT之家':
                release.wait(4)
                raise TimeoutError()
            return [dict(id='a'*24,source=source,title='最新',tags=['科技'],published=1)]
        with ThreadPoolExecutor(1) as pool:
            job=pool.submit(feed.run_once,self.runtime,load)
            try:
                for _ in range(80):
                    partial=feed_request(self.runtime,{})
                    if partial['items']:
                        break
                    time.sleep(.02)
                self.assertTrue(partial['pending'])
                self.assertEqual(partial['items'][0]['source'],'The Verge')
            finally:
                release.set()
            self.assertTrue(job.result())
        final=feed_request(self.runtime,{})
        self.assertFalse(final['pending'])
        self.assertEqual(final['health']['IT之家']['issue'],'超时')
        self.assertTrue(final['health']['The Verge']['success'])
