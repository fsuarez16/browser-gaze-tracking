import test from 'node:test';
import assert from 'node:assert/strict';
import {measureValidation} from '../validation-metrics.js';
const sample=(dx,dy,index=0)=>({targetIndex:index,target:{x:.5,y:.5},predicted:{x:.5+dx,y:.5+dy}});
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,`${a} != ${b}`);

test('signed bias exposes a common offset without reducing accuracy or spread',()=>{
 const m=measureValidation([sample(.03,-.04),sample(.03,-.04,1)],1000,1000,null);
 near(m.commonBiasPx.x,30);near(m.commonBiasPx.y,-40);near(m.commonBiasPx.magnitude,50);
 for(const t of m.targets){near(t.biasPx.x,30);near(t.biasPx.y,-40);near(t.accuracyPx.mean,50);assert.equal(t.precisionRmsPx,0)}
 near(m.accuracyPx.mean,50);assert.equal(m.sampleCount,2);
});

test('aggregate signed bias is sample weighted and opposite errors do not hide accuracy',()=>{
 const m=measureValidation([sample(.1,0),sample(.1,0),sample(.1,0),sample(-.1,0,1)],1000,800,null);
 near(m.commonBiasPx.x,50);near(m.commonBiasPx.magnitude,50);near(m.accuracyPx.mean,100);
 const symmetric=measureValidation([sample(.1,0),sample(-.1,0,1)],1000,800,null);
 near(symmetric.commonBiasPx.magnitude,0);near(symmetric.accuracyPx.mean,100);
});

test('signed bias retains out-of-viewport samples and ignores unresolved predictions only',()=>{
 const points=[sample(.8,.6),sample(NaN,0)];
 const m=measureValidation(points,1000,800,null);
 assert.equal(m.sampleCount,1);near(m.commonBiasPx.x,800);near(m.commonBiasPx.y,480);
 near(m.accuracyPx.mean,Math.hypot(800,480));
 assert.match(m.definitions.bias,/not a correction/);
});
