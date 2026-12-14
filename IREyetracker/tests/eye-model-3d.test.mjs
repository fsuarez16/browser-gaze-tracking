import test from 'node:test';
import assert from 'node:assert/strict';
import {displayGeometry} from '../validation-metrics.js';
import {EyeLocalDirectionFilter,buildHeadRig,validRotation,registerEye3d,eyePose3d,eyeSample3d,targetSlope3d,fitEyeModel3d,predictEyeModel3d,intersectEyeSphere} from '../eye-model-3d.js';
const I=[1,0,0,0,1,0,0,0,1];
const rig=()=>({width:640,height:480,center:[320,240,0],right:[280,240,0],left:[360,240,0],span:80,rotation:[...I]});
const display=()=>displayGeometry({screenInches:24,viewDistanceCm:60,screenWidth:1920,screenHeight:1080,viewportWidth:1200,viewportHeight:800,dpr:1});
const registered=(config={})=>registerEye3d(Array.from({length:20},()=>({rig:rig(),pupil:{x:280,y:240}})),display(),{directionModel:'sphere',...config},'right');
const mul=(m,v)=>[0,1,2].map(i=>m[i*3]*v[0]+m[i*3+1]*v[1]+m[i*3+2]*v[2]);
function pupilForTarget(reg,frame,target){
 const p=eyePose3d(reg,frame);assert.equal(p.valid,true,p.reason);
 const g=reg.screen,hit=[g.config.cameraOffsetXmm-(target.x-.5)*g.widthMm,(target.y-.5)*g.heightMm-g.config.cameraOffsetYmm,0],delta=hit.map((v,i)=>v-p.center[i]),n=Math.hypot(...delta);
 const surface=p.center.map((v,i)=>v+g.config.radiusMm*delta[i]/n);
 return {x:frame.width/2+reg.focalPx*surface[0]/surface[2],y:frame.height/2+reg.focalPx*surface[1]/surface[2]};
}
function calibration(reg){
 const groups=[];
 for(const y of [.06,.5,.94])for(const x of [.06,.5,.94]){
  const target={x,y},sample=eyeSample3d(reg,rig(),pupilForTarget(reg,rig(),target));assert.equal(sample.valid,true,sample.reason);
  groups.push({vector:sample.feature,target,localTarget:targetSlope3d(reg,sample,target)});
 }
 return fitEyeModel3d(groups,reg);
}
function movedRig(reg,{yaw=0,x=0,y=0,z=0}={}){
 const theta=yaw*Math.PI/180,rotation=[Math.cos(theta),0,Math.sin(theta),0,1,0,-Math.sin(theta),0,Math.cos(theta)],depth=reg.screen.distanceMm+z;
 return {...rig(),center:[320+x*reg.focalPx/depth,240+y*reg.focalPx/depth,0],span:80*reg.screen.distanceMm/depth,rotation};
}

