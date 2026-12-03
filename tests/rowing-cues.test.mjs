import test from 'node:test';import assert from 'node:assert/strict';import {ROW_PLAN,rowingPhase,RowingCues} from '../web/rowing-cues.mjs';
test('ten seconds still before and after five 7/3 reps, finishing at 70',()=>{
 assert.deepEqual(ROW_PLAN.filter(c=>c.phase==='action').map(c=>c.t),[10,20,30,40,50]);assert.deepEqual(ROW_PLAN.filter(c=>c.phase==='rest').map(c=>c.t),[17,27,37,47,57]);assert.equal(ROW_PLAN[0].phase,'initial_still');assert.equal(ROW_PLAN.at(-2).t,60);assert.equal(ROW_PLAN.at(-1).t,70);
 for(const [t,phase,remaining] of [[0,'initial_still',10],[9.9,'initial_still',1],[10,'action',7],[17,'rest',3],[20,'action',7],[57,'rest',3],[60,'final_still',10],[69.9,'final_still',1],[70,'complete',0]]){assert.equal(rowingPhase(t).phase,phase);assert.equal(rowingPhase(t).remaining,remaining);}
});
test('manual stop cancels pending sounds; automatic completion can let final tones finish',()=>{const c=new RowingCues();let stopped=0;c.nodes=[{stop:()=>stopped++}];c.stop();assert.equal(stopped,1);c.nodes=[{stop:()=>stopped++}];c.stop(true);assert.equal(stopped,1);assert.equal(c.active,false);});
test('LED sync writes S once and exports measured E edges rather than cue times',async()=>{
 const {DualUSB}=await import('../web/dual-transport.mjs');const {makeSession,exportSessionFiles}=await import('../web/dual-core.mjs');const u=new DualUSB();let sent='',released=false;u.channels.emg.port={writable:{getWriter:()=>({write:async b=>{sent+=new TextDecoder().decode(b);},releaseLock:()=>{released=true;}})}};await u.flashLED();assert.equal(sent,'S');assert.equal(released,true);
 const s=makeSession('real');s.events=[{source:'emg',kind:'led_command_requested',t:0},{source:'emg',kind:'event',row:{event_id:0,device_ms:1234,led_state:1}}];assert.match(exportSessionFiles(s)['events.csv'],/0,1234,1/);
});
test('explicit H query response recovers a missed R without requiring a board reset',async()=>{
 const {NanoProtocol}=await import('../web/serial.mjs');const p=new NanoProtocol();assert.equal(p.consume('F,479,11591,2.375,2.424,318,319,0,0',0).kind,'waiting');assert.equal(p.consume('H,emg_mav_rms_v0.1,322',1).kind,'ready');assert.equal(p.consume('H,emg_mav_rms_v0.1,322',2).kind,'handshake_info');assert.equal(p.ready,true);
});
