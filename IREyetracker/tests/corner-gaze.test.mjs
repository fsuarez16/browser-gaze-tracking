import test from 'node:test';
import assert from 'node:assert/strict';
import {detectEye} from '../pupil-detector.js';
import {polygonMask} from '../eye-regions.js';
import {occludedEye} from './fixtures/occluded-eye.js';

function corner({x=82,y=35,a=12,b=7,pupilAngle=0,angle=Math.PI/4,half=5,shift=0,noise=0,rectangle=false,glint=true}={}){
 const f=occludedEye({x,y,a,b,angle:pupilAngle,top:5,bottom:65,scale:2,glint:false,noise,rectangle});
 f.mask=polygonMask(f.width,f.height,[[-half,-20],[half,-20],[half,20],[-half,20]].map(([u,v])=>({
  x:(x+(u+shift)*Math.cos(angle)-v*Math.sin(angle))*2,
  y:(y+(u+shift)*Math.sin(angle)+v*Math.cos(angle))*2
 })));
 if(glint)for(let py=y*2-1;py<=y*2+1;py++)for(let px=x*2-1;px<=x*2+1;px++){
  const i=(py*f.width+px)*4;f.rgba[i]=f.rgba[i+1]=f.rgba[i+2]=255;
 }
 return f;
}
const detect=f=>detectEye(f.rgba,f.width,f.height,{mask:f.mask});

test('opposed diagonal pupil arcs remain measurable on either screen side',()=>{
 for(const x of [38,82])for(const y of [29,41])for(const angle of [.6,Math.PI/4,1.1,Math.PI/2]){
  const d=detect(corner({x,y,angle}));assert.equal(d.valid,true,`${x}/${angle}: ${d.reason}`);
  assert.ok(Math.hypot(d.pupil.x-x*2,d.pupil.y-y*2)<1.5);
  assert.equal(d.pupil.partial,true);assert.ok(d.pupil.centerEvidenceAxes>=1);
 }
});

test('side-clipped pupil is verified with vertical chords',()=>{
 const f=corner({angle:0,half:7,shift:-2});const d=detect(f);
 assert.equal(d.valid,true,d.reason);assert.ok(Math.hypot(d.pupil.x-164,d.pupil.y-70)<1.5);
});

test('diagonal opening never promotes a rectangle, single arc, or missing P1 to valid gaze',()=>{
 for(const options of [{rectangle:true},{shift:13,half:3},{glint:false}]){
  const d=detect(corner(options));assert.equal(d.valid,false,JSON.stringify(options));
 }
});

test('noisy oblique arcs are accurate or explicitly rejected',()=>{
 for(const noise of [2,4,7])for(const angle of [.6,Math.PI/4,1.1]){
  const d=detect(corner({noise,angle}));
  if(d.valid)assert.ok(Math.hypot(d.pupil.x-164,d.pupil.y-70)<1.5,`${noise}/${angle}: accepted biased center`);
 }
});

test('unobservable foreshortened sides remain rejected instead of inventing the hidden center',()=>{
 const f=occludedEye({x:83,a:3,b:11,angle:0,top:29,bottom:41});
 assert.equal(detect(f).valid,false);
});

test('one-sided chord peaks cannot certify a biased corner pupil center',()=>{
 for(const noise of [0,1,3,5]){
  const d=detect(corner({a:10,b:4.4,pupilAngle:.08,angle:2.82,half:5,shift:3.4,noise}));
  assert.equal(d.valid,false,`noise ${noise}: underconstrained center accepted`);
 }
});
