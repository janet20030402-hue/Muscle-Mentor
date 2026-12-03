export const textFields={imuExample:['#collector-example','IMU 範例按鈕'],emgHelp:['#emg-device-help','EMG 連線說明'],imuHelp:['#imu-device-help','IMU 連線說明'],connectEmg:['#connect-emg','EMG 連線按鈕'],connectImu:['#connect-imu','IMU 連線按鈕'],cnnExample:['#cnn-example','CNN 範例按鈕'],cnnImport:['#cnn-file-button','CNN 匯入按鈕'],cnnDownload:['#cnn-download','CNN 下載按鈕']};
if(!location.pathname.endsWith('/editor.html')){
 fetch('site-config.json').then(r=>{if(!r.ok)throw Error('設定讀取失敗');return r.json();}).then(config=>{
  for(const [key,[selector]] of Object.entries(textFields)){const el=document.querySelector(selector),value=config.texts?.[key];if(el&&typeof value==='string')el.textContent=value;}
  const root=document.documentElement,t=config.theme??{};for(const [k,v] of Object.entries({background:'--bg',panel:'--panel',accent:'--lime',imu:'--cyan'}))if(/^#[a-f\d]{6}$/i.test(t[k]??''))root.style.setProperty(v,t[k]);
  if(Number.isInteger(t.fontSize)&&t.fontSize>=14&&t.fontSize<=22)root.style.fontSize=t.fontSize+'px';
 }).catch(e=>console.warn('沿用原版介面文字：',e.message));
}
