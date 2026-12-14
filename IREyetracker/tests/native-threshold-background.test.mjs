import test from 'node:test';
import assert from 'node:assert/strict';
import {suggestThresholds} from '../thresholds.js';
import {prepareSwirskiInput} from '../swirski-core.js';
import {findCornealReflections} from '../pupil-detector.js';
function image(){
 const width=192,height=128,raw=new Uint8Array(width*height),rgba=new Uint8ClampedArray(width*height*4);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  let v=((x-96)/46)**2+((y-64)/38)**2<1?100:165;
  if(((x-97)/24)**2+((y-64)/18)**2<1)v=20;
  if(Math.hypot(x-97,y-64)<=2)v=255;
  raw[y*width+x]=v;rgba.set([v,v,v,255],(y*width+x)*4);
 }
 return {width,height,raw,rgba};
}
test('native automatic cutoff does not classify ordinary bright sclera as a huge saturated region',()=>{
 const f=image(),native=suggestThresholds(f.rgba,f.width,f.height,{current:{dark:65,bright:225,pupilBackend:'swirski',centerMode:'pupil'}});
 assert.equal(native.glintReady,true,native.reason);assert.ok(native.bright>165);assert.equal(native.glintFloor,166);
 const reflection=findCornealReflections(f.raw,f.width,f.height,{bright:native.bright,includeSupport:true,refine:true});assert.equal(reflection.valid,true);
 assert.doesNotThrow(()=>prepareSwirskiInput(f.rgba,f.width,f.height,{bright:native.bright,reflections:reflection.candidates}));
 const custom=suggestThresholds(f.rgba,f.width,f.height,{current:{dark:65,bright:225,pupilBackend:'custom'}});
 assert.equal(custom.glintFloor,32);assert.ok(custom.bright<165,'Custom local-reflection support remains available');
 assert.throws(()=>prepareSwirskiInput(f.rgba,f.width,f.height,{bright:custom.bright,reflections:reflection.candidates}),/Large saturated region/);
});
test('native automatic cutoff does not declare a completely saturated background ready',()=>{
 const f=image();for(let i=0;i<f.rgba.length;i+=4)f.rgba.set([255,255,255,255],i);
 const s=suggestThresholds(f.rgba,f.width,f.height,{current:{dark:65,bright:225,pupilBackend:'swirski'}});
 assert.equal(s.glintReady,false);assert.equal(s.glintFloor,256);
});

test('the selected compact P1 is excluded from background statistics in a tight crop',()=>{
 const width=80,height=48,rgba=new Uint8ClampedArray(width*height*4);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  let v=((x-40)/30)**2+((y-24)/20)**2<1?100:165;
  if(((x-40)/20)**2+((y-24)/15)**2<1)v=20;
  if(Math.hypot(x-40,y-24)<=6)v=255;
  rgba.set([v,v,v,255],(y*width+x)*4);
 }
 const s=suggestThresholds(rgba,width,height,{current:{dark:65,bright:225,pupilBackend:'swirski'}});
 assert.equal(s.glintReady,true,s.reason);assert.equal(s.glintFloor,166);assert.ok(s.bright<255);
});
