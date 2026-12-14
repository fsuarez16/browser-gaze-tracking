import test from 'node:test';
import assert from 'node:assert/strict';
import createModule from '../wasm/swirski.js';
import {prepareSwirskiInput,decodeSwirskiEllipse} from '../swirski-core.js';

const module=await createModule();

// Fixture parameters are independent of the detector. Supports identify only
// the saturated reflection core, as the camera's bright threshold would do.
function fixture({width=192,height=128,x=96,y=64,a=25,b=18,angle=0,
 glintX=x+a,glintY=y,core=3,halo=6,blank=false,noise=0,mask=null}={}){
 const rgba=new Uint8ClampedArray(width*height*4),support=[];
 const cos=Math.cos(angle),sin=Math.sin(angle);
 for(let py=0;py<height;py++)for(let px=0;px<width;px++){
  const dx=px-x,dy=py-y,u=dx*cos+dy*sin,v=-dx*sin+dy*cos;
  let intensity=!blank&&(u/a)**2+(v/b)**2<=1?25:145;
  intensity+=noise*Math.sin(px*1.37+py*2.71);
  const distance=Math.hypot(px-glintX,py-glintY);
  if(distance<=halo)intensity=Math.max(intensity,225-40*distance/Math.max(1,halo));
  if(distance<=core){intensity=255;support.push(py*width+px);}
  intensity=Math.max(0,Math.min(255,Math.round(intensity)));
  rgba.set([intensity,intensity,intensity,255],(py*width+px)*4);
 }
 const reflections=core>0?[{x:glintX,y:glintY,area:support.length,support,
  roi:{x:Math.floor(glintX-halo-2),y:Math.floor(glintY-halo-2),w:2*halo+5,h:2*halo+5}}]:[];
 return {rgba,width,height,mask,reflections,truth:{x,y,a,b,angle}};
}

function detect(f,overrides={}){
 const input=prepareSwirskiInput(f.rgba,f.width,f.height,{mask:f.mask,
  reflections:f.reflections,minRadius:7,maxRadius:36,...overrides});
 return runNative(input);
}

function runNative(input){
 assert.equal(input.evidence?.length,input.gray.length,'Original evidence must accompany localization pixels');
 assert.equal(input.excluded?.length,input.gray.length,'Excluded evidence mask must reach the native detector');
 const glare=module._malloc(input.glare.length);module.HEAPU8.set(input.glare,glare);
 const pixels=module._malloc(input.gray.length),evidence=module._malloc(input.evidence.length),excluded=module._malloc(input.excluded.length),output=module._malloc(56);
 try{
  module.HEAPU8.set(input.gray,pixels);module.HEAPU8.set(input.evidence,evidence);module.HEAPU8.set(input.excluded,excluded);
  const status=module._swirski_detect(pixels,input.width,input.height,input.minRadius,input.maxRadius,output,evidence,excluded,glare);
  return {status,pupil:status===1?decodeSwirskiEllipse(module.HEAPF64.slice(output/8,output/8+7),input):null,input};
 }finally{for(const pointer of [pixels,evidence,excluded,glare,output])module._free(pointer);}
}

function accurateOrRejected(result,truth,label){
 assert.ok([0,1,-4].includes(result.status),`${label}: native error ${result.status}`);
 if(result.status===1){
  const error=Math.hypot(result.pupil.x-truth.x,result.pupil.y-truth.y);
  assert.ok(error<2,`${label}: biased pupil center ${error.toFixed(3)} px ${JSON.stringify(result.pupil)}`);
  assert.ok(Math.abs(result.pupil.a-truth.a)<4&&Math.abs(result.pupil.b-truth.b)<4,
   `${label}: wrong pupil size ${JSON.stringify(result.pupil)}`);
 }
}

test('glint reconstruction preserves original pixels and explicitly excludes the reconstructed neighborhood',()=>{
 const f=fixture({glintX:96,glintY:64}),before=f.rgba.slice(),input=prepareSwirskiInput(f.rgba,f.width,f.height,
  {reflections:f.reflections,minRadius:7,maxRadius:36});
 assert.deepEqual(f.rgba,before,'Preprocessing must not alter P1 source pixels');
 for(const p of f.reflections[0].support){
  assert.equal(input.evidence[p],255,'Evidence must remain original saturated pixels');
  assert.equal(input.excluded[p],1,'Every reconstructed core pixel must be excluded from fitting');
 }
 assert.ok(input.gray[64*f.width+96]<200,'Localized glint should be suppressed for pupil initialization');
 assert.equal(input.excluded[64*f.width+71],0,'A distant visible pupil boundary must retain original evidence');
});

