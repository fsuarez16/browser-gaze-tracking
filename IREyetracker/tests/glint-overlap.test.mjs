import test from 'node:test';
import assert from 'node:assert/strict';
import {detectEye} from '../pupil-detector.js';
import {suggestThresholds} from '../thresholds.js';
import {occludedEye} from './fixtures/occluded-eye.js';

function eye({gx=60,gy=35,core=1.5,halo=2,rectangle=false,second=false}={}){
 const f=occludedEye({top:27,bottom:44,glint:false,rectangle});
 for(let y=0;y<f.height;y++)for(let x=0;x<f.width;x++){
  const r=Math.hypot(x-gx,y-gy);let v=r<=core?255:r<core+halo?100:null;
  if(second&&Math.hypot(x-78,y-35)<=1.5)v=255;
  if(v!==null){const p=(y*f.width+x)*4;f.rgba[p]=f.rgba[p+1]=f.rgba[p+2]=v}
 }
 return f;
}
const detect=(f,options={})=>detectEye(f.rgba,f.width,f.height,{mask:f.mask,...options});

test('P1 inside the pupil does not turn its halo into an inner pupil boundary',()=>{
 for(const gx of [56,60,64])for(const core of [1.5,2,3]){
  const f=eye({gx,core}),d=detect(f);
  assert.equal(d.valid,true,`${gx}/${core}: ${d.reason}`);
  assert.ok(Math.hypot(d.pupil.x-60,d.pupil.y-35)<.5);
  assert.ok(Math.hypot(d.glint.x-gx,d.glint.y-35)<.1);
  assert.ok(Math.abs(d.vector.x-(60-gx)/120)<.005);
 }
});

test('P1 crossing the pupil rim keeps an accurate pupil and glint center',()=>{
 for(const gx of [52,56,60,64,68]){
  const d=detect(eye({gx}));assert.equal(d.valid,true,`${gx}: ${d.reason}`);
  assert.ok(Math.hypot(d.pupil.x-60,d.pupil.y-35)<.5);assert.ok(Math.abs(d.glint.x-gx)<.1);
 }
});

test('automatic threshold tuning and a larger resolved core agree on an overlapping P1',()=>{
 const f=eye({gx:60,core:3}),t=suggestThresholds(f.rgba,f.width,f.height,{mask:f.mask});
 assert.equal(t.glintReady,true,t.reason);
 const d=detect(f,{dark:t.dark,bright:t.bright});assert.equal(d.valid,true,d.reason);
 assert.ok(Math.hypot(d.pupil.x-60,d.pupil.y-35)<.5);
});

test('overlap handling never invents a pupil or selects competing P1 sources',()=>{
 assert.equal(detect(eye({rectangle:true})).valid,false);
 assert.equal(detect(eye({second:true})).valid,false);
 assert.equal(detect(occludedEye({top:27,bottom:44,glint:false})).valid,false);
 assert.equal(detect(eye({gy:27})).valid,false);
});

test('unresolved large bloom is rejected instead of producing a shifted measurement',()=>{
 const d=detect(eye({gx:52,core:7,halo:4}));assert.equal(d.valid,false);
});
