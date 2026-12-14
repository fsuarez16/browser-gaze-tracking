import test from 'node:test';
import assert from 'node:assert/strict';
import createModule from '../wasm/swirski.js';
import {prepareSwirskiInput,decodeSwirskiEllipse} from '../swirski-core.js';
import {findCornealReflections} from '../pupil-detector.js';
const native=await createModule();
function scene(theta,core,{reflectionEvidence=true}={}){
 const width=160,height=112,x=80,y=56,a=24,b=16,gx=x+a*Math.cos(theta),gy=y+b*Math.sin(theta),raw=new Uint8Array(width*height),rgba=new Uint8ClampedArray(width*height*4);
 for(let yy=0;yy<height;yy++)for(let xx=0;xx<width;xx++){
  let value=((xx-x)/42)**2+((yy-y)/34)**2<=1?95:165;
  if(((xx-x)/a)**2+((yy-y)/b)**2<=1)value=22;
  const r=Math.hypot(xx-gx,yy-gy);
  if(r<=core+2)value=Math.max(value,220-30*r/(core+2));
  if(r<=core)value=255;
  const p=yy*width+xx;raw[p]=value;rgba.set([value,value,value,255],p*4);
 }
 const reflections=findCornealReflections(raw,width,height,{bright:225,includeSupport:true,refine:true});
 const input=prepareSwirskiInput(rgba,width,height,{reflections:reflections.candidates,minRadius:4,maxRadius:34});
 const buffers=[input.gray,input.evidence,input.excluded,reflectionEvidence?input.glare:new Uint8Array(input.glare.length)],ptr=buffers.map(v=>{const p=native._malloc(v.length);native.HEAPU8.set(v,p);return p;}),out=native._malloc(56);
 try{
  const status=native._swirski_detect(ptr[0],input.width,input.height,input.minRadius,input.maxRadius,out,ptr[1],ptr[2],ptr[3]);
  const pupil=status===1?decodeSwirskiEllipse(native.HEAPF64.slice(out/8,out/8+7),input):null;
  return {status,pupil,error:pupil?Math.hypot(pupil.x-x,pupil.y-y):null,p1:reflections.valid,diagnostics:Array.from({length:10},(_,i)=>native._swirski_diagnostic(i))};
 }finally{for(const p of [...ptr,out])native._free(p);}
}
test('measured glint crossing the pupil boundary retains a current supported fit around the rim',t=>{
 const missing=[];
 for(const core of [2,3,4])for(let i=0;i<12;i++){
  const r=scene(i*Math.PI/6,core),label=`core${core} rim${i}`;
  assert.equal(r.p1,true,`${label}: requires measured P1`);
  if(r.status!==1)missing.push({label,status:r.status,diagnostics:r.diagnostics});
  else {assert.ok(r.error<2,`${label}: biased center ${r.error}`);assert.equal(r.pupil.partial,true);assert.ok(Math.abs(r.pupil.a-24)<2&&Math.abs(r.pupil.b-16)<2,`${label}: wrong pupil size`);}
 }
 t.diagnostic(`${36-missing.length}/36 rim positions measured`);
 assert.deepEqual(missing,[]);
});
test('an unexplained exclusion gap cannot enable reflection-specific arc recovery',()=>{
 const r=scene(0,4,{reflectionEvidence:false});
 assert.notEqual(r.status,1,'The same missing arc requires current reflection evidence, not merely an exclusion mask');
});
