import contextlib
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from installed_skills import registry


class SessionSkills(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.db = Path(self.directory.name) / 'data.sqlite'
        with self.connect() as c:
            c.execute('CREATE TABLE documents(id TEXT PRIMARY KEY, kind TEXT, body TEXT, revision INTEGER, updated REAL)')

    @contextlib.contextmanager
    def connect(self):
        c = sqlite3.connect(self.db)
        c.row_factory = sqlite3.Row
        try:
            with c:
                yield c
        finally:
            c.close()

    def call(self, skill, op, actor='os', **args):
        return registry.invoke(self.connect, {'skill':skill,'operation':op,'args':args}, actor=actor)

    def test_video_selection_checkpoint_resume_and_old_player_cannot_write(self):
        a='11111111-1111-4111-8111-111111111111'
        b='22222222-2222-4222-8222-222222222222'
        v='2h2pT7bWmZM'
        self.call('youtube','select',videoId=v,title='Focused video',selection=a)
        self.call('youtube','checkpoint',videoId=v,position=42,sequence=2,selection=a)
        self.assertFalse(self.call('youtube','checkpoint',videoId=v,position=1,sequence=1,selection=a)['saved'])
        self.assertEqual(self.call('youtube','status')['surface']['value'],'0:42')
        self.assertEqual(self.call('youtube','select',videoId=v,title='Focused video',selection=b)['video']['position'],42)
        self.assertFalse(self.call('youtube','checkpoint',videoId=v,position=53,sequence=3,selection=a)['saved'])
        self.assertTrue(self.call('youtube','checkpoint',videoId=v,position=25,sequence=1,selection=b)['saved'])
        self.assertEqual(self.call('youtube','status')['video']['position'],25)
        with self.assertRaises(ValueError):
            self.call('youtube','status',actor='pa')

    def test_external_draft_does_not_install_and_timer_survives_detach(self):
        with patch('installed_skills.time.time',return_value=100):
            draft=self.call('pomodoro','draft',actor='pa',minutes=25)['draft']
            self.assertIsNone(self.call('pomodoro','status',actor='pa')['timer'])
            self.assertEqual(self.call('pomodoro','latest-draft')['draft']['id'],draft['id'])
            with self.assertRaises(ValueError):
                self.call('pomodoro','install',actor='pa',draftId=draft['id'])
            self.call('pomodoro','install',draftId=draft['id'])
            self.assertEqual(self.call('pomodoro','start')['timer']['deadline'],1600)
        with patch('installed_skills.time.time',return_value=140):
            self.assertEqual(self.call('pomodoro','status',actor='pa')['timer']['remaining'],1460)
            with self.assertRaises(ValueError):
                self.call('pomodoro','pause',actor='pa')
        with patch('installed_skills.time.time',return_value=1601):
            self.assertEqual(self.call('pomodoro','status')['timer']['phase'],'ended')

    def test_budget_registered_but_hidden_from_pa(self):
        skills=self.call('','catalog',actor='pa')['skills']
        self.assertEqual([skill['name'] for skill in skills],['pomodoro'])
        with self.assertRaises(ValueError):
            self.call('travel-budget','list',actor='pa')
