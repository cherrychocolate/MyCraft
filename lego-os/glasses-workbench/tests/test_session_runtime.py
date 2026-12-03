import tempfile
import unittest
from pathlib import Path
from contextlib import contextmanager
import sqlite3
import session_runtime as runtime


class SessionRuntimeTest(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        filename=Path(self.temp.name)/'test.sqlite3'
        @contextmanager
        def connect():
            c=sqlite3.connect(filename)
            c.row_factory=sqlite3.Row
            try:
                with c:
                    yield c
            finally:
                c.close()
        self.connect=connect
        with connect() as c:
            c.execute('CREATE TABLE documents(id TEXT PRIMARY KEY, kind TEXT, body TEXT, revision INTEGER, updated REAL)')
        self.create={'title':'东京旅行','limit':'3000','currency':'CNY','operationId':'00000000-0000-0000-0000-000000000001'}
        self.budget=self.call('create',**self.create)

    def call(self,action,now=100,**args):
        return runtime.route(self.connect,{'action':action,**args},now)

    def test_round_trip_and_narrow_booking_scope(self):
        ident=self.budget['id']
        a=self.call('add',id=ident,revision=1,title='住宿',amount='450.50',via='kai')
        b=self.call('amount',id=ident,revision=a['revision'],entryId=a['entries'][0]['id'],amount='500.50')
        runtime.tick(self.connect,159)
        self.assertEqual(self.call('get',id=ident)['check']['count'],0)
        runtime.tick(self.connect,160)
        runtime.tick(self.connect,161)
        restored=self.call('list')['sessions'][0]
        self.assertEqual((restored['id'],restored['check']['count'],restored['check']['remainingMinor']),(b['id'],1,249950))
        self.assertEqual([r['type'] for r in restored['events']],['budget.created','expense.added','expense.edited','budget.checked'])
        booking_id=self.call('booking-share',id=ident)['bookingId']
        self.assertEqual(self.call('booking-read',bookingId=booking_id,id='invalid'),{'remainingMinor':249950,'currency':'CNY'})
        with self.assertRaises(ValueError):self.call('get',id=booking_id)
        with self.assertRaises(ValueError):self.call('amount',id=booking_id,revision=1,amount='15')
        self.call('booking-revoke',id=ident)
        with self.assertRaises(ValueError):self.call('booking-read',bookingId=booking_id)

    def test_repeat_create_and_conflicting_edit(self):
        self.assertEqual(self.call('create',**self.create),self.budget)
        self.assertEqual(len(self.call('list')['sessions']),1)
        b=self.call('add',id=self.budget['id'],revision=1,title='住宿',amount='450')
        with self.assertRaisesRegex(ValueError,'已更新'):
            self.call('amount',id=b['id'],revision=1,entryId=b['entries'][0]['id'],amount='500')
        for invalid in ('NaN','Infinity','0','123.456'):
            with self.assertRaises(ValueError):runtime.minor(invalid)
