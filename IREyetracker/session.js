export function poseSignature(region,detection){return {...region,gx:region.x+detection.glint.x*region.w/detection.width,gy:region.y+detection.glint.y*region.h/detection.height,radius:(detection.trackingCenter?.a??detection.pupil?.a??0)*region.w/detection.width,partial:!!detection.pupil?.partial,eyeAnchorX:region.headPose?.x??null,eyeAnchorY:region.headPose?.y??null,eyeSpan:region.headPose?.span??null}}
export function eyeGeometrySignature(region){return {...region,eyeAnchorX:region.headPose?.x??null,eyeAnchorY:region.headPose?.y??null,eyeSpan:region.headPose?.span??null}}
export function eyeGeometryChangeReason(reference,current){
 if(!reference)return null;
 const finitePose=p=>['x','y','w','h'].every(k=>Number.isFinite(p?.[k]))&&p.w>0&&p.h>0;
 if(!finitePose(reference)||!finitePose(current))return 'Eye geometry unavailable; waiting for a fresh measurement';
 const anchoredReference=[reference.eyeAnchorX,reference.eyeAnchorY,reference.eyeSpan].every(Number.isFinite)&&reference.eyeSpan>0;
 if(anchoredReference&&(![current.eyeAnchorX,current.eyeAnchorY,current.eyeSpan].every(Number.isFinite)||current.eyeSpan<=0))return 'Eye-corner pose unavailable; waiting for a fresh measurement';
 const anchored=[reference.eyeAnchorX,reference.eyeAnchorY,reference.eyeSpan,current.eyeAnchorX,current.eyeAnchorY,current.eyeSpan].every(Number.isFinite)&&reference.eyeSpan>0&&current.eyeSpan>0;
 // Pupil shape/size and eyelid aperture vary with gaze; neither measures head
 // distance. Face-mode pose is anchored to the two eye corners instead.
 if(anchored){
  if(Math.abs(current.eyeSpan/reference.eyeSpan-1)>=.15)return 'Eye-corner scale changed; return to calibration position';
  if(Math.hypot(current.eyeAnchorX-reference.eyeAnchorX,current.eyeAnchorY-reference.eyeAnchorY)>=.045)return 'Eye corners moved in the camera image; return to calibration position';
 }else{
  if(Math.abs(current.w/reference.w-1)>=.15||Math.abs(current.h/reference.h-1)>=.25||Math.hypot(current.x-reference.x,current.y-reference.y)>=.045)return 'Eye crop changed; restore the calibration region';
 }
 return null;
}
export function poseChangeReason(reference,current){
 const geometryReason=eyeGeometryChangeReason(reference,current);if(geometryReason||!reference)return geometryReason;
 if(![reference.gx,reference.gy,current.gx,current.gy].every(Number.isFinite))return 'Eye geometry unavailable; waiting for a fresh measurement';
 // P1 moves with eye rotation: it is not an independent head-pose sensor.
 // Face mode already checked the eye corners above. Manual mode has no such
 // anchor, so allow the whole observed calibration range plus a small margin.
 const anchored=[reference.eyeAnchorX,reference.eyeAnchorY,reference.eyeSpan,current.eyeAnchorX,current.eyeAnchorY,current.eyeSpan].every(Number.isFinite)&&reference.eyeSpan>0&&current.eyeSpan>0;
 if(!anchored){
  const bounds=['gxMin','gxMax','gyMin','gyMax'].every(k=>Number.isFinite(reference[k]))&&reference.gxMin<=reference.gxMax&&reference.gyMin<=reference.gyMax;
  const x0=bounds?reference.gxMin:reference.gx,x1=bounds?reference.gxMax:reference.gx;
  const y0=bounds?reference.gyMin:reference.gy,y1=bounds?reference.gyMax:reference.gy;
  const margin=reference.w*.08;
  if(current.gx<x0-margin||current.gx>x1+margin||current.gy<y0-margin||current.gy>y1+margin)return 'Reflection outside calibrated camera range; check eye/light setup or recalibrate';
 }
 return null;
}
export function calibrationReflectionBounds(geometry){
 const points=geometry.filter(p=>Number.isFinite(p?.gx)&&Number.isFinite(p?.gy));
 if(!points.length)return {};
 return {gxMin:Math.min(...points.map(p=>p.gx)),gxMax:Math.max(...points.map(p=>p.gx)),gyMin:Math.min(...points.map(p=>p.gy)),gyMax:Math.max(...points.map(p=>p.gy))};
}
export function poseCompatible(reference,current){return poseChangeReason(reference,current)===null}
export function snapshotSession({calibration,model,validation,settings}){return JSON.parse(JSON.stringify({calibration,model,validation,settings}))}
export function staleRecord(timestampMs,gapDurationMs=0,estimatedMissingFrames=0){return {timestampMs,gapDurationMs,estimatedMissingFrames,valid:false,reason:'Stale camera frame',x:null,y:null,vector:null,confidence:0}}
export function reacquire(history,vector,{required=5,maxStep=.04,maxMisses=2,now=null,reason=null}={}){
 const expired=now!==null&&history?.lastAt!==undefined&&(now<history.lastAt||now-history.lastAt>750);
 if(expired)history=null;
 const finite=vector&&Number.isFinite(vector.x)&&Number.isFinite(vector.y);
 if(!finite){
  const misses=(history?.misses||0)+1;
  if(misses>maxMisses)return {streak:0,last:null,ready:false,locked:false,misses,lastFailure:reason||history?.lastFailure};
  return {...history,ready:false,misses,locked:!!(history?.locked||history?.ready),lastFailure:reason||history?.lastFailure,window:[...(history?.window||[]),false].slice(-(required+maxMisses))};
 }
 const stable=!history?.last||Math.hypot(vector.x-history.last.x,vector.y-history.last.y)<=maxStep;
 // Fresh measurements resume a confirmed pair after a short, stable dropout.
 // Invalid frames themselves never become valid or reuse stored coordinates.
 const held=!!(history?.locked||history?.ready)&&((history?.misses||0)===0||stable);
 const window=held?[]:[...(stable?history?.window||[]:[]),true].slice(-(required+maxMisses));
 const streak=held?Math.max(required,(history?.streak||0)+1):window.filter(Boolean).length;
 return {streak,last:{...vector},ready:held||streak>=required,locked:held||streak>=required,window,misses:0,lastAt:now??history?.lastAt,lastFailure:!stable?'Pupil–glint displacement changed during acquisition':history?.lastFailure};
}
