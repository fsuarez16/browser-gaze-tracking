import test from 'node:test';
import assert from 'node:assert/strict';
import {swirskiFailureReason} from '../swirski-diagnostics.js';

const input={sx:2,sy:2,minRadius:3,maxRadius:25};
test('pupil failures distinguish localization, unavailable edges and inconsistent fits',()=>{
 const d={stage:1,edgeCount:0,excludedFraction:.72};
 assert.match(swirskiFailureReason(0,d,input),/No separable dark pupil.*6–50 source px/);
 assert.match(swirskiFailureReason(0,{...d,stage:2},input),/Dark region found/);
 assert.match(swirskiFailureReason(0,{...d,stage:3,edgeCount:7},input),/7.*72%.*overlay/);
 assert.match(swirskiFailureReason(0,{...d,stage:4},input),/Visible edges do not resolve/);
 assert.match(swirskiFailureReason(0,{...d,stage:5,edgeCount:80},input),/Pupil edges found \(80\)/);
 assert.match(swirskiFailureReason(-4,d,input),/too obscured/);
 assert.match(swirskiFailureReason(-2,d,input),/failed \(-2\)/);
});
