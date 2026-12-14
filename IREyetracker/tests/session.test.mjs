import test from 'node:test';
import assert from 'node:assert/strict';
import {poseSignature,poseChangeReason,poseCompatible,eyeGeometrySignature,eyeGeometryChangeReason,calibrationReflectionBounds,snapshotSession,staleRecord,reacquire} from '../session.js';

test('face pose permits gaze-related P1 motion and subtle common translation',()=>{
 const region={x:.2,y:.2,w:.5,h:.5,headPose:{x:.45,y:.45,span:.4}};
 const d={width:100,height:60,glint:{x:50,y:30},pupil:{a:10}},ref=poseSignature(region,d);
 assert.equal(poseChangeReason(ref,{...ref,gx:ref.gx+.07,gy:ref.gy-.05}),null);
 assert.equal(poseChangeReason(ref,{...ref,gx:ref.gx+.02,eyeAnchorX:ref.eyeAnchorX+.02}),null);
 assert.match(poseChangeReason(ref,{...ref,eyeAnchorX:ref.eyeAnchorX+.06}),/corners moved/);
});

test('manual P1 guard learns calibration gaze range without updating it during validation',()=>{
 const geometry=[{gx:.38,gy:.4},{gx:.5,gy:.5},{gx:.45,gy:.45}],bounds=calibrationReflectionBounds(geometry);
 assert.deepEqual(bounds,{gxMin:.38,gxMax:.5,gyMin:.4,gyMax:.5});
 const ref={x:.2,y:.2,w:.5,h:.5,gx:.44,gy:.45,...bounds};
 assert.equal(poseCompatible(ref,{...ref,gx:.52,gy:.51}),true);
 assert.equal(poseCompatible(ref,{...ref,gx:.34,gy:.38}),true);
 assert.equal(poseCompatible(ref,{...ref,gx:.6}),false);
 assert.deepEqual(calibrationReflectionBounds([{gx:NaN,gy:.4}]),{});
 assert.deepEqual(bounds,{gxMin:.38,gxMax:.5,gyMin:.4,gyMax:.5});
});

test('estimated frames must respect calibration eye geometry without fabricating P1',()=>{
 const region={x:.2,y:.2,w:.5,h:.5,headPose:{x:.45,y:.45,span:.4}},ref=eyeGeometrySignature(region);
 assert.equal(eyeGeometryChangeReason(ref,eyeGeometrySignature({...region,headPose:{...region.headPose,x:.494}})),null);
 assert.match(eyeGeometryChangeReason(ref,eyeGeometrySignature({...region,headPose:{...region.headPose,x:.504}})),/corners moved/);
 assert.match(eyeGeometryChangeReason(ref,eyeGeometrySignature({...region,headPose:null})),/pose unavailable/);
 const manual={x:.2,y:.2,w:.5,h:.5};
 assert.match(eyeGeometryChangeReason(eyeGeometrySignature(manual),eyeGeometrySignature({...manual,w:.65})),/crop changed/);
});
test('manual fixed ROI rejects P1 translation but permits gaze-dependent pupil size',()=>{const roi={x:.2,y:.2,w:.5,h:.5},d={width:100,height:60,glint:{x:50,y:30},pupil:{a:10}};const ref=poseSignature(roi,d);assert.equal(poseCompatible(ref,poseSignature(roi,d)),true);assert.equal(poseCompatible(ref,poseSignature(roi,{...d,glint:{x:70,y:30}})),false);assert.equal(poseCompatible(ref,poseSignature(roi,{...d,pupil:{a:15}})),true)});
test('recording retains independent calibration and validation provenance',()=>{const data={model:{x:[1,2]},validation:{meanPx:12},calibration:{camera:{width:1280}},settings:{dark:65}};const saved=snapshotSession(data);data.model.x[0]=9;data.validation=null;data.settings.dark=100;assert.equal(saved.model.x[0],1);assert.equal(saved.validation.meanPx,12);assert.equal(saved.settings.dark,65)});
test('camera gap exports explicit invalid row without fabricated gaze',()=>{const row=staleRecord(750);assert.equal(row.valid,false);assert.equal(row.timestampMs,750);assert.equal(row.x,null);assert.match(row.reason,/Stale/)});
test('recovery requires five stable measurements after sustained loss',()=>{let history;for(let i=0;i<4;i++){history=reacquire(history,{x:.1,y:.1});assert.equal(history.ready,false)}history=reacquire(history,{x:.1,y:.1});assert.equal(history.ready,true);for(let i=0;i<3;i++)history=reacquire(history,null);assert.equal(history.ready,false);history=reacquire(history,{x:.1,y:.1});assert.equal(history.streak,1);history=reacquire(history,{x:.3,y:.1});assert.equal(history.streak,1)});
test('an already acquired visible pair stays ready across a saccade',()=>{let history;for(let i=0;i<5;i++)history=reacquire(history,{x:0,y:0});assert.equal(reacquire(history,{x:.3,y:0}).ready,true)});

