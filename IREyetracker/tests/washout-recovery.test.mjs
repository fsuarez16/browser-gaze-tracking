import test from 'node:test';
import assert from 'node:assert/strict';
import {findLimbus,washoutBlobs} from '../limbus-detector.js';
import {WashoutRecovery,PositionKalman} from '../washout-recovery.js';
function image({washed=false,iris=true,blink=false,glintX=97,glintY=64,radius=24,sclera=165}={}){
 const width=192,height=128,data=new Uint8ClampedArray(width*height*4);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  let v=iris&&((x-96)/46)**2+((y-64)/38)**2<=1?45:sclera;
  if(((x-97)/24)**2+((y-64)/18)**2<=1)v=25;
  if(!iris)v=65;if(blink)v=65;
  if(!blink&&Math.hypot(x-glintX,y-glintY)<=(washed?radius:2))v=255;
  data.set([v,v,v,255],(y*width+x)*4);
 }
 return {width,height,data};
}
const pupil={x:97,y:64,a:24,b:18,angle:0};
const good={valid:true,centerMode:'pupil',pupil,glint:{x:97,y:64,area:13},vector:{x:0,y:0}};
const bad={valid:false,centerMode:'pupil',pupil:null,glint:null,vector:null,reason:'Pupil obscured'};
const ctx={offsetX:0,offsetY:0,cameraWidth:192,cameraHeight:128,normalizationWidth:192,enabled:true};
function warm(controller){for(let i=0;i<6;i++)controller.update(good,image(),null,{...ctx,timestamp:i*.11});}

test('pixel limbus search follows the outer iris, not the central white washout',()=>{
 for(const washed of [false,true])for(const sclera of [165,255]){
  const f=image({washed,sclera}),iris=findLimbus(f.data,f.width,f.height,{pupil});
  assert.ok(iris);assert.ok(Math.hypot(iris.x-96,iris.y-64)<4,JSON.stringify(iris));
  assert.ok(iris.a>40&&iris.b>32,JSON.stringify(iris));
 }
 const f=image({washed:true,iris:false});assert.equal(findLimbus(f.data,f.width,f.height,{pupil}),null);
});

test('large bright-blob moments require an unclipped, iris-contained pupil overlap',()=>{
 const f=image({washed:true}),iris={x:96,y:64,a:46,b:38,angle:0};
 const blobs=washoutBlobs(f.data,f.width,f.height,{iris,pupil});assert.equal(blobs.length,1);
 assert.ok(Math.hypot(blobs[0].x-97,blobs[0].y-64)<.2);assert.ok(blobs[0].overlapEstimate>.9);
 const off=image({washed:true,glintX:12,glintY:12});assert.equal(washoutBlobs(off.data,192,128,{iris,pupil}).length,0);
});

test('washout produces labeled iris/Kalman estimates, never a measured PCCR pair',()=>{
 const c=new WashoutRecovery();warm(c);
 const out=c.update(bad,image({washed:true}),null,{...ctx,timestamp:.66});
 assert.equal(out.detection.valid,false);assert.ok(out.estimate,JSON.stringify(out));
 assert.equal(out.estimate.source,'iris-offset-kalman');assert.equal(out.estimate.estimated,true);
 assert.ok(Math.hypot(out.estimate.x-97,out.estimate.y-64)<4);
 assert.ok(out.estimate.confidence<.5);assert.equal(out.estimate.glintPredicted,true);
 const later=c.update(bad,image({washed:true}),null,{...ctx,timestamp:.77});
 assert.ok(later.estimate);assert.equal(later.estimate.vector,null,'P1 prediction expires before iris-only overlay');
});

test('startup, a blink, a long washout and head movement cannot generate valid held gaze',()=>{
 const cold=new WashoutRecovery();assert.equal(cold.update(bad,image({washed:true}),null,{...ctx,timestamp:0}).estimate,null);
 const c=new WashoutRecovery();warm(c);
 assert.equal(c.update(bad,image({blink:true}),null,{...ctx,timestamp:.66}).estimate,null);
 warm(c);let result;for(let i=6;i<=11;i++)result=c.update(bad,image({washed:true}),null,{...ctx,timestamp:i*.11});
 assert.equal(result.estimate,null);
 const h=new WashoutRecovery();for(let i=0;i<6;i++)h.update(good,image(),null,{...ctx,timestamp:i*.11,headPose:{x:.5,y:.5,span:.2}});
 assert.equal(h.update(bad,image({washed:true}),null,{...ctx,timestamp:.66,headPose:{x:.55,y:.5,span:.2}}).estimate,null);
});

