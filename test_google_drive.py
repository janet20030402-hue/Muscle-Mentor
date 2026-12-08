import os,unittest,json,io,time
from unittest.mock import patch,MagicMock
from cryptography.fernet import Fernet
os.environ.update(GOOGLE_CLIENT_ID='test-client',GOOGLE_CLIENT_SECRET='not-real-secret',GOOGLE_REDIRECT_URI='https://test.local/auth/google/callback',SESSION_ENCRYPTION_KEY=Fernet.generate_key().decode())
import google_drive as d
class DriveTests(unittest.TestCase):
 def test_auth_url_and_pkce(self):
  from urllib.parse import urlparse,parse_qs
  url,cookie=d.begin();q=parse_qs(urlparse(url).query)
  self.assertEqual(q['scope'],[d.SCOPE]);self.assertEqual(q['code_challenge_method'],['S256']);self.assertIn('HttpOnly',cookie[1]);self.assertNotIn('not-real-secret',url)
 def test_invalid_callback_never_exchanges(self):
  with patch.object(d,'client') as c:
   with self.assertRaises(ValueError):d.finish({'QUERY_STRING':'state=wrong&code=abc'})
   c.assert_not_called()
 def test_cookie_tampering(self):
  c=d.seal({'access_token':'fake-test'});self.assertEqual(d.unseal(c,3600)['access_token'],'fake-test');self.assertEqual(d.unseal(c+'x',3600),{})
  with self.assertRaises(PermissionError):d.token({})
 def test_callback(self):
  c=d.seal({'state':'s','verifier':'verifier'});mock=MagicMock();mock.__enter__.return_value.fetch_token.return_value={'access_token':'fake-test','refresh_token':'not-stored','expires_in':3600}
  with patch.object(d,'client',return_value=mock):
   cookies=d.finish({'QUERY_STRING':'state=s&code=code','HTTP_COOKIE':'google_state='+c});value=cookies[0][1].split(';')[0].split('=',1)[1];payload=d.unseal(value,3600);self.assertEqual(payload,{'access_token':'fake-test'});self.assertNotIn('fake-test',cookies[0][1])
if __name__=='__main__':unittest.main()
