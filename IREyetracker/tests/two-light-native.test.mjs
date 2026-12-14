import test from 'node:test';
import assert from 'node:assert/strict';
import createModule from '../wasm/swirski.js';
import {findCornealReflections} from '../pupil-detector.js';
import {prepareSwirskiInput,decodeSwirskiEllipse} from '../swirski-core.js';
const native=await createModule();
test('actual native pupil fitting supports two current reflections or either reflection alone',()=>{
 for(const visible of [[true,true],[true,false],[false,true]]){
  const width=192,height=128,rgba=new Uint8ClampedArray(width*height*4),raw=new Uint8Array(width*height);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
   let v=((x-96)/46)**2+((y-64)/38)**2<1?85:165;if(((x-96)/25)**2+((y-64)/18)**2<1)v=20;
   for(let i=0;i<2;i++)if(visible[i]&&Math.hypot(x-[96,120][i],y-64)<=2)v=255;
   const p=y*width+x;raw[p]=v;rgba.set([v,v,v,255],p*4);
  }
  const reflections=findCornealReflections(raw,width,height,{maxGlints:2,includeSupport:true,refine:true});assert.equal(reflections.valid,true,reflections.reason);
  const input=prepareSwirskiInput(rgba,width,height,{reflections:reflections.candidates,minRadius:7,maxRadius:36}),buffers=[input.gray,input.evidence,input.excluded,input.glare];
  const pointers=buffers.map(v=>{const p=native._malloc(v.length);native.HEAPU8.set(v,p);return p;}),out=native._malloc(56);
  try{
   const status=native._swirski_detect(pointers[0],input.width,input.height,input.minRadius,input.maxRadius,out,pointers[1],pointers[2],pointers[3]);assert.equal(status,1,JSON.stringify(visible));
   const pupil=decodeSwirskiEllipse(native.HEAPF64.slice(out/8,out/8+7),input);assert.ok(Math.hypot(pupil.x-96,pupil.y-64)<2);
  }finally{for(const p of [...pointers,out])native._free(p);}
 }
});
