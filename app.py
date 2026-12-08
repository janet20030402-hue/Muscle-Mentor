"""Shared annotation service: read access, authenticated edits, persistent versioned data."""
import os,json,re,hmac,hashlib,time,mimetypes
from pathlib import Path
from urllib.parse import unquote
from http.cookies import SimpleCookie
import annotation_library as lib
import google_drive as drive
ROOT=Path(__file__).resolve().parent;WEB=ROOT/'web';DATA=lib.DB_PATH.parent
TOKEN=os.environ.get('EDIT_TOKEN',''); PUBLIC=os.environ.get('PUBLIC_READ','0')=='1'
SHARED_ENABLED=os.environ.get('SHARED_STORAGE_ENABLED','0')=='1'

def app(e,start):
 method=e.get('REQUEST_METHOD','GET');path=unquote(e.get('PATH_INFO','/'));head=method=='HEAD'
 headers=[('Cache-Control','no-store'),('X-Content-Type-Options','nosniff'),('Referrer-Policy','strict-origin-when-cross-origin'),('Content-Security-Policy',"default-src 'self'; script-src 'self' https://apis.google.com;  style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self' https://www.googleapis.com https://accounts.google.com; frame-src https://docs.google.com https://drive.google.com; object-src 'none'; frame-ancestors 'self'")]
 def reply(code,obj,extra=[]):
  raw=json.dumps(obj,ensure_ascii=False).encode();start(code,headers+[('Content-Type','application/json; charset=utf-8'),('Content-Length',str(len(raw)))]+extra);return [] if head else [raw]
 def cookie_value():
  try:
   c=SimpleCookie(e.get('HTTP_COOKIE',''));return c['edit'].value
  except Exception:return ''
 def authorized():
  v=cookie_value()
  try:
   expiry,sig=v.split('.');return bool(TOKEN) and int(expiry)>time.time() and hmac.compare_digest(sig,hmac.new(TOKEN.encode(),expiry.encode(),hashlib.sha256).hexdigest())
  except Exception:return False
 def body():
  n=int(e.get('CONTENT_LENGTH') or 0)
  if not 0<n<=40000000:raise ValueError('請求大小不符')
  return json.loads(e['wsgi.input'].read(n))
 def same_origin():
  origin=e.get('HTTP_ORIGIN','');return not origin or origin in ['https://'+e.get('HTTP_HOST',''),'http://'+e.get('HTTP_HOST','')]
 def file_response(f,mime,sha=None):
  size=f.stat().st_size;a=0;b=size-1;status='200 OK';extras=[]
  if sha:extras=[('X-Video-SHA256',sha),('Accept-Ranges','bytes')]
  req=e.get('HTTP_RANGE') if sha else None
  if req:
   m=re.fullmatch(r'bytes=(\d*)-(\d*)',req)
   if not m or not any(m.groups()):return reply('416 Range Not Satisfiable',{'error':'Range invalid'})
   if m[1]:a=int(m[1]);b=min(b,int(m[2])) if m[2] else b
   else:a=max(0,size-int(m[2]))
   if a>b or a>=size:return reply('416 Range Not Satisfiable',{'error':'Range invalid'})
   status='206 Partial Content';extras.append(('Content-Range',f'bytes {a}-{b}/{size}'))
  start(status,headers+extras+[('Content-Type',mime),('Content-Length',str(b-a+1))])
  def chunks():
   with f.open('rb') as src:
    src.seek(a);left=b-a+1
    while left:
     chunk=src.read(min(left,262144))
     if not chunk:break
     left-=len(chunk);yield chunk
  return [] if head else chunks()
 try:
  if (path.startswith('/api/drive/') or path.startswith('/auth/google/')) and method not in ('GET','HEAD'):return reply('405 Method Not Allowed',{'error':'Read only'})
  if path=='/auth/google/callback' and head:return reply('405 Method Not Allowed',{'error':'GET required'})
  if path=='/api/drive/config':
   c=drive.config();return reply('200 OK',{'configured':drive.configured(),'picker_key':c['GOOGLE_PICKER_API_KEY'],'project_number':c['GOOGLE_PROJECT_NUMBER']})
  if path=='/auth/google/start':
   if not drive.configured():return reply('503 Service Unavailable',{'error':'Google 憑證尚未設定'})
   url,ck=drive.begin();start('302 Found',headers+[('Location',url),ck]);return []
  if path=='/auth/google/callback':
   cookies=drive.finish(e);start('303 See Other',headers+[('Location','/drive.html')]+cookies);return []
  if path=='/api/drive/status':
   try:drive.token(e);connected=True
   except PermissionError:connected=False
   return reply('200 OK',{'connected':connected})
  if path=='/api/drive/token':return reply('200 OK',{'access_token':drive.token(e)})
  if path=='/api/drive/files':
   with drive.api(e,params={'q':'trashed=false','pageSize':100,'fields':'files(id,name,mimeType,size),nextPageToken'}) as res:return reply('200 OK',res.json())
  dm=re.fullmatch(r'/api/drive/files/([a-zA-Z0-9_-]{1,200})(/content)?',path)
  if dm:
   if not dm[2]:
    with drive.api(e,'/'+dm[1],params={'fields':'id,name,mimeType,size'}) as res:return reply('200 OK',res.json())
   if method not in ('GET','HEAD'):return reply('405 Method Not Allowed',{'error':'Read only'})
   requested=e.get('HTTP_RANGE');rh={}
   if requested:
    if not re.fullmatch(r'bytes=\d*-\d*',requested):return reply('416 Range Not Satisfiable',{'error':'Invalid range'})
    rh['Range']=requested
   res=drive.api(e,'/'+dm[1],params={'alt':'media'},stream=True,headers=rh)
   extra=[(k,v) for k,v in res.headers.items() if k.lower() in ('content-type','content-length','content-range','accept-ranges')]
   start('206 Partial Content' if res.status_code==206 else '200 OK',headers+extra)
   if head:res.close();return []
   def streamed():
    try:yield from res.iter_content(262144)
    finally:res.close()
   return streamed()
  if path=='/healthz':return reply('200 OK',{'ok':True,'storage_configured':DATA.is_dir(),'edit_configured':bool(TOKEN)})
  if path=='/api/access':return reply('200 OK',{'edit':authorized() and SHARED_ENABLED,'public_read':PUBLIC,'shared_storage':SHARED_ENABLED})
  if path.startswith('/api/annotation-library') and not SHARED_ENABLED:return reply('503 Service Unavailable',{'error':'共享標註儲存尚未設定。可從Drive匯入並在瀏覽器編輯，修改請匯出JSON備份；尚不會同步給其他人。'})
  if method=='POST':
   if not same_origin() or e.get('CONTENT_TYPE')!='application/json':return reply('403 Forbidden',{'error':'只接受同網站 JSON 請求'})
   if path=='/api/login':
    if not TOKEN or not hmac.compare_digest(str(body().get('token','')),TOKEN):return reply('403 Forbidden',{'error':'憑證錯誤'})
    expiry=str(int(time.time()+28800));sig=hmac.new(TOKEN.encode(),expiry.encode(),hashlib.sha256).hexdigest();secure='; Secure' if e.get('wsgi.url_scheme')=='https' or e.get('HTTP_X_FORWARDED_PROTO')=='https' else ''
    return reply('200 OK',{'ok':True},[('Set-Cookie',f'edit={expiry}.{sig}; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800'+secure)])
   if path=='/api/logout':return reply('200 OK',{'ok':True},[('Set-Cookie','edit=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0')])
   if not authorized():return reply('403 Forbidden',{'error':'請先啟用編輯權限'})
   if path=='/api/annotation-library':
    x=body()
    if type(x.get('revision')) is not int:raise ValueError('缺少資料庫版本')
    return reply('200 OK',lib.save_project(x['project'],expected_revision=x['revision']))
   return reply('501 Not Implemented',{'error':'共享版目前提供觀看與人工標註；雲端訓練與IMU代理尚未啟用'})
  if method not in ('GET','HEAD'):return reply('405 Method Not Allowed',{'error':'Method not allowed'})
  if path.startswith('/api/annotation-library'):
   if not PUBLIC and not authorized():return reply('403 Forbidden',{'error':'此資料庫尚未開放觀看，請先啟用編輯權限'})
   if path=='/api/annotation-library':return reply('200 OK',{'projects':lib.list_projects(),'storage':'shared_sqlite'})
   m=re.fullmatch(r'/api/annotation-library/([\w-]{1,160})(/video)?',path)
   if not m:return reply('404 Not Found',{'error':'Not found'})
   if not m[2]:return reply('200 OK',lib.get_project(m[1]))
   cfg=lib.get_media(m[1]);f=(DATA/cfg['video_file']).resolve()
   if not f.is_relative_to((DATA/'media').resolve()):return reply('403 Forbidden',{'error':'Invalid media'})
   return file_response(f,'video/quicktime',cfg['video_sha256'])
  if path.startswith('/api/'):return reply('501 Not Implemented',{'error':'此雲端功能未啟用'})
  if (path.startswith('/data/') or path.startswith('/model/')) and not PUBLIC and not authorized():return reply('403 Forbidden',{'error':'資料尚未公開'})
  f=(WEB/(path.lstrip('/') or 'index.html')).resolve()
  if not f.is_relative_to(WEB.resolve()) or not f.is_file() or f.suffix not in {'.html','.mjs','.js','.css','.json','.svg','.png'} or any(v.startswith('.') for v in f.relative_to(WEB.resolve()).parts):return reply('404 Not Found',{'error':'Not found'})
  return file_response(f,('text/javascript' if f.suffix=='.mjs' else mimetypes.guess_type(str(f))[0] or 'application/octet-stream'))
 except drive.OAuthError:return reply('400 Bad Request',{'error':'Google授權失敗，請確認新密鑰、回呼網址與測試使用者設定後重試'})
 except (drive.requests.RequestException,drive.requests.exceptions.JSONDecodeError):return reply('502 Bad Gateway',{'error':'Google服務暫時無法連線，請稍後重試'})
 except PermissionError as ex:return reply('401 Unauthorized',{'error':str(ex)})
 except KeyError:return reply('404 Not Found',{'error':'找不到專案'})
 except ValueError as ex:return reply('409 Conflict' if '已有更新' in str(ex) else '400 Bad Request',{'error':str(ex)})
 except FileNotFoundError:return reply('404 Not Found',{'error':'影片尚未搬入永久磁碟'})
