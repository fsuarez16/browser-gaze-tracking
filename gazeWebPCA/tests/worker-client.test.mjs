import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source=fs.readFileSync(new URL("../app-v2.js",import.meta.url),"utf8");
const workerCode=source.slice(source.indexOf("let cvWorkerLoading=null;"),source.indexOf("async function startCamera()"));
const requestCode=source.slice(source.indexOf("function processEyePatches("),source.indexOf("async function extractFeatures"));
function harness(){
  const workers=[],timers=new Map();let nextTimer=0,stops=0;
  class Worker {
    constructor(){workers.push(this)}
    postMessage(message){if(this.throwSend)throw new Error("send failed");this.sent=message}
    terminate(){this.terminated=true}
  }
  const ctx={Worker,cvWorker:null,cvRequestId:0,cvRequests:new Map(),running:true,
    stream:{getTracks:()=>[{stop(){stops++}}]},
    ui:{video:{srcObject:{}},startBtn:{disabled:true},calibrateBtn:{disabled:false}},
    frameCanvas:{width:2,height:2},frameCtx:{getImageData:()=>({width:2,height:2,data:new Uint8ClampedArray(16)})},
    setTimeout(fn,ms){const id=++nextTimer;timers.set(id,{fn,ms});return id},clearTimeout(id){timers.delete(id)},
    setStatus(text){ctx.status=text}
  };
  ctx.cancelSequence=()=>{ctx.sequenceCancelled=true};
  vm.createContext(ctx);vm.runInContext(workerCode+requestCode,ctx);
  return{ctx,workers,timers,stops:()=>stops};
}
async function ready(h){const promise=h.ctx.loadOpenCvWorker();h.workers.at(-1).onmessage({data:{type:"ready"}});await promise;return h.workers.at(-1)}
const h=harness(),firstLoad=h.ctx.loadOpenCvWorker();
assert.equal(h.ctx.loadOpenCvWorker(),firstLoad,"concurrent startup must share one worker");
assert.equal(h.workers.length,1);h.workers[0].onmessage({data:{type:"ready"}});await firstLoad;
const first=h.ctx.processEyePatches([],[],[]),second=h.ctx.processEyePatches([],[],[]);
h.workers[0].onerror({message:"worker crashed"});
assert.ok((await first).every(value=>value===null));assert.ok((await second).every(value=>value===null));
assert.equal(h.ctx.cvRequests.size,0);assert.equal(h.ctx.cvWorker,null);assert.equal(h.ctx.running,false);
assert.equal(h.stops(),1,"stop camera tracks on fatal processing failure");assert.equal(h.ctx.ui.startBtn.disabled,false);
assert.equal(h.ctx.sequenceCancelled,true,"fatal worker failure cancels active calibration/validation");
assert.equal(h.timers.size,0,"settling requests clears all frame timers");
const retry=await ready(h);assert.equal(h.workers.length,2,"retry starts a fresh worker");
const request=h.ctx.processEyePatches([],[],[]);retry.onmessage({data:{type:"patches",id:retry.sent.id,patches:[[1],[2],[3]]}});
assert.equal((await request)[2][0],3);assert.equal(h.ctx.cvRequests.size,0);assert.equal(h.timers.size,0);
const timeoutRequest=h.ctx.processEyePatches([],[],[]);
[...h.timers.values()].find(timer=>timer.ms===15000).fn();await timeoutRequest;
assert.equal(h.ctx.cvWorker,null);assert.match(h.ctx.status,/timed out/);
const sending=await ready(h);sending.throwSend=true;await h.ctx.processEyePatches([],[],[]);
assert.equal(h.ctx.cvRequests.size,0);assert.match(h.ctx.status,/send failed/);
const startup=harness(),failed=startup.ctx.loadOpenCvWorker();startup.workers[0].onerror({message:"boot failed"});
await assert.rejects(failed,/boot failed/);await ready(startup);
const cameraCode=source.slice(source.indexOf("async function startCamera()"),source.indexOf("function processEyePatches("));
function cameraHarness(workerFailure=false,playFailure=false){
  let requests=0,stops=0;
  const ctx={running:false,stream:null,landmarker:{},cvWorker:{},frameCanvas:{},
    ui:{startBtn:{},calibrateBtn:{},video:{videoWidth:100,videoHeight:50,async play(){if(playFailure)throw new Error("play failed")}},cameraPlaceholder:{}},
    navigator:{mediaDevices:{async getUserMedia(){requests++;return{getTracks:()=>[{stop(){stops++}}]}}}},
    async loadOpenCvWorker(){if(workerFailure)throw new Error("worker unavailable")},setStatus(text){ctx.status=text},requestAnimationFrame(){},loop(){}
  };
  vm.createContext(ctx);vm.runInContext(cameraCode,ctx);return{ctx,requests:()=>requests,stops:()=>stops};
}
const denied=cameraHarness(true);await denied.ctx.startCamera();
assert.equal(denied.requests(),0,"worker must initialize before requesting a camera stream");
assert.equal(denied.ctx.ui.startBtn.disabled,false);assert.equal(denied.ctx.running,false);
const play=cameraHarness(false,true);await play.ctx.startCamera();
assert.equal(play.stops(),1,"video-play failure must release the acquired camera");
assert.equal(play.ctx.stream,null);assert.equal(play.ctx.ui.video.srcObject,null);assert.equal(play.ctx.ui.startBtn.disabled,false);
console.log("worker client lifecycle tests passed");
