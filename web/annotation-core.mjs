export const FEATURE_NAMES={imu:['duration_s','pitch_mean','pitch_sd','pitch_range','roll_mean','roll_sd','roll_range'],emg:['duration_s','rms_mean','rms_sd','rms_peak','mav_mean','mav_sd','difference_sd'],combined:['duration_s','pitch_mean','pitch_sd','pitch_range','roll_mean','roll_sd','roll_range','rms_mean','rms_sd','rms_peak','mav_mean','mav_sd','difference_sd']};
export function validateRange(start,end,duration){if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end<=start||end>duration+.001)throw Error('起訖必須位於感測器紀錄範圍，且終點大於起點');}
export function mapping(a,v,b=null,w=null){if(!Number.isFinite(a)||!Number.isFinite(v)||v<0)throw Error('同步錨點需為非負秒數');let scale=1;if(b!==null){if(!Number.isFinite(b)||!Number.isFinite(w)||b<=a||w<=v)throw Error('第二錨點需晚於第一錨點');scale=(w-v)/(b-a);if(scale<.9||scale>1.1)throw Error('比例超出0.9～1.1，請檢查同步點');}return {offset:v-scale*a,scale,method:b===null?'manual_one_anchor':'manual_two_anchors',uncertainty_note:'User-defined mapping, not independently calibrated optical timing'};}
export const toVideo=(sync,t)=>sync.offset+sync.scale*t;
export const toSensor=(sync,t)=>(t-sync.offset)/sync.scale;
const stats=arr=>{const mean=arr.reduce((s,x)=>s+x,0)/arr.length;return {mean,sd:Math.sqrt(arr.reduce((s,x)=>s+(x-mean)**2,0)/arr.length),range:arr.reduce((m,x)=>Math.max(m,x),-Infinity)-arr.reduce((m,x)=>Math.min(m,x),Infinity),max:arr.reduce((m,x)=>Math.max(m,x),-Infinity)};};
export function features(s,clip,mode){
 const names=FEATURE_NAMES[mode];if(!names)throw Error('未知特徵模式');validateRange(clip.start,clip.end,s.duration);
 const exclusions=s.analysis_exclusions??[];if(!Array.isArray(exclusions))throw Error('分析排除範圍格式不符');for(const e of exclusions){if(!e)throw Error('分析排除範圍格式不符');validateRange(e.start,e.end,s.duration);if(clip.start<e.end&&clip.end>e.start)throw Error('區間含已標記排除事件：'+(e.reason??'待確認行為'));}
 if(!s.sync?.confirmed)throw Error('尚未確認影片同步');
 if(s.source!=='real'&&s.source!=='file_declared')throw Error('示意／來源未確認資料不參與模型');
 const out={duration_s:clip.end-clip.start};
 function segment(channel,minCount,maxGap){const delta=channel==='imu'?(s.imu_offset_s??0):0;const rr=s[channel].map(r=>({...r,t:r.t+delta})).filter(r=>r.t>=clip.start&&r.t<clip.end);if(rr.length<minCount||rr[0].t>clip.start+maxGap||rr.at(-1).t<clip.end-maxGap)throw Error(channel+'資料不足或未涵蓋整段');for(let i=1;i<rr.length;i++)if(rr[i].t<=rr[i-1].t||rr[i].t-rr[i-1].t>maxGap)throw Error(channel+'時間缺口／重置');return rr;}
 if(mode!=='emg'){
  if(mode==='combined'&&!s.channels_aligned)throw Error('尚未確認EMG與IMU共用時間軸');
  const q=segment('imu',3,.35);for(const k of ['pitch','roll']){if(q.some(r=>!Number.isFinite(r[k])))throw Error('IMU角度缺值');const v=stats(q.map(r=>r[k]));out[k+'_mean']=v.mean;out[k+'_sd']=v.sd;out[k+'_range']=v.range;}
 }
 if(mode!=='imu'){
  const q=segment('emg',10,.12);if(q.some(r=>!['rms_adc','mav_adc','difference','emg_adc','count_le10','count_ge1000','raw_min','raw_max','baseline'].every(k=>Number.isFinite(r[k]))))throw Error('EMG缺特徵或品質欄位，不能確認可用');
  for(let i=0;i<q.length;i++){const r=q[i],p=q[i-1];if(r.emg_adc<=10||r.emg_adc>=1000||r.raw_min<=10||r.raw_max>=1000||r.count_le10||r.count_ge1000)throw Error('EMG近上下限警示');if(r.baseline!==q[0].baseline||r.difference!==r.emg_adc-r.baseline||r.mav_adc<0||r.rms_adc<0||r.rms_adc>1023||r.mav_adc>r.rms_adc+.002)throw Error('EMG數值／基準不符');if(p&&Number.isFinite(r.seq)&&Number.isFinite(p.seq)&&r.seq!==p.seq+1)throw Error('EMG序號缺口');}
  for(const [key,prefix] of [['rms_adc','rms'],['mav_adc','mav'],['difference','difference']]){const v=stats(q.map(r=>r[key]));out[prefix+'_mean']=v.mean;out[prefix+'_sd']=v.sd;out[prefix+'_peak']=v.max;}
 }
 return names.map(k=>out[k]);
}
export function modelRows(project,mode,{role=null,reviewed=true}={}){
 const good=[],excluded=[];
 for(const s of project.sessions)for(const c of s.clips){
  if(role&&s.role!==role)continue;if(reviewed&&!c.reviewed)continue;if(!reviewed&&c.reviewed)continue;
  try{if(c.quality!=='usable')throw Error('人工品質標記不是可用');if(reviewed&&(!c.label||c.label==='unknown'))throw Error('缺少正式標籤');if(!s.videoVerified)throw Error('本次尚未重新選取並確認原影片');const vector=features(s,c,mode);good.push({session_id:s.id,clip_id:c.id,features:vector,label:c.label,reviewed:c.reviewed,quality:c.quality,role:s.role,source:s.source,exercise:s.exercise,placement:s.placement,source_hashes:Object.values(s.files??{}).map(f=>f.sha256).filter(Boolean)});}catch(e){excluded.push({session_id:s.id,clip_id:c.id,reason:e.message});}
 }
 return {good,excluded};
}
export function validateProject(p){
 if(p?.schema!=='musclementor_annotations_v1'||!Array.isArray(p.sessions)||p.sessions.length>100||!Array.isArray(p.labels)||p.labels.some(x=>typeof x!=='string'||x.length>100))throw Error('不是有效標註專案');
 const ids=new Set(),clips=new Set();
 for(const s of p.sessions){if(typeof s.id!=='string'||ids.has(s.id)||!Number.isFinite(s.duration)||s.duration<0||(s.duration===0&&!((s.video_only===true||s.draft===true)&&Array.isArray(s.emg)&&s.emg.length===0&&Array.isArray(s.imu)&&s.imu.length===0&&Array.isArray(s.clips)&&s.clips.length===0))||!['train','test'].includes(s.role)||!['real','file_declared','simulated'].includes(s.source)||!Array.isArray(s.clips))throw Error('Session欄位不符');ids.add(s.id);for(const ch of ['emg','imu']){if(!Array.isArray(s[ch])||s[ch].length>250000)throw Error('感測器筆數不符');let last=-1;for(const r of s[ch]){if(!Number.isFinite(r.t)||r.t<0||r.t<last)throw Error('感測器時間不符');last=r.t;}}
  if(s.sync?.confirmed&&(!Number.isFinite(s.sync.offset)||!Number.isFinite(s.sync.scale)||s.sync.scale<=0))throw Error('同步映射不符');
  for(const c of s.clips){if(typeof c.id!=='string'||clips.has(c.id)||typeof c.reviewed!=='boolean'||!['usable','uncertain','artifact','missing'].includes(c.quality))throw Error('片段欄位不符');clips.add(c.id);c.history=Array.isArray(c.history)?c.history:[];validateRange(c.start,c.end,s.duration);}s.videoVerified=false;
 }
 return p;
}
export function numericCSV(text,channel){
 const lines=text.replace(/^\uFEFF/,'').trim().split(/\r?\n/);if(lines.length<3||text.includes('"'))throw Error('請使用數值型CSV（至少2列、不含引號）');let heads=lines.shift().split(',').map(s=>s.trim());
 let rows=lines.map(line=>{const a=line.split(',');if(a.length!==heads.length)throw Error('CSV欄數不符');return Object.fromEntries(heads.map((h,i)=>[h,['session_id','transport','timing_basis'].includes(h)?a[i].trim():a[i].trim()===''?null:Number(a[i])]));});
 const tk=heads.includes('time_ms')?'time_ms':heads.includes('device_ms')?'device_ms':heads.includes('t')?'t':heads.includes('PC_receive_s')?'PC_receive_s':null;
 if(!tk)throw Error('CSV需有time_ms、device_ms、t或PC_receive_s');const factor=tk.endsWith('_ms')?.001:1;const first=rows[0][tk];let last=-Infinity;
 rows=rows.map(r=>{const t=(r[tk]-first)*factor;if(!Number.isFinite(r[tk])||t<=last)throw Error('CSV時間需嚴格遞增');last=t;if(channel==='imu'){const pitch=r.pitch??r.relative_pitch_deg,roll=r.roll??r.relative_roll_deg;if(!Number.isFinite(pitch)||!Number.isFinite(roll))throw Error('IMU需pitch/roll或relative_pitch_deg/relative_roll_deg');return {...r,t,pitch,roll,device_ms:r.device_ms??r.Board_time_original};}if(!Number.isFinite(r.emg_adc))throw Error('EMG需emg_adc');return {...r,t};});return rows;
}

