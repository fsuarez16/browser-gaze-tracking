import test from 'node:test';
import assert from 'node:assert/strict';
import {detectEye} from '../pccr.js';
import {eyeRegion,EYES} from '../eye-regions.js';
import {occludedEye} from './fixtures/occluded-eye.mjs';

const detect=(fixture,options={})=>detectEye(fixture.rgba,fixture.width,fixture.height,{mask:fixture.mask,seed:{x:60,y:35},...options});
test('cold-start pupil center survives relaxed upper and lower eyelids',()=>{
 for(const half of [7,6,5]){const f=occludedEye({top:35-half,bottom:35+half}),d=detect(f);assert.equal(d.valid,true,`half ${half}: ${d.reason}`);assert.ok(Math.hypot(d.pupil.x-60,d.pupil.y-35)<1.5,`half ${half} center ${d.pupil.x},${d.pupil.y}`);assert.ok(d.pupil.a<14,'outer iris must not replace pupil')}
});
test('greater source resolution supports narrower visible arcs without a prior',()=>{const f=occludedEye({top:31,bottom:39,scale:2}),d=detect(f,{seed:{x:120,y:70}});assert.equal(d.valid,true,d.reason);assert.ok(Math.hypot(d.pupil.x-120,d.pupil.y-70)<2)});
test('asymmetric lids, side gaze and rotation keep a measured center',()=>{
 for(const parameters of [{top:32,bottom:44},{top:27,bottom:39},{top:30,bottom:40,x:75},{top:29,bottom:41,angle:.3},{top:30,bottom:40,noise:5}]){
  const f=occludedEye(parameters),d=detect(f,{seed:{x:parameters.x||60,y:35}});assert.equal(d.valid,true,`${JSON.stringify(parameters)}: ${d.reason}`);assert.ok(Math.hypot(d.pupil.x-(parameters.x||60),d.pupil.y-35)<1.5);
 }
});
test('a fully closed lid or missing P1 never yields gaze',()=>{
 for(const parameters of [{top:35,bottom:35},{glint:false},{pupil:false,iris:false}]){const d=detect(occludedEye(parameters));assert.equal(d.valid,false,JSON.stringify(parameters))}
});
test('masked dark rectangles remain rejected rather than reconstructed as pupils',()=>{const d=detect(occludedEye({rectangle:true}));assert.equal(d.valid,false,d.reason)});
test('a single visible side cannot establish an occluded pupil center',()=>{
 const f=occludedEye();for(let y=0;y<f.height;y++)for(let x=58;x<f.width;x++)f.mask[y*f.width+x]=0;const d=detect(f);assert.equal(d.valid,false,d.reason);
});
test('naturally narrow landmark opening is passed to pixel verification',()=>{
 const lm=Array.from({length:478},()=>({x:.5,y:.5})),config=EYES.right;
 config.contour.forEach((id,i)=>{const t=Math.PI-i*Math.PI/8;lm[id]={x:(100+40*Math.cos(t))/400,y:(100+3*Math.sin(t))/200}});lm[config.iris]={x:.25,y:.5};
 assert.ok(eyeRegion(lm,'right',400,200));lm[config.lids[0]].y=.498;lm[config.lids[1]].y=.502;assert.equal(eyeRegion(lm,'right',400,200),null);
});
test('a reflection clipped by either lid is never accepted with a shifted center',()=>{
 for(const parameters of [{top:34,bottom:44},{top:35,bottom:44},{top:26,bottom:35}]){const d=detect(occludedEye(parameters));assert.equal(d.valid,false,JSON.stringify(parameters));}
});
test('moving only the upper lid cannot create a biased accepted pupil center',()=>{
 for(const top of [29,31,33,35,36]){const d=detect(occludedEye({top,bottom:44,glintY:39}));if(d.valid)assert.ok(Math.hypot(d.pupil.x-60,d.pupil.y-35)<1.5,`lid ${top}: ${d.pupil.x},${d.pupil.y}`);}
});
test('an unresolved inner pupil cannot promote its outer iris to a measurement',()=>{
 const d=detect(occludedEye({top:33,bottom:42,glintY:36}));if(d.valid){assert.ok(d.pupil.a<14);assert.ok(Math.hypot(d.pupil.x-60,d.pupil.y-35)<1.5)}else assert.match(d.reason,/pupil|boundary/);
});
test('noisy asymmetric partial-fit center is accurate or explicitly rejected',()=>{
 const d=detect(occludedEye({top:35,bottom:42,noise:8,glintY:38}));if(d.valid)assert.ok(Math.hypot(d.pupil.x-60,d.pupil.y-35)<1.5,`${d.pupil.x},${d.pupil.y}`);
});
test('noisy iris pixels cannot revive a biased translated partial pupil',()=>{
 for(const parameters of [{x:66,y:35,top:34,bottom:43,angle:-.35,noise:5,glintY:37},{x:66,y:38,top:28,bottom:40,angle:0,noise:5,glintY:35}]){
  const f=occludedEye(parameters),d=detect(f,{seed:{x:parameters.x,y:parameters.y}});
  if(d.valid){assert.ok(Math.hypot(d.pupil.x-parameters.x,d.pupil.y-parameters.y)<1.5,JSON.stringify(parameters));assert.ok(d.threshold<40,'iris low tail must not enter segmentation')}
 }
});
