// Optional real-browser smoke check. Set PLAYWRIGHT_MODULE to a local Playwright
// package entry point, or install Playwright in your development environment.
import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({channel:'msedge',headless:true});
try{
 const page=await browser.newPage(),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.goto(process.env.PCCR_URL||'http://127.0.0.1:4173');
 const result=await page.evaluate(async()=>{
  const {detectSwirskiEye,closeSwirski}=await import('./swirski-client.js');
  const width=160,height=96,rgba=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
   let v=((x-80)/19)**2+((y-48)/14)**2<1?24:150;
   if(Math.hypot(x-83,y-48)<=2)v=255;
   rgba.set([v,v,v,255],(y*width+x)*4);
  }
  const pair=await detectSwirskiEye(rgba,width,height,{swirskiMinRadius:6,swirskiMaxRadius:28,bright:225,normalizationWidth:160});
  const blank=await detectSwirskiEye(new Uint8ClampedArray(width*height*4).fill(128),width,height,{swirskiMinRadius:6,swirskiMaxRadius:28});
  const overlaps=[];
  for(const dx of [-28,-25,-22,22,25,28]){
   const w=192,h=128,pixels=new Uint8ClampedArray(w*h*4);
   for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    let v=((x-96)/25)**2+((y-64)/18)**2<=1?25:145;
    const distance=Math.hypot(x-96-dx,y-64);
    if(distance<=6)v=Math.max(v,225-40*distance/6);
    if(distance<=3)v=255;
    pixels.set([Math.round(v),Math.round(v),Math.round(v),255],(y*w+x)*4);
   }
   const detection=await detectSwirskiEye(pixels,w,h,{swirskiMinRadius:7,swirskiMaxRadius:36,bright:225,normalizationWidth:w});
   overlaps.push({dx,valid:detection.valid,reason:detection.reason,pupil:detection.pupil,glint:detection.glint,elapsedMs:detection.detectorMs});
  }
  closeSwirski();return {pair,blank,overlaps};
 });
 assert.equal(result.pair.valid,true,JSON.stringify(result));
 assert.ok(Math.hypot(result.pair.pupil.x-80,result.pair.pupil.y-48)<2);
 assert.ok(Math.hypot(result.pair.glint.x-83,result.pair.glint.y-48)<1);
 assert.equal(result.blank.valid,false);assert.match(result.blank.reason,/No separable dark pupil/);assert.equal(result.blank.diagnostics.stage,1);
 assert.ok(result.pair.diagnostics.pupilEdgeCount>0);assert.equal(result.pair.diagnostics.enhancedSegmentation,true);assert.ok(result.pair.diagnostics.inpaintedPixels>0);assert.equal(result.pair.evidenceMask.excluded[48*160+83],1);assert.deepEqual(errors,[]);
 assert.ok(result.overlaps.filter(d=>d.valid).length>=4,JSON.stringify(result.overlaps));
 for(const d of result.overlaps)if(d.valid){
  assert.ok(Math.hypot(d.pupil.x-96,d.pupil.y-64)<2,JSON.stringify(d));
  assert.ok(Math.hypot(d.glint.x-(96+d.dx),d.glint.y-64)<1,JSON.stringify(d));
 }
 await page.selectOption('#pupilBackend','swirski');
 await page.selectOption('#mode','manual');
 await page.addInitScript(()=>{});
 // Supply synthetic live video through the same getUserMedia interface used by
 // the app; this exercises its async worker integration without a physical eye.
 await page.evaluate(()=>{
  const source=document.createElement('canvas');source.width=320;source.height=192;
  const context=source.getContext('2d');
  const draw=()=>{context.fillStyle='#969696';context.fillRect(0,0,320,192);context.fillStyle='#181818';context.beginPath();context.ellipse(160,96,24,18,0,0,Math.PI*2);context.fill();context.fillStyle='white';context.beginPath();context.arc(163,96,2.5,0,Math.PI*2);context.fill();};
  draw();window.syntheticEyeTimer=setInterval(draw,33);
  navigator.mediaDevices.getUserMedia=async()=>source.captureStream(30);
  navigator.mediaDevices.enumerateDevices=async()=>[];
 });
 await page.selectOption('#thresholdMode','manual');
 await page.check('#showPupilMask');
 await page.click('#start');
 await page.waitForFunction(()=>document.querySelector('#diagnostic').textContent.startsWith('Measured vector:'),{timeout:30000});
 assert.equal(await page.locator('#pupilBackend').isDisabled(),true);
 assert.match(await page.locator('#pupilEvidenceStatus').textContent(),/current edges.*pupil-class edges.*radius/);
 const pinkPixels=await page.locator('#eye').evaluate(canvas=>{const p=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;let count=0;for(let i=0;i<p.length;i+=4)if(p[i]>p[i+1]+20&&p[i+2]>p[i+1]+10)count++;return count;});
 assert.ok(pinkPixels>20,'The excluded-pixel overlay must actually draw');
 const minimumAlpha=await page.evaluate(async()=>{let minimum=255;for(let i=0;i<24;i++){await new Promise(requestAnimationFrame);const c=document.querySelector('#eye'),p=c.getContext('2d').getImageData(0,0,c.width,c.height).data;minimum=Math.min(minimum,p[3],p[(Math.floor(c.height/2)*c.width+Math.floor(c.width/2))*4+3]);}return minimum;});
 assert.equal(minimumAlpha,255,'The completed eye preview must not be cleared while the worker processes the next frame');
 assert.match(await page.locator('#pupilEvidenceStatus').textContent(),/Telea.*One-Euro/);
 await page.uncheck('#pupilSmoothing');assert.match(await page.locator('#validationDetail').textContent(),/Pupil smoothing changed/);
 await page.waitForFunction(()=>document.querySelector('#diagnostic').textContent.startsWith('Measured vector:')&&!document.querySelector('#pupilEvidenceStatus').textContent.includes('One-Euro'));
 assert.doesNotMatch(await page.locator('#pupilEvidenceStatus').textContent(),/One-Euro/);
 await page.check('#pupilSmoothing');await page.waitForFunction(()=>document.querySelector('#pupilEvidenceStatus').textContent.includes('One-Euro'));
 await page.click('#stop');
 assert.equal(await page.locator('#pupilBackend').isDisabled(),false);
 await page.evaluate(()=>clearInterval(window.syntheticEyeTimer));
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({browser:'Edge',workerPupil:result.pair.pupil,glint:result.pair.glint,workerMs:result.pair.detectorMs,rimPairsResolved:result.overlaps.filter(d=>d.valid).length,rimPairCases:result.overlaps.length,blankRejected:true,excludedPixelOverlay:'passed',failureDiagnostics:'passed',completedFramePreview:'passed',oneEuroControls:'passed',appCameraFlow:'passed'},null,2));
}finally{await browser.close();}
