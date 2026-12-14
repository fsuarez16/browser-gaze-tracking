import {findCornealReflections} from './pupil-detector.js';
import {refineIrisEdges} from './iris-edge-detector.js';

const IRIS_NOTICE='Experimental MediaPipe iris landmarks (RGB-trained); accuracy on monochrome infrared images is not established.';

// This selects an explicitly requested signal. It never falls back between
// pupil and iris, and it never reuses an iris or P1 from an earlier frame.
export function selectTrackingCenter(detection,mode,irisGuide,normalizationWidth,{width=detection?.width,height=detection?.height}={}){
 const d=detection||{};
 if(mode==='pupil')return {...d,centerMode:'pupil',centerSource:d.pupilBackend==='swirski'?'swirski-wasm-pupil':'pixel-pupil',trackingCenter:d.pupil?{x:d.pupil.x,y:d.pupil.y}:null};
 const pixel=d.irisDetector==='pixel';
 const base={...d,centerMode:'iris',centerSource:pixel?'pixel-iris-active-edge':'mediapipe-iris-landmarks',centerNotice:pixel?'Experimental pixel iris edges; fresh mesh is a search guide only. Validate on your IR camera.':IRIS_NOTICE,confidence:null};
 const fail=reason=>({...base,valid:false,vector:null,trackingCenter:null,reason});
 if(mode!=='iris')return fail('Unknown tracking-center mode');
 if(d.irisDetector&&!['mesh','pixel'].includes(d.irisDetector))return fail('Unknown iris detector');
 if(!irisGuide)return fail('Iris center requires a fresh face-mesh eye region; manual mode has no iris landmarks');
 if(![irisGuide.x,irisGuide.y,irisGuide.a,irisGuide.b,irisGuide.angle].every(Number.isFinite)||irisGuide.b<2||irisGuide.a<irisGuide.b||irisGuide.a/irisGuide.b>5)return fail('Iris landmarks are missing or degenerate');
 if((Number.isFinite(width)&&(irisGuide.x<0||irisGuide.x>=width))||(Number.isFinite(height)&&(irisGuide.y<0||irisGuide.y>=height)))return fail('Iris center is outside the current eye crop');
 if(!Number.isFinite(normalizationWidth)||normalizationWidth<=0)return fail('Invalid iris normalization width');
 const g=d.glint,positiveReason=d.glintReason==='One compact P1 candidate'||d.glintReason?.startsWith('Tracking confirmed P1');
 const measured=g&&[g.x,g.y,g.area].every(Number.isFinite)&&g.area>0;
 const supported=d.glintValid===true||positiveReason||d.valid===true;
 const conflicting=d.glintValid===false||(d.glintReason&&!positiveReason)||(d.glintCandidates?.length>1&&!d.glintTracked);
 if(!measured||!supported||conflicting)return fail(d.glintReason||'A fresh unambiguous P1 measurement is required for iris tracking');
 if((Number.isFinite(width)&&(g.x<0||g.x>=width))||(Number.isFinite(height)&&(g.y<0||g.y>=height)))return fail('P1 is outside the current eye crop');
 const center=pixel?d.irisMeasurement:irisGuide;
 if(!center||![center.x,center.y,center.a,center.b,center.angle].every(Number.isFinite)||center.b<2||center.a<center.b||center.x<0||center.y<0||center.x>=width||center.y>=height)return fail('Pixel iris boundary lacks opposed visible arcs; no mesh-center fallback');
 return {...base,valid:true,trackingCenter:{x:center.x,y:center.y},iris:{...center},
  vector:{x:(center.x-g.x)/normalizationWidth,y:(center.y-g.y)/normalizationWidth},reason:pixel?'Pixel iris edges + measured P1 (experimental)':'Mesh iris center + pixel P1 (experimental)'};
}

// Iris mode measures P1 directly and intentionally does not run dark-pupil
// segmentation. A missing pupil cannot prevent an otherwise supported frame.
export function detectIrisFrame(rgba,width,height,{irisGuide=null,irisDetector='mesh',mask=null,bright=225,glintReference=null,p1RoiRadius=0,p1MinDiameter=1.5,normalizationWidth=width,reflectionResult=null}={}){
 const base={valid:false,pupil:null,glint:null,glintCandidates:[],glintTracked:false,glintValid:false,width,height,irisDetector,work:{fits:0}};
 const fail=reason=>selectTrackingCenter({...base,reason,glintReason:reason},'iris',irisGuide,normalizationWidth,{width,height});
 if(!Number.isInteger(width)||!Number.isInteger(height)||width<40||height<20||width*height>300000)return fail('Invalid iris eye crop (minimum 40 × 20, maximum 300,000 pixels)');
 if(!rgba||rgba.length!==width*height*4||mask&&mask.length!==width*height)return fail('Invalid iris eye image');
 const raw=new Uint8Array(width*height);
 for(let i=0;i<raw.length;i++)raw[i]=Math.round(.299*rgba[i*4]+.587*rgba[i*4+1]+.114*rgba[i*4+2]);
 const reflection=reflectionResult||findCornealReflections(raw,width,height,{bright,mask,reference:glintReference,refine:true,roiRadius:p1RoiRadius,minDiameter:p1MinDiameter});
 const irisMeasurement=irisDetector==='pixel'&&reflection.valid?refineIrisEdges(rgba,width,height,{hint:irisGuide,mask,reflections:reflection.candidates,bright}):null;
 return selectTrackingCenter({...base,irisMeasurement,valid:reflection.valid,glint:reflection.glint,glintCandidates:reflection.candidates,glintTracked:!!reflection.tracked,glintValid:reflection.valid,glintReason:reflection.reason},'iris',irisGuide,normalizationWidth,{width,height});
}
