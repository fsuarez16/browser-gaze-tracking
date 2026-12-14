import test from 'node:test';
import assert from 'node:assert/strict';
import {findCornealReflections,detectEye} from '../pupil-detector.js';
import {suggestThresholds} from '../thresholds.js';
import {occludedEye} from './fixtures/occluded-eye.js';

test('native local profile reduces aggregate centroid error for a thresholded Gaussian reflection',()=>{
 let coreError=0,refinedError=0;
 for(const phase of [.1,.2,.3,.4]){
  const w=120,h=60,cx=63+phase,cy=30.3,raw=new Uint8Array(w*h);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)raw[y*w+x]=Math.round(30+225*Math.exp(-((x-cx)**2+(y-cy)**2)/(2*2.2**2)));
  const a=findCornealReflections(raw,w,h,{bright:225}),b=findCornealReflections(raw,w,h,{bright:225,refine:true});
  assert.equal(b.valid,true,b.reason);assert.ok(b.glint.roi);assert.equal(b.glint.refinementMode,'local-profile');
  coreError+=Math.hypot(a.glint.x-cx,a.glint.y-cy);refinedError+=Math.hypot(b.glint.x-cx,b.glint.y-cy);
 }
 assert.ok(refinedError<coreError*.8,`${refinedError} versus ${coreError}`);
});

test('P1 ROI clipping and minimum diameter pause measurements and automatic readiness',()=>{
 const f=occludedEye({top:27,bottom:44}),opts={mask:f.mask,dark:65,bright:225};
 const normal=detectEye(f.rgba,f.width,f.height,opts);assert.equal(normal.valid,true,normal.reason);
 const clipped=detectEye(f.rgba,f.width,f.height,{...opts,p1RoiRadius:1});
 assert.equal(clipped.valid,false);assert.match(clipped.reason,/window clips/);assert.ok(clipped.pupil);
 const tiny=detectEye(f.rgba,f.width,f.height,{...opts,p1MinDiameter:8});assert.equal(tiny.valid,false);
 const auto=suggestThresholds(f.rgba,f.width,f.height,{mask:f.mask,current:{dark:65,bright:225,p1RoiRadius:1}});
 assert.equal(auto.glintReady,false);
});

test('refinement never averages two independent bright sources',()=>{
 const w=100,h=50,raw=new Uint8Array(w*h).fill(30);
 for(const cx of [40,47])for(let y=23;y<=25;y++)for(let x=cx-1;x<=cx+1;x++)raw[y*w+x]=250;
 assert.equal(findCornealReflections(raw,w,h,{refine:true}).valid,false);
 const selected=findCornealReflections(raw,w,h,{refine:true,roiRadius:12,reference:{x:40,y:24,area:9,maxDistance:4}});
 assert.equal(selected.valid,true,selected.reason);assert.equal(selected.glint.x,40);assert.equal(selected.candidates.length,2);
 // A lower-contrast bridge joins both sources during local refinement.
 for(let x=42;x<46;x++)raw[24*w+x]=180;
 const joined=findCornealReflections(raw,w,h,{refine:true,roiRadius:12,reference:{x:40,y:24,area:9,maxDistance:4}});
 assert.equal(joined.valid,false);assert.match(joined.reason,/merges competing/);
});

test('local refinement remains independent of pupil position over corner-gaze fixtures',()=>{
 for(const x of [38,50,70,82]){
  const f=occludedEye({top:27,bottom:44,x});
  const d=detectEye(f.rgba,f.width,f.height,{mask:f.mask});
  assert.equal(d.valid,true,`x=${x}: ${d.reason}`);assert.ok(Math.abs(d.glint.x-63)<.2);assert.equal(d.glint.refined,true);
 }
});

test('an attached asymmetric bright wing cannot drag P1 outside its measured core',()=>{
 const w=100,h=50,raw=new Uint8Array(w*h).fill(30);
 for(let y=23;y<=25;y++)for(let x=39;x<=49;x++)raw[y*w+x]=x<=41?250:180;
 const d=findCornealReflections(raw,w,h,{bright:225,refine:true,roiRadius:12,reference:{x:40,y:24,area:9,maxDistance:2}});
 assert.equal(d.valid,true,d.reason);assert.equal(d.glint.x,40);assert.equal(d.glint.refinementMode,'bright-core');
});

test('final refined center must also satisfy the confirmed identity gate',()=>{
 const w=120,h=60,raw=new Uint8Array(w*h);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)raw[y*w+x]=Math.round(30+225*Math.exp(-((x-63.3)**2+(y-30.3)**2)/(2*2.2**2)));
 const core=findCornealReflections(raw,w,h,{bright:225}).glint;
 const d=findCornealReflections(raw,w,h,{bright:225,refine:true,reference:{x:65,y:core.y,area:core.area,maxDistance:1.6}});
 assert.equal(d.valid,false);assert.equal(d.tracked,false);assert.match(d.reason,/identity gate/);
});
