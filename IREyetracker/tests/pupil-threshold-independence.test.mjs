import test from 'node:test';
import assert from 'node:assert/strict';
import {detectEye} from '../pupil-detector.js';
import {occludedEye} from './fixtures/occluded-eye.js';

test('dim P1 cutoff does not truncate the pupil search or erase its iris-facing boundary',()=>{
 const f=occludedEye({top:27,bottom:44});
 for(let i=0;i<f.rgba.length;i+=4){
  const v=f.rgba[i]===15?50:f.rgba[i]===50?95:f.rgba[i]===255?110:f.rgba[i];
  f.rgba[i]=f.rgba[i+1]=f.rgba[i+2]=v;
 }
 const d=detectEye(f.rgba,f.width,f.height,{dark:75,bright:75,mask:f.mask});
 assert.equal(d.valid,true,d.reason);assert.ok(Math.hypot(d.pupil.x-60,d.pupil.y-35)<1.5);
 const noGlint=detectEye(f.rgba,f.width,f.height,{dark:75,bright:225,mask:f.mask});
 assert.equal(noGlint.valid,false);assert.ok(noGlint.pupil);
 assert.ok(Math.hypot(d.pupil.x-noGlint.pupil.x,d.pupil.y-noGlint.pupil.y)<.5);
});
