// Face-anchored eye origin and camera-relative measured PCCR angular calibration.
// Legacy head-local sphere direction is retained for explicit comparison tests.
// Camera coordinates: +x image right, +y image down, +z away from camera; mm.
import {fitCalibration,fitAffineCalibration,predict} from './pccr.js';
export const EYE_3D_DEFAULTS=Object.freeze({directionModel:'pccr',ipdMm:63,radiusMm:12,horizontalFovDeg:0,cameraOffsetXmm:0,cameraOffsetYmm:0,maxRotationDeg:30,maxTranslationMm:120,minDepthRatio:.75,maxDepthRatio:1.3});
export const EYE_3D_FILTER_SETTINGS=Object.freeze({source:'direction-frame-one-euro',minCutoff:2,beta:60,derivativeCutoff:1,maxGapSeconds:.25,jumpSlope:.1});
export class EyeLocalDirectionFilter {
 constructor(){this.reset();}
 reset(){this.state=null;}
 update(sample,time,enabled=true){
  if(!sample?.valid){this.reset();return sample;}
  const raw={...sample.feature};
  if(![raw.x,raw.y,time].every(Number.isFinite)){this.reset();return {...sample,valid:false,reason:'Invalid 3D eye feature timestamp/value'};}
  if(!enabled){this.reset();return {...sample,rawFeature:raw,featureFilter:'off'};}
  const c=EYE_3D_FILTER_SETTINGS,frame=sample.directionFrame||'head-local',source=frame==='camera'?'camera-pccr-one-euro':'head-local-one-euro',old=this.state,dt=old?time-old.time:0;
  if(!old||old.frame!==frame||dt<=0||dt>c.maxGapSeconds||Math.hypot(raw.x-old.raw.x,raw.y-old.raw.y)>c.jumpSlope){
   this.state={time,frame,raw,value:{...raw},derivative:{x:0,y:0}};
   return {...sample,rawFeature:raw,feature:{...raw},featureFilter:source};
  }
  const alpha=cutoff=>1/(1+1/(2*Math.PI*cutoff*dt)),derivative={},value={};
  for(const key of ['x','y']){derivative[key]=old.derivative[key]+alpha(c.derivativeCutoff)*((raw[key]-old.raw[key])/dt-old.derivative[key]);value[key]=old.value[key]+alpha(c.minCutoff+c.beta*Math.abs(derivative[key]))*(raw[key]-old.value[key]);}
  this.state={time,frame,raw,value,derivative};return {...sample,rawFeature:raw,feature:value,featureFilter:source};
 }
}
const add=(a,b)=>a.map((v,i)=>v+b[i]),sub=(a,b)=>a.map((v,i)=>v-b[i]),scale=(a,k)=>a.map(v=>v*k);
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),norm=a=>Math.hypot(...a),unit=a=>norm(a)>1e-9?scale(a,1/norm(a)):null;
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const mul=(m,v)=>[dot(m.slice(0,3),v),dot(m.slice(3,6),v),dot(m.slice(6,9),v)];
const transpose=m=>[m[0],m[3],m[6],m[1],m[4],m[7],m[2],m[5],m[8]];
const finite=a=>Array.isArray(a)&&a.every(Number.isFinite);
const median=a=>{const s=[...a].sort((a,b)=>a-b);return s[Math.floor(s.length/2)];};
function axesMatrix(x,y){
 x=unit(x);if(!x)return null;y=unit(sub(y,scale(x,dot(x,y))));if(!y)return null;
 const z=unit(cross(x,y));return z?[x[0],y[0],z[0],x[1],y[1],z[1],x[2],y[2],z[2]]:null;
}
export function validRotation(m){
 if(!finite(m)||m.length!==9)return false;
 const rows=[m.slice(0,3),m.slice(3,6),m.slice(6,9)];
 return rows.every(r=>Math.abs(norm(r)-1)<.005)&&Math.abs(dot(rows[0],rows[1]))<.005&&Math.abs(dot(rows[0],rows[2]))<.005&&Math.abs(dot(rows[1],rows[2]))<.005&&dot(rows[0],cross(rows[1],rows[2]))>.995;
}
export function buildHeadRig(landmarks,width,height){
 if(![width,height].every(v=>Number.isFinite(v)&&v>0))return null;
 const ids=[33,133,362,263,10,152];
 if(ids.some(i=>![landmarks?.[i]?.x,landmarks?.[i]?.y,landmarks?.[i]?.z].every(Number.isFinite)))return null;
 const p=i=>[landmarks[i].x*width,landmarks[i].y*height,landmarks[i].z*width];
 const right=scale(add(p(33),p(133)),.5),left=scale(add(p(362),p(263)),.5),center=scale(add(right,left),.5);
 const rotation=axesMatrix(sub(left,right),sub(p(152),p(10))),span=norm(sub(left,right));
 if(!validRotation(rotation)||rotation[8]<.4||span<24||span>width*.85)return null;
 return {center,right,left,rotation,span,width,height,source:'face-landmark-3d-rig'};
}
export function screenGeometry3d(display,config={}){
 const c={...EYE_3D_DEFAULTS,...config};
 if(!display?.valid||![display.mmPerCssPx,display.viewportWidth,display.viewportHeight,display.viewDistanceCm].every(v=>Number.isFinite(v)&&v>0))throw Error('Enter valid screen size and eye-to-screen distance before 3D registration');
 if(!['pccr','sphere'].includes(c.directionModel)||!Object.entries(c).filter(([key])=>key!=='directionModel').every(([,value])=>Number.isFinite(value))||c.ipdMm<45||c.ipdMm>80||c.radiusMm<8||c.radiusMm>15||c.horizontalFovDeg!==0&&(c.horizontalFovDeg<5||c.horizontalFovDeg>120)||Math.abs(c.cameraOffsetXmm)>1000||Math.abs(c.cameraOffsetYmm)>1000)throw Error('Invalid 3D camera/eye settings');
 return {cameraToScreenX:-1,widthMm:display.viewportWidth*display.mmPerCssPx,heightMm:display.viewportHeight*display.mmPerCssPx,distanceMm:display.viewDistanceCm*10,config:c};
}
const headCenter=(rig,depth,focal)=>[(rig.center[0]-rig.width/2)*depth/focal,(rig.center[1]-rig.height/2)*depth/focal,depth];
const pixelRay=(point,width,height,focal)=>unit([(point.x-width/2)/focal,(point.y-height/2)/focal,1]);
export function registerEye3d(samples,display,config={},side='right',centerMode='pupil'){
 const screen=screenGeometry3d(display,config),c=screen.config;
 if(!['pupil','iris'].includes(centerMode))throw Error('Unknown 3D tracking center');
 samples=samples.map(s=>({...s,pupil:s?.center||s?.pupil}));
 if(samples.some(s=>s.centerMode&&s.centerMode!==centerMode))throw Error('Tracking center changed during 3D registration');
 const centerSource=samples[0]?.centerSource||(centerMode==='iris'?'mediapipe-iris-landmarks':'pixel-pupil');
 if(samples.some(s=>s.centerSource&&s.centerSource!==centerSource))throw Error('Tracking center source changed during 3D registration');
 if(!['right','left'].includes(side)||samples.length<12)throw Error('Hold the center target for at least 12 supported 3D registration frames');
 if(samples.some(s=>!s?.rig||!validRotation(s.rig.rotation)||![s.pupil?.x,s.pupil?.y].every(Number.isFinite)))throw Error('Fresh face and selected eye-center measurements are required for 3D registration');
 const first=samples[0].rig;
 if(samples.some(s=>s.rig.width!==first.width||s.rig.height!==first.height))throw Error('Camera dimensions changed during 3D registration');
 const rig={...first,center:first.center.map((_,i)=>median(samples.map(s=>s.rig.center[i]))),right:first.right.map((_,i)=>median(samples.map(s=>s.rig.right[i]))),left:first.left.map((_,i)=>median(samples.map(s=>s.rig.left[i]))),span:median(samples.map(s=>s.rig.span))};
 rig.rotation=axesMatrix([0,3,6].map(i=>median(samples.map(s=>s.rig.rotation[i]))),[1,4,7].map(i=>median(samples.map(s=>s.rig.rotation[i]))));
 const pupil={x:median(samples.map(s=>s.pupil.x)),y:median(samples.map(s=>s.pupil.y))};
 const spread=Math.max(...samples.map(s=>Math.hypot(s.pupil.x-pupil.x,s.pupil.y-pupil.y)));
 if(!validRotation(rig.rotation)||spread>Math.max(2,rig.span*.025)||samples.some(s=>norm(sub(s.rig.center,rig.center))>rig.span*.08||Math.abs(s.rig.span/rig.span-1)>.05||rotationDistance(s.rig.rotation,rig.rotation)>5))throw Error('Head or selected eye center moved during 3D registration; look at the center and retry');
 const focal=c.horizontalFovDeg?rig.width/(2*Math.tan(c.horizontalFovDeg*Math.PI/360)):rig.span*screen.distanceMm/c.ipdMm;
 const fov=2*Math.atan(rig.width/(2*focal))*180/Math.PI;
 if(!Number.isFinite(focal)||fov<5||fov>120)throw Error('Unsupported inferred camera FOV; check distance/IPD or enter measured FOV');
 const head=headCenter(rig,screen.distanceMm,focal),ray=pixelRay(pupil,rig.width,rig.height,focal);
 const eyeSurfaceDepth=screen.distanceMm+((side==='right'?rig.right:rig.left)[2]-rig.center[2])*screen.distanceMm/focal;
 const surface=scale(ray,eyeSurfaceDepth/ray[2]),center=add(surface,mul(rig.rotation,[0,0,c.radiusMm]));
 return {schema:'ir-eye-sphere-v1',side,centerMode,centerSource,estimatedCenter:centerMode==='iris',screen,focalPx:focal,inferredFovDeg:fov,referenceRig:rig,referenceHeadMm:head,eyeOffsetLocalMm:mul(transpose(rig.rotation),sub(center,head)),registrationCenter:pupil,registrationPupil:centerMode==='pupil'?pupil:null,frames:samples.length,spreadPx:spread,
  assumptions:c.directionModel==='pccr'?'Empirical camera-relative pupil/iris–P1 angular calibration; weak-perspective landmark pose estimates eye origin; assumed/measured IPD and radius; camera and screen parallel/coplanar. Not measured corneal geometry.':'Weak-perspective landmark head pose; registered eye sphere; assumed/measured IPD and radius; camera and screen parallel/coplanar. Not measured corneal geometry.'};
}
export function rotationDistance(a,b){
 if(!validRotation(a)||!validRotation(b))return Infinity;
 return Math.acos(Math.max(-1,Math.min(1,(a.reduce((s,v,i)=>s+v*b[i],0)-1)/2)))*180/Math.PI;
}
export function eyePose3d(reg,rig){
 if(!reg||reg.schema!=='ir-eye-sphere-v1'||!rig||!validRotation(rig.rotation))return {valid:false,reason:'Fresh 3D face geometry is unavailable'};
 const ref=reg.referenceRig,c=reg.screen.config;
 if(rig.width!==ref.width||rig.height!==ref.height)return {valid:false,reason:'Camera dimensions changed; register the 3D eye again'};
 const ratio=ref.span/rig.span,rotationDeg=rotationDistance(ref.rotation,rig.rotation);
 if(!Number.isFinite(ratio)||ratio<c.minDepthRatio||ratio>c.maxDepthRatio||rotationDeg>c.maxRotationDeg)return {valid:false,reason:'Outside registered 3D head rotation/depth range; return or register again'};
 const head=headCenter(rig,reg.screen.distanceMm*ratio,reg.focalPx);
 if(norm(sub(head,reg.referenceHeadMm))>c.maxTranslationMm)return {valid:false,reason:'Outside registered 3D head translation range; return or register again'};
 const center=add(head,mul(rig.rotation,reg.eyeOffsetLocalMm));
 if(!finite(center)||center[2]<=c.radiusMm)return {valid:false,reason:'Invalid 3D eye position'};
 return {valid:true,center,rotation:rig.rotation,head,depthRatio:ratio,rotationDeg};
}
export function intersectEyeSphere(ray,center,radius){
 if(!finite(ray)||ray.length!==3||!finite(center)||center.length!==3||!Number.isFinite(radius)||radius<=0||Math.abs(norm(ray)-1)>.001)return null;
 const b=dot(ray,center),discriminant=b*b-dot(center,center)+radius*radius;
 if(discriminant<0)return null;
 const t=b-Math.sqrt(Math.max(0,discriminant));if(t<=0)return null;
 return scale(ray,t);
}
export function eyeSample3d(reg,rig,pupil,centerMode=reg?.centerMode||'pupil',options={}){
 if(centerMode!==(reg?.centerMode||'pupil'))return {valid:false,reason:'3D tracking center changed; register and calibrate again'};
 if(options.centerSource&&options.centerSource!==reg?.centerSource)return {valid:false,reason:'3D tracking center source changed; register and calibrate again'};
 const pose=eyePose3d(reg,rig);if(!pose.valid)return pose;
 if(![pupil?.x,pupil?.y].every(Number.isFinite))return {valid:false,reason:'A current selected eye center is required for 3D gaze'};
 // PCCR is already camera-relative: head rotation must not be applied to it a
 // second time. Mesh pose supplies only the ray origin in this empirical model.
 if(reg.screen.config.directionModel==='pccr'){
  const vector=options.vector;
  if(![vector?.x,vector?.y].every(Number.isFinite))return {valid:false,reason:'A current measured pupil/iris–P1 vector is required for 3D gaze'};
  return {...pose,valid:true,feature:{x:vector.x,y:vector.y},directionFrame:'camera',directionModel:'pccr',centerMode,centerSource:reg.centerSource||'pixel-pupil',estimatedCenter:centerMode==='iris'};
 }
 const ray=pixelRay(pupil,rig.width,rig.height,reg.focalPx),surface=intersectEyeSphere(ray,pose.center,reg.screen.config.radiusMm);
 if(!surface)return {valid:false,reason:(centerMode==='iris'?'Iris':'Pupil')+' center is outside the registered eye sphere; check 3D settings or register again'};
 const optical=unit(sub(surface,pose.center)),local=mul(transpose(pose.rotation),optical);
 if(local[2]>=-.2)return {valid:false,reason:'Unsupported 3D eye direction; register again'};
 const feature={x:local[0]/-local[2],y:local[1]/-local[2]};
 return {...pose,valid:true,feature,surface,optical,local,directionFrame:'head-local',directionModel:'sphere',centerMode,centerSource:reg.centerSource||'pixel-pupil',estimatedCenter:centerMode==='iris'};
}
export function targetSlope3d(reg,sample,target){
 const g=reg.screen,c=g.config;
 // A front-facing unmirrored camera sees a movement toward screen-right as image-left.
 // Registrations saved before this convention carry mappings in the old frame.
 const point=[(g.cameraToScreenX??1)*((target.x-.5)*g.widthMm-c.cameraOffsetXmm),(target.y-.5)*g.heightMm-c.cameraOffsetYmm,0];
 const delta=sub(point,sample.center),local=reg.screen.config.directionModel==='pccr'?delta:mul(transpose(sample.rotation),delta);
 if(!finite(local)||local[2]>=-.05)throw Error('Target is outside the supported 3D viewing direction');
 return {x:local[0]/-local[2],y:local[1]/-local[2]};
}
export function fitEyeModel3d(groups,registration,{affine=false,heldOut=false}={}){
 if(!registration)throw Error('Register the 3D eye/head pose before calibration');
 const pccr=registration.screen.config.directionModel==='pccr';
 return {kind:'eye-sphere-3d',directionModel:pccr?'pccr':'sphere',directionFrame:pccr?'camera':'head-local',registration:structuredClone(registration),angularMapping:(affine?fitAffineCalibration:fitCalibration)(groups.map(g=>({vector:g.vector,target:g.localTarget})),'angular',{heldOut}),featureSource:pccr?`camera-relative ${registration.centerMode==='iris'?(registration.centerSource||'mediapipe-iris-landmarks'):'pixel-pupil'}–measured-P1 displacement; 3D pose supplies eye origin`:registration.centerMode==='iris'?'head-local mesh-iris sphere direction (experimental estimate); measured P1 required independently':'head-local pixel-pupil sphere direction; measured P1 required independently'};
}
export function predictEyeModel3d(model,sample){
 if(model?.kind!=='eye-sphere-3d'||!sample?.valid)return null;
 const pccr=model.registration?.screen?.config?.directionModel==='pccr';
 if((sample.directionModel||'sphere')!==(pccr?'pccr':'sphere')||sample.centerMode!==(model.registration.centerMode||'pupil'))return null;
 if(sample.centerSource&&sample.centerSource!==model.registration.centerSource)return null;
 const slope=predict(model.angularMapping,sample.feature);
 if(![slope.x,slope.y].every(Number.isFinite))return null;
 const calibrated=unit([slope.x,slope.y,-1]),direction=pccr?calibrated:mul(sample.rotation,calibrated),origin=sample.center,g=model.registration.screen;
 if(direction[2]>=-.05)return null;
 const t=-origin[2]/direction[2];if(t<=0)return null;
 const hit=add(origin,scale(direction,t));
 const xSign=g.cameraToScreenX??1;
 const screenEyeOriginMm={x:xSign*origin[0]+g.config.cameraOffsetXmm,y:origin[1]+g.config.cameraOffsetYmm,z:origin[2]};
 return {screenEyeOriginMm,x:.5+(xSign*hit[0]+g.config.cameraOffsetXmm)/g.widthMm,y:.5+(hit[1]+g.config.cameraOffsetYmm)/g.heightMm,
  ray:{originMm:origin,direction,hitMm:hit},head:{rotationDeg:sample.rotationDeg,depthRatio:sample.depthRatio}};
}
