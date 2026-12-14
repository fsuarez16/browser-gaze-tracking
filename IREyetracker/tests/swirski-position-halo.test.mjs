import test from 'node:test';
import assert from 'node:assert/strict';
import createModule from '../wasm/swirski.js';
import {prepareSwirskiInput,decodeSwirskiEllipse} from '../swirski-core.js';
import {findCornealReflections} from '../pupil-detector.js';
const module=await createModule();
function fixture(iris,tx,ty){
 const width=192,height=128,px=97+(tx-.5)*28,py=64+(ty-.5)*24,raw=new Uint8Array(width*height),rgba=new Uint8ClampedArray(width*height*4);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  let v=((x-px+1)/46)**2+((y-py)/38)**2<=1?iris:165;
  if(((x-px)/24)**2+((y-py)/18)**2<=1)v=iris===45?25:20;
  if(Math.hypot(x-97,y-64)<=2)v=255;
  raw[y*width+x]=v;rgba.set([v,v,v,255],(y*width+x)*4);
 }
 const reflections=findCornealReflections(raw,width,height,{bright:225,includeSupport:true,refine:true});
 const input=prepareSwirskiInput(rgba,width,height,{reflections:reflections.candidates,minRadius:3,maxRadius:36});
 return {width,height,px,py,raw,rgba,input};
}
test('compact glint near a pupil rim cannot turn iris/sclera into a huge halo mask',()=>{
 for(const iris of [45,85])for(const ty of [.06,.94])for(const tx of [.06,.94]){
  const {input,width,height,raw}=fixture(iris,tx,ty);
  assert.ok(input.glare.reduce((sum,v)=>sum+!!v,0)<width*height*.01,'a 13-pixel glint must not obscure a quarter of this clean eye');
  assert.ok(input.excluded.reduce((sum,v)=>sum+!!v,0)<width*height*.03);
  assert.equal(input.glare[64*width+97],1,'real saturated core remains unavailable');
  assert.deepEqual(input.evidence,raw,'original image evidence stays unchanged');
 }
});
test('actual Swirski WASM tracks the dark pupil through nine screen positions with a fixed compact P1',()=>{
 for(const iris of [45,85])for(const ty of [.06,.5,.94])for(const tx of [.06,.5,.94]){
  const {input,px,py}=fixture(iris,tx,ty),arr=[input.gray,input.evidence,input.excluded,input.glare];
  const ptr=arr.map(a=>{const p=module._malloc(a.length);module.HEAPU8.set(a,p);return p;}),out=module._malloc(56);
  try{
   const status=module._swirski_detect(ptr[0],input.width,input.height,input.minRadius,input.maxRadius,out,ptr[1],ptr[2],ptr[3]);
   assert.equal(status,1,JSON.stringify({iris,tx,ty,diagnostics:Array.from({length:10},(_,i)=>module._swirski_diagnostic(i))}));
   const pupil=decodeSwirskiEllipse(module.HEAPF64.slice(out/8,out/8+7),input);
   assert.ok(Math.hypot(pupil.x-px,pupil.y-py)<1,JSON.stringify(pupil));
   assert.ok(Math.abs(pupil.a-24)<2&&Math.abs(pupil.b-18)<2,JSON.stringify(pupil));
  }finally{for(const p of [...ptr,out])module._free(p);}
 }
});