export function ledAnchors(text,rows){
 const origin=rows.find(r=>Number.isFinite(r.device_ms)&&Number.isFinite(r.t));
 if(!origin)throw Error('目前CSV沒有device_ms，無法可靠對應LED；請先匯入同回合samples.csv或emg_features.csv');
 const lines=text.replace(/^\uFEFF/,'').trim().split(/\r?\n/),heads=lines.shift().split(',').map(x=>x.trim());
 if(!['device_ms','led_state'].every(k=>heads.includes(k)))throw Error('需同回合events.csv，含device_ms及led_state');
 const events=lines.filter(x=>x.trim()).map(line=>{const v=line.split(',');return Object.fromEntries(heads.map((h,i)=>[h,v[i]?.trim()]));});
 const times=events.map(r=>Number(r.device_ms));if(times.some((t,i)=>!Number.isFinite(t)||(i&&t<=times[i-1])))throw Error('LED事件時間須嚴格遞增');
 const sampleIds=new Set(rows.map(r=>r.session_id).filter(Boolean));if(sampleIds.size&&events.some(r=>r.session_id&&!sampleIds.has(r.session_id)))throw Error('LED事件與感測資料的session_id不同');
 const groups=[];for(const r of events){const t=Number(r.device_ms),state=Number(r.led_state);if(![0,1].includes(state))throw Error('LED狀態須為0或1');if(!groups.length||t-groups.at(-1).at(-1).ms>1500)groups.push([]);groups.at(-1).push({ms:t,state});}
 if(groups.length!==2||groups.some(g=>g.length!==6||g.some((e,i)=>e.state!==(i%2===0?1:0))))throw Error('需要兩組完整三閃（每組亮滅6事件）；事件不完整或多組，請人工核對');
 const zero=origin.device_ms-origin.t*1000;return {start:(groups[0][0].ms-zero)/1000,end:(groups[1][0].ms-zero)/1000,method:'first_rising_edge_of_start_and_end_triple_flash'};
}
