import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({channel:'msedge',headless:true});
let page;
try{
 page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(process.env.PCCR_URL||'http://127.0.0.1:4173');
 await page.selectOption('#mode','manual');await page.selectOption('#thresholdMode','manual');
 await page.fill('#swirskiMaxRadius','36');
 await page.evaluate(()=>{
  const c=document.createElement('canvas');c.width=384;c.height=256;const ctx=c.getContext('2d');
  window.syntheticWashout=false;
  const draw=()=>{
   const active=!document.querySelector('#overlay').hidden,target=document.querySelector('#target');
   const tx=active?parseFloat(target.style.left)/100:.5,ty=active?parseFloat(target.style.top)/100:.5;
   const px=193+(tx-.5)*28,py=128+(ty-.5)*24;
   ctx.fillStyle='rgb(165,165,165)';ctx.fillRect(0,0,c.width,c.height);
   ctx.fillStyle='rgb(85,85,85)';ctx.beginPath();ctx.ellipse(px-1,py,46,38,0,0,Math.PI*2);ctx.fill();
   ctx.fillStyle='rgb(20,20,20)';ctx.beginPath();ctx.ellipse(px,py,24,18,0,0,Math.PI*2);ctx.fill();
   ctx.fillStyle='white';ctx.beginPath();ctx.arc(window.syntheticWashout?px:193,window.syntheticWashout?py:128,window.syntheticWashout?24:2,0,Math.PI*2);ctx.fill();
  };
  draw();window.syntheticWashoutTimer=setInterval(draw,33);
  navigator.mediaDevices.getUserMedia=async()=>c.captureStream(30);navigator.mediaDevices.enumerateDevices=async()=>[];
 });
 await page.click('#start');
 await page.waitForFunction(()=>document.querySelector('#diagnostic').textContent.startsWith('Measured vector:'),null,{timeout:30000});
 // Allow several fresh pixel-limbus measurements to establish the offset.
 await page.waitForTimeout(1500);
 assert.equal(await page.locator('#allowGlintProxy').isChecked(),false);
 await page.evaluate(()=>{window.syntheticWashout=true;});
 await page.waitForFunction(()=>document.querySelector('#washoutStatus').textContent.startsWith('ESTIMATE'),null,{timeout:5000});
 const status=await page.locator('#washoutStatus').textContent();
 assert.match(status,/estimate|ESTIMATE/);assert.match(status,/excluded from calibration\/accuracy/);
 assert.equal(await page.locator('#quality').textContent(),'ESTIMATE');
 assert.equal(await page.locator('#record').isDisabled(),true);
 assert.equal(await page.locator('#cursor').isVisible(),false);
 assert.equal(await page.locator('#estimatedCursor').isVisible(),false,'An uncalibrated app cannot invent screen gaze');
 const amber=await page.locator('#eye').evaluate(c=>{const p=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let n=0;for(let i=0;i<p.length;i+=4)if(p[i]>240&&p[i+1]>150&&p[i+1]<235&&p[i+2]<150)n++;return n;});
 assert.ok(amber>10,'The estimate must be visually distinguished from a measured pupil');
 await page.waitForFunction(()=>!document.querySelector('#washoutStatus').textContent.startsWith('ESTIMATE'),null,{timeout:3000});
 assert.notEqual(await page.locator('#quality').textContent(),'ESTIMATE');
 await page.evaluate(()=>{window.syntheticWashout=false;});
 await page.waitForFunction(()=>document.querySelector('#diagnostic').textContent.startsWith('Measured vector:'),null,{timeout:10000});
 // Use native Świrski throughout by default. The custom backend remains an
 // explicit optional comparison, never a silent fallback or injected model.
 const calibratedBackend=process.env.PCCR_CALIBRATION_BACKEND||'swirski';
 if(calibratedBackend==='custom'){
  await page.click('#stop');await page.selectOption('#pupilBackend','custom');await page.click('#start');
  await page.waitForFunction(()=>document.querySelector('#diagnostic').textContent.startsWith('Measured vector:'),null,{timeout:10000});
  await page.waitForTimeout(1500);
 }
 await page.click('#calibrate');
 await page.waitForFunction(()=>document.querySelector('#overlay').hidden,null,{timeout:90000});
 assert.equal(await page.locator('#validate').isDisabled(),false,await page.locator('#status').textContent());
 console.log('Synthetic calibration completed');
 await page.click('#validate');
 // Wait beyond the target settling interval and for fresh limbus history.
 await page.waitForTimeout(1700);
 await page.evaluate(()=>{window.syntheticWashout=true;});
 await page.waitForFunction(()=>document.querySelector('#washoutStatus').textContent.startsWith('ESTIMATE'),null,{timeout:3000});
 assert.equal(await page.locator('#estimatedCursor').isVisible(),false,'Validation cannot display estimated gaze');
 await page.waitForTimeout(250);await page.evaluate(()=>{window.syntheticWashout=false;});
 await page.waitForFunction(()=>document.querySelector('#overlay').hidden,null,{timeout:90000});
 assert.equal(await page.locator('#record').isDisabled(),false,await page.locator('#validationDetail').textContent());
 console.log('Synthetic validation completed');
 await page.waitForTimeout(1500);
 await page.evaluate(()=>{const original=URL.createObjectURL;URL.createObjectURL=blob=>{window.lastExport=blob;return original(blob);};});
 await page.click('#record');await page.waitForTimeout(300);
 await page.evaluate(()=>{window.syntheticWashout=true;});
 await page.waitForFunction(()=>!document.querySelector('#estimatedCursor').hidden,null,{timeout:3000});
 assert.equal(await page.locator('#cursor').isVisible(),false,'Washout cannot show measured gaze');
 await page.waitForTimeout(220);
 assert.equal(await page.locator('#estimatedCursor').isVisible(),false,'Predicted gaze must expire');
 await page.waitForTimeout(400);await page.click('#record');await page.click('#export');
 const session=await page.evaluate(async()=>JSON.parse(await window.lastExport.text()));
 const estimates=session.recording.records.filter(r=>r.washoutEstimate);
 assert.ok(estimates.length>0);
 assert.ok(estimates.every(r=>!r.valid&&r.x===null&&r.y===null&&r.vector===null));
 const observations=session.recording.validation.observations.filter(r=>r.estimated);
 assert.ok(observations.length>0,'Validation must retain explicit invalid estimate observations');
 assert.ok(observations.every(r=>!r.valid&&r.predicted===null&&r.vector===null));
 assert.ok(session.recording.validation.framePoints.every(r=>!r.estimated));
 await page.click('#stop');await page.evaluate(()=>clearInterval(window.syntheticWashoutTimer));
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({washout:status,estimatedOverlay:'passed',notMeasuredGaze:'passed',expiration:'passed',reacquisition:'passed',calibratedBackend,calibratedEstimatedCursor:'passed',recordedEstimates:estimates.length,validationExcludedEstimates:observations.length,pageErrors:errors},null,2));
}catch(error){if(page)console.error(await page.evaluate(()=>Object.fromEntries(['status','diagnostic','instruction','progress','validationDetail','washoutStatus'].map(id=>[id,document.getElementById(id)?.textContent]))));throw error;}finally{await browser.close();}
