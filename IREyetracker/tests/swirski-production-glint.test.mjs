import test from 'node:test';
import assert from 'node:assert/strict';
import createModule from '../wasm/swirski.js';
import {prepareSwirskiInput,decodeSwirskiEllipse} from '../swirski-core.js';
import {findCornealReflections} from '../pupil-detector.js';

const module=await createModule();
const reflectionOptions={bright:225,includeSupport:true,refine:true};

// Analytic truth is independent of either detector. Unlike the support-only
// fixtures, these use the production P1 extractor and its actual candidates.
// Scales change source raster size, exercising 384x256 -> 320x213 reduction.
function fixture({scale=1,dx=0,halo=6,kind='linear',gradient=0,iris=false,angle=0,phi=0,core=3}={}){
 const width=192*scale,height=128*scale,x=96*scale,y=64*scale,a=25*scale,b=18*scale,
  gx=(96+dx*Math.cos(phi))*scale,gy=(64+dx*Math.sin(phi))*scale,raw=new Uint8Array(width*height),rgba=new Uint8ClampedArray(width*height*4);
 for(let py=0;py<height;py++)for(let px=0;px<width;px++){
  let value=iris?(((px-x)/(45*scale))**2+((py-y)/(37*scale))**2<1?100:185):145;
  const ux=(px-x)*Math.cos(angle)+(py-y)*Math.sin(angle),uy=-(px-x)*Math.sin(angle)+(py-y)*Math.cos(angle);
  if((ux/a)**2+(uy/b)**2<1)value=25;
  value+=gradient*(px/width-.5);
  const distance=Math.hypot(px-gx,py-gy)/scale;
  if(distance<=halo){
   const glare=kind==='plateau'?190:kind==='gaussian'?
    25+210*Math.exp(-distance*distance/(2*(halo/2.8)**2)):225-40*distance/halo;
   value=Math.max(value,glare);
  }
  if(distance<=core)value=255;
  value=Math.round(Math.max(0,Math.min(255,value)));
  raw[py*width+px]=value;rgba.set([value,value,value,255],(py*width+px)*4);
 }
 return {width,height,raw,rgba,scale,truth:{x,y,a,b,gx,gy}};
}

function run(options){
 const f=fixture(options),before=f.rgba.slice(),reflections=findCornealReflections(f.raw,f.width,f.height,reflectionOptions),
  originalReflections=structuredClone(reflections),input=prepareSwirskiInput(f.rgba,f.width,f.height,
   {reflections:reflections.candidates,minRadius:7*f.scale,maxRadius:36*f.scale});
 assert.deepEqual(f.rgba,before,'Pupil preparation must not change the source image used for P1');
 assert.deepEqual(reflections,originalReflections,'Pupil preparation must not mutate measured P1 descriptors');
 const untouchedRaw=Uint8Array.from({length:f.width*f.height},(_,p)=>f.rgba[p*4]);
 assert.deepEqual(findCornealReflections(untouchedRaw,f.width,f.height,reflectionOptions),originalReflections,
  'P1 measured after pupil preparation must exactly equal P1 from the untouched image');
 const buffers=[input.gray,input.evidence,input.excluded,input.glare],pointers=buffers.map(buffer=>{
  const pointer=module._malloc(buffer.length);module.HEAPU8.set(buffer,pointer);return pointer;
 }),out=module._malloc(56);
 try{
  const status=module._swirski_detect(pointers[0],input.width,input.height,input.minRadius,input.maxRadius,out,pointers[1],pointers[2],pointers[3]),
   pupil=status===1?decodeSwirskiEllipse(module.HEAPF64.slice(out/8,out/8+7),input):null;
  return {status,pupil,reflections,truth:f.truth,scale:f.scale};
 }finally{for(const pointer of [...pointers,out])module._free(pointer);}
}

