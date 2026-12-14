import test from 'node:test';
import assert from 'node:assert/strict';
import createModule from '../wasm/swirski.js';
import {prepareSwirskiInput,decodeSwirskiEllipse} from '../swirski-core.js';
const module=await createModule();

function image({contrast=35,blur=0,shape='pupil'}={}){
 const width=192,height=128;
 let gray=Float64Array.from({length:width*height},(_,p)=>{
  const x=p%width-96,y=Math.floor(p/width)-64;
  const inside=shape==='pupil'?(x/25)**2+(y/18)**2<=1:shape==='box'?Math.abs(x)<=25&&Math.abs(y)<=18:shape==='line'?Math.abs(y)<=2:false;
  return inside?60:60+contrast;
 });
 if(blur){
  const radius=Math.ceil(blur*3),kernel=Array.from({length:radius*2+1},(_,i)=>Math.exp(-.5*((i-radius)/blur)**2)),sum=kernel.reduce((a,b)=>a+b,0);
  for(let i=0;i<kernel.length;i++)kernel[i]/=sum;
  for(const horizontal of [true,false]){
   const out=new Float64Array(gray.length);
   for(let y=0;y<height;y++)for(let x=0;x<width;x++)for(let i=-radius;i<=radius;i++){
    const xx=horizontal?Math.max(0,Math.min(width-1,x+i)):x,yy=horizontal?y:Math.max(0,Math.min(height-1,y+i));
    out[y*width+x]+=gray[yy*width+xx]*kernel[i+radius];
   }
   gray=out;
  }
 }
 const rgba=new Uint8ClampedArray(width*height*4);for(let p=0;p<gray.length;p++)rgba.set([gray[p],gray[p],gray[p],255],p*4);
 return {width,height,rgba};
}

function detect(options){
 const f=image(options),input=prepareSwirskiInput(f.rgba,f.width,f.height,{minRadius:7,maxRadius:36}),
  arrays=[input.gray,input.evidence,input.excluded,input.glare],pointers=arrays.map(a=>{const p=module._malloc(a.length);module.HEAPU8.set(a,p);return p;}),out=module._malloc(56);
 try{
  const status=module._swirski_detect(pointers[0],input.width,input.height,input.minRadius,input.maxRadius,out,pointers[1],pointers[2],pointers[3]);
  return {status,pupil:status===1?decodeSwirskiEllipse(module.HEAPF64.slice(out/8,out/8+7),input):null,
   diagnostics:Array.from({length:6},(_,i)=>module._swirski_diagnostic(i))};
 }finally{for(const p of [...pointers,out])module._free(p);}
}

test('original-edge refinement measures visible low-contrast and mildly defocused pupils',()=>{
 let refined=0;
 for(const contrast of [25,35,80])for(const blur of [0,1,1.8]){
  const d=detect({contrast,blur});assert.equal(d.status,1,`contrast ${contrast}, blur ${blur}`);
  assert.ok(Math.hypot(d.pupil.x-96,d.pupil.y-64)<1,JSON.stringify(d));
  assert.ok(Math.abs(d.pupil.a-25)<2&&Math.abs(d.pupil.b-18)<2,JSON.stringify(d));
  assert.equal(d.diagnostics[0],0);assert.ok(d.diagnostics[1]>0);
  if(d.diagnostics[5]===1)refined++;
 }
 assert.ok(refined>0,'The refined-edge recovery path must actually execute');
});

test('native failure diagnostics reset after a resolved pupil and distinguish absent localization',()=>{
 assert.equal(module._swirski_abi_version(),4);
 assert.equal(detect({}).status,1);
 const blank=detect({contrast:0});assert.notEqual(blank.status,1);
 assert.equal(blank.diagnostics[0],1);assert.equal(blank.diagnostics[1],0);assert.equal(blank.diagnostics[5],0);
 assert.equal(module._swirski_diagnostic(-1),-1);
});

test('refinement does not turn rectangular or one-dimensional dark components into pupils',()=>{
 for(const shape of ['box','line'])assert.notEqual(detect({contrast:80,shape}).status,1,shape);
});
