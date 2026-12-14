import test from 'node:test';
import assert from 'node:assert/strict';
import {findCornealReflections,selectGlintCandidate} from '../pupil-detector.js';
import {glintReference,observeGlint} from '../glint-track.js';
import {suggestThresholds} from '../thresholds.js';
import {occludedEye} from './fixtures/occluded-eye.js';

test('single-light acquisition needs distinct frames with consistent core areas',()=>{
 const g={x:22,y:16,area:4};
 let t=observeGlint(null,g,100,60,0);
 t=observeGlint(t,g,100,60,0);
 assert.equal(t.streak,1);
 t=observeGlint(t,g,100,60,40);
 t=observeGlint(t,{...g,area:18},100,60,80);
 assert.equal(t.confirmed,false);
 assert.equal(t.streak,1);
 for(const time of [120,160])t=observeGlint(t,{...g,area:18},100,60,time);
 assert.equal(t.confirmed,true);
});

test('automatic tuning resolves a selected P1 while preserving competing candidate diagnostics',()=>{
 const f=occludedEye({top:27,bottom:44});
 for(let y=32;y<=34;y++)for(let x=79;x<=81;x++){
  const i=(y*f.width+x)*4;f.rgba[i]=f.rgba[i+1]=f.rgba[i+2]=240;
 }
 const options={mask:f.mask},ambiguous=suggestThresholds(f.rgba,f.width,f.height,options);
 assert.equal(ambiguous.ambiguous,true);
 const selected=suggestThresholds(f.rgba,f.width,f.height,{...options,reference:{x:63,y:34,area:8,maxDistance:4}});
 assert.equal(selected.glintReady,true);assert.equal(selected.ambiguous,false);
 assert.ok(selected.glintCandidates.length>=2);
});

test('diagonal bright fragments form one reflection with an intensity weighted center',()=>{
 const gray=new Uint8Array(40*30).fill(40);
 gray[14*40+19]=240;gray[15*40+20]=160;
 const d=findCornealReflections(gray,40,30,{bright:150});
 assert.equal(d.valid,true);assert.equal(d.candidates.length,1);
 assert.ok(Math.abs(d.glint.x-19.375)<1e-9);
 assert.ok(Math.abs(d.glint.y-14.375)<1e-9);
 gray[14*40+29]=240;gray[15*40+30]=240;
 assert.equal(findCornealReflections(gray,40,30,{bright:150}).valid,false);
});

test('confirmed identity tolerates an extra highlight but rejects loss and ambiguous matches',()=>{
 const a={x:20,y:15,area:6},b={x:30,y:15,area:6},ref={...a,maxDistance:4};
 assert.equal(selectGlintCandidate([a,b]).valid,false);
 assert.equal(selectGlintCandidate([a,b],ref).glint,a);
 assert.equal(selectGlintCandidate([b],ref).valid,false);
 assert.equal(selectGlintCandidate([{...a,x:19},{...a,x:21}],ref).valid,false);
 assert.equal(selectGlintCandidate([{...a,area:30}],ref).valid,false);
});

test('P1 reference requires three observations and expires without inventing measurements',()=>{
 const g={x:20,y:15,area:6};let t=null;
 for(const at of [0,50])t=observeGlint(t,g,100,60,at);
 assert.equal(glintReference(t,100,60,50),null);
 t=observeGlint(t,g,100,60,100);
 assert.equal(glintReference(t,200,120,100).x,40);
 const missing=observeGlint(t,null,100,60,150);
 assert.equal(missing.at,100);assert.equal(missing.streak,0);
 assert.equal(glintReference(missing,100,60,351),null);
 assert.equal(glintReference(t,100,60,99),null);
 assert.equal(observeGlint(t,null,100,60,351),null);
});

test('user selected reference survives a brief blink but also expires',()=>{
 const t={x:.2,y:.25,area:.001,confirmed:true,streak:3,at:100,source:'user'};
 assert.ok(glintReference(t,100,60,1000));
 const next=observeGlint(t,{x:20,y:15,area:6},100,60,1000);
 assert.equal(next.source,'user');assert.equal(next.confirmed,true);
 assert.equal(glintReference(t,100,60,2101),null);
});

test('session identity remains an association gate after observation expiry, never an observation',()=>{
 const t={x:.2,y:.25,area:.001,confirmed:true,streak:3,at:100,source:'auto'};
 assert.equal(glintReference(null,100,60,1000),null);
 const ref=glintReference(null,100,60,1000,{identity:t,locked:true});
 assert.equal(ref.x,20);assert.equal(selectGlintCandidate([{x:27,y:15,area:6}],ref).valid,false);
 assert.equal(observeGlint(t,null,100,60,1000),null);
 assert.equal(glintReference(null,100,60,1000,{identity:t,locked:false}),null);
});

test('a stationary P1 keeps its identity when the selected eye crop translates and resizes',()=>{
 const oldRoi={x:.2,y:.2,w:.5,h:.5},newRoi={x:.3,y:.25,w:.4,h:.4};
 let t;for(const at of [0,50,100])t=observeGlint(t,{x:30,y:20,area:9},100,60,at,{roi:oldRoi});
 // Camera coordinates: (.35,.3666667). New crop has dimensions80x48.
 const ref=glintReference(t,80,48,150,{roi:newRoi});
 assert.ok(Math.abs(ref.x-10)<1e-9);assert.ok(Math.abs(ref.y-14)<1e-9);assert.ok(Math.abs(ref.area-9)<1e-9);
 assert.equal(selectGlintCandidate([{x:10,y:14,area:9}],ref).valid,true);
 const next=observeGlint(t,{x:10,y:14,area:9},80,48,150,{roi:newRoi});assert.equal(next.confirmed,true);assert.equal(next.streak,4);
 const locked=glintReference(null,80,48,1000,{identity:t,locked:true,roi:newRoi});
 assert.ok(Math.abs(locked.x-10)<1e-9);assert.equal(selectGlintCandidate([{x:30,y:20,area:9}],locked).valid,false);
});

test('crop changes cannot make another reflection inherit an unchanged local position',()=>{
 const oldRoi={x:.2,y:.2,w:.5,h:.5},newRoi={...oldRoi,x:.4};
 let t;for(const at of [0,50,100])t=observeGlint(t,{x:30,y:20,area:9},100,60,at,{roi:oldRoi});
 const ref=glintReference(t,100,60,150,{roi:newRoi});assert.ok(ref.x<0);
 assert.equal(selectGlintCandidate([{x:30,y:20,area:9}],ref).valid,false);
 assert.equal(glintReference(t,100,60,150),null,'A crop-bound track needs current camera geometry');
});
