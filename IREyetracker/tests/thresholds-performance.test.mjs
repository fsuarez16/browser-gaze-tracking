import test from 'node:test';
import assert from 'node:assert/strict';
import {suggestThresholds} from '../thresholds.js';
import {detectEye} from '../pccr.js';
import {createFrameBudget,takeFrame} from '../frame-budget.js';
import {EYE_CONNECTIONS,EYE_LANDMARK_IDS,retainEyeLandmarks} from '../eye-regions.js';
import {occludedEye} from './fixtures/occluded-eye.js';
const suggest=f=>suggestThresholds(f.rgba,f.width,f.height,{mask:f.mask});
test('automatic thresholds retain a pupil/P1 pair across brightness and gain changes',()=>{
 for(const gain of [.6,.8,1])for(const offset of [0,20]){
  const f=occludedEye({top:27,bottom:44});for(let i=0;i<f.rgba.length;i+=4){const v=Math.min(255,Math.round(f.rgba[i]*gain+offset));f.rgba[i]=f.rgba[i+1]=f.rgba[i+2]=v}
  const value=suggest(f);assert.equal(value.darkReady,true,JSON.stringify(value));assert.equal(value.glintReady,true,value.reason);
  const d=detectEye(f.rgba,f.width,f.height,{mask:f.mask,dark:value.dark,bright:value.bright,seed:{x:60,y:35}});assert.equal(d.valid,true,`${gain}/${offset}: ${d.reason}`);assert.ok(Math.hypot(d.pupil.x-60,d.pupil.y-35)<1.5);
 }
});
test('missing P1 and an isolated hot pixel do not produce an automatic glint threshold',()=>{
 const f=occludedEye({glint:false});assert.equal(suggest(f).glintReady,false);f.rgba.set([255,255,255,255],(35*f.width+63)*4);assert.equal(suggest(f).glintReady,false);
});
test('auto does not select the brightest of two reflections and hide the dimmer one',()=>{
 const f=occludedEye({glint:false,top:25,bottom:45});for(let y=0;y<f.height;y++)for(let x=0;x<f.width;x++)for(const [cx,level] of [[55,255],[65,200]])if(Math.hypot(x-cx,y-34)<=1.5)f.rgba.set([level,level,level,255],(y*f.width+x)*4);
 const value=suggest(f);assert.equal(value.ambiguous,true);assert.equal(value.glintReady,false);
});
test('automatic cutoff coverage finds a much dimmer reflection over the iris',()=>{
 const f=occludedEye({glint:false,top:25,bottom:45});for(let y=0;y<f.height;y++)for(let x=0;x<f.width;x++)for(const [cx,level] of [[60,255],[78,100]])if(Math.hypot(x-cx,y-34)<=1.5)f.rgba.set([level,level,level,255],(y*f.width+x)*4);
 const value=suggest(f);assert.equal(value.ambiguous,true);assert.equal(value.glintReady,false);
});
test('auto tuning has its own source-pixel work bound',()=>{const result=suggestThresholds(new Uint8ClampedArray(320*200*4),320,200);assert.equal(result.glintReady,false);assert.match(result.reason,/tighter eye crop/)});
test('locally contrasted dim P1 cannot be excluded by global eye brightness',()=>{
 const f=occludedEye({glint:false,top:24,bottom:46});for(let y=0;y<f.height;y++)for(let x=0;x<f.width;x++){
  let v=((x-60)/22)**2+((y-35)/20)**2<1?100:145;if(((x-60)/11)**2+((y-35)/9)**2<1)v=25;if(Math.hypot(x-67,y-34)<=4.5)v=15;
  if(Math.hypot(x-60,y-34)<=1.5)v=255;if(Math.hypot(x-67,y-34)<=1.5)v=50;f.rgba.set([v,v,v,255],(y*f.width+x)*4);
 }
 const value=suggest(f);assert.equal(value.ambiguous,true);assert.equal(value.glintReady,false);
});
test('touching highlights with cutoff-dependent centroid growth are not auto-selected',()=>{
 for(const separation of [2,3]){
  const f=occludedEye({glint:false,top:25,bottom:45});for(let y=0;y<f.height;y++)for(let x=0;x<f.width;x++)for(const [cx,level] of [[60,255],[60+separation,100]])if(Math.hypot(x-cx,y-34)<=1.5)f.rgba.set([level,level,level,255],(y*f.width+x)*4);
  const value=suggest(f);assert.equal(value.glintReady,false);assert.equal(value.unstable,true);assert.match(value.reason,/changes across cutoffs/);
 }
});
test('threshold statistics exclude pixels outside the eyelid mask',()=>{
 const f=occludedEye(),before=suggest(f);for(let i=0;i<f.mask.length;i++)if(!f.mask[i])f.rgba.set([255,255,255,255],i*4);const after=suggest(f);assert.equal(after.dark,before.dark);assert.equal(after.bright,before.bright);
});
test('uniform images have no supported automatic thresholds',()=>{
 const f=occludedEye();for(let i=0;i<f.rgba.length;i+=4)f.rgba.set([90,90,90,255],i);const value=suggest(f);assert.equal(value.darkReady,false);assert.equal(value.glintReady,false);
});
test('P1 diagnostics remain available when a pupil cannot be fitted',()=>{
 const f=occludedEye({pupil:false,iris:false});const d=detectEye(f.rgba,f.width,f.height,{mask:f.mask});assert.equal(d.valid,false);assert.ok(d.glint);assert.equal(d.glintCandidates.length,1);
});
test('eye mesh consists of40 eye-only segments and42 retained landmarks',()=>{
 assert.equal(EYE_CONNECTIONS.length,40);assert.equal(EYE_LANDMARK_IDS.length,42);const allowed=new Set(EYE_LANDMARK_IDS);assert.ok(EYE_CONNECTIONS.every(e=>allowed.has(e.start)&&allowed.has(e.end)));assert.equal(allowed.has(1),false);
 const sparse=retainEyeLandmarks(Array.from({length:478},(_,i)=>({x:i,y:i})));assert.equal(Object.keys(sparse).length,42);assert.equal(sparse[1],undefined);assert.equal(sparse[468].x,468);
});
test('frame budget caps inference without copying cached masks onto new measurements',()=>{
 const budget=createFrameBudget();let used=0;for(let i=0;i<=600;i++)if(takeFrame(budget,i*1000/60,i/60,20))used++;
 assert.ok(used>=199&&used<=201,`used ${used}`);assert.ok(budget.skippedFrames>=399);assert.equal(takeFrame(budget,11000,10,20),false,'same media frame must not be analyzed twice');
 assert.equal(takeFrame(createFrameBudget(),0,0,20),true);assert.equal(takeFrame(budget,12000,12,20),true,'resume samples the latest frame without a catchup burst');
});
