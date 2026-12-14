import test from 'node:test';
import assert from 'node:assert/strict';
import {TwoLightTracker} from '../two-light-tracker.js';
import {fitTwoLightModels,predictTwoLight,summarizeLightVectors,validateTwoLight} from '../two-light-calibration.js';
import {registerEye3d,eyeSample3d,targetSlope3d} from '../eye-model-3d.js';
import {createDiagnosticRecording,appendDiagnosticFrame,replayDiagnosticFrame} from '../diagnostic-recording.js';
import {findCornealReflections,detectEye} from '../pupil-detector.js';
import {suggestThresholds} from '../thresholds.js';
import {occludedEye} from './fixtures/occluded-eye.js';
const a={x:30,y:20,area:9},b={x:50,y:20,area:9};
const observations=(glints)=>({valid:glints.length>0,glints,candidates:glints,reason:glints.length?'observed':'No compact corneal reflection'});
function warm(t){let result;for(const time of [0,50,100])result=t.update(observations([a,b]),100,60,time);assert.equal(result.valid,true,result.reason);return result;}
test('an unconfirmed false pair cannot anchor setup forever',()=>{
 const tracker=new TwoLightTracker(),wrong=[{...a,x:10},{...b,x:75}];
 tracker.update(observations(wrong),100,60,0);
 assert.equal(tracker.update(observations([a,b]),100,60,50).valid,false);
 for(const t of [100,150])assert.equal(tracker.update(observations([a,b]),100,60,t).valid,false);
 assert.equal(tracker.update(observations([a,b]),100,60,200).valid,true);
});
test('a camera stall interrupts the three-frame initial confirmation',()=>{
 const tracker=new TwoLightTracker();
 for(const time of [0,50,900,950])assert.equal(tracker.update(observations([a,b]),100,60,time).valid,false);
 assert.equal(tracker.update(observations([a,b]),100,60,1000).valid,true);
});
test('one visible moving P1 carries the hidden association window until the pair returns',()=>{
 const tracker=new TwoLightTracker();warm(tracker);
 for(let i=1;i<=5;i++){
  const result=tracker.update(observations([{...a,x:a.x+3*i}]),100,60,100+i*50);
  assert.deepEqual(result.lights.map(l=>l.id),['A']);
  assert.equal(result.glint.x,a.x+3*i);
 }
 const both=tracker.update(observations([{...b,x:65},{...a,x:45}]),100,60,400);
 assert.deepEqual(both.lights.map(l=>[l.id,l.glint.x]),[['B',65],['A',45]]);
});
test('a confirmed P1 survives an isolated stray but competing observations are withheld',()=>{
 const tracker=new TwoLightTracker();warm(tracker);
 const partial=tracker.update(observations([{...b,x:88},b]),100,60,150);
 assert.deepEqual(partial.lights.map(l=>l.id),['B']);assert.equal(partial.glint.x,b.x);
 const competing=tracker.update(observations([{...b,x:b.x+1},b]),100,60,200);
 assert.equal(competing.valid,false);assert.deepEqual(competing.lights,[]);
 const badArea=tracker.update(observations([{...a,area:100},b]),100,60,250);
 assert.equal(badArea.valid,false);
});
test('two-light acquisition requires both identities, then either measured reflection drives selection',()=>{
 const t=new TwoLightTracker();assert.equal(t.update(observations([a]),100,60,0).valid,false);t.reset();
 const both=warm(t);assert.equal(both.activeId,'A');
 const onlyB=t.update(observations([b]),100,60,150);assert.equal(onlyB.valid,true,onlyB.reason);assert.equal(onlyB.activeId,'B');assert.equal(onlyB.lights.length,1);assert.equal(onlyB.glint.x,50);
 assert.equal(t.update(observations([a,b]),100,60,200).activeId,'B','Keep the current identity while it remains visible');
 assert.equal(t.update(observations([a]),100,60,250).activeId,'A');
 const absent=t.update(observations([]),100,60,300);assert.equal(absent.valid,false);assert.equal(absent.glint,null);assert.deepEqual(absent.lights,[]);
 assert.equal(t.update(observations([b]),100,60,350).activeId,'B');
});
test('unknown, merged and additional reflections cannot silently inherit light identity',()=>{
 const t=new TwoLightTracker();warm(t);
 assert.equal(t.update(observations([{x:80,y:20,area:9}]),100,60,150).valid,false);
 assert.equal(t.update(observations([{x:40,y:20,area:18}]),100,60,200).valid,false);
 assert.equal(t.update(observations([a,b,{x:70,y:20,area:9}]),100,60,250).valid,false);
 assert.equal(t.update(observations([{...a,area:100}]),100,60,300).valid,false);
 assert.equal(t.update(observations([a,b]),100,60,-1).valid,false);
 assert.equal(t.update(observations([a]),100,60,400).valid,false,'A reset needs both identities again');
 const repeated=new TwoLightTracker();repeated.update(observations([a,b]),100,60,0);for(let i=0;i<4;i++)assert.equal(repeated.update(observations([a,b]),100,60,0).valid,false);assert.equal(repeated.confirmed,false);
 const merged=new TwoLightTracker();warm(merged);assert.equal(merged.update(observations([{x:31,y:20,area:14,support:[20*100+30,20*100+50]}]),100,60,150).valid,false,'A connected component covering both prior light positions must not become a single light');
});
test('two-light identity uses camera coordinates across eye-crop movement and scaling',()=>{
 const t=new TwoLightTracker(),old={x:.2,y:.2,w:.5,h:.5},next={x:.3,y:.25,w:.4,h:.4};
 for(const time of [0,50,100])t.update(observations([a,b]),100,60,time,old);
 const r=t.update(observations([{x:30,y:14,area:9}]),80,48,150,next);
 assert.equal(r.valid,true,r.reason);assert.equal(r.activeId,'B');
});
function eye(extra=1){const f=occludedEye({top:20,bottom:50});for(let k=0;k<extra;k++)for(let y=32;y<=34;y++)for(let x=79+k*14;x<=81+k*14;x++){const p=(y*f.width+x)*4;f.rgba[p]=f.rgba[p+1]=f.rgba[p+2]=245;}return f;}
test('two-light extraction and automatic thresholds accept a real pair but retain single-light ambiguity checks',()=>{
 const f=eye(),raw=Uint8Array.from({length:f.width*f.height},(_,i)=>f.rgba[i*4]),options={bright:225,mask:f.mask,includeSupport:true,refine:true};
 assert.equal(findCornealReflections(raw,f.width,f.height,options).valid,false);
 const pair=findCornealReflections(raw,f.width,f.height,{...options,maxGlints:2});assert.equal(pair.valid,true,pair.reason);assert.equal(pair.glints.length,2);
 const auto=suggestThresholds(f.rgba,f.width,f.height,{mask:f.mask,current:{dark:65,bright:225,lightMode:'two'}});
 assert.equal(auto.glintReady,true,auto.reason);assert.equal(auto.ambiguous,false);
 const t=new TwoLightTracker();let tracked;for(const time of [0,50,100])tracked=t.update(pair,f.width,f.height,time);
 const d=detectEye(f.rgba,f.width,f.height,{mask:f.mask,reflectionResult:tracked});assert.equal(d.valid,true,d.reason);assert.ok(d.pupil);
 const three=eye(2),threeRaw=Uint8Array.from({length:three.width*three.height},(_,i)=>three.rgba[i*4]);
 assert.equal(findCornealReflections(threeRaw,three.width,three.height,{...options,mask:three.mask,maxGlints:2}).valid,false);
});
test('separate light calibrations prevent a source-switch offset and reject insufficient coverage',()=>{
 const groups=[];
 for(const y of [.06,.5,.94])for(const x of [.06,.5,.94]){
  const lightVectors={};if(x<=.5)lightVectors.A={x:x*.1,y:y*.1};if(x>=.5)lightVectors.B={x:x*.12-.2,y:y*.1+.04};
  groups.push({target:{x,y},lightVectors});
 }
 const models=fitTwoLightModels(groups),target={x:.4,y:.7};
 for(const id of ['A','B']){const vector=id==='A'?{x:target.x*.1,y:target.y*.1}:{x:target.x*.12-.2,y:target.y*.1+.04},p=predictTwoLight(models,{valid:true,lightId:id,vector});assert.ok(Math.hypot(p.x-target.x,p.y-target.y)<.0001);}
 assert.equal(predictTwoLight(models,{valid:true,lightId:'C',vector:{x:0,y:0}}),null);
 assert.throws(()=>fitTwoLightModels(groups.slice(0,6)),/required calibration targets/);
 const samples=Array.from({length:24},()=>({lightVectors:{A:{x:.01,y:.02}}}));assert.deepEqual(Object.keys(summarizeLightVectors(samples)),['A']);
});
test('3D two-light mappings intersect the same screen target from either measured P1 feature',()=>{
 const rig={width:640,height:480,center:[320,240,0],right:[280,240,0],left:[360,240,0],span:80,rotation:[1,0,0,0,1,0,0,0,1]},center={x:280,y:240};
 const display={valid:true,mmPerCssPx:.277,viewportWidth:1920,viewportHeight:1080,viewDistanceCm:69};
 const reg=registerEye3d(Array.from({length:20},()=>({rig,center})),display),base=eyeSample3d(reg,rig,center,'pupil',{vector:{x:0,y:0}});
 const vector=(target,id)=>{const slope=targetSlope3d(reg,base,target);return {x:slope.x*.4+(id==='B'?.08:0),y:slope.y*.35};};
 const groups=[];for(const y of [.06,.5,.94])for(const x of [.06,.5,.94]){const target={x,y},lightVectors={};if(x<=.5)lightVectors.A=vector(target,'A');if(x>=.5)lightVectors.B=vector(target,'B');groups.push({target,localTarget:targetSlope3d(reg,base,target),lightVectors});}
 const models=fitTwoLightModels(groups,reg),target={x:.45,y:.65};
 for(const id of ['A','B']){const v=vector(target,id),eye3d=eyeSample3d(reg,rig,center,'pupil',{vector:v}),p=predictTwoLight(models,{valid:true,lightId:id,vector:v,eye3d});assert.ok(Math.hypot((p.x-target.x)*1920,(p.y-target.y)*1080)<1);}
});
test('dual validation independently checks both lights instead of hiding a bad secondary mapping',()=>{
 const good=[];for(let index=0;index<3;index++)for(let n=0;n<12;n++){const target={x:.2+index*.3,y:.2+index*.2};good.push({target,predicted:{...target},targetIndex:index,sequence:index*12+n});}
 assert.equal(validateTwoLight({A:good,B:good},1000,800,null,80).passed,true);
 const bad=good.map(p=>({...p,predicted:{x:p.target.x+.3,y:p.target.y}}));assert.equal(validateTwoLight({A:good,B:bad},1000,800,null,80).passed,false);
 assert.equal(validateTwoLight({A:good,B:good.slice(0,24)},1000,800,null,80).passed,false,'Two targets cannot establish secondary-light coverage');
});
test('diagnostic replay preserves a recorded unsupported two-light association',()=>{
 const f=eye(0),r=createDiagnosticRecording(),options={centerMode:'pupil',lightMode:'two',lightAssociationValid:false};
 appendDiagnosticFrame(r,{data:f.rgba,width:f.width,height:f.height},f.mask,options,{valid:false,glint:null,vector:null},{timestampMs:0,mediaTime:0});
 const replay=replayDiagnosticFrame(r.frames[0]);assert.equal(replay.result.valid,false);assert.equal(replay.result.glint,null);assert.equal(replay.result.vector,null);
});
test('one clipped refinement does not block the other independently resolved light',()=>{
 const f=eye();for(let y=30;y<=38;y++)for(let x=59;x<=67;x++)if(Math.hypot(x-63,y-34)<=3){const p=(y*f.width+x)*4;f.rgba[p]=f.rgba[p+1]=f.rgba[p+2]=255;}
 const raw=Uint8Array.from({length:f.width*f.height},(_,i)=>f.rgba[i*4]),r=findCornealReflections(raw,f.width,f.height,{mask:f.mask,bright:225,maxGlints:2,refine:true,includeSupport:true,roiRadius:3});
 assert.equal(r.valid,true,r.reason);assert.equal(r.glints.length,1);assert.ok(Math.abs(r.glints[0].x-80)<1);assert.equal(r.rejectedGlints.length,1);
});
