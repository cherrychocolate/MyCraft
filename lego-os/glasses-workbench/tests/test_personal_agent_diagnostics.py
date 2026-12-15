import http.client
import io
import unittest
from unittest.mock import MagicMock, patch

import personal_agent_relay as relay


class RelayDiagnosticsTest(unittest.TestCase):
    def call(self, status=200, body=b'', unreachable=False):
        with patch.object(relay, 'config', return_value=('Muse', 8912, 'test-only')),                 patch.object(http.client, 'HTTPConnection') as factory:
            connection = factory.return_value
            if unreachable:
                connection.connect.side_effect = ConnectionRefusedError
            response = connection.getresponse.return_value.__enter__.return_value
            response.status = status
            response.getheader.return_value = 'application/x-ndjson'
            response.read.return_value = body
            response.readline.side_effect = io.BytesIO(body).readline
            return relay.turn({'messages': [{'role':'user','content':'read only fixture'}]}, MagicMock())

    def test_not_configured_and_not_reachable_are_distinct(self):
        with patch.object(relay, 'config', return_value=None):
            self.assertEqual(relay.turn({})['reason'], 'bridge_not_configured')
        self.assertEqual(self.call(unreachable=True)['reason'], 'bridge_unreachable')

    def test_http_status_and_safe_reason_allowlist(self):
        self.assertEqual(self.call(404,b'{"reason":"cloud_502"}')['reason'],'cloud_502')
        self.assertEqual(self.call(403)['reason'], 'bridge_auth_rejected')
        self.assertEqual(self.call(404, b'{}')['reason'], 'bridge_404')
        self.assertEqual(self.call(404, b'{"reason":"bridge_session_missing"}')['reason'], 'bridge_session_missing')
        self.assertEqual(self.call(502)['state'], 'uncertain')
        self.assertEqual(self.call(body=b'{"state":"unavailable","reason":"device_not_registered"}\n')['reason'],
                         'device_not_registered')
        self.assertNotIn('reason', self.call(body=b'{"state":"unavailable","reason":"untrusted detail"}\n'))

    def test_reply_survives_new_diagnostics(self):
        result = self.call(body=b'{"state":"answered","answer":"Fixture reply"}\n')
        self.assertEqual(result, {'state':'answered','provider':'Muse','answer':'Fixture reply'})
