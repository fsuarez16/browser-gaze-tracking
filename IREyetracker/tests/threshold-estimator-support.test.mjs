import test from 'node:test';
import assert from 'node:assert/strict';
import {suggestThresholds} from '../thresholds.js';
import {findCornealReflections} from '../pupil-detector.js';
import {occludedEye} from './fixtures/occluded-eye.js';

test('automatic support metadata bounds the applied dark cutoff and locates the current glint',()=>{
 for(const gain of [.6,.8,1]){
  const f=occludedEye({top:27,bottom:44}),raw=new Uint8Array(f.width*f.height);
  for(let p=0;p<raw.length;p++){const v=Math.round(f.rgba[p*4]*gain);raw[p]=v;f.rgba.set([v,v,v,255],p*4);}
  const s=suggestThresholds(f.rgba,f.width,f.height,{mask:f.mask});
  assert.equal(s.darkReady,true);assert.equal(s.glintReady,true,s.reason);
  assert.ok(s.darkRange.min<=s.dark&&s.dark<=s.darkRange.max);
  assert.ok(s.darkRange.min>=8&&s.darkRange.max<=200);
  const glint=findCornealReflections(raw,f.width,f.height,{mask:f.mask,bright:s.bright,refine:true});
  assert.equal(glint.valid,true);assert.ok(Math.hypot(glint.glint.x-s.glintTarget.x,glint.glint.y-s.glintTarget.y)<2);
 }
});

test('unsupported automatic results cannot retain support metadata from prior settings',()=>{
 const f=occludedEye({glint:false}),current={dark:65,bright:225,darkRange:{min:20,max:80},glintTarget:{x:63,y:34}};
 const s=suggestThresholds(f.rgba,f.width,f.height,{mask:f.mask,current});
 assert.equal(s.glintReady,false);assert.equal(s.glintTarget,null);
 const invalid=suggestThresholds(new Uint8ClampedArray(),120,70,{current});
 assert.equal(invalid.darkRange,null);assert.equal(invalid.glintTarget,null);
});

test('dark classes beyond the slider range are not advertised as a supported cutoff',()=>{
 const f=occludedEye({top:25,bottom:45,glint:false});
 for(let p=0;p<f.width*f.height;p++){
  const old=f.rgba[p*4],v=old===15?210:old===50?240:250;
  f.rgba.set([v,v,v,255],p*4);
 }
 const s=suggestThresholds(f.rgba,f.width,f.height,{mask:f.mask,current:{dark:65,bright:225}});
 assert.equal(s.darkReady,false);assert.equal(s.darkRange,null);assert.equal(s.dark,65);
});
