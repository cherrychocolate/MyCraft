import base64
import json
import unittest
from unittest.mock import patch, MagicMock
import qwen_realtime  # Installs the bundled websocket runtime path, as model_gateway does.
import speech_realtime as speech

class RealtimeSpeechTest(unittest.TestCase):
 def test_pcm_lease_commits_once_and_returns_final_transcript(self):
  ws=MagicMock()
  ws.recv.side_effect=map(json.dumps,[
   {'type':'session.created'},{'type':'session.updated'},
   {'type':'conversation.item.input_audio_transcription.text','text':'草稿'},
   {'type':'conversation.item.input_audio_transcription.completed','transcript':'真实结果'}])
  with patch.object(speech,'socket',return_value=ws), patch.object(speech.threading,'Timer'):
   ident=speech.asr_open({},'test')['id']
   try:
    speech.asr_write(ident,base64.b64encode(b'\0\0').decode())
    self.assertEqual(speech.asr_finish(ident)['text'],'真实结果')
    self.assertNotIn(ident,speech._leases)
    self.assertEqual([json.loads(c.args[0])['type'] for c in ws.send.call_args_list],
      ['session.update','input_audio_buffer.append','input_audio_buffer.commit','session.finish'])
   finally:
    speech.close(ident)
 def test_tts_emits_pcm_before_completion(self):
  ws=MagicMock();ws.recv.side_effect=map(json.dumps,[
   {'type':'session.created'},{'type':'session.updated'},
   {'type':'response.audio.delta','delta':'AAAA'},
   {'type':'response.done','response':{'status':'completed'}}])
  out=[]
  with patch.object(speech,'socket',return_value=ws):
   speech.tts({'voice':'Cherry'},'test','语音测试',lambda *args:out.append(args))
  self.assertEqual(out,[('pcm',{'audio':'AAAA'})])
