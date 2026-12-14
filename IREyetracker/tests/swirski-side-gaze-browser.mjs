import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({channel:'msedge',headless:true});
try{
 const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(process.env.PCCR_URL||'http://127.0.0.1:4173');
 const results=await page.evaluate(async()=>{
  const {detectSwirskiEye,closeSwirski}=await import('./swirski-client.js');
  const c=document.createElement('canvas');c.width=192;c.height=128;const ctx=c.getContext('2d'),rows=[];
  try{
   for(const iris of [45,85])for(const ty of [.06,.5,.94])for(const tx of [.06,.5,.94]){
    const x=97+(tx-.5)*28,y=64+(ty-.5)*24;
    ctx.fillStyle='rgb(165,165,165)';ctx.fillRect(0,0,192,128);
    ctx.fillStyle=`rgb(${iris},${iris},${iris})`;ctx.beginPath();ctx.ellipse(x-1,y,46,38,0,0,Math.PI*2);ctx.fill();
    const dark=iris===45?25:20;
    ctx.fillStyle=`rgb(${dark},${dark},${dark})`;ctx.beginPath();ctx.ellipse(x,y,24,18,0,0,Math.PI*2);ctx.fill();
    ctx.fillStyle='white';ctx.beginPath();ctx.arc(97,64,2,0,Math.PI*2);ctx.fill();
    const d=await detectSwirskiEye(ctx.getImageData(0,0,192,128).data,192,128,{bright:225,swirskiMinRadius:3,swirskiMaxRadius:36,normalizationWidth:192});
    rows.push({iris,tx,ty,x,y,valid:d.valid,pupil:d.pupil,reason:d.reason,excluded:d.diagnostics?.excludedFraction});
   }
   ctx.fillStyle='rgb(165,165,165)';ctx.fillRect(0,0,192,128);
   const blank=await detectSwirskiEye(ctx.getImageData(0,0,192,128).data,192,128,{bright:225,swirskiMinRadius:3,swirskiMaxRadius:36});
   return {rows,blankRejected:!blank.valid&&!blank.pupil};
  }finally{closeSwirski();}
 });
 for(const r of results.rows){
  assert.equal(r.valid,true,JSON.stringify(r));
  assert.ok(Math.hypot(r.pupil.x-r.x,r.pupil.y-r.y)<2,JSON.stringify(r));
  assert.ok(Math.abs(r.pupil.a-24)<3&&Math.abs(r.pupil.b-18)<3,JSON.stringify(r));
  assert.ok(r.excluded<.05,JSON.stringify(r));
 }
 assert.equal(results.blankRejected,true);assert.deepEqual(errors,[]);
 console.log(JSON.stringify({browser:'Edge',measuredGazeCases:results.rows.length,maxCenterErrorPx:Math.max(...results.rows.map(r=>Math.hypot(r.pupil.x-r.x,r.pupil.y-r.y))),maxExcludedFraction:Math.max(...results.rows.map(r=>r.excluded)),blankRejected:results.blankRejected,pageErrors:errors},null,2));
}finally{await browser.close();}
