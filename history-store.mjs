// Recordings stay in this browser. No network upload is performed.
let opening;
function database(){
 if(opening)return opening;
 opening=new Promise((resolve,reject)=>{if(!globalThis.indexedDB){reject(Error('此瀏覽器無法保存本機紀錄'));return;}const req=indexedDB.open('liftsync-recordings-v1',1);req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains('sessions'))req.result.createObjectStore('sessions',{keyPath:'id'});};req.onsuccess=()=>{const db=req.result;db.onversionchange=()=>{db.close();opening=null;};resolve(db);};req.onerror=()=>reject(req.error);req.onblocked=()=>reject(Error('請關閉其他開著 LiftSync 的分頁後重試'));});
 opening.catch(()=>{opening=null;});return opening;
}
export async function loadSessions(){const db=await database();return new Promise((resolve,reject)=>{const tx=db.transaction('sessions','readonly'),request=tx.objectStore('sessions').getAll();request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});}
export async function storeSession(session){const db=await database();return new Promise((resolve,reject)=>{const tx=db.transaction('sessions','readwrite');tx.objectStore('sessions').put(session);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error??Error('儲存中斷'));});}
export function summarizeSession(s){
 const emg=s.emg.filter(r=>Number.isFinite(r[s.emgMetric])),imu=s.imu.filter(r=>Number.isFinite(r.pitch)||Number.isFinite(r.roll));
 const summary=(rows,key)=>{let count=0,sum=0,min=Infinity,max=-Infinity;for(const r of rows)if(Number.isFinite(r[key])){count++;sum+=r[key];min=Math.min(min,r[key]);max=Math.max(max,r[key]);}return count?{mean:sum/count,min,max}:null;};
 return {duration:s.duration,emgCount:emg.length,imuCount:imu.length,emg:summary(emg,s.emgMetric),pitch:summary(imu,'pitch'),roll:summary(imu,'roll'),metric:s.emgMetric,markerCount:s.markers?.length??0,faultCount:s.faults?.length??0};
}
