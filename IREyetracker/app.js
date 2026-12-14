import {loadCameraPreferences,preferredCamera} from './camera-preferences.js';
import {fixationPlot} from './fixation-plot.js';
import {reviewCalibration,pairPredictions} from './calibration-review.js';
import {WashoutRecovery,WASHOUT_SETTINGS} from './washout-recovery.js';
import {EYE_3D_DEFAULTS,EYE_3D_FILTER_SETTINGS,EyeLocalDirectionFilter,buildHeadRig,screenGeometry3d,registerEye3d,eyeSample3d,targetSlope3d,predictEyeModel3d} from './eye-model-3d.js';
import {EllipseFilter,stabilizePupilDetection,ELLIPSE_FILTER_SETTINGS} from './ellipse-filter.js';
import {loadSwirski,detectSwirskiEye,closeSwirski} from './swirski-client.js';
import {attachDiagnosticControls} from './diagnostic-controls.js';
import {selectTrackingCenter,detectIrisFrame} from './center-mode.js';
import {displayGeometry,measureValidation} from './validation-metrics.js';
import {createFrameBudget,takeFrame} from './frame-budget.js';
import {glintReference,observeGlint} from './glint-track.js';
import {TwoLightTracker} from './two-light-tracker.js';
import {summarizeLightVectors,fitTwoLightModels,predictTwoLight,validateTwoLight} from './two-light-calibration.js';
import {suggestThresholds} from './thresholds.js';
import {AutoThresholdStabilizer,THRESHOLD_STABILITY_SETTINGS} from './threshold-stability.js';
import {findCornealReflections} from './pupil-detector.js';
import {loadFaceMesh} from './vision-loader.js';
import {detectEye,fitCalibration,predict,median,validationSummary} from './pccr.js';
import {eyeRegion,polygonMask,retainEyeLandmarks,EYE_CONNECTIONS} from './eye-regions.js';
import {poseSignature,poseChangeReason,eyeGeometrySignature,eyeGeometryChangeReason,calibrationReflectionBounds,snapshotSession,staleRecord,reacquire} from './session.js';
const $=id=>document.getElementById(id),video=$('video'),canvas=$('camera'),ctx=canvas.getContext('2d',{willReadFrequently:true}),crop=document.createElement('canvas'),cc=crop.getContext('2d',{willReadFrequently:true}),ec=$('eye').getContext('2d');
let storage;try{storage=globalThis.localStorage;}catch{}
const preferences=loadCameraPreferences(document,storage);
if(preferences.device){$('device').replaceChildren(new Option('Automatic · prefer OV9281',''),new Option('Previously selected camera',preferences.device));$('device').value=preferences.device;}
const evidenceCanvas=document.createElement('canvas'),evidenceContext=evidenceCanvas.getContext('2d');
const frame=document.createElement('canvas'),fc=frame.getContext('2d'),locator=document.createElement('canvas'),lc=locator.getContext('2d');
function size(canvas,w,h){if(canvas.width!==w)canvas.width=w;if(canvas.height!==h)canvas.height=h}
const pupilFilter=new EllipseFilter(),washout=new WashoutRecovery(),thresholdStabilizer=new AutoThresholdStabilizer(),eyeLocalFilter=new EyeLocalDirectionFilter();
const twoLightTracker=new TwoLightTracker(),lightFilters={A:new EyeLocalDirectionFilter(),B:new EyeLocalDirectionFilter()};
const s={estimateDeadline:-Infinity,running:false,starting:false,stream:null,mesh:null,model:null,validated:false,run:null,recording:false,records:[],lastTime:-1,lastFrame:0,roi:{x:.25,y:.25,w:.5,h:.5},ref:null,validation:null,frames:0,valid:0,raf:0,token:0,recordSession:null,recovery:null,attempts:[],track:null,glintTrack:null,glintIdentity:null,lastGlints:[],eyeRegions:{},faceLandmarks:null,meshConnections:[],budget:createFrameBudget(),lastEye:null,tuneAt:-Infinity,autoThresholds:null,backend:'CPU',inferenceMs:0,analysisMs:0,otherPreviewAt:-Infinity,histAt:-Infinity,histogram:[],recordSampling:null,recordBudgetStart:null};
const targets=[[.06,.06],[.5,.06],[.94,.06],[.06,.5],[.5,.5],[.94,.5],[.06,.94],[.5,.94],[.94,.94]],checks=[[.1,.1],[.9,.1],[.1,.9],[.9,.9],[.5,.65]];
const diagnostics=attachDiagnosticControls({getCurrentEye:()=>s.lastEye&&performance.now()-s.lastEye.at<=250?s.lastEye:null,isRunning:()=>s.running,getSettings:()=>({...thresholdSettings(),algorithm:'selectable-pupil-pccr-v23-paired-calibration'})});
function hideCursors(){ $('cursor').hidden=true;$('estimatedCursor').hidden=true;s.estimateDeadline=-Infinity;}
function gazeMode(){return $('gazeModel').value==='3d'?'3d':'2d';}
function eye3dConfig(){
 const number=(id,fallback)=>$(''+id).value===''?fallback:Number($(''+id).value);
 return {...EYE_3D_DEFAULTS,ipdMm:number('eye3dIpd',63),radiusMm:number('eye3dRadius',12),horizontalFovDeg:number('eye3dFov',0),cameraOffsetXmm:number('eye3dCameraX',0),cameraOffsetYmm:number('eye3dCameraY',0)};
}
function threeDAvailable(){return $('mode').value!=='manual';}
function threeDSequenceAllowed(kind){
 if(gazeMode()!=='3d')return kind!=='registration3d';
 if(!threeDAvailable()){message('3D gaze requires face-mesh eye mode for the selected pupil or iris center.');return false;}
 if(kind!=='registration3d'&&!s.eye3dRegistration){message('Register the 3D eye/head pose first, then calibrate.');return false;}
 try{screenGeometry3d(readDisplayGeometry(),eye3dConfig());}catch(error){message(error.message);return false;}
 return true;
}
function gazePrediction(d){return !s.model||!d.valid?null:twoLights()?predictTwoLight(s.lightModels,d):s.model.kind==='eye-sphere-3d'?predictEyeModel3d(s.model,d.eye3d):predict(s.model,d.vector);}
function update3dControls(){
 const active=gazeMode()==='3d';$('eye3dControls').hidden=!active;
 $('register3d').disabled=!active||!threeDAvailable()||!s.running||!!s.run||!s.lastEye?.result?.valid||!s.lastEye?.headRig||($('thresholdMode').value==='auto'&&!autoReady());
 $('calibrate').textContent=active?(s.pending3dCalibration?'Preparing 3D…':'Calibrate 3D'):'Calibrate';
 if(active)$('calibrate').disabled=s.starting||!!s.run||!!s.pending3dCalibration;
 const reason=active?(s.starting?'Starting the camera…':s.run?'Target collection is running. Finish it or press Cancel.':s.pending3dCalibration?preparation3dReason():s.running?'Click Calibrate 3D to prepare, register and calibrate.':'Click Calibrate 3D to start the camera and guided setup.'):
  !s.running?'Start the camera first.':s.run?'Target collection is running.':$('thresholdMode').value==='auto'&&!autoReady()?'Waiting for automatic thresholds: '+(s.autoThresholds?.reason||'collecting stable estimates.'):'Ready to calibrate.';
 if($('calibrationReady').textContent!==reason)$('calibrationReady').textContent=reason;
}
function update3dStatus(d){
 if(gazeMode()!=='3d'){$('eye3dStatus').textContent='2D pupil/P1 screen mapping selected.';return;}
 $('eye3dStatus').textContent=!threeDAvailable()?'3D requires a full-face eye region for the selected pupil or iris center.':
  !s.running?'Start the camera, then click Calibrate 3D.':
  !s.headRig?'Waiting for full-face 3D geometry. Keep the whole face visible to the camera.':
  s.pending3dCalibration?preparation3dReason():
  $('thresholdMode').value==='auto'&&!autoReady()?'Automatic thresholds are settling: '+automaticSetupReason():
  !s.eye3dRegistration?'Click Calibrate 3D: center-pose registration runs first, then nine-target calibration.':
  s.comparison?.selected==='two'?'Registered face tracking · 2D mapping selected by calibration review.':d?.eye3d?.valid?`3D ${centerMode()} sphere · head rotation ${d.eye3d.rotationDeg.toFixed(1)}° · relative depth ${d.eye3d.depthRatio.toFixed(3)} · FOV ${s.eye3dRegistration.inferredFovDeg.toFixed(1)}° · ${s.model?'calibrated ray':'calibration required'}`:
  '3D registered · '+(d?.reason||'waiting for the selected eye center, measured P1 and current face geometry');
}
function collect3dRegistration(d,r,now){
 const run=s.run;if(now-run.started>30000){cancel('timeout','3D registration timed out');return;}
 if(now-run.since<700)return;
 if(!d.valid||!d.centerCamera||!r?.headRig){run.registrationFrames=[];$('instruction').textContent=d.reason||'The selected eye center, measured P1 and full face are required';return;}
 run.registrationFrames.push({rig:r.headRig,center:d.centerCamera,centerMode:centerMode(),centerSource:d.centerSource});
 $('instruction').textContent=`Look at the center · registering eye/head pose ${run.registrationFrames.length} / 20`;
 if(run.registrationFrames.length<20)return;
 try{s.eye3dRegistration=registerEye3d(run.registrationFrames,run.measurementGeometry,eye3dConfig(),$('mode').value,centerMode());const next=run.nextCalibration;cancel('completed','3D eye/head pose registered');if(next){begin('calibration');return;}message('3D pose registered. Now calibrate, then validate this mode.');update3dStatus();}
 catch(error){run.registrationFrames=[];run.since=now;$('instruction').textContent=error.message;}
}
const message=text=>{if($('status').textContent!==text)$('status').textContent=text};
function preparation3dReason(){
 if(!s.headRig)return 'Preparing 3D: waiting for a detected full face and head geometry.';
 if($('thresholdMode').value==='auto'&&!autoReady())return 'Preparing 3D: '+automaticSetupReason();
 return 'Preparing 3D: waiting for a fresh supported '+centerMode()+'/P1 pair. '+(s.lastEye?.result?.reason||'');
}
function automaticSetupReason(){
 const a=s.autoThresholds;
 if(centerMode()!=='iris')return a?.reason||'Waiting for stable automatic thresholds.';
 if(a?.ambiguous||a?.unstable)return a.reason;
 const count=a?.stability?.samples?.bright||0;
 return (a?.glintReady?'Stable P1 threshold ready.':`Waiting for consistent P1 threshold estimates (${count}/3). Iris mode does not require dark-pupil segmentation.`)+(s.lastEye?.result?.glintValid===false?' '+s.lastEye.result.glintReason:'');
}
async function requestCalibration(){
 if(gazeMode()!=='3d'){begin('calibration');return;}
 if(s.starting||s.run||s.pending3dCalibration)return;
 if(!threeDAvailable()){if(s.running)stop();$('mode').value='right';}
 invalidate('Preparing new 3D calibration',true);$('showGaze').checked=true;
 const requestedEpoch=s.detectorEpoch;
 if(!s.running){await startCamera();if(!s.running||gazeMode()!=='3d'||s.detectorEpoch!==requestedEpoch)return;}
 s.pending3dCalibration=true;s.pending3dSince=performance.now();buttons();message(preparation3dReason());
}
function advance3dPreparation(d=null){
 if(!s.pending3dCalibration)return;
 if(performance.now()-s.pending3dSince>45000){s.pending3dCalibration=false;message('3D preparation timed out: '+preparation3dReason()+' Check the face view, eye crop, lighting or threshold controls, then retry.');buttons();return;}
 if(d?.valid&&s.headRig&&($('thresholdMode').value!=='auto'||autoReady())){
  s.pending3dCalibration=false;begin('registration3d');if(s.run?.kind==='registration3d')s.run.nextCalibration=true;return;
 }
 buttons();
}
function gazeVisibilityStatus(d=null,valid=false){
 const text=!$('showGaze').checked?'Gaze visualization is off.':!s.running?'Start the camera, then calibrate to display gaze.':s.pending3dCalibration?'Gaze is hidden while 3D setup prepares a fresh calibration.':s.run?'Gaze is hidden while target collection is running.':!s.model?'Complete calibration to display gaze. Calibrate 3D includes pose registration.':valid?(s.validated?'Validated gaze visualization.':'PREVIEW · unvalidated gaze. Validate to measure accuracy and enable recording.'):'Waiting for a fresh supported gaze point'+(d?.reason?': '+d.reason:'.');
 if($('gazeVisibilityStatus').textContent!==text)$('gazeVisibilityStatus').textContent=text;
}
function centerMode(){return $('centerMode').value==='iris'?'iris':'pupil'}
function irisDetector(){return $('irisDetector').value==='pixel'?'pixel':'mesh'}
function twoLights(){return $('lightMode').value==='two'}
function usesSwirski(){return centerMode()==='pupil'&&$('pupilBackend').value==='swirski'}
function detectorSettings(){return {irisDetector:irisDetector(),pupilBackend:$('pupilBackend').value,swirskiMinRadius:+$('swirskiMinRadius').value,swirskiMaxRadius:+$('swirskiMaxRadius').value}}
function autoReady(){return !!s.autoThresholds?.glintReady&&(centerMode()==='iris'||usesSwirski()||!!s.autoThresholds?.darkReady)}
function centerAvailable(){return centerMode()==='pupil'||!!s.mesh}
function buttons(){ $('repeatFixation').disabled=!s.running||!!s.run||s.recording||!s.comparison; for(const id of ['pupilBackend','swirskiMinRadius','swirskiMaxRadius','centerMode','irisDetector','lightMode'])$(id).disabled=s.running||s.starting;$('start').disabled=s.running||s.starting;$('device').disabled=s.running||s.starting;$('mode').disabled=s.running||s.starting;$('stop').disabled=!s.running&&!s.starting;$('calibrate').disabled=!s.running||!!s.run||!centerAvailable()||($('thresholdMode').value==='auto'&&!autoReady());$('autoTune').disabled=!s.running||!!s.run||s.recording;$('validate').disabled=!s.model||!!s.run||s.recording;$('record').disabled=!s.validated||!!s.run;$('record').textContent=s.recording?'Stop recording':'Record gaze';$('export').disabled=!s.records.length&&!s.validation&&!s.attempts.length;diagnostics.updateButtons();update3dControls();}
function invalidate(reason,preserveGlint=false,preserve3d=false){s.comparison=null;$('fixationReview').hidden=true;s.lightModels=null;for(const f of Object.values(lightFilters))f.reset();if(!preserveGlint)twoLightTracker.reset();s.pending3dCalibration=false;eyeLocalFilter.reset();if(!preserve3d)s.eye3dRegistration=null;thresholdStabilizer.reset();washout.reset();pupilFilter.reset();s.detectorEpoch=(s.detectorEpoch||0)+1;if(!preserveGlint){s.glintTrack=null;s.glintIdentity=null;s.lastGlints=[];}updateRecordingSampling(true);s.model=null;s.validated=false;s.recovery=null;s.track=null;s.ref=null;s.autoThresholds=null;s.tuneAt=-Infinity;s.validation=null;s.recording=false;$('error').textContent='—';renderValidationMetrics(null);$('validationDetail').textContent='Calibration required: '+reason;hideCursors();if(s.run)cancel('invalidated',reason);buttons();thresholdUI()}
function cancel(outcome='cancelled',reason='User cancelled'){s.pending3dCalibration=false;s.detectorEpoch=(s.detectorEpoch||0)+1;if(s.run){const run=s.run;s.attempts.push({kind:run.kind,outcome,reason,createdAt:new Date().toISOString(),durationMs:performance.now()-run.started,completedTargets:run.groups.length,eligibleFrames:run.total,stableFrames:run.accepted,observations:run.observations,groups:run.groups,settings:run.settings});s.attempts=s.attempts.slice(-12);if(outcome!=='completed')$('validationDetail').textContent=run.kind+' '+outcome+': '+reason+'. Complete validation before recording.';}const restore=s.run?.repeatBackup;if(restore&&(outcome==='cancelled'||outcome==='timeout')){Object.assign(s,restore);showFixationReview(s.calibration.groups);}s.run=null;$('overlay').hidden=true;buttons()}
function stop(){$('cameraFormat').textContent='Near-IR capture requests 1280 × 800 at up to 120 fps.';resetThresholdAcquisition();closeSwirski();diagnostics.stop('camera-stopped');updateRecordingSampling(true);s.recording=false;s.token++;s.running=false;s.starting=false;cancelAnimationFrame(s.raf);s.stream?.getTracks().forEach(t=>t.stop());s.stream=null;video.srcObject=null;s.mesh?.close();s.mesh=null;s.lastEye=null;$('washoutStatus').textContent='Camera stopped; recovery history cleared.';$('pupilEvidenceStatus').textContent='Camera stopped; no current pupil evidence.';s.histogram=[];s.histAt=-Infinity;s.budget=createFrameBudget();invalidate('Camera stopped');ctx.clearRect(0,0,canvas.width,canvas.height);ec.clearRect(0,0,ec.canvas.width,ec.canvas.height);const other=$('otherEye');other.getContext('2d').clearRect(0,0,other.width,other.height);s.eyeRegions={};s.faceLandmarks=null;$('meshStatus').textContent='Camera stopped · no eye crops are active';$('empty').hidden=false;$('fps').textContent='OFFLINE';message('Camera stopped. Exported measurements remain available.');buttons()}
async function cameraList(){
 try{return (await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==='videoinput'&&d.deviceId);}catch{return [];}
}
function displayDevices(list,selected){
 $('device').replaceChildren(new Option('Automatic · prefer OV9281',''),...list.map((d,i)=>new Option(d.label||'Camera '+(i+1),d.deviceId)));
 $('device').value=list.some(d=>d.deviceId===selected)?selected:'';
}
function openCamera(id,exact=false){
 return navigator.mediaDevices.getUserMedia({audio:false,video:{...(id?{deviceId:exact?{exact:id}:{ideal:id}}:{}),width:{ideal:1280},height:{ideal:800},frameRate:{ideal:120}}});
}
async function acquireCamera(token){
 const selected=$('device').value,before=await cameraList();
 if(token!==s.token)return null;
 const preferred=preferredCamera(before,selected)||selected;
 let stream=await openCamera(preferred,!!selected&&before.some(d=>d.deviceId===selected));
 try{
  if(token!==s.token){stream.getTracks().forEach(t=>t.stop());return null;}
  const list=await cameraList(),target=preferredCamera(list,selected);
  const actual=stream.getVideoTracks()[0].getSettings().deviceId;
  if(token===s.token&&target&&actual&&actual!==target){
   // Browsers may reveal identifying labels only after the initial grant.
   stream.getTracks().forEach(t=>t.stop());stream=await openCamera(target,true);
  }
  if(token!==s.token){stream.getTracks().forEach(t=>t.stop());return null;}
  displayDevices(list,selected);
  const track=stream.getVideoTracks()[0],format=track.getSettings();
  $('cameraFormat').textContent=(track.label||'Camera')+' · '+format.width+' × '+format.height+(format.frameRate?' · '+format.frameRate+' capture fps':'');
  return stream;
 }catch(error){stream.getTracks().forEach(t=>t.stop());throw error;}
}
export async function startCamera({meshLoader=loadFaceMesh}={}){const token=++s.token;s.starting=true;buttons();message('Requesting camera access…');try{if(usesSwirski()){message('Loading Świrski WebAssembly…');await loadSwirski();if(token!==s.token)return;}if(!isSecureContext||!navigator.mediaDevices)throw Error('Camera access requires HTTPS or localhost');const stream=await acquireCamera(token);if(!stream)return;if(token!==s.token){stream.getTracks().forEach(t=>t.stop());return}s.stream=stream;video.srcObject=stream;await video.play();if(token!==s.token)return;if($('mode').value!=='manual'){message('Loading face landmarks. For close-up IR images use manual mode.');const {landmarker:mesh,backend}=await meshLoader();if(token!==s.token){mesh.close();return}s.backend=backend||'CPU';s.mesh=mesh;s.meshConnections=EYE_CONNECTIONS;}if(token!==s.token)return;s.starting=false;s.running=true;s.lastTime=-1;s.lastFrame=performance.now();s.budget=createFrameBudget();s.analysisStarted=s.lastFrame;s.otherPreviewAt=-Infinity;s.stream.getVideoTracks()[0].onended=stop;$('empty').hidden=true;message('Inspect the pupil and P1 candidate, then calibrate.');buttons();loop();}catch(e){if(token!==s.token)return;stop();message('Camera setup failed: '+e.message)}}
$('start').onclick=()=>startCamera();
$('stop').onclick=stop;
function region(now){
 if(!s.mesh){s.headRig=null;s.inferenceMs=0;s.eyeRegions={};s.faceLandmarks=null;$('meshStatus').textContent='Manual region · selected eye only';return s.roi}
 const scale=Math.min(1,640/frame.width);size(locator,Math.round(frame.width*scale),Math.round(frame.height*scale));lc.drawImage(frame,0,0,locator.width,locator.height);const started=performance.now();const full=s.mesh.detectForVideo(locator,now).faceLandmarks[0],lm=retainEyeLandmarks(full);s.headRig=gazeMode()==='3d'?buildHeadRig(full,canvas.width,canvas.height):null;s.inferenceMs=performance.now()-started;s.faceLandmarks=lm||null;s.eyeRegions={};
 observeThresholdFace(!!full?.length,now);
 if(lm)s.headLostAt=null;else if(gazeMode()==='3d'&&s.eye3dRegistration){s.headLostAt??=now;if(now-s.headLostAt>1000)invalidate('3D face lost for over one second; register and calibrate again');}
 if(lm)for(const side of ['right','left'])s.eyeRegions[side]=eyeRegion(lm,side,canvas.width,canvas.height);
 const side=$('mode').value;$('meshStatus').textContent=lm?'Eye mesh active · 40 segments · '+s.backend+' · '+side+' eye feeds PCCR':'Face lost · tracking paused';
 return s.eyeRegions[side]?{...s.eyeRegions[side],headRig:s.headRig}:null;
}
function drawEyeMesh(){
 const lm=s.faceLandmarks;
 if(lm&&$('showMesh').checked){ctx.strokeStyle='#365965';ctx.lineWidth=.5;ctx.beginPath();for(const edge of s.meshConnections){const a=lm[edge.start],b=lm[edge.end];if(a&&b){ctx.moveTo(a.x*canvas.width,a.y*canvas.height);ctx.lineTo(b.x*canvas.width,b.y*canvas.height)}}ctx.stroke()}
}
function displayCrop(context,image,mask){
 const shown=new ImageData(new Uint8ClampedArray(image.data),image.width,image.height);
 if(mask)for(let i=0;i<mask.length;i++)if(!mask[i]){shown.data[i*4]=9;shown.data[i*4+1]=20;shown.data[i*4+2]=26}
 size(context.canvas,image.width,image.height);context.putImageData(shown,0,0);
}
function drawWashout(context,result,offset={x:0,y:0}){
 if(result?.limbus)ellipse(context,{...result.limbus,partial:true},offset,'#b6bfff');
 const e=result?.estimate;if(!e)return;
 ellipse(context,{...e,partial:true},offset,'#ffca70');context.strokeStyle='#ffca70';
 context.beginPath();context.moveTo(offset.x+e.x-4,offset.y+e.y);context.lineTo(offset.x+e.x+4,offset.y+e.y);context.moveTo(offset.x+e.x,offset.y+e.y-4);context.lineTo(offset.x+e.x,offset.y+e.y+4);context.stroke();
 context.fillStyle='#ffca70';context.font='12px sans-serif';context.fillText('ESTIMATE',offset.x+e.x+7,offset.y+e.y-7);
}
function drawPupilEvidence(context,d){
 const m=d.evidenceMask;if(!$('showPupilMask').checked||!m)return;
 const pixels=new Uint8ClampedArray(m.width*m.height*4);
 for(let p=0;p<m.excluded.length;p++)if(m.excluded[p])pixels.set([255,80,170,90],p*4);
 size(evidenceCanvas,m.width,m.height);evidenceContext.putImageData(new ImageData(pixels,m.width,m.height),0,0);
 const smooth=context.imageSmoothingEnabled;context.imageSmoothingEnabled=false;
 context.drawImage(evidenceCanvas,0,0,context.canvas.width,context.canvas.height);context.imageSmoothingEnabled=smooth;
}
function pupilEvidenceStatus(d){
 const q=d.diagnostics;
 $('pupilEvidenceStatus').textContent=!usesSwirski()?'Select Świrski to inspect its pupil evidence.':q?
  q.edgeCount+' current edges · '+q.pupilEdgeCount+' pupil-class edges · '+Math.round(q.excludedFraction*100)+'% of crop excluded · radius '+q.minRadius.toFixed(0)+'–'+q.maxRadius.toFixed(0)+' source px'+(d.pupil?' · '+q.fitMode:'')+(q.enhancedSegmentation?' · Telea + opening + CLAHE'+(q.originalGradientRecovery?' + original-gradient recovery':''):'')+(d.pupilFilter?' · One-Euro':''):
  'No native evidence report: '+(d.reason||'waiting for a usable eye crop')+'. Pink shading includes glare and the eye mask.';
}
function otherEyePreview(now){
 const other=$('mode').value==='right'?'left':'right',r=s.eyeRegions[other],context=$('otherEye').getContext('2d');
 $('otherEyeLabel').textContent=r?other+' eye · preview only (5 Hz)':'Other eye · unavailable';if(r?.irisGuide)ellipse(ctx,r.irisGuide,bounded(r),'#69cfff');if(now-s.otherPreviewAt<200)return;s.otherPreviewAt=now;
 if(!r){size(context.canvas,120,70);context.clearRect(0,0,120,70);return;}const b=bounded(r);size(crop,b.w,b.h);cc.drawImage(frame,b.x,b.y,b.w,b.h,0,0,b.w,b.h);const image=cc.getImageData(0,0,b.w,b.h);displayCrop(context,image,polygonMask(b.w,b.h,r.contour));if(r.irisGuide){ellipse(context,r.irisGuide,{x:0,y:0},'#69cfff')}
}
function bounded(r){const x=Math.max(0,Math.round(r.x*canvas.width)),y=Math.max(0,Math.round(r.y*canvas.height)),w=Math.min(canvas.width-x,Math.round(r.w*canvas.width)),h=Math.min(canvas.height-y,Math.round(r.h*canvas.height));return{x,y,w,h}}
function ellipse(context,d,offset={x:0,y:0},color='#89edbd'){context.strokeStyle=color;context.lineWidth=2;context.setLineDash(d.partial?[4,3]:[]);context.beginPath();context.ellipse(offset.x+d.x,offset.y+d.y,d.a,d.b,d.angle,0,Math.PI*2);context.stroke();context.setLineDash([])}
function drawDetection(context,d,offset={x:0,y:0}){
 for(const light of d.lights||[]){context.fillStyle='#ffca70';context.fillText?.(light.id,offset.x+light.glint.x+5,offset.y+light.glint.y-5);}
 if(d.centerMode==='iris'&&d.centerSource==='pixel-iris-active-edge'&&d.valid&&d.iris)ellipse(context,d.iris,offset,'#69cfff');
 if(d.pupil){ellipse(context,d.pupil,offset,'#89edbd');context.strokeStyle='#89edbd';context.beginPath();context.moveTo(offset.x+d.pupil.x-2,offset.y+d.pupil.y);context.lineTo(offset.x+d.pupil.x+2,offset.y+d.pupil.y);context.moveTo(offset.x+d.pupil.x,offset.y+d.pupil.y-2);context.lineTo(offset.x+d.pupil.x,offset.y+d.pupil.y+2);context.stroke()}
 if(d.centerMode==='iris'&&d.trackingCenter){const c=d.trackingCenter;context.strokeStyle='#69cfff';context.beginPath();context.moveTo(offset.x+c.x-3,offset.y+c.y);context.lineTo(offset.x+c.x+3,offset.y+c.y);context.moveTo(offset.x+c.x,offset.y+c.y-3);context.lineTo(offset.x+c.x,offset.y+c.y+3);context.stroke()}
 const candidates=d.glintCandidates?.length?d.glintCandidates:d.glint?[d.glint]:[];
 context.strokeStyle='#ffca70';for(const glint of candidates){context.beginPath();context.arc(offset.x+glint.x,offset.y+glint.y,4,0,Math.PI*2);context.stroke()}
 if(d.glint?.roi){const r=d.glint.roi;context.strokeStyle='#ffca70';context.setLineDash([3,2]);context.strokeRect(offset.x+r.x,offset.y+r.y,r.w,r.h);context.setLineDash([]);context.beginPath();context.arc(offset.x+d.glint.x,offset.y+d.glint.y,1,0,Math.PI*2);context.stroke()}
 if(d.trackingCenter&&d.glint){context.beginPath();context.moveTo(offset.x+d.trackingCenter.x,offset.y+d.trackingCenter.y);context.lineTo(offset.x+d.glint.x,offset.y+d.glint.y);context.stroke()}
}
function updateRecordingSampling(finish=false){
 if(!s.recording||!s.recordSampling||!s.recordBudgetStart)return;
 s.recordSampling.analyzedFrames=s.budget.analyzedFrames-s.recordBudgetStart.analyzedFrames;
 s.recordSampling.skippedFrames=s.budget.skippedFrames-s.recordBudgetStart.skippedFrames;
 if(finish)s.recordSampling.endedAt=new Date().toISOString();
}
function p1Reference(width,height,now,roi=s.lastEye?.cameraRoi){return glintReference(s.glintTrack,width,height,now,{identity:s.glintIdentity,locked:!!(s.model||s.run||s.recording),roi})}
function p1Settings(){return {lightMode:twoLights()?'two':'one',p1RoiRadius:Math.max(0,Math.min(32,+$('p1Radius').value||0)),p1MinDiameter:$('p1MinDiameter').value===''?1.5:Math.max(0,Math.min(12,+$('p1MinDiameter').value||0))}}
function thresholdSettings(){return {...detectorSettings(),gazeModel:gazeMode(),eye3dConfig:eye3dConfig(),eye3dFilterSettings:EYE_3D_FILTER_SETTINGS,washoutRecovery:!!$('washoutRecovery').checked,allowGlintProxy:!!$('allowGlintProxy').checked,washoutSettings:WASHOUT_SETTINGS,pupilSmoothing:!!$('pupilSmoothing').checked,pupilFilterParameters:ELLIPSE_FILTER_SETTINGS,pupilDetectorRevision:usesSwirski()?'swirski-rim-evidence-5-source-grid-2':'external-boundary-v7',centerMode:centerMode(),centerSource:centerMode()==='iris'?(irisDetector()==='pixel'?'pixel-iris-active-edge':'mediapipe-iris-landmarks'):usesSwirski()?'swirski-wasm-pupil':'pixel-pupil',displayGeometry:readDisplayGeometry(),...p1Settings(),dark:+$('dark').value,bright:+$('bright').value,thresholdMode:$('thresholdMode').value||'manual',thresholdAcquisition:acquiredThresholds?'acquired-manual':$('thresholdMode').value==='auto'?'acquiring':'manual',thresholdStability:THRESHOLD_STABILITY_SETTINGS,analysisHz:+$('analysisHz').value||20,roi:{...s.roi}}}
let acquiredThresholds=false,faceMissingSince=null;
function resetThresholdAcquisition(){
 if(acquiredThresholds)$('thresholdMode').value='auto';
 acquiredThresholds=false;faceMissingSince=null;
}
function observeThresholdFace(visible,now){
 if(!visible){faceMissingSince??=now;return;}
 const reacquired=faceMissingSince!==null&&now-faceMissingSince>=1000;
 faceMissingSince=null;
 if(reacquired&&acquiredThresholds){
  resetThresholdAcquisition();
  invalidate('Face reacquired; estimating thresholds for this visit');
 }
}
function thresholdUI(){
 const automatic=$('thresholdMode').value==='auto';
 $('dark').disabled=automatic||centerMode()==='iris'||usesSwirski();$('bright').disabled=automatic;
 $('dark').hidden=usesSwirski()||centerMode()==='iris';
 const hc=$('thresholdHistogram').getContext('2d'),hist=s.histogram,max=Math.max(1,...hist);hc.clearRect(0,0,256,80);hc.fillStyle='#547582';hist.forEach((value,i)=>hc.fillRect(i,80-Math.log1p(value)/Math.log1p(max)*70,1,70));if(!usesSwirski()&&centerMode()==='pupil'){hc.fillStyle='#93e4be';hc.fillRect(+$('dark').value,0,2,80);}hc.fillStyle='#ffca70';hc.fillRect(+$('bright').value,0,2,80);
 $('darkValue').textContent=usesSwirski()?'native':centerMode()==='iris'?'unused':$('dark').value;$('brightValue').textContent=$('bright').value;
 const nativeNote=usesSwirski()?' Świrski calculates the pupil cutoff internally.':'';
 $('thresholdStatus').textContent=(automatic?(s.model||s.run||s.recording||s.eye3dRegistration?'Automatic settings locked for calibration / validation / recording.':(centerMode()==='iris'&&s.autoThresholds?.glintReady?'Stable P1 threshold ready. Iris center uses face-mesh landmarks.':usesSwirski()&&s.autoThresholds?.glintReady?'Stable automatic P1 threshold ready.':automaticSetupReason())||'Automatic setup: collecting stable eye-image estimates.'):acquiredThresholds?(s.mesh?'Thresholds acquired. Adjust manually until the face leaves and returns.':'Thresholds acquired for this manual crop. Adjust manually or select Auto-tune now.'):'Manual thresholds. Changing a threshold resets calibration.')+nativeNote;
}
function tuneThresholds(image,mask,now,force=false,cameraRoi=s.lastEye?.cameraRoi){
 if(force||now-s.histAt>=500){s.histAt=now;s.histogram=Array(256).fill(0);for(let i=0;i<image.width*image.height;i++)if(!mask||mask[i])s.histogram[Math.round(.299*image.data[i*4]+.587*image.data[i*4+1]+.114*image.data[i*4+2])]++;thresholdUI()}
 if(!force&&($('thresholdMode').value!=='auto'||s.model||s.run||s.recording||s.eye3dRegistration||now-s.tuneAt<500))return;
 s.tuneAt=now;const current=thresholdSettings(),reference=p1Reference(image.width,image.height,now,cameraRoi);
 const suggestion=suggestThresholds(image.data,image.width,image.height,{mask,current,reference});
 const gray=new Uint8Array(image.width*image.height);
 for(let i=0;i<gray.length;i++)gray[i]=Math.round(.299*image.data[i*4]+.587*image.data[i*4+1]+.114*image.data[i*4+2]);
 s.autoThresholds=thresholdStabilizer.update(suggestion,{now,current,validate:applied=>{
  const darkReady=!!suggestion.darkRange&&applied.dark>=suggestion.darkRange.min&&applied.dark<=suggestion.darkRange.max;
  if(!suggestion.glintReady||!suggestion.glintTarget||applied.bright<(suggestion.glintFloor??32))return {darkReady,glintReady:false};
  const result=findCornealReflections(gray,image.width,image.height,{bright:applied.bright,mask,reference,maxGlints:twoLights()?2:1,refine:true,roiRadius:current.p1RoiRadius,minDiameter:current.p1MinDiameter});
  return {darkReady,glintReady:result.valid&&Math.hypot(result.glint.x-suggestion.glintTarget.x,result.glint.y-suggestion.glintTarget.y)<2};
 }});
 $('dark').value=s.autoThresholds.dark;$('bright').value=s.autoThresholds.bright;
 if(autoReady()){acquiredThresholds=true;$('thresholdMode').value='manual';}
 thresholdUI();buttons();
}
async function loop(){if(!s.running)return;advance3dPreparation();if(performance.now()>s.estimateDeadline)$('estimatedCursor').hidden=true;const measured=s.run?.measurementGeometry||s.validation?.measurementGeometry;if(measured){const current=readDisplayGeometry();if(['screenWidth','screenHeight','viewportWidth','viewportHeight','dpr'].some(key=>!Object.is(measured[key],current[key])))clearMeasurementValidation('Display geometry changed')}updateRecordingSampling();s.raf=requestAnimationFrame(loop);const now=performance.now();if(s.processing){if(now-s.lastFrame>150)hideCursors();return;}if(video.currentTime===s.lastTime){if(now-s.lastFrame>250){hideCursors();s.recovery=null;washout.reset();pupilFilter.reset();eyeLocalFilter.reset();message('Waiting for fresh camera frames');const gapDuration=now-(s.lastGapAt||s.lastFrame),missing=Math.max(1,Math.round(gapDuration/(s.frameInterval||33)));if(s.run){s.run.samples=[];if(now-s.run.since>700&&now-(s.lastGapAt||s.lastFrame)>100){const eligible=Math.min(gapDuration,now-s.run.since-700),count=Math.max(1,Math.round(eligible/(s.frameInterval||33)));s.run.total+=count;s.run.observations.push({targetIndex:s.run.index,valid:false,reason:'Stale camera frame',gapDurationMs:eligible,estimatedMissingFrames:count});s.lastGapAt=now}if(now-s.run.started>120000){cancel('timeout','Camera stalled');message('Camera stalled. Sequence timed out.')}}if(s.recording&&now-(s.lastGap||0)>100){s.lastGap=now;s.lastGapAt=now;s.frames+=missing;s.records.push(staleRecord(now-s.epoch,gapDuration,missing));$('count').textContent=s.records.length;$('rate').textContent=Math.round(s.valid/s.frames*100)+'%';if(s.records.length>=100000){updateRecordingSampling(true);s.recording=false;buttons()}}}return}if(!takeFrame(s.budget,now,video.currentTime,+$('analysisHz').value||20)){if(now-s.lastFrame>150)hideCursors();return}s.lastTime=video.currentTime;s.lastFrame=now;s.lastGapAt=now;
 s.processing=true;const frameToken=s.token,detectorEpoch=s.detectorEpoch;
 try{s.sampleMediaTime=video.currentTime;size(frame,video.videoWidth,video.videoHeight);fc.drawImage(video,0,0);size(canvas,frame.width,frame.height);const r=region(now);let d={valid:false,reason:'No open eye found'},b,painted=false,washoutFrame=null;if(!r){s.lastEye=null;s.histogram=[];if(!s.model&&!s.run){s.autoThresholds=null;thresholdStabilizer.reset();}buttons();thresholdUI()}
 $('eyeLabel').textContent=($('mode').value==='manual'?'Selected':$('mode').value)+' eye · tracking '+centerMode()+' center + P1';
 if(r){b=bounded(r);if(b.w>0&&b.h>0){
  size(crop,b.w,b.h);cc.drawImage(frame,b.x,b.y,b.w,b.h,0,0,b.w,b.h);
  const image=cc.getImageData(0,0,b.w,b.h),mask=polygonMask(b.w,b.h,r.contour),cameraRoi={x:b.x/canvas.width,y:b.y/canvas.height,w:b.w/canvas.width,h:b.h/canvas.height};tuneThresholds(image,mask,now,false,cameraRoi);
  const prior=s.track&&now-s.track.at<250?{pupil:{x:s.track.x*canvas.width-b.x,y:s.track.y*canvas.height-b.y,a:s.track.a*canvas.width,b:s.track.b*canvas.width,angle:s.track.angle}}:null;
  const detectionOptions={...detectorSettings(),centerMode:centerMode(),irisGuide:r.irisGuide,dark:+$('dark').value,bright:+$('bright').value,previous:prior,seed:r.seed,normalizationWidth:r.eyeWidth||b.w,glintReference:p1Reference(b.w,b.h,now,cameraRoi),...p1Settings()};
  let dual=null;
  if(twoLights()){
   const raw=Uint8Array.from({length:b.w*b.h},(_,i)=>Math.round(.299*image.data[i*4]+.587*image.data[i*4+1]+.114*image.data[i*4+2]));
   const measured=findCornealReflections(raw,b.w,b.h,{bright:detectionOptions.bright,mask,maxGlints:2,includeSupport:true,refine:true,roiRadius:detectionOptions.p1RoiRadius,minDiameter:detectionOptions.p1MinDiameter});
   dual=twoLightTracker.update(measured,b.w,b.h,now,cameraRoi);detectionOptions.reflectionResult=dual;detectionOptions.lightAssociationValid=dual.valid;detectionOptions.lightId=dual.activeId;
   detectionOptions.glintReference=dual.glint?{x:dual.glint.x,y:dual.glint.y,area:dual.glint.area,maxDistance:2}:null;
  }
  d=centerMode()==='iris'?detectIrisFrame(image.data,b.w,b.h,{...detectionOptions,mask}):selectTrackingCenter(usesSwirski()?await detectSwirskiEye(image.data,b.w,b.h,{...detectionOptions,mask}):detectEye(image.data,b.w,b.h,{...detectionOptions,mask}),'pupil',null,detectionOptions.normalizationWidth);
  if(dual)d={...d,lightId:dual.activeId,lights:dual.lights};
  if(frameToken!==s.token||detectorEpoch!==s.detectorEpoch||!s.running)return;
  ctx.drawImage(frame,0,0);drawEyeMesh();painted=true;
  s.lastEye={image,mask,at:now,cameraRoi,options:detectionOptions,result:d,headRig:r.headRig,mediaTime:s.sampleMediaTime};diagnostics.capture(s.lastEye);
  if($('thresholdMode').value==='auto'&&s.autoThresholds?.ambiguous&&(!usesSwirski()||!s.autoThresholds.glintReady))d={...d,valid:false,reason:s.autoThresholds.reason,glint:null,glintTracked:false};
  washoutFrame=washout.update(d,image,mask,{timestamp:s.sampleMediaTime,offsetX:b.x,offsetY:b.y,cameraWidth:canvas.width,cameraHeight:canvas.height,normalizationWidth:detectionOptions.normalizationWidth,enabled:!!$('washoutRecovery').checked&&!twoLights(),allowGlintProxy:!!$('allowGlintProxy').checked,headPose:r.headPose,irisHint:r.irisGuide,bright:detectionOptions.bright});
  d={...washoutFrame.detection,washoutEstimate:washoutFrame.estimate};
  d=stabilizePupilDetection(d,pupilFilter,{filterFeature:!twoLights(),enabled:!!$('pupilSmoothing').checked,timestamp:s.sampleMediaTime,offsetX:b.x,offsetY:b.y,cameraWidth:canvas.width,cameraHeight:canvas.height,normalizationWidth:detectionOptions.normalizationWidth});
  if(twoLights()){
   const center=centerMode()==='pupil'?(d.rawPupil||d.pupil):d.trackingCenter,lightVectors={},rawLightVectors={};
   for(const id of ['A','B']){
    const g=d.lights?.find(l=>l.id===id)?.glint;
    const vector=d.valid&&center&&g?{x:(center.x-g.x)/detectionOptions.normalizationWidth,y:(center.y-g.y)/detectionOptions.normalizationWidth}:null;
    const filtered=lightFilters[id].update(vector?{valid:true,feature:vector,directionFrame:'camera'}:{valid:false},s.sampleMediaTime,!!$('pupilSmoothing').checked);
    if(filtered.valid){lightVectors[id]=filtered.feature;rawLightVectors[id]=vector;}
   }
   d={...d,lightVectors,rawLightVectors,vector:lightVectors[d.lightId]||null,rawVector:rawLightVectors[d.lightId]||null};
  }
  const geometryCenter=centerMode()==='iris'?d.trackingCenter:gazeMode()==='3d'?(d.rawPupil||d.pupil):d.pupil;
  const centerCamera=geometryCenter?{x:b.x+geometryCenter.x,y:b.y+geometryCenter.y}:null;
  d={...d,centerCamera,pupilCamera:centerMode()==='pupil'?centerCamera:null};
  s.lastGlints=d.glintCandidates||[];s.glintTrack=observeGlint(s.glintTrack,d.glint,b.w,b.h,now,{roi:cameraRoi});if(d.glint&&s.glintTrack?.confirmed)s.glintIdentity={...s.glintTrack};
  ctx.strokeStyle='#7ba3b3';ctx.strokeRect(b.x,b.y,b.w,b.h);displayCrop(ec,image,mask);drawPupilEvidence(ec,d);
  if(r.contour){ctx.beginPath();r.contour.forEach((p,i)=>{if(i)ctx.lineTo(b.x+p.x,b.y+p.y);else ctx.moveTo(b.x+p.x,b.y+p.y)});ctx.closePath();ctx.stroke()}
  if(r.irisGuide){ellipse(ctx,r.irisGuide,b,centerMode()==='iris'&&irisDetector()==='pixel'?'#7ba3b3':'#69cfff');ellipse(ec,r.irisGuide,{x:0,y:0},centerMode()==='iris'&&irisDetector()==='pixel'?'#7ba3b3':'#69cfff')}
  if(d.pupil||d.trackingCenter||d.glintCandidates?.length){drawDetection(ctx,d,b);drawDetection(ec,d)}
  if(performance.now()-now<=150){drawWashout(ctx,washoutFrame,b);drawWashout(ec,washoutFrame);}
 }}
 if(!r){washout.reset();for(const f of Object.values(lightFilters))f.reset();}
 if(!painted){ctx.drawImage(frame,0,0);drawEyeMesh();ec.clearRect(0,0,ec.canvas.width,ec.canvas.height);}
 pupilEvidenceStatus(d);otherEyePreview(now);s.analysisMs=performance.now()-now;if(s.analysisMs>150){d={...d,valid:false,washoutEstimate:null,reason:'Processing exceeded 150 ms; reduce the eye crop or analysis rate'};washout.reset();}
 if(d.valid){d.width=b.w;d.height=b.h;d.pose=poseSignature(r,d)}
 // Use the same-frame measured pair before camera-space ellipse smoothing.
 // Direction smoothing follows below; mixing a lagged pupil with raw P1 adds drift.
 d.pairSupported=!!d.valid;
 if(d.valid&&gazeMode()==='3d'&&s.eye3dRegistration){const eye3d=eyeLocalFilter.update(eyeSample3d(s.eye3dRegistration,r?.headRig,d.centerCamera,centerMode(),{vector:twoLights()?d.vector:d.rawVector||d.vector,centerSource:d.centerSource}),s.sampleMediaTime,!!$('pupilSmoothing').checked&&!twoLights());d={...d,eye3d};if(!eye3d.valid&&s.comparison?.selected!=='two')d={...d,valid:false,reason:eye3d.reason};}
 if(twoLights()&&d.eye3d?.valid)d.eye3d={...d.eye3d,lightId:d.lightId,rawFeature:d.rawLightVectors[d.lightId],featureFilter:$('pupilSmoothing').checked?'per-light-camera-one-euro':'off'};
 if(d.valid&&s.model?.kind==='eye-sphere-3d'&&!gazePrediction(d))d={...d,valid:false,reason:'3D gaze ray cannot intersect the screen; register/calibrate again'};
 if(d.valid&&(gazeMode()==='2d'||s.comparison?.selected==='two')){const reason=poseChangeReason(s.ref,d.pose);if(reason){d={...d,valid:false,washoutEstimate:null,reason};washout.reset();}}
 if(d.washoutEstimate){const reason=eyeGeometryChangeReason(s.ref,eyeGeometrySignature(r));if(reason){d={...d,washoutEstimate:null,reason};washout.reset();}}
 if(!d.valid){pupilFilter.reset();eyeLocalFilter.reset();}
 const measuredPupil=d.rawPupil||d.pupil;
 if(measuredPupil)s.track={x:(b.x+measuredPupil.x)/canvas.width,y:(b.y+measuredPupil.y)/canvas.height,a:measuredPupil.a/canvas.width,b:measuredPupil.b/canvas.width,angle:measuredPupil.angle,at:now};
 s.recovery=reacquire(s.recovery,d.valid?d.vector:null,{now,reason:d.valid?null:d.reason});if(d.valid&&!s.recovery.ready)d={...d,valid:false,reason:`Reacquiring ${centerMode()==='iris'?'iris':'pupil'}–glint pair (${s.recovery.streak}/5 supported measurements)${s.recovery.lastFailure?' · last interruption: '+s.recovery.lastFailure:''}`};
 if(d.valid){$('quality').textContent=centerMode()==='iris'?(irisDetector()==='pixel'?'EDGES':'MESH'):Math.round(d.confidence*100)+'%';}else{$('quality').textContent=d.washoutEstimate?'ESTIMATE':'—'}
 $('twoLightStatus').textContent=twoLights()?(d.valid?('Light '+d.lightId+' active · '+(d.lights?.length||0)+' / 2 visible · '+(s.lightModels?'separate calibrated mappings':'calibration required')):(d.reason||'Waiting for both P1 identities')):'One-light P1 tracking selected.';
 $('diagnostic').textContent=d.valid?`Measured vector: ${d.vector.x.toFixed(4)}, ${d.vector.y.toFixed(4)} · ${centerMode()==='iris'?(irisDetector()==='pixel'?'pixel iris boundary · experimental':'iris center from face mesh · experimental'):d.pupil?.partial?'partially covered pupil reconstructed from visible arcs':'visible pupil outline'} · ${d.glintTracked?'tracked P1':'P1 acquired'} (${d.glintCandidates?.length||1} highlight candidates) · ${centerMode()==='iris'?'pupil fitting disabled':'dark cutoff '+d.threshold} · eye crop ${b.w} × ${b.h} px · quality is a heuristic, not an accuracy probability`:d.reason+(d.glint?' · P1 candidate visible':d.glintCandidates?.length?' · Multiple P1 candidates':d.glintReason&&d.reason!==d.glintReason?' · '+d.glintReason:'');
 const gaze=gazePrediction(d);const valid=!!gaze&&Number.isFinite(gaze.x)&&Number.isFinite(gaze.y)&&gaze.x>=0&&gaze.x<=1&&gaze.y>=0&&gaze.y<=1;const reason=d.valid&&!valid&&s.model?'Prediction outside viewport or unsupported gaze ray':d.washoutEstimate?'Washout recovery · '+d.washoutEstimate.source+' · estimate only; pupil/P1 not measured':d.reason;
 $('cursor').className=[s.validated?'':'gaze-preview',centerMode()==='iris'?'gaze-iris':''].filter(Boolean).join(' ');
 $('gazeCursorLabel').textContent=centerMode()==='iris'?(s.validated?'IRIS · experimental':'IRIS PREVIEW · validate accuracy'):'PREVIEW · validate accuracy';
 $('cursor').hidden=!(valid&&!s.run&&$('showGaze').checked);if(!$('cursor').hidden){$('cursor').style.left=gaze.x*innerWidth+'px';$('cursor').style.top=gaze.y*innerHeight+'px'}
 const e=d.washoutEstimate,estimateFresh=e&&e.ageMs+s.analysisMs<=150;
 const estimatedGaze=gazeMode()==='2d'&&estimateFresh&&e.vector&&s.model?predict(s.model,e.vector):null;
 const showEstimate=!valid&&!!estimatedGaze&&Number.isFinite(estimatedGaze.x)&&Number.isFinite(estimatedGaze.y)&&estimatedGaze.x>=0&&estimatedGaze.x<=1&&estimatedGaze.y>=0&&estimatedGaze.y<=1&&s.validated&&!s.run;
 $('estimatedCursor').hidden=!showEstimate||!$('showGaze').checked;s.estimateDeadline=showEstimate?now+150-e.ageMs:-Infinity;if(showEstimate){$('estimatedCursor').style.left=estimatedGaze.x*innerWidth+'px';$('estimatedCursor').style.top=estimatedGaze.y*innerHeight+'px';}
 $('washoutStatus').textContent=e?'ESTIMATE · '+e.source+' · '+Math.round(e.ageMs)+' ms since measured pair · excluded from calibration/accuracy':washoutFrame?.mode==='measured'?'Measured pupil/P1 · recovery history updating':$('washoutRecovery').checked?'No supported washout estimate; current detection status applies.':'Washout recovery disabled.';
 advance3dPreparation(d);gazeVisibilityStatus(d,valid);update3dStatus(d);if(gazeMode()==='3d')buttons();
 if(s.pending3dCalibration)message(preparation3dReason());else if(s.run)collect(d,r,now);else if(!s.recording)message(d.valid?(s.validated?'Validated signal ready. You can record gaze.':s.model?(valid?'Calibrated gaze preview. Validate to measure accuracy and enable recording.':reason):(centerMode()==='iris'?(irisDetector()==='pixel'?'Pixel iris center + measured P1 visible. Calibrate this mode separately.':'Iris mesh center + measured P1 visible. Calibrate this mode separately.'):'Pupil + P1 candidate visible. Inspect the overlay before calibration.')):reason);
 if(s.recording){if(s.records.length>=100000){updateRecordingSampling(true);s.recording=false;message('Recording stopped at 100,000 frames. Export your session.');buttons()}else{s.frames++;if(valid)s.valid++;s.records.push({lightId:d.lightId||null,visibleGlints:d.lights?.map(l=>({id:l.id,x:l.glint.x,y:l.glint.y,area:l.glint.area}))||null,rawLightVectors:d.rawLightVectors||null,gazeModel:s.comparison?.selected==='two'?'2d':gazeMode(),gazeRay:gaze?.ray||null,eye3d:d.eye3d||null,centerMode:centerMode(),centerSource:d.centerSource||thresholdSettings().centerSource,washoutEstimate:e?{...e,estimatedGaze:showEstimate?estimatedGaze:null}:null,rejectedPupil:d.washoutRejectedPupil||null,pupilFilter:d.pupilFilter||'off',rawPupil:d.rawPupil||d.pupil||null,pupil:d.pupil||null,rawVector:d.rawVector||d.vector||null,trackingCenter:d.trackingCenter?{x:d.trackingCenter.x,y:d.trackingCenter.y}:null,timestampMs:now-s.epoch,valid,reason:valid?'ok':reason,x:valid?gaze.x:null,y:valid?gaze.y:null,vector:d.valid?d.vector:null,confidence:d.valid?d.confidence:0,p1Refinement:d.glint?{diameter:d.glint.diameter,mode:d.glint.refinementMode,threshold:d.glint.refinementThreshold,roi:d.glint.roi}:null,glintTracked:!!d.glintTracked,glintCandidateCount:d.glintCandidates?.length||0,partialPupil:!!d.pupil?.partial,visibleBoundaryFraction:d.pupil?.visibleFraction??null,thresholds:thresholdSettings(),sourceMediaTime:s.sampleMediaTime,selectedDarkThreshold:d.threshold??null});$('count').textContent=s.records.length;$('rate').textContent=Math.round(s.valid/s.frames*100)+'%';$('export').disabled=false}}
 $('fps').textContent=now-s.analysisStarted<500?'Measuring FPS…':`${Math.round((s.budget.analyzedFrames-1)/Math.max(.001,(now-s.analysisStarted)/1000))} analyzed FPS`;$('performanceStatus').textContent=`Analysis ${s.analysisMs.toFixed(1)} ms · locator ${s.inferenceMs.toFixed(1)} ms · pupil ${Number.isFinite(d.detectorMs)?d.detectorMs.toFixed(1):'—'} ms · ${s.budget.skippedFrames} intermediate frames skipped · ${s.mesh?s.backend:'manual ROI'}`;s.frameInterval=Math.min(100,Math.max(16,now-(s.frameAt||now-33)));s.frameAt=now;
 }catch(e){if(frameToken===s.token){hideCursors();stop();message('Processing stopped: '+e.message)}}finally{s.processing=false}}