function accurateOrRejected(result,label){
 assert.ok([0,1,-4].includes(result.status),`${label}: internal failure ${result.status}`);
 if(result.status!==1)return;
 const error=Math.hypot(result.pupil.x-result.truth.x,result.pupil.y-result.truth.y)/result.scale;
 assert.ok(error<2,`${label}: accepted center error ${error.toFixed(3)} normalized px`);
 assert.ok(Math.abs(result.pupil.a-result.truth.a)/result.scale<4&&Math.abs(result.pupil.b-result.truth.b)/result.scale<4,
  `${label}: accepted semiaxes differ by at least4 normalized px`);
}

for(const scale of [1,2])test(`production P1 extraction remains safe across halo profiles at source scale ${scale}`,t=>{
 const failures=[];let accepted=0,p1=0;
 for(const dx of [0,15,25])for(const halo of [6,14,24,32])for(const kind of ['linear','plateau','gaussian']){
  const result=run({scale,dx,halo,kind}),label=`scale${scale} dx${dx} halo${halo} ${kind}`;
  try{accurateOrRejected(result,label);}catch(error){failures.push(error.message);}
  if(result.status===1)accepted++;if(result.reflections.valid)p1++;
 }
 t.diagnostic(`${accepted}/36 pupil fits accepted; ${p1}/36 original P1 measurements resolved`);
 assert.deepEqual(failures,[],failures.join('\n'));
});

test('production P1 extraction with heterogeneous iris/sclera and both illumination gradients cannot certify biased pupils',t=>{
 const failures=[];let accepted=0;
 for(const gradient of [-60,60])for(const dx of [0,15,25])for(const halo of [6,20]){
  const result=run({gradient,dx,halo,iris:true}),label=`iris gradient${gradient} dx${dx} halo${halo}`;
  try{accurateOrRejected(result,label);}catch(error){failures.push(error.message);}
  if(result.status===1)accepted++;
 }
 t.diagnostic(`${accepted}/12 heterogeneous eye fits accepted`);
 assert.deepEqual(failures,[],failures.join('\n'));
});

test('ordinary production P1 overlap remains trackable at each source scale, including a rim crossing',t=>{
 let rimAccepted=0;
 for(const scale of [1,2]){
  let accepted=0;const statuses=[];
  for(const dx of [0,15,25]){
   const result=run({scale,dx,halo:6,kind:'linear'});
   statuses.push({dx,status:result.status});
   accurateOrRejected(result,`baseline scale${scale} dx${dx}`);
   assert.equal(result.reflections.valid,true,'Baseline requires an actual measurable P1');
   if(result.status===1){accepted++;if(dx===25)rimAccepted++;}
  }
  t.diagnostic(`Baseline scale${scale}: ${JSON.stringify(statuses)}`);
  assert.equal(accepted,3,`Baseline at scale${scale} resolved only ${accepted}/3; ordinary visible pupils must not regress`);
 }
 assert.ok(rimAccepted>=1,'At least one production-extracted ordinary rim crossing must resolve');
});

for(const scale of [1,2])test(`production P1 rotated pupil and vertical glare regression at source scale ${scale}`,t=>{
 const failures=[];let accepted=0,rotatedSmallAccepted=0,p1=0;
 for(const angle of [0,.5,1.1])for(const phi of [0,Math.PI/2,Math.PI,Math.PI*1.5])for(const halo of [6,14]){
  const result=run({scale,dx:23,halo,kind:'gaussian',angle,phi,gradient:20,iris:true}),
   label=`rotated scale${scale} angle${angle} phi${phi.toFixed(3)} halo${halo}`;
  try{accurateOrRejected(result,label);}catch(error){failures.push(error.message);}
  if(result.status===1){accepted++;if(angle!==0&&halo===6)rotatedSmallAccepted++;}
  if(result.reflections.valid)p1++;
 }
 t.diagnostic(`${accepted}/24 rotated/vertical fits accepted; ${rotatedSmallAccepted}/8 rotated small-halo baselines accepted; ${p1}/24 P1 measurements resolved`);
 assert.deepEqual(failures,[],failures.join('\n'));
 assert.ok(rotatedSmallAccepted>=1,`Scale${scale} rejected every rotated small-halo baseline`);
});
