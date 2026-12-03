import {NanoProtocol,SerialLines,zipFiles} from './serial.mjs';
export {NanoProtocol,SerialLines,zipFiles};
export const csv=(heads,rows)=>[heads,...rows].map(r=>r.map(v=>v===null||v===undefined?'':/[",\r\n]/.test(String(v))?'"'+String(v).replaceAll('"','""')+'"':String(v)).join(',')).join('\r\n')+'\r\n';
const finite=v=>v!==''&&v!==null&&v!==undefined&&Number.isFinite(Number(v));
export class IMUProtocol{
 constructor(){this.lastMs=null;this.counts={samples:0,invalid:0,resets:0};}
 consume(line,hostMs){
  const fields=line.trim().split(',');
  if(![3,9].includes(fields.length)||fields.some(x=>!x.trim()||!Number.isFinite(Number(x)))){this.counts.invalid++;return {kind:'invalid'};}
  const [device_ms,pitch,roll,ax_g,ay_g,az_g,gx_dps,gy_dps,gz_dps]=fields.map(Number);
  if(!Number.isSafeInteger(device_ms)||device_ms<0||Math.abs(pitch)>720||Math.abs(roll)>720){this.counts.invalid++;return {kind:'invalid'};}
  if(this.lastMs!==null&&device_ms<=this.lastMs){this.counts.resets++;throw Error('IMU 裝置時間重置，請重新連線此裝置。');}
  this.lastMs=device_ms;this.counts.samples++;
  return {kind:'sample',row:{device_ms,pitch,roll,...(fields.length===9?{ax_g,ay_g,az_g,gx_dps,gy_dps,gz_dps}:{}),host_rx_monotonic_ms:hostMs}};
 }
}
export function makeSession(kind='demo',start=0){return {schema:'rowcue_dual_v1',id:'liftsync_'+new Date().toISOString().replace(/[^0-9]/g,'').slice(0,17),kind,started_at:new Date().toISOString(),started_host_ms:start,duration:0,emgMetric:'rms_adc',emg:[],imu:[],markers:[],emg_raw:[],imu_raw:[],events:[],faults:[],sources:{emg:kind==='demo'?'simulated':'real',imu:kind==='demo'?'simulated':'real'},alignment:kind==='demo'?'synthetic_shared_timeline':'shared_browser_host_receive_time_not_hardware_sync',saved:false};}
export function phaseAt(t){const cycle=Math.floor((t+1e-9)/5.4),u=Math.round((t-cycle*5.4)*1e9)/1e9,n=cycle+1;if(u<.8)return {label:'準備',phase:'rest',n,amount:0};if(u<2)return {label:'拉回',phase:'pull',n,amount:(u-.8)/1.2};if(u<2.6)return {label:'停留',phase:'hold',n,amount:1};if(u<4.6)return {label:'放回',phase:'return',n,amount:1-(u-2.6)/2};return {label:'休息',phase:'rest',n,amount:0};}
export function makeDemo(){const s=makeSession('demo');s.duration=32.4;
 for(let i=0;i<=1620;i++){const t=i/50,p=phaseAt(t),noise=.7*Math.sin(t*17)+.4*Math.sin(t*31),rms=8+p.amount*(p.phase==='pull'?36:p.phase==='hold'?24:18)+noise;s.emg.push({t,rms_adc:rms,mav_adc:rms*.8,emg_adc:317+Math.round(p.amount*5*Math.sin(t*13)),baseline:317,difference:(Math.round(p.amount*5*Math.sin(t*13))||0)});}
 for(let i=0;i<=324;i++){const t=i/10,p=phaseAt(t);s.imu.push({t,pitch:22*p.amount+Math.sin(t*3)*.5,roll:(2.5*Math.sin(t*1.6)*p.amount||0)});}
 for(let i=0;i<6;i++)s.markers.push({t:i*5.4+.8,label:'拉回 '+(i+1),kind:'synthetic_cue'});return s;
}
export function atTime(rows,t,maxAge=.7){
 if(!rows.length||t<rows[0].t)return null;let a=0,b=rows.length-1;while(a<b){const m=Math.ceil((a+b)/2);if(rows[m].t<=t)a=m;else b=m-1;}const r=rows[a];return t-r.t<=maxAge?r:null;
}
function cells(text){const out=[];let row=[],s='',quoted=false;text=text.replace(/^\uFEFF/,'');for(let i=0;i<text.length;i++){const c=text[i];if(c==='"'){if(quoted&&text[i+1]==='"'){s+='"';i++;}else quoted=!quoted;}else if(c===','&&!quoted){row.push(s);s='';}else if((c==='\n'||c==='\r')&&!quoted){if(c==='\r'&&text[i+1]==='\n')i++;row.push(s);if(row.some(v=>v.trim()))out.push(row);row=[];s='';}else s+=c;}if(quoted)throw Error('CSV 引號未結束。');if(s||row.length){row.push(s);if(row.some(v=>v.trim()))out.push(row);}return out;}
export function importIntegrated(text,name='integrated.csv'){
 const table=cells(text);if(table.length<2)throw Error('這份 CSV 沒有資料列。');const heads=table.shift().map(v=>v.trim());
 for(const key of ['Time_start_s','Time_end_s','IMU_X_mean','IMU_Y_mean','EMG_mean','IMU_count','EMG_count','Quality'])if(!heads.includes(key))throw Error('請匯入符合格式的 integrated.csv，或本介面匯出的 JSON 紀錄。');
 const s=makeSession('import');s.id=name;s.sources={emg:'file_declared',imu:'file_declared'};s.emgMetric=heads.includes('EMG_RMS_mean')?'rms_adc':'difference';s.alignment='host_receive_time_window_means_from_file';s.original_integrated_csv=text;let last=-Infinity,hasSim=false,step=0;
 for(let i=0;i<table.length;i++){
  const values=table[i];if(values.length!==heads.length)throw Error(`CSV 第 ${i+2} 列欄位數不符。`);const r=Object.fromEntries(heads.map((k,j)=>[k,values[j].trim()])),a=Number(r.Time_start_s),b=Number(r.Time_end_s),ni=Number(r.IMU_count),ne=Number(r.EMG_count);
  if(!finite(r.Time_start_s)||!finite(r.Time_end_s)||a<0||b<=a||b<=last||!Number.isInteger(ni)||!Number.isInteger(ne)||ni<0||ne<0)throw Error(`CSV 第 ${i+2} 列時間或筆數無效。`);last=b;step=Math.max(step,b-a);hasSim ||= r.Quality.startsWith('SIM_');
  const pitch=ni&&finite(r.IMU_X_mean)?Number(r.IMU_X_mean):null,roll=ni&&finite(r.IMU_Y_mean)?Number(r.IMU_Y_mean):null;
  const key=s.emgMetric==='rms_adc'?'EMG_RMS_mean':'EMG_mean',value=ne&&finite(r[key])?Number(r[key]):null;
  s.imu.push({t:b,pitch,roll,window_start:a,window_end:b,quality:r.Quality});s.emg.push({t:b,[s.emgMetric]:value,window_start:a,window_end:b,quality:r.Quality});s.duration=b;
 }
 s.holdAge=Math.max(.7,step*1.5);s.kind=hasSim?'mixed_import':'import';if(hasSim)s.sources={emg:'simulation_possible',imu:'simulation_possible'};if(!s.emg.some(r=>Number.isFinite(r[s.emgMetric])))s.sources.emg='missing';if(!s.imu.some(r=>Number.isFinite(r.pitch)||Number.isFinite(r.roll)))s.sources.imu='missing';return s;
}
export function addSample(s,channel,row){
 if(!['emg','imu'].includes(channel)||!Number.isFinite(row.host_rx_monotonic_ms))throw Error('Invalid channel/receive time');
 const t=(row.host_rx_monotonic_ms-s.started_host_ms)/1000;if(t<0)return false;
 if(s[channel].length&&t<s[channel].at(-1).t)throw Error('Host receive time moved backwards');
 s[channel].push({...row,t});s.duration=Math.max(s.duration,t);return true;
}
export function validateSession(s){
 if(s?.schema!=='rowcue_dual_v1'||!['rms_adc','difference'].includes(s.emgMetric)||!Number.isFinite(s.duration)||s.duration<0||s.duration>86400||!Array.isArray(s.emg)||!Array.isArray(s.imu)||!s.sources)throw Error('不是此介面的有效雙訊號紀錄。');
 for(const channel of ['emg','imu']){if(s[channel].length>250000)throw Error('資料筆數超出預覽上限。');let last=-Infinity;for(const r of s[channel]){if(!Number.isFinite(r.t)||r.t<0||r.t<last||r.t>s.duration+.01)throw Error('資料時間不一致。');last=r.t;const keys=channel==='emg'?[s.emgMetric]:['pitch','roll'];for(const key of keys)if(r[key]!==null&&r[key]!==undefined&&!Number.isFinite(r[key]))throw Error('資料包含非有限數值。');}}
 if(!Array.isArray(s.markers))s.markers=[];s.markers=s.markers.filter(m=>Number.isFinite(m.t)&&m.t>=0&&m.t<=s.duration&&typeof m.label==='string').map(m=>({t:m.t,label:m.label.slice(0,60),kind:m.kind==='synthetic_cue'?'synthetic_cue':'manual_cue'}));s.saved=true;return s;
}
export function integratedCSV(s,width=.1){
 if(s.original_integrated_csv)return s.original_integrated_csv;
 const bins=Array.from({length:Math.max(1,Math.ceil(s.duration/width))},()=>({emg:[],imu:[]}));
 for(const channel of ['emg','imu'])for(const row of s[channel]){const i=Math.min(bins.length-1,Math.floor((row.t+1e-9)/width));if(i>=0&&i<bins.length)bins[i][channel].push(row);}
 const mean=(arr,key)=>{const vals=arr.map(r=>r[key]).filter(Number.isFinite);return vals.length?vals.reduce((a,b)=>a+b,0)/vals.length:null;};
 return csv(['Time_start_s','Time_end_s','IMU_X_mean','IMU_Y_mean','EMG_mean','EMG_RMS_mean','EMG_MAV_mean','IMU_count','EMG_count','Quality','Partial_window'],bins.map((bin,i)=>{
  const ni=bin.imu.filter(r=>Number.isFinite(r.pitch)||Number.isFinite(r.roll)).length,ne=bin.emg.filter(r=>Number.isFinite(r[s.emgMetric])).length;let quality=ni&&ne?'OK':ni?'MISSING_EMG':ne?'MISSING_IMU':'NO_DATA';if(s.kind==='demo'||s.kind==='mixed_import')quality='SIM_'+quality;
  return [Number((i*width).toFixed(6)),Number(Math.min(s.duration,(i+1)*width).toFixed(6)),mean(bin.imu,'pitch'),mean(bin.imu,'roll'),mean(bin.emg,'difference'),mean(bin.emg,'rms_adc'),mean(bin.emg,'mav_adc'),ni,ne,quality,(i+1)*width>s.duration?1:0];
 }));
}
export function exportSessionFiles(s){
 const metadata={...s,emg:undefined,imu:undefined,emg_raw:undefined,imu_raw:undefined,saved:undefined,calibration_required:false,force_estimation:false,imu_meaning:'device relative pitch/roll from supplied M5 firmware; accelerometer-derived; not wrist joint angle or 3D path',emg_meaning:s.emgMetric==='rms_adc'?'RMS in ADC counts from provided Nano firmware, not muscle force':'mean ADC deviation from baseline; not RMS or muscle force',alignment_note:'Channels share host receive time only. No board-clock or optical latency correction is applied.'};
 const fields=['t','device_ms','host_rx_monotonic_ms','seq','emg_adc','baseline','difference','mav_adc','rms_adc','raw_min','raw_max','count_le10','count_ge1000','device_epoch'];
 const ledEvents=(s.events??[]).filter(e=>e.source==='emg'&&e.kind==='event'&&e.row?.led_state!==undefined).map(e=>e.row);
 return {'events.csv':csv(['event_id','device_ms','led_state'],ledEvents.map(r=>[r.event_id,r.device_ms,r.led_state])),'cnn_predictions.json':JSON.stringify({config:s.cnn_config??null,predictions:s.cnn_predictions??[]},null,2),'session.json':JSON.stringify({...s,saved:undefined},null,2),'metadata.json':JSON.stringify(metadata,null,2),'integrated.csv':integratedCSV(s),'emg_features.csv':csv(fields,s.emg.map(r=>fields.map(k=>r[k]))),'imu.csv':csv(['PC_receive_s','Board_time_original','relative_pitch_deg','relative_roll_deg','ax_g','ay_g','az_g','gx_dps','gy_dps','gz_dps','seq','zero_id','host_receive_ms','timing_basis'],s.imu.map(r=>[r.t,r.device_ms,r.pitch,r.roll,r.ax_g,r.ay_g,r.az_g,r.gx_dps,r.gy_dps,r.gz_dps,r.seq,r.zero_id,r.host_receive_ms,r.timing_basis])),'markers.csv':csv(['time_s','label','kind'],s.markers.map(r=>[r.t,r.label,r.kind])),'emg_serial_raw.jsonl':(s.emg_raw??[]).map(r=>JSON.stringify(r)).join('\n'),'imu_serial_raw.jsonl':(s.imu_raw??[]).map(r=>JSON.stringify(r)).join('\n')};
}
