import test from 'node:test';import assert from 'node:assert/strict';
import {IMU_FIELDS,imuAt} from '../web/imu-panel.mjs';
import {numericCSV} from '../web/annotation-core.mjs';
import {exportSessionFiles,makeSession} from '../web/dual-core.mjs';
test('nine IMU fields use past samples only, respect sync offset and reject stale data',()=>{
 assert.equal(IMU_FIELDS.length,9);const rows=[{t:1,ax_g:2},{t:1.1,ax_g:3}];assert.equal(imuAt(rows,.9),null);assert.equal(imuAt(rows,1.05).ax_g,2);assert.equal(imuAt(rows,3.05,2).ax_g,2);assert.equal(imuAt(rows,2),null);
});
test('exported nine-field IMU CSV imports into annotation workbench without losing device time or axes',()=>{
 const s=makeSession('real');s.duration=1;s.imu=[0,.1].map(t=>({t,device_ms:100+t*1000,pitch:1,roll:2,ax_g:.1,ay_g:.2,az_g:.98,gx_dps:4,gy_dps:5,gz_dps:6,timing_basis:'first_receive_anchor_plus_device_clock_not_hardware_sync'}));
 const rows=numericCSV(exportSessionFiles(s)['imu.csv'],'imu');assert.equal(rows[1].device_ms,200);assert.equal(rows[1].gz_dps,6);assert.equal(rows[0].timing_basis,s.imu[0].timing_basis);
});
