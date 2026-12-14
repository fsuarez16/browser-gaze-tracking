const median=a=>{const s=[...a].sort((a,b)=>a-b),m=Math.floor(s.length/2);return s.length?s.length%2?s[m]:(s[m-1]+s[m])/2:null};
const mean=a=>a.length?a.reduce((a,b)=>a+b,0)/a.length:null;
const rms=a=>a.length?Math.sqrt(mean(a.map(v=>v*v))):null;
const summary=a=>a.length?{mean:mean(a),median:median(a),p95:[...a].sort((a,b)=>a-b)[Math.ceil(a.length*.95)-1]}:null;

export function displayGeometry({screenInches,viewDistanceCm,screenWidth,screenHeight,viewportWidth,viewportHeight,dpr=1}){
 const values=[screenInches,viewDistanceCm,screenWidth,screenHeight,viewportWidth,viewportHeight];
 const valid=values.every(v=>Number.isFinite(v)&&v>0)&&screenInches>=8&&screenInches<=100&&viewDistanceCm>=15&&viewDistanceCm<=300;
 return {screenInches,viewDistanceCm,screenWidth,screenHeight,viewportWidth,viewportHeight,dpr,
  valid,mmPerCssPx:valid?screenInches*25.4/Math.hypot(screenWidth,screenHeight):null,
  assumption:'Estimated visual angles: eye centered on viewport, flat display, isotropic CSS pixel pitch from full-display diagonal. No device-pixel-ratio multiplication.'};
}

export function angularDistance(a,b,g,eyeOriginMm=null){
 if(!g?.valid)return null;
 const eye=eyeOriginMm&&['x','y','z'].every(k=>Number.isFinite(eyeOriginMm[k]))&&eyeOriginMm.z>0?eyeOriginMm:{x:0,y:0,z:g.viewDistanceCm*10};
 const ray=p=>[(p.x-.5)*g.viewportWidth*g.mmPerCssPx-eye.x,(p.y-.5)*g.viewportHeight*g.mmPerCssPx-eye.y,-eye.z];
 const u=ray(a),v=ray(b),cross=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
 return Math.atan2(Math.hypot(...cross),u.reduce((s,x,i)=>s+x*v[i],0))*180/Math.PI;
}

export function measureValidation(points,width,height,geometry){
 const valid=points.filter(p=>[p.target?.x,p.target?.y,p.predicted?.x,p.predicted?.y].every(Number.isFinite));
 if(!valid.length)return null;
 const distance=(a,b)=>Math.hypot((a.x-b.x)*width,(a.y-b.y)*height);
 const signedBias=group=>{const x=mean(group.map(p=>(p.predicted.x-p.target.x)*width)),y=mean(group.map(p=>(p.predicted.y-p.target.y)*height));return {x,y,magnitude:Math.hypot(x,y)}};
 const groups=new Map();for(const p of valid){const key=p.targetIndex??`${p.target.x}/${p.target.y}`;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(p)}
 const allErrors=[],allDegrees=[],allSpreads=[],allSpreadDegrees=[],allMad=[],allSteps=[],allStepDegrees=[],targets=[];
 for(const [targetIndex,group] of groups){
  const center={x:median(group.map(p=>p.predicted.x)),y:median(group.map(p=>p.predicted.y))};
  const errors=group.map(p=>distance(p.predicted,p.target)),spreads=group.map(p=>distance(p.predicted,center));
  const degrees=geometry?.valid?group.map(p=>angularDistance(p.predicted,p.target,geometry,p.eyeOriginMm)):[];
  const spreadDegrees=geometry?.valid?group.map(p=>angularDistance(p.predicted,center,geometry,p.eyeOriginMm)):[];
  const radialMedian=median(spreads),mad=spreads.map(v=>Math.abs(v-radialMedian)),steps=[],stepDegrees=[];
  for(let i=1;i<group.length;i++){
   // Missing/invalid analyzed frames and target transitions are never bridged.
   if(!Number.isInteger(group[i].sequence)||group[i].sequence!==group[i-1].sequence+1)continue;
   steps.push(distance(group[i].predicted,group[i-1].predicted));
   if(geometry?.valid)stepDegrees.push(angularDistance(group[i].predicted,group[i-1].predicted,geometry,group[i].eyeOriginMm));
  }
  targets.push({targetIndex,target:group[0].target,count:group.length,center,biasPx:signedBias(group),accuracyPx:summary(errors),accuracyDeg:summary(degrees),precisionRmsPx:rms(spreads),precisionRmsDeg:rms(spreadDegrees),precisionRadialMadPx:median(mad),precisionS2sRmsPx:rms(steps),precisionS2sRmsDeg:rms(stepDegrees),adjacentPairs:steps.length});
  allErrors.push(...errors);allDegrees.push(...degrees);allSpreads.push(...spreads);allSpreadDegrees.push(...spreadDegrees);allMad.push(...mad);allSteps.push(...steps);allStepDegrees.push(...stepDegrees);
 }
 return {sampleCount:valid.length,commonBiasPx:signedBias(valid),eyeOriginSamples:valid.filter(p=>p.eyeOriginMm&&['x','y','z'].every(k=>Number.isFinite(p.eyeOriginMm[k]))&&p.eyeOriginMm.z>0).length,geometry:structuredClone(geometry),accuracyPx:summary(allErrors),accuracyDeg:summary(allDegrees),precisionRmsPx:rms(allSpreads),precisionRmsDeg:rms(allSpreadDegrees),precisionRadialMadPx:median(allMad),precisionS2sRmsPx:rms(allSteps),precisionS2sRmsDeg:rms(allStepDegrees),adjacentPairs:allSteps.length,targets,
  definitions:{bias:'Mean signed prediction minus target in CSS pixels; positive x is right and positive y is down. Common bias weights every resolved sample equally; opposite target errors can cancel and this is not a correction or substitute for accuracy.',accuracy:'Distance from each resolved validation sample to its target; no viewport clipping.',precision:'RMS radial spread around the coordinate-wise median within each target.',radialMad:'Median absolute deviation of radial distances, compatible with the PCA spread summary.',s2s:'RMS distance between consecutive valid analyzed samples within one target; gaps excluded.',angularGeometry:'Per-sample estimated 3D eye origin when supplied; otherwise eye centered on viewport at configured distance.',units:'CSS pixels and estimated degrees of visual angle; sample-weighted aggregates; 700 ms settling frames excluded.'}};
}
