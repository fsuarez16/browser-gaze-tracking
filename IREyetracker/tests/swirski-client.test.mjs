import test from 'node:test';
import assert from 'node:assert/strict';
import {loadSwirski,closeSwirski} from '../swirski-client.js';

class FakeWorker {
 static instances=[];
 static throwOnPost=false;
 constructor(){this.requests=[];this.terminated=false;FakeWorker.instances.push(this);}
 postMessage(message){if(FakeWorker.throwOnPost)throw Error('Simulated worker post failure');this.requests.push(message);}
 terminate(){this.terminated=true;}
 respond(payload={ready:true}){this.onmessage({data:{id:this.requests.at(-1).id,...payload}});}
}

test('late events from a closed worker cannot cancel the replacement load',async()=>{
 const original=globalThis.Worker;globalThis.Worker=FakeWorker;
 try{
  const oldLoad=loadSwirski(),oldRejected=assert.rejects(oldLoad,/cancelled/),old=FakeWorker.instances.at(-1);
  const lateError=old.onerror,lateMessage=old.onmessage;
  closeSwirski();await oldRejected;
  const replacementLoad=loadSwirski(),replacement=FakeWorker.instances.at(-1);
  assert.notEqual(replacement,old);
  lateError();lateMessage({data:{id:old.requests[0].id,error:'Late obsolete failure'}});
  assert.equal(replacement.terminated,false);
  replacement.respond();await replacementLoad;
  const count=FakeWorker.instances.length;await loadSwirski();assert.equal(FakeWorker.instances.length,count);
 }finally{closeSwirski();globalThis.Worker=original;}
});

test('a close between readiness response and promise continuation cannot mark a new session ready',async()=>{
 const original=globalThis.Worker;globalThis.Worker=FakeWorker;
 try{
  const load=loadSwirski(),rejected=assert.rejects(load,/cancelled/),old=FakeWorker.instances.at(-1);
  old.respond();closeSwirski();await rejected;
  const next=loadSwirski(),replacement=FakeWorker.instances.at(-1);
  assert.notEqual(replacement,old);assert.equal(replacement.requests.length,1);
  replacement.respond();await next;
 }finally{closeSwirski();globalThis.Worker=original;}
});

test('postMessage failure clears pending state and permits a fresh worker load',async()=>{
 const original=globalThis.Worker;globalThis.Worker=FakeWorker;
 try{
  FakeWorker.throwOnPost=true;
  await assert.rejects(loadSwirski(),/Simulated worker post failure/);
  const failed=FakeWorker.instances.at(-1);assert.equal(failed.terminated,true);
  FakeWorker.throwOnPost=false;
  const retry=loadSwirski(),replacement=FakeWorker.instances.at(-1);
  assert.notEqual(replacement,failed);replacement.respond();await retry;
 }finally{FakeWorker.throwOnPost=false;closeSwirski();globalThis.Worker=original;}
});
