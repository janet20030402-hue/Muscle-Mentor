import {loadSessions,storeSession,summarizeSession} from './history-store.mjs';
import {validateSession} from './dual-core.mjs';
const $=q=>document.querySelector(q);
const titles={intro:['動作說明','坐姿划船・窄握','先了解動作，再穿戴裝置。'],wear:['穿戴提示','準備好裝置，開始這次訓練','確認穿戴與兩路連線。'],training:['訓練中','坐姿划船・訓練中','同步查看肌電與手腕傾角。'],replay:['訓練成果','剛才，身體怎麼動？','對齊時間，回看肌電與手腕傾角。'],history:['歷史紀錄','坐姿划船・訓練紀錄','回到每次訓練的訊號與感受。']};
const sourceText=s=>s.isExample?'內建示意範例':s.kind==='demo'?'雙訊號示意':s.kind==='mixed_import'?'含模擬來源':s.kind==='import'?'匯入紀錄':s.sources?.emg==='missing'||s.sources?.imu==='missing'?'實機單通道':'雙訊號實機';
const dateText=s=>s.isExample?'完整流程示意':Number.isFinite(Date.parse(s.started_at))?new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(s.started_at)):'匯入紀錄';
const element=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;};
export function createFlowUI({state,usb,clock,number,say,paint,navigate,startTraining,connectDevice,selectRecord,updateRecords}){
 let selectedId=null,page=0,storageReady=false,storageFailed=false,listSignature='',noteRecord=null;const stats=new WeakMap();
 const summary=s=>{if(!stats.has(s))stats.set(s,summarizeSession(s));return stats.get(s);};
 const records=()=>[...state.records].sort((a,b)=>(a.isExample?1:0)-(b.isExample?1:0)||String(b.started_at??'').localeCompare(String(a.started_at??'')));
 const filtered=()=>records().filter(r=>{const f=$('#history-filter').value;return f==='all'||(f==='demo'?r.kind==='demo':f==='real'?r.kind==='real':['import','mixed_import'].includes(r.kind));});
 const selected=()=>state.records.find(r=>r.id===selectedId);
 async function persist(record){if(record.isExample)return;try{await storeSession({...record,persisted:true,saved:true});record.persisted=true;record.saved=true;storageFailed=false;state.dirty=true;say('已保存在本機歷史紀錄，也可下載 JSON 或 CSV 資料包備份。');}catch{record.persisted=false;storageFailed=true;state.dirty=true;say('此瀏覽器暫時無法保存；紀錄仍在本頁，請下載 JSON 備份。');}}
 async function restore(){try{const stored=await loadSessions();for(const raw of stored){try{const s=validateSession(raw);s.persisted=true;if(!s.isExample&&!state.records.some(r=>r.id===s.id))state.records.push(s);}catch{}}storageReady=true;updateRecords();state.dirty=true;}catch{storageReady=true;storageFailed=true;state.dirty=true;}}
 function drawHistory(){
  const rows=filtered(),pages=Math.max(1,Math.ceil(rows.length/4));page=Math.min(page,pages-1);if(!rows.some(r=>r.id===selectedId))selectedId=rows[0]?.id??null;
  const signature=rows.map(r=>r.id+':'+r.notes+':'+r.persisted).join('|')+'@'+page+':'+selectedId;
  if(signature!==listSignature){const list=$('#history-list');list.replaceChildren();for(const r of rows.slice(page*4,page*4+4)){const st=summary(r),b=element('button','history-item'+(r.id===selectedId?' selected':''));b.setAttribute('aria-pressed',String(r.id===selectedId));const top=element('div','history-item-top');top.append(element('strong','',dateText(r)),element('span','history-tag',sourceText(r)));const bottom=element('div','history-item-bottom');bottom.append(element('span','',clock(r.duration)+' · EMG '+st.emgCount.toLocaleString()+' / IMU '+st.imuCount.toLocaleString()+' 筆'),element('span','','查看紀錄'));b.append(top,bottom);b.onclick=()=>{selectedId=r.id;state.last=r;updateRecords();listSignature='';state.dirty=true;paint();};list.append(b);}if(!rows.length)list.append(element('p','history-empty','還沒有這個來源的紀錄。完成一次訓練後，就會出現在這裡。'));listSignature=signature;}
  $('#history-count').textContent=state.records.filter(r=>!r.isExample).length+' 筆訓練紀錄 · 範例另列';$('#history-page').textContent=(page+1)+' / '+pages;$('#history-prev').disabled=page===0;$('#history-next').disabled=page>=pages-1;
  $('#history-storage-note').textContent=!storageReady?'正在讀取本機紀錄…':storageFailed?'本機保存目前不可用，請下載 JSON 保存本頁紀錄。':'紀錄保存在目前瀏覽器；更換電腦時可匯入下載的 JSON。';
  const r=selected(),st=r?summary(r):null;if(r&&state.last!==r){state.last=r;updateRecords();}$('#history-selected-title').textContent=r?dateText(r):'選擇一筆訓練';$('#history-selected-source').textContent=r?sourceText(r):'尚無紀錄';$('#history-duration').textContent=r?clock(r.duration):'—';$('#history-emg-label').textContent=r?.emgMetric==='difference'?'平均基準差 · ADC':'平均 RMS · ADC';$('#history-emg').textContent=number(st?.emg?.mean,1);$('#history-pitch').textContent=st?.pitch?number(st.pitch.min)+'° ~ '+number(st.pitch.max)+'°':'—';$('#history-samples').textContent=st?st.emgCount.toLocaleString()+' / '+st.imuCount.toLocaleString():'—';$('#history-open').disabled=!r;$('#record-description').textContent=!r?'尚未選取紀錄。':r.kind==='demo'?'示意訊號用於操作展示，非實驗結果。':r.persisted?'紀錄已保存在本機，可下載 JSON 或 CSV 備份。':'紀錄暫存於本頁，請下載保存。';
  const input=$('#history-note-input');if(noteRecord!==r?.id){input.value=r?.notes??'';noteRecord=r?.id;}input.disabled=!r||r.isExample;$('#save-history-note').disabled=!r||r.isExample;input.placeholder=r?.isExample?'完成自己的訓練後，即可記錄這次的感受。':'例如：後半組較吃力，但能維持控制。';
 }
 $('#flow-next').onclick=()=>{if(state.view==='intro')navigate('wear');else if(state.view==='wear')startTraining();else if(state.view==='history')navigate('intro');};
 $('#flow-back').onclick=()=>navigate('intro');$('#replay-next').onclick=()=>{selectedId=state.last.id;page=0;listSignature='';navigate('history');};
 for(const name of ['emg','imu'])$('#wear-connect-'+name).onclick=()=>connectDevice(name);
 for(const button of document.querySelectorAll('.flow-nav button'))button.onclick=()=>navigate(button.dataset.step);
 $('#history-filter').onchange=()=>{page=0;listSignature='';state.dirty=true;paint();};$('#history-prev').onclick=()=>{page=Math.max(0,page-1);listSignature='';state.dirty=true;paint();};$('#history-next').onclick=()=>{page++;listSignature='';state.dirty=true;paint();};
 $('#history-open').onclick=()=>{const r=selected();if(r)selectRecord(r);};$('#save-history-note').onclick=async()=>{const r=selected();if(!r||r.isExample)return;r.notes=$('#history-note-input').value.trim().slice(0,300);listSignature='';await persist(r);state.dirty=true;paint();};
 function render(){
  const v=state.view,analysis=v==='training'||v==='replay',entry=v==='intro'||v==='wear',step=Object.keys(titles).indexOf(v),texts=titles[v]??titles.intro;
  for(const key of ['intro','wear','history'])$('#'+key+'-screen').hidden=v!==key;
  $('.training-layout').hidden=!analysis;$('.transport-bar').hidden=!analysis;$('#replay-detail').hidden=v!=='replay';$('#flow-actions').hidden=!entry&&v!=='history';$('.source-switch').hidden=v==='replay'||v==='history';$('#provenance').hidden=v==='history';
  document.documentElement.dataset.view=v;$('#page-heading').textContent=texts[1];$('#page-subheading').textContent=texts[2];$('#flow-eyebrow').textContent=texts[0]+' / STEP '+(step+1)+' OF 5';
  for(const b of document.querySelectorAll('.flow-nav button')){b.classList.toggle('active',b.dataset.step===v);b.classList.toggle('done',Object.keys(titles).indexOf(b.dataset.step)<step);b.disabled=state.running&&b.dataset.step!=='training';if(b.dataset.step===v)b.setAttribute('aria-current','step');else b.removeAttribute('aria-current');}
  $('#flow-back').hidden=v!=='wear';$('#flow-next').textContent=v==='intro'?'穿戴裝置':v==='wear'?(state.mode==='demo'?'開始訓練展示':'開始訓練'):'完成，回到動作說明';$('#flow-hint').textContent=v==='intro'?'先了解動作，再開始這次訓練。':v==='wear'?'準備完成後，開始同步記錄。':'可選擇紀錄再次回放，或開始下一次訓練。';
  const ready=state.mode==='demo'||usb.snapshot('emg').fresh&&usb.snapshot('imu').fresh;$('#flow-next').disabled=v==='wear'&&!ready;
  $('#download-json').hidden=entry;$('#download-zip').hidden=entry;$('#download-json').disabled=state.running;$('#download-zip').disabled=state.running;
  for(const name of ['emg','imu']){const d=usb.snapshot(name),b=$('#wear-connect-'+name);$('#wear-'+name+'-state').textContent=state.mode==='demo'?'示意資料':d.fresh?'接收中':d.connected?'等待有效資料':d.state==='error'?'連線中斷':'未連線';b.disabled=state.mode==='demo'||d.connected||d.state==='selecting';b.textContent=d.connected?'已連接':'連接 '+name.toUpperCase();}
  $('#wear-ready').textContent=state.mode==='demo'?'展示模式可直接體驗；兩路曲線皆為示意資料。':ready?'兩路資料持續接收，可以開始訓練。':'請分別連接 EMG 與 IMU，兩路資料就緒後即可開始。';$('#wear-ready').classList.toggle('ready',ready);
  if(v==='history'){drawHistory();$('#download-json').disabled=!selected();$('#download-zip').disabled=!selected();}
 }
 return {render,persist,restore};
}
