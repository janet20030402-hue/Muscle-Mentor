import {evaluate} from './cnn.mjs';
export function initCNN({selectRecord,isRunning,notify,repaint}){
 const $=s=>document.querySelector(s);let model=null,loadError='',lastDataset=null,lastResult=null,lastTick=-Infinity;const logs=new WeakMap();
 loadError='上線版未附私人模型；模型訓練與驗證請使用本機版。';
 function download(text,name,type){const url=URL.createObjectURL(new Blob([text],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 $('#cnn-body').onchange=()=>{lastTick=-Infinity;repaint();};
 $('#cnn-download').onclick=()=>{const r=lastDataset;if(!r)return;const record=logs.get(r.emg);download(JSON.stringify({model_id:model?.model_id,checkpoint_sha256:model?.checkpoint_sha256,session_id:r.id,body:$('#cnn-body').value,label_basis:'model_prediction_not_observed_action',predictions:record?.rows??[]},null,2),'cnn_predictions.json','application/json');};
 function importFeatures(text,name){
  const lines=text.replace(/^\uFEFF/,'').trim().split(/\r?\n/),heads=lines.shift().split(',');
  const fields=['device_ms','seq','emg_adc','baseline','difference','mav_adc','rms_adc','raw_min','raw_max','count_le10','count_ge1000'];
  if(!fields.every(k=>heads.includes(k)))throw Error('請選 emg_features.csv，需含原始最值與端點計數；平均 ADC 舊檔不能使用。');
  let first=null,last=-1;const rows=lines.map((line,i)=>{const cells=line.split(',');if(cells.length!==heads.length)throw Error(`第${i+2}列欄位數不符`);const r={device_epoch:0};for(const k of fields){const v=cells[heads.indexOf(k)];if(!v?.trim()||!Number.isFinite(Number(v)))throw Error('欄位缺值或非數字：'+k);r[k]=Number(v);}if(r.device_ms<=last)throw Error('裝置時間必須遞增');last=r.device_ms;first??=r.device_ms;r.t=(r.device_ms-first)/1000;return r;});
  if(rows.length<2||rows.length>100000)throw Error('請使用2～100000筆的特徵CSV');
  $('#cnn-body').value='biceps';
  selectRecord({schema:'rowcue_dual_v1',id:name,kind:'import',alignment:'emg_device_time_only_imu_missing',duration:rows.at(-1).t,emgMetric:'rms_adc',emg:rows,imu:[],markers:[],sources:{emg:'file_declared',imu:'missing'},saved:true,cnn_body:'biceps'});
  $('#cnn-body').value='biceps';notify('已載入肱二頭肌特徵回放；拖曳時間軸可查看重新計算的 CNN 候選。IMU 未提供，保持空白。');
 }
 $('#cnn-example').onclick=()=>notify('上線版不包含個人實驗範例，請匯入自己的資料。');
 $('#cnn-file-button').onclick=()=>{if(isRunning()){notify('請先停止記錄');return;}$('#cnn-file').click();};
 $('#cnn-file').onchange=async e=>{const f=e.target.files[0];if(!f)return;try{if(f.size>30*1024*1024)throw Error('請使用30MB以下CSV');importFeatures(await f.text(),f.name);}catch(error){notify(error.message);}finally{e.target.value='';}};
 return {update(s,cursor,{fresh=true,live=false,running=false,show=true}={}){
  $('#cnn-card').hidden=!show;lastDataset=s;$('#cnn-body').disabled=running;$('#cnn-example').disabled=true;$('#cnn-file-button').disabled=running;if(!model){render({status:'unavailable',reason:loadError,label:null,effort_score:null},live);return;}
  const body=$('#cnn-body').value,now=performance.now();
  const source=s.kind==='demo'||s.kind==='mixed_import'?'simulated':s.sources?.emg;
  // Never include samples beyond the replay cursor. Device time drives the model, host time drives the UI.
  const visible=s.emg.filter(r=>r.t<=cursor);const tail=visible.slice(-160);
  const key=[s.kind,body,source,fresh,tail.at(-1)?.seq,tail.at(-1)?.device_ms,Math.floor(cursor)].join(':');let history=logs.get(s.emg);
  if(!history){history={rows:[],key:null};logs.set(s.emg,history);}
  if(key===history.key&&now-lastTick<250&&lastResult){render(lastResult,live);return;}
  if(now-lastTick<250&&history===lastResult?.history){return;}
  const result=evaluate(model,tail,{body,source,fresh,nowT:cursor});if(loadError&&result.status==='unavailable')result.reason=loadError;
  lastResult={...result,history};lastTick=now;
  render(result,live);
  if(key!==history.key){
   history.key=key;const entry={t:cursor,device_ms:tail.at(-1)?.device_ms??null,body,source_mode:live?'live':'recomputed_replay',model_id:model?.model_id??null,checkpoint_sha256:model?.checkpoint_sha256??null,...result};
   if(history.rows.length<50000)history.rows.push(entry);
   if(s.kind==='real'){s.cnn_predictions=history.rows;s.cnn_config={model_id:model?.model_id,checkpoint_sha256:model?.checkpoint_sha256,body,window_s:1,update_interval_ms:250,label_status:'candidate_not_observed_action',imu_used_for_prediction:false};}
  }
 },get model(){return model;}};
 function render(r,live){
  $('#cnn-card').dataset.status=r.status;
  $('#cnn-state').textContent=r.status==='candidate'?(r.label==='effort'?'出力候選':'休息候選'):({disabled:'暫不啟用',waiting:'等待完整窗口',abnormal:'訊號異常，暫不判斷',unavailable:'未提供模型'}[r.status]??'暫不判斷');
  $('#cnn-reason').textContent=r.reason;$('#cnn-score').textContent=r.effort_score===null?'—':r.effort_score.toFixed(3);$('#cnn-source').textContent=live?'即時推論':'回放重算';
 }
}
