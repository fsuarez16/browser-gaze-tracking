import {detectSwirskiEye} from './swirski-client.js';
import {detectEye} from './pupil-detector.js';
import {detectIrisFrame,selectTrackingCenter} from './center-mode.js';

export const DIAGNOSTIC_LIMITS=Object.freeze({frames:100,pixels:2000000,framePixels:300000,durationMs:5000,jsonBytes:20000000});
const SCHEMA='pccr-eye-diagnostic-v1';
const finite=(v,min,max)=>Number.isFinite(v)&&v>=min&&v<=max;
const fail=message=>{throw Error(message)};
function metadata(value){
 const text=JSON.stringify(value??{});if(text.length>65536)fail('Diagnostic metadata is too large');
 const copy=JSON.parse(text);let nodes=0;
 const visit=(v,depth)=>{if(++nodes>1500||depth>8)fail('Diagnostic metadata is too complex');if(typeof v==='string'&&v.length>2048)fail('Diagnostic metadata string is too long');if(Array.isArray(v)){if(v.length>128)fail('Diagnostic metadata array is too long');v.forEach(x=>visit(x,depth+1))}else if(v&&typeof v==='object'){if(Object.keys(v).length>80)fail('Diagnostic metadata has too many fields');Object.values(v).forEach(x=>visit(x,depth+1))}};
 visit(copy,0);return copy;
}
function encode(bytes){let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(binary)}
function decode(text,length){
 if(typeof text!=='string'||text.length!==Math.ceil(length/3)*4||!/^[A-Za-z0-9+/]*={0,2}$/.test(text))fail('Invalid diagnostic pixel encoding');
 const binary=atob(text);if(binary.length!==length)fail('Diagnostic pixel count does not match dimensions');
 return Uint8Array.from(binary,c=>c.charCodeAt(0));
}
function dimensions(width,height){if(!Number.isInteger(width)||!Number.isInteger(height)||width<40||height<20||width*height>DIAGNOSTIC_LIMITS.framePixels)fail('Invalid diagnostic eye dimensions')}
function point(value,width,height,ellipse=false){
 if(value==null)return null;
 if(!finite(value.x,-width*3,width*4)||!finite(value.y,-height*3,height*4))fail('Invalid diagnostic feature position');
 const out={x:value.x,y:value.y};
 if(ellipse){for(const k of ['a','b'])if(!finite(value[k],0,width+height))fail('Invalid diagnostic ellipse');if(!finite(value.angle,-100,100))fail('Invalid diagnostic ellipse angle');Object.assign(out,{a:value.a,b:value.b,angle:value.angle})}
 return out;
}
function optionsFor(value,width,height){
 const o=value??{},out={centerMode:o.centerMode??'pupil',dark:o.dark??65,bright:o.bright??225,normalizationWidth:o.normalizationWidth??width,p1RoiRadius:o.p1RoiRadius??0,p1MinDiameter:o.p1MinDiameter??1.5};
 if(!['pupil','iris'].includes(out.centerMode)||!finite(out.dark,0,255)||!finite(out.bright,0,255)||!finite(out.normalizationWidth,.001,10000)||!finite(out.p1RoiRadius,0,32)||!finite(out.p1MinDiameter,0,12))fail('Invalid diagnostic detector settings');
 out.pupilBackend=o.pupilBackend??'custom';out.swirskiMinRadius=o.swirskiMinRadius??3;out.swirskiMaxRadius=o.swirskiMaxRadius??45;
 out.irisDetector=o.irisDetector??'mesh';
 if(!['mesh','pixel'].includes(out.irisDetector))fail('Invalid diagnostic iris detector');
 out.lightMode=o.lightMode??'one';out.lightAssociationValid=o.lightAssociationValid??true;out.lightId=o.lightId??null;
 if(!['one','two'].includes(out.lightMode)||typeof out.lightAssociationValid!=='boolean'||![null,'A','B'].includes(out.lightId))fail('Invalid diagnostic light identity');
 if(!['custom','swirski'].includes(out.pupilBackend)||!finite(out.swirskiMinRadius,2,199)||!finite(out.swirskiMaxRadius,3,200)||out.swirskiMaxRadius<=out.swirskiMinRadius)fail('Invalid pupil backend settings');
 out.seed=point(o.seed,width,height);out.irisGuide=point(o.irisGuide,width,height,true);
 out.previous=o.previous?.pupil?{pupil:point(o.previous.pupil,width,height,true)}:null;
 out.glintReference=point(o.glintReference,width,height);
 if(out.glintReference){if(!finite(o.glintReference.area??0,0,300000)||!finite(o.glintReference.maxDistance??4,.001,1000))fail('Invalid diagnostic P1 reference');Object.assign(out.glintReference,{area:o.glintReference.area??0,maxDistance:o.glintReference.maxDistance??4})}
 return out;
}
export function snapshotDiagnosticResult(result={}){
 const f=(v)=>Number.isFinite(v)?v:null;
 const p=result.pupil,g=result.glint,v=result.vector,c=result.trackingCenter;
 return {valid:result.valid===true,reason:String(result.reason??'').slice(0,512),pupilBackend:result.pupilBackend??'custom',centerMode:result.centerMode??'pupil',
  pupil:p?{x:f(p.x),y:f(p.y),a:f(p.a),b:f(p.b),angle:f(p.angle),partial:!!p.partial}:null,
  glint:g?{x:f(g.x),y:f(g.y),area:f(g.area)}:null,vector:v?{x:f(v.x),y:f(v.y)}:null,
  trackingCenter:c?{x:f(c.x),y:f(c.y)}:null,confidence:f(result.confidence)};
}
export function createDiagnosticRecording(settings={}){
 return {schema:SCHEMA,createdAt:new Date().toISOString(),notice:'Lossless local eye images and detector settings; not calibrated gaze or hardware ground truth.',settings:metadata(settings),frames:[],totalPixels:0,complete:false,stopReason:null,startTimestampMs:null};
}
export function appendDiagnosticFrame(record,image,mask,options,result,{timestampMs=0,mediaTime=null}={}){
 if(record.schema!==SCHEMA)fail('Invalid diagnostic recording');if(record.complete)return false;
 const {width,height,data}=image;dimensions(width,height);const pixels=width*height;
 if(!data||data.length!==pixels*4||mask&&mask.length!==pixels)fail('Invalid diagnostic eye pixels');
 if(!finite(timestampMs,0,Number.MAX_SAFE_INTEGER)||mediaTime!==null&&!finite(mediaTime,0,Number.MAX_SAFE_INTEGER))fail('Invalid diagnostic frame timing');
 if(record.startTimestampMs===null)record.startTimestampMs=timestampMs;
 const elapsed=timestampMs-record.startTimestampMs,last=record.frames.at(-1);
 if(elapsed<0)fail('Diagnostic frame time moved backwards');
 if(elapsed>=DIAGNOSTIC_LIMITS.durationMs){record.complete=true;record.stopReason='Five-second limit';return false}
 if(last&&(elapsed<=last.timestampMs||mediaTime!==null&&mediaTime===last.mediaTime))return false;
 if(record.totalPixels+pixels>DIAGNOSTIC_LIMITS.pixels){record.complete=true;record.stopReason='Pixel-memory limit';return false}
 const o=optionsFor(options,width,height),maskBytes=mask?Uint8Array.from(mask):null;
 if(maskBytes?.some(v=>v!==0&&v!==1))fail('Diagnostic mask must contain zero or one');
 record.frames.push({width,height,timestampMs:elapsed,mediaTime,rgba:encode(new Uint8Array(data.buffer??Uint8Array.from(data).buffer,data.byteOffset??0,data.length)),mask:maskBytes?encode(maskBytes):null,options:o,baseline:snapshotDiagnosticResult(result)});
 record.totalPixels+=pixels;
 if(record.frames.length>=DIAGNOSTIC_LIMITS.frames){record.complete=true;record.stopReason='Frame-count limit'}
 return true;
}
export function decodeDiagnosticFrame(frame){
 dimensions(frame.width,frame.height);const n=frame.width*frame.height;
 const data=new Uint8ClampedArray(decode(frame.rgba,n*4)),mask=frame.mask===null?null:decode(frame.mask,n);
 if(mask?.some(v=>v!==0&&v!==1))fail('Diagnostic mask must contain zero or one');
 return {image:{data,width:frame.width,height:frame.height},mask};
}
export function parseDiagnosticRecording(text){
 if(typeof text!=='string'||text.length>DIAGNOSTIC_LIMITS.jsonBytes)fail('Diagnostic file exceeds the 20 MB limit');
 const r=JSON.parse(text);if(r?.schema!==SCHEMA||!Array.isArray(r.frames)||!r.frames.length||r.frames.length>DIAGNOSTIC_LIMITS.frames)fail('Not a supported eye diagnostic recording');
 const out=createDiagnosticRecording(r.settings);out.createdAt=typeof r.createdAt==='string'?r.createdAt.slice(0,100):'';let last=-1;
 for(const frame of r.frames){
  dimensions(frame.width,frame.height);out.totalPixels+=frame.width*frame.height;if(out.totalPixels>DIAGNOSTIC_LIMITS.pixels)fail('Diagnostic file exceeds its pixel limit');
  if(!finite(frame.timestampMs,0,DIAGNOSTIC_LIMITS.durationMs)||frame.timestampMs<=last||frame.mediaTime!==null&&!finite(frame.mediaTime,0,Number.MAX_SAFE_INTEGER))fail('Invalid or unordered diagnostic timing');last=frame.timestampMs;
  decodeDiagnosticFrame(frame);
  out.frames.push({width:frame.width,height:frame.height,timestampMs:frame.timestampMs,mediaTime:frame.mediaTime,rgba:frame.rgba,mask:frame.mask,options:optionsFor(frame.options,frame.width,frame.height),baseline:snapshotDiagnosticResult(frame.baseline)});
 }
 out.complete=true;out.stopReason='Imported recording';return out;
}
export function serializeDiagnosticRecording(record){
 const text=JSON.stringify(record);parseDiagnosticRecording(text);return text;
}
export function replayDiagnosticFrame(frame){
 if(frame.options?.pupilBackend==='swirski'&&frame.options.centerMode!=='iris')throw Error('Świrski replay requires replayDiagnosticFrameAsync');
 const {image,mask}=decodeDiagnosticFrame(frame),options=optionsFor(frame.options,frame.width,frame.height);
 const result=replayLightGate(options.centerMode==='iris'?detectIrisFrame(image.data,image.width,image.height,{...options,mask}):selectTrackingCenter(detectEye(image.data,image.width,image.height,{...options,mask}),'pupil',null,options.normalizationWidth),options);
 return {image,mask,result,comparison:compareDiagnosticResults(frame.baseline,result)};
}
function replayLightGate(result,options){
 if(options.lightMode!=='two')return result;
 return options.lightAssociationValid?{...result,lightId:options.lightId}:{...result,valid:false,glint:null,trackingCenter:result.centerMode==='iris'?null:result.trackingCenter,vector:null,lightId:null,reason:'Recorded two-light association was not supported'};
}
export function compareDiagnosticResults(baseline,result){
 const delta=key=>baseline?.[key]&&result?.[key]&&[baseline[key].x,baseline[key].y,result[key].x,result[key].y].every(Number.isFinite)?Math.hypot(baseline[key].x-result[key].x,baseline[key].y-result[key].y):null;
 return {validityMatches:baseline?.valid===result?.valid,pupilCenterDifferencePx:delta('pupil'),glintCenterDifferencePx:delta('glint'),vectorDifference:delta('vector')};
}

let replayTail=Promise.resolve();
export function replayDiagnosticFrameAsync(frame){
 const run=async()=>{
  if(frame.options?.pupilBackend!=='swirski'||frame.options.centerMode==='iris')return replayDiagnosticFrame(frame);
  const {image,mask}=decodeDiagnosticFrame(frame),options=optionsFor(frame.options,frame.width,frame.height);
  const result=replayLightGate(selectTrackingCenter(await detectSwirskiEye(image.data,image.width,image.height,{...options,mask}),'pupil',null,options.normalizationWidth),options);
  return {image,mask,result,comparison:compareDiagnosticResults(frame.baseline,result)};
 };
 replayTail=replayTail.catch(()=>{}).then(run);return replayTail;
}
