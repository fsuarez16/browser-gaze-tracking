import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as Core from '../gaze-core.js';

const source=fs.readFileSync(new URL('../app-v2.js',import.meta.url),'utf8');
const geometryCode=source.slice(source.indexOf('function metricGeometry()'),source.indexOf('function geometrySettingsSignature()'));
const evaluationCode=source.slice(source.indexOf('const approximateFinishValidation=finishValidation;'),source.indexOf('// Fixation review integration:'));
function harness(){
  const model={mapQuality:1,validated:false,validationHomography:[1,0,.1,0,1,0,0,0]};
  const ctx={Core,model,innerWidth:1000,innerHeight:500,screen:{width:2000,height:1000},devicePixelRatio:1,
    ui:{viewDistance:{value:60},screenInches:{value:24},accuracy:{},precision:{},calibrationLayer:{}},
    distanceSource:'manual',selectedCameraDistanceMm:null,physicalScreenCalibration:null,
    validPhysicalScale:()=>false,clamp:(v,a,b)=>Math.max(a,Math.min(b,v)),mean:a=>a.reduce((s,v)=>s+v,0)/(a.length||1),median:a=>[...a].sort((a,b)=>a-b)[Math.floor(a.length/2)]||0,
    geometryKey:'initial',geometrySettingsSignature:()=>ctx.geometryKey,geometrySettingsMatch:()=>true,
    predict:()=>Core.applyHomography({x:.5,y:.5},model.validationHomography),
    benchmarkHistory:[],benchmarkPerf:{},BENCHMARK_KEY:'benchmarks',localStorage:{setItem(){}},
    applyModelState(){},updateBenchmarkSummary(){},setStatus(text){ctx.status=text},console:{error(){}},
    finishValidation(){ctx.benchmarkHistory.push({metrics:{processingMsMean:7},assumptions:{},pass:{accuracy:true,processedFpsMean:true,processedFpsStable:true,map:true,overall:true}});ctx.benchmarkPerf=null}
  };
  vm.createContext(ctx);vm.runInContext(geometryCode+'\n'+evaluationCode,ctx);return ctx;
}
const ctx=harness(),geometry=ctx.metricGeometry();
assert.ok(Math.abs(geometry.widthMm-(24*25.4*1000/Math.hypot(2000,1000)))<1e-9,'screen diagonal must be scaled to browser viewport');
const state={kind:'validation',points:[[.6,.5]],all:[{f:[],x:.6,y:.5}]};
const mapBefore=JSON.stringify(ctx.model.validationHomography);
ctx.finishValidation(state);
assert.equal(ctx.model.validation.px,0,'evaluation must include existing validation homography');
assert.equal(JSON.stringify(ctx.model.validationHomography),mapBefore,'validation must not refit or replace the mapping');
assert.equal(ctx.model.validated,true);
ctx.physicalScreenCalibration={pxPerMm:4};ctx.validPhysicalScale=()=>true;ctx.distanceSource='camera';ctx.selectedCameraDistanceMm=725;
ctx.predict=()=>({x:.8,y:.5});ctx.benchmarkPerf={};ctx.finishValidation({...state,kind:'benchmark'});
const record=ctx.benchmarkHistory.at(-1);
assert.ok(Math.abs(record.metrics.accuracyPxMean-200)<1e-9);
assert.equal(record.metrics.processingMsMean,7,'preserve measured benchmark performance');
assert.equal(record.assumptions.screenGeometry.distanceMm,725,'use captured camera distance');
assert.equal(record.assumptions.screenGeometry.pxPerMm,4,'use card-calibrated scale');
assert.ok(Math.abs(record.metrics.estimatedDegrees-Core.angularErrorDegrees({x:.8,y:.5},{x:.6,y:.5},250,125,725))<1e-9);
ctx.predict=()=>({x:NaN,y:.5});ctx.finishValidation(state);
assert.match(ctx.status,/invalid gaze prediction/);
ctx.predict=()=>({x:.6,y:.5});ctx.Core={...Core,angularErrorDegrees:()=>NaN};ctx.finishValidation(state);
assert.match(ctx.status,/invalid visual angle/,'nonfinite angles must fail instead of averaging an empty list to zero');
const exactDistance=harness();vm.runInContext(source.slice(source.indexOf('function geometrySettingsSignature()'),source.indexOf('function geometrySettingsMatch()')),exactDistance);
const distanceSnapshot={...state,evaluationGeometrySignature:exactDistance.geometrySettingsSignature()};exactDistance.ui.viewDistance.value=61;exactDistance.finishValidation(distanceSnapshot);assert.match(exactDistance.status,/geometry changed during evaluation/,'a 10 mm distance change must invalidate evaluation');
const changed=harness(),snapshot={...state,evaluationGeometrySignature:'initial',evaluationViewport:{width:1000,height:500,dpr:1}};
changed.geometryKey='changed';changed.finishValidation(snapshot);assert.match(changed.status,/geometry changed during evaluation/);assert.equal(changed.model.validated,false);
const resized=harness();resized.innerWidth=800;resized.finishValidation(snapshot);assert.match(resized.status,/geometry changed during evaluation/);
const stale=harness();stale.model.physicalGeometryStale=true;stale.finishValidation(state);assert.match(stale.status,/geometry changed during evaluation/);
const mismatched=harness();mismatched.geometrySettingsMatch=()=>false;mismatched.finishValidation(state);assert.match(mismatched.status,/geometry changed during evaluation/);
console.log('evaluation regression tests passed');

