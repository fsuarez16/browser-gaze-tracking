import test from 'node:test';
import assert from 'node:assert/strict';
import {detectEye} from '../pupil-detector.js';
import {occludedEye} from './fixtures/occluded-eye.js';

function holedEye({radius=3,x=60,rectangle=false,glint=true,iris=true}={}){
 const f=occludedEye({x,top:27,bottom:44,glint:false,rectangle,iris});
 for(let y=0;y<f.height;y++)for(let px=0;px<f.width;px++){
  // Deliberately below the P1 threshold: unknown bright texture must not
  // produce an inner pupil contour, but must not become a measured glint.
  let value=Math.hypot(px-x,y-35)<=radius?100:null;
  if(glint&&Math.hypot(px-80,y-35)<=1.5)value=255;
  if(value!==null){const p=(y*f.width+px)*4;f.rgba[p]=f.rgba[p+1]=f.rgba[p+2]=value}
 }
 return f;
}
const detect=f=>detectEye(f.rgba,f.width,f.height,{mask:f.mask});

test('unrecognized internal bright holes do not become pupil outlines',()=>{
 for(const radius of [2,3,4,4.5]){
  const d=detect(holedEye({radius}));assert.equal(d.valid,true,`${radius}: ${d.reason}`);
  assert.ok(Math.hypot(d.pupil.x-60,d.pupil.y-35)<.5);
  assert.ok(d.pupil.a<13,'iris must not replace the inner pupil');
  assert.ok(Math.hypot(d.glint.x-80,d.glint.y-35)<.1);
 }
});

test('hole changes do not dilate the pupil or delay a moving pupil center',()=>{
 for(const x of [55,60,65]){
  const baseline=detect(holedEye({x,radius:0}));assert.equal(baseline.valid,true,baseline.reason);
  for(const radius of [2,3,4]){
   const d=detect(holedEye({x,radius}));assert.equal(d.valid,true,d.reason);
   assert.ok(Math.hypot(d.pupil.x-x,d.pupil.y-35)<.5);
   assert.ok(Math.abs(d.pupil.a-baseline.pupil.a)<.3);assert.ok(Math.abs(d.pupil.b-baseline.pupil.b)<.3);
  }
 }
});

test('external-boundary proposals retain rectangle and missing-P1 rejection',()=>{
 assert.equal(detect(holedEye({rectangle:true})).valid,false);
 const d=detect(holedEye({glint:false}));assert.equal(d.valid,false);assert.ok(d.pupil);assert.equal(d.glint,null);
 const noPupil=occludedEye({top:27,bottom:44,pupil:false,iris:false});assert.equal(detect(noPupil).valid,false);
});

test('eye-mask truncation still needs opposed supported arcs',()=>{
 const f=occludedEye({top:27,bottom:44,glint:false});
 for(let y=0;y<f.height;y++)for(let x=0;x<f.width;x++){
  if(x>=58)f.mask[y*f.width+x]=0;
  if(Math.hypot(x-53,y-35)<=1.5){const p=(y*f.width+x)*4;f.rgba[p]=f.rgba[p+1]=f.rgba[p+2]=255}
 }
 const d=detect(f);assert.equal(d.valid,false);assert.equal(d.pupil,null);assert.ok(d.glint,'P1 remains measured, so the pupil arc check is the rejection');
});

test('external holes in a clipped pupil cannot certify a smaller biased full ellipse',()=>{
 const parameters={x:73.29455436207354,y:33.02420928608626,a:11.335840594489127,b:7.329729564022273,angle:.35442446917295456,top:28.214447407750413,bottom:44.25172562012449,noise:3.814542063511908};
 const f=occludedEye(parameters);
 for(let y=0;y<f.height;y++)for(let x=0;x<f.width;x++)if(Math.hypot(x-72.6533629372716,y-34.53090220503509)<=3.6032870423514396){
  const p=(y*f.width+x)*4;f.rgba[p]=f.rgba[p+1]=f.rgba[p+2]=100;
 }
 const d=detect(f);
 if(d.valid){assert.equal(d.pupil.partial,true);assert.ok(Math.hypot(d.pupil.x-parameters.x,d.pupil.y-parameters.y)<1.5)}
 else assert.match(d.reason,/pupil|boundary/);
});
