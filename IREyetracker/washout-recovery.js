import {findLimbus,washoutBlobs} from './limbus-detector.js';
export const WASHOUT_SETTINGS=Object.freeze({minimumHistory:5,overlapThreshold:.7,minimumAreaRatio:.45,maxPredictionSeconds:.15,maxIrisSeconds:.5,maxGapSeconds:.25,source:'experimental-estimate-not-PCCR'});

// Independent constant-velocity linear Kalman equations, one axis at a time.
export class PositionKalman {
 constructor(){this.ready=false;}
 reset(){this.ready=false;}
 seed(x,y,t){if(![x,y,t].every(Number.isFinite)){this.reset();return;}this.axes=[{x,v:0,p:1,c:0,q:400},{x:y,v:0,p:1,c:0,q:400}];this.time=t;this.ready=true;}
 predict(t){
  if(!this.ready||!Number.isFinite(t)||t<this.time||t-this.time>.5){this.reset();return null;}
  const dt=t-this.time;this.time=t;
  for(const a of this.axes){a.x+=dt*a.v;a.p+=2*dt*a.c+dt*dt*a.q+400*dt**4/4;a.c+=dt*a.q+400*dt**3/2;a.q+=400*dt*dt;}
  return {x:this.axes[0].x,y:this.axes[1].x,variance:Math.max(this.axes[0].p,this.axes[1].p)};
 }
 correct(x,y,t,variance=1){
  if(![x,y,t,variance].every(Number.isFinite)||variance<=0){this.reset();return null;}
  if(!this.ready){this.seed(x,y,t);return {x,y,variance:1};}
  const prediction=this.predict(t);if(!prediction){this.seed(x,y,t);return {x,y,variance:1};}
  for(let i=0;i<2;i++){
   const a=this.axes[i],r=i?y:x,den=a.p+variance,k=a.p/den,kv=a.c/den,error=r-a.x,p=a.p,c=a.c;
   a.x+=k*error;a.v+=kv*error;a.p=Math.max(1e-6,p-k*p);a.c=c-k*c;a.q=Math.max(1e-6,a.q-kv*c);
  }
  return {x:this.axes[0].x,y:this.axes[1].x,variance:Math.max(this.axes[0].p,this.axes[1].p)};
 }
}

