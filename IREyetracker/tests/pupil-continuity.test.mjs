import test from 'node:test';
import assert from 'node:assert/strict';
import {detectEye} from '../pupil-detector.js';
import {occludedEye} from './fixtures/occluded-eye.js';
const detect=(f,previous=null)=>detectEye(f.rgba,f.width,f.height,{mask:f.mask,previous});

test('a previous pupil selects current edges without replaying or delaying gaze movement',()=>{
 let previous=null;
 for(const x of [45,60,78,60,45]){
  const d=detect(occludedEye({x,top:27,bottom:44,noise:2}),previous);
  assert.equal(d.valid,true,d.reason);assert.ok(Math.hypot(d.pupil.x-x,d.pupil.y-35)<1.5);
  previous={pupil:d.pupil};
 }
});

test('pupil continuity cannot invent a pupil after disappearance or replace P1',()=>{
 const d=detect(occludedEye({top:27,bottom:44}));assert.ok(d.pupil);
 const previous={pupil:d.pupil};
 assert.equal(detect(occludedEye({pupil:false,iris:false}),previous).valid,false);
 assert.equal(detect(occludedEye({rectangle:true}),previous).valid,false);
 const missingGlint=detect(occludedEye({top:27,bottom:44,glint:false}),previous);
 assert.equal(missingGlint.valid,false);assert.ok(missingGlint.pupil);assert.equal(missingGlint.glint,null);
});

test('unsupported boundary diagnostics identify the failed stage',()=>{
 const d=detect(occludedEye({x:83,a:3,b:11,angle:0,top:29,bottom:41}));
 assert.equal(d.valid,false);assert.ok(d.work.rejections.boundary+d.work.rejections.center+d.work.rejections.contrast>0);
 assert.match(d.reason,/visible edges|pupil center|pupil–iris contrast/);
});
