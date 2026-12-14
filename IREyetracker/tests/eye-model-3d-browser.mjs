import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({channel:'msedge',headless:true});
let page;
try{
 page=await browser.newPage({viewport:{width:1280,height:900}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(process.env.PCCR_URL||'http://127.0.0.1:4173');
 await page.selectOption('#mode','right');await page.selectOption('#thresholdMode','auto');
 const trackingCenter=process.env.PCCR_CENTER_MODE||'pupil';
 await page.selectOption('#centerMode',trackingCenter);
 await page.fill('#screenInches','24');await page.fill('#viewDistance',process.env.PCCR_3D_TEST_DISTANCE||'100');
 await page.fill('#swirskiMinRadius','18');await page.fill('#swirskiMaxRadius','28');
 await page.selectOption('#gazeModel','3d');
 await page.evaluate(async()=>{
  const {EYES}=await import('./eye-regions.js'),{displayGeometry}=await import('./validation-metrics.js');
  const {registerEye3d,eyePose3d}=await import('./eye-model-3d.js');
  const irisOnly=document.querySelector('#centerMode').value==='iris';
  const baselineDepth=+document.querySelector('#viewDistance').value*10;
  const width=1280,height=960,focal=360*baselineDepth/63,c=document.createElement('canvas');c.width=width;c.height=height;const ctx=c.getContext('2d');
  const baseline={width,height,center:[640,480,0],right:[460,480,0],left:[820,480,0],span:360,rotation:[1,0,0,0,1,0,0,0,1]};
  const display=displayGeometry({screenInches:24,viewDistanceCm:baselineDepth/10,screenWidth:screen.width,screenHeight:screen.height,viewportWidth:innerWidth,viewportHeight:innerHeight,dpr:devicePixelRatio});
  const reg=registerEye3d(Array.from({length:20},()=>({rig:baseline,pupil:{x:460,y:480}})),display,{},'right');
  window.eye3dHead={yaw:0,x:0,y:0,z:0};window.eye3dFaceVisible=true;
  const mul=(m,v)=>[0,1,2].map(i=>m[i*3]*v[0]+m[i*3+1]*v[1]+m[i*3+2]*v[2]);
  function draw(){
   const h=window.eye3dHead,a=h.yaw*Math.PI/180,R=[Math.cos(a),0,Math.sin(a),0,1,0,-Math.sin(a),0,Math.cos(a)],depth=baselineDepth+h.z,ratio=baselineDepth/depth;
   const center=[640+focal*h.x/depth,480+focal*h.y/depth,0],rig={...baseline,rotation:R,center,span:360*ratio};
   const lm=Array.from({length:478},()=>({x:.5,y:.5,z:0}));
   const point=(x,y,z=0)=>{const v=mul(R,[x-640,y-480,z]);return{x:(center[0]+v[0]*ratio)/width,y:(center[1]+v[1]*ratio)/height,z:v[2]*ratio/width};};
   lm[10]=point(640,200);lm[152]=point(640,800);
   for(const [side,cx] of [['right',460],['left',820]]){
    EYES[side].contour.forEach((id,i)=>{const t=side==='right'?Math.PI-i*Math.PI/8:i*Math.PI/8;lm[id]=point(cx+70*Math.cos(t),480+50*Math.sin(t));});
    lm[EYES[side].iris]=point(cx,480);for(let k=1;k<=4;k++)lm[EYES[side].iris+k]=point(cx+32*Math.cos((k-1)*Math.PI/2),480+28*Math.sin((k-1)*Math.PI/2));
   }
   const registering=!document.querySelector('#overlay').hidden&&document.querySelector('#progress').textContent.includes('registration');
   if(registering)window.eye3dWasRegistering=true;
   else if(window.eye3dWasRegistering)window.eye3dHasRegistered=true;
   const active=!document.querySelector('#overlay').hidden&&!registering,target=document.querySelector('#target');
   const goal={x:active?parseFloat(target.style.left)/100:.5,y:active?parseFloat(target.style.top)/100:.5};
   const pose=eyePose3d(reg,rig),g=reg.screen;
   // Independent forward fixture: sphere geometry renders the visible pupil;
   // camera-relative target slope drives the measured pupil/P1 displacement.
   // The inverse tracker must not derive direction by subtracting mesh centers.
   const slope={x:((.5-goal.x)*g.widthMm-pose.center[0])/pose.center[2],y:((goal.y-.5)*g.heightMm-pose.center[1])/pose.center[2]};
   let pupil={x:460,y:480};
   if(!registering&&window.eye3dHasRegistered){
    const p=pose,delta=[(.5-goal.x)*g.widthMm-p.center[0],(goal.y-.5)*g.heightMm-p.center[1],-p.center[2]],n=Math.hypot(...delta);
    const surface=p.center.map((v,i)=>v+12*delta[i]/n);pupil={x:640+focal*surface[0]/surface[2],y:480+focal*surface[1]/surface[2]};
   }
   ctx.fillStyle='rgb(165,165,165)';ctx.fillRect(0,0,width,height);
   for(const [side,cx] of [['right',460],['left',820]]){
    const socket=point(cx,480),p=side==='right'?pupil:{x:socket.x*width,y:socket.y*height};
    const id=EYES[side].iris;lm[id]={x:p.x/width,y:p.y/height,z:socket.z};
    for(let k=1;k<=4;k++)lm[id+k]={x:(p.x+32*ratio*Math.cos((k-1)*Math.PI/2))/width,y:(p.y+28*ratio*Math.sin((k-1)*Math.PI/2))/height,z:socket.z};
    ctx.fillStyle='rgb(100,100,100)';ctx.beginPath();ctx.ellipse(p.x+.5,p.y+.5,36*ratio,30*ratio,0,0,Math.PI*2);ctx.fill();
    if(!irisOnly){ctx.fillStyle='rgb(20,20,20)';ctx.beginPath();ctx.ellipse(p.x+.5,p.y+.5,24*ratio,18*ratio,0,0,Math.PI*2);ctx.fill();}
    const eyeWidth=140*ratio*Math.cos(a),glint=side==='right'?{x:p.x+.5-eyeWidth*.48*slope.x,y:p.y+.5-eyeWidth*.48*slope.y}:{x:socket.x*width+3.5,y:socket.y*height+.5};
    ctx.fillStyle='white';ctx.beginPath();ctx.arc(glint.x,glint.y,2,0,Math.PI*2);ctx.fill();
   }
   window.eye3dLandmarks=lm;
  }
  draw();window.eye3dTimer=setInterval(draw,33);
  navigator.mediaDevices.getUserMedia=async()=>c.captureStream(30);navigator.mediaDevices.enumerateDevices=async()=>[];
  const app=await import('./app.js');
  await app.startCamera({meshLoader:async()=>({backend:'synthetic face geometry',landmarker:{close(){},detectForVideo(){return {faceLandmarks:window.eye3dFaceVisible?[window.eye3dLandmarks]:[]};}}})});
 });
 await page.waitForFunction(()=>!document.querySelector('#stop').disabled,null,{timeout:15000});
 assert.equal(await page.locator('#calibrate').isDisabled(),false);
 await page.click('#calibrate');
 await page.waitForFunction(()=>document.querySelector('#progress').textContent==='3D eye/head registration',null,{timeout:15000});
 await page.waitForFunction(()=>document.querySelector('#progress').textContent.startsWith('Calibration '),null,{timeout:15000});
 console.log('Automatic native 3D registration completed');
 await page.waitForFunction(()=>document.querySelector('#overlay').hidden,null,{timeout:90000});
 assert.equal(await page.locator('#validate').isDisabled(),false,await page.locator('#status').textContent());
 assert.equal(await page.locator('#record').isDisabled(),true,'Unvalidated preview cannot enable recording');
 await page.waitForFunction(()=>!document.querySelector('#cursor').hidden,null,{timeout:5000});
 assert.match(await page.locator('#cursor').getAttribute('class'),/gaze-preview/);
 assert.match(await page.locator('#gazeVisibilityStatus').textContent(),/unvalidated/i);
 await page.uncheck('#showGaze');assert.equal(await page.locator('#cursor').isVisible(),false);
 await page.check('#showGaze');await page.waitForFunction(()=>!document.querySelector('#cursor').hidden,null,{timeout:5000});
 console.log('Native 3D calibration completed');
 await page.click('#validate');await page.waitForFunction(()=>document.querySelector('#overlay').hidden,null,{timeout:90000});
 assert.equal(await page.locator('#record').isDisabled(),false,await page.locator('#validationDetail').textContent());
 await page.waitForFunction(()=>!document.querySelector('#cursor').classList.contains('gaze-preview'),null,{timeout:5000});
 console.log('Native 3D validation completed');
 await page.evaluate(()=>{const original=URL.createObjectURL;URL.createObjectURL=blob=>{window.eye3dExport=blob;return original(blob);};});
 await page.click('#record');await page.waitForTimeout(600);
 for(let i=1;i<=45;i++){await page.evaluate(i=>{window.eye3dHead={yaw:i*10/45,x:i*25/45,y:i*8/45,z:i*20/45};},i);await page.waitForTimeout(120);}
 await page.waitForTimeout(1000);
 assert.equal(await page.locator('#cursor').isVisible(),true,await page.locator('#diagnostic').textContent());
 await page.evaluate(()=>{window.eye3dFaceVisible=false;});await page.waitForTimeout(1400);
 assert.equal(await page.locator('#cursor').isVisible(),false);
 await page.click('#export');const session=await page.evaluate(async()=>JSON.parse(await window.eye3dExport.text()));
 assert.equal(session.recording.model.kind,'eye-sphere-3d');assert.equal(session.recording.model.directionModel,'pccr');assert.equal(session.recording.model.directionFrame,'camera');assert.equal(session.recording.calibration.gazeModel,'3d');
 assert.equal(session.recording.model.registration.centerMode,trackingCenter);
 assert.equal(session.recording.settings.gazeModel,'3d');assert.equal(session.recording.validation.gazeModel,'3d');
 const measured=session.recording.records.filter(r=>r.valid&&r.gazeRay&&r.eye3d?.valid);
 if(trackingCenter==='iris'){assert.ok(measured.every(r=>r.pupil===null&&r.centerMode==='iris'&&r.eye3d.estimatedCenter));assert.match(session.recording.model.featureSource,/mesh-iris/);}
 const moved=measured.filter(r=>r.eye3d.rotationDeg>8&&r.eye3d.depthRatio>1.015);
 assert.ok(measured.length>5);assert.ok(moved.length>0);
 assert.equal(session.recording.validation.metrics.eyeOriginSamples,session.recording.validation.metrics.sampleCount);
 const last=moved.slice(-5),centerError=Math.max(...last.map(r=>Math.hypot(r.x-.5,r.y-.5)));
 assert.ok(centerError<.08,`Settled head-motion normalized screen error ${centerError}`);
 assert.ok(session.recording.records.some(r=>!r.valid),'Face loss must not produce measured gaze');
 assert.equal(await page.locator('#validate').isDisabled(),true,'Sustained face loss expires the calibrated model');
 assert.equal(await page.locator('#record').isDisabled(),true);
 await page.click('#stop');await page.evaluate(()=>clearInterval(window.eye3dTimer));
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({browser:'Edge',trackingCenter,pupilSegmentation:trackingCenter==='iris'?'not used; no pupil rendered':'swirski',automaticRegistrationThenCalibration:'passed',unvalidatedGazePreview:'passed',previewToggle:'passed',recordingLockedUntilValidation:'passed',registration:'passed',calibration:'passed',validation:'passed',headMotion:'passed',recorded3DRays:measured.length,headMotionRays:moved.length,settledNormalizedError:centerError,eyeOriginAngularMetrics:'passed',faceLoss:'passed',expiredRegistration:'passed',pageErrors:errors},null,2));
}catch(error){if(page)console.error(await page.evaluate(()=>Object.fromEntries(['status','diagnostic','instruction','progress','eye3dStatus','validationDetail','performanceStatus','pupilEvidenceStatus'].map(id=>[id,document.getElementById(id)?.textContent]))));throw error;}finally{await browser.close();}
