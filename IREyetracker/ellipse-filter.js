import {EyeLocalDirectionFilter} from './eye-model-3d.js';

// Independent implementation of the Casiez/Roussel/Vogel One-Euro equations.
// Units: center in camera-width fractions, axes in log camera-width fractions,
// angle in radians. Time is the capture timestamp in seconds, not render time.
const alpha=(cutoff,dt)=>1/(1+1/(2*Math.PI*cutoff*dt));
export const ELLIPSE_FILTER_SETTINGS=Object.freeze({algorithm:'one-euro',centerMinCutoff:2,centerBeta:60,axesMinCutoff:1.5,axesBeta:2,
 angleMinCutoff:2,angleBeta:.7,derivativeCutoff:1,maxGapSeconds:.25,jumpMinCameraFraction:.002,jumpMinorAxisFraction:.4,
 units:'camera-width fractions, log normalized semiaxes, radians; capture seconds'});
class OneEuro {
 constructor(minCutoff,beta){this.minCutoff=minCutoff;this.beta=beta;this.previous=null;this.value=null;this.derivative=0;}
 step(value,dt){
  if(this.previous===null){this.previous=this.value=value;return value;}
  const derivative=(value-this.previous)/dt,ad=alpha(ELLIPSE_FILTER_SETTINGS.derivativeCutoff,dt);
  this.derivative+=ad*(derivative-this.derivative);
  const a=alpha(this.minCutoff+this.beta*Math.abs(this.derivative),dt);
  this.value+=a*(value-this.value);this.previous=value;return this.value;
 }
}
const wrapAngle=a=>((a+Math.PI/2)%Math.PI+Math.PI)%Math.PI-Math.PI/2;
export class EllipseFilter {
 constructor(){this.featureFilter=new EyeLocalDirectionFilter();this.reset();}
 reset(){this.featureFilter.reset();const s=ELLIPSE_FILTER_SETTINGS;this.state=null;this.filters=[new OneEuro(s.centerMinCutoff,s.centerBeta),new OneEuro(s.centerMinCutoff,s.centerBeta),new OneEuro(s.axesMinCutoff,s.axesBeta),new OneEuro(s.axesMinCutoff,s.axesBeta),new OneEuro(s.angleMinCutoff,s.angleBeta)];}
 update(pupil,timestamp,{offsetX=0,offsetY=0,cameraWidth,cameraHeight}={}){
  if(!pupil||![pupil.x,pupil.y,pupil.a,pupil.b,pupil.angle,timestamp,offsetX,offsetY,cameraWidth,cameraHeight].every(Number.isFinite)||
     pupil.a<=0||pupil.b<=0||cameraWidth<=0||cameraHeight<=0){this.reset();return null;}
  let {a,b,angle}=pupil;if(a<b){[a,b]=[b,a];angle+=Math.PI/2;}
  const x=(offsetX+pupil.x)/cameraWidth,y=(offsetY+pupil.y)/cameraWidth;
  const state=this.state,dt=state?timestamp-state.timestamp:0;
  const jumpThreshold=Math.max(ELLIPSE_FILTER_SETTINGS.jumpMinCameraFraction,ELLIPSE_FILTER_SETTINGS.jumpMinorAxisFraction*Math.min(a,b)/cameraWidth);
  const discontinuity=!state||dt<=0||dt>ELLIPSE_FILTER_SETTINGS.maxGapSeconds||state.width!==cameraWidth||state.height!==cameraHeight||
   Math.hypot(x-state.rawX,y-state.rawY)>jumpThreshold||Math.abs(Math.log(a/state.a))>Math.log(1.8)||Math.abs(Math.log(b/state.b))>Math.log(1.8);
  if(discontinuity)this.reset();
  const old=this.state;
  if(old){angle=old.angle+wrapAngle(angle-old.angle);if(a/b<1.08)angle=old.angle;}
  const values=[x,y,Math.log(a/cameraWidth),Math.log(b/cameraWidth),angle],filtered=values.map((v,i)=>this.filters[i].step(v,dt||1/30));
  this.state={timestamp,rawX:x,rawY:y,a,b,angle:filtered[4],width:cameraWidth,height:cameraHeight};
  let fa=Math.exp(filtered[2])*cameraWidth,fb=Math.exp(filtered[3])*cameraWidth,theta=filtered[4];
  if(fa<fb){[fa,fb]=[fb,fa];theta+=Math.PI/2;}
  return {...pupil,x:filtered[0]*cameraWidth-offsetX,y:filtered[1]*cameraWidth-offsetY,
   a:fa,b:fb,angle:wrapAngle(theta),filtered:true};
 }
}

export function stabilizePupilDetection(detection,filter,{enabled=false,filterFeature=true,timestamp,offsetX=0,offsetY=0,cameraWidth,cameraHeight,normalizationWidth}={}){
 const d=detection;
 if(!enabled||!d.valid||!d.glint||!d.vector||!Number.isFinite(normalizationWidth)||normalizationWidth<=0){filter.reset();return d;}
 let result=d;
 if(d.centerMode==='pupil'){
  const pupil=filter.update(d.pupil,timestamp,{offsetX,offsetY,cameraWidth,cameraHeight});
  if(!pupil)return {...d,valid:false,vector:null,reason:'Invalid current pupil measurement for temporal filtering'};
  result={...d,rawPupil:{...d.pupil},pupil,trackingCenter:{x:pupil.x,y:pupil.y},pupilFilter:'one-euro'};
 }
 // Both endpoints must come from the same exposure. Subtracting today's P1
 // from a lagging pupil overlay introduces a gaze shift during head motion.
 const rawVector={...d.vector};
 if(!filterFeature)return {...result,rawVector};
 const sample=filter.featureFilter.update({valid:true,feature:rawVector,directionFrame:'camera'},timestamp);
 return {...result,rawVector,vector:sample.valid?sample.feature:null,valid:sample.valid,
  featureFilter:sample.featureFilter,reason:sample.valid?result.reason:sample.reason};
}
