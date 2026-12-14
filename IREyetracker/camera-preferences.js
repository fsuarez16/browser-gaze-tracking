const key='ireyetracker.camera.v1';
const fields=('mode gazeModel pupilBackend swirskiMinRadius swirskiMaxRadius centerMode irisDetector lightMode analysisHz showMesh showGaze showPupilMask pupilSmoothing washoutRecovery allowGlintProxy thresholdMode dark bright p1Radius p1MinDiameter screenInches viewDistance eye3dIpd eye3dRadius eye3dFov eye3dCameraX eye3dCameraY').split(' ');

export function loadCameraPreferences(doc,storage){
 let prefs={};
 try{prefs=JSON.parse(storage?.getItem(key)||'{}')||{};}catch{}
 for(const id of fields){
  const el=doc.getElementById(id),value=prefs[id];
  if(el.type==='checkbox'){if(typeof value==='boolean')el.checked=value;}
  else if(typeof value==='string'){
   if(el.options){if(Array.from(el.options).some(o=>o.value===value))el.value=value;}
   else if(value.trim()&&Number.isFinite(Number(value))&&Number(value)>=Number(el.min)&&Number(value)<=Number(el.max))el.value=value;
  }
 }
 const save=(id,value)=>{
  prefs={...prefs,[id]:value};
  try{storage?.setItem(key,JSON.stringify(prefs));}catch{}
 };
 doc.addEventListener('change',event=>{
  const el=event.target;
  if(el.id==='device'||fields.includes(el.id))save(el.id,el.type==='checkbox'?el.checked:el.value);
  if(el.id==='dark'||el.id==='bright')save('thresholdMode','manual');
  if(el.id==='gazeModel'){save('mode',doc.getElementById('mode').value);save('showGaze',doc.getElementById('showGaze').checked);}
 });
 const r=prefs.region;
 const region=r&&[r.x,r.y,r.w,r.h].every(Number.isFinite)&&r.x>=0&&r.y>=0&&r.w>=.05&&r.h>=.05&&r.x+r.w<=1&&r.y+r.h<=1?r:null;
 return {region,saveRegion:r=>save('region',r),device:typeof prefs.device==='string'?prefs.device:'',useAuto:()=>save('thresholdMode','auto')};
}
export function preferredCamera(devices,selected){
 if(devices.some(d=>d.deviceId===selected&&selected))return selected;
 const ir=devices.filter(d=>/OV[\s_-]*9281/i.test(d.label));
 return ir.length===1?ir[0].deviceId:'';
}
