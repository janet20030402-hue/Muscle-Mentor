// Same-browser draft and Drive file references only. No tokens or video binaries.
const DB_NAME='liftsync_drive_workspace_v1';
async function database(){return new Promise((resolve,reject)=>{const r=indexedDB.open(DB_NAME,1);r.onupgradeneeded=()=>r.result.createObjectStore('state');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
async function read(key){const d=await database();try{return await new Promise((resolve,reject)=>{const r=d.transaction('state').objectStore('state').get(key);r.onsuccess=()=>resolve(r.result??null);r.onerror=()=>reject(r.error);});}finally{d.close();}}
async function write(key,value){const d=await database();try{await new Promise((resolve,reject)=>{const t=d.transaction('state','readwrite');if(value===null)t.objectStore('state').delete(key);else t.objectStore('state').put(value,key);t.oncomplete=resolve;t.onerror=()=>reject(t.error);t.onabort=()=>reject(t.error??Error('草稿保存中斷'));});}finally{d.close();}}
export const readWorkspace=()=>read('workspace');
export const readPending=()=>read('pending');
export const savePending=value=>write('pending',value);
export async function saveWorkspace(project,sessionId){const p=structuredClone(project);for(const s of p.sessions??[])s.videoVerified=false;await write('workspace',{project:p,sessionId,updatedAt:new Date().toISOString()});}
export function driveURL(id){if(typeof id!=='string'||!/^[a-zA-Z0-9_-]{1,200}$/.test(id))throw Error('Drive檔案編號格式不符');return '/api/drive/files/'+encodeURIComponent(id)+'/content';}
export function driveBindings(project){const out=new Map();for(const s of project.sessions??[]){if(s.video?.drive_file_id)out.set(s.id,driveURL(s.video.drive_file_id));}return out;}
export class ReplacementRequired extends Error{constructor(){super('選取影片與這筆錄製原本的影片不同。更換會撤回原有審核及同步，是否繼續？');this.name='ReplacementRequired';}}
export function attachDriveVideo(original,file,targetId,{replaceConfirmed=false}={}){
 driveURL(file?.id);if(typeof file.name!=='string'||!file.name.trim())throw Error('缺少影片檔名');
 if(!file.mimeType?.startsWith('video/'))throw Error('請選擇影片檔案');
 const p=structuredClone(original??{schema:'musclementor_annotations_v1',id:crypto.randomUUID(),labels:['可接受','軀幹擺動偏差','其他偏差'],definitions:{},sessions:[],model:null,audit:[]});
 let s=targetId?p.sessions.find(s=>s.id===targetId):null;if(targetId&&!s)throw Error('選取的錄製不存在，請重新選擇');
 if(!s){s={id:crypto.randomUUID(),name:file.name,exercise:'坐姿划船',placement:'',role:'train',source:'file_declared',duration:0,emg:[],imu:[],clips:[],imu_offset_s:0,channels_aligned:false,sync:null,video:null,videoVerified:false,video_only:true};p.sessions.push(s);}
 const old=s.video;const same=old&&(old.drive_file_id?old.drive_file_id===file.id:old.name===file.name&&(old.size==null||file.size==null||Number(old.size)===Number(file.size)));
 if(old&&!same){if(!replaceConfirmed)throw new ReplacementRequired();for(const c of s.clips){c.history??=[];c.history.push({at:new Date().toISOString(),label:c.label,reviewed:c.reviewed,reason:'drive_video_replaced'});c.reviewed=false;c.suggestion=null;}s.sync=null;if(p.model)p.model.stale=true;}
 s.video={...(same?old:{}),name:file.name,drive_file_id:file.id,source:'google_drive',association:'User-selected Drive file ID; content hash not verified'};
 if(file.size!=null&&Number.isFinite(Number(file.size)))s.video.size=Number(file.size);
 s.videoVerified=false;p.audit??=[];p.audit.push({at:new Date().toISOString(),action:'drive_video_attached',session_id:s.id});
 return {project:p,sessionId:s.id,replaced:Boolean(old&&!same)};
}