test('glint proxy is explicit and conditional; ordinary prediction is short-lived',()=>{
 for(const allowGlintProxy of [false,true]){
  const c=new WashoutRecovery();warm(c);
  const out=c.update(bad,image({washed:true,iris:false}),null,{...ctx,timestamp:.66,allowGlintProxy});
  assert.ok(out.estimate,JSON.stringify(out));assert.equal(out.mode,allowGlintProxy?'glint-proxy-experimental':'kalman-prediction');
  assert.equal(out.detection.valid,false);
  assert.equal(c.update(bad,image({washed:true,iris:false}),null,{...ctx,timestamp:.77,allowGlintProxy}).estimate,null);
 }
});

test('a suddenly tiny native fit under large glare is withheld, and real detection reacquires',()=>{
 const c=new WashoutRecovery();warm(c);
 const small={...good,pupil:{...pupil,a:7,b:5}};
 const out=c.update(small,image({washed:true}),null,{...ctx,timestamp:.66});
 assert.equal(out.detection.valid,false);assert.equal(out.detection.pupil,null);
 const real=c.update(good,image(),null,{...ctx,timestamp:.77});assert.equal(real.mode,'measured');assert.equal(real.estimate,null);
});

test('delayed frames use the historical pupil scale to reject glare-induced area collapse',()=>{
 for(const delay of [.11,.16,.20,.24]){
  const c=new WashoutRecovery();warm(c);
  const out=c.update({...good,pupil:{...pupil,a:7,b:5}},image({washed:true}),null,{...ctx,timestamp:.55+delay});
  assert.equal(out.detection.valid,false,`collapsed fit accepted after ${delay}s`);
  assert.equal(out.detection.pupil,null);
 }
});

test('constant-velocity Kalman prediction learns motion and propagates uncertainty',()=>{
 const k=new PositionKalman();for(let i=0;i<30;i++)k.correct(10+i/30*20,15-i/30*10,i/30,.1);
 const state=k.predict(1.05);assert.ok(Math.abs(state.x-31)<1);assert.ok(Math.abs(state.y-4.5)<1);
 assert.ok(state.variance>0);assert.equal(k.predict(2),null);
});

test('an oversized blob is not reused as P1 to force an estimated zero PCCR vector',()=>{
 const c=new WashoutRecovery(),normal={...good,glint:{x:94,y:64,area:13},vector:{x:3/192,y:0}};
 for(let i=0;i<6;i++)c.update(normal,image({glintX:94}),null,{...ctx,timestamp:i*.11});
 const out=c.update(bad,image({washed:true}),null,{...ctx,timestamp:.66});
 assert.ok(out.estimate?.vector);assert.ok(out.estimate.vector.x>.005);
 assert.equal(out.detection.glint,null);assert.equal(out.detection.vector,null);assert.equal(out.detection.valid,false);
});

test('iris/pupil offsets stay in camera coordinates when the eye crop translates',()=>{
 const c=new WashoutRecovery(),context={...ctx,cameraWidth:320};
 for(let i=0;i<6;i++)c.update(good,image(),null,{...context,timestamp:i*.11});
 const f=image({washed:true}),shifted={...f,data:new Uint8ClampedArray(f.data.length)};
 for(let y=0;y<f.height;y++)for(let x=0;x<f.width;x++){
  const source=(y*f.width+Math.min(f.width-1,x+10))*4;shifted.data.set(f.data.subarray(source,source+4),(y*f.width+x)*4);
 }
 const out=c.update(bad,shifted,null,{...context,timestamp:.66,offsetX:10});
 assert.ok(out.estimate);assert.ok(Math.hypot(out.estimate.x-87,out.estimate.y-64)<4,JSON.stringify(out));
});

test('high-variance iris/proxy observations have less Kalman weight than a measured pupil',()=>{
 const measured=new PositionKalman(),proxy=new PositionKalman();measured.seed(0,0,0);proxy.seed(0,0,0);
 const a=measured.correct(10,0,.1,1),b=proxy.correct(10,0,.1,64);
 assert.ok(a.x>b.x*5);assert.ok(b.variance>a.variance);
});
