import test from 'node:test';
import assert from 'node:assert/strict';
import {fixationPlot} from '../fixation-plot.js';

test('screen plot keeps a biased tight fixation displaced from its target',()=>{
 const row={targetIndex:0,target:{x:.1,y:.1},screenGaze:[{x:.75,y:.8},{x:.75,y:.8},{x:1.1,y:.5}]};
 const svg=fixationPlot([],0,'screen',{rows:[row],viewportAspect:2});
 assert.match(svg,/translate\(111.2 55.599999999999994\)|translate\(111.2 55.6\)/);
 assert.equal(svg.match(/class="gaze-sample" cx="418.00" cy="220.80"/g)?.length,2);
 assert.match(svg,/2 on-screen estimates · 1 outside screen/);
});
