"""Public preview server. No upload, local-file proxy, training or secret endpoints."""
from pathlib import Path
from urllib.parse import unquote
from wsgiref.util import FileWrapper
import json

ROOT = Path(__file__).resolve().parent
WEB = ROOT / 'web'
PUBLIC_FILES = frozenset(json.loads((ROOT / 'PUBLIC_FILES.json').read_text(encoding='utf-8')))
MIME = {'.html':'text/html; charset=utf-8','.mjs':'text/javascript; charset=utf-8',
        '.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8',
        '.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.png':'image/png'}
BASE_HEADERS = [('X-Content-Type-Options','nosniff'),('Referrer-Policy','same-origin'),
 ('Permissions-Policy','camera=(), microphone=(), geolocation=(), serial=(self)'),
 ('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'"),
 ('Cache-Control','no-store')]

def response(start_response,status,data,content_type='application/json; charset=utf-8',head=False):
    raw = json.dumps(data,ensure_ascii=False).encode('utf-8')
    start_response(status,BASE_HEADERS+[('Content-Type',content_type),('Content-Length',str(len(raw)))])
    return [] if head else [raw]

def app(environ,start_response):
    method=environ.get('REQUEST_METHOD','GET');path=unquote(environ.get('PATH_INFO','/'))
    if path.startswith('/api/'):
        return response(start_response,'501 Not Implemented',{'ok':False,'error':'此線上工具版沒有啟用雲端訓練、私人影片存取或IMU區域網路代理，請使用本機版。'},head=method=='HEAD')
    if method not in ('GET','HEAD'):
        return response(start_response,'405 Method Not Allowed',{'error':'Read-only service'})
    if path=='/healthz':
        return response(start_response,'200 OK',{'status':'ok','mode':'cloud-preview','server_uploads':False},head=method=='HEAD')
    if path=='/':path='/index.html'
    name=path.lstrip('/')
    if name not in PUBLIC_FILES or any(x in ('..','.') for x in name.split('/')):
        return response(start_response,'404 Not Found',{'error':'Not found'},head=method=='HEAD')
    file=(WEB/name).resolve()
    if WEB.resolve() not in file.parents or not file.is_file():
        return response(start_response,'404 Not Found',{'error':'Not found'},head=method=='HEAD')
    start_response('200 OK',BASE_HEADERS+[('Content-Type',MIME[file.suffix]),('Content-Length',str(file.stat().st_size))])
    if method=='HEAD':return []
    return environ.get('wsgi.file_wrapper',FileWrapper)(file.open('rb'))

if __name__=='__main__':
    import os
    from wsgiref.simple_server import make_server
    port=int(os.environ.get('PORT','8770'))
    print('Local preview: http://127.0.0.1:%d'%port,flush=True)
    with make_server('127.0.0.1',port,app) as server:server.serve_forever()
