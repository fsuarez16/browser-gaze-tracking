import test from 'node:test';
import assert from 'node:assert/strict';
import {irisOutline} from '../eye-regions.js';

test('iris ring coordinates become a separate correctly scaled crop outline',()=>{
 const landmarks=[];landmarks[468]={x:.5,y:.5};
 for(const [index,x,y] of [[469,.54,.5],[470,.5,.56],[471,.46,.5],[472,.5,.44]])landmarks[index]={x,y};
 const guide=irisOutline(landmarks,468,200,100,{x:80,y:30},80);
 assert.ok(Math.abs(guide.x-20)<1e-8);assert.ok(Math.abs(guide.y-20)<1e-8);
 assert.ok(Math.abs(guide.a-8)<1e-8);assert.ok(Math.abs(guide.b-6)<1e-8);
});
test('missing or degenerate iris landmarks do not invent an iris circle',()=>{
 assert.equal(irisOutline([],468,200,100,{x:0,y:0},80),null);
 const landmarks=Array.from({length:478},()=>({x:.5,y:.5}));
 assert.equal(irisOutline(landmarks,468,200,100,{x:0,y:0},80),null);
});
