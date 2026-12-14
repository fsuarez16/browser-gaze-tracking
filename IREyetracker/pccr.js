export {detectEye,median} from './pupil-detector.js';
import {median} from './pupil-detector.js';
const basis=(u,v)=>[1,u,v,u*u,u*v,v*v];
function solve(a,b){a=a.map((r,i)=>[...r,b[i]]);for(let c=0;c<b.length;c++){let p=c;for(let r=c+1;r<b.length;r++)if(Math.abs(a[r][c])>Math.abs(a[p][c]))p=r;[a[p],a[c]]=[a[c],a[p]];if(Math.abs(a[c][c])<1e-10)throw Error('Degenerate calibration');const d=a[c][c];for(let j=c;j<=b.length;j++)a[c][j]/=d;for(let r=0;r<b.length;r++)if(r!==c){const k=a[r][c];for(let j=c;j<=b.length;j++)a[r][j]-=k*a[c][j]}}return a.map(r=>r[b.length])}
function fitCandidate(samples,terms=6,checkCoverage=false){
 const mean={x:0,y:0};for(const s of samples){mean.x+=s.vector.x/samples.length;mean.y+=s.vector.y/samples.length}const scale={x:Math.sqrt(samples.reduce((s,r)=>s+(r.vector.x-mean.x)**2,0)/samples.length),y:Math.sqrt(samples.reduce((s,r)=>s+(r.vector.y-mean.y)**2,0)/samples.length)};
 const minimumScale=checkCoverage ? .003 : 1e-9;
 if(scale.x<minimumScale||scale.y<minimumScale)throw Error('Insufficient gaze variation; check pupil/glint detection');
 const correlation=samples.reduce((sum,s)=>sum+(s.vector.x-mean.x)*(s.vector.y-mean.y),0)/samples.length/scale.x/scale.y;if(checkCoverage&&Math.abs(correlation)>.97)throw Error('Calibration lacks two-dimensional coverage');
 const rows=samples.map(s=>basis((s.vector.x-mean.x)/scale.x,(s.vector.y-mean.y)/scale.y).slice(0,terms));
 // Modified Gram–Schmidt on the unregularized design. Ridge must not hide
 // an unobservable polynomial (for example all vectors lying on one circle).
 const orthogonal=[];
 for(let col=0;col<terms;col++){
  const v=rows.map(r=>r[col]),original=Math.hypot(...v);
  for(let pass=0;pass<2;pass++)for(const q of orthogonal){const projection=v.reduce((sum,value,i)=>sum+value*q[i],0);for(let i=0;i<v.length;i++)v[i]-=projection*q[i]}
  const norm=Math.hypot(...v);if(!Number.isFinite(norm)||norm<=original*.001)throw Error('Calibration design is rank deficient; repeat with broader gaze coverage');orthogonal.push(v.map(value=>value/norm));
 }
 const fit=axis=>{const a=Array.from({length:terms},()=>Array(terms).fill(0)),b=Array(terms).fill(0);rows.forEach((r,k)=>r.forEach((v,i)=>{b[i]+=v*samples[k].target[axis];r.forEach((z,j)=>a[i][j]+=v*z)}));for(let i=1;i<terms;i++)a[i][i]+=1e-4;return [...solve(a,b),...Array(6-terms).fill(0)]};
 return {mean,scale,x:fit('x'),y:fit('y')};
}
function residualMetric(viewport){
 if(viewport==='angular')return {units:'degrees',distance:(a,b)=>{
  // Slopes represent rays [x,y,-1]. Their angular separation is invariant
  // under the common head rotation used by the sphere model.
  const cross=Math.hypot(a.y-b.y,a.x-b.x,a.x*b.y-a.y*b.x);
  return Math.atan2(cross,1+a.x*b.x+a.y*b.y)*180/Math.PI;
 }};
 if(!viewport)return {x:1,y:1,units:'target-coordinate distance'};
 if(![viewport.width,viewport.height].every(v=>Number.isFinite(v)&&v>0))throw Error('Invalid calibration viewport dimensions');
 return {x:viewport.width,y:viewport.height,units:'CSS pixels'};
}
const distance=(a,b,metric)=>metric.distance?metric.distance(a,b):Math.hypot((a.x-b.x)*metric.x,(a.y-b.y)*metric.y);
const residual=(model,s,metric)=>distance(predict(model,s.vector),s.target,metric);
const rms=values=>Math.sqrt(values.reduce((sum,v)=>sum+v*v,0)/values.length);
export function fitAffineCalibration(samples,viewport=null){
 const metric=residualMetric(viewport);
 if(samples.length<6||samples.some(s=>![s?.vector?.x,s?.vector?.y,s?.target?.x,s?.target?.y].every(Number.isFinite))||new Set(samples.map(s=>`${s.target.x}/${s.target.y}`)).size<6)throw Error('Each light needs at least six distinct supported calibration targets');
 const model=fitCandidate(samples,3,true);
 const cv=rms(samples.map((s,i)=>residual(fitCandidate(samples.filter((_,j)=>i!==j),3),s,metric)));
 return {...model,modelSelection:{method:'leave-one-calibration-target-out',selected:'affine',sampleCount:samples.length,units:metric.units,affineCvRms:cv,quadraticCvRms:null}};
}
export function fitCalibration(samples,viewport=null,{heldOut=false}={}){
 const metric=residualMetric(viewport);
 if(samples.length<(heldOut?8:9)||samples.some(s=>!s?.vector||!s?.target||![s.vector.x,s.vector.y,s.target.x,s.target.y].every(Number.isFinite)))throw Error('Nine finite targets required');
 // Preserve the coverage guard before considering a simpler mapping. A ridge
 // term must not turn an unobservable calibration into an apparently valid one.
 const quadratic=fitCandidate(samples,6,true),affine=fitCandidate(samples,3);
 const crossValidation=terms=>{
  const errors=[];
  for(let i=0;i<samples.length;i++){
   try{errors.push(residual(fitCandidate(samples.filter((_,j)=>j!==i),terms),samples[i],metric));}
   catch{return null;}
  }
  return rms(errors);
 };
 const affineCv=crossValidation(3),quadraticCv=crossValidation(6);
 const xs=samples.map(s=>s.target.x),ys=samples.map(s=>s.target.y);
 const span=distance({x:Math.min(...xs),y:Math.min(...ys)},{x:Math.max(...xs),y:Math.max(...ys)},metric);
 const improvementFloor=Math.max(1e-10,span*1e-6);
 // Every fold withholds an entire calibration target. Validation targets are
 // never inputs to model selection. Prefer the lower variance affine model
 // unless the additional curvature predicts omitted targets materially better.
 const useQuadratic=quadraticCv!==null&&(affineCv===null||(quadraticCv<affineCv*.9&&affineCv-quadraticCv>improvementFloor));
 const model=useQuadratic?quadratic:affine;
 return {...model,modelSelection:{method:'leave-one-calibration-target-out',selected:useQuadratic?'quadratic':'affine',sampleCount:samples.length,units:metric.units,affineCvRms:affineCv,quadraticCvRms:quadraticCv,affineTrainingRms:rms(samples.map(s=>residual(affine,s,metric))),quadraticTrainingRms:rms(samples.map(s=>residual(quadratic,s,metric))),requiredRelativeImprovement:.1}};
}
export function predict(model,vector){const r=basis((vector.x-model.mean.x)/model.scale.x,(vector.y-model.mean.y)/model.scale.y);return{x:r.reduce((s,v,i)=>s+v*model.x[i],0),y:r.reduce((s,v,i)=>s+v*model.y[i],0)}}
export function validationSummary(points,width,height){const errors=points.map(p=>Math.hypot((p.predicted.x-p.target.x)*width,(p.predicted.y-p.target.y)*height)).sort((a,b)=>a-b);if(!errors.length)return null;return{count:errors.length,meanPx:errors.reduce((a,b)=>a+b,0)/errors.length,medianPx:median(errors),p95Px:errors[Math.ceil(errors.length*.95)-1]}}
