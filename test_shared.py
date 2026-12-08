import os,tempfile,io,json,unittest
os.environ['DATA_DIR']=tempfile.mkdtemp();os.environ['EDIT_TOKEN']='test-only-secret';os.environ['PUBLIC_READ']='1';os.environ['SHARED_STORAGE_ENABLED']='1'
import app as service
class SharedTests(unittest.TestCase):
 def request(self,path,method='GET',body=None,cookie='',**kw):
  raw=json.dumps(body or {}).encode();e={'REQUEST_METHOD':method,'PATH_INFO':path,'CONTENT_TYPE':'application/json','CONTENT_LENGTH':str(len(raw)),'wsgi.input':io.BytesIO(raw),'HTTP_HOST':'test.local','HTTP_ORIGIN':'https://test.local','wsgi.url_scheme':'https','HTTP_COOKIE':cookie,**kw};out={}
  def start(s,h):out.update(status=s,headers=dict(h))
  out['body']=b''.join(service.app(e,start));return out
 def test_access_conflict_and_range(self):
  p={'schema':'musclementor_annotations_v1','id':'test','name':'test','labels':['a'],'sessions':[{'clips':[],'emg':[],'imu':[]}]};service.lib.save_project(p,create=True)
  self.assertTrue(self.request('/api/annotation-library','POST',{'project':p,'revision':1})['status'].startswith('403'))
  login=self.request('/api/login','POST',{'token':'test-only-secret'});cookie=login['headers']['Set-Cookie'].split(';')[0];self.assertIn('Secure',login['headers']['Set-Cookie'])
  self.assertTrue(self.request('/api/annotation-library','POST',{'project':p,'revision':1},cookie)['status'].startswith('200'))
  self.assertTrue(self.request('/api/annotation-library','POST',{'project':p,'revision':1},cookie)['status'].startswith('409'))
  self.assertTrue(self.request('/api/annotation-library','POST',{'project':p,'revision':2},cookie,HTTP_ORIGIN='https://evil.test')['status'].startswith('403'))
  f=service.DATA/'media'/'test.MOV';f.parent.mkdir();f.write_bytes(b'0123456789');service.lib.register_media('test',{'video_file':'media/test.MOV','video_sha256':'abc'})
  r=self.request('/api/annotation-library/test/video',HTTP_RANGE='bytes=2-4');self.assertEqual(r['body'],b'234');self.assertTrue(r['status'].startswith('206'))
  self.assertEqual(json.loads(self.request('/api/annotation-library/test')['body'])['revision'],2)
if __name__=='__main__':unittest.main()
