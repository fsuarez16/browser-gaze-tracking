import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {buildFixationReview,fixationPlot,replacementSamples} from '../fixation-review.js';
const source=fs.readFileSync(new URL('../app-v2.js',import.meta.url),'utf8');
assert.ok(source.includes('ui.clearBtn.addEventListener("click",()=>clearModel())'),'clear button must resolve review-aware wrapper at click time');
assert.ok(source.includes('ui.cancelCalibration.addEventListener("click",()=>cancelSequence())'),'cancel button must resolve review-aware wrapper at click time');
const integration=source.slice(source.indexOf('// Fixation review integration:'));
const processing=source.split('\n').find(line=>line.startsWith('finishCalibration=function(state){state.phase="processing";'));
const advanceCode=source.split('\n').find(line=>line.startsWith('function advanceSequence(state){'));
function harness(){
  const elements=new Map(),element=()=>({value:'',style:{},hidden:true,listeners:{},addEventListener(type,fn){this.listeners[type]=fn},replaceChildren(...options){this.options=options}}),tasks=[];
  const ctx={buildFixationReview,fixationPlot,replacementSamples,points:Array.from({length:17},(_,i)=>[i/20,.2]),ui:{},
    model:{id:'old',validated:true},trainingSamples:[{old:true}],clickStats:{accepted:3},lastJointCvResult:{old:true},lastFittedPatchPca:{old:true},lastFittedRidgeLambda:.16,heldOutPcaOverride:null,heldOutRidgeOverride:null,reentryCorrection:{x:.1,y:0},
    innerWidth:1000,innerHeight:500,devicePixelRatio:1,geometryKey:"initial",adjustedReviewSamples:[],calibration:null,validation:null,benchmarkPerf:null,
    $:id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id)},Option:function(text,value){this.text=text;this.value=value},
    predict:()=>({x:.5,y:.5}),geometryAdjusted(samples){ctx.adjustedReviewSamples.push(...samples);return samples.map(sample=>({...sample,f:[...sample.f]}))},geometrySettingsSignature:()=>ctx.geometryKey,geometrySettingsMatch:()=>true,setStatus(text){ctx.status=text},
    beginSequence(){ctx.calibration={kind:'calibration',points:ctx.points,index:0,all:[],phase:'collecting',current:[]}},
    cancelSequence(){ctx.calibration=null;ctx.validation=null},clearModel(){ctx.model=null;ctx.trainingSamples=[]},advanceSequence(){},moveTarget(){},applyModelState(){},resetTrackingState(){},
    requestAnimationFrame(fn){tasks.push(fn)},setTimeout(fn){tasks.push(fn)},localStorage:{setItem(){},removeItem(){}},STORAGE_KEY:'calibration',
    synchronousFinishCalibration(state){ctx.lastTrained=state;ctx.model={id:'new',validated:false};ctx.trainingSamples=state.all.map(s=>({...s,adjusted:true}));ctx.lastFittedPatchPca={new:true};ctx.lastJointCvResult={new:true};ctx.clickStats={accepted:0};state.calibrationCommitted=!ctx.failTraining},
    tasks,console,SAMPLES_PER_TARGET:12,stableFixations:()=>[],clearInterval(){}
  };
  for(const id of ['calibrationLayer','calibrationTarget','calibrationTitle','calibrationProgress','clearBtn','cancelCalibration','accuracy','precision'])ctx.ui[id]=ctx.$(id);
  vm.createContext(ctx);vm.runInContext(processing+'\n'+advanceCode+'\n'+integration,ctx);
  for(const control of ['clearBtn','cancelCalibration']){const registration=source.match(new RegExp('ui\\.'+control+'\\.addEventListener\\("click",\\(\\)=>[a-zA-Z]+\\(\\)\\)'));assert.ok(registration);vm.runInContext(registration[0]+';',ctx)}
  ctx.flush=()=>{while(tasks.length)tasks.shift()()};return ctx;
}
const samples=targets=>targets.flatMap(([x,y],i)=>Array.from({length:12},(_,j)=>({x,y,f:[i+j/100,i+j/100,j/100,j/100],captureFov:43,q:1})));
const ctx=harness();ctx.beginSequence('calibration');const initial=ctx.calibration;initial.all=samples(ctx.points);ctx.finishCalibration(initial);ctx.flush();
assert.equal(ctx.lastTrained.points.length,17);assert.equal(ctx.model.id,'new');
assert.equal(ctx.adjustedReviewSamples.length,204,'review diagnostics must geometrically adjust each original sample exactly once');assert.ok(ctx.adjustedReviewSamples.every(s=>s.captureFov===43),'review adjustment must retain capture FOV');
const accepted=vm.runInContext('acceptedCalibrationSamples',ctx);assert.equal(accepted.length,204);assert.ok(accepted.every(s=>!s.adjusted),'retain original rather than geometry-adjusted samples');
const firstModel=ctx.model;ctx.ui.repeatDot.value='5';ctx.repeatSelectedFixation();assert.equal(ctx.calibration.points.length,1);
const repeat=ctx.calibration;repeat.all=samples([ctx.points[5]]).map(s=>({...s,f:s.f.map(v=>v+10)}));
ctx.finishCalibration(repeat);ctx.flush();assert.equal(ctx.lastTrained.points.length,17);assert.equal(ctx.lastTrained.all.length,204);
assert.equal(ctx.model.validated,false);assert.ok(!ctx.lastTrained.all.some(s=>s.adjusted));
const updated=vm.runInContext('acceptedCalibrationSamples',ctx);assert.deepEqual(updated.filter(s=>s.x!==ctx.points[5][0]),accepted.filter(s=>s.x!==ctx.points[5][0]));
assert.ok(updated.filter(s=>s.x===ctx.points[5][0]).every(s=>s.f[0]>=10));
const preservedModel=ctx.model,preservedSamples=vm.runInContext('acceptedCalibrationSamples',ctx),preservedPca=ctx.lastFittedPatchPca;
ctx.failTraining=true;ctx.repeatSelectedFixation();ctx.calibration.all=samples([ctx.points[5]]);ctx.finishCalibration(ctx.calibration);ctx.flush();
assert.equal(ctx.model,preservedModel,'rejected training restores working model');assert.equal(ctx.lastFittedPatchPca,preservedPca,'rejected training restores global PCA tuning state');assert.equal(vm.runInContext('acceptedCalibrationSamples',ctx),preservedSamples);
ctx.failTraining=false;
ctx.repeatSelectedFixation();const exhausted=ctx.calibration;exhausted.retries=3;exhausted.current=[];ctx.advanceSequence(exhausted);assert.equal(ctx.calibration,null);assert.equal(ctx.model,preservedModel,'retry exhaustion preserves model');assert.equal(vm.runInContext('acceptedCalibrationSamples',ctx),preservedSamples,'retry exhaustion preserves captured review data');assert.equal(ctx.tasks.length,0,'insufficient samples must not schedule training');assert.equal(ctx.ui.repeatFixation.disabled,false,'retry must be available after exhaustion');
ctx.repeatSelectedFixation();ctx.calibration.all=samples([ctx.points[5]]);ctx.finishCalibration(ctx.calibration);ctx.geometryKey='changed';ctx.flush();assert.equal(ctx.model,preservedModel,'geometry change during capture/processing must preserve model');assert.match(ctx.status,/geometry changed during calibration/);ctx.geometryKey='initial';
ctx.repeatSelectedFixation();ctx.calibration.all=samples([ctx.points[5]]);ctx.finishCalibration(ctx.calibration);ctx.innerWidth=900;ctx.flush();assert.equal(ctx.model,preservedModel,'resize during repeat must preserve model');ctx.innerWidth=1000;
ctx.repeatSelectedFixation();ctx.calibration.all=samples([ctx.points[5]]);ctx.finishCalibration(ctx.calibration);ctx.ui.cancelCalibration.listeners.click();ctx.flush();assert.equal(ctx.model,preservedModel,'cancel pending processing must not commit');
ctx.repeatSelectedFixation();ctx.calibration.all=samples([ctx.points[5]]);ctx.finishCalibration(ctx.calibration);ctx.ui.clearBtn.listeners.click();ctx.flush();assert.equal(ctx.model,null,'clear pending processing must not resurrect calibration');
assert.equal(vm.runInContext('acceptedCalibrationSamples.length',ctx),0);
console.log('fixation integration tests passed');
