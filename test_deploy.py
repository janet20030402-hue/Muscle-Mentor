import io,json,sys,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import app

def request(path='/',method='GET'):
    state={}
    def start(status,headers):state.update(status=status,headers=dict(headers))
    result=app.app({'PATH_INFO':path,'REQUEST_METHOD':method,'wsgi.input':io.BytesIO()},start)
    try:body=b''.join(result)
    finally:
        if hasattr(result,'close'):result.close()
    return state,body

class DeploymentTests(unittest.TestCase):
    def test_health(self):
        state,body=request('/healthz');self.assertEqual(state['status'],'200 OK');self.assertFalse(json.loads(body)['server_uploads'])
    def test_public_files_are_readable(self):
        for name in app.PUBLIC_FILES:
            state,body=request('/'+name);self.assertEqual(state['status'],'200 OK',name);self.assertTrue(body,name)
        self.assertIn(b'cloud-notice',request('/')[1])
    def test_private_files_and_paths_not_served(self):
        for path in ['/app.py','/README.md','/.git/config','/requirements.txt','/../app.py','/%2e%2e/app.py','/data/','/model/cnn.json','/web/../app.py']:
            self.assertEqual(request(path)[0]['status'],'404 Not Found',path)
    def test_no_upload_or_private_proxy(self):
        for path in ['/api/rf','/api/imu-wifi?ip=192.168.1.1','/api/site-config','/api/example-video/dec01-2211']:
            state,body=request(path,'POST');self.assertEqual(state['status'],'501 Not Implemented');self.assertFalse(json.loads(body)['ok'])
        self.assertEqual(request('/index.html','POST')[0]['status'],'405 Method Not Allowed')
    def test_head_and_types(self):
        s,b=request('/index.html','HEAD');self.assertEqual(b,b'');self.assertGreater(int(s['headers']['Content-Length']),0)
        self.assertIn('text/javascript',request('/dual-ui.mjs')[0]['headers']['Content-Type'])
        self.assertEqual(s['headers']['Permissions-Policy'],'camera=(), microphone=(), geolocation=(), serial=(self)')
    def test_package_has_no_experiment_or_credentials(self):
        for file in app.WEB.rglob('*'):
            if not file.is_file():continue
            self.assertNotIn(file.suffix.lower(),['.csv','.mov','.mp4','.pkl','.pt','.zip'])
            if file.suffix in ['.mjs','.html','.json','.css']:
                text=file.read_text();self.assertNotIn('/Users/',text);self.assertNotIn('host_rx_monotonic_ns',text if file.suffix=='.json' else '')
        self.assertFalse((app.ROOT/'firmware').exists());self.assertFalse((app.WEB/'data').exists());self.assertFalse((app.WEB/'model').exists())

if __name__=='__main__':unittest.main()
