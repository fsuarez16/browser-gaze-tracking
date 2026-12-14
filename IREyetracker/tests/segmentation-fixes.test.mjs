import test from 'node:test';
import assert from 'node:assert/strict';
import createModule from '../wasm/swirski.js';
import {prepareSwirskiInput,decodeSwirskiEllipse} from '../swirski-core.js';
import {findCornealReflections} from '../pupil-detector.js';
const module=await createModule();

function fixture({darkIris=false,lash=null,noPupil=false,glint=true,noise=0}={}){
 const width=192,height=128,raw=new Uint8Array(width*height),rgba=new Uint8ClampedArray(width*height*4);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  let value=((x-96)/45)**2+((y-64)/37)**2<=1?(darkIris?36:100):160;
  if(!noPupil&&((x-96)/25)**2+((y-64)/18)**2<=1)value=darkIris?28:25;
  if(lash==='vertical'&&x===96&&y>=18&&y<=49)value=25;
  if(lash==='horizontal'&&y===64&&x>=35&&x<=74)value=25;
  value+=noise*Math.sin(x*1.73+y*2.37);
  if(glint&&Math.hypot(x-100,y-61)<=2)value=255;
  raw[y*width+x]=Math.round(value);rgba.set([raw[y*width+x],raw[y*width+x],raw[y*width+x],255],(y*width+x)*4);
 }
 return {width,height,raw,rgba};
}
function detect(f){
 const reflections=findCornealReflections(f.raw,f.width,f.height,{bright:225,includeSupport:true,refine:true}),
  input=prepareSwirskiInput(f.rgba,f.width,f.height,{reflections:reflections.candidates,minRadius:7,maxRadius:36}),
  arrays=[input.gray,input.evidence,input.excluded,input.glare],pointers=arrays.map(a=>{const p=module._malloc(a.length);module.HEAPU8.set(a,p);return p;}),out=module._malloc(56);
 try{
  const status=module._swirski_detect(pointers[0],input.width,input.height,input.minRadius,input.maxRadius,out,pointers[1],pointers[2],pointers[3]);
  return {status,pupil:status===1?decodeSwirskiEllipse(module.HEAPF64.slice(out/8,out/8+7),input):null,diagnostics:Array.from({length:10},(_,i)=>module._swirski_diagnostic(i)),reflections};
 }finally{for(const p of [...pointers,out])module._free(p);}
}
function accurate(d){assert.equal(d.status,1,JSON.stringify(d));assert.ok(Math.hypot(d.pupil.x-96,d.pupil.y-64)<2,JSON.stringify(d));assert.ok(Math.abs(d.pupil.a-25)<3&&Math.abs(d.pupil.b-18)<3,JSON.stringify(d));}

test('real OpenCV dilation and Telea inpaint repair the pupil hole without modifying P1 input',()=>{
 const f=fixture(),before=f.raw.slice(),mask=Uint8Array.from(f.raw,v=>v>=225?1:0),
  arrays=[f.raw,mask],ptr=arrays.map(a=>{const p=module._malloc(a.length);module.HEAPU8.set(a,p);return p;}),out=module._malloc(f.raw.length);
 try{
  const count=module._swirski_inpaint(ptr[0],f.width,f.height,ptr[1],out),fixed=module.HEAPU8.slice(out,out+f.raw.length);
  assert.ok(count>mask.reduce((a,b)=>a+b,0),'The inpaint mask must be dilated');
  assert.ok(fixed[61*f.width+100]<60);assert.equal(fixed[10*f.width+10],f.raw[10*f.width+10]);
  assert.deepEqual(module.HEAPU8.slice(ptr[0],ptr[0]+f.raw.length),before);
 }finally{for(const p of [...ptr,out])module._free(p);}
});

test('CLAHE gradients separate a pupil only eight intensity levels darker than the iris',()=>{
 for(const glint of [false,true]){
  const f=fixture({darkIris:true,glint,noise:.5}),before=f.rgba.slice(),d=detect(f);accurate(d);
  assert.equal(d.diagnostics[7],1);assert.equal(d.diagnostics[8],0,'This must succeed in the enhanced pass, not the legacy fallback');
  assert.ok(d.diagnostics[9]<15);assert.deepEqual(f.rgba,before);
 }
});

test('directional opening plus contour RANSAC retain the pupil with attached thin eyelashes',()=>{
 for(const lash of ['horizontal','vertical'])accurate(detect(fixture({lash})));
});

test('enhancement cannot create an inner pupil from an iris-only image or noise',()=>{
 assert.notEqual(detect(fixture({noPupil:true})).status,1);
 const width=192,height=128;
 for(let seed=1;seed<=3;seed++){
  let state=seed;const raw=new Uint8Array(width*height),rgba=new Uint8ClampedArray(raw.length*4);
  for(let p=0;p<raw.length;p++){state=(Math.imul(state,1664525)+1013904223)>>>0;raw[p]=110+(state%17)-8;rgba.set([raw[p],raw[p],raw[p],255],p*4);}
  assert.notEqual(detect({width,height,raw,rgba}).status,1);
 }
});