function begin(kind){if(!threeDSequenceAllowed(kind))return;if(!centerAvailable()){message('Iris center requires face-mesh mode. Stop the camera, select a face-mesh eye, and restart.');return}if($('thresholdMode').value==='auto'&&!autoReady()){message('Wait for automatic thresholds to resolve the eye, or use manual thresholds.');return}s.detectorEpoch=(s.detectorEpoch||0)+1;const auto=s.autoThresholds;updateRecordingSampling(true);s.recording=false;s.validated=false;s.validation=null;renderValidationMetrics(null);$('error').textContent='—';$('validationDetail').textContent='New '+kind+' in progress; recording is locked.';hideCursors();if(kind==='calibration')invalidate('New calibration',true,true);else if(kind==='registration3d')invalidate('New 3D registration',true);s.autoThresholds=auto;s.run={kind,index:0,samples:[],groups:[],since:performance.now(),started:performance.now(),total:0,accepted:0,framePoints:[],observations:[],measurementGeometry:readDisplayGeometry(),geometry:[],registrationFrames:[],settings:thresholdSettings()};thresholdUI();$('overlay').hidden=false;position();buttons()}
function position(){if(s.run.kind==='registration3d'){$('target').style.left='50%';$('target').style.top='50%';$('instruction').textContent='Look at the center. Keep your head comfortably still.';$('progress').textContent='3D eye/head registration';return;}const run=s.run,t=(run.kind==='calibration'?targets:checks)[run.index];$('target').style.left=t[0]*100+'%';$('target').style.top=t[1]*100+'%';$('instruction').textContent='Look at the dot. Keep your head still.';$('progress').textContent=`${run.kind==='calibration'?'Calibration':'Validation'} ${run.index+1} / ${run.kind==='calibration'?9:5}`}
$('showGaze').onchange=()=>{if(!$('showGaze').checked)hideCursors();gazeVisibilityStatus();};
$('register3d').onclick=()=>begin('registration3d');
$('gazeModel').onchange=async()=>{
 const active=gazeMode()==='3d',restart=active&&s.running&&(!threeDAvailable());
 if(restart)stop();
 if(active){if($('mode').value==='manual')$('mode').value='right';$('showGaze').checked=true;}
 invalidate('Gaze model changed');update3dStatus();gazeVisibilityStatus();
 message(active?'3D tracking with the selected eye center enabled. Click Calibrate 3D to register and calibrate; gaze preview appears afterward.':'2D PCCR selected. Calibrate for gaze preview; validate before recording.');
 if(restart)await startCamera();
};
for(const id of ['eye3dIpd','eye3dRadius','eye3dFov','eye3dCameraX','eye3dCameraY']){const changed=()=>{invalidate('3D camera/eye settings changed');update3dStatus();};$(id).oninput=changed;$(id).onchange=changed;}
function collect(d,r,now){if(s.run.kind==='registration3d'){collect3dRegistration(d,r,now);return;}const run=s.run;if(now-run.started>120000){cancel('timeout','Two-minute sequence deadline');message('Timed out. Improve the signal and retry.');return}if(now-run.since<700)return;run.total++;const targetPosition=(run.kind==='calibration'?targets:checks)[run.index],frameTarget={x:targetPosition[0],y:targetPosition[1]},framePrediction=gazePrediction(d);if(run.kind==='validation'){run.reviewFrames??=[];const sample=reviewFrame(d,now,run.index);run.reviewFrames.push({...sample,predictions:s.comparison?pairPredictions(s.comparison.models,sample):{[gazeMode()==='3d'?'three':'two']:framePrediction}});}else if(gazeMode()==='3d'&&!twoLights()){run.targetTrace??=[];run.targetTrace.push(reviewFrame(d,now,run.index));}run.observations.push({targetIndex:run.index,valid:d.valid,reason:d.reason,vector:d.valid?d.vector:null,predicted:framePrediction,partialPupil:!!d.pupil?.partial,visibleBoundaryFraction:d.pupil?.visibleFraction??null,estimated:!!d.washoutEstimate,estimateSource:d.washoutEstimate?.source||null});if(run.kind==='validation'&&framePrediction)run.framePoints.push({target:frameTarget,predicted:framePrediction,eyeOriginMm:framePrediction.screenEyeOriginMm||null,vector:d.vector,targetIndex:run.index,sequence:run.total,timestampMs:now});if(run.kind==='validation'&&twoLights()&&d.valid){run.lightFramePoints??={A:[],B:[]};for(const [id,vector] of Object.entries(d.lightVectors||{})){const predicted=predictTwoLight(s.lightModels,{...d,lightId:id,vector,eye3d:d.eye3d?{...d.eye3d,feature:vector}:null});if(predicted)run.lightFramePoints[id].push({target:frameTarget,predicted,targetIndex:run.index,sequence:run.total,eyeOriginMm:predicted.screenEyeOriginMm||null});}}if(!d.valid){run.samples=[];$('instruction').textContent=d.reason;return}const feature=gazeMode()==='3d'&&(run.kind==='calibration'||s.comparison?.selected!=='two')?d.eye3d?.feature:d.vector;if(!feature){run.samples=[];return;}if(twoLights()&&run.samples.length&&run.samples.at(-1).lightId!==d.lightId)run.samples=[];run.samples.push({vector:feature,vector2d:d.vector,lightId:d.lightId,lightVectors:d.lightVectors,geometry:d.pose,lightGeometry:twoLights()?d.lights.map(l=>poseSignature(r,{...d,glint:l.glint})):null,localTarget:gazeMode()==='3d'&&d.eye3d?.valid?targetSlope3d(s.eye3dRegistration,d.eye3d,frameTarget):null});if(run.samples.length<24){$('instruction').textContent=`Hold gaze · ${run.samples.length} / 24 valid frames`;return}const v={x:median(run.samples.map(s=>s.vector.x)),y:median(run.samples.map(s=>s.vector.y))};if(run.samples.some(s=>Math.hypot(s.vector.x-v.x,s.vector.y-v.y)>.012)){run.samples=[];$('instruction').textContent='Signal moved. Hold steady.';return}const t=(run.kind==='calibration'?targets:checks)[run.index],target={x:t[0],y:t[1]};const paired=run.kind==='calibration'&&gazeMode()==='3d'&&!twoLights();const group={...(paired?{vector2d:{x:median(run.samples.map(f=>f.vector2d.x)),y:median(run.samples.map(f=>f.vector2d.y))},trace:run.targetTrace||[],geometry:run.samples.map(f=>f.geometry)}:{}),vector:v,target,lightVectors:twoLights()?summarizeLightVectors(run.samples):null,localTarget:gazeMode()==='3d'&&run.kind==='calibration'?{x:median(run.samples.map(s=>s.localTarget.x)),y:median(run.samples.map(s=>s.localTarget.y))}:null,predicted:framePrediction};if(run.repeatIndex!=null)run.groups[run.repeatIndex]=group;else run.groups.push(group);run.targetTrace=[];run.geometry.push(...run.samples.flatMap(s=>s.lightGeometry||[s.geometry]));run.accepted+=run.samples.length;run.index=run.repeatIndex!=null?9:run.index+1;run.samples=[];run.since=performance.now();
 if(run.index<(run.kind==='calibration'?9:5)){position();return}try{if(run.kind==='calibration'){s.model=fitCurrentCalibration(run);if(s.comparison)run.geometry=run.groups.flatMap(g=>g.geometry);s.ref=Object.fromEntries(['x','y','w','h','gx','gy','radius','eyeAnchorX','eyeAnchorY','eyeSpan'].map(k=>[k,run.geometry.some(r=>Number.isFinite(r[k]))?median(run.geometry.map(r=>r[k]).filter(Number.isFinite)):null]));Object.assign(s.ref,calibrationReflectionBounds(run.geometry));s.ref.partial=run.geometry.some(r=>r.partial);s.calibration={comparison:s.comparison,selectedGazeModel:s.comparison?.selected==='two'?'2d':gazeMode(),priorFixations:run.priorFixations||[],lightModels:s.lightModels||null,gazeModel:gazeMode(),eye3dRegistration:gazeMode()==='3d'?s.eye3dRegistration:null,centerMode:centerMode(),centerSource:thresholdSettings().centerSource,poseReference:{...s.ref},poseMethod:gazeMode()==='3d'?'Registered 3D face rig and eye sphere; bounded head rotation/translation/depth':'Eye corners in face mode; fixed ROI and calibrated P1 range plus 8% crop-width margin in manual mode; P1 alone does not establish head motion',groups:run.groups,viewport:{width:innerWidth,height:innerHeight},camera:s.stream.getVideoTracks()[0].getSettings(),mode:$('mode').value};message(calibrationModelDetail(s.model)+' Calibration complete. Run independent validation to unlock recording.')}else{const summary=validationSummary(run.framePoints,innerWidth,innerHeight),metrics=measureValidation(run.framePoints,innerWidth,innerHeight,run.measurementGeometry),threshold=Math.hypot(innerWidth,innerHeight)*.06,validFraction=run.accepted/run.total;const lightValidation=twoLights()?validateTwoLight(run.lightFramePoints,innerWidth,innerHeight,run.measurementGeometry,threshold):null;const precisionPx=metrics.precisionRmsPx;const worstTarget=metrics.targets.reduce((a,b)=>a.precisionRmsPx>b.precisionRmsPx?a:b).targetIndex;s.validation={worstFixation:run.reviewFrames?{targetIndex:worstTarget,criterion:'largest RMS fixation spread in CSS pixels',frames:run.reviewFrames.filter(f=>f.targetIndex===worstTarget)}:null,selectedGazeModel:s.comparison?.selected==='two'?'2d':gazeMode(),lightValidation,lightFramePoints:run.lightFramePoints||null,gazeModel:gazeMode(),centerMode:centerMode(),centerSource:thresholdSettings().centerSource,metrics,measurementGeometry:run.measurementGeometry,precisionPx,...summary,thresholdPx:threshold,validFraction,points:run.groups,framePoints:run.framePoints,observations:run.observations,eligibleFrames:run.total,stableFrames:run.accepted,discardedOrInvalidFrames:run.total-run.accepted,createdAt:new Date().toISOString()};s.validated=summary.meanPx<=threshold&&summary.p95Px<=threshold*2&&validFraction>=.5&&(!lightValidation||lightValidation.passed);$('error').textContent=summary.meanPx.toFixed(0)+' px';renderValidationMetrics(metrics);$('validationDetail').textContent=`${s.validated?'PASS':'RETRY'} · mean ${summary.meanPx.toFixed(1)} px · median ${summary.medianPx.toFixed(1)} px · p95 ${summary.p95Px.toFixed(1)} px · RMS dispersion ${precisionPx.toFixed(1)} px · stable frames ${(validFraction*100).toFixed(0)}%. Pass: mean ≤ ${threshold.toFixed(0)} px, p95 ≤ ${(threshold*2).toFixed(0)} px, valid frames ≥ 50%.`;$('validationDetail').textContent+=' Worst fixation spread: dot '+(worstTarget+1)+'. Its synchronized measurements are in the session export.';if(lightValidation)$('validationDetail').textContent+=' Light checks: '+Object.entries(lightValidation.lights).map(([id,l])=>id+' '+(l.passed?'PASS':'RETRY')+' ('+(l.metrics?.targets.length||0)+'/3 targets, '+(l.metrics?.sampleCount||0)+'/24 samples)').join(' · ');message(s.validated?'Validation passed for this setup. Recording is available.':'Validation failed. Check signal and recalibrate.')}}catch(e){invalidate(e.message);message(e.message)}cancel('completed','Sequence finished')}
