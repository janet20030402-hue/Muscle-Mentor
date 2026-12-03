import {NanoProtocol,IMUProtocol,SerialLines} from './dual-core.mjs';
export class DualUSB{
 constructor(callbacks={},serial=null,clock=()=>performance.now()){this.callbacks=callbacks;this.serial=serial;this.clock=clock;this.channels=Object.fromEntries(['emg','imu'].map(name=>[name,{name,port:null,reader:null,task:null,closing:false,epoch:0,last:null,recent:[],message:'尚未連線',state:'idle',parser:null}]));}
 snapshot(name){const c=this.channels[name],age=c.last?this.clock()-c.last.host_rx_monotonic_ms:Infinity,dt=c.recent.length>1?c.recent.at(-1).device_ms-c.recent[0].device_ms:0;return {state:c.state,connected:!!c.port,fresh:!!c.port&&c.state==='ready'&&age<1000,last:c.last,age,rate:dt>0?(c.recent.length-1)*1000/dt:null,message:c.message,epoch:c.epoch,counts:c.parser?.counts??{},firmware:name==='emg'?c.parser?.firmware:(c.port?.wireless?'M5 Wi-Fi 10Hz / relative Pitch/Roll':'M5 relative Pitch/Roll CSV')};}
 report(name){this.callbacks.status?.(name,this.snapshot(name));}
 async connect(name){
  const c=this.channels[name];if(c.port||c.state==='selecting')return;
  const serial=this.serial??globalThis.navigator?.serial;
  if(!serial){c.message='請使用接著兩塊板子的電腦版 Chrome，直接開啟本頁網址。';c.state='error';this.report(name);return;}
  c.state='selecting';c.message='選擇此裝置的 USB 序列埠';this.report(name);
  try{
   const port=await serial.requestPort();const other=this.channels[name==='emg'?'imu':'emg'];if(port===other.port)throw Error('兩路不能選擇同一個序列埠。');
   await port.open({baudRate:115200});c.port=port;c.closing=false;c.last=null;c.recent=[];c.epoch++;c.parser=name==='emg'?new NanoProtocol():new IMUProtocol();c.state='waiting';c.message=name==='emg'?'等待 nov22 韌體；若持續等待，按 Nano Reset。':'等待 M5 的 時間,Pitch,Roll 三欄資料。';this.report(name);
   c.reader=port.readable.getReader();c.task=this.read(name,c.reader);if(name==='emg')await this.resetEMGHandshake();const epoch=c.epoch;setTimeout(()=>{if(c.epoch===epoch&&c.port&&c.state==='waiting'&&!c.last){c.message=name==='emg'?'USB已開啟，但尚未收到有效EMG。請確認選的是Nano usbserial-10；最新訊息：'+(c.lastLine??'完全沒有資料'):'尚未收到IMU樣本，請確認裝置與韌體';this.report(name);}},6000);
  }catch(error){c.state=error.name==='NotFoundError'?'idle':'error';c.message=error.name==='NotFoundError'?'未選取裝置':error.name==='SecurityError'?'此內嵌視窗未允許序列埠，請用 Chrome 直接開啟網址。':error.message+' 請關閉占用該序列埠的 Python 與 Serial Monitor。';this.report(name);}
 }
 async resetEMGHandshake(){
  const c=this.channels.emg;if(!c.port?.writable)throw Error('請先連接Nano USB');
  if(c.parser.ready){c.message='EMG版本已確認';this.report('emg');return;}
  c.message='已查詢EMG版本；需使用EMG_MAV_RMS_Handshake韌體';this.report('emg');
  const writer=c.port.writable.getWriter();try{await writer.write(new TextEncoder().encode('?'));}finally{writer.releaseLock();}
 }
 async flashLED(){
  const c=this.channels.emg;if(!c.port?.writable)throw Error('EMG未連線，無法發送LED對時指令');
  const writer=c.port.writable.getWriter();try{await writer.write(new TextEncoder().encode('S'));}finally{writer.releaseLock();}
 }
 async connectWireless(){throw Error('上線版不提供IMU區域網路代理，請使用本機版進行Wi-Fi量測。');}
 async read(name,reader){const c=this.channels[name],lines=new SerialLines();
  try{while(!c.closing){const {value,done}=await reader.read();if(done){if(!c.closing)throw Error('USB 連線中斷');break;}for(const line of lines.push(value)){
   const hostMs=this.clock();this.callbacks.raw?.(name,{host_rx_monotonic_ms:hostMs,line,device_epoch:c.epoch});
   c.lastLine=line.slice(0,140);const result=c.parser.consume(line,hostMs);if(name==='emg'&&result.kind==='waiting'&&c.parser.counts.ignored_before_ready%60===1){c.message='有收到資料，但缺少開機版本R訊息。最新一行：'+c.lastLine;this.report(name);}
   if(result.kind==='ready'){c.message='Nano 版本已確認，等待有效 RMS';this.report(name);}
   if((name==='emg'&&result.kind==='feature')||(name==='imu'&&result.kind==='sample')){
    const row={...result.row,host_rx_monotonic_ms:hostMs,device_epoch:c.epoch};c.last=row;c.recent.push(row);if(c.recent.length>120)c.recent.shift();c.state='ready';c.message='持續接收實際資料';this.callbacks.sample?.(name,row);this.report(name);
   }else if(['ready','event'].includes(result.kind))this.callbacks.event?.(name,{...result,host_rx_monotonic_ms:hostMs,device_epoch:c.epoch});
  }}}catch(error){if(!c.closing){c.state='error';c.message=error.message;this.callbacks.fault?.(name,error.message);this.report(name);void this.disconnect(name,true);}}
  finally{if(lines.buffer)this.callbacks.raw?.(name,{host_rx_monotonic_ms:this.clock(),line:lines.buffer,partial:true,device_epoch:c.epoch});reader.releaseLock();if(c.reader===reader)c.reader=null;}
 }
 async disconnect(name,keepError=false){const c=this.channels[name];if(!c.port)return;if(c.port.wireless){c.closing=true;if(c.task)await c.task;c.port=null;c.task=null;c.closing=false;if(!keepError){c.state='idle';c.message='Wi-Fi已斷開';}this.report(name);return;}c.closing=true;try{if(c.reader)await c.reader.cancel();}catch{}try{if(c.task)await c.task;}catch{}try{await c.port.close();}catch{}c.port=null;c.reader=null;c.task=null;c.closing=false;if(!keepError){c.state='idle';c.message='已斷開連線';}this.report(name);}
 async disconnectAll(){await Promise.allSettled(['emg','imu'].map(n=>this.disconnect(n)));}
}
