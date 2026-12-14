import test from 'node:test';
import assert from 'node:assert/strict';
import {suggestThresholds} from '../thresholds.js';
import {findCornealReflections} from '../pupil-detector.js';
function fixture(second=false){
 const width=120,height=80,raw=new Uint8Array(width*height).fill(100),rgba=new Uint8ClampedArray(width*height*4);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  let v=((x-60)/25)**2+((y-40)/20)**2<=1?20:100;
  const r=Math.hypot(x-60.5,y-40.5);
  if(r<2)v=180;if(r<1)v=240;
  if(second&&Math.hypot(x-75,y-40)<1.6)v=240;
  raw[y*width+x]=v;rgba.set([v,v,v,255],(y*width+x)*4);
 }
 return {width,height,raw,rgba};
}
test('automatic setup finds a supported same-component cutoff without relaxing confirmed P1 area',()=>{
 const f=fixture(),first=findCornealReflections(f.raw,f.width,f.height,{bright:225,refine:true});assert.equal(first.valid,true);
 assert.equal(first.glint.area,4);
 const reference={x:first.glint.x,y:first.glint.y,area:first.glint.area,maxDistance:4};
 const untracked=suggestThresholds(f.rgba,f.width,f.height);
 const rejected=findCornealReflections(f.raw,f.width,f.height,{bright:untracked.bright,reference,refine:true});
 assert.equal(rejected.valid,false,'The area gate must reject the unconstrained lower cutoff');
 const s=suggestThresholds(f.rgba,f.width,f.height,{reference});
 assert.equal(s.glintReady,true,s.reason);assert.equal(s.alternateCutoff,true);
 const final=findCornealReflections(f.raw,f.width,f.height,{bright:s.bright,reference,refine:true});
 assert.equal(final.valid,true);assert.ok(final.glint.area/reference.area<=2.8);
 assert.ok(Math.hypot(final.glint.x-reference.x,final.glint.y-reference.y)<.1);
});
test('cutoff recovery does not acquire an unselected second reflection or a distant replacement',()=>{
 const f=fixture(true);assert.equal(suggestThresholds(f.rgba,f.width,f.height).glintReady,false);
 const s=suggestThresholds(f.rgba,f.width,f.height,{reference:{x:20,y:20,area:4,maxDistance:4}});
 assert.equal(s.glintReady,false);assert.equal(s.alternateCutoff,false);
});
