import {prepareSwirskiInput} from './swirski-core.js';
import {findCornealReflections} from './pupil-detector.js';
let worker=null,pending=null,sequence=0,ready=false,generation=0;
export function closeSwirski(){
 generation++;
 worker?.terminate();worker=null;ready=false;
 if(pending){clearTimeout(pending.timer);pending.reject(Error('Świrski request cancelled'));pending=null;}
}
function request(input=null){
 if(pending)return Promise.reject(Error('Świrski worker is already processing an eye frame'));
 if(!worker){
  const workerUrl=new URL('./swirski-worker.js',import.meta.url);workerUrl.searchParams.set('v','rim-evidence-6');
  const ownedWorker=new Worker(workerUrl,{type:'module'});worker=ownedWorker;
  ownedWorker.onmessage=({data})=>{if(worker!==ownedWorker||data.id!==pending?.id)return;const p=pending;pending=null;clearTimeout(p.timer);data.error?p.reject(Error(data.error)):p.resolve(data);};
  ownedWorker.onerror=()=>{if(worker!==ownedWorker)return;const p=pending;pending=null;if(p){clearTimeout(p.timer);p.reject(Error('Could not load Świrski WebAssembly. Check the wasm files and server.'));}closeSwirski();};
 }
 return new Promise((resolve,reject)=>{
  const id=++sequence,ownedWorker=worker;
  pending={id,resolve,reject,timer:setTimeout(()=>{if(worker!==ownedWorker||pending?.id!==id)return;const p=pending;pending=null;closeSwirski();p.reject(Error('Świrski worker timed out'));},input?2000:30000)};
  try{ownedWorker.postMessage({id,input},input?[input.gray.buffer,input.evidence.buffer,input.excluded.buffer,input.glare.buffer]:[]);}
  catch(error){if(worker===ownedWorker&&pending?.id===id){clearTimeout(pending.timer);pending=null;closeSwirski();}reject(error);}
 });
}
export async function loadSwirski(){if(!ready){const startedGeneration=generation;await request();if(generation!==startedGeneration||!worker)throw Error('Świrski request cancelled');ready=true;}}
export async function detectSwirskiEye(rgba,width,height,options={}){
 const raw=new Uint8Array(width*height);
 for(let i=0;i<raw.length;i++)raw[i]=Math.round(.299*rgba[i*4]+.587*rgba[i*4+1]+.114*rgba[i*4+2]);
 const reflections=options.reflectionResult||findCornealReflections(raw,width,height,{bright:options.bright,mask:options.mask,reference:options.glintReference,includeSupport:true,refine:true,roiRadius:options.p1RoiRadius,minDiameter:options.p1MinDiameter});
 const base={valid:false,confidence:0,glint:reflections.glint,glintCandidates:reflections.candidates,glintReason:reflections.reason,glintTracked:!!reflections.tracked,pupilBackend:'swirski'};
 try{
  await loadSwirski();
  const input=prepareSwirskiInput(rgba,width,height,{mask:options.mask,bright:options.bright??225,minRadius:options.swirskiMinRadius??3,maxRadius:options.swirskiMaxRadius??45,reflections:reflections.candidates});
  const {pupil,reason,elapsedMs,diagnostics,evidenceMask}=await request(input);
  const observed={...base,diagnostics,evidenceMask,detectorMs:elapsedMs};
  if(!pupil)return {...observed,reason};
  const p=Math.round(pupil.y)*width+Math.round(pupil.x);
  if(options.mask&&!options.mask[p])return {...base,reason:'Świrski pupil center is outside the visible eye'};
  const measured={...observed,pupil,threshold:pupil.threshold,confidence:pupil.score};
  if(!reflections.valid)return {...measured,reason:reflections.reason};
  const span=options.normalizationWidth??width;
  if(!Number.isFinite(span)||span<=0)return {...measured,reason:'Invalid eye normalization width'};
  return {...measured,valid:true,vector:{x:(pupil.x-reflections.glint.x)/span,y:(pupil.y-reflections.glint.y)/span},reason:'Świrski pupil + measured P1'};
 }catch(error){return {...base,reason:error.message};}
}
