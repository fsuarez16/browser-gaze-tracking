import test from 'node:test';
import assert from 'node:assert/strict';
import {createDiagnosticRecording,appendDiagnosticFrame,serializeDiagnosticRecording,parseDiagnosticRecording,decodeDiagnosticFrame,replayDiagnosticFrame,DIAGNOSTIC_LIMITS} from '../diagnostic-recording.js';
import {detectEye} from '../pupil-detector.js';
import {selectTrackingCenter,detectIrisFrame} from '../center-mode.js';
import {occludedEye} from './fixtures/occluded-eye.js';
const fixture=()=>occludedEye({top:27,bottom:44});
const image=f=>({data:f.rgba,width:f.width,height:f.height});
function add(r,f,options={},timing={timestampMs:500,mediaTime:1}){
 const opts={centerMode:'pupil',normalizationWidth:f.width,...options};
 const d=opts.centerMode==='iris'?detectIrisFrame(f.rgba,f.width,f.height,{...opts,mask:f.mask}):selectTrackingCenter(detectEye(f.rgba,f.width,f.height,{...opts,mask:f.mask}),'pupil',null,opts.normalizationWidth);
 return appendDiagnosticFrame(r,image(f),f.mask,opts,d,timing);
}

test('lossless diagnostic frame round trip reproduces pixels, mask and detector output',()=>{
 const f=fixture(),r=createDiagnosticRecording({camera:'synthetic',display:{distance:60}});add(r,f);
 const saved=parseDiagnosticRecording(serializeDiagnosticRecording(r)),decoded=decodeDiagnosticFrame(saved.frames[0]);
 assert.deepEqual(decoded.image.data,f.rgba);assert.deepEqual(decoded.mask,f.mask);
 const replay=replayDiagnosticFrame(saved.frames[0]);assert.equal(replay.result.valid,true,replay.result.reason);
 assert.deepEqual(replay.comparison,{validityMatches:true,pupilCenterDifferencePx:0,glintCenterDifferencePx:0,vectorDifference:0});
 assert.equal(saved.frames[0].timestampMs,0);
});

test('per-frame options and settings are immutable and replay order independent',()=>{
 const f=fixture(),settings={camera:{width:120}},r=createDiagnosticRecording(settings),options={previous:{pupil:{x:60,y:35,a:11,b:9,angle:0}},centerMode:'pupil'};
 add(r,f,options);settings.camera.width=900;options.previous.pupil.x=2;
 add(r,occludedEye({x:78,top:27,bottom:44}),{}, {timestampMs:550,mediaTime:1.05});
 const saved=parseDiagnosticRecording(serializeDiagnosticRecording(r));assert.equal(saved.settings.camera.width,120);assert.equal(saved.frames[0].options.previous.pupil.x,60);
 assert.equal(replayDiagnosticFrame(saved.frames[1]).comparison.pupilCenterDifferencePx,0);
 assert.equal(replayDiagnosticFrame(saved.frames[0]).comparison.pupilCenterDifferencePx,0);
});

test('iris replay uses recorded fresh landmarks and P1 without pupil segmentation',()=>{
 const f=occludedEye({top:20,bottom:50,pupil:false,iris:false}),r=createDiagnosticRecording();
 add(r,f,{centerMode:'iris',irisGuide:{x:60,y:35,a:15,b:10,angle:0}});
 const result=replayDiagnosticFrame(parseDiagnosticRecording(serializeDiagnosticRecording(r)).frames[0]);
 assert.equal(result.result.valid,true,result.result.reason);assert.equal(result.result.pupil,null);assert.equal(result.comparison.vectorDifference,0);
});

