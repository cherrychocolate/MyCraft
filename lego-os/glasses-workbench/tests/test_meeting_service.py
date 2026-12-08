import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import meeting_service as meetings
import os_audio
import os_connector
import server


class MeetingServiceTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        data = Path(directory.name)
        database = patch.object(server, 'DB', data / 'test.sqlite3')
        database.start()
        self.addCleanup(database.stop)
        server.init()

    def test_capabilities_follow_the_published_release_and_host_entitlement(self):
        before = os_connector.discover(server.connect)
        self.assertNotIn('meeting.search', {tool['id'] for tool in before['tools']})
        with self.assertRaisesRegex(ValueError, '未获得'):
            os_audio.issue(server.connect, meetings.APP_ID)
        meetings.install(server.connect, server.save)
        after = os_connector.discover(server.connect)
        self.assertIn('meeting.search', {tool['id'] for tool in after['tools']})
        with patch.dict(os.environ, {'LEGO_AUDIO_ACCESS': 'off'}):
            with self.assertRaisesRegex(ValueError, '权益未启用'):
                os_audio.issue(server.connect, meetings.APP_ID)

    def test_finished_meeting_index_respects_sharing_and_notifies_with_source(self):
        meetings.install(server.connect, server.save)
        ident = meetings.action(server.connect, 'start', {'title': '产品周会'})['id']
        line = {'id': ident, 'text': '决定周三发布。林负责发更新稿。', 'seq': 1, 'ms': 2500}
        meetings.action(server.connect, 'append', line)
        meetings.action(server.connect, 'append', line)
        meetings.action(server.connect, 'finish', {'id': ident})
        self.assertTrue(meetings.summarize_job(server.connect))
        self.assertFalse(meetings.summarize_job(server.connect))

        detail = meetings.action(server.connect, 'detail', {'id': ident})
        self.assertEqual(detail['summary']['actions'][0]['seq'], 1)
        self.assertEqual(len(detail['segments']), 1)
        self.assertEqual(meetings.query(server.connect, '周三', muse=True)['meetings'], [])
        with self.assertRaisesRegex(ValueError, '尚未共享'):
            meetings.read_shared(server.connect, ident, 1)
        meetings.action(server.connect, 'share', {'id': ident, 'share': True})
        result = meetings.read_shared(server.connect, ident, 1)
        self.assertEqual(result['segments'][0]['ms'], 2500)
        meetings.action(server.connect, 'share', {'id': ident, 'share': False})
        self.assertEqual(meetings.query(server.connect, '周三', muse=True)['meetings'], [])
        self.assertTrue(meetings.query(server.connect, '周三')['meetings'])
        self.assertEqual(os_connector.os_backend.state(server.connect)['state']['notifications'][0]['meetingId'], ident)
