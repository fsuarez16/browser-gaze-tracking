import test from 'node:test';
import assert from 'node:assert/strict';
import {detectEye} from '../pupil-detector.js';
import {occludedEye} from './fixtures/occluded-eye.js';

test('equivalent cutoffs do not exhaust the pupil fit budget on separated dark lash marks',()=>{
 const f=occludedEye({top:4,bottom:66,iris:false});
 for(const y of [8,58])for(const x of [15,45,75]){
  for(let j=0;j<2;j++)for(let i=0;i<10;i++)f.rgba.set([15,15,15,255],4*((y+j)*f.width+x+i));
 }
 const d=detectEye(f.rgba,f.width,f.height,{mask:f.mask});
 assert.equal(d.valid,true,d.reason);
 assert.ok(Math.hypot(d.pupil.x-60,d.pupil.y-35)<0.5);
});

test('small sensor-noise changes do not toggle whole-image filtering and reject a visible pupil',()=>{
 let previous=null,last=null;
 for(let frame=0;frame<24;frame++){
  const f=occludedEye({top:28,bottom:41,x:55.7,a:10.9,b:8.5,angle:.4,noise:frame%2?5:4.8});
  const d=detectEye(f.rgba,f.width,f.height,{mask:f.mask,previous});
  assert.equal(d.valid,true,`frame ${frame}: ${d.reason}`);
  assert.ok(Math.hypot(d.pupil.x-55.7,d.pupil.y-35)<.5);
  if(last)assert.ok(Math.hypot(d.pupil.x-last.x,d.pupil.y-last.y)<.5);
  previous={pupil:d.pupil};last=d.pupil;
 }
});

test('one halo pixel cannot toggle exclusion of the entire glint core',()=>{
 for(const [gx,bottom] of [[66,40],[50,41]]){
  let previous=null,last=null;
  for(let frame=0;frame<24;frame++){
   const f=occludedEye({top:29,bottom,glint:false});
   const paint=(x,y,value)=>{const p=(y*f.width+x)*4;f.rgba[p]=f.rgba[p+1]=f.rgba[p+2]=value};
   for(let y=31;y<=33;y++)for(let x=gx-1;x<=gx+1;x++)paint(x,y,255);
   paint(gx+2,32,frame%2?77:76);
   const d=detectEye(f.rgba,f.width,f.height,{mask:f.mask,previous});
   assert.equal(d.valid,true,`${gx}/frame ${frame}: ${d.reason}`);
   assert.ok(Math.hypot(d.pupil.x-60,d.pupil.y-35)<1);
   if(last)assert.ok(Math.hypot(d.pupil.x-last.x,d.pupil.y-last.y)<1);
   previous={pupil:d.pupil};last=d.pupil;
  }
 }
});

