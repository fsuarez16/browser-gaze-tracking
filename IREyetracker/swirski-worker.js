import createModule from './wasm/swirski.js?v=rim-evidence-5';
import {decodeSwirskiEllipse} from './swirski-core.js';
import {swirskiFailureReason} from './swirski-diagnostics.js';
const modulePromise=createModule({locateFile:path=>new URL('./wasm/'+path+'?v=rim-evidence-5',import.meta.url).href});
self.onmessage=async({data})=>{
 const {id,input}=data;
 let pixels=0,evidence=0,excluded=0,glare=0,output=0,module;
 try{
  module=await modulePromise;
  if(module._swirski_abi_version?.()!==4)throw Error('Świrski files are out of date. Reload the app to load matching WebAssembly assets.');
  if(!input){self.postMessage({id,ready:true});return;}
  pixels=module._malloc(input.gray.length);evidence=module._malloc(input.evidence.length);excluded=module._malloc(input.excluded.length);glare=module._malloc(input.glare.length);output=module._malloc(7*8);
  if(!pixels||!evidence||!excluded||!glare||!output)throw Error('Świrski memory allocation failed');
  module.HEAPU8.set(input.gray,pixels);
  module.HEAPU8.set(input.evidence,evidence);module.HEAPU8.set(input.excluded,excluded);
  module.HEAPU8.set(input.glare,glare);
  const started=performance.now(),status=module._swirski_detect(pixels,input.width,input.height,input.minRadius,input.maxRadius,output,evidence,excluded,glare);
  const pupil=status===1?decodeSwirskiEllipse(module.HEAPF64.slice(output/8,output/8+7),input):null;
  const diagnostics={stage:module._swirski_diagnostic(0),edgeCount:module._swirski_diagnostic(1),excludedFraction:module._swirski_diagnostic(2)/1000,
   threshold:module._swirski_diagnostic(3),pupilEdgeCount:module._swirski_diagnostic(4),fitMode:module._swirski_diagnostic(5)===1?'refined current edges':module._swirski_diagnostic(5)===2?'RANSAC':'none',
   minRadius:input.minRadius*Math.max(input.sx,input.sy),maxRadius:input.maxRadius*Math.max(input.sx,input.sy),
   inpaintedPixels:module._swirski_diagnostic(6),enhancedSegmentation:!!module._swirski_diagnostic(7),originalGradientRecovery:!!module._swirski_diagnostic(8),minContrast:module._swirski_diagnostic(9)};
  self.postMessage({id,pupil,diagnostics,evidenceMask:{width:input.width,height:input.height,excluded:input.excluded},elapsedMs:performance.now()-started,
   reason:status===1?'Świrski pupil measured':swirskiFailureReason(status,diagnostics,input)},[input.excluded.buffer]);
 }catch(error){self.postMessage({id,error:error.message});}
 finally{if(pixels)module._free(pixels);if(evidence)module._free(evidence);if(excluded)module._free(excluded);if(glare)module._free(glare);if(output)module._free(output);}
};