export class WashoutRecovery {
 constructor(){this.reset();}
 reset(){this.kalman=new PositionKalman();this.last=null;this.iris=null;this.offsets=[];this.streak=0;this.lastSearch=-Infinity;this.time=null;}
 update(d,image,mask,{timestamp,offsetX=0,offsetY=0,cameraWidth,cameraHeight,normalizationWidth,enabled=true,allowGlintProxy=false,headPose=null,irisHint=null,bright=225}={}){
  if(!enabled||d.centerMode!=='pupil'||!image||![timestamp,offsetX,offsetY,cameraWidth,cameraHeight,normalizationWidth].every(Number.isFinite)||timestamp<0||cameraWidth<=0||cameraHeight<=0||normalizationWidth<=0){this.reset();return {detection:d,mode:'off',estimate:null};}
  if(this.time!==null&&(timestamp<=this.time||timestamp-this.time>WASHOUT_SETTINGS.maxGapSeconds))this.reset();
  if(this.last&&(cameraWidth!==this.last.cameraWidth||cameraHeight!==this.last.cameraHeight||headPose&&this.last.headPose&&
   (Math.hypot(headPose.x-this.last.headPose.x,headPose.y-this.last.headPose.y)>.015||Math.abs(headPose.span/this.last.headPose.span-1)>.1)))this.reset();
  this.time=timestamp;
  const toLocal=p=>({...p,x:p.x-offsetX,y:p.y-offsetY});
  const toCamera=p=>({...p,x:p.x+offsetX,y:p.y+offsetY});
  const age=this.last?timestamp-this.last.at:Infinity;
  let prediction=this.kalman.ready?this.kalman.predict(timestamp):null;
  const previous=this.last?toLocal({...this.last.pupil,...(prediction?{x:prediction.x,y:prediction.y}:{})}):null;
  let limbus=this.iris&&timestamp-this.iris.at<.25?toLocal(this.iris):null;
  let freshLimbus=false;
  let pupil=d.rawPupil||d.pupil;
  const measured=!!(d.valid&&pupil&&d.glint);
  const shrunk=!!(pupil&&this.last&&pupil.a*pupil.b<this.last.pupil.a*this.last.pupil.b*WASHOUT_SETTINGS.minimumAreaRatio);
  if((measured||previous)&&(timestamp-this.lastSearch>=.1||!measured)){
   this.lastSearch=timestamp;
   const reference=pupil&&measured&&!shrunk?pupil:previous;
   const hint=limbus||irisHint;
   const found=findLimbus(image.data,image.width,image.height,{mask,pupil:reference,hint,bright});
   if(found){limbus=found;freshLimbus=true;this.iris={...toCamera(found),at:timestamp};}
   else limbus=null;
  }
  const irisForBlob=limbus||(this.iris&&timestamp-this.iris.at<=.15?toLocal(this.iris):null);
  const blobs=(!measured||shrunk)&&previous&&irisForBlob?washoutBlobs(image.data,image.width,image.height,{mask,bright,iris:irisForBlob,pupil:previous}):[];
  const washed=blobs.filter(b=>b.overlapEstimate>=WASHOUT_SETTINGS.overlapThreshold);
  if(measured&&!(shrunk&&washed.length>0)){
   const camera=toCamera(pupil);
   // A real saccade seeds a fresh velocity estimate; do not drag it backward.
   if(prediction&&Math.hypot(camera.x-prediction.x,camera.y-prediction.y)>pupil.b*.6)this.kalman.reset();
   this.kalman.correct(camera.x,camera.y,timestamp,1);
   this.streak++;
   this.last={at:timestamp,pupil:camera,glint:toCamera(d.glint),cameraWidth,cameraHeight,headPose};
   if(limbus&&freshLimbus){
    this.offsets.push({x:pupil.x-limbus.x,y:pupil.y-limbus.y,gx:pupil.x-d.glint.x,gy:pupil.y-d.glint.y});this.offsets=this.offsets.slice(-20);
   }
   return {detection:d,mode:'measured',limbus:freshLimbus?limbus:null,estimate:null};
  }
  const rejected=shrunk&&washed.length>0?{...d,valid:false,pupil:null,trackingCenter:null,vector:null,washoutRejectedPupil:pupil,reason:'Pupil area collapsed during a large glare overlap; current fit withheld'}:d;
  if(!this.last||this.streak<WASHOUT_SETTINGS.minimumHistory||age>WASHOUT_SETTINGS.maxIrisSeconds||washed.length!==1){
   if(age>WASHOUT_SETTINGS.maxIrisSeconds||!washed.length)this.reset();
   return {detection:rejected,mode:'unavailable',limbus,estimate:null};
  }
  const blob=washed[0],mean=key=>this.offsets.reduce((sum,o)=>sum+o[key],0)/Math.max(1,this.offsets.length);
  const offset={x:mean('x'),y:mean('y')},scatter=Math.sqrt(this.offsets.reduce((sum,o)=>sum+(o.x-offset.x)**2+(o.y-offset.y)**2,0)/Math.max(1,this.offsets.length));
  let estimate=null,source=null;
  const stableOffset=this.offsets.length>=5&&scatter<this.last.pupil.b*.2;
  if(freshLimbus&&limbus&&stableOffset){
   const center={x:limbus.x+offset.x,y:limbus.y+offset.y};
   const variance=(9+scatter*scatter)*(1+4*blob.overlapEstimate);
   const state=this.kalman.correct(center.x+offsetX,center.y+offsetY,timestamp,variance);
   estimate=toLocal(state);source='iris-offset-kalman';
  }else if(allowGlintProxy&&stableOffset&&irisForBlob&&age<=.15&&Math.hypot(mean('gx'),mean('gy'))<this.last.pupil.b*.3&&
     previous&&Math.hypot(blob.x-previous.x,blob.y-previous.y)<this.last.pupil.b*.3){
   estimate=toLocal(this.kalman.correct(blob.x+mean('gx')+offsetX,blob.y+mean('gy')+offsetY,timestamp,64));source='glint-proxy-experimental';
  }else if(prediction&&age<=WASHOUT_SETTINGS.maxPredictionSeconds){estimate=toLocal(prediction);source='kalman-prediction';}
  if(!estimate||estimate.x<0||estimate.y<0||estimate.x>=image.width||estimate.y>=image.height||Math.sqrt(estimate.variance)>this.last.pupil.b*.5)return {detection:rejected,mode:'unavailable',limbus,estimate:null};
  const confidence=Math.max(0,(source==='iris-offset-kalman'?.45:source==='kalman-prediction'?.25:.2)*(1-age/WASHOUT_SETTINGS.maxIrisSeconds));
  // A large bright blob is never reused as both pupil and P1. Only a short
  // prediction of the LAST measured compact P1 can form an estimated vector.
  const glint=toLocal(this.last.glint),vector=age<=WASHOUT_SETTINGS.maxPredictionSeconds?{x:(estimate.x-glint.x)/normalizationWidth,y:(estimate.y-glint.y)/normalizationWidth}:null;
  return {detection:rejected,mode:source,limbus,estimate:{x:estimate.x,y:estimate.y,a:this.last.pupil.a,b:this.last.pupil.b,angle:this.last.pupil.angle,
   vector,source,estimated:true,confidence,ageMs:age*1000,overlapEstimate:blob.overlapEstimate,uncertaintyPx:Math.sqrt(estimate.variance),glintPredicted:!!vector,
   notice:'Estimate only; pupil/P1 not currently measured. Excluded from calibration and accuracy.'}};
 }
}
