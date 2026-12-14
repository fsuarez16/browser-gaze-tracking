import test from 'node:test';
import assert from 'node:assert/strict';
import {displayGeometry,angularDistance,measureValidation} from '../validation-metrics.js';
const geometry=()=>displayGeometry({screenInches:Math.hypot(1920,1080)/25.4,viewDistanceCm:100,screenWidth:1920,screenHeight:1080,viewportWidth:1000,viewportHeight:800,dpr:2});
const point=(x,y=.5,targetIndex=0,sequence=1)=>({target:{x:.5,y:.5},predicted:{x,y},targetIndex,sequence});

test('degrees use physical geometry and CSS pixels without a DPR multiplier',()=>{
 const g=geometry();assert.equal(g.valid,true);assert.ok(Math.abs(g.mmPerCssPx-1)<1e-12);
 assert.ok(Math.abs(angularDistance({x:.5,y:.5},{x:.51,y:.5},g)-Math.atan(10/1000)*180/Math.PI)<1e-10);
 assert.equal(angularDistance({x:.5,y:.5},{x:.5,y:.5},g),0);
 const near=geometry();near.viewDistanceCm=50;
 assert.ok(angularDistance({x:.5,y:.5},{x:.51,y:.5},near)>angularDistance({x:.5,y:.5},{x:.51,y:.5},g));
});

test('constant bias has nonzero accuracy and zero spread, without viewport clipping',()=>{
 const m=measureValidation([point(1.2),point(1.2,.5,0,2)],1000,800,geometry());
 assert.ok(Math.abs(m.accuracyPx.mean-700)<1e-10);assert.equal(m.precisionRmsPx,0);assert.equal(m.precisionRmsDeg,0);
 assert.equal(m.precisionS2sRmsPx,0);assert.equal(m.adjacentPairs,1);
});

test('known jitter has distinct RMS dispersion, radial MAD and sample-to-sample RMS',()=>{
 const m=measureValidation([point(.49,.5,0,1),point(.51,.5,0,2),point(.49,.5,0,3),point(.51,.5,0,4)],1000,800,geometry());
 assert.ok(Math.abs(m.accuracyPx.mean-10)<1e-10);assert.ok(Math.abs(m.precisionRmsPx-10)<1e-10);
 assert.equal(m.precisionRadialMadPx,0);assert.ok(Math.abs(m.precisionS2sRmsPx-20)<1e-10);assert.equal(m.adjacentPairs,3);
});

test('precision groups targets and never bridges invalid-frame gaps or target transitions',()=>{
 const points=[point(.3,.5,0,1),point(.3,.5,0,3),point(.8,.5,1,4),point(.8,.5,1,5)];
 points[0].target=points[1].target={x:.25,y:.5};points[2].target=points[3].target={x:.75,y:.5};
 const m=measureValidation(points,1000,800,geometry());assert.equal(m.targets.length,2);assert.equal(m.precisionRmsPx,0);assert.equal(m.adjacentPairs,1);
});

test('invalid physical settings keep pixel metrics and withhold degrees',()=>{
 for(const screenInches of [0,NaN,-1,Infinity]){
  const g=displayGeometry({...geometry(),screenInches});assert.equal(g.valid,false);
  const m=measureValidation([point(.6)],1000,800,g);assert.ok(m.accuracyPx.mean>0);assert.equal(m.accuracyDeg,null);assert.equal(m.precisionRmsDeg,null);
 }
 assert.equal(measureValidation([],1000,800,geometry()),null);
});

test('results retain geometry independently of later settings edits',()=>{
 const g=geometry(),m=measureValidation([point(.6)],1000,800,g);g.viewDistanceCm=40;
 assert.equal(m.geometry.viewDistanceCm,100);
});

test('3D validation uses each estimated eye origin for angular units while preserving pixel errors',()=>{
 const g=geometry(),base=point(.51),far={...base,eyeOriginMm:{x:0,y:0,z:2000}};
 const a=measureValidation([base],1000,800,g),b=measureValidation([far],1000,800,g);
 assert.equal(a.accuracyPx.mean,b.accuracyPx.mean);assert.equal(b.eyeOriginSamples,1);
 assert.ok(Math.abs(b.accuracyDeg.mean-Math.atan(10/2000)*180/Math.PI)<1e-10);
 assert.ok(b.accuracyDeg.mean<a.accuracyDeg.mean);
 assert.equal(angularDistance({x:.5,y:.5},{x:.5,y:.5},g,{x:80,y:-20,z:900}),0);
});
