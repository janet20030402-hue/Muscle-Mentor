import {RowingCues,rowingPhase} from './rowing-cues.mjs';
import {renderIMUPanel} from './imu-panel.mjs';
import {initCNN} from './cnn-ui.mjs';
import {makeDemo,makeSession,phaseAt,atTime,importIntegrated,validateSession,exportSessionFiles,zipFiles,addSample} from './dual-core.mjs';
import {DualUSB} from './dual-transport.mjs';
import {createFlowUI} from './flow-ui.mjs';
const $=q=>document.querySelector(q), encoder=new TextEncoder();
const demo=makeDemo();demo.id='liftsync-example-dual';demo.isExample=true;
const state={mode:'demo',view:'intro',running:false,playing:false,cursor:0,started:0,last:demo,session:null,records:[demo],preview:{emg:[],imu:[]},previewStart:performance.now(),lastFrame:0,lastPaint:0,dirty:true,statusCodes:{},staleFlags:{}};
const clock=t=>`${String(Math.floor(t/60)).padStart(2,'0')}:${(t%60).toFixed(1).padStart(4,'0')}`;
const number=(v,d=1)=>Number.isFinite(v)?v.toFixed(d):'—';
const say=text=>{$('#message').textContent=text;$('#message').title=text;};
const statusNames={idle:'未連線',selecting:'選擇裝置',waiting:'等待資料',ready:'接收中',error:'連線中斷'};
const usb=new DualUSB({
 sample:(name,row)=>{
  if(state.mode!=='real')return;
  const preview={...row,t:Math.max(0,(row.host_rx_monotonic_ms-state.previewStart)/1000)};state.preview[name].push(preview);if(state.preview[name].length>6000)state.preview[name].splice(0,200);
  if(state.running&&state.session?.kind==='real'){
   addSample(state.session,name,row);
  }state.dirty=true;
 },
 raw:(name,row)=>{if(state.running&&state.session?.kind==='real')state.session[name+'_raw'].push({...row,PC_receive_s:(row.host_rx_monotonic_ms-state.started)/1000});},
 event:(name,row)=>{if(state.running&&state.session?.kind==='real')state.session.events.push({source:name,...row,PC_receive_s:(row.host_rx_monotonic_ms-state.started)/1000});},
 fault:(name,message)=>{if(state.running)state.session.faults.push({source:name,t:(performance.now()-state.started)/1000,message});say((name==='emg'?'EMG':'IMU')+'：'+message+'。另一個通道會繼續記錄。');state.dirty=true;},
 status:(name,snapshot)=>{if(name==='imu'&&$('#imu-wifi-feedback'))$('#imu-wifi-feedback').textContent=snapshot.message;if(state.statusCodes[name]!==snapshot.state+':'+snapshot.epoch){state.statusCodes[name]=snapshot.state+':'+snapshot.epoch;if(state.running&&state.session?.kind==='real')state.session.events.push({kind:'connection_state',source:name,t:(performance.now()-state.started)/1000,...snapshot,last:undefined});}state.dirty=true;}
});
function dataset(){
 if(state.view==='replay'||state.view==='history')return state.last;
 if(state.running)return state.session;
 if(state.mode==='demo')return demo;
 return {schema:'rowcue_dual_v1',kind:'real_preview',duration:Math.max(0,(performance.now()-state.previewStart)/1000),emgMetric:'rms_adc',emg:state.preview.emg,imu:state.preview.imu,markers:[],sources:{emg:'real',imu:'real'}};
}
function sourceName(s){return s==='simulated'?'示意':s==='real'?'實機':s==='missing'?'未量測':s==='simulation_possible'?'含示意／未確認':'匯入檔案';}
function setView(view){if(state.running&&view!=='training'){say('先完成本次動作，再進入下一步。');return;}state.view=view;state.playing=false;state.cursor=0;state.dirty=true;renderMarkers();paint();}
function modeFeedback(text){$('#mode-feedback').hidden=false;$('#mode-feedback').textContent=text;say(text);}
async function setMode(mode){
 if(state.running){
  if(state.mode==='demo'&&mode==='real'){finishTraining();state.view='training';}
  else if(state.mode===mode&&mode==='real'){$('#connection-panel').hidden=false;return;}
  else{modeFeedback('正在記錄實機資料；請先按「完成動作」，再切換來源。');return;}
 }
 if(mode==='demo')await usb.disconnectAll();
 if(state.mode!==mode){state.preview={emg:[],imu:[]};state.previewStart=performance.now();state.cursor=0;}
 state.mode=mode;state.playing=false;if(mode==='real'){$('#connection-panel').hidden=false;$('#connection-panel').scrollTop=0;}
 modeFeedback(mode==='demo'?'展示模式：EMG 與 IMU 皆為示意資料。':('serial' in navigator?'已切換實機模式。請在面板按「連接 EMG」選擇 Nano；需要記錄雙訊號時再連接 IMU。':'此瀏覽視窗不支援 USB 序列埠。請用電腦版 Google Chrome 開啟 這個網站網址，再按實機串接。'));state.dirty=true;paint();
}
async function startTraining(){
 if(state.running){finishTraining();return;}
 if(state.mode==='real'&&(!usb.snapshot('emg').fresh||!usb.snapshot('imu').fresh)){say('需要 EMG 與 IMU 兩路都持續收到資料，才能開始雙訊號訓練。');$('#connection-panel').hidden=false;return;}
 const useCues=state.mode==='real'&&$('#rowing-cues-enabled').checked;if(useCues){try{await rowingCues.unlock();}catch(e){$('#rowing-cue-status').textContent=e.message;return;}}
 state.started=performance.now();state.cursor=0;state.playing=false;state.session=state.mode==='demo'?makeDemo():makeSession('real',state.started);state.session.id='liftsync_'+new Date().toISOString().replace(/[^0-9]/g,'').slice(0,17);state.session.exercise='seated_cable_row_narrow';state.session.exercise_label='窄握坐姿划船';$('#connection-panel').hidden=true;
 if(state.mode==='real')state.session.device_start={emg:usb.snapshot('emg'),imu:usb.snapshot('imu')};state.running=true;state.view='training';state.staleFlags={};if(useCues){state.session.cue_protocol={name:'rowing_still10_5x7s_3s_still10_v2',initial_still_s:10,final_still_s:10,repetitions:5,action_s:7,rest_s:3,duration_s:70,meaning:'scheduled_instructions_not_observed_action'};rowingCues.start();}say(state.mode==='demo'?'正在播放雙訊號示意，隨時可結束並回放。':'正在接收兩路實機訊號；以同一電腦的接收時間對齊。');state.dirty=true;paint();
}
function finishTraining(preserveCueSound=false){
 if(!state.running)return;rowingCues.stop(preserveCueSound===true);const elapsed=(performance.now()-state.started)/1000;state.cursor=state.session.kind==='demo'?Math.min(state.session.duration,Math.max(state.cursor,elapsed)):Math.max(state.cursor,elapsed,state.session.emg.at(-1)?.t??0,state.session.imu.at(-1)?.t??0);state.running=false;const s=state.session;s.duration=state.cursor;
 if(s.kind==='demo'){s.emg=s.emg.filter(r=>r.t<=s.duration);s.imu=s.imu.filter(r=>r.t<=s.duration);s.markers=s.markers.filter(r=>r.t<=s.duration);}
 else s.device_end={emg:usb.snapshot('emg'),imu:usb.snapshot('imu')};
 state.last=s;rememberRecord(s);state.view='replay';state.playing=false;state.cursor=0;renderMarkers();updateRecordOptions();say('已完成動作。同步回看肌電與手腕傾角，再按下一步查看歷史紀錄。');state.dirty=true;void flow.persist(s);paint();
}
const rowingCues=new RowingCues({onCue:cue=>{if(!state.running)return;if(['initial_still','final_still'].includes(cue.phase)){const target=state.session;target.events.push({source:'emg',kind:'led_command_requested',command:'S',purpose:cue.phase,t:(performance.now()-state.started)/1000});void usb.flashLED().catch(e=>{target.faults.push({source:'emg',kind:'led_command_failed',message:e.message});say('LED對時指令失敗：'+e.message);});}state.session.markers.push({t:(performance.now()-state.started)/1000,planned_t:cue.t,label:cue.label,phase:cue.phase,repetition:cue.rep,kind:'protocol_cue_not_observed_action'});state.dirty=true;},onComplete:()=>{if(state.running)finishTraining(true);$('#rowing-cue-status').textContent='前後靜止及五次循環完成，記錄已結束；請保存資料包。';}});
$('#test-rowing-sound').onclick=async()=>{try{await rowingCues.test();$('#rowing-cue-status').textContent='已播放雙音；請確認音量。動作7秒內完成一次划船及回程，休息3秒。';}catch(e){$('#rowing-cue-status').textContent=e.message;}};
function markNow(){if(!state.running)return;state.session.markers.push({t:state.cursor,label:'手動標記 '+(state.session.markers.filter(m=>m.kind==='manual_cue').length+1),kind:'manual_cue'});say('已標記 '+clock(state.cursor)+'。這是使用者標記，不是動作辨識結果。');state.dirty=true;}
$('#training-tab').onclick=()=>{if(state.running){state.view='training';state.dirty=true;paint();}else setView('training');};$('#replay-tab').onclick=()=>setView('replay');
$('#demo-mode').onclick=()=>setMode('demo');$('#real-mode').onclick=()=>setMode('real');$('#new-training').onclick=()=>setView('wear');$('#start-training').onclick=startTraining;$('#mark-action').onclick=markNow;
$('#fullscreen-toggle').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}catch{say('此視窗無法使用全螢幕，請在 Chrome 直接開啟網站。');}};
document.addEventListener('fullscreenchange',()=>{$('#fullscreen-toggle span').textContent=document.fullscreenElement?'離開全螢幕':'全螢幕';$('#fullscreen-toggle').setAttribute('aria-label',document.fullscreenElement?'離開全螢幕展示':'全螢幕展示');state.dirty=true;});
window.addEventListener('keydown',e=>{if(e.key==='Escape')$('#connection-panel').hidden=true;});
$('#connection-toggle').onclick=()=>{$('#connection-panel').hidden=!$('#connection-panel').hidden;};$('#close-connections').onclick=()=>{$('#connection-panel').hidden=true;};
function connectDevice(name){if(state.running&&state.mode!=='real'){say('請先完成示意訓練，再連接實機。');return;}if(state.mode!=='real'){state.mode='real';if(state.view==='intro')state.view='wear';state.previewStart=performance.now();state.preview={emg:[],imu:[]};state.cursor=0;}void usb.connect(name);state.dirty=true;}
for(const name of ['emg','imu']){$('#connect-'+name).onclick=()=>connectDevice(name);$('#disconnect-'+name).onclick=()=>usb.disconnect(name);}