test('3D face rig has deterministic camera axes and rejects missing/mirrored geometry',()=>{
 const lm=[];for(const [id,x,y] of [[33,270,240],[133,290,240],[362,350,240],[263,370,240],[10,320,130],[152,320,370]])lm[id]={x:x/640,y:y/480,z:0};
 const frame=buildHeadRig(lm,640,480);assert.ok(frame);assert.deepEqual(frame.rotation,I);assert.equal(frame.span,80);
 assert.equal(buildHeadRig([],640,480),null);lm[152].z=NaN;assert.equal(buildHeadRig(lm,640,480),null);
 assert.equal(validRotation([1,0,0,0,1,0,0,0,-1]),false);
});
test('registration infers camera geometry from the explicit distance/IPD and supports measured FOV',()=>{
 const r=registered();assert.ok(Math.abs(r.focalPx-80*600/63)<1e-9);assert.equal(r.frames,20);
 const fixed=registered({horizontalFovDeg:50});assert.ok(Math.abs(fixed.inferredFovDeg-50)<1e-9);
 const sample=eyeSample3d(r,rig(),{x:280,y:240});assert.equal(sample.valid,true);assert.ok(Math.hypot(sample.feature.x,sample.feature.y)<1e-9);
 assert.throws(()=>registered({ipdMm:10}),/Invalid 3D/);
 assert.throws(()=>registerEye3d([],display()),/12 supported/);
 const unstable=Array.from({length:20},(_,i)=>({rig:rig(),pupil:{x:280+i,y:240}}));assert.throws(()=>registerEye3d(unstable,display()),/moved/);
});
test('personal angular calibration and forward screen intersection recover unseen targets',()=>{
 const reg=registered({cameraOffsetXmm:20,cameraOffsetYmm:-80}),model=calibration(reg);
 for(const target of [{x:.2,y:.3},{x:.8,y:.7},{x:.5,y:.5}]){
  const sample=eyeSample3d(reg,rig(),pupilForTarget(reg,rig(),target)),p=predictEyeModel3d(model,sample);
  assert.ok(Math.hypot(p.x-target.x,p.y-target.y)<.001,JSON.stringify(p));assert.ok(p.ray.direction[2]<0);assert.ok(Math.abs(p.ray.hitMm[2])<1e-8);
 }
});
test('head-local rays account for rotation, translation and depth without clipping predictions',()=>{
 const reg=registered(),model=calibration(reg),frame=movedRig(reg,{yaw:12,x:25,y:12,z:35});
 for(const target of [{x:.2,y:.25},{x:.8,y:.75},{x:1.1,y:.5}]){
  const sample=eyeSample3d(reg,frame,pupilForTarget(reg,frame,target));assert.equal(sample.valid,true,sample.reason);
  const p=predictEyeModel3d(model,sample);assert.ok(Math.hypot(p.x-target.x,p.y-target.y)<.001,JSON.stringify(p));
 }
 const copy=JSON.parse(JSON.stringify(model)),sample=eyeSample3d(copy.registration,frame,pupilForTarget(reg,frame,{x:.4,y:.6}));
 assert.ok(Math.hypot(predictEyeModel3d(copy,sample).x-.4,predictEyeModel3d(copy,sample).y-.6)<.001);
});
test('unobservable eye rays and unsupported head motion never become valid 3D gaze',()=>{
 const reg=registered();assert.equal(eyeSample3d(reg,rig(),{x:0,y:0}).valid,false);
 assert.equal(eyeSample3d(reg,null,{x:280,y:240}).valid,false);
 assert.equal(eyeSample3d(reg,rig(),null).valid,false);
 assert.equal(eyePose3d(reg,movedRig(reg,{yaw:40})).valid,false);
 assert.equal(eyePose3d(reg,movedRig(reg,{x:200})).valid,false);
 assert.equal(eyePose3d(reg,movedRig(reg,{z:250})).valid,false);
 assert.equal(eyePose3d(reg,{...rig(),width:800}).valid,false);
 assert.equal(intersectEyeSphere([0,0,-1],[0,0,600],12),null);
 assert.equal(intersectEyeSphere([0,0,0],[0,0,600],12),null);
});

test('head-local smoothing reduces direction jitter and resets on gaps, saccades or invalid samples',()=>{
 const filter=new EyeLocalDirectionFilter(),raw=[],smoothed=[];
 for(let i=0;i<80;i++){
  const feature={x:.03+(i%2?.003:-.003),y:-.02+(i%2?-.002:.002)},s=filter.update({valid:true,feature},i/30);
  if(i>20){raw.push(feature.x-.03);smoothed.push(s.feature.x-.03);}
 }
 const rms=a=>Math.hypot(...a)/Math.sqrt(a.length);
 assert.ok(rms(smoothed)<rms(raw)*.6);
 const jump=filter.update({valid:true,feature:{x:.4,y:.2}},80/30);assert.equal(jump.feature.x,.4);
 const gap=filter.update({valid:true,feature:{x:.42,y:.2}},4);assert.equal(gap.feature.x,.42);
 assert.equal(filter.update({valid:false,reason:'Pupil lost'},4.01).valid,false);
 assert.equal(filter.update({valid:true,feature:{x:.44,y:.2}},4.02).feature.x,.44);
 assert.equal(filter.update({valid:true,feature:{x:.45,y:.2}},4.03,false).featureFilter,'off');
});

test('3D mesh iris registration/calibration remains separate from the pixel pupil source',()=>{
 const samples=Array.from({length:20},()=>({rig:rig(),center:{x:282,y:240},centerMode:'iris'}));
 const reg=registerEye3d(samples,display(),{directionModel:'sphere'},'right','iris');
 assert.equal(reg.centerMode,'iris');assert.equal(reg.centerSource,'mediapipe-iris-landmarks');assert.equal(reg.estimatedCenter,true);
 assert.equal(reg.registrationPupil,null);assert.equal(reg.registrationCenter.x,282);
 const model=calibration(reg);assert.match(model.featureSource,/mesh-iris/);
 const target={x:.3,y:.7},sample=eyeSample3d(reg,rig(),pupilForTarget(reg,rig(),target),'iris');
 assert.equal(sample.centerMode,'iris');assert.equal(sample.estimatedCenter,true);
 const p=predictEyeModel3d(model,sample);assert.ok(Math.hypot(p.x-target.x,p.y-target.y)<.001);
 assert.equal(eyeSample3d(reg,rig(),{x:282,y:240},'pupil').valid,false);
 assert.throws(()=>registerEye3d([{...samples[0],centerMode:'pupil'},...samples.slice(1)],display(),{directionModel:'sphere'},'right','iris'),/Tracking center changed/);
});

