import test from 'node:test';
import assert from 'node:assert/strict';
import {loadCameraPreferences,preferredCamera} from '../camera-preferences.js';

test('saved choices restore, while automatic acquisition locks remain session-local',()=>{
 const values=new Map(),storage={getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)};
 function page(){
  const fields={thresholdMode:{options:[{value:'auto'},{value:'manual'}],value:'auto'},showGaze:{type:'checkbox',checked:true},bright:{min:32,max:255,value:'225'}};
  const doc={getElementById:id=>fields[id]||{},addEventListener:(_,fn)=>doc.changed=fn};
  const prefs=loadCameraPreferences(doc,storage);
  return {fields,doc,prefs};
 }
 const a=page();
 a.fields.thresholdMode.value='manual';
 a.doc.changed({target:{id:'showGaze',type:'checkbox',checked:false}});
 assert.equal(page().fields.thresholdMode.value,'auto');
 a.doc.changed({target:{id:'bright',value:'209'}});
 const b=page();assert.equal(b.fields.thresholdMode.value,'manual');assert.equal(b.fields.bright.value,'209');assert.equal(b.fields.showGaze.checked,false);
 b.prefs.useAuto();assert.equal(page().fields.thresholdMode.value,'auto');
});
test('prefer a uniquely labeled OV9281 unless the user selected another camera',()=>{
 const devices=[{deviceId:'a',label:'Front camera'},{deviceId:'b',label:'ELP OV9281'}];
 assert.equal(preferredCamera(devices,''),'b');assert.equal(preferredCamera(devices,'a'),'a');
 assert.equal(preferredCamera([...devices,{deviceId:'c',label:'OV9281'}],''),'');
});