$('#play-replay').onclick=()=>{if(state.cursor>=state.last.duration)state.cursor=0;state.playing=!state.playing;state.lastFrame=performance.now();state.dirty=true;paint();};$('#shared-seek').oninput=e=>{state.cursor=Number(e.target.value);state.dirty=true;paint();};
function renderMarkers(){const target=$('#marker-list'),select=$('#marker-select');target.replaceChildren();select.replaceChildren();const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent='選擇動作標記';select.append(placeholder);const markers=state.last.markers??[];select.disabled=!markers.length;for(const marker of markers){const option=document.createElement('option');option.value=String(marker.t);option.textContent=marker.label+' · '+clock(marker.t);select.append(option);}if(!markers.length){const span=document.createElement('span');span.className='empty';span.textContent='這筆紀錄沒有動作標記，仍可直接拖曳時間軸。';target.append(span);return;}
 for(const marker of markers){const b=document.createElement('button');b.textContent=marker.label+' · '+clock(marker.t);b.dataset.time=String(marker.t);b.onclick=()=>{state.cursor=marker.t;state.playing=false;state.dirty=true;paint();};target.append(b);}}
$('#marker-select').onchange=e=>{if(e.target.value==='')return;state.cursor=Number(e.target.value);state.playing=false;state.dirty=true;paint();};
const picker=document.createElement('select');picker.id='record-picker';picker.setAttribute('aria-label','選擇回放紀錄');$('#replay-detail').prepend(picker);
function updateRecordOptions(){picker.replaceChildren();state.records.forEach((r,i)=>{const option=document.createElement('option');option.value=String(i);option.textContent=(r.isExample?'示意範例':r.kind==='demo'?'示意':r.kind==='real'?'實機紀錄':'匯入紀錄')+' '+(i+1)+' · '+clock(r.duration);option.selected=r===state.last;picker.append(option);});}
picker.onchange=()=>{state.last=state.records[Number(picker.value)];state.cursor=0;state.playing=false;renderMarkers();state.dirty=true;say(state.last.kind==='demo'?'已切換為雙訊號示意回放，並非實驗結果。':'已切換回放紀錄；缺少的通道保持空白。');paint();};
function download(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function currentSaved(){if(state.running){say('請先結束訓練，再下載這次的完整紀錄。');return null;}return state.last;}
$('#download-json').onclick=()=>{const s=currentSaved();if(!s)return;download(new Blob([JSON.stringify(s,null,2)],{type:'application/json'}),(s.id.replace(/[^a-zA-Z0-9_-]/g,'_')||'liftsync')+'.json');s.saved=true;say('已開始下載回放紀錄。之後可匯入此 JSON，還原兩路資料與動作標記。');};
$('#download-zip').onclick=()=>{const s=currentSaved();if(!s)return;download(zipFiles(exportSessionFiles(s)),(s.id.replace(/[^a-zA-Z0-9_-]/g,'_')||'liftsync')+'.zip');s.saved=true;say('已開始下載 CSV 資料包，內含兩路資料、共同時間窗、動作標記與回放 JSON。');};
$('#import-record').onclick=()=>{if(state.running){say('先結束本次訓練，再匯入其他紀錄。');return;}$('#record-file').click();};
$('#record-file').onchange=async e=>{const f=e.target.files[0];if(!f)return;try{if(f.size>30*1024*1024)throw Error('請使用 30 MB 以下的紀錄。');const text=await f.text();const s=f.name.toLowerCase().endsWith('.json')?validateSession(JSON.parse(text)):importIntegrated(text,f.name);state.last=s;rememberRecord(s);state.cursor=0;state.view='replay';state.playing=false;renderMarkers();updateRecordOptions();state.dirty=true;say('已載入紀錄。缺少的通道保持空白。');void flow.persist(s);paint();}catch(error){say('匯入失敗：'+error.message);}finally{e.target.value='';}};
$('#collector-example').onclick=()=>say('上線版不提供個人實驗範例；請匯入自己的Session JSON。');
window.addEventListener('keydown',e=>{if(e.code==='Space'&&state.running&&!['INPUT','SELECT','TEXTAREA','BUTTON'].includes(e.target.tagName)){e.preventDefault();markNow();}});
window.addEventListener('beforeunload',e=>{if(state.running||state.records.some(r=>r.kind==='real'&&!r.saved&&r.emg.length)){e.preventDefault();e.returnValue='';}});
function bounds(s){if(state.view==='replay')return [0,Math.max(1,s.duration)];const start=Math.max(0,state.cursor-9);return [start,start+12];}
function draw(canvas,s,channel){
 const rect=canvas.getBoundingClientRect();if(!rect.width)return;const ratio=window.devicePixelRatio||1;canvas.width=Math.round(rect.width*ratio);canvas.height=Math.round(rect.height*ratio);const c=canvas.getContext('2d');c.scale(ratio,ratio);
 const w=rect.width,h=rect.height,p={l:40,r:10,t:10,b:24},pw=w-p.l-p.r,ph=h-p.t-p.b,[start,end]=bounds(s),rows=s[channel],limit=state.view==='replay'?end:state.cursor,age=s.holdAge??.7;
 const keys=channel==='emg'?[s.emgMetric]:['pitch','roll'],colors=channel==='emg'?['#caff32']:['#68c7ee','#b8a4f3'];const visible=rows.filter(r=>r.t>=start&&r.t<=Math.min(end,limit));const vals=visible.flatMap(r=>keys.map(k=>r[k]).filter(Number.isFinite));
 let low=0,high=60;if(channel==='imu'){const extent=vals.reduce((m,v)=>Math.max(m,Math.abs(v)),10);high=Math.ceil(extent/10)*10;low=-high;}else if(s.emgMetric==='difference'){const extent=vals.reduce((m,v)=>Math.max(m,Math.abs(v)),10);high=Math.ceil(extent/10)*10;low=-high;}else high=Math.ceil(vals.reduce((m,v)=>Math.max(m,v),60)/10)*10;
 const x=t=>p.l+(t-start)/(end-start)*pw,y=v=>p.t+ph-(v-low)/(high-low)*ph;
 c.font='12px system-ui';c.textBaseline='middle';for(let i=0;i<=3;i++){const value=low+(high-low)*i/3;c.strokeStyle='#39475b';c.lineWidth=.6;c.beginPath();c.moveTo(p.l,y(value));c.lineTo(w-p.r,y(value));c.stroke();c.fillStyle='#94a7c3';c.fillText(String(Math.round(value)),0,y(value));}
 for(let i=0;i<=4;i++){const t=start+(end-start)*i/4;c.fillStyle='#8fa6c5';c.textBaseline='top';c.fillText(t.toFixed(1)+'s',Math.min(w-34,Math.max(p.l,x(t)-10)),h-15);}
 c.save();c.beginPath();c.rect(p.l,p.t,pw,ph);c.clip();
 for(const m of s.markers??[]){if(m.t<start||m.t>end||m.t>limit)continue;c.strokeStyle='#e9c18533';c.setLineDash([2,5]);c.beginPath();c.moveTo(x(m.t),p.t);c.lineTo(x(m.t),h-p.b);c.stroke();c.setLineDash([]);}
 keys.forEach((key,index)=>{c.strokeStyle=colors[index];c.lineWidth=index===0?1.9:1.35;c.beginPath();let previous=null;const before=atTime(rows,start,age),points=before?[{...before,t:start},...visible]:visible;
  for(const r of points){const v=r[key];if(!Number.isFinite(v)){previous=null;continue;}if(!previous||r.t-previous.t>age){c.moveTo(x(r.t),y(v));}else{c.lineTo(x(r.t),y(previous[key]));c.lineTo(x(r.t),y(v));}previous=r;}
  if(previous){const tail=Math.min(end,limit,previous.t+age);if(tail>=previous.t)c.lineTo(x(tail),y(previous[key]));}c.stroke();
  const current=atTime(rows,state.cursor,age);if(current&&Number.isFinite(current[key])){c.fillStyle=colors[index];c.beginPath();c.arc(x(state.cursor),y(current[key]),3.6,0,2*Math.PI);c.fill();}
 });
 c.strokeStyle='#e3edfb88';c.lineWidth=1;c.setLineDash([3,3]);c.beginPath();c.moveTo(x(state.cursor),p.t);c.lineTo(x(state.cursor),h-p.b);c.stroke();c.restore();
 if(!vals.length){c.fillStyle='#a3b4cd';c.font='12px system-ui';c.textAlign='center';c.fillText(channel==='emg'?'此時段沒有 EMG 資料':'此時段沒有 IMU 資料',p.l+pw/2,p.t+ph/2);c.textAlign='left';}
}
function paint(){
 const s=dataset(),replay=state.view==='replay',age=s.holdAge??.7,emg=atTime(s.emg,state.cursor,age),imu=atTime(s.imu,state.cursor,age),emgValue=emg?.[s.emgMetric],pitch=imu?.pitch,roll=imu?.roll;
 $('#training-tab').classList.toggle('active',!replay);$('#replay-tab').classList.toggle('active',replay);$('.source-switch').hidden=replay;$('#demo-mode').classList.toggle('selected',state.mode==='demo');$('#real-mode').classList.toggle('selected',state.mode==='real');
 $('#page-heading').textContent=replay?'回到剛才的每一刻':'兩種訊號，一起看訓練';$('#page-subheading').textContent=replay?'拖曳共同時間軸，對照同一刻的肌電訊號與裝置傾角。':'對照肌電訊號與裝置傾角，回看同一個時間點。';
 cnn.update(s,state.cursor,{fresh:state.view==='replay'||usb.snapshot('emg').fresh,live:state.view!=='replay'&&state.mode==='real',running:state.running,show:['training','replay'].includes(state.view)});
 const isDemo=s.kind==='demo',isImport=['import','mixed_import'].includes(s.kind),missing=s.sources.emg==='missing'||s.sources.imu==='missing';$('#provenance').classList.toggle('real',!isDemo&&s.kind!=='mixed_import');$('#source-badge').textContent=isDemo?'雙訊號示意':s.kind==='mixed_import'?'含模擬來源':isImport?'匯入紀錄':replay?'實機紀錄':'實機串接';$('#source-description').textContent=isDemo?'EMG 與 IMU 皆為示意資料，用於展示訓練與回放流程。':s.kind==='mixed_import'?'此檔至少一路含模擬來源，依檔案內容顯示。':missing?'此筆只包含 '+(s.sources.emg==='missing'?'IMU':'EMG')+'，缺少的通道保持空白。':isImport?'來源與量測條件依匯入檔案標示。':'EMG 與 IMU 依同一電腦的接收時間對齊。';$('#alignment-label').textContent=isDemo?'共用時間軸':s.alignment==='emg_device_time_only_imu_missing'?'EMG 裝置時間 · IMU 未提供':'接收時間對齊 · 非硬體同步';
 $('#session-state').textContent=replay?'紀錄回放':state.running?(isDemo?'展示播放中':'訓練記錄中'):state.mode==='demo'?'準備展示':'即時預覽';$('#session-state').classList.toggle('running',state.running);$('#body-source').textContent=sourceName(s.sources.emg);$('#emg-source-label').textContent=sourceName(s.sources.emg);$('#imu-source-label').textContent=sourceName(s.sources.imu);
 $('#emg-metric-label').textContent=s.emgMetric==='rms_adc'?'肌電訊號 · RMS':'肌電基準差 · 視窗均值';$('#emg-value').textContent=number(emgValue);$('#emg-secondary').textContent=emg&&Number.isFinite(emg.mav_adc)?'MAV '+number(emg.mav_adc)+'　平均 ADC '+number(emg.emg_adc,0):s.emgMetric==='difference'?'有正負的 ADC 差值；不是 RMS':'MAV —　平均 ADC —';$('#emg-freshness').textContent=Number.isFinite(emgValue)?(replay?'游標當下':isDemo?'示意訊號':'接收中'):'無有效資料';
 $('#readout-mode').textContent=replay?'游標當下':'即時';
 for(const [id,key] of Object.entries({'detail-mav':'mav_adc','detail-adc':'emg_adc','detail-baseline':'baseline','detail-difference':'difference','detail-min':'raw_min','detail-max':'raw_max','detail-low':'count_le10','detail-high':'count_ge1000'}))$('#'+id).textContent=number(emg?.[key],key==='mav_adc'?1:0);
 $('#pitch-value').textContent=Number.isFinite(pitch)?(pitch>0?'+':'')+pitch.toFixed(1):'—';$('#roll-value').textContent='Roll '+(Number.isFinite(roll)?(roll>0?'+':'')+roll.toFixed(1):'—')+'°';$('#orientation-pointer').style.transform='rotate('+ (Number.isFinite(pitch)?-pitch:0)+'deg)';$('#orientation-pointer').style.opacity=Number.isFinite(pitch)?'1':'.25';
 $('#session-clock').textContent=clock(state.cursor);$('#common-time').textContent='t = '+state.cursor.toFixed(2)+' s';$('#context-label').textContent=isDemo?'示意動作段':'使用者動作標記';const markers=(s.markers??[]).filter(m=>m.t<=state.cursor);$('#context-value').textContent=isDemo?phaseAt(state.cursor).label:markers.length?markers.at(-1).label:'尚未標記';
 $('#emg-chart-unit').textContent=s.emgMetric==='rms_adc'?'RMS / ADC counts':'基準差 / ADC counts';$('#emg-chart-note').textContent=s.emgMetric==='rms_adc'?'RMS 表示訊號幅度，不是肌力百分比。':'此紀錄為 ADC 差值的算術平均，不是 RMS。';$('#emg-points').textContent=s.emg.filter(r=>Number.isFinite(r[s.emgMetric])&&(replay||r.t<=state.cursor)).length.toLocaleString()+' 筆';$('#imu-points').textContent=s.imu.filter(r=>(Number.isFinite(r.pitch)||Number.isFinite(r.roll))&&(replay||r.t<=state.cursor)).length.toLocaleString()+' 筆';
 $('#signals-title').textContent=replay?'對照同一時間點':'同一刻，訊號如何變化？';$('#signals-subtitle').textContent=replay?'兩路讀值與圖中游標同步移動。':'兩張圖使用相同時間範圍與游標。';$('#training-buttons').hidden=replay;$('#replay-buttons').hidden=!replay;$('#replay-detail').hidden=!replay;$('#start-training span').textContent=state.running?'完成動作':state.mode==='demo'?'開始訓練展示':'開始訓練記錄';$('#start-training').disabled=!state.running&&state.mode==='real'&&(!usb.snapshot('emg').fresh||!usb.snapshot('imu').fresh);$('#mark-action').disabled=!state.running;$('#rowing-cues-enabled').disabled=state.running;$('#test-rowing-sound').disabled=state.running;if(state.running&&state.session.cue_protocol){const p=rowingPhase(state.cursor);$('#rowing-cue-status').textContent=p.phase==='complete'?'全部完成':['initial_still','final_still'].includes(p.phase)?`${p.phase==='initial_still'?'開始':'最後'}：靜止不動 · 剩 ${p.remaining} 秒`:`第 ${p.rep}/5 次 · ${p.phase==='action'?'划船動作':'休息'} · 剩 ${p.remaining} 秒`;}const waiting=['emg','imu'].filter(n=>!usb.snapshot(n).fresh).map(n=>{const d=usb.snapshot(n);return (n==='emg'?'EMG':'IMU')+'：'+d.message;});$('#training-hint').textContent=state.running?'可按空白鍵手動標記此刻。':state.mode==='demo'?'展示約 32 秒，可隨時結束並回放。':waiting.length?'尚不能開始 — '+waiting.join('；'):'兩路資料已就緒，可以開始記錄。';$('#start-training').title=state.mode==='real'&&waiting.length?waiting.join('；'):'';$('#shared-seek').max=Math.max(.01,s.duration);$('#shared-seek').value=state.cursor;$('#seek-current').textContent=clock(state.cursor);$('#seek-end').textContent=clock(s.duration);$('#play-replay').setAttribute('aria-label',state.playing?'暫停回放':'播放回放');$('#play-replay').innerHTML=state.playing?'<svg viewBox="0 0 24 24"><path d="M8 5v14M16 5v14"/></svg>':'<svg viewBox="0 0 24 24"><path d="m8 5 11 7-11 7Z"/></svg>';
 $('#replay-summary').textContent=clock(s.duration)+' · EMG '+sourceName(s.sources.emg)+' / IMU '+sourceName(s.sources.imu)+' · '+(s.markers?.length??0)+' 個標記';$('#record-description').textContent=isDemo?'示意訊號用於操作展示，非實驗結果。':s.persisted?'紀錄已保存在本機，可下載 JSON 或 CSV 備份。':'紀錄暫存於本頁，請下載 JSON 或 CSV 資料包保存。';
 for(const name of ['emg','imu']){const d=usb.snapshot(name),hasPort=d.connected;if(name==='imu'){const q=d.last;$('#imu-sixaxis').textContent='加速度 g：'+['ax_g','ay_g','az_g'].map(k=>number(q?.[k],3)).join('／')+'；角速度 °/s：'+['gx_dps','gy_dps','gz_dps'].map(k=>number(q?.[k],2)).join('／')+(d.fresh?'':'（未更新）');$('#connect-imu-wifi').disabled=true;$('#connect-imu-wifi').textContent=hasPort?'查看IMU連線狀態':'連接 IMU Wi-Fi';}$('#'+name+'-device-state').textContent=hasPort&&d.state==='ready'&&!d.fresh?'資料未更新':statusNames[d.state];$('#'+name+'-device-state').classList.toggle('ready',d.fresh);$('#'+name+'-device-help').textContent=d.message;$('#connect-'+name).disabled=hasPort||d.state==='selecting';$('#disconnect-'+name).disabled=!hasPort;$('#'+name+'-device-rate').textContent=d.fresh&&Number.isFinite(d.rate)?d.rate.toFixed(1)+' 筆/s':'— 筆/s';}
 for(const name of ['emg','imu']){const d=usb.snapshot(name),source=s.sources[name],validRows=s[name].filter(r=>name==='emg'?Number.isFinite(r[s.emgMetric]):Number.isFinite(r.pitch)||Number.isFinite(r.roll));let label,rate=null,unit='筆/s';
  if(isDemo){label='示意';rate=name==='emg'?50:10;}
  else if(replay){label=source==='missing'?'未量測':sourceName(source);const span=validRows.at(-1)?.t-validRows[0]?.t;if(span>0)rate=(validRows.length-1)/span;if(validRows[0]?.window_start!==undefined)unit='窗/s';}
  else{label=d.connected&&d.state==='ready'&&!d.fresh?'未更新':statusNames[d.state];rate=d.fresh?d.rate:null;}
  $('#'+name+'-overview-state').textContent=label;$('#'+name+'-overview-rate').textContent=number(rate,1)+' '+unit;
 }
 const exactMarker=(s.markers??[]).find(m=>Math.abs(m.t-state.cursor)<.01);if(document.activeElement!==$('#marker-select'))$('#marker-select').value=exactMarker?String(exactMarker.t):'';
 $('#context-value').title=$('#context-value').textContent;
 $$('#marker-list button').forEach(b=>b.classList.toggle('active',Math.abs(Number(b.dataset.time)-state.cursor)<.01));flow.render();draw($('#emg-chart'),s,'emg');draw($('#imu-chart'),s,'imu');const [imuStart,imuEnd]=bounds(s);renderIMUPanel($('#training-imu-panel'),s.imu,state.cursor,{start:imuStart,end:imuEnd,limit:replay?Infinity:state.cursor});state.dirty=false;
}
const $$=q=>[...document.querySelectorAll(q)];
function frame(now){const delta=state.lastFrame?(now-state.lastFrame)/1000:0;state.lastFrame=now;
 if(state.running){state.cursor=(now-state.started)/1000;if(state.mode==='demo'&&state.cursor>=state.session.duration){state.cursor=state.session.duration;finishTraining();}else if(state.mode==='real'){state.session.duration=state.cursor;if(state.cursor>=1200){finishTraining();say('已達本次 20 分鐘的原型記錄上限，請下載保存。');}for(const name of ['emg','imu']){const fresh=usb.snapshot(name).fresh;if(state.staleFlags[name]!==fresh){state.staleFlags[name]=fresh;state.session.faults.push({t:state.cursor,source:name,event:fresh?'data_resumed':'data_stale'});}}}state.dirty=true;}
 else if(state.view==='replay'&&state.playing){state.cursor=Math.min(state.last.duration,state.cursor+delta*Number($('#replay-speed').value));if(state.cursor>=state.last.duration)state.playing=false;state.dirty=true;}
 else if(state.view==='training'&&state.mode==='real'){state.cursor=Math.max(0,(now-state.previewStart)/1000);state.dirty=true;}
 if((state.dirty||state.mode==='real')&&now-state.lastPaint>40){paint();state.lastPaint=now;}requestAnimationFrame(frame);}
function rememberRecord(s){const index=state.records.findIndex(r=>r.id===s.id);if(index>=0)state.records[index]=s;else state.records.push(s);}
function selectRecord(s){state.last=s;state.view='replay';state.cursor=0;state.playing=false;renderMarkers();updateRecordOptions();state.dirty=true;say('已載入這筆紀錄，可用時間軸同步回放。');paint();}
const flow=createFlowUI({state,usb,clock,number,say,paint,navigate:setView,startTraining,connectDevice,selectRecord,updateRecords:updateRecordOptions});
const cnn=initCNN({selectRecord:s=>{rememberRecord(s);selectRecord(s);void flow.persist(s);},isRunning:()=>state.running,notify:say,repaint:()=>{state.dirty=true;paint();}});
$('.brand').onclick=e=>{e.preventDefault();setView('intro');};
new ResizeObserver(()=>{state.dirty=true;}).observe($('.signal-column'));updateRecordOptions();renderMarkers();paint();void flow.restore();requestAnimationFrame(frame);

$('#annotation-workbench').onclick=e=>{if(state.running){e.preventDefault();say('先完成本次記錄，再開啟影片標註。');return;}try{sessionStorage.setItem('musclementor_annotation_handoff',JSON.stringify(state.last));}catch{sessionStorage.removeItem('musclementor_annotation_handoff');say('資料較大，請下載Session JSON，再到工作台匯入。');}};

// Explicit return route from the annotation workbench.
if(new URLSearchParams(location.search).get("view")==="training"){setView("training");if(new URLSearchParams(location.search).get("mode")==="real")void setMode("real");}

$('#connect-imu-wifi').onclick=()=>modeFeedback('IMU Wi-Fi量測請使用本機版；此網址尚未啟用裝置雲端轉送。');

$('#reset-emg-handshake').onclick=async()=>{try{if(state.running)throw Error('請先完成並保存本組，再重新確認EMG');await usb.resetEMGHandshake();}catch(e){modeFeedback(e.message);}state.dirty=true;paint();};
