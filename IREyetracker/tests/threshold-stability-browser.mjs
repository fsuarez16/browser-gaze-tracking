import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({channel:'msedge',headless:true});
let page;
try{
 page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(process.env.PCCR_URL||'http://127.0.0.1:4173');
 await page.selectOption('#mode','manual');await page.selectOption('#pupilBackend','custom');
 await page.evaluate(()=>{
  const c=document.createElement('canvas');c.width=384;c.height=256;window.thresholdSource=c;const ctx=c.getContext('2d');window.thresholdOffset=0;
  const draw=()=>{
   const offset=window.thresholdOffset,shade=v=>`rgb(${Math.min(255,v+offset)},${Math.min(255,v+offset)},${Math.min(255,v+offset)})`;
   ctx.fillStyle=shade(165);ctx.fillRect(0,0,384,256);
   ctx.fillStyle=shade(85);ctx.beginPath();ctx.ellipse(192,128,46,38,0,0,Math.PI*2);ctx.fill();
   ctx.fillStyle=shade(20);ctx.beginPath();ctx.ellipse(193,128,24,18,0,0,Math.PI*2);ctx.fill();
   ctx.fillStyle=shade(240);ctx.beginPath();ctx.arc(193,128,2,0,Math.PI*2);ctx.fill();
  };
  draw();window.thresholdTimer=setInterval(draw,33);
  navigator.mediaDevices.getUserMedia=async()=>c.captureStream(30);navigator.mediaDevices.enumerateDevices=async()=>[];
 });
 await page.click('#start');
 assert.equal(await page.locator('#calibrate').isDisabled(),true,'Auto readiness needs multiple images');
 assert.equal(await page.locator('#dark').isDisabled(),true);assert.equal(await page.locator('#bright').isDisabled(),true);
 await page.waitForFunction(()=>!document.querySelector('#calibrate').disabled,null,{timeout:10000});
 const read=()=>page.evaluate(()=>({dark:+document.querySelector('#dark').value,bright:+document.querySelector('#bright').value}));
 const baseline=await read(),jitter=[];
 for(const offset of [1,0,1,0,1,0]){
  await page.evaluate(v=>{window.thresholdOffset=v;},offset);await page.waitForTimeout(550);jitter.push(await read());
 }
 assert.ok(jitter.every(r=>Math.abs(r.dark-baseline.dark)<=2&&Math.abs(r.bright-baseline.bright)<=3),JSON.stringify({baseline,jitter}));
 await page.evaluate(()=>{window.thresholdOffset=20;});
 await page.waitForTimeout(600);const firstStep=await read();
 assert.ok(Math.abs(firstStep.dark-baseline.dark)<=5&&Math.abs(firstStep.bright-baseline.bright)<=8,'Single illumination sample cannot cause a full jump');
 await page.waitForFunction(old=>+document.querySelector('#dark').value>=old.dark+12,baseline,{timeout:10000});
 await page.waitForFunction(()=>!document.querySelector('#calibrate').disabled,null,{timeout:10000});
 await page.click('#calibrate');const locked=await read();
 await page.evaluate(()=>{window.thresholdOffset=0;});await page.waitForTimeout(1600);
 assert.deepEqual(await read(),locked,'Calibration must preserve its threshold provenance');
 await page.click('#cancel');
 await page.selectOption('#thresholdMode','manual');
 assert.equal(await page.locator('#dark').isDisabled(),false);assert.equal(await page.locator('#bright').isDisabled(),false);
 await page.locator('#dark').evaluate(el=>{el.value='70';el.dispatchEvent(new Event('input',{bubbles:true}));});assert.equal(await page.locator('#dark').inputValue(),'70');
 await page.selectOption('#thresholdMode','auto');
 assert.equal(await page.locator('#dark').isDisabled(),true);assert.equal(await page.locator('#bright').isDisabled(),true);
 assert.equal(await page.locator('#calibrate').isDisabled(),true);
 await page.click('#stop');await page.selectOption('#centerMode','iris');
 await page.selectOption('#centerMode','pupil');
 assert.equal(await page.locator('#dark').isDisabled(),true,'Center changes must preserve automatic ownership');
 await page.selectOption('#pupilBackend','swirski');await page.click('#start');
 await page.waitForFunction(()=>!document.querySelector('#calibrate').disabled,null,{timeout:10000});
 assert.equal(await page.locator('#darkValue').textContent(),'native');
 assert.equal(await page.locator('#dark').isDisabled(),true);assert.equal(await page.locator('#bright').isDisabled(),true);
 await page.click('#stop');await page.evaluate(()=>clearInterval(window.thresholdTimer));
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({browser:'Edge',automaticOwnership:'passed',jitterDeadband:'passed',boundedLightingAdaptation:'passed',calibrationLock:'passed',manualControl:'passed',consensusReset:'passed',centerModeOwnership:'passed',nativeDarkControl:'passed',baseline,pageErrors:errors},null,2));
}catch(error){if(page){console.error(await page.locator('#thresholdStatus').textContent());console.error(await page.evaluate(async()=>{const c=window.thresholdSource;if(!c)return null;const {suggestThresholds}=await import('./thresholds.js'),{findCornealReflections}=await import('./pupil-detector.js'),im=c.getContext('2d').getImageData(96,64,192,128),gray=Uint8Array.from({length:192*128},(_,i)=>im.data[i*4]),s=suggestThresholds(im.data,192,128);return {...s,histogram:undefined,probes:[240,232,200,170,150,130].map(bright=>{const r=findCornealReflections(gray,192,128,{bright,refine:true,minDiameter:1.5});return {bright,valid:r.valid,reason:r.reason,candidates:r.candidates.map(({x,y,level,background,area})=>({x,y,level,background,area}))};})};}));}throw error;}finally{await browser.close();}
