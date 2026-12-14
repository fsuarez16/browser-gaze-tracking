import test from 'node:test';
import assert from 'node:assert/strict';
import {selectTrackingCenter,detectIrisFrame} from '../center-mode.js';
import {occludedEye} from './fixtures/occluded-eye.js';
const iris={x:60,y:35,a:18,b:12,angle:0};
const glint={x:63,y:34,area:9};
const measured={valid:false,reason:'No resolved dark pupil',glint,glintReason:'One compact P1 candidate',glintCandidates:[glint]};

test('pupil mode preserves the measured pupil signal and does not substitute an iris',()=>{
 const d={valid:true,pupil:{x:59,y:36},vector:{x:-.04,y:.02},glint,confidence:.8};
 const selected=selectTrackingCenter(d,'pupil',iris,100);
 assert.equal(selected.vector,d.vector);assert.equal(selected.valid,true);assert.equal(selected.confidence,.8);assert.deepEqual(selected.trackingCenter,{x:59,y:36});
 assert.equal(selectTrackingCenter({valid:false},'pupil',iris,100).valid,false);
});

test('iris mode uses current iris minus measured P1 despite a pupil-only failure',()=>{
 const d=selectTrackingCenter(measured,'iris',iris,100,{width:120,height:70});
 assert.equal(d.valid,true);assert.deepEqual(d.vector,{x:-.03,y:.01});assert.equal(d.confidence,null);
 assert.equal(d.centerSource,'mediapipe-iris-landmarks');assert.match(d.centerNotice,/infrared/);
 assert.notEqual(d.iris,iris);
});

test('iris never reuses absent, ambiguous, or unsupported reflections',()=>{
 for(const d of [{...measured,glint:null},{...measured,glintValid:false},{...measured,glintReason:'Ambiguous corneal reflections'},{...measured,glintCandidates:[glint,{x:70,y:34,area:9}]}]){
  assert.equal(selectTrackingCenter(d,'iris',iris,100).valid,false);
 }
 assert.equal(selectTrackingCenter({...measured,glintCandidates:[glint,{x:70,y:34,area:9}],glintTracked:true,glintReason:'Tracking confirmed P1 among additional highlights'},'iris',iris,100).valid,true);
});

test('manual, degenerate and out-of-crop iris inputs cannot produce vectors',()=>{
 for(const guide of [null,{...iris,b:0},{...iris,x:NaN},{...iris,x:121},{...iris,a:200}]){
  const d=selectTrackingCenter(measured,'iris',guide,100,{width:120,height:70});assert.equal(d.valid,false);assert.equal(d.vector,null);
 }
 assert.equal(selectTrackingCenter(measured,'iris',iris,0).valid,false);
 assert.equal(selectTrackingCenter(measured,'unexpected',iris,100).valid,false);
});

test('iris frame path independently measures a real P1 without a pupil fit',()=>{
 const f=occludedEye({top:20,bottom:50,pupil:false,iris:false});
 const d=detectIrisFrame(f.rgba,f.width,f.height,{mask:f.mask,irisGuide:iris});
 assert.equal(d.valid,true,d.reason);assert.equal(d.work.fits,0);assert.equal(d.pupil,null);assert.ok(d.glint);
 assert.ok(Math.abs(d.vector.x-(iris.x-d.glint.x)/f.width)<1e-12);
});

test('iris frame path respects glint refinement settings and missing current features',()=>{
 const f=occludedEye({top:20,bottom:50});
 assert.equal(detectIrisFrame(f.rgba,f.width,f.height,{mask:f.mask,irisGuide:iris,p1RoiRadius:1}).valid,false);
 assert.equal(detectIrisFrame(f.rgba,f.width,f.height,{mask:f.mask,irisGuide:null}).valid,false);
 const missing=occludedEye({top:20,bottom:50,glint:false});
 assert.equal(detectIrisFrame(missing.rgba,missing.width,missing.height,{mask:missing.mask,irisGuide:iris}).valid,false);
 assert.equal(detectIrisFrame(f.rgba,0,0,{irisGuide:iris}).valid,false);
});
