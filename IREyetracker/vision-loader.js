import {EYE_CONNECTIONS} from './eye-regions.js';
export const VISION_VERSION='0.10.21';
export const VISION_MODULE=`https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VISION_VERSION}/vision_bundle.mjs`;
export const VISION_WASM=`https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VISION_VERSION}/wasm`;
export const FACE_MODEL='https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

export async function loadFaceMesh({importRuntime=()=>import(VISION_MODULE)}={}){
 const {FaceLandmarker,FilesetResolver}=await importRuntime();
 const files=await FilesetResolver.forVisionTasks(VISION_WASM);
 const options={runningMode:'VIDEO',numFaces:1,outputFaceBlendshapes:false,outputFacialTransformationMatrixes:false};
 let landmarker,backend='GPU';
 try{landmarker=await FaceLandmarker.createFromOptions(files,{...options,baseOptions:{modelAssetPath:FACE_MODEL,delegate:'GPU'}})}
 catch{backend='CPU';landmarker=await FaceLandmarker.createFromOptions(files,{...options,baseOptions:{modelAssetPath:FACE_MODEL,delegate:'CPU'}})}
 return {landmarker,connections:EYE_CONNECTIONS,backend};
}
