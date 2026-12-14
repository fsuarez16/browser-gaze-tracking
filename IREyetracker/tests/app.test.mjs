import {parseDiagnosticRecording,replayDiagnosticFrame} from '../diagnostic-recording.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {EYES} from '../eye-regions.js';

test('synthetic camera runs calibration, validation, recording, stall and export after stop',async()=>{
 let now=0,nextFrame,exported,stopped=false,lightOffset=0,glintPresent=true,glintOffset=0,extraGlint=false,pupilScale=1,pupilPresent=true;
 const nodes=new Map(),events={};
 function pixels(w,h){const data=new Uint8ClampedArray(w*h*4),target=nodes.get('target'),tx=parseFloat(target?.style.left||'50')/100,ty=parseFloat(target?.style.top||'50')/100,px=w*.5+(tx-.5)*w*.15,py=h*.5+(ty-.5)*h*.2;for(let y=0;y<h;y++)for(let x=0;x<w;x++){let v=130;if(pupilPresent&&((x-px)/(w*.11*pupilScale))**2+((y-py)/(h*.15*pupilScale))**2<1)v=22;if(glintPresent&&Math.hypot(x-w*.53-glintOffset,y-h*(28/60))<=1.5)v=255;if(extraGlint&&Math.hypot(x-w*.75,y-h*(28/60))<=1.5)v=255;v=Math.max(0,Math.min(255,v+lightOffset));data.set([v,v,v,255],(y*w+x)*4)}return data}
 function element(id=''){const e={id,value:'',disabled:false,hidden:false,textContent:'',style:{},width:200,height:120,currentTime:0,videoWidth:200,videoHeight:120,play:async()=>{},click(){this.onclick?.()},replaceChildren(){},setPointerCapture(){},getBoundingClientRect(){return{x:0,y:0,left:0,top:0,width:200,height:120}},getContext(){return {canvas:e,drawImage(){},clearRect(){},fillRect(){},setLineDash(){},putImageData(){},strokeRect(){},beginPath(){},closePath(){},ellipse(){},arc(){},stroke(){},moveTo(){},lineTo(){},getImageData(){return {data:pixels(e.width,e.height),width:e.width,height:e.height}}}}};return e}
 globalThis.document={hidden:false,getElementById(id){if(!nodes.has(id))nodes.set(id,element(id));return nodes.get(id)},createElement:()=>element(),addEventListener(name,fn){events[name]=fn}};
 globalThis.window={addEventListener(name,fn){events[name]=fn}};
 Object.defineProperty(globalThis,'performance',{configurable:true,value:{now:()=>now}});
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{mediaDevices:{getUserMedia:async()=>({getTracks:()=>[{stop(){stopped=true}}],getVideoTracks:()=>[{getSettings:()=>({width:200,height:120})}]}),enumerateDevices:async()=>[]}}});
 Object.defineProperty(globalThis,'screen',{configurable:true,value:{width:1920,height:1080}});globalThis.isSecureContext=true;globalThis.innerWidth=1000;globalThis.innerHeight=800;globalThis.Option=class{};
 globalThis.ImageData=class{constructor(data,width,height){Object.assign(this,{data,width,height})}};
 globalThis.requestAnimationFrame=fn=>{nextFrame=fn;return 1};globalThis.cancelAnimationFrame=()=>{};
 const create=URL.createObjectURL,revoke=URL.revokeObjectURL;URL.createObjectURL=blob=>{exported=blob;return 'blob:test'};URL.revokeObjectURL=()=>{};
 const app=await import('../app.js');
 const get=id=>document.getElementById(id);
 get('showGaze').checked=true;
 get('pupilSmoothing').checked=true;get('pupilBackend').value='custom';get('swirskiMinRadius').value='3';get('swirskiMaxRadius').value='45';get('screenInches').value='24';get('viewDistance').value='60';get('mode').value='manual';get('dark').value='65';get('bright').value='225';
 await get('start').onclick();assert.equal(get('calibrate').disabled,false);assert.equal(get('record').disabled,true);
 get('thresholdMode').value='manual';get('eye').onclick({clientX:106,clientY:56});
 assert.equal(get('dark').value,'65');assert.equal(get('bright').value,'225');assert.match(get('status').textContent,/P1 selected/);
 get('resetGlint').onclick();
 function frame(fresh=true){now+=34;if(fresh)get('video').currentTime+=.034;nextFrame()}
 function settleAuto(){for(let i=0;i<90&&get('calibrate').disabled;i++)frame();}
 get('saveEyeVideo').checked=false;get('recordEyeSample').onclick();for(let i=0;i<6;i++)frame();get('stopEyeSample').onclick();
 assert.equal(get('downloadEyeSample').disabled,false,get('eyeSampleStatus').textContent);get('downloadEyeSample').onclick();
 const diagnostic=parseDiagnosticRecording(await exported.text());assert.ok(diagnostic.frames.length>=2);assert.ok(diagnostic.frames.every(f=>replayDiagnosticFrame(f).comparison.validityMatches));
 assert.ok(diagnostic.frames.every(f=>{const c=replayDiagnosticFrame(f).comparison;return c.pupilCenterDifferencePx===null||c.pupilCenterDifferencePx<1e-9}));
 get('calibrate').onclick();for(let i=0;i<1000&&!get('overlay').hidden;i++)frame();
 assert.equal(get('overlay').hidden,true);assert.equal(get('validate').disabled,false);assert.equal(get('record').disabled,true);
 get('export').onclick();const calibrationOnly=JSON.parse(await exported.text());
 assert.equal(calibrationOnly.recording,null);assert.ok(calibrationOnly.currentCalibration.model.modelSelection);
 assert.equal(calibrationOnly.currentCalibration.calibration.groups.length,9);
 pupilScale=.65;get('validate').onclick();for(let i=0;i<1000&&!get('overlay').hidden;i++)frame();
 assert.equal(get('record').disabled,false,get('validationDetail').textContent);pupilScale=1;
 assert.match(get('accuracy').textContent,/px.*°/);assert.match(get('precision').textContent,/px.*°/);assert.match(get('metricsRows').innerHTML,/<tr>/);
 get('validate').onclick();assert.equal(get('accuracy').textContent,'—');assert.equal(get('precision').textContent,'—');assert.equal(get('metricsRows').innerHTML,'');get('cancel').onclick();assert.equal(get('record').disabled,true);get('validate').onclick();for(let i=0;i<1000&&!get('overlay').hidden;i++)frame();assert.equal(get('record').disabled,false,get('validationDetail').textContent);
 get('record').onclick();for(let i=0;i<10;i++)frame();for(let i=0;i<20;i++)frame(false);
 glintPresent=false;for(let i=0;i<12;i++)frame();
 glintPresent=true;glintOffset=7;for(let i=0;i<12;i++)frame();
 assert.equal(get('cursor').hidden,true,'A replacement P1 must not inherit the existing calibration');
 glintOffset=0;for(let i=0;i<12;i++)frame();assert.equal(get('cursor').hidden,false,get('diagnostic').textContent);
 get('stop').onclick();assert.equal(stopped,true);assert.equal(get('record').disabled,true);assert.equal(get('export').disabled,false);
 get('export').onclick();const data=JSON.parse(await exported.text());assert.ok(data.recording.model);assert.ok(data.recording.validation.metrics.accuracyDeg);assert.equal(data.recording.validation.measurementGeometry.viewDistanceCm,60);assert.equal(data.recording.validation.metrics.targets.length,5);assert.equal(data.recording.sampling.analysisHz,20);assert.ok(data.recording.sampling.skippedFrames>0);assert.ok(data.recording.sampling.analyzedFrames>0);assert.ok(data.recording.sampling.endedAt);assert.equal(data.recording.validation.count>=120,true);assert.ok(data.recording.records.some(row=>row.reason==='Stale camera frame'));assert.ok(data.recording.records.some(row=>row.valid));
 assert.equal(data.recording.settings.pupilSmoothing,true);assert.equal(data.recording.settings.pupilFilterParameters.algorithm,'one-euro');assert.ok(data.recording.records.some(row=>row.valid&&row.pupilFilter==='one-euro'&&row.rawPupil&&row.pupil&&row.rawVector));
 const poseRef=data.recording.calibration.poseReference;
 assert.ok(['gxMin','gxMax','gyMin','gyMax'].every(k=>Number.isFinite(poseRef[k])));
 assert.ok(poseRef.gxMin<=poseRef.gxMax&&poseRef.gyMin<=poseRef.gyMax);
 // A cancelled old permission request must not capture a newer camera session.
 let resolveOld,notifyRequest,oldStopped=false;
 const requested=new Promise(resolve=>{notifyRequest=resolve});
 navigator.mediaDevices.getUserMedia=()=>new Promise(resolve=>{resolveOld=resolve;notifyRequest()});
 const oldStart=get('start').onclick();await requested;get('stop').onclick();
 const newer={getTracks:()=>[{stop(){}}],getVideoTracks:()=>[{getSettings:()=>({width:200,height:120})}]};
 navigator.mediaDevices.getUserMedia=async()=>newer;
 await get('start').onclick();resolveOld({getTracks:()=>[{stop(){oldStopped=true}}]});await oldStart;
 assert.equal(oldStopped,true);assert.equal(get('video').srcObject,newer);
 // A frozen video cannot leave a target sequence open forever.
 get('calibrate').onclick();now+=121000;nextFrame();assert.equal(get('overlay').hidden,true);assert.match(get('status').textContent,/timed out/i);
 get('export').onclick();const afterTimeout=JSON.parse(await exported.text());assert.ok(afterTimeout.attempts.some(a=>a.outcome==='timeout'));assert.ok(afterTimeout.recording.model);assert.doesNotMatch(get('validationDetail').textContent,/PASS/);
 get('stop').onclick();
 // Exercise the actual default face branch with a mocked landmark provider.
 const lm=Array.from({length:478},()=>({x:.5,y:.5}));
 for(const [side,cx] of [['right',60],['left',140]]){
  const config=EYES[side];config.contour.forEach((id,i)=>{const angle=side==='right'?Math.PI-i*Math.PI/8:i*Math.PI/8;lm[id]={x:(cx+25*Math.cos(angle))/200,y:(60+8*Math.sin(angle))/120}});lm[config.iris]={x:cx/200,y:.5};
 }
 let faceVisible=true,meshClosed=false;
 const mesh={detectForVideo:()=>({faceLandmarks:faceVisible?[lm]:[]}),close(){meshClosed=true}};
 get('mode').value='right';get('showMesh').checked=true;
 await app.startCamera({meshLoader:async()=>({landmarker:mesh,connections:[{start:33,end:133}]})});
 assert.match(get('meshStatus').textContent,/Eye mesh active/);assert.match(get('otherEyeLabel').textContent,/left/);assert.ok(get('eye').width>=40);assert.ok(get('otherEye').width>=40);
 get('calibrate').onclick();for(let i=0;i<1500&&!get('overlay').hidden;i++)frame();assert.equal(get('validate').disabled,false,get('status').textContent);
 get('validate').onclick();for(let i=0;i<1500&&!get('overlay').hidden;i++)frame();assert.equal(get('record').disabled,false,get('validationDetail').textContent);
 faceVisible=false;frame();frame();assert.equal(get('cursor').hidden,true);assert.match(get('meshStatus').textContent,/Face lost/);
 faceVisible=true;for(let i=0;i<8;i++)frame();assert.match(get('meshStatus').textContent,/Eye mesh active/);
 // Lower lids in the running face pipeline: preserve current pixel-based
 // gaze and record that its hidden contour was reconstructed.
 for(const [side,cx] of [['right',60],['left',140]])EYES[side].contour.forEach((id,i)=>{const angle=side==='right'?Math.PI-i*Math.PI/8:i*Math.PI/8;lm[id]={x:(cx+25*Math.cos(angle))/200,y:(60+5*Math.sin(angle))/120}});
 for(let i=0;i<8;i++)frame();assert.equal(get('cursor').hidden,false,get('diagnostic').textContent);
 get('record').onclick();for(let i=0;i<5;i++)frame();get('record').onclick();get('export').onclick();const partialSession=JSON.parse(await exported.text());assert.ok(partialSession.recording.records.some(row=>row.valid&&row.partialPupil));
 for(const id of EYES.right.contour)lm[id]={...lm[id],y:.5};frame();frame();assert.equal(get('cursor').hidden,true);
 get('stop').onclick();assert.equal(meshClosed,true);
 // Automatic setup selects numeric thresholds, then freezes them through
 // calibration/validation/recording even if illumination changes.
 get('mode').value='manual';get('thresholdMode').value='auto';get('analysisHz').value='20';
 await get('start').onclick();assert.equal(get('calibrate').disabled,true,'Automatic setup must collect supported temporal history');settleAuto();assert.equal(get('calibrate').disabled,false,get('thresholdStatus').textContent);
 assert.equal(get('thresholdMode').value,'manual');assert.equal(get('dark').disabled,false);assert.equal(get('bright').disabled,false);
 const frozen={dark:get('dark').value,bright:get('bright').value};
 get('calibrate').onclick();lightOffset=20;for(let i=0;i<8;i++)frame();assert.equal(get('dark').value,frozen.dark);assert.equal(get('bright').value,frozen.bright);lightOffset=0;for(let i=0;i<1500&&!get('overlay').hidden;i++)frame();
 assert.equal(get('dark').value,frozen.dark);assert.equal(get('bright').value,frozen.bright);assert.equal(get('validate').disabled,false,get('status').textContent);
 get('validate').onclick();for(let i=0;i<1500&&!get('overlay').hidden;i++)frame();assert.equal(get('record').disabled,false,get('validationDetail').textContent);
 get('record').onclick();for(let i=0;i<8;i++)frame();get('record').onclick();get('export').onclick();let automatic=JSON.parse(await exported.text());assert.equal(automatic.recording.settings.thresholdAcquisition,'acquired-manual');assert.equal(automatic.recording.settings.p1RoiRadius,0);assert.equal(automatic.recording.settings.p1MinDiameter,1.5);assert.ok(automatic.recording.records.some(row=>row.valid&&row.p1Refinement?.diameter>0));assert.equal(automatic.recording.settings.dark,+frozen.dark);assert.ok(automatic.recording.records.every(r=>r.thresholds.dark===+frozen.dark));
 get('viewDistance').value='65';get('viewDistance').oninput();assert.equal(get('record').disabled,true);assert.equal(get('validate').disabled,false);assert.equal(get('accuracy').textContent,'—');get('export').onclick();const savedGeometry=JSON.parse(await exported.text());assert.equal(savedGeometry.recording.validation.measurementGeometry.viewDistanceCm,60);get('validate').onclick();for(let i=0;i<1500&&!get('overlay').hidden;i++)frame();assert.equal(get('record').disabled,false,get('validationDetail').textContent);get('record').onclick();for(let i=0;i<8;i++)frame();get('export').onclick();const beforeRate=JSON.parse(await exported.text());get('analysisHz').value='10';get('analysisHz').onchange();get('export').onclick();const afterRate=JSON.parse(await exported.text());assert.equal(afterRate.recording.sampling.analysisHz,20);assert.ok(afterRate.recording.sampling.analyzedFrames>=0);assert.ok(afterRate.recording.sampling.skippedFrames>=0);assert.equal(afterRate.recording.sampling.analyzedFrames,beforeRate.recording.sampling.analyzedFrames);assert.ok(afterRate.recording.sampling.endedAt);automatic=afterRate;
 get('p1Radius').value='6';get('p1Radius').oninput();assert.equal(get('validate').disabled,true);assert.equal(get('record').disabled,true);assert.match(get('validationDetail').textContent,/P1 refinement settings changed/);get('p1Radius').value='0';get('p1Radius').oninput();get('dark').value='100';get('dark').oninput();assert.equal(get('thresholdMode').value,'manual');assert.equal(get('validate').disabled,true);get('export').onclick();const retained=JSON.parse(await exported.text());assert.equal(retained.recording.settings.thresholdAcquisition,'acquired-manual');assert.deepEqual(retained.recording.sampling,automatic.recording.sampling);
 get('autoTune').onclick();assert.equal(get('thresholdMode').value,'auto');assert.equal(get('validate').disabled,true);settleAuto();assert.equal(get('calibrate').disabled,false,get('thresholdStatus').textContent);
 get('stop').onclick();
 // A cached automatic sweep must not supply markers for a new image.
 get('mode').value='manual';get('thresholdMode').value='auto';extraGlint=true;glintPresent=true;
 await get('start').onclick();assert.match(get('thresholdStatus').textContent,/Multiple reflection/);
 glintPresent=false;now+=100;get('video').currentTime+=.1;nextFrame();
 get('eye').onclick({clientX:106,clientY:56});assert.match(get('status').textContent,/Click closer/);
 extraGlint=false;glintPresent=true;get('stop').onclick();
 // A superseded asynchronous locator load must not overwrite the current
 // GPU/CPU backend label or close the replacement camera session.
 for(const [side,cx] of [['right',60],['left',140]])EYES[side].contour.forEach((id,i)=>{const angle=side==='right'?Math.PI-i*Math.PI/8:i*Math.PI/8;lm[id]={x:(cx+25*Math.cos(angle))/200,y:(60+8*Math.sin(angle))/120}});
 get('mode').value='right';get('analysisHz').value='20';let releaseMesh,notifyLoading,staleMeshClosed=false;const meshLoading=new Promise(resolve=>{notifyLoading=resolve});
 const oldMeshStart=app.startCamera({meshLoader:()=>{notifyLoading();return new Promise(resolve=>{releaseMesh=resolve})}});await meshLoading;get('stop').onclick();
 const gpuMesh={detectForVideo:()=>({faceLandmarks:[lm]}),close(){}};await app.startCamera({meshLoader:async()=>({landmarker:gpuMesh,backend:'GPU'})});
 releaseMesh({landmarker:{close(){staleMeshClosed=true}},backend:'CPU'});await oldMeshStart;frame();frame();assert.equal(staleMeshClosed,true);assert.match(get('meshStatus').textContent,/GPU/);get('stop').onclick();
 // Iris mode has its own calibration and remains independent of pupil pixels.
 get('mode').value='manual';get('centerMode').value='iris';get('centerMode').onchange();
 get('calibrate').onclick();assert.match(get('status').textContent,/requires face-mesh/);assert.equal(get('record').disabled,true);
 get('mode').value='right';get('thresholdMode').value='auto';pupilPresent=false;
 let facePresent=true;
 const irisMesh={close(){},detectForVideo(){
  if(!facePresent)return {faceLandmarks:[]};
  const tx=parseFloat(get('target').style.left||'50')/100,ty=parseFloat(get('target').style.top||'50')/100;
  for(const [side,cx] of [['right',60],['left',140]]){
   const id=EYES[side].iris,x=cx+(tx-.5)*12,y=60+(ty-.5)*8;lm[id]={x:x/200,y:y/120};
   for(let k=0;k<4;k++){const a=k*Math.PI/2;lm[id+1+k]={x:(x+6*Math.cos(a))/200,y:(y+5*Math.sin(a))/120}}
  }
  return {faceLandmarks:[lm]};
 }};
 await app.startCamera({meshLoader:async()=>({landmarker:irisMesh,backend:'GPU'})});
 settleAuto();
 assert.equal(get('thresholdMode').value,'manual');
 const firstBright=get('bright').value;
 get('bright').value=Number(firstBright)-2;get('bright').oninput();
 facePresent=false;frame();frame();facePresent=true;frame();
 assert.equal(Number(get('bright').value),Number(firstBright)-2);
 assert.equal(get('thresholdMode').value,'manual');
 facePresent=false;for(let i=0;i<30;i++)frame();facePresent=true;frame();
 assert.equal(get('thresholdMode').value,'auto');
 assert.equal(get('calibrate').disabled,true);
 settleAuto();assert.equal(get('thresholdMode').value,'manual');
 assert.equal(get('calibrate').disabled,false,get('thresholdStatus').textContent);
 get('calibrate').onclick();for(let i=0;i<1500&&!get('overlay').hidden;i++)frame();
 assert.equal(get('validate').disabled,false,get('diagnostic').textContent);
 get('validate').onclick();for(let i=0;i<1500&&!get('overlay').hidden;i++)frame();
 assert.equal(get('record').disabled,false,get('validationDetail').textContent);assert.equal(get('quality').textContent,'MESH');assert.doesNotMatch(get('diagnostic').textContent,/undefined/);assert.match(get('diagnostic').textContent,/pupil fitting disabled/);
 get('record').onclick();for(let i=0;i<8;i++)frame();
 facePresent=false;for(let i=0;i<40;i++)frame();facePresent=true;frame();frame();
 assert.equal(get('thresholdMode').value,'auto');
 assert.equal(get('validate').disabled,true,'A new face visit invalidates the previous calibration before retuning');
 assert.equal(get('record').disabled,true);
 get('centerMode').value='pupil';get('centerMode').onchange();
 assert.equal(get('record').disabled,true);assert.equal(get('validate').disabled,true);assert.equal(get('accuracy').textContent,'—');
 get('export').onclick();const irisSession=JSON.parse(await exported.text());
 assert.equal(irisSession.recording.settings.centerMode,'iris');assert.equal(irisSession.recording.calibration.centerMode,'iris');assert.equal(irisSession.recording.validation.centerMode,'iris');
 assert.ok(irisSession.recording.records.some(row=>row.valid&&row.centerMode==='iris'&&row.confidence===null&&row.trackingCenter));
 assert.equal(irisSession.currentCenterMode,'pupil');assert.ok(irisSession.recording.sampling.endedAt);
 pupilPresent=true;get('stop').onclick();
 // Selecting 3D fixes incompatible setup controls and enables visualization.
 get('mode').value='manual';get('centerMode').value='iris';get('showGaze').checked=false;get('gazeModel').value='3d';
 await get('gazeModel').onchange();
 assert.equal(get('mode').value,'right');assert.equal(get('centerMode').value,'iris','Selecting 3D must preserve the requested tracking center');assert.equal(get('showGaze').checked,true);
 assert.equal(get('calibrate').textContent,'Calibrate 3D');
 assert.equal(get('calibrate').disabled,false,'3D setup may start the camera rather than leaving its action grey');
 get('thresholdMode').value='auto';
 await app.startCamera({meshLoader:async()=>({landmarker:gpuMesh,backend:'GPU'})});
 await get('calibrate').onclick();
 assert.equal(get('calibrate').textContent,'Preparing 3D…');
 assert.equal(get('calibrate').disabled,true,'Only the active preparation disables duplicate starts');
 for(let i=0;i<40;i++)frame();
 assert.match(get('calibrationReady').textContent,/full face|head geometry/);
 assert.equal(get('overlay').hidden,true,'Missing 3D geometry cannot start registration or fabricate a pose');
 get('stop').onclick();
 assert.equal(get('calibrate').disabled,false,'Stopping clears the pending preparation and allows retry');
 // Complete a registered one-light run, replace one fixation, then validate.
 for(const id of [33,133,362,263])lm[id].z=0;
 lm[10]={x:.5,y:.1,z:0};lm[152]={x:.5,y:.9,z:0};
 get('thresholdMode').value='manual';get('bright').value='225';
 await app.startCamera({meshLoader:async()=>({landmarker:irisMesh,backend:'GPU'})});
 await get('calibrate').onclick();
 for(let i=0;i<1500&&get('validate').disabled;i++)frame();
 assert.equal(get('validate').disabled,false,get('status').textContent+' '+get('instruction').textContent);
 assert.equal(get('fixationReview').hidden,false);
 assert.match(get('comparisonResults').textContent,/nine-target held-out RMS/);
 const scatter=get('fixationPlot');
 const anchors=()=>[...scatter.innerHTML.matchAll(/data-dot="(\d+)" transform="translate\(([^)]+)\)"/g)].map(m=>m[2].split(' ').map(Number));
 const positions=anchors();assert.equal(positions.length,9);
 assert.ok(positions[0][0]<positions[1][0]&&positions[1][0]<positions[2][0]);
 assert.ok(positions[0][1]<positions[3][1]&&positions[3][1]<positions[6][1]);
 assert.equal(scatter.innerHTML.match(/data-dot=/g).length,9);
 scatter.onclick({target:{closest:()=>({dataset:{dot:'6'}})}});
 assert.equal(get('repeatDot').value,'6');
 assert.deepEqual(anchors(),positions);
 get('fixationView').value='raw';get('fixationView').onchange();
 assert.equal(scatter.innerHTML.match(/class="cluster-neighbor"/g).length,12);
 get('fixationView').value='screen';get('fixationView').onchange();
 assert.match(get('comparisonResults').textContent,/Dot 7 raw center/);
 get('repeatDot').value='0';get('repeatFixation').onclick();
 for(let i=0;i<120&&!get('overlay').hidden;i++)frame();
 assert.deepEqual(anchors(),positions);
 get('validate').onclick();for(let i=0;i<1500&&!get('overlay').hidden;i++)frame();
 get('export').onclick();const paired=JSON.parse(await exported.text());
 assert.equal(paired.currentCalibration.calibration.priorFixations[0].targetIndex,0);
 assert.equal(paired.currentCalibration.calibration.comparison.rows.length,9);
 assert.ok(paired.currentValidation.worstFixation.frames.some(f=>f.predictions.two&&f.predictions.three&&f.p1CropPx));
 get('stop').onclick();
 // Two-light calibration can collect A on six targets while B remains
 // visible everywhere; validation checks both mappings even if B is active.
 get('gazeModel').value='2d';await get('gazeModel').onchange();get('mode').value='manual';get('centerMode').value='pupil';get('centerMode').onchange();
 get('lightMode').value='two';get('lightMode').onchange();get('thresholdMode').value='manual';get('bright').value='225';get('dark').value='65';
 pupilPresent=true;glintPresent=true;extraGlint=true;
 await app.startCamera();for(let i=0;i<16;i++)frame();assert.match(get('twoLightStatus').textContent,/2 \/ 2 visible/);
 assert.equal(get('lightMode').disabled,true);get('calibrate').onclick();
 for(let i=0;i<1800&&!get('overlay').hidden;i++){glintPresent=parseFloat(get('target').style.left||'50')<70;frame();}
 assert.equal(get('validate').disabled,false,get('status').textContent+' '+get('instruction').textContent);
 get('validate').onclick();for(let i=0;i<1800&&!get('overlay').hidden;i++){glintPresent=parseFloat(get('target').style.left||'50')<70;frame();}
 assert.equal(get('record').disabled,false,get('validationDetail').textContent);assert.match(get('validationDetail').textContent,/A PASS.*B PASS/);
 get('record').onclick();glintPresent=true;extraGlint=false;for(let i=0;i<16;i++)frame();
 glintPresent=false;extraGlint=true;for(let i=0;i<16;i++)frame();get('record').onclick();get('export').onclick();
 const dual=JSON.parse(await exported.text());assert.ok(dual.recording.calibration.lightModels.A);assert.ok(dual.recording.calibration.lightModels.B);
 assert.equal(dual.recording.validation.lightValidation.passed,true);
 for(const id of ['A','B'])assert.ok(dual.recording.records.some(r=>r.valid&&r.lightId===id&&r.visibleGlints.length===1),id+' must track alone');
 get('stop').onclick();get('lightMode').value='one';get('lightMode').onchange();glintPresent=true;extraGlint=false;
 URL.createObjectURL=create;URL.revokeObjectURL=revoke;
});
