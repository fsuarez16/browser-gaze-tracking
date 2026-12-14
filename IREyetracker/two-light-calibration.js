import {fitCalibration,fitAffineCalibration,predict,median} from './pccr.js';
import {fitEyeModel3d,predictEyeModel3d} from './eye-model-3d.js';
import {measureValidation} from './validation-metrics.js';
export function summarizeLightVectors(samples){
 const out={};
 for(const id of ['A','B']){
  const vectors=samples.map(s=>s.lightVectors?.[id]).filter(v=>v&&[v.x,v.y].every(Number.isFinite));
  if(vectors.length<12)continue;
  const center={x:median(vectors.map(v=>v.x)),y:median(vectors.map(v=>v.y))};
  if(vectors.every(v=>Math.hypot(v.x-center.x,v.y-center.y)<=.012))out[id]=center;
 }
 return out;
}
export function fitTwoLightModels(groups,registration=null,viewport=null){
 const models={};
 for(const id of ['A','B']){
  const observed=groups.filter(g=>g.lightVectors?.[id]).map(g=>({...g,vector:g.lightVectors[id]}));
  if(observed.length<6)throw Error(`Light ${id}: ${observed.length}/6 required calibration targets supported. Keep each light visible at more target positions and recalibrate`);
  models[id]=registration?fitEyeModel3d(observed,registration,{affine:observed.length<9}):observed.length>=9?fitCalibration(observed,viewport):fitAffineCalibration(observed,viewport);
  models[id].p1LightId=id;
 }
 return models;
}
export function predictTwoLight(models,d){
 const model=models?.[d?.lightId];
 if(!model||!d.valid||model.p1LightId!==d.lightId)return null;
 return model.kind==='eye-sphere-3d'?predictEyeModel3d(model,d.eye3d):predict(model,d.vector);
}
export function validateTwoLight(points,width,height,geometry,threshold){
 const lights={};
 for(const id of ['A','B']){
  const metrics=measureValidation(points?.[id]||[],width,height,geometry);
  const passed=!!metrics&&metrics.sampleCount>=24&&metrics.targets.length>=3&&metrics.accuracyPx.mean<=threshold&&metrics.accuracyPx.p95<=threshold*2;
  lights[id]={metrics,passed};
 }
 return {lights,passed:lights.A.passed&&lights.B.passed,requirements:{minimumSamples:24,minimumTargets:3,meanPx:threshold,p95Px:threshold*2}};
}
