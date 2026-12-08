"""Google OAuth/Drive adapter. Tokens remain encrypted in HttpOnly cookies, never on disk."""
import os,json,secrets,time
from urllib.parse import parse_qs
from http.cookies import SimpleCookie
import requests
from cryptography.fernet import Fernet,InvalidToken
from authlib.integrations.requests_client import OAuth2Session
from authlib.integrations.base_client.errors import OAuthError
SCOPE='https://www.googleapis.com/auth/drive.file'
BASE='https://www.googleapis.com/drive/v3/files'
def config():
 return {k:os.environ.get(k,'') for k in ['GOOGLE_CLIENT_ID','GOOGLE_CLIENT_SECRET','GOOGLE_REDIRECT_URI','SESSION_ENCRYPTION_KEY','GOOGLE_PICKER_API_KEY','GOOGLE_PROJECT_NUMBER']}
def configured():return all(config()[k] for k in ['GOOGLE_CLIENT_ID','GOOGLE_CLIENT_SECRET','GOOGLE_REDIRECT_URI','SESSION_ENCRYPTION_KEY'])
def cipher():return Fernet(config()['SESSION_ENCRYPTION_KEY'].encode())
def read_cookie(e,name):
 try:return SimpleCookie(e.get('HTTP_COOKIE',''))[name].value
 except Exception:return ''
def seal(data):return cipher().encrypt(json.dumps(data).encode()).decode()
def unseal(value,ttl):
 try:return json.loads(cipher().decrypt(value.encode(),ttl=ttl))
 except (InvalidToken,ValueError,TypeError):return {}
def cookie(name,value,seconds):return ('Set-Cookie',f'{name}={value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age={seconds}')
def client(**kw):
 c=config();return OAuth2Session(c['GOOGLE_CLIENT_ID'],c['GOOGLE_CLIENT_SECRET'],scope=SCOPE,redirect_uri=c['GOOGLE_REDIRECT_URI'],code_challenge_method='S256',**kw)
def begin():
 verifier=secrets.token_urlsafe(48)
 with client() as c:url,state=c.create_authorization_url('https://accounts.google.com/o/oauth2/v2/auth',code_verifier=verifier,access_type='online',prompt='select_account')
 return url,cookie('google_state',seal({'state':state,'verifier':verifier}),600)
def finish(e):
 q=parse_qs(e.get('QUERY_STRING',''));stored=unseal(read_cookie(e,'google_state'),600)
 if not stored or not secrets.compare_digest(q.get('state',[''])[0],stored.get('state','')):raise ValueError('Google 授權狀態不符，請重新連線')
 if 'error' in q:raise ValueError('Google 授權已取消或未獲允許')
 code=q.get('code',[''])[0]
 if not code:raise ValueError('缺少 Google 授權碼')
 with client() as c:token=c.fetch_token('https://oauth2.googleapis.com/token',code=code,code_verifier=stored['verifier'],timeout=20)
 # Session is deliberately access-token-only; expired tokens require reauthorization.
 expiry=min(int(token.get('expires_in',3600)),3600)
 return [cookie('google_drive',seal({'access_token':token['access_token']}),expiry),cookie('google_state','',0)]
def token(e):
 d=unseal(read_cookie(e,'google_drive'),3600)
 if not d.get('access_token'):raise PermissionError('請先連接 Google Drive；登入可能已到期')
 return d['access_token']
def api(e,path='',params=None,stream=False,headers=None):
 h={'Authorization':'Bearer '+token(e)};h.update(headers or {})
 r=requests.get(BASE+path,params=params,headers=h,stream=stream,timeout=(10,45))
 if r.status_code==401:r.close();raise PermissionError('Google 登入已到期，請重新連接')
 if r.status_code>=400:r.close();raise ValueError('Drive 檔案無法讀取，請用選檔器重新授權該檔案')
 return r
