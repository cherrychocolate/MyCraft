import json
import unittest
from unittest.mock import patch

import personal_agent_relay as relay


class PersonalAgentRelayTests(unittest.TestCase):
    payload = {'messages': [{'role': 'user', 'content': '番茄还剩多久？'}]}

    def test_guest_uses_local_without_contacting_bridge(self):
        with patch.object(relay, 'config', return_value=None), patch.object(relay.http.client, 'HTTPConnection') as connect:
            self.assertEqual(relay.turn(self.payload), {'state': 'unavailable'})
            connect.assert_not_called()

    def test_connect_failure_and_lost_response_have_different_fallbacks(self):
        for before_send, expected in ((True, 'unavailable'), (False, 'uncertain')):
            with self.subTest(before_send=before_send), patch.object(relay, 'config', return_value=('Muse', 6001, 'test')), patch.object(relay.http.client, 'HTTPConnection') as connect:
                connection = connect.return_value
                if before_send:
                    connection.connect.side_effect = OSError()
                else:
                    connection.getresponse.side_effect = TimeoutError()
                self.assertEqual(relay.turn(self.payload)['state'], expected)
                self.assertEqual(connection.request.call_count, int(not before_send))

    def test_answer_comes_from_gateway_without_device_context(self):
        with patch.object(relay, 'config', return_value=('Muse', 6001, 'test')), patch.object(relay.http.client, 'HTTPConnection') as connect:
            connection = connect.return_value
            response = connection.getresponse.return_value.__enter__.return_value
            response.status = 200
            response.read.return_value = json.dumps({'choices': [{'message': {'content': '还有 119 秒'}}]}).encode()
            result = relay.turn({**self.payload, 'context': {'secret': 'not forwarded'}})
            self.assertEqual(result, {'state': 'answered', 'provider': 'Muse', 'answer': '还有 119 秒'})
            connect.assert_called_once_with('127.0.0.1', 6001, timeout=2)
            self.assertEqual(json.loads(connection.request.call_args.args[2])['messages'], self.payload['messages'])
            self.assertNotIn('not forwarded', connection.request.call_args.args[2].decode())