$('calibrate').onclick=requestCalibration;$('validate').onclick=()=>begin('validation');$('cancel').onclick=()=>{cancel();message('Target sequence cancelled. Complete validation before recording.');};document.addEventListener('keydown',e=>{if(e.key==='Escape'&&s.run)$('cancel').click()});
$('record').onclick=()=>{s.detectorEpoch=(s.detectorEpoch||0)+1;updateRecordingSampling(true);s.recording=!s.recording;if(s.recording){s.epoch=performance.now();s.recordBudgetStart={analyzedFrames:s.budget.analyzedFrames,skippedFrames:s.budget.skippedFrames};s.recordSampling={analysisHz:+$('analysisHz').value||20,backend:s.mesh?s.backend:'manual',policy:'Latest complete frame only; intermediate camera frames are not gaze measurements',startedAt:new Date().toISOString(),analyzedFrames:0,skippedFrames:0};s.recordSession=snapshotSession({calibration:s.calibration,model:s.model,validation:s.validation,settings:thresholdSettings()});s.records=[];s.frames=0;s.valid=0;message('Recording derived gaze measurements, including invalid frames.')}buttons()};
$('export').onclick=()=>{updateRecordingSampling();const blob=new Blob([JSON.stringify({schema:'pccr-session-v1',createdAt:new Date().toISOString(),algorithm:'selectable-pupil-or-iris-corneal-reflection-v23-paired-calibration',currentGazeModel:gazeMode(),currentCenterMode:centerMode(),currentDisplayGeometry:readDisplayGeometry(),recording:s.records.length?{...s.recordSession,records:s.records,sampling:s.recordSampling}:null,currentCalibration:s.model?{calibration:s.calibration,model:s.model,settings:thresholdSettings()}:null,currentValidation:s.validation,attempts:s.attempts,currentSampling:{analysisHz:+$('analysisHz').value||20,policy:'Latest complete frame only; intermediate camera frames are not gaze measurements',skippedFrames:s.budget.skippedFrames}},null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='pccr-session-'+Date.now()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};
function setROI(roi){preferences.saveRegion(roi);s.roi=roi;for(const [id,key] of [['roiX','x'],['roiY','y'],['roiW','w'],['roiH','h']])$(id).value=Math.round(roi[key]*100);invalidate('Eye region changed')}
$('applyRoi').onclick=()=>{const r={x:+$('roiX').value/100,y:+$('roiY').value/100,w:+$('roiW').value/100,h:+$('roiH').value/100};if(!Object.values(r).every(Number.isFinite)||r.x<0||r.y<0||r.w<.05||r.h<.05||r.x+r.w>1||r.y+r.h>1){message('Region must lie inside the image, with width and height at least 5%.');return}setROI(r)};
let drag=null;function point(e){const r=canvas.getBoundingClientRect(),scale=Math.min(r.width/canvas.width,r.height/canvas.height),w=canvas.width*scale,h=canvas.height*scale;return{x:Math.max(0,Math.min(1,(e.clientX-r.left-(r.width-w)/2)/w)),y:Math.max(0,Math.min(1,(e.clientY-r.top-(r.height-h)/2)/h))}}
canvas.onpointerdown=e=>{if(s.running&&$('mode').value==='manual'){drag=point(e);canvas.setPointerCapture(e.pointerId)}};canvas.onpointerup=e=>{if(!drag)return;const end=point(e),r={x:Math.min(drag.x,end.x),y:Math.min(drag.y,end.y),w:Math.abs(drag.x-end.x),h:Math.abs(drag.y-end.y)};drag=null;if(r.w>=.05&&r.h>=.05)setROI(r)};
for(const id of ['dark','bright'])$(id).oninput=()=>{$('thresholdMode').value='manual';invalidate('Manual threshold changed');thresholdUI()};$('thresholdMode').onchange=()=>{acquiredThresholds=false;invalidate('Threshold mode changed');thresholdUI()};$('analysisHz').onchange=()=>{invalidate('Analysis rate changed');s.budget=createFrameBudget();s.analysisStarted=performance.now()};$('autoTune').onclick=()=>{if(!s.lastEye||performance.now()-s.lastEye.at>250){message('A fresh eye image is needed for automatic tuning.');return}preferences.useAuto();acquiredThresholds=false;$('thresholdMode').value='auto';invalidate('Automatic thresholds retuned');tuneThresholds(s.lastEye.image,s.lastEye.mask,performance.now(),true)};$('mode').onchange=()=>invalidate('Eye mode changed');
window.addEventListener('resize',()=>invalidate('Viewport resized'));document.addEventListener('visibilitychange',()=>{if(document.hidden){washout.reset();pupilFilter.reset();eyeLocalFilter.reset();diagnostics.stop('tab-hidden');updateRecordingSampling(true);s.recording=false;cancel('interrupted','Tab hidden');s.recovery=null;hideCursors();buttons()}});window.addEventListener('pagehide',stop);buttons();thresholdUI();

$('eye').onclick=event=>{const now=performance.now(),last=s.lastEye;if(!last||now-last.at>250)return;const rect=$('eye').getBoundingClientRect(),w=last.image.width,h=last.image.height,x=(event.clientX-rect.left)*w/rect.width,y=(event.clientY-rect.top)*h/rect.height;const ranked=s.lastGlints.map(g=>({g,d:Math.hypot(g.x-x,g.y-y)})).sort((a,b)=>a.d-b.d);if(!ranked.length||ranked[0].d>6||ranked[1]&&ranked[1].d-ranked[0].d<1){message('Click closer to one amber P1 marker.');return}const g=ranked[0].g;invalidate('P1 selection changed');s.glintTrack={x:g.x/w,y:g.y/h,area:g.area/(w*h),at:now,streak:3,confirmed:true,source:'user',roi:last.cameraRoi?{...last.cameraRoi}:undefined};tuneThresholds(last.image,last.mask,now,$('thresholdMode').value==='auto');message('P1 selected. Fresh matching reflections are required on every frame. Recalibrate before recording.');};
$('resetGlint').onclick=()=>{invalidate('P1 selection cleared');message('P1 selection cleared. Waiting for one unambiguous reflection.');};

for(const id of ['p1Radius','p1MinDiameter'])$(id).oninput=()=>{invalidate('P1 refinement settings changed');thresholdUI()};

function readDisplayGeometry(){return displayGeometry({screenInches:Number($('screenInches').value),viewDistanceCm:Number($('viewDistance').value),screenWidth:globalThis.screen?.width,screenHeight:globalThis.screen?.height,viewportWidth:innerWidth,viewportHeight:innerHeight,dpr:globalThis.devicePixelRatio||1})}
const metricValue=(px,deg)=>Number.isFinite(px)?px.toFixed(1)+' px / '+(Number.isFinite(deg)?'~'+deg.toFixed(2)+'°':'degrees unavailable'):'—';
function fitCurrentCalibration(run){
 const viewport={width:innerWidth,height:innerHeight};
 if(twoLights()){s.lightModels=fitTwoLightModels(run.groups,gazeMode()==='3d'?s.eye3dRegistration:null,viewport);return s.lightModels.A;}
 s.lightModels=null;if(gazeMode()==='3d'){s.comparison=reviewCalibration(run.groups,s.eye3dRegistration,run.measurementGeometry);showFixationReview(run.groups);return s.comparison.models[s.comparison.selected];}return fitCalibration(run.groups,viewport);
}
function calibrationModelDetail(model){
 if(twoLights()&&s.lightModels)return 'Two-light calibration: independent mappings for A and B; each uses at least six distinct targets.';
 const mapping=model?.angularMapping||model,selection=mapping?.modelSelection;
 if(!selection)return '';
 const score=selection.selected==='affine'?selection.affineCvRms:selection.quadraticCvRms;
 return `Calibration mapping: ${selection.selected}; calibration-only omitted-target RMS ${Number.isFinite(score)?score.toFixed(4):'unavailable'} (${selection.units||'mapping units'}).`;
}
function renderValidationMetrics(m){
 $('accuracy').textContent=m?metricValue(m.accuracyPx.mean,m.accuracyDeg?.mean):'—';
 $('precision').textContent=m?metricValue(m.precisionRmsPx,m.precisionRmsDeg):'—';
 $('metricsDetail').textContent=m?m.sampleCount+' resolved validation samples · accuracy p95 '+metricValue(m.accuracyPx.p95,m.accuracyDeg?.p95)+' · radial MAD '+m.precisionRadialMadPx.toFixed(1)+' px · sample-to-sample RMS '+metricValue(m.precisionS2sRmsPx,m.precisionS2sRmsDeg)+' ('+m.adjacentPairs+' adjacent pairs). '+(m.geometry?.valid?'Degrees use the display settings captured at validation start.':'Enter valid display geometry and repeat validation for degrees.'):'Complete five-target validation to measure accuracy and precision.';
 $('metricsRows').innerHTML=m?m.targets.map((t,i)=>'<tr><td>'+(i+1)+'</td><td>'+t.count+'</td><td>'+metricValue(t.accuracyPx.mean,t.accuracyDeg?.mean)+'</td><td>'+metricValue(t.precisionRmsPx,t.precisionRmsDeg)+'</td><td>'+(t.biasPx?t.biasPx.x.toFixed(1)+', '+t.biasPx.y.toFixed(1):'—')+'</td></tr>').join(''):'';
 if(m?.eyeOriginSamples)$('metricsDetail').textContent+=' Angular conversion uses the estimated per-frame 3D eye origin for '+m.eyeOriginSamples+' samples.';
 if(m?.commonBiasPx){const b=m.commonBiasPx;$('metricsDetail').textContent+=` Signed mean error: x ${b.x.toFixed(1)} px, y ${b.y.toFixed(1)} px (positive = right/down). Opposing target errors can cancel; this is diagnostic only.`;}
 if(s.model)$('metricsDetail').textContent+=' '+calibrationModelDetail(s.model);
}
function clearMeasurementValidation(reason='Display measurement settings changed'){if(gazeMode()==='3d'){invalidate('3D display geometry changed; register and calibrate again');update3dStatus();return;}updateRecordingSampling(true);s.recording=false;s.validated=false;s.validation=null;renderValidationMetrics(null);$('error').textContent='—';hideCursors();if(s.run)cancel('invalidated',reason);$('validationDetail').textContent='Display settings changed. Repeat validation; calibration is retained.';buttons();thresholdUI()}
for(const id of ['screenInches','viewDistance'])$(id).oninput=()=>clearMeasurementValidation();
renderValidationMetrics(null);

$('centerMode').onchange=()=>{invalidate('Tracking center changed to '+centerMode());$('centerModeStatus').textContent=centerMode()==='iris'?'Experimental iris-center + P1. Requires a fresh face-mesh iris estimate; not validated for monochrome IR. Calibrate and validate this mode separately.':'Pupil-center + P1, measured from camera pixels. Manual close-up IR mode is supported.';message(centerAvailable()?'Tracking center changed. Calibrate and validate this mode before recording.':'Iris center requires face mesh. Stop the camera, choose a face-mesh eye, and restart.');};
$('irisDetector').onchange=()=>{invalidate('Iris detector changed to '+irisDetector());$('centerModeStatus').textContent=irisDetector()==='pixel'?'Pixel iris edges require a fresh face-mesh guide and opposed visible image arcs. No mesh fallback; calibrate and validate separately.':'Face-mesh iris center selected. Calibrate and validate separately.';};
$('lightMode').onchange=()=>{invalidate('IR light source mode changed');$('twoLightStatus').textContent=twoLights()?'Show both reflections briefly to acquire A and B, then calibrate both light mappings.':'One-light identity tracking selected. Calibrate and validate again.';};

for(const id of ['pupilBackend','swirskiMinRadius','swirskiMaxRadius'])$(id).onchange=()=>{invalidate('Pupil detector settings changed');message('Detector settings changed. Start the camera, then calibrate and validate.');};

$('pupilSmoothing').onchange=()=>{invalidate('Pupil smoothing changed');message('Pupil smoothing changed. Calibrate and validate this setting before recording.');};

for(const id of ['washoutRecovery','allowGlintProxy'])$(id).onchange=()=>{invalidate('Washout recovery settings changed');message('Recovery settings changed. Recalibrate/validate; recovery estimates remain excluded from measured samples.');};

function reviewFrame(d,now,targetIndex){
 const eye=d.eye3d;
 const eye3d=eye?.valid?{valid:true,center:eye.center,feature:eye.feature,rotation:eye.rotation,centerMode:eye.centerMode,centerSource:eye.centerSource,directionModel:eye.directionModel,rotationDeg:eye.rotationDeg,depthRatio:eye.depthRatio}:null;
 const pupil=d.rawPupil||d.pupil;
 const point=p=>p?{x:p.x,y:p.y}:null;
 return {targetIndex,timestampMs:now,mediaTimeSeconds:s.sampleMediaTime,valid:d.valid,reason:d.reason,
  normalizedCameraRoi:d.glint||pupil?s.lastEye?.cameraRoi:null,
  pupilCropPx:point(pupil),pupilDiameterPx:pupil?2*Math.sqrt(pupil.a*pupil.b):null,
  p1CropPx:point(d.glint),lightId:d.glint?(d.lightId||'single'):null,rawVector:d.rawVector||(d.pairSupported?d.vector:null),
  vector2d:d.pairSupported?d.vector:null,eye3d};
}

function showFixationReview(groups){
 const report=s.comparison,format=v=>Number.isFinite(v)?v.toFixed(2)+'°':'unavailable';
 const modelName=report.selected==='three'?'3D':'2D';
 const lines=['Active mapping: '+modelName+' · nine-target held-out RMS: 2D '+format(report.scores.two)+' / 3D '+format(report.scores.three),
 'Dot   Held-out RMS (2D / 3D)   Resolved frames (2D / 3D / analyzed)'];
 if(report.scores.two===null||report.scores.three===null)lines.unshift('Incomplete paired comparison. Using the available mapping, preferring the requested 3D mode.');
 const options=[];
 for(const row of report.rows){
  const c=row.coverage;
  lines.push((row.targetIndex+1)+'     '+format(row.two)+' / '+format(row.three)+'      '+c.two+' / '+c.three+' / '+c.total);
  options.push(new Option('Dot '+(row.targetIndex+1),String(row.targetIndex)));
 }
 $('repeatDot').replaceChildren(...options);
 $('repeatDot').value=String(report.worst??0);
 $('comparisonResults').textContent=lines.join('\n');
 const renderTrace=()=>{
  const i=Number($('repeatDot').value),row=report.rows[i],trace=groups[i].trace;
  const view=$('fixationView').value==='raw'?'raw':'screen';
  $('fixationCaption').textContent=view==='screen'
   ?'Numbered rings mark the calibration targets. Small dots show estimated gaze on the screen, colored by target. Each estimate uses a mapping fitted without that target. Select a ring to inspect it.'
   :'Points show raw center–P1 displacement in eye widths. Lines connect neighboring targets. Use this view to compare overlap.';
  $('fixationPlot').innerHTML=fixationPlot(groups,i,view,report);
  const traceLine=axis=>{
   const values=trace.map(f=>f.rawVector?.[axis]).filter(Number.isFinite);
   if(!values.length)return 'unavailable';
   const lo=Math.min(...values),hi=Math.max(...values);
   const plot=Array.from({length:Math.min(64,trace.length)},(_,j)=>{
    const v=trace[Math.floor(j*trace.length/Math.min(64,trace.length))].rawVector?.[axis];
    return Number.isFinite(v)?'▁▂▃▄▅▆▇█'[Math.round(7*(v-lo)/(hi-lo||1))]:'·';
   }).join('');
   return plot+'  ['+lo.toFixed(4)+', '+hi.toFixed(4)+']';
  };
  const high=report.rows.filter(r=>r[report.selected]>1&&r.spread!==null&&r.spread<=.012);
  const tip=row.reason||((row[report.selected]??0)>1?(row.spread>.012?'Large error and variable center–P1 signal. Repeat this dot.':high.length>1?'Several steady dots exceed 1°. Inspect the mapping and eye features.':'Large held-out error. Check fixation and repeat this dot.'):'');
  $('comparisonResults').textContent=[...lines,'','Dot '+(i+1)+' raw center–P1 displacement (eye widths)', 'x '+traceLine('x'),'y '+traceLine('y'),tip].join('\n');
 };
 $('fixationPlot').onclick=event=>{const dot=event.target.closest('[data-dot]');if(dot){$('repeatDot').value=dot.dataset.dot;renderTrace();}};
 $('fixationView').onchange=renderTrace;$('repeatDot').onchange=renderTrace;renderTrace();$('fixationReview').hidden=false;
}
$('repeatFixation').onclick=()=>{
 if(!s.comparison||!s.model||s.run||s.recording)return;
 const index=Number($('repeatDot').value),previous=s.calibration;
 if(!Number.isInteger(index)||!previous.groups[index])return;
 const backup={comparison:s.comparison,model:s.model,ref:s.ref,calibration:previous};
 begin('calibration');
 if(s.run?.kind!=='calibration')return;
 s.run.repeatBackup=backup;s.run.groups=previous.groups.slice();s.run.index=index;s.run.repeatIndex=index;
 s.run.priorFixations=[...(previous.priorFixations||[]),{targetIndex:index,group:previous.groups[index],scores:previous.comparison.scores,rows:previous.comparison.rows}];
 position();
};

update3dStatus();gazeVisibilityStatus();
$('centerModeStatus').textContent=centerMode()==='iris'?'Iris center + measured P1. Face-mesh eye region required.':'Pupil center + measured P1.';
if(navigator.mediaDevices)cameraList().then(list=>{if(!s.starting&&!s.running&&list.length)displayDevices(list,$('device').value);});

if(preferences.region){s.roi=preferences.region;for(const [id,key] of [['roiX','x'],['roiY','y'],['roiW','w'],['roiH','h']])$(id).value=Math.round(s.roi[key]*100);}
$('twoLightStatus').textContent=twoLights()?'Show both reflections briefly to acquire A and B.':'One-light P1 tracking selected.';
