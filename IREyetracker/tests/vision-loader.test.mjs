import test from 'node:test';
import assert from 'node:assert/strict';
import {loadFaceMesh,VISION_MODULE,VISION_WASM,FACE_MODEL} from '../vision-loader.js';
test('face loader uses the verified matching runtime/WASM pin and video model',async()=>{
 let wasm,options;const landmarker={close(){}};
 const loaded=await loadFaceMesh({importRuntime:async()=>({FilesetResolver:{forVisionTasks:async url=>{wasm=url;return 'files'}},FaceLandmarker:{FACE_LANDMARKS_TESSELATION:[{start:33,end:133}],createFromOptions:async(files,value)=>{assert.equal(files,'files');options=value;return landmarker}}})});
 assert.match(VISION_MODULE,/@0\.10\.21\//);assert.match(VISION_WASM,/@0\.10\.21\//);assert.equal(wasm,VISION_WASM);assert.equal(options.baseOptions.modelAssetPath,FACE_MODEL);assert.equal(options.runningMode,'VIDEO');assert.equal(loaded.landmarker,landmarker);
});
test('model/network loading failure is propagated for the camera error UI',async()=>{await assert.rejects(loadFaceMesh({importRuntime:async()=>{throw Error('Asset unavailable')}}),/Asset unavailable/)});
test('GPU initialization falls back to CPU and never requests unused face outputs',async()=>{
 const delegates=[];const loaded=await loadFaceMesh({importRuntime:async()=>({FilesetResolver:{forVisionTasks:async()=>({})},FaceLandmarker:{createFromOptions:async(_,options)=>{delegates.push(options.baseOptions.delegate);assert.equal(options.outputFaceBlendshapes,false);assert.equal(options.outputFacialTransformationMatrixes,false);if(options.baseOptions.delegate==='GPU')throw Error('GPU unavailable');return {close(){}}}}})});
 assert.deepEqual(delegates,['GPU','CPU']);assert.equal(loaded.backend,'CPU');assert.equal(loaded.connections.length,40);
});