test('duplicates and capture limits never append repeated or unbounded frames',()=>{
 const f=fixture(),r=createDiagnosticRecording();assert.equal(add(r,f),true);
 assert.equal(add(r,f,{}, {timestampMs:550,mediaTime:1}),false);
 assert.equal(add(r,f,{}, {timestampMs:5500,mediaTime:6}),false);assert.equal(r.complete,true);
 const many=createDiagnosticRecording();for(let i=0;i<DIAGNOSTIC_LIMITS.frames;i++)add(many,f,{}, {timestampMs:i*40,mediaTime:i/25});
 assert.equal(many.frames.length,100);assert.equal(many.complete,true);assert.equal(add(many,f,{}, {timestampMs:4100,mediaTime:4.1}),false);
 const large=occludedEye({top:27,bottom:44,scale:3}),limited=createDiagnosticRecording();
 for(let i=0;i<100&&!limited.complete;i++)add(limited,large,{}, {timestampMs:i*40,mediaTime:i/25});
 assert.ok(limited.totalPixels<=DIAGNOSTIC_LIMITS.pixels);assert.match(limited.stopReason,/Pixel/);
});

test('malformed files, unbounded options and invalid masks are rejected before replay',()=>{
 const f=fixture(),r=createDiagnosticRecording();add(r,f);const text=serializeDiagnosticRecording(r);
 const mutate=fn=>{const x=JSON.parse(text);fn(x);return JSON.stringify(x)};
 for(const bad of [
  mutate(x=>x.schema='other'),mutate(x=>x.frames[0].width=999999),mutate(x=>x.frames[0].rgba='x'),
  mutate(x=>x.frames[0].options.p1RoiRadius=999999),mutate(x=>x.frames[0].options.previous={pupil:{x:0,y:0,a:1e9,b:2,angle:0}}),
  mutate(x=>x.frames.push({...x.frames[0]})),mutate(x=>x.frames[0].timestampMs=-1),
  mutate(x=>x.frames=Array(101).fill(x.frames[0])),mutate(x=>x.frames[0].mask=btoa(String.fromCharCode(...new Uint8Array(f.width*f.height).fill(2))))
 ])assert.throws(()=>parseDiagnosticRecording(bad));
 assert.throws(()=>parseDiagnosticRecording(' '.repeat(DIAGNOSTIC_LIMITS.jsonBytes+1)));
 assert.throws(()=>createDiagnosticRecording({huge:'x'.repeat(70000)}));
});

test('replay ignores out-of-order file reads and canceled analysis results',async()=>{
 const nodes=new Map(),context={putImageData(){},beginPath(){},moveTo(){},lineTo(){},stroke(){},setLineDash(){},ellipse(){},arc(){}};
 globalThis.document={getElementById(id){if(!nodes.has(id))nodes.set(id,{disabled:false,textContent:'',value:'0',getContext:()=>context});return nodes.get(id)}};
 globalThis.window={addEventListener(){}};globalThis.ImageData=class{constructor(data,width,height){Object.assign(this,{data,width,height})}};
 const realTimeout=globalThis.setTimeout,yields=[];
 globalThis.setTimeout=(fn)=>{yields.push(fn);return yields.length};
 try{
  await import('../replay.js');
  const $=id=>document.getElementById(id),f=fixture(),one=createDiagnosticRecording(),two=createDiagnosticRecording();
  add(one,f);add(two,f);add(two,f,{}, {timestampMs:550,mediaTime:1.05});
  const single=serializeDiagnosticRecording(one),double=serializeDiagnosticRecording(two);let finishOld;
  $('replayFile').files=[{size:single.length,text:()=>new Promise(resolve=>{finishOld=resolve})}];const old=$('replayFile').onchange();
  $('replayFile').files=[{size:double.length,text:async()=>double}];await $('replayFile').onchange();finishOld(single);await old;
  assert.match($('replayStatus').textContent,/Loaded 2 /);
  const analysis=$('replayAnalyze').onclick();assert.equal($('replayFile').disabled,true);assert.equal(yields.length,1);
  // Programmatic cancellation is guarded even though the picker is disabled
  // for a normal user while analysis is in progress.
  $('replayFile').files=[{size:single.length,text:async()=>single}];await $('replayFile').onchange();yields.shift()();await analysis;
  assert.match($('replayStatus').textContent,/Loaded 1 /);assert.equal($('replayExport').disabled,true);assert.equal($('replaySummary').textContent,'');
 }finally{globalThis.setTimeout=realTimeout}
});
