import {fitCalibration,predict,median} from './pccr.js';
import {fitEyeModel3d,predictEyeModel3d} from './eye-model-3d.js';
import {angularDistance} from './validation-metrics.js';

export function pairedModels(groups,registration,geometry,heldOut=false){
 const viewport={width:geometry.viewportWidth,height:geometry.viewportHeight};
 const models={errors:{}};
 try{models.two=fitCalibration(groups.map(g=>({target:g.target,vector:g.vector2d})),viewport,{heldOut});}
 catch(e){models.errors.two=e.message;}
 try{models.three=fitEyeModel3d(groups,registration,{heldOut});}
 catch(e){models.errors.three=e.message;}
 return models;
}

export function pairPredictions(models,frame){
 const two=models?.two&&frame.vector2d?predict(models.two,frame.vector2d):null;
 const three=models?.three&&frame.eye3d?.valid?predictEyeModel3d(models.three,frame.eye3d):null;
 return {two,three};
}

export function reviewCalibration(groups,registration,geometry){
 const models=pairedModels(groups,registration,geometry);
 if(!models.two&&!models.three)throw Error(Object.values(models.errors).join(' / '));
 const rows=groups.map((g,index)=>{
  const fold=pairedModels(groups.filter((_,i)=>i!==index),registration,geometry,true);
  const reason=Object.entries(fold.errors).map(([key,error])=>(key==='two'?'2D':'3D')+' fold: '+error).join(' ');
  const errors={two:[],three:[]},coverage={two:0,three:0,total:g.trace.length};
  const predictions={two:[],three:[]};
  for(const frame of g.trace){
   const {two,three}=pairPredictions(fold,frame);
   if(two)coverage.two++;if(three)coverage.three++;
   for(const [key,p] of Object.entries({two,three})){
    if(Number.isFinite(p?.x)&&Number.isFinite(p?.y))predictions[key].push({x:p.x,y:p.y});
   }
   if(!two||!three)continue;
   for(const [key,p] of Object.entries({two,three}))errors[key].push(angularDistance(p,g.target,geometry,three.screenEyeOriginMm));
  }
  const rms=a=>a.length?Math.sqrt(a.reduce((s,x)=>s+x*x,0)/a.length):null;
  const vectors=g.trace.map(f=>f.rawVector).filter(Boolean);
  let spread=null;
  if(vectors.length){const x=median(vectors.map(v=>v.x)),y=median(vectors.map(v=>v.y));spread=rms(vectors.map(v=>Math.hypot(v.x-x,v.y-y)));}
  return {targetIndex:index,target:g.target,two:rms(errors.two),three:rms(errors.three),paired:errors.two.length,coverage,spread,reason,predictions};
 });
 const score=key=>rows.every(r=>Number.isFinite(r[key]))?Math.sqrt(rows.reduce((s,r)=>s+r[key]**2,0)/rows.length):null;
 const scores={two:score('two'),three:score('three')};
 const selected=models.two&&(!models.three||(scores.two!==null&&scores.three!==null&&scores.two<scores.three))?'two':'three';
 const ranked=rows.filter(r=>r[selected]!==null).sort((a,b)=>b[selected]-a[selected]);
 return {models,rows:rows.map(({predictions,...row})=>({...row,screenGaze:predictions[selected]})),
  viewportAspect:geometry.viewportWidth/geometry.viewportHeight,scores,selected,worst:ranked[0]?.targetIndex??null};
}
