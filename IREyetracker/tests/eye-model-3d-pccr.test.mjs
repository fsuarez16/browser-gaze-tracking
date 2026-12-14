import test from 'node:test';
import assert from 'node:assert/strict';
import {registerEye3d,eyeSample3d,targetSlope3d,fitEyeModel3d,predictEyeModel3d} from '../eye-model-3d.js';
const I=[1,0,0,0,1,0,0,0,1];
const frame=()=>({width:640,height:480,center:[320,240,0],right:[280,240,0],left:[360,240,0],span:80,rotation:[...I]});
const display={valid:true,mmPerCssPx:.277,viewportWidth:1920,viewportHeight:1080,viewDistanceCm:69};
function setup(centerMode='pupil'){
 const rig=frame(),center={x:280,y:240},reg=registerEye3d(Array.from({length:20},()=>({rig,center,centerMode})),display,{},'right',centerMode);
 const sample=(r,vector,p=center)=>eyeSample3d(reg,r,p,centerMode,{vector});
 // Independent empirical camera-direction sensor: its input is an affine
 // transform of true camera slopes, not a projection through our eye sphere.
 const zero=sample(rig,{x:0,y:0}),origin=zero.center;
 const vectorFor=t=>({x:((t.x-.5)*display.viewportWidth*display.mmPerCssPx-origin[0])/origin[2]*.4+.02,y:((t.y-.5)*display.viewportHeight*display.mmPerCssPx-origin[1])/origin[2]*.35-.01});
 const groups=[];for(const y of [.06,.5,.94])for(const x of [.06,.5,.94]){const t={x,y},s=sample(rig,vectorFor(t));groups.push({vector:s.feature,localTarget:targetSlope3d(reg,s,t)});}
 return {rig,center,reg,sample,vectorFor,model:fitEyeModel3d(groups,reg)};
}
test('default 3D uses measured PCCR and rejects missing vectors or incompatible feature models',()=>{
 const s=setup();assert.equal(s.reg.screen.config.directionModel,'pccr');
 assert.equal(eyeSample3d(s.reg,s.rig,s.center).valid,false);
 const sample=s.sample(s.rig,s.vectorFor({x:.3,y:.7}));assert.equal(sample.directionFrame,'camera');assert.equal(sample.surface,undefined);
 assert.equal(predictEyeModel3d(s.model,{...sample,directionModel:'sphere'}),null);
 assert.equal(predictEyeModel3d(s.model,{...sample,centerMode:'iris'}),null);
});
test('one camera pixel of face-center drift no longer produces hundreds of gaze pixels',()=>{
 const s=setup(),t={x:.5,y:.5},v=s.vectorFor(t),baseline=predictEyeModel3d(s.model,s.sample(s.rig,v));
 const drift={...s.rig,center:[321,240,0]},p=predictEyeModel3d(s.model,s.sample(drift,v));
 const error=Math.hypot((p.x-baseline.x)*1920,(p.y-baseline.y)*1080);
 assert.ok(error<5,`Mesh drift produced ${error}px`);assert.ok(error>.1,'3D origin translation should remain observable');
});
test('common pupil/glint image translation leaves ocular feature and ray direction unchanged',()=>{
 const s=setup(),v=s.vectorFor({x:.3,y:.7}),a=s.sample(s.rig,v),b=s.sample({...s.rig,center:[322,241,0]},v,{x:282,y:241});
 assert.deepEqual(a.feature,b.feature);
 const pa=predictEyeModel3d(s.model,a),pb=predictEyeModel3d(s.model,b);assert.deepEqual(pa.ray.direction,pb.ray.direction);assert.notDeepEqual(pa.ray.originMm,pb.ray.originMm);
});
test('camera-relative eye direction is not rotated twice by head pose',()=>{
 const s=setup(),v=s.vectorFor({x:.7,y:.3}),theta=10*Math.PI/180,r={...s.rig,rotation:[Math.cos(theta),0,Math.sin(theta),0,1,0,-Math.sin(theta),0,Math.cos(theta)]};
 const a=predictEyeModel3d(s.model,s.sample(s.rig,v)),b=predictEyeModel3d(s.model,s.sample(r,v));assert.deepEqual(a.ray.direction,b.ray.direction);
});
test('measured pupil or experimental iris movement relative to P1 reaches unseen targets',()=>{
 for(const mode of ['pupil','iris']){const s=setup(mode);for(const t of [{x:.2,y:.3},{x:.8,y:.7},{x:.5,y:.65}]){const p=predictEyeModel3d(s.model,s.sample(s.rig,s.vectorFor(t)));assert.ok(Math.hypot((p.x-t.x)*1920,(p.y-t.y)*1080)<1);}}
});
test('3D registration preserves pixel-iris provenance and rejects a different calibrated source',()=>{
 const s=setup('iris'),centerSource='pixel-iris-active-edge',samples=Array.from({length:20},()=>({rig:s.rig,center:s.center,centerMode:'iris',centerSource}));
 const reg=registerEye3d(samples,display,{},'right','iris');assert.equal(reg.centerSource,centerSource);
 const sample=eyeSample3d(reg,s.rig,s.center,'iris',{vector:s.vectorFor({x:.5,y:.5}),centerSource});assert.equal(sample.valid,true,sample.reason);
 assert.equal(eyeSample3d(reg,s.rig,s.center,'iris',{vector:sample.feature,centerSource:'mediapipe-iris-landmarks'}).valid,false);
 const model={...s.model,registration:reg};assert.ok(predictEyeModel3d(model,sample));
 assert.equal(predictEyeModel3d(model,{...sample,centerSource:'mediapipe-iris-landmarks'}),null);
 assert.throws(()=>registerEye3d([...samples.slice(0,19),{...samples[19],centerSource:'mediapipe-iris-landmarks'}],display,{},'right','iris'),/source changed/);
});
test('image-right translation moves a fixed camera-relative gaze ray toward screen-left',()=>{
 const s=setup(),v=s.vectorFor({x:.5,y:.5}),a=predictEyeModel3d(s.model,s.sample(s.rig,v));
 const shiftMm=10,imageShift=shiftMm*s.reg.focalPx/s.reg.screen.distanceMm;
 const shifted={...s.rig,center:[320+imageShift,240,0]},b=predictEyeModel3d(s.model,s.sample(shifted,v));
 assert.ok(Math.abs((b.x-a.x)*s.reg.screen.widthMm+shiftMm)<1e-8);
 assert.ok(Math.abs(b.screenEyeOriginMm.x-a.screenEyeOriginMm.x+shiftMm)<1e-8);
 assert.equal(b.screenEyeOriginMm.y,a.screenEyeOriginMm.y);
});

test('paired calibration evaluates shared held-out frames and counts model-specific coverage',async()=>{
 const {reviewCalibration}=await import('../calibration-review.js');
 const s=setup(),groups=[];
 for(const y of [.06,.5,.94])for(const x of [.06,.5,.94]){
  const target={x,y},v=s.vectorFor(target),eye=s.sample(s.rig,v);
  const trace=[{vector2d:v,rawVector:v,eye3d:eye},{vector2d:v,rawVector:v,eye3d:null}];
  groups.push({target,vector2d:v,vector:eye.feature,localTarget:targetSlope3d(s.reg,eye,target),trace});
 }
 const review=reviewCalibration(groups,s.reg,display);
 assert.ok(review.scores.two<.01&&review.scores.three<.01);
 assert.ok(review.rows.every(r=>r.paired===1&&r.coverage.two===2&&r.coverage.three===1));
 groups[0].trace[0].vector2d={x:.25,y:-.22};
 const biased=reviewCalibration(groups,s.reg,display);
 assert.equal(biased.selected,'three');assert.ok(biased.rows[0].two>1);
 assert.equal(biased.rows[1].two,review.rows[1].two);
});
