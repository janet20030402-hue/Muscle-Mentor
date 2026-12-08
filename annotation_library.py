"""Local persistent annotation catalog; media paths are registered only by local import."""
from pathlib import Path
import sqlite3,json,re,hashlib
from datetime import datetime,timezone
import os
DB_PATH=Path(os.environ.get('DATA_DIR', '/tmp/liftsync-preview'))/'catalog.sqlite3'
def connect(path=None):
    path=Path(path or DB_PATH);path.parent.mkdir(parents=True,exist_ok=True)
    c=sqlite3.connect(path);c.row_factory=sqlite3.Row
    c.executescript('''CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY,name TEXT NOT NULL,body TEXT NOT NULL,revision INTEGER NOT NULL,updated_at TEXT NOT NULL); CREATE TABLE IF NOT EXISTS versions(project_id TEXT,revision INTEGER,body TEXT,updated_at TEXT,PRIMARY KEY(project_id,revision)); CREATE TABLE IF NOT EXISTS media(project_id TEXT PRIMARY KEY,config TEXT NOT NULL);''')
    return c

def validate(project):
    if not isinstance(project,dict) or project.get('schema')!='musclementor_annotations_v1':raise ValueError('標註專案格式不符')
    pid=project.get('id','')
    if not isinstance(pid,str) or not re.fullmatch(r'[a-zA-Z0-9_-]{1,160}',pid):raise ValueError('專案編號不符')
    sessions=project.get('sessions')
    if not isinstance(sessions,list) or not 1<=len(sessions)<=100:raise ValueError('Session數量不符')
    if not isinstance(project.get('labels'),list):raise ValueError('缺少標籤')
    for s in sessions:
        if not isinstance(s,dict) or not isinstance(s.get('clips'),list) or not all(isinstance(s.get(k),list) for k in ['emg','imu']):raise ValueError('Session欄位不符')
    return pid

def save_project(project,expected_revision=None,path=None,create=False):
    pid=validate(project);body=json.dumps(project,ensure_ascii=False,allow_nan=False);now=datetime.now(timezone.utc).isoformat()
    with connect(path) as c:
        c.execute('BEGIN IMMEDIATE')
        old=c.execute('SELECT revision FROM projects WHERE id=?',(pid,)).fetchone()
        if not old and not create:raise KeyError('資料庫尚無此專案，請先匯入')
        rev=old['revision'] if old else 0
        if expected_revision is not None and expected_revision!=rev:raise ValueError('資料庫已有更新；請先重新載入，避免覆蓋別的版本')
        name=str(project.get('name') or project['sessions'][0].get('name') or pid)
        c.execute('INSERT INTO versions VALUES(?,?,?,?)',(pid,rev+1,body,now))
        c.execute('INSERT OR REPLACE INTO projects VALUES(?,?,?,?,?)',(pid,name,body,rev+1,now))
    return {'id':pid,'revision':rev+1,'updated_at':now,'sha256':hashlib.sha256(body.encode()).hexdigest()}

def list_projects(path=None):
    with connect(path) as c:return [dict(r) for r in c.execute('SELECT id,name,revision,updated_at FROM projects ORDER BY updated_at DESC')]

def get_project(pid,path=None):
    with connect(path) as c:r=c.execute('SELECT body,revision,updated_at FROM projects WHERE id=?',(pid,)).fetchone()
    if r is None:raise KeyError('找不到專案')
    return {'project':json.loads(r['body']),'revision':r['revision'],'updated_at':r['updated_at']}

def register_media(pid,config,path=None):
    with connect(path) as c:c.execute('INSERT OR REPLACE INTO media VALUES(?,?)',(pid,json.dumps(config)))

def get_media(pid,path=None):
    with connect(path) as c:r=c.execute('SELECT config FROM media WHERE project_id=?',(pid,)).fetchone()
    if r is None:raise KeyError('找不到原影片')
    return json.loads(r['config'])
