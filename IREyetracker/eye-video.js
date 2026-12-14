// Optional compressed eye preview. The lossless diagnostic JSON is the
// authoritative replay input; this video may contain repeated frames.
export function startEyeVideo(canvas,{onReady=()=>{},onError=()=>{},MediaRecorderClass=globalThis.MediaRecorder}={}){
 if(!canvas?.captureStream||!MediaRecorderClass)throw Error('Eye video recording is unavailable in this browser; lossless diagnostic frames are still recorded.');
 const choices=['video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm','video/mp4'];
 const mimeType=choices.find(type=>MediaRecorderClass.isTypeSupported?.(type));
 const stream=canvas.captureStream(0),chunks=[];let recorder,finished=false,failed=false;
 const release=()=>{if(finished)return;finished=true;stream.getTracks().forEach(t=>t.stop())};
 try{
  recorder=new MediaRecorderClass(stream,mimeType?{mimeType}:{});
  if(typeof stream.getVideoTracks?.()[0]?.requestFrame!=='function')throw Error('Manual eye-video frame capture is unavailable; use the lossless diagnostic recording.');
  recorder.ondataavailable=event=>{if(event.data?.size)chunks.push(event.data)};
  recorder.onerror=event=>{failed=true;release();onError(event.error||Error('Eye video recording failed'))};
  recorder.onstop=()=>{release();if(!failed&&chunks.length)onReady(new Blob(chunks,{type:recorder.mimeType||mimeType||'video/webm'}))};
  recorder.start(250);
 }catch(error){release();throw error}
 return {
  capture(){if(!finished)stream.getVideoTracks()[0]?.requestFrame?.()},
  stop(){if(!finished&&recorder.state!=='inactive')recorder.stop();else release()},
  get mimeType(){return recorder.mimeType||mimeType||'video/webm'}
 };
}
