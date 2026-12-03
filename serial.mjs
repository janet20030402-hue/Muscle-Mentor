export const FIRMWARE='emg_mav_rms_v0.1';
const integer=s=>{if(!/^-?\d+$/.test(s))throw Error('invalid integer');const n=Number(s);if(!Number.isSafeInteger(n))throw Error('integer range');return n;};
const csv=(headers,rows)=>[headers,...rows].map(row=>row.map(v=>v===null||v===undefined?'':String(v).includes(',')||String(v).includes('"')||String(v).includes('\n')?'"'+String(v).replaceAll('"','""')+'"':String(v)).join(',')).join('\r\n')+'\r\n';
export class NanoProtocol{
 constructor(){this.ready=false;this.firmware=null;this.baseline=null;this.lastSeq=null;this.lastMs=null;this.lastEvent=null;this.lastEventMs=null;this.pending=null;this.originMs=null;this.counts={samples:0,features:0,events:0,invalid:0,sequence_gaps:0,missing_features:0,ignored_before_ready:0,reset_errors:0};}
 consume(line,hostMs){
  const p=line.trim().split(',');
  try{
   if(p[0]==='H'&&p.length===3){if(!this.ready)return this.consume('R,'+p.slice(1).join(','),hostMs);if(p[1]!==FIRMWARE||integer(p[2])!==this.baseline)throw Object.assign(Error('查詢回報的韌體或基準已改變，請重新連線'),{fatal:true});return {kind:'handshake_info'};}
   if(p[0]==='R'&&p.length===3){
    if(this.lastSeq!==null)throw Object.assign(Error('裝置重新啟動；本次記錄已停止，避免混接兩段時間。'),{fatal:true});
    const base=integer(p[2]);if(base<0||base>1023)throw Error('baseline');
    if(p[1]!==FIRMWARE)throw Object.assign(Error('韌體版本不符，請使用 nov22.ino（emg_mav_rms_v0.1）。'),{fatal:true});
    this.ready=true;this.firmware=p[1];this.baseline=base;return {kind:'ready',baseline:base};
   }
   if(!this.ready){this.counts.ignored_before_ready++;return {kind:'waiting'};}
   if(p[0]==='D'&&p.length===6){
    const [seq,ms,adc,base,difference]=p.slice(1).map(integer);
    if(seq<0||ms<0||adc<0||adc>1023||base<0||base>1023||difference!==adc-base)throw Error('D value');
    if(this.lastSeq!==null&&(seq<=this.lastSeq||ms<=this.lastMs))throw Object.assign(Error('裝置序號或時間重置，停止記錄。'),{fatal:true});
    if(this.pending)this.counts.missing_features++;
    if(this.lastSeq!==null)this.counts.sequence_gaps+=seq-this.lastSeq-1;
    this.originMs??=ms;this.lastSeq=seq;this.lastMs=ms;
    const row={seq,device_ms:ms,host_rx_monotonic_ms:hostMs,t:(ms-this.originMs)/1000,emg_adc:adc,baseline:base,difference};
    this.pending=row;this.counts.samples++;return {kind:'sample',row};
   }
   if(p[0]==='F'&&p.length===9){
    const seq=integer(p[1]),ms=integer(p[2]),mav=Number(p[3]),rms=Number(p[4]);
    const [lo,hi,low,high]=p.slice(5).map(integer),d=this.pending;
    if(!p[3]||!p[4]||!d||seq!==d.seq||ms!==d.device_ms)throw Error('F pair');
    if(!Number.isFinite(mav)||!Number.isFinite(rms)||mav<0||rms<0||mav>rms+.002||rms>1023)throw Error('F value');
    if(lo<0||hi>1023||lo>d.emg_adc||hi<d.emg_adc||lo>hi||low<0||high<0||low+high>32)throw Error('F raw flags');
    this.pending=null;this.counts.features++;
    return {kind:'feature',row:{...d,feature_host_rx_monotonic_ms:hostMs,mav_adc:mav,rms_adc:rms,raw_min:lo,raw_max:hi,count_le10:low,count_ge1000:high}};
   }
   if(p[0]==='E'&&p.length===4){
    const [event_id,device_ms,led_state]=p.slice(1).map(integer);
    if(event_id<0||device_ms<0||![0,1].includes(led_state))throw Error('E value');
    if(this.lastEvent!==null&&(event_id<=this.lastEvent||device_ms<this.lastEventMs))throw Object.assign(Error('同步事件時間重置，停止記錄。'),{fatal:true});
    this.lastEvent=event_id;this.lastEventMs=device_ms;this.counts.events++;return {kind:'event',row:{event_id,device_ms,host_rx_monotonic_ms:hostMs,led_state}};
   }
   throw Error('protocol');
  }catch(error){if(error.fatal){this.counts.reset_errors++;throw error;}this.counts.invalid++;return {kind:'invalid'};}
 }
}
export class NanoRecorder{
 constructor(){this.protocol=new NanoProtocol();this.preview=[];this.session=null;this.recording=false;this.lastFeatureHostMs=null;this.lastSampleHostMs=null;this.captureRaw=[];this.commands=[];this.lastCommandMs=-Infinity;}
 consume(line,hostMs){
  const raw={host_rx_monotonic_ms:hostMs,line};
  if(this.captureRaw.length<1000)this.captureRaw.push(raw);
  if(this.recording)this.session.raw.push(raw);
  const result=this.protocol.consume(line,hostMs);
  if(result.kind==='sample'){
   this.lastSampleHostMs=hostMs;
   if(this.recording){this.session.originMs??=result.row.device_ms;this.session.samples.push(result.row);}
  }
  if(result.kind==='feature'){
   this.lastFeatureHostMs=hostMs;this.preview.push(result.row);if(this.preview.length>6000)this.preview.splice(0,100);
   if(this.recording&&this.session.samples.length&&result.row.seq>=this.session.samples[0].seq)this.session.features.push(result.row);
  }
  if(result.kind==='event'&&this.recording)this.session.events.push(result.row);
  return result;
 }
 start(hostMs,wallIso){
  if(!this.protocol.ready||this.recording||this.session)throw Error('請先連線並確認韌體；一條連線只建立一份記錄。');
  this.session={id:'liftsync_'+wallIso.replace(/[^0-9]/g,'').slice(0,17),started_at:wallIso,started_host_ms:hostMs,originMs:null,samples:[],features:[],events:[],raw:[...this.captureRaw],commands:[],reason:'recording',countsAtStart:{...this.protocol.counts},countsAtEnd:null,calibration:null,protocol_cues:[],downloaded:false};
  this.recording=true;
 }
 command(hostMs,purpose){const row={host_monotonic_ms:hostMs,command:'S',purpose};this.commands.push(row);if(this.recording)this.session.commands.push(row);this.lastCommandMs=hostMs;}
 finish(reason,hostMs){if(!this.session)return;this.recording=false;this.session.reason=reason;this.session.ended_host_ms=hostMs;this.session.countsAtEnd={...this.protocol.counts};}
 exportFiles(){
  const s=this.session;if(!s||this.recording)throw Error('請先停止記錄。');
  const origin=s.originMs??0,fields=['time_ms','seq','device_ms','host_rx_monotonic_ms','feature_host_rx_monotonic_ms','emg_adc','baseline','difference','mav_adc','rms_adc','raw_min','raw_max','count_le10','count_ge1000'];
  const features=csv(fields,s.features.map(r=>[r.device_ms-origin,...fields.slice(1).map(k=>r[k])]));
  const samples=csv(['session_id','seq','device_ms','host_rx_monotonic_ms','emg_adc','baseline','difference'],s.samples.map(r=>[s.id,r.seq,r.device_ms,r.host_rx_monotonic_ms,r.emg_adc,r.baseline,r.difference]));
  const compatible=csv(['time_ms','emg_adc','baseline','difference'],s.samples.map(r=>[r.device_ms-origin,r.emg_adc,r.baseline,r.difference]));
  const events=csv(['session_id','event_id','device_ms','host_rx_monotonic_ms','led_state'],s.events.map(r=>[s.id,r.event_id,r.device_ms,r.host_rx_monotonic_ms,r.led_state]));
  const counts=Object.fromEntries(Object.keys(this.protocol.counts).map(k=>[k,(s.countsAtEnd??this.protocol.counts)[k]-s.countsAtStart[k]]));
  if(this.protocol.pending&&s.samples.at(-1)?.seq===this.protocol.pending.seq)counts.missing_features++;
  const metadata={session_id:s.id,source:'web_serial_usb',firmware:this.protocol.firmware,baud:115200,reason:s.reason,started_at:s.started_at,started_host_ms:s.started_host_ms,ended_host_ms:s.ended_host_ms,device_time_unit:'ms',host_time:'performance.now(); milliseconds since browser time origin; receive time, not sensor acquisition time',recording_device_origin_ms:origin,preview_device_origin_ms:this.protocol.originMs,counts,recorded_samples:s.samples.length,recorded_features:s.features.length,calibration:s.calibration,protocol_cues:s.protocol_cues,averaging:'32 consecutive ADC reads per block, followed by delay(10); not continuous raw EMG sampling',features:'MAV=mean(abs(raw-baseline)); RMS=sqrt(mean((raw-baseline)^2)); ADC counts, not microvolts or force',sync_note:'E records LED command timestamps, not independently measured optical onset. No video alignment is implied.',quality_note:'Raw <=10 / >=1000 flags are engineering warnings, not validated electrode contact or clipping detection.',force_estimation:false,imu_available:false};
  return {'emg_features.csv':features,'samples.csv':samples,'emg_compatible.csv':compatible,'events.csv':events,'commands.csv':csv(['host_monotonic_ms','command','purpose'],s.commands.map(r=>[r.host_monotonic_ms,r.command,r.purpose])),'serial_raw.jsonl':s.raw.map(r=>JSON.stringify(r)).join('\n')+'\n','metadata.json':JSON.stringify(metadata,null,2)};
 }
}
export class SerialLines{
 constructor(){this.decoder=new TextDecoder();this.buffer='';}
 push(bytes){this.buffer+=this.decoder.decode(bytes,{stream:true});const result=[];let i;while((i=this.buffer.indexOf('\n'))>=0){const line=this.buffer.slice(0,i).replace(/\r$/,'');this.buffer=this.buffer.slice(i+1);if(line)result.push(line);}if(this.buffer.length>8192)throw Error('序列資料沒有換行或格式不符。');return result;}
}
const crcTable=Uint32Array.from({length:256},(_,n)=>{for(let k=0;k<8;k++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0;});
export function zipFiles(files){
 const encoder=new TextEncoder(),local=[],central=[];let offset=0;
 for(const [name,content] of Object.entries(files)){
  const n=encoder.encode(name),data=encoder.encode(content);let crc=0xffffffff;for(const b of data)crc=crcTable[(crc^b)&255]^(crc>>>8);crc=(crc^0xffffffff)>>>0;
  const head=new Uint8Array(30+n.length),h=new DataView(head.buffer);h.setUint32(0,0x04034b50,true);h.setUint16(4,20,true);h.setUint16(6,0x800,true);h.setUint16(12,33,true);h.setUint32(14,crc,true);h.setUint32(18,data.length,true);h.setUint32(22,data.length,true);h.setUint16(26,n.length,true);head.set(n,30);local.push(head,data);
  const cd=new Uint8Array(46+n.length),c=new DataView(cd.buffer);c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);c.setUint16(6,20,true);c.setUint16(8,0x800,true);c.setUint16(14,33,true);c.setUint32(16,crc,true);c.setUint32(20,data.length,true);c.setUint32(24,data.length,true);c.setUint16(28,n.length,true);c.setUint32(42,offset,true);cd.set(n,46);central.push(cd);offset+=head.length+data.length;
 }
 const length=central.reduce((a,b)=>a+b.length,0),end=new Uint8Array(22),e=new DataView(end.buffer),count=central.length;e.setUint32(0,0x06054b50,true);e.setUint16(8,count,true);e.setUint16(10,count,true);e.setUint32(12,length,true);e.setUint32(16,offset,true);
 return new Blob([...local,...central,end],{type:'application/zip'});
}
