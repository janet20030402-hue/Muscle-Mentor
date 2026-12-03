import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {NanoProtocol,NanoRecorder,SerialLines,zipFiles} from '../web/serial.mjs';
import {numericCSV} from '../web/annotation-core.mjs';
const parseCSV=text=>({rows:numericCSV(text,'emg')});
const ready=p=>p.consume('R,emg_mav_rms_v0.1,317',0);
const d=(seq,ms)=>`D,${seq},${ms},320,317,3`;
const f=(seq,ms)=>`F,${seq},${ms},4.000,5.000,310,330,0,0`;
test('USB byte chunks preserve paired records split across reads',()=>{
 const lines=new SerialLines(),enc=new TextEncoder();assert.deepEqual(lines.push(enc.encode('R,emg_mav_')),[]);
 assert.deepEqual(lines.push(enc.encode('rms_v0.1,317\r\nD,0,5000,320,317,3\nF,0,5000,4.000,5.')),[ 'R,emg_mav_rms_v0.1,317','D,0,5000,320,317,3']);
 assert.deepEqual(lines.push(enc.encode('000,310,330,0,0\n')),[f(0,5000)]);
});
test('firmware verification rejects old version and does not accept D/F before R',()=>{
 const p=new NanoProtocol();assert.equal(p.consume(d(0,5000),0).kind,'waiting');assert.equal(p.ready,false);
 assert.throws(()=>p.consume('R,emg_sync_v0.1,317',1),/版本不符/);
});
test('new protocol validates pairing, feature bounds, sequence gaps and clock resets',()=>{
 const p=new NanoProtocol();ready(p);assert.equal(p.consume(d(0,5000),10).kind,'sample');
 const result=p.consume(f(0,5000),11);assert.equal(result.kind,'feature');assert.equal(result.row.rms_adc,5);assert.equal(result.row.device_ms,5000);
 p.consume(d(2,5030),30);assert.equal(p.counts.sequence_gaps,1);
 assert.equal(p.consume(f(3,5030),31).kind,'invalid');
 p.consume(d(3,5045),45);assert.equal(p.counts.missing_features,1);
 assert.equal(p.consume('F,3,5045,9,5,310,330,0,0',46).kind,'invalid');
 assert.throws(()=>p.consume(d(0,10),47),/重置/);
 assert.equal(p.counts.reset_errors,1);
});
test('device restart cannot bridge a second clock into the same session',()=>{
 const p=new NanoProtocol();ready(p);p.consume(d(0,5000),1);assert.throws(()=>ready(p),/重新啟動/);
});
test('recording starts only on explicit start and keeps all D plus only matched F',()=>{
 const r=new NanoRecorder();ready(r);r.consume(d(0,5000),10);r.consume(f(0,5000),11);assert.equal(r.session,null);
 r.start(20,'2026-11-22T10:00:00.000Z');r.command(21,'recording_start');
 r.consume(d(1,5015),25);r.consume(f(1,5015),26);r.consume('E,0,5016,1',27);
 r.consume(d(2,5030),30);r.consume(f(2,5030),31);
 r.finish('normal_end',40);const files=r.exportFiles(),parsed=parseCSV(files['emg_features.csv']);
 assert.equal(parsed.rows.length,2);assert.equal(parsed.rows[0].t,0);assert.equal(parsed.rows[1].t,.015);assert.equal(parsed.rows[0].rms_adc,5);
 const meta=JSON.parse(files['metadata.json']);assert.equal(meta.recorded_samples,2);assert.equal(meta.recorded_features,2);assert.equal(meta.counts.samples,2);assert.equal(meta.counts.features,2);assert.equal(meta.force_estimation,false);assert.equal(meta.imu_available,false);
 assert.equal(files['events.csv'].split('\r\n').filter(Boolean).length,2);
});
test('dropped F is preserved as a D sample and reported rather than invented',()=>{
 const r=new NanoRecorder();ready(r);r.start(0,'2026-11-22T10:00:00.000Z');r.consume(d(0,5000),10);r.consume(d(1,5015),11);r.consume(f(1,5015),12);r.finish('interrupted',20);
 const m=JSON.parse(r.exportFiles()['metadata.json']);assert.equal(m.recorded_samples,2);assert.equal(m.recorded_features,1);assert.equal(m.counts.missing_features,1);
});
test('download ZIP is readable by an independent ZIP implementation with valid CRC',async()=>{
 const blob=zipFiles({'emg_features.csv':'time_ms,emg_adc\r\n0,317\r\n','metadata.json':'{"note":"測試"}'});
 const result=spawnSync('python3',['-c','import io,sys,zipfile,json; z=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())); assert z.testzip() is None; assert json.loads(z.read("metadata.json"))["note"]=="測試"; assert len(z.namelist())==2; print("ZIP CRC and UTF-8: OK")'],{input:Buffer.from(await blob.arrayBuffer()),encoding:'utf8'});
 assert.equal(result.status,0,result.stderr);assert.match(result.stdout,/OK/);
});
