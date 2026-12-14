import test from 'node:test';
import assert from 'node:assert/strict';
import {startEyeVideo} from '../eye-video.js';

test('optional eye video captures only the dedicated canvas and releases tracks',()=>{
 let frames=0,stopped=0,blob;
 const track={requestFrame(){frames++},stop(){stopped++}};
 const canvas={captureStream(rate){assert.equal(rate,0);return {getTracks:()=>[track],getVideoTracks:()=>[track]}}};
 class Recorder{
  static isTypeSupported(type){return type==='video/webm'}
  constructor(stream,options){this.mimeType=options.mimeType;this.state='inactive'}
  start(){this.state='recording'}
  stop(){this.state='inactive';this.ondataavailable({data:new Blob(['eye'])});this.onstop()}
 }
 const r=startEyeVideo(canvas,{MediaRecorderClass:Recorder,onReady:value=>{blob=value}});
 r.capture();r.capture();assert.equal(frames,2);r.stop();r.stop();assert.equal(stopped,1);assert.equal(blob.type,'video/webm');
});

test('unavailable recording and initialization failure never leave an active stream',()=>{
 assert.throws(()=>startEyeVideo({},{}),/unavailable/);
 let stopped=false;
 const canvas={captureStream:()=>({getTracks:()=>[{stop(){stopped=true}}]})};
 class Broken{constructor(){throw Error('blocked')}}
 assert.throws(()=>startEyeVideo(canvas,{MediaRecorderClass:Broken}),/blocked/);assert.equal(stopped,true);
});

test('unsupported manual canvas frames fail explicitly and recorder errors never publish partial video',()=>{
 let stopped=0,published=false,error=false,instance;
 class Recorder{
  constructor(){instance=this;this.state='inactive'}
  start(){this.state='recording'}
 }
 const noFrames={captureStream:()=>({getTracks:()=>[{stop(){stopped++}}],getVideoTracks:()=>[{}]})};
 assert.throws(()=>startEyeVideo(noFrames,{MediaRecorderClass:Recorder}),/unavailable/);assert.equal(stopped,1);
 const track={requestFrame(){},stop(){stopped++}},canvas={captureStream:()=>({getTracks:()=>[track],getVideoTracks:()=>[track]})};
 startEyeVideo(canvas,{MediaRecorderClass:Recorder,onReady(){published=true},onError(){error=true}});
 instance.ondataavailable({data:new Blob(['partial'])});instance.onerror({error:Error('failed')});instance.onstop();
 assert.equal(error,true);assert.equal(published,false);assert.equal(stopped,2);
});
