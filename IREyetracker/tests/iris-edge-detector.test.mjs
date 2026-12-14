import test from 'node:test';
import assert from 'node:assert/strict';
import {refineIrisEdges} from '../iris-edge-detector.js';
import {detectIrisFrame} from '../center-mode.js';
import {createDiagnosticRecording,appendDiagnosticFrame,replayDiagnosticFrame} from '../diagnostic-recording.js';
function fixture({x=110,y=65,a=37,b=27,angle=0,lids=100,oneSide=false,blank=false,rectangle=false,glint=true}={}){
 const width=220,height=130,rgba=new Uint8ClampedArray(width*height*4),mask=new Uint8Array(width*height),c=Math.cos(angle),s=Math.sin(angle);
 for(let yy=0;yy<height;yy++)for(let xx=0;xx<width;xx++){
  const dx=xx-x,dy=yy-y,u=dx*c+dy*s,v=-dx*s+dy*c;
  let value=165;
  if(!blank&&(rectangle?Math.abs(u)<=a&&Math.abs(v)<=b:(u/a)**2+(v/b)**2<=1))value=65;
  if(!blank&&(u/15)**2+(v/11)**2<=1)value=20;
  if(glint&&Math.hypot(xx-x-4,yy-y+2)<=2)value=255;
  if(Math.abs(dy)>lids)value=90;
  const p=yy*width+xx;mask[p]=Math.abs(dy)<=lids&&(!oneSide||dx<0)?1:0;rgba.set([value,value,value,255],p*4);
 }
 return {rgba,width,height,mask,hint:{x:x+3,y:y-2,a:a*1.04,b:b*.98,angle:angle+.03},truth:{x,y,a,b},reflections:glint?[{x:x+4,y:y-2,area:13}]:[]};
}
test('visible iris arcs correct a biased mesh seed despite natural eyelid coverage',()=>{
 for(const angle of [0,.3,-.4])for(const lids of [100,19]){
  const f=fixture({angle,lids}),e=refineIrisEdges(f.rgba,f.width,f.height,f);
  assert.ok(e,`angle${angle} lids${lids}`);assert.ok(Math.hypot(e.x-f.truth.x,e.y-f.truth.y)<1,JSON.stringify(e));
  assert.ok(Math.abs(e.a-f.truth.a)<1.5&&Math.abs(e.b-f.truth.b)<1.5,JSON.stringify(e));
  assert.equal(e.source,'pixel-iris-active-edge');assert.equal(e.predictedEvidencePoints,0);
 }
});
test('search uses fresh pixels for displaced and rotated eyes without switching to the dark pupil',()=>{
 for(const x of [75,110,145]){const f=fixture({x,angle:.45,lids:21}),e=refineIrisEdges(f.rgba,f.width,f.height,f);assert.ok(e);assert.ok(Math.hypot(e.x-x,e.y-65)<1);assert.ok(e.a>30);}
});
test('predicted geometry cannot invent an iris on a blank, rectangular or one-sided scene',()=>{
 for(const options of [{blank:true},{rectangle:true},{oneSide:true},{lids:5}]){
  const f=fixture(options);assert.equal(refineIrisEdges(f.rgba,f.width,f.height,f),null,JSON.stringify(options));
 }
 const f=fixture();assert.equal(refineIrisEdges(f.rgba,f.width,f.height,{...f,hint:null}),null);
 assert.equal(refineIrisEdges(f.rgba,NaN,f.height,f),null);
});
test('pixel iris mode uses the measured center and fresh P1, with no mesh fallback on failure',()=>{
 const f=fixture({lids:19,angle:.3}),options={mask:f.mask,irisGuide:f.hint,irisDetector:'pixel'},d=detectIrisFrame(f.rgba,f.width,f.height,options);
 assert.equal(d.valid,true,d.reason);assert.equal(d.pupil,null);assert.equal(d.centerSource,'pixel-iris-active-edge');
 assert.ok(Math.hypot(d.trackingCenter.x-f.truth.x,d.trackingCenter.y-f.truth.y)<1);
 assert.ok(Math.abs(d.vector.x-(d.trackingCenter.x-d.glint.x)/f.width)<1e-12);
 for(const variant of [{blank:true},{oneSide:true},{glint:false}]){
  const bad=fixture(variant),result=detectIrisFrame(bad.rgba,bad.width,bad.height,{...options,mask:bad.mask,irisGuide:bad.hint});
  assert.equal(result.valid,false,JSON.stringify(variant));assert.equal(result.trackingCenter,null);assert.equal(result.vector,null);
 }
});
test('diagnostic recording preserves the selected pixel iris backend during replay',()=>{
 const f=fixture({lids:19}),options={centerMode:'iris',irisDetector:'pixel',irisGuide:f.hint},result=detectIrisFrame(f.rgba,f.width,f.height,{...options,mask:f.mask});
 const record=createDiagnosticRecording();
 appendDiagnosticFrame(record,{data:f.rgba,width:f.width,height:f.height},f.mask,options,result,{timestampMs:0,mediaTime:0});
 const replay=replayDiagnosticFrame(record.frames[0]);assert.equal(replay.result.centerSource,'pixel-iris-active-edge');assert.equal(replay.result.valid,true);
 assert.ok(Math.hypot(replay.result.trackingCenter.x-result.trackingCenter.x,replay.result.trackingCenter.y-result.trackingCenter.y)<1e-9);
});