test('occasional rejected frames do not starve initial acquisition',()=>{
 let h;for(const valid of [true,true,false,true,true,false,true])h=reacquire(h,valid?{x:.1,y:.1}:null);
 assert.equal(h.ready,true);assert.equal(h.streak,5);
 let alternating;for(let i=0;i<30;i++)alternating=reacquire(alternating,i%2?null:{x:.1,y:.1});
 assert.equal(alternating.ready,false);
});

test('brief dropout never outputs gaze and resumes only with a fresh stable pair',()=>{
 let h;for(let i=0;i<5;i++)h=reacquire(h,{x:.1,y:.1},{now:i*50});
 h=reacquire(h,null,{now:250,reason:'No compact corneal reflection'});assert.equal(h.ready,false);
 assert.equal(h.lastFailure,'No compact corneal reflection');
 assert.equal(reacquire(h,{x:.1,y:.1},{now:300}).ready,true);
 const jumped=reacquire(h,{x:.3,y:.1},{now:300});assert.equal(jumped.ready,false);assert.equal(jumped.streak,1);
 const stale=reacquire(h,{x:.1,y:.1},{now:1100});assert.equal(stale.ready,false);assert.equal(stale.streak,1);
});
test('partial reconstructed radius does not impersonate a pose change',()=>{
 const reference={x:.2,y:.2,w:.5,h:.5,gx:.45,gy:.45,radius:.05,partial:false};
 assert.equal(poseCompatible(reference,{...reference,partial:true,radius:.09}),true);
 assert.equal(poseCompatible({...reference,partial:true},{...reference,radius:.09}),true);
 assert.equal(poseCompatible(reference,{...reference,partial:true,gx:.55}),false);
 assert.equal(poseCompatible(reference,{...reference,partial:true,w:.7}),false);
});

test('eye corners anchor pose independently of pupil shape and eyelid crop changes',()=>{
 const roi={x:.2,y:.2,w:.5,h:.5,headPose:{x:.45,y:.45,span:.4}};
 const d={width:100,height:60,glint:{x:50,y:30},pupil:{a:10}};
 const ref=poseSignature(roi,d);
 // Different crop and elliptical pupil, same eye corners and absolute P1.
 const changed={x:.18,y:.3,w:.6,h:.3,headPose:roi.headPose};
 const glint={x:(ref.gx-changed.x)/changed.w*100,y:(ref.gy-changed.y)/changed.h*60};
 assert.equal(poseCompatible(ref,poseSignature(changed,{...d,glint,pupil:{a:5}})),true);
 assert.equal(poseCompatible(ref,poseSignature(roi,{...d,pupil:{a:18}})),true);
});

test('real eye-corner translation and scale changes remain rejected',()=>{
 const roi={x:.2,y:.2,w:.5,h:.5,headPose:{x:.45,y:.45,span:.4}};
 const d={width:100,height:60,glint:{x:50,y:30},pupil:{a:10}},ref=poseSignature(roi,d);
 assert.equal(poseCompatible(ref,poseSignature({...roi,headPose:{...roi.headPose,x:.52}},d)),false);
 assert.equal(poseCompatible(ref,poseSignature({...roi,headPose:{...roi.headPose,span:.5}},d)),false);
 assert.equal(poseCompatible(ref,{...ref,eyeSpan:null}),false);
 assert.equal(poseCompatible(ref,{...ref,gx:NaN}),false);
});