test('compiled pupil path measures glints crossing either pupil rim without following their bright halo',t=>{
 let accepted=0;
 for(const direction of [-1,1])for(const offset of [-3,0,3]){
  const f=fixture({glintX:96+direction*(25+offset),noise:2}),result=detect(f);
  accurateOrRejected(result,f.truth,`rim ${direction}/${offset}`);
  if(result.status===1){
   accepted++;
   assert.equal(result.pupil.partial,true,'Rim-overlap fits must be labeled as partially reconstructed');
   assert.ok(Number.isFinite(result.pupil.visibleFraction)&&result.pupil.visibleFraction>0&&result.pupil.visibleFraction<1,
    'Rim-overlap diagnostics must report a partial visible boundary fraction');
  }
 }
 t.diagnostic(`${accepted}/6 ordinary rim crossings resolved`);
 assert.ok(accepted>=5,`Only ${accepted}/6 ordinary rim crossings resolved; rejecting every overlap is not a fix`);
});

test('a small saturated core with a broad halo cannot certify a displaced pupil',t=>{
 const problems=[];let accepted=0;
 for(const halo of [10,14,20,24,32])for(const offset of [0,15,22]){
  const f=fixture({glintX:96+offset,glintY:64,core:3,halo}),result=detect(f);
  try{accurateOrRejected(result,f.truth,`core3 halo${halo} offset${offset}`);}
  catch(error){problems.push(error.message);}
  if(result.status===1)accepted++;
 }
 t.diagnostic(`${accepted}/15 broad-halo cases resolved; every accepted fit must satisfy original accuracy tolerances`);
 assert.deepEqual(problems,[],problems.join('\n'));
});

test('compiled pupil path resolves a rotated pupil or rejects a diagonal rim overlap without shifting its center',()=>{
 const angle=.48,t=.65,glintX=96+25*Math.cos(t)*Math.cos(angle)-18*Math.sin(t)*Math.sin(angle),
  glintY=64+25*Math.cos(t)*Math.sin(angle)+18*Math.sin(t)*Math.cos(angle);
 const f=fixture({angle,glintX,glintY,noise:3}),result=detect(f);
 accurateOrRejected(result,f.truth,'rotated rim');
});

test('current-frame evidence follows a saccade while a stationary glint crosses the moving pupil',t=>{
 let accepted=0;
 for(const x of [69,78,96,114,123]){
  const f=fixture({x,glintX:96,glintY:64,noise:2}),result=detect(f);
  accurateOrRejected(result,f.truth,`saccade x=${x}`);
  if(result.status===1)accepted++;
 }
 t.diagnostic(`${accepted}/5 fixed-glint saccade positions resolved`);
 assert.ok(accepted>=3,`Only ${accepted}/5 saccade positions resolved`);
});

test('reconstruction cannot certify a pupil when glare hides all of its true boundary',()=>{
 const f=fixture({glintX:96,glintY:64,core:27,halo:35});
 assert.notEqual(detect(f).status,1,'A glare-filled pupil must not be certified from interpolated pixels');
});

test('even a pupil-shaped corrupted interpolation cannot create boundary evidence',()=>{
 const f=fixture({blank:true,glintX:96,glintY:64,core:27,halo:35}),input=prepareSwirskiInput(f.rgba,f.width,f.height,
  {reflections:f.reflections,minRadius:7,maxRadius:36});
 // Deliberately supply an excellent false pupil in the reconstructed area.
 // The untouched evidence image contains only uniform iris and glare.
 let painted=0;
 for(let y=0;y<input.height;y++)for(let x=0;x<input.width;x++){
  const p=y*input.width+x;
  if(input.excluded[p])input.gray[p]=145;
  if(((x-96)/25)**2+((y-64)/18)**2<=1){
   assert.equal(input.excluded[p],1,'Every forged pupil pixel must be reconstructed-only');
   input.gray[p]=25;painted++;
  }
 }
 assert.ok(painted>1000,'Fixture must contain a substantial false pupil');
 const result=runNative(input);
 assert.ok([0,-4].includes(result.status),`Forged fill was certified or crashed: status ${result.status}`);
});

test('a reflection on a uniform iris image never becomes a reconstructed pupil',()=>{
 for(const radius of [3,8,20]){
  const f=fixture({blank:true,glintX:96,glintY:64,core:radius,halo:radius+3});
  assert.notEqual(detect(f).status,1,`False pupil from reflection radius ${radius}`);
 }
});

test('an eye mask hiding all but one pupil side cannot gain evidence from excluded pixels',()=>{
 const width=192,height=128,mask=new Uint8Array(width*height);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++)if(x>=105)mask[y*width+x]=1;
 const f=fixture({width,height,mask,glintX:121,glintY:64});
 assert.notEqual(detect(f).status,1,'A single visible pupil side must not certify the hidden center');
});
