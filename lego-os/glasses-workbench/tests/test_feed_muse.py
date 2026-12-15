import time
import unittest
import uuid
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch
import os_connector as osapi


class MuseFeedTests(unittest.TestCase):
    def test_create_only_previews_on_requesting_tab(self):
        client=str(uuid.uuid4())
        payload=dict(tool='feed.create',arguments={'text':'AI 新闻'},clientId=client)
        with ThreadPoolExecutor(1) as pool:
            future=pool.submit(osapi.invoke,None,payload)
            for _ in range(100):
                self.assertIsNone(osapi.claim(str(uuid.uuid4()))['action'])
                action=osapi.claim(client)['action']
                if action:
                    break
                time.sleep(.01)
            self.assertEqual(action['tool'],'feed.create')
            receipt={'id':action['id'],'result':{'ok':True,'saved':False}}
            self.assertTrue(osapi.complete(receipt)['accepted'])
            self.assertFalse(future.result()['saved'])
            self.assertFalse(osapi.complete(receipt)['accepted'])

    def test_cannot_resume_without_grant_or_interactive_client(self):
        with self.assertRaises(ValueError):
            osapi.invoke(None,dict(tool='feed.create',arguments={'text':'news'}))
        with patch('runtime_v2.open_runtime'),patch('runtime_v2.feed_current',side_effect=PermissionError):
            with self.assertRaises(PermissionError):
                osapi.invoke(None,dict(tool='feed.resume',arguments={'play':True},clientId=str(uuid.uuid4())))
