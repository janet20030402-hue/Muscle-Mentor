// Mirrors the saved PyTorch Conv1d -> ReLU -> Conv1d -> ReLU -> mean -> Linear model.
export function infer(model,x){
 if(model.schema!=='musclementor_cnn_v1'||x.length!==64||x.some(r=>r.length!==3||r.some(v=>!Number.isFinite(v))))throw Error('模型輸入格式不符');
 const w=model.weights;
 function conv(input,kernel,bias){return input.map((_,t)=>kernel.map((out,c)=>{let z=bias[c];for(let i=0;i<out.length;i++)for(let j=0;j<5;j++){const row=input[t+j-2];if(row)z+=row[i]*out[i][j];}return Math.max(0,z);}));}
 const a=conv(x,w['net.0.weight'],w['net.0.bias']),b=conv(a,w['net.2.weight'],w['net.2.bias']);
 const avg=Array.from({length:8},(_,i)=>b.reduce((s,r)=>s+r[i],0)/64);
 const logits=w['net.6.weight'].map((r,i)=>r.reduce((s,v,j)=>s+v*avg[j],w['net.6.bias'][i]));
 const score=1/(1+Math.exp(logits[0]-logits[1]));return {label:score>=.5?'effort':'rest',effort_score:score};
}
export function evaluate(model,rows,{body='unknown',source='real',fresh=true,nowT=null}={}){
 const stop=(status,reason)=>({status,reason,label:null,effort_score:null});
 if(source!=='real'&&source!=='file_declared')return stop('disabled','示意資料不做 CNN 判斷');
 if(body!=='biceps')return stop('disabled','此模型只支援肱二頭肌；背部、前臂暫不判斷');
 if(!model)return stop('unavailable','模型載入中或載入失敗');
 if(!fresh)return stop('abnormal','EMG 未更新或連線中斷，暫不判斷');
 if(!rows.length)return stop('waiting','等待 EMG 資料');
 const last=rows.at(-1);if(nowT!==null&&nowT-last.t>1)return stop('abnormal','游標附近缺少 EMG 資料');
 if(!Number.isFinite(last.device_ms))return stop('abnormal','缺少裝置時間，不能使用聚合均值推論');
 const end=last.device_ms,start=end-1000;
 // Slice by the recent host-arrival order, so reset board times cannot mix epochs.
 let begin=rows.length-1;while(begin>0&&rows[begin-1].t>=last.t-1.05)begin--;
 const q=rows.slice(begin);
 if(q.length<45||q.length>150||q[0].device_ms>start+50)return stop('waiting','累積至少一秒連續 EMG（至少 45 筆）');
 const keys=['seq','device_ms','emg_adc','baseline','difference','mav_adc','rms_adc','raw_min','raw_max','count_le10','count_ge1000'];
 for(let i=0;i<q.length;i++){
  const r=q[i],p=q[i-1];
  if(keys.some(k=>!Number.isFinite(r[k])))return stop('abnormal','缺少 MAV／RMS、序號或原始品質欄位');
  if(['seq','device_ms','emg_adc','baseline','raw_min','raw_max','count_le10','count_ge1000'].some(k=>!Number.isInteger(r[k]))||r.seq<0||r.device_ms<0)return stop('abnormal','資料欄位格式異常');
  if(r.baseline!==last.baseline||r.baseline<0||r.baseline>1023||r.difference!==r.emg_adc-r.baseline)return stop('abnormal','基準改變或差值不符，重新累積資料');
  if(r.mav_adc<0||r.rms_adc<0||r.rms_adc>1023||r.mav_adc>r.rms_adc+.002||r.raw_min<0||r.raw_max>1023||r.raw_min>r.emg_adc||r.raw_max<r.emg_adc||r.count_le10<0||r.count_ge1000<0||r.count_le10+r.count_ge1000>32)return stop('abnormal','數值或原始品質欄位不一致');
  if(r.count_le10||r.count_ge1000||r.raw_min<=10||r.raw_max>=1000||r.emg_adc<=10||r.emg_adc>=1000)return stop('abnormal','近上下限警示，暫不判斷');
  if(p&&(r.seq!==p.seq+1||r.device_ms<=p.device_ms||r.device_ms-p.device_ms>100||r.device_epoch!==p.device_epoch))return stop('abnormal','資料缺口、時間重置或裝置重新連線');
 }
 const x=[];let j=0;
 for(let i=0;i<64;i++){
  const t=start+i*1000/64;while(j+1<q.length&&q[j+1].device_ms<=t)j++;
  const a=q[j],b=q[Math.min(j+1,q.length-1)];const alpha=b.device_ms>a.device_ms?Math.max(0,Math.min(1,(t-a.device_ms)/(b.device_ms-a.device_ms))):0;
  x.push(model.features.map(k=>(a[k]+alpha*(b[k]-a[k]))/model.scale));
 }
 return {status:'candidate',reason:'模型分數未校準；未偵測出的干擾仍可能造成誤判',...infer(model,x),device_start_ms:start,device_end_ms:end};
}
