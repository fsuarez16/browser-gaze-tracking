// Native-resolution local centroid refinement inspired by the documented
// OpenIrisDPI P1 ROI method. Only one connected reflection contributes.
export function refineP1(raw,width,height,candidate,{bright=225,mask=null,roiRadius=0,minDiameter=1.5,others=[],coreOnly=false}={}){
 const fail=reason=>({valid:false,reason});
 // An iris edge can connect to a dim halo. Retry the independently detected
 // bright core instead of treating iris pixels as reflection measurements.
 const retryCore=reason=>!coreOnly?refineP1(raw,width,height,candidate,{bright,mask,roiRadius,minDiameter,others,coreOnly:true}):fail(reason);
 if(!candidate?.support?.length)return fail('P1 refinement needs measured support');
 const extent=Math.max(...candidate.support.map(p=>Math.max(Math.abs(p%width-candidate.x),Math.abs(Math.floor(p/width)-candidate.y))));
 const radius=roiRadius>0?roiRadius:Math.max(3,Math.ceil((extent+1)*1.5));
 const left=Math.max(0,Math.floor(candidate.x-radius)),right=Math.min(width-1,Math.ceil(candidate.x+radius));
 const top=Math.max(0,Math.floor(candidate.y-radius)),bottom=Math.min(height-1,Math.ceil(candidate.y+radius));
 const cutoff=coreOnly?bright:Math.max(candidate.background+35,Math.min(bright,candidate.background+(candidate.level-candidate.background)*.5));
 const seed=candidate.support.reduce((a,p)=>raw[p]>raw[a]?p:a,candidate.support[0]);
 const seen=new Set([seed]),stack=[seed],pixels=[];
 while(stack.length){
  const p=stack.pop(),x=p%width,y=Math.floor(p/width);
  if(raw[p]<cutoff)continue;
  if(x<=left||x>=right||y<=top||y>=bottom)return retryCore('P1 refinement window clips the reflection; increase P1 ROI radius');
  if(mask&&[-1,0,1].some(dy=>[-1,0,1].some(dx=>!mask[p+dy*width+dx])))return retryCore('P1 refinement touches the eyelid mask');
  pixels.push(p);if(pixels.length>320)return retryCore('P1 refinement includes a broad bright region');
  for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
   const q=p+dy*width+dx;if(!seen.has(q)){seen.add(q);if(!mask||mask[q])stack.push(q)}
  }
 }
 if(others.some(other=>other!==candidate&&other.support?.some(p=>pixels.includes(p))))return fail('P1 refinement merges competing reflections');
 const diameter=2*Math.sqrt(pixels.length/Math.PI);
 if(diameter<minDiameter)return fail('P1 is below the minimum diameter');
 let weight=0,x=0,y=0;for(const p of pixels){const w=Math.max(0,raw[p]-candidate.background);weight+=w;x+=w*(p%width);y+=w*Math.floor(p/width)}
 if(!weight)return fail('No supported P1 pixels inside the refinement window');
 const centerShift=Math.hypot(x/weight-candidate.x,y/weight-candidate.y);
 if(!coreOnly&&centerShift>Math.max(.75,.25*2*Math.sqrt(candidate.area/Math.PI)))return retryCore('P1 local profile shifts away from its bright core');
 return {valid:true,glint:{...candidate,x:x/weight,y:y/weight,diameter,refined:true,refinementMode:coreOnly?'bright-core':'local-profile',refinementThreshold:cutoff,support:pixels,roi:{x:left,y:top,w:right-left+1,h:bottom-top+1}}};
}
