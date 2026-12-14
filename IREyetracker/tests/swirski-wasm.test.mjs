import test from 'node:test';
import assert from 'node:assert/strict';
import createModule from '../wasm/swirski.js';
import {prepareSwirskiInput,decodeSwirskiEllipse} from '../swirski-core.js';
const module=await createModule();
function detect({x=80,y=48,a=19,b=14,glint=false,blank=false}={}){
 const width=160,height=96,rgba=new Uint8ClampedArray(width*height*4);
 for(let j=0;j<height;j++)for(let i=0;i<width;i++){
  let v=150;if(!blank&&((i-x)/a)**2+((j-y)/b)**2<=1)v=24;
  if(glint&&Math.hypot(i-x-3,j-y)<2)v=255;
  rgba.set([v,v,v,255],(j*width+i)*4);
 }
 const input=prepareSwirskiInput(rgba,width,height,{minRadius:6,maxRadius:28}),p=module._malloc(input.gray.length),out=module._malloc(56);
 try{module.HEAPU8.set(input.gray,p);const status=module._swirski_detect(p,input.width,input.height,input.minRadius,input.maxRadius,out);return {status,pupil:status===1?decodeSwirskiEllipse(module.HEAPF64.slice(out/8,out/8+7),input):null};}
 finally{module._free(p);module._free(out);}
}
test('compiled upstream detects centered and displaced pupils, including a bright pupil hole',()=>{
 for(const options of [{},{x:55,y:43},{x:104,y:51,glint:true}]){
  const d=detect(options);assert.equal(d.status,1,JSON.stringify(options));
  assert.ok(Math.hypot(d.pupil.x-(options.x??80),d.pupil.y-(options.y??48))<2,JSON.stringify(d));
 }
});
test('compiled upstream does not report a pupil in a uniform crop and survives repeated calls',()=>{
 assert.notEqual(detect({blank:true}).status,1);
 for(let i=0;i<10;i++)assert.equal(detect().status,1);
});
