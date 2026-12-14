import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareSwirskiInput,decodeSwirskiEllipse} from '../swirski-core.js';
import {createDiagnosticRecording,appendDiagnosticFrame,serializeDiagnosticRecording,parseDiagnosticRecording,replayDiagnosticFrame} from '../diagnostic-recording.js';

test('native pupil and full-resolution P1 share the sampled source pixel at 2:1 decimation',()=>{
 const width=640,height=160,x=201,y=81,rgba=new Uint8ClampedArray(width*height*4);
 rgba.set([100,100,100,255],4*(y*width+x));
 const input=prepareSwirskiInput(rgba,width,height);
 assert.equal(input.evidence[40*input.width+100],100);
 const p=decodeSwirskiEllipse([100,40,12,9,0,.9,40],input);
 assert.deepEqual([p.x,p.y],[x,y]);
});

test('Świrski preprocessing masks excluded pixels and uses RGBA luminance',()=>{
 const rgba=new Uint8ClampedArray(80*40*4),mask=new Uint8Array(80*40).fill(1);rgba.set([255,0,0,255],0);mask[1]=0;
 const input=prepareSwirskiInput(rgba,80,40,{mask,maxRadius:18});
 assert.equal(input.gray[0],76);assert.equal(input.gray[1],255);
 assert.throws(()=>prepareSwirskiInput(rgba,80,40,{minRadius:20,maxRadius:10}));
});
test('Świrski ellipse rescaling retains rotated shape in original crop coordinates',()=>{
 const input=prepareSwirskiInput(new Uint8ClampedArray(601*259*4),601,259,{maxRadius:40});
 const result=decodeSwirskiEllipse([100,65,14,8,.7,.8,53],input);
 assert.ok(Math.abs(result.x-((100.5)*input.sx-.5))<1e-9);
 const area=result.a*result.b,expected=14*8*input.sx*input.sy;
 assert.ok(Math.abs(area-expected)<1e-8);assert.ok(result.a>=result.b);
 assert.throws(()=>decodeSwirskiEllipse([NaN,2,3,4,0,1,2],input));
});
test('diagnostic files retain backend and radius settings, never silently replay another algorithm',()=>{
 const record=createDiagnosticRecording(),image={width:80,height:40,data:new Uint8ClampedArray(80*40*4)};
 appendDiagnosticFrame(record,image,null,{pupilBackend:'swirski',swirskiMinRadius:4,swirskiMaxRadius:19},{pupilBackend:'swirski',valid:false});
 const parsed=parseDiagnosticRecording(serializeDiagnosticRecording(record));
 assert.equal(parsed.frames[0].options.pupilBackend,'swirski');assert.equal(parsed.frames[0].options.swirskiMaxRadius,19);
 assert.throws(()=>replayDiagnosticFrame(parsed.frames[0]),/Async/);
});

test('unclassified highlights stay excluded when a tiny source core falls between downsampled samples',()=>{
 const width=601,height=259,rgba=new Uint8ClampedArray(width*height*4);
 for(let p=0;p<width*height;p++)rgba.set([120,120,120,255],p*4);
 const x=200,y=120;rgba.set([255,255,255,255],(y*width+x)*4);
 const before=rgba.slice(),input=prepareSwirskiInput(rgba,width,height,{minRadius:3,maxRadius:40});
 assert.equal(input.excluded[Math.floor(y/input.sy)*input.width+Math.floor(x/input.sx)],1);
 assert.deepEqual(rgba,before);
});

test('unresolved large saturated regions fail explicitly instead of manufacturing a pupil',()=>{
 assert.throws(()=>prepareSwirskiInput(new Uint8ClampedArray(100*60*4).fill(255),100,60,{maxRadius:25}),/Large saturated region/);
});
