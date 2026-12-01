import unittest
from unittest.mock import patch
import bilibili_connector as b
class ConnectorTests(unittest.TestCase):
 def test_guest_caps_do_not_claim_writes_or_offline(self):
  caps=b.route('/api/bilibili/capabilities',{})
  self.assertFalse(caps['accountConnected']);self.assertFalse(caps['offline']);self.assertFalse(caps['nativeControls'])
 def test_invalid_id_never_requests_network(self):
  with patch.object(b,'_request') as req:
   for ident in ['http://127.0.0.1','../etc/passwd','BV123','BV1234567890&cookie=x']:
    with self.assertRaises(ValueError):b.route('/api/bilibili/video',{'id':[ident]})
   req.assert_not_called()
 def test_search_result_strips_highlight_and_never_creates_stream(self):
  with patch.object(b,'_request',return_value={'result':[{'result_type':'video','data':[{'bvid':'BV1xx411c7mD','title':'<em>镜像</em> &amp; 测试','author':'UP'}]}]}):
   data=b.route('/api/bilibili/search',{'q':['镜像']});v=data['items'][0]
   self.assertEqual(v['title'],'镜像 & 测试');self.assertEqual(v['mode'],'official');self.assertNotIn('stream',v);self.assertFalse(v['rights']['offline'])
 def test_empty_search_is_rejected(self):
  with self.assertRaises(ValueError):b.route('/api/bilibili/search',{'q':['  ']})
 def test_unknown_route_rejected(self):
  with self.assertRaises(ValueError):b.route('/api/bilibili/cookie',{})
 def test_fast_playback_keeps_parts_and_does_not_wait_for_captions(self):
  query={'id':['BV1xx411c7mD'],'page':['2'],'format':['mp4']}
  parts=[{'page':1,'part':'正片','cid':1},{'page':2,'part':'花絮','cid':2}]
  with patch.object(b,'_request',side_effect=[parts,{'format':'mp4','durl':[{'url':'https://video.bilivideo.com/video.mp4'}]}]) as req:
   data=b.route('/api/bilibili/play',query)
   self.assertEqual([call.args[0] for call in req.call_args_list],['x/player/pagelist','x/player/playurl'])
   self.assertEqual(req.call_args.args[1]['cid'],2)
   self.assertEqual(data['parts'][1]['title'],'花絮')
   self.assertNotIn('captionCues',data)
 def test_prefix_ranges_share_one_upstream_download(self):
  from email.message import Message
  from io import BytesIO
  from unittest.mock import MagicMock
  handler=MagicMock();handler.wfile=BytesIO()
  response=MagicMock();response.status=206;response.headers=Message()
  response.headers['Content-Range']='bytes 0-7/32'
  response.headers['Content-Type']='video/mp4'
  response.read.return_value=b'01234567'
  entry=(0,'https://video.bilivideo.com/file',False,7)
  token=b.media_url(entry[1],False,7).split('=')[-1]
  with patch.object(b.bilibili_session._opener,'open') as op:
   op.return_value.__enter__.return_value=response
   self.assertTrue(b.serve_prefix(handler,token,entry,{},'bytes=0-2'))
   self.assertTrue(b.serve_prefix(handler,token,entry,{},'bytes=3-7'))
   self.assertFalse(b.serve_prefix(handler,token,entry,{},'bytes=8-9'))
   op.assert_called_once()
   self.assertEqual(handler.wfile.getvalue(),b'01234567')
if __name__=='__main__':unittest.main()
