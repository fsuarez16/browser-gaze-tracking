import test from 'node:test';
import assert from 'node:assert/strict';
import {detectEye} from '../pccr.js';
import {eyeRegion,polygonMask,EYES} from '../eye-regions.js';

function image({x=60,y=35,a=11,b=9,angle=0,occlusion=-1,glint=true,distractor=false}={}){
 const w=120,h=70,data=new Uint8ClampedArray(w*h*4),c=Math.cos(angle),s=Math.sin(angle);
 for(let py=0;py<h;py++)for(let px=0;px<w;px++){
  const dx=px-x,dy=py-y;let v=((dx*c+dy*s)/a)**2+((-dx*s+dy*c)/b)**2<1&&py>occlusion?22:140;
  if(distractor&&px>=13&&px<=35&&py>=8&&py<=13)v=20;
  if(glint&&Math.hypot(px-63,py-33)<=1.5)v=255;
  data.set([v,v,v,255],(py*w+px)*4);
 }return {data,w,h};
}
test('a stationary glint remains measured during left-to-right pupil sweep',()=>{
 for(const x of [30,40,50,60,70,80,90]){const e=image({x}),d=detectEye(e.data,e.w,e.h);assert.equal(d.valid,true,`x=${x}: ${d.reason}`);assert.ok(Math.abs(d.pupil.x-x)<1);assert.equal(d.glint.x,63)}
});
test('foreshortened and rotated side-gaze pupils are retained',()=>{
 for(const angle of [0,.35,-.5]){const e=image({x:83,a:3.5,b:11,angle}),d=detectEye(e.data,e.w,e.h);assert.equal(d.valid,true,`${angle}: ${d.reason}`);assert.ok(Math.hypot(d.pupil.x-83,d.pupil.y-35)<1)}
});
test('moderate eyelid occlusion can be reconstructed from visible arcs',()=>{
 const e=image({occlusion:30}),d=detectEye(e.data,e.w,e.h);assert.equal(d.valid,true,d.reason);assert.ok(Math.hypot(d.pupil.x-60,d.pupil.y-35)<1.5);
});
test('shape and iris search guidance reject a dark eyelash distractor',()=>{
 const e=image({x:85,distractor:true}),d=detectEye(e.data,e.w,e.h,{seed:{x:85,y:35}});assert.equal(d.valid,true,d.reason);assert.ok(Math.abs(d.pupil.x-85)<1);
});
test('landmark guidance never manufactures a pupil or glint',()=>{
 const e=image({glint:false}),d=detectEye(e.data,e.w,e.h,{seed:{x:60,y:35}});assert.equal(d.valid,false);assert.match(d.reason,/reflection/);
 const blank=new Uint8ClampedArray(e.w*e.h*4).fill(140);assert.equal(detectEye(blank,e.w,e.h,{seed:{x:60,y:35}}).valid,false);
});
function landmarks(aperture=12){
 const points=Array.from({length:478},()=>({x:.5,y:.5}));
 for(const [side,cx] of [['right',120],['left',280]]){
  const config=EYES[side];config.contour.forEach((index,i)=>{const angle=i*Math.PI/8;points[index]={x:(cx+40*Math.cos(angle))/400,y:(100+aperture*Math.sin(angle))/200}});
  points[config.corners[0]]={x:(cx-40)/400,y:.5};points[config.corners[1]]={x:(cx+40)/400,y:.5};points[config.lids[0]]={x:cx/400,y:(100-aperture)/200};points[config.lids[1]]={x:cx/400,y:(100+aperture)/200};points[config.iris]={x:cx/400,y:.5};
 }return points;
}
test('face mesh produces independent stable eye crops and local iris seeds',()=>{
 const lm=landmarks(),right=eyeRegion(lm,'right',400,200),left=eyeRegion(lm,'left',400,200);assert.ok(right.x+right.w<left.x);assert.ok(Math.abs(right.seed.x-right.w*400/2)<1);assert.equal(right.eyeWidth,80);
 const narrow=eyeRegion(landmarks(6),'right',400,200);assert.equal(narrow.h,right.h);assert.equal(narrow.w,right.w);
 assert.equal(eyeRegion(landmarks(1),'right',400,200),null);assert.equal(eyeRegion(null,'right',400,200),null);
});
test('eye polygon excludes everything outside the eyelid opening',()=>{
 const mask=polygonMask(100,60,[{x:10,y:30},{x:50,y:10},{x:90,y:30},{x:50,y:50}]);assert.equal(mask[30*100+50],1);assert.equal(mask[0],0);assert.equal(mask[5*100+50],0);
});
test('a darker offset pupil is measured instead of the outer iris',()=>{
 for(const iris of [30,40,45,50,60,75]){
  const w=120,h=70,data=new Uint8ClampedArray(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   let value=((x-60)/23)**2+((y-35)/20)**2<1?iris:150;
   if(Math.hypot(x-66,y-35)<8)value=15;
   if(Math.hypot(x-63,y-33)<1.5)value=255;
   data.set([value,value,value,255],(y*w+x)*4);
  }
  const result=detectEye(data,w,h);assert.equal(result.valid,true,`iris ${iris}: ${result.reason}`);assert.ok(Math.hypot(result.pupil.x-66,result.pupil.y-35)<1,`iris ${iris}: center ${result.pupil.x}`);assert.ok(result.pupil.a<10);
 }
});
test('combined sideward iris/pupil, eyelid mask, and fixed P1 keep the inner center',()=>{
 const w=120,h=70,polygon=Array.from({length:32},(_,i)=>({x:60+52*Math.cos(i*Math.PI/16),y:35+13*Math.sin(i*Math.PI/16)})),mask=polygonMask(w,h,polygon);
 for(const x of [38,50,70,82]){
  const data=new Uint8ClampedArray(w*h*4);
  for(let y=0;y<h;y++)for(let px=0;px<w;px++){
   let value=((px-(x-3))/17)**2+((y-35)/16)**2<1?40:150;
   if(((px-x)/7)**2+((y-35)/9)**2<1)value=15;
   if(Math.hypot(px-63,y-33)<=1.5)value=255;
   data.set([value,value,value,255],(y*w+px)*4);
  }
  const result=detectEye(data,w,h,{mask,seed:{x:x-3,y:35}});assert.equal(result.valid,true,`x=${x}: ${result.reason}`);assert.ok(Math.abs(result.pupil.x-x)<1.5,`center ${result.pupil.x}, expected ${x}`);
 }
});
test('noisy dark iris does not replace the offset pupil center',()=>{
 for(const amplitude of [3,6,9,12]){
  const w=120,h=70,data=new Uint8ClampedArray(w*h*4);let random=9;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   random=(random*1664525+1013904223)>>>0;let value=((x-60)/23)**2+((y-35)/20)**2<1?40:150;
   if(Math.hypot(x-66,y-35)<8)value=15;value+=Math.round((random/2**32*2-1)*amplitude);
   if(Math.hypot(x-63,y-33)<=1.5)value=255;
   data.set([value,value,value,255],(y*w+x)*4);
  }
  const result=detectEye(data,w,h);assert.equal(result.valid,true,`noise ${amplitude}: ${result.reason}`);assert.ok(Math.hypot(result.pupil.x-66,result.pupil.y-35)<1.5,`noise ${amplitude}: ${result.pupil.x},${result.pupil.y}`);
 }
});
test('cluttered crops fail before unbounded ellipse fitting',()=>{
 const w=640,h=360,data=new Uint8ClampedArray(w*h*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const v=x%9<5&&y%9<5?20:140;data.set([v,v,v,255],(y*w+x)*4)}
 const result=detectEye(data,w,h);assert.equal(result.valid,false);assert.match(result.reason,/cluttered|candidates|budget/);assert.ok(result.work.fits<=32);
 assert.match(detectEye(new Uint8ClampedArray(800*400*4),800,400).reason,/too large/);
});
test('noise plus uneven lighting never substitutes the iris for an unresolved pupil',()=>{
 for(const [amplitude,gradient] of [[12,.4],[15,0],[18,.4],[20,.4]]){
  const w=120,h=70,data=new Uint8ClampedArray(w*h*4);let random=9;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   random=(random*1664525+1013904223)>>>0;let value=((x-60)/23)**2+((y-35)/20)**2<1?40:150;
   if(Math.hypot(x-66,y-35)<8)value=15;value+=Math.round((random/2**32*2-1)*amplitude)+gradient*(x-60);
   if(Math.hypot(x-63,y-33)<=1.5)value=255;
   data.set([value,value,value,255],(y*w+x)*4);
  }
  const result=detectEye(data,w,h);if(result.valid)assert.ok(Math.hypot(result.pupil.x-66,result.pupil.y-35)<1.5,`noise ${amplitude},gradient ${gradient}: center ${result.pupil.x},${result.pupil.y}`);
  else assert.match(result.reason,/boundary|pupil|cluttered|budget|candidates/i);
 }
});
