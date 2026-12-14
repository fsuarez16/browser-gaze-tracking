import {DIAGNOSTIC_LIMITS,parseDiagnosticRecording,replayDiagnosticFrameAsync,replayDiagnosticFrame,snapshotDiagnosticResult} from './diagnostic-recording.js';
const $=id=>document.getElementById(id),canvas=$('replayEye'),context=canvas.getContext('2d');
let recording=null,index=0,playing=false,timer=null,analysis=null,analyzing=false,loadToken=0,analysisToken=0,playOrigin=0;
const number=v=>Number.isFinite(v)?v.toFixed(4):'unavailable';
function pause(){playing=false;clearTimeout(timer);timer=null;$('replayPlay').textContent='Play'}
function buttons(){const active=!!recording&&!analyzing;for(const id of ['replayPlay','replayStep','replayAnalyze','replayIndex'])$(id).disabled=!active;$('replayExport').disabled=!analysis||analyzing;$('replayFile').disabled=analyzing}
function cross(point,color,radius=3){if(!point||![point.x,point.y].every(Number.isFinite))return;context.strokeStyle=color;context.beginPath();context.moveTo(point.x-radius,point.y);context.lineTo(point.x+radius,point.y);context.moveTo(point.x,point.y-radius);context.lineTo(point.x,point.y+radius);context.stroke()}
let renderGeneration=0;
async function render(){
 const ownRender=++renderGeneration,ownLoad=loadToken;
 if(!recording)return;
 try{
  const frame=recording.frames[index],{image,mask,result,comparison}=frame.options.pupilBackend==='swirski'?await replayDiagnosticFrameAsync(frame):replayDiagnosticFrame(frame);
  if(ownRender!==renderGeneration||ownLoad!==loadToken)return;
  canvas.width=image.width;canvas.height=image.height;const shown=new Uint8ClampedArray(image.data);
  if(mask)for(let p=0;p<mask.length;p++)if(!mask[p]){shown[p*4]=9;shown[p*4+1]=20;shown[p*4+2]=26}
  context.putImageData(new ImageData(shown,image.width,image.height),0,0);context.lineWidth=1;
  if(result.pupil){const p=result.pupil;context.strokeStyle='#89edbd';context.setLineDash(p.partial?[3,2]:[]);context.beginPath();context.ellipse(p.x,p.y,p.a,p.b,p.angle,0,Math.PI*2);context.stroke();context.setLineDash([]);cross(p,'#89edbd')}
  if(frame.options.centerMode==='iris')cross(result.trackingCenter,'#69cfff');
  for(const g of result.glintCandidates||[]){context.strokeStyle='#ffca70';context.beginPath();context.arc(g.x,g.y,3,0,Math.PI*2);context.stroke()}
  cross(frame.baseline.pupil,'#8499a4',2);
  $('replayPosition').textContent=`${index+1} / ${recording.frames.length} · ${frame.timestampMs.toFixed(1)} ms`;$('replayIndex').value=index;
  $('replayResult').textContent=`Current detector: ${result.valid?'resolved pair':'invalid pair'} · ${result.reason}`;
  $('replayComparison').textContent=`Recorded detector: ${frame.baseline.valid?'resolved':'invalid'} · validity ${comparison.validityMatches?'matches':'differs'} · pupil center difference ${number(comparison.pupilCenterDifferencePx)} px · P1 difference ${number(comparison.glintCenterDifferencePx)} px.`;
  $('replaySettings').textContent=JSON.stringify({width:frame.width,height:frame.height,mediaTime:frame.mediaTime,options:frame.options},null,2);
 }catch(error){if(ownRender===renderGeneration&&ownLoad===loadToken){pause();$('replayStatus').textContent='Replay stopped: '+error.message}}
}
function schedule(){
 if(!playing||!recording)return;
 if(index>=recording.frames.length-1){pause();return}
 const delay=Math.max(0,recording.frames[index+1].timestampMs-(performance.now()-playOrigin));
 timer=setTimeout(async()=>{index++;await render();schedule()},delay);
}
$('replayFile').onchange=async()=>{
 const token=++loadToken;++analysisToken;analyzing=false;pause();recording=null;analysis=null;buttons();const file=$('replayFile').files?.[0];if(!file)return;
 if(file.size>DIAGNOSTIC_LIMITS.jsonBytes){$('replayStatus').textContent='File exceeds the 20 MB diagnostic limit.';return}
 try{const text=await file.text();if(token!==loadToken)return;recording=parseDiagnosticRecording(text);index=0;$('replayIndex').max=recording.frames.length-1;$('replayStatus').textContent=`Loaded ${recording.frames.length} lossless eye frames. Replay uses the saved per-frame masks and settings.`;$('replaySummary').textContent='';render()}catch(error){if(token===loadToken)$('replayStatus').textContent='Cannot open recording: '+error.message}
 buttons();
};
$('replayPlay').onclick=()=>{if(playing){pause();return}if(index===recording.frames.length-1)index=0;playing=true;playOrigin=performance.now()-recording.frames[index].timestampMs;$('replayPlay').textContent='Pause';render();schedule()};
$('replayStep').onclick=()=>{pause();index=Math.min(index+1,recording.frames.length-1);render()};
$('replayIndex').oninput=()=>{pause();index=Number($('replayIndex').value);render()};
$('replayAnalyze').onclick=async()=>{
 pause();const token=++analysisToken,load=loadToken;analyzing=true;buttons();const captured=recording,rows=[];
 try{
  for(let i=0;i<captured.frames.length;i++){
   if(token!==analysisToken||load!==loadToken||captured!==recording)return;
   const {result,comparison}=captured.frames[i].options.pupilBackend==='swirski'?await replayDiagnosticFrameAsync(captured.frames[i]):replayDiagnosticFrame(captured.frames[i]);rows.push({frame:i,timestampMs:captured.frames[i].timestampMs,baseline:captured.frames[i].baseline,current:snapshotDiagnosticResult(result),comparison});
   if(i%5===0){$('replayStatus').textContent=`Analyzing ${i+1}/${captured.frames.length} frames…`;await new Promise(resolve=>setTimeout(resolve,0))}
  }
  if(token!==analysisToken||load!==loadToken||captured!==recording)return;
  const resolved=rows.filter(r=>r.current.valid).length,changed=rows.filter(r=>!r.comparison.validityMatches).length;
  analysis={schema:'pccr-eye-replay-comparison-v1',createdAt:new Date().toISOString(),recordedAt:captured.createdAt,notice:'Detector baseline comparison, not labeled pupil accuracy or calibrated gaze.',frames:rows.length,resolvedFrames:resolved,validityChanges:changed,rows};
  $('replaySummary').textContent=`Current detector resolves ${resolved}/${rows.length} frames; ${changed} validity decisions differ from the recorded baseline.`;$('replayStatus').textContent='Analysis complete.';
 }catch(error){if(token===analysisToken)$('replayStatus').textContent='Analysis stopped: '+error.message}finally{if(token===analysisToken){analyzing=false;buttons()}}
};
$('replayExport').onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(analysis,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='pccr-eye-replay-comparison.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};
window.addEventListener('pagehide',pause);buttons();
