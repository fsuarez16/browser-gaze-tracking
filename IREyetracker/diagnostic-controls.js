import {createDiagnosticRecording,appendDiagnosticFrame,serializeDiagnosticRecording} from './diagnostic-recording.js';
import {startEyeVideo} from './eye-video.js';

export function attachDiagnosticControls({getCurrentEye,isRunning,getSettings}){
 const $=id=>document.getElementById(id),raw=document.createElement('canvas'),videoCanvas=document.createElement('canvas');
 let active=null,saved=null,videoBlob=null,videoRecorder=null,timer=null,generation=0,videoNotice='';
 const status=text=>{$('eyeSampleStatus').textContent=text};
 function updateButtons(){
  $('recordEyeSample').disabled=!isRunning()||!getCurrentEye()||!!active;
  $('stopEyeSample').disabled=!active;$('downloadEyeSample').disabled=!saved?.frames?.length;
  $('downloadEyeVideo').disabled=!videoBlob;$('saveEyeVideo').disabled=!!active;
 }
 function download(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
 function stop(reason='user-stopped'){
  if(!active)return;
  clearTimeout(timer);timer=null;active.complete=true;active.stopReason=active.stopReason||reason;saved=active;active=null;
  videoRecorder?.stop();videoRecorder=null;
  status(`Captured ${saved.frames.length} lossless eye frames. Download the diagnostic JSON for replay.${videoNotice?' Video: '+videoNotice:''}`);updateButtons();
 }
 function capture(eye){
  if(active&&eye?.options&&eye.result){
   try{
    const added=appendDiagnosticFrame(active,eye.image,eye.mask,eye.options,eye.result,{timestampMs:eye.at-active.startedAtMs,mediaTime:eye.mediaTime});
    if(added&&videoRecorder){
     raw.width=eye.image.width;raw.height=eye.image.height;raw.getContext('2d').putImageData(eye.image,0,0);
     videoCanvas.getContext('2d').drawImage(raw,0,0,videoCanvas.width,videoCanvas.height);videoRecorder.capture();
    }
    if(active?.complete)stop(active.stopReason||'limit');
   }catch(error){stop('capture-error');status('Diagnostic capture stopped: '+error.message)}
  }
  updateButtons();
 }
 $('recordEyeSample').onclick=()=>{
  const eye=getCurrentEye();if(!isRunning()||!eye?.options||!eye.result){status('A fresh selected-eye image is required.');return}
  generation++;const ownGeneration=generation;saved=null;videoBlob=null;videoNotice='';
  active=createDiagnosticRecording(getSettings());active.startedAtMs=eye.at;
  if($('saveEyeVideo').checked){
   videoCanvas.width=eye.image.width;videoCanvas.height=eye.image.height;
   raw.width=eye.image.width;raw.height=eye.image.height;raw.getContext('2d').putImageData(eye.image,0,0);videoCanvas.getContext('2d').drawImage(raw,0,0,videoCanvas.width,videoCanvas.height);
   try{videoRecorder=startEyeVideo(videoCanvas,{onReady(blob){if(ownGeneration===generation){videoBlob=blob;updateButtons()}},onError(error){if(ownGeneration===generation){videoNotice=error.message;status('Eye video unavailable: '+error.message+' Lossless frames are retained.')}}})}
   catch(error){videoNotice=error.message}
  }
  timer=setTimeout(()=>stop('duration-limit'),5000);capture(eye);
  if(active)status('Recording selected-eye pixels locally for up to 5 seconds, 100 frames or 2 million pixels.'+(videoNotice?' Video: '+videoNotice:''));
 };
 $('stopEyeSample').onclick=()=>stop();
 $('downloadEyeSample').onclick=()=>{if(saved?.frames.length)download(new Blob([serializeDiagnosticRecording(saved)],{type:'application/json'}),'eye-diagnostic-'+Date.now()+'.json')};
 $('downloadEyeVideo').onclick=()=>{if(videoBlob)download(videoBlob,'eye-preview-'+Date.now()+(videoBlob.type.includes('mp4')?'.mp4':'.webm'))};
 updateButtons();return {capture,stop,updateButtons};
}
