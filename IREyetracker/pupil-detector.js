import {refineP1} from './p1-refinement.js';
export const median=values=>{const a=[...values].sort((x,y)=>x-y);return a.length?a[Math.floor(a.length/2)]:NaN};
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);

function solve(matrix,vector){
 const a=matrix.map((row,i)=>[...row,vector[i]]),n=vector.length;
 for(let c=0;c<n;c++){
  let pivot=c;for(let r=c+1;r<n;r++)if(Math.abs(a[r][c])>Math.abs(a[pivot][c]))pivot=r;
  if(Math.abs(a[pivot][c])<1e-9)return null;
  [a[c],a[pivot]]=[a[pivot],a[c]];const scale=a[c][c];for(let j=c;j<=n;j++)a[c][j]/=scale;
  for(let r=0;r<n;r++)if(r!==c){const scale=a[r][c];for(let j=c;j<=n;j++)a[r][j]-=scale*a[c][j]}
 }
 return a.map(row=>row[n]);
}

// Candidate geometry only; callers must independently validate image evidence.
export function conicEllipse(points){
 if(points.length<6)return null;
 const origin={x:points.reduce((s,p)=>s+p.x,0)/points.length,y:points.reduce((s,p)=>s+p.y,0)/points.length};
 const scale=Math.max(2,...points.map(p=>distance(p,origin))),matrix=Array.from({length:5},()=>Array(5).fill(0)),target=Array(5).fill(0);
 for(const point of points){const x=(point.x-origin.x)/scale,y=(point.y-origin.y)/scale,row=[x*x,x*y,y*y,x,y];for(let i=0;i<5;i++){target[i]+=row[i];for(let j=0;j<5;j++)matrix[i][j]+=row[i]*row[j]}}
 const coefficients=solve(matrix,target);if(!coefficients)return null;
 const [A,B,C,D,E]=coefficients,det=4*A*C-B*B;
 if(!(det>1e-7&&A>0&&C>0))return null;
 const x=(B*E-2*C*D)/det,y=(B*D-2*A*E)/det,k=1+A*x*x+B*x*y+C*y*y,root=Math.hypot(A-C,B),lo=(A+C-root)/2,hi=(A+C+root)/2;
 if(!(k>0&&lo>0))return null;
 const angle=.5*Math.atan2(B,A-C)+Math.PI/2;
 return {x:origin.x+x*scale,y:origin.y+y*scale,a:Math.sqrt(k/lo)*scale,b:Math.sqrt(k/hi)*scale,angle};
}

function radialError(point,ellipse){
 const x=point.x-ellipse.x,y=point.y-ellipse.y,c=Math.cos(ellipse.angle),s=Math.sin(ellipse.angle);
 return Math.abs(Math.hypot((x*c+y*s)/ellipse.a,(-x*s+y*c)/ellipse.b)-1);
}

function angularEvidence(ellipse,points,width,height,mask){
 const c=Math.cos(ellipse.angle),s=Math.sin(ellipse.angle),bins=new Set();let minU=Infinity,maxU=-Infinity,minV=Infinity,maxV=-Infinity;
 for(const p of points){const x=p.x-ellipse.x,y=p.y-ellipse.y,u=(x*c+y*s)/ellipse.a,v=(-x*s+y*c)/ellipse.b;minU=Math.min(minU,u);maxU=Math.max(maxU,u);minV=Math.min(minV,v);maxV=Math.max(maxV,v);bins.add(Math.floor((Math.atan2(v,u)+Math.PI)*12/(Math.PI*2))%12)}
 let visible=0;
 for(let i=0;i<72;i++){
  const angle=i*Math.PI/36,px=ellipse.a*Math.cos(angle),py=ellipse.b*Math.sin(angle),x=Math.round(ellipse.x+px*c-py*s),y=Math.round(ellipse.y+px*s+py*c);
  if(x>0&&y>0&&x<width-1&&y<height-1&&(!mask||[y*width+x,y*width+x-1,y*width+x+1,(y-1)*width+x,(y+1)*width+x].every(p=>mask[p])))visible++;
 }
 const partial=!!mask&&visible<54;
 // Narrow lids leave two separated side arcs. Demand opposed measured
 // sectors; a single short arc cannot establish a reliable pupil center.
 const opposed=[...bins].some(i=>bins.has((i+5)%12)||bins.has((i+6)%12)||bins.has((i+7)%12));
 const bracketsCenter=minU<-.25&&maxU>.25&&minV<-.25&&maxV>.25;
 return {bins,partial,opposed,bracketsCenter,visibleFraction:visible/72};
}

function fitVisibleBoundary(points,width,height,mask,previous=null,interiorHole=false){
 if(points.length<12)return null;
 let best=null,random=73;
 const consider=ellipse=>{
  if(!ellipse||ellipse.b<2.4||ellipse.a>width*.36||ellipse.a/ellipse.b>5||ellipse.x<1||ellipse.x>width-2||ellipse.y<1||ellipse.y>height-2)return;
  const tolerance=Math.max(.065,.55/ellipse.b),inliers=points.filter(p=>radialError(p,ellipse)<tolerance),fraction=inliers.length/points.length;
  if(fraction<.72)return;
  const evidence=angularEvidence(ellipse,inliers,width,height,mask),bins=evidence.bins;
  // A discarded inner contour must not hide a compressed/clipped fit.
  evidence.partial=interiorHole||evidence.partial;
  if(bins.size<(evidence.partial?4:7)||!evidence.opposed||evidence.visibleFraction<.14)return;
  const residual=Math.sqrt(inliers.reduce((sum,p)=>sum+radialError(p,ellipse)**2,0)/inliers.length),score=fraction-residual;
  if(!best||score>best.score)best={...ellipse,inliers,residual,coverage:bins.size/12,fraction,score,partial:evidence.partial,bracketsCenter:evidence.bracketsCenter,visibleFraction:evidence.visibleFraction};
 };
 // A recent ellipse only selects current edge pixels for a fresh fit.
 // Never accept its stored coordinates as a current observation.
 if(previous&&[previous.x,previous.y,previous.a,previous.b,previous.angle].every(Number.isFinite)&&previous.a>0&&previous.b>0){
  const supported=points.filter(p=>radialError(p,previous)<Math.max(.12,1/previous.b));
  if(supported.length>=12)consider(conicEllipse(supported));
 }
 consider(conicEllipse(points));
 for(let round=0;round<32;round++){
  const chosen=new Set();while(chosen.size<6){random=(random*1664525+1013904223)>>>0;chosen.add(random%points.length)}
  consider(conicEllipse([...chosen].map(i=>points[i])));
 }
 if(best){const refined=conicEllipse(best.inliers);if(refined)consider(refined)}
 // Reject an unobservable best explanation; do not substitute a worse,
 // artificially compressed ellipse merely because its center sits in view.
 if(best?.partial){
  if(!best.bracketsCenter)return null;
 }
 return best;
}

function chordCenter(component,width,height,mask,direction=0){
 // Integer scan coordinates preserve native pixel centers in four directions.
 const diagonal=direction>=2,step=diagonal?2:1;
 const project=(x,y)=>direction===1?{u:y,v:x}:direction===2?{u:x+y,v:y-x}:direction===3?{u:x-y,v:x+y}:{u:x,v:y};
 const unproject=(u,v)=>direction===1?{x:v,y:u}:direction===2?{x:(u-v)/2,y:(u+v)/2}:direction===3?{x:(u+v)/2,y:(v-u)/2}:{x:u,y:v};
 const visible=(u,v)=>{const p=unproject(u,v);return p.x>0&&p.y>0&&p.x<width-1&&p.y<height-1&&(!mask||!!mask[p.y*width+p.x])};
 const rows=new Map();
 for(const p of component.pixels){const {u,v}=project(p%width,Math.floor(p/width));if(!rows.has(v))rows.set(v,{y:v,left:u,right:u});const row=rows.get(v);row.left=Math.min(row.left,u);row.right=Math.max(row.right,u)}
 const chords=[...rows.values()].filter(r=>[[r.left-step,r.y],[r.right+step,r.y],[r.left,r.y-step],[r.left,r.y+step],[r.right,r.y-step],[r.right,r.y+step]].every(([u,v])=>visible(u,v)));
 if(chords.length<5)return null;
 const origin=chords.reduce((s,r)=>s+r.y,0)/chords.length,span=Math.max(1,...chords.map(r=>Math.abs(r.y-origin))),matrix=Array.from({length:3},()=>Array(3).fill(0)),target=Array(3).fill(0);
 for(const r of chords){const y=(r.y-origin)/span,basis=[1,y,y*y],half=(r.right-r.left+step)/2;for(let i=0;i<3;i++){target[i]+=basis[i]*half*half;for(let j=0;j<3;j++)matrix[i][j]+=basis[i]*basis[j]}}
 const model=solve(matrix,target);if(!model||model[2]>=-.5)return null;
 const vertex=-model[1]/(2*model[2]),meanX=chords.reduce((s,r)=>s+(r.left+r.right)/2,0)/chords.length;
 // A new scan direction needs measured curvature on both sides of its peak.
 // A short one-sided run can fit a biased parabola with a tiny residual.
 const peak=origin+vertex*span;
 const balanced=direction===0||chords.filter(r=>r.y<peak-step*.5).length>=3&&chords.filter(r=>r.y>peak+step*.5).length>=3;
 let covariance=0,variance=0;for(const r of chords){const y=(r.y-origin)/span;covariance+=y*((r.left+r.right)/2-meanX);variance+=y*y}
 let error=0,total=0;for(const r of chords){const y=(r.y-origin)/span,observed=((r.right-r.left+step)/2)**2,predicted=model[0]+model[1]*y+model[2]*y*y;error+=(observed-predicted)**2;total+=observed*observed}
 return {...unproject(meanX+covariance/Math.max(1e-8,variance)*vertex,origin+vertex*span),residual:Math.sqrt(error/Math.max(1,total)),balanced};
}

function components(gray,width,height,predicate,mask,minimumArea=1,diagonal=false){
 const seen=new Uint8Array(gray.length),result=[];
 for(let i=0;i<gray.length;i++){
  if(seen[i]||(mask&&!mask[i])||!predicate(gray[i]))continue;
  const stack=[i],pixels=[];seen[i]=1;let edge=false,maskEdge=false,xsum=0,ysum=0;
  while(stack.length){const p=stack.pop(),x=p%width,y=Math.floor(p/width);pixels.push(p);xsum+=x;ysum+=y;if(!x||!y||x===width-1||y===height-1)edge=true;
   if(mask)for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)if(x+dx>=0&&y+dy>=0&&x+dx<width&&y+dy<height&&!mask[p+dy*width+dx])maskEdge=true;
   for(const q of [x>0?p-1:-1,x<width-1?p+1:-1,y>0?p-width:-1,y<height-1?p+width:-1])if(q>=0&&!seen[q]&&(!mask||mask[q])&&predicate(gray[q])){seen[q]=1;stack.push(q)}
   if(diagonal)for(const [dx,dy] of [[-1,-1],[-1,1],[1,-1],[1,1]]){const nx=x+dx,ny=y+dy,q=ny*width+nx;if(nx>=0&&ny>=0&&nx<width&&ny<height&&!seen[q]&&(!mask||mask[q])&&predicate(gray[q])){seen[q]=1;stack.push(q)}}
  }
  if(pixels.length<minimumArea)continue;
  result.push({pixels,area:pixels.length,x:xsum/pixels.length,y:ysum/pixels.length,edge,maskEdge});
  if(result.length>96){result.overflow=true;return result}
 }
 return result;
}

export function selectGlintCandidate(candidates,reference=null){
 if(!candidates.length)return {valid:false,glint:null,tracked:false,reason:'No compact corneal reflection'};
 if(!reference)return candidates.length===1?{valid:true,glint:candidates[0],tracked:false,reason:'One compact P1 candidate'}:{valid:false,glint:null,tracked:false,reason:'Ambiguous corneal reflections'};
 const ranked=candidates.map(glint=>({glint,distance:distance(glint,reference)})).filter(c=>!reference.area||c.glint.area/reference.area>=.35&&c.glint.area/reference.area<=2.8).sort((a,b)=>a.distance-b.distance);
 const best=ranked[0],runner=ranked[1],limit=reference.maxDistance||4;
 if(!best||best.distance>limit||runner&&runner.distance-best.distance<Math.max(2,best.distance*.5))return {valid:false,glint:null,tracked:false,reason:'P1 track is lost or ambiguous'};
 return {valid:true,glint:best.glint,tracked:true,reason:candidates.length>1?'Tracking confirmed P1 among additional highlights':'Tracking confirmed P1'};
}

export function findCornealReflections(raw,width,height,{bright=225,mask=null,reference=null,includeSupport=false,refine=false,roiRadius=0,minDiameter=1.5,maxGlints=1}={}){
 const invalid=(reason,candidates=[])=>({valid:false,reason,candidates,glint:null});
 if(width*height>300000||raw.length!==width*height||mask&&mask.length!==raw.length)return invalid('Invalid eye image for reflection detection');
 const found=components(raw,width,height,v=>v>=bright,mask,2,true);
 if(found.overflow)return invalid('Too many reflection candidates; inspect lighting and eye crop');
 const visiblePixels=mask?mask.reduce((sum,v)=>sum+(v?1:0),0):raw.length,maxArea=Math.max(12,Math.min(160,Math.floor(visiblePixels*.03)));
 const candidates=found.filter(c=>!c.edge&&!c.maskEdge&&c.area<=maxArea).filter(c=>{
  const xs=c.pixels.map(p=>p%width),ys=c.pixels.map(p=>Math.floor(p/width)),w=Math.max(...xs)-Math.min(...xs)+1,h=Math.max(...ys)-Math.min(...ys)+1;
  if(Math.min(w,h)/Math.max(w,h)<.3)return false;
  const around=[],radius=Math.sqrt(c.area/Math.PI),inner=Math.max(2,radius+1),outer=Math.max(4,inner+2);
  for(let y=Math.max(0,Math.floor(c.y-outer));y<Math.min(height,c.y+outer+1);y++)for(let x=Math.max(0,Math.floor(c.x-outer));x<Math.min(width,c.x+outer+1);x++)if(distance({x,y},c)>inner&&distance({x,y},c)<=outer&&(!mask||mask[y*width+x]))around.push(raw[y*width+x]);
  const levels=c.pixels.map(p=>raw[p]).sort((a,b)=>a-b);c.level=median(levels.slice(Math.floor(levels.length*.75)));c.background=median(around);
  // Excess-intensity centroid suppresses binary cutoff/edge noise without
  // replaying old coordinates or low-pass lag during real eye movement.
  let weight=0,wx=0,wy=0;for(const p of c.pixels){const value=Math.max(0,raw[p]-c.background);weight+=value;wx+=value*(p%width);wy+=value*Math.floor(p/width)}
  if(weight){c.x=wx/weight;c.y=wy/weight}
  return c.level-c.background>=35;
 }).filter(c=>2*Math.sqrt(c.area/Math.PI)>=minDiameter).map(({x,y,area,level,background,pixels})=>({x,y,area,level,background,...(includeSupport||refine?{support:pixels}:{})}));
 if(!candidates.length)return invalid(found.some(c=>c.maskEdge)?'Corneal reflection touches the eyelid mask; P1 is not fully resolved':'No compact corneal reflection');
 if(maxGlints===2){
  if(candidates.length>2)return invalid('More than two reflection candidates; two-light identity is ambiguous',candidates);
  const glints=[],rejectedGlints=[];
  for(const candidate of candidates){
   const measured=refine?refineP1(raw,width,height,candidate,{bright,mask,roiRadius,minDiameter,others:candidates}):{valid:true,glint:candidate};
   if(!measured.valid){rejectedGlints.push({x:candidate.x,y:candidate.y,reason:measured.reason});continue;}
   glints.push(measured.glint);
  }
  glints.sort((a,b)=>a.x-b.x||a.y-b.y);
  if(!glints.length)return invalid(rejectedGlints[0]?.reason||'Neither reflection could be refined',candidates);
  if(!includeSupport)for(const g of [...glints,...candidates])delete g.support;
  return {valid:true,glint:glints[0],glints,candidates,rejectedGlints,tracked:false,reason:'One or two compact P1 observations'};
 }
 let selection=selectGlintCandidate(candidates,reference);
 if(selection.valid&&refine){
  const original=selection.glint;
  const result=refineP1(raw,width,height,selection.glint,{bright,mask,roiRadius,minDiameter,others:candidates});
  selection=result.valid?{...selection,glint:result.glint}:{...selection,valid:false,tracked:false,glint:null,reason:result.reason};
  if(selection.valid&&reference){
   const checked=selectGlintCandidate(candidates.map(c=>c===original?result.glint:c),reference);
   if(!checked.valid||checked.glint!==result.glint)selection={...selection,valid:false,tracked:false,glint:null,reason:'Refined P1 is outside the confirmed identity gate'};
  }
 }
 if(!includeSupport){for(const c of candidates)delete c.support;if(selection.glint)delete selection.glint.support}
 return {...selection,candidates};
}

function boundary(component,gray,width,height,threshold,reflectionMask,mask){
 // Trace only transitions to the component's exterior. Enclosed bright
 // islands (glare or texture) are holes, not additional pupil outlines.
 // The original edge coordinates are retained: no dilation or hole filling.
 let left=width,right=0,top=height,bottom=0;
 for(const p of component.pixels){const x=p%width,y=Math.floor(p/width);left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y)}
 left=Math.max(0,left-1);right=Math.min(width-1,right+1);top=Math.max(0,top-1);bottom=Math.min(height-1,bottom+1);
 const bw=right-left+1,bh=bottom-top+1,exterior=new Uint8Array(bw*bh),queue=new Int32Array(bw*bh);
 for(const p of component.pixels)exterior[(Math.floor(p/width)-top)*bw+p%width-left]=1;
 let read=0,write=0;
 const visit=p=>{if(!exterior[p]){exterior[p]=2;queue[write++]=p}};
 for(let x=0;x<bw;x++){visit(x);visit((bh-1)*bw+x)}
 for(let y=1;y<bh-1;y++){visit(y*bw);visit(y*bw+bw-1)}
 while(read<write){const p=queue[read++],x=p%bw,y=Math.floor(p/bw);
  for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const nx=x+dx,ny=y+dy;if(nx>=0&&ny>=0&&nx<bw&&ny<bh)visit(ny*bw+nx)}
 }
 const points=[];points.ignoredInteriorEdges=0;
 for(const p of component.pixels){const x=p%width,y=Math.floor(p/width);if(x<1||y<1||x>=width-1||y>=height-1)continue;
  const neighbors=[p-1,p+1,p-width,p+width];
  // A lid mask truncates the pupil; its artificial edge is not a pupil arc.
  if(mask&&neighbors.some(q=>!mask[q]))continue;
  if(reflectionMask&&neighbors.some(q=>reflectionMask[q]))continue;
  // Locate each dark/light transition between pixel centers. Fitting the
  // last dark pixel systematically shrinks a partial ellipse and shifts its
  // inferred center as a lid moves, even when the eye remains stationary.
  for(const q of neighbors)if(gray[q]>=threshold){if(exterior[(Math.floor(q/width)-top)*bw+q%width-left]===2)points.push({x:(x+q%width)/2,y:(y+Math.floor(q/width))/2});else points.ignoredInteriorEdges++;}
 }
 return points;
}

function contrastAt(ellipse,gray,width,height,mask){
 const differences=[],sectors=new Set(),c=Math.cos(ellipse.angle),s=Math.sin(ellipse.angle);
 for(let i=0;i<72;i++){
  const angle=i*Math.PI/36;
  const sample=radius=>{const px=radius*ellipse.a*Math.cos(angle),py=radius*ellipse.b*Math.sin(angle),x=Math.round(ellipse.x+px*c-py*s),y=Math.round(ellipse.y+px*s+py*c);return x>=0&&y>=0&&x<width&&y<height&&(!mask||mask[y*width+x])?gray[y*width+x]:null};
  // A reflection can cover the usual interior probe while leaving the rim
  // measurable. Try other interior radii only when that probe is masked.
  const inner=[.65,.45,.85].map(sample).find(v=>v!==null),outer=sample(1.25);
  if(inner!==undefined&&outer!==null){differences.push(outer-inner);sectors.add(Math.floor(i/6))}
 }
 return differences.length>=8&&[...sectors].some(i=>sectors.has((i+6)%12))?median(differences):0;
}

function denoise(raw,width,height,mask){
 // Always use the same local range filter. Mixing only nearby intensities
 // reduces sensor noise without switching the whole ROI or eroding edges.
 const result=new Uint8Array(raw);
 for(let y=1;y<height-1;y++)for(let x=1;x<width-1;x++){
  const p=y*width+x;if(mask&&!mask[p])continue;
  let sum=raw[p]*4,weight=4;
  for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
   if(!dx&&!dy)continue;const q=p+dy*width+dx;
   if((!mask||mask[q])&&Math.abs(raw[q]-raw[p])<=12){const w=dx&&dy?1:2;sum+=raw[q]*w;weight+=w}
  }
  result[p]=Math.round(sum/weight);
 }
 return result;
}

function unresolvedDarkerInterior(ellipse,gray,width,height,mask){
 const values=[],innerMask=new Uint8Array(gray.length),c=Math.cos(ellipse.angle),s=Math.sin(ellipse.angle);
 for(let y=Math.max(1,Math.floor(ellipse.y-ellipse.a));y<Math.min(height-1,ellipse.y+ellipse.a);y++)for(let x=Math.max(1,Math.floor(ellipse.x-ellipse.a));x<Math.min(width-1,ellipse.x+ellipse.a);x++){
  const p=y*width+x,dx=x-ellipse.x,dy=y-ellipse.y;
  if((!mask||mask[p])&&((dx*c+dy*s)/ellipse.a)**2+((-dx*s+dy*c)/ellipse.b)**2<.85**2){innerMask[p]=1;values.push(gray[p])}
 }
 values.sort((a,b)=>a-b);if(values.length<30)return false;
 const low=values[Math.floor(values.length*.1)],middle=values[Math.floor(values.length*.5)];
 if(middle-low<12)return false;
 const inner=components(gray,width,height,v=>v<(low+middle)/2,innerMask,15);
 const area=Math.PI*ellipse.a*ellipse.b;
 return inner.some(blob=>blob.area>area*.08&&blob.area<area*.65&&distance(blob,ellipse)<ellipse.a*.65);
}

export function detectEye(rgba,width,height,{dark=65,bright=225,previous=null,seed=null,mask=null,normalizationWidth=width,glintReference=null,p1RoiRadius=0,p1MinDiameter=1.5,reflectionResult=null}={}){
 const work={fits:0,rejections:{boundary:0,center:0,contrast:0}};let reflections={candidates:[],glint:null,valid:false,reason:'Reflection not analyzed'},acceptedPupil=null;
 const fail=reason=>({valid:false,reason,work,pupil:acceptedPupil,glint:reflections.glint,glintCandidates:reflections.candidates,glintReason:reflections.reason,glintTracked:!!reflections.tracked});
 if(width<40||height<20)return fail('Eye region too small (minimum 40 × 20 source pixels)');
 if(!Number.isFinite(normalizationWidth)||normalizationWidth<=0)return fail('Invalid eye normalization width');
 if(width*height>300000)return fail('Eye region too large; select a tighter eye crop (maximum 300,000 pixels)');
 if(rgba.length!==width*height*4||mask&&mask.length!==width*height)return fail('Invalid eye image');
 const raw=new Uint8Array(width*height),histogram=new Uint32Array(256);let count=0;
 for(let i=0;i<raw.length;i++)raw[i]=Math.round(.299*rgba[i*4]+.587*rgba[i*4+1]+.114*rgba[i*4+2]);
 reflections=reflectionResult||findCornealReflections(raw,width,height,{bright,mask,reference:glintReference,includeSupport:true,refine:true,roiRadius:p1RoiRadius,minDiameter:p1MinDiameter});
 const reflectionMask=new Uint8Array(raw.length),pupilMask=mask?new Uint8Array(mask):new Uint8Array(raw.length).fill(1);
 // Reflections and their local blooming halo are missing pupil evidence,
 // not an inner pupil boundary. Keep original pixels for P1 measurement.
 for(const c of reflections.candidates){
  const radius=Math.min(width*.1,2+1.5*Math.sqrt(c.area/Math.PI)),surround=[];
  for(let y=Math.max(0,Math.floor(c.y-radius-3));y<=Math.min(height-1,Math.ceil(c.y+radius+3));y++)for(let x=Math.max(0,Math.floor(c.x-radius-3));x<=Math.min(width-1,Math.ceil(c.x+radius+3));x++){
   const r=Math.hypot(x-c.x,y-c.y);if(r>radius+1&&r<=radius+3&&(!mask||mask[y*width+x]))surround.push(raw[y*width+x]);
  }
  // Ordinary bright iris/sclera next to P1 is not a blooming halo.
  const background=surround.length?median(surround):c.background;
  const cutoff=Math.max(dark+10,c.level*.3,background+15);
  const affected=new Set(c.support),pending=[...c.support];
  while(pending.length){const p=pending.pop(),px=p%width,py=Math.floor(p/width);
   for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const x=px+dx,y=py+dy,q=y*width+x;if(x>=0&&y>=0&&x<width&&y<height&&!affected.has(q)&&(!mask||mask[q])&&Math.hypot(x-c.x,y-c.y)<=radius&&raw[q]>=cutoff){affected.add(q);pending.push(q)}}
  }
  const core=new Set(c.support);
  // A weak extra halo pixel must not suddenly dilate the entire bright core.
  // Exclude core pixels consistently; extend the mask locally at halo pixels.
  for(const p of affected){
   reflectionMask[p]=1;
   if(core.has(p))continue;
   pupilMask[p]=0;
   const px=p%width,py=Math.floor(p/width);
   for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
    const x=px+dx,y=py+dy;if(x>=0&&y>=0&&x<width&&y<height)reflectionMask[y*width+x]=1;
   }
  }
 }
 reflections.candidates=reflections.candidates.map(({support,...candidate})=>candidate);
 if(components(raw,width,height,v=>v<dark,mask,15).overflow)return fail('Eye image too cluttered; tighten the crop or adjust the dark threshold');
 const gray=denoise(raw,width,height,mask);
 for(let i=0;i<gray.length;i++)if(!mask||mask[i]){histogram[gray[i]]++;count++}
 if(count<40)return fail('No visible eye pixels');
 const percentile=fraction=>{let sum=0;for(let i=0;i<256;i++){sum+=histogram[i];if(sum>=count*fraction)return i}return 255};
 const adaptive=Math.max(dark-20,Math.min(dark+35,(percentile(.05)+percentile(.4))/2));
 // Resolve the darker pupil inside a dark iris. Global dark thresholds alone
 // can merge both structures and confidently fit the outer iris boundary.
 const levels=[];
 for(let value=0;value<Math.min(254,dark+35);value++)if(histogram[value]>=Math.max(3,count*.002)){
  const last=levels.at(-1);if(last&&value-last.end<=4){last.end=value;last.total+=histogram[value];last.sum+=value*histogram[value]}
  else levels.push({start:value,end:value,total:histogram[value],sum:value*histogram[value]});
 }
 const splits=[];for(let i=0;i<Math.min(4,levels.length-1);i++)if(levels[i+1].start-levels[i].end>=4)splits.push(Math.round((levels[i].end+levels[i+1].start)/2));
 // Otsu within the dark range separates pupil/iris modes even when noise
 // fills the histogram valley. The global sclera/background mode is excluded.
 const cap=Math.min(dark+20,percentile(.4)),darkCount=histogram.slice(0,cap+1).reduce((s,n)=>s+n,0);
 let weighted=0;for(let i=0;i<=cap;i++)weighted+=i*histogram[i];
 let lowerCount=0,lowerSum=0,bestVariance=-1,otsu=dark;
 for(let i=0;i<cap;i++){lowerCount+=histogram[i];lowerSum+=i*histogram[i];const upperCount=darkCount-lowerCount;if(lowerCount<8||upperCount<8)continue;const difference=lowerSum/lowerCount-(weighted-lowerSum)/upperCount,variance=lowerCount*upperCount*difference*difference;if(variance>bestVariance){bestVariance=variance;otsu=i+1}}
 let pupilCeiling=254;
 if(bestVariance>0){
  let lowCount=0,lowSum=0;for(let i=0;i<otsu;i++){lowCount+=histogram[i];lowSum+=i*histogram[i]}
  const highCount=darkCount-lowCount,lowMean=lowSum/Math.max(1,lowCount),highMean=(weighted-lowSum)/Math.max(1,highCount);
  // When two dark modes are resolved, high thresholds must not absorb the
  // iris's noisy low-intensity tail into the pupil. Two estimators fitted
  // to that contaminated region can otherwise agree on a biased center.
  if(lowCount>=15&&highCount>=15&&highMean-lowMean>=15)pupilCeiling=Math.floor((lowMean+highMean)/2);
 }
 const thresholds=[...new Set([otsu,dark-36,dark-28,dark-18,dark,dark+20,Math.round(adaptive),...splits].map(v=>Math.max(8,Math.min(pupilCeiling,v))))];
 const candidates=[],regions=[];let hadDark=false,cluttered=false;
 // The masks for gray < cutoff are nested. Equal foreground counts therefore
 // mean identical pixel membership, even when the numeric cutoffs differ.
 const foregroundCounts=new Uint32Array(257),maskCutoffs=new Map();
 for(let value=0;value<256;value++)foregroundCounts[value+1]=foregroundCounts[value]+histogram[value];
 for(const threshold of thresholds){
  const foregroundCount=foregroundCounts[Math.ceil(threshold)];
  const existing=maskCutoffs.get(foregroundCount);
  if(existing)existing.lowest=Math.min(existing.lowest,threshold);
  else maskCutoffs.set(foregroundCount,{threshold,lowest:threshold});
 }
 for(const {threshold,lowest} of maskCutoffs.values()){
  const found=components(gray,width,height,v=>v<threshold,mask,15);
  if(found.overflow){cluttered=true;continue}
  const blobs=found.filter(c=>!c.edge&&c.area>=15&&c.area<count*.6&&(!seed||distance(c,seed)<width*.3));
  blobs.sort((a,b)=>seed?distance(a,seed)-distance(b,seed):b.area-a.area);
  if(blobs.length>8){cluttered=true;continue}
  for(const blob of blobs){
   // Preserve the darkest tested cutoff for the unresolved-inner-pupil guard.
   regions.push({...blob,threshold:lowest});
   if(work.fits>=32)return fail('Pupil search budget reached; tighten the eye region');work.fits++;
   hadDark=true;const outline=boundary(blob,gray,width,height,threshold,reflectionMask,pupilMask),step=Math.max(1,Math.ceil(outline.length/384)),points=outline.filter((_,i)=>i%step===0),ellipse=fitVisibleBoundary(points,width,height,pupilMask,previous?.pupil,outline.ignoredInteriorEdges>0);if(!ellipse){work.rejections.boundary++;continue;}
   if(ellipse.partial){
    const centers=[chordCenter(blob,width,height,pupilMask),chordCenter(blob,width,height,pupilMask,1)].filter(Boolean);
    if(!centers.some(center=>center.balanced)){
     centers.push(...[chordCenter(blob,width,height,pupilMask,2),chordCenter(blob,width,height,pupilMask,3)].filter(Boolean));
    }
    const supported=centers.filter(center=>center.balanced);
    // A contradictory chord shape remains a veto even if another direction
    // happens to fit. Do not discard bad evidence to manufacture an ellipse.
    if(!supported.length||centers.some(center=>center.residual>.1)||supported.some(center=>distance(center,ellipse)>1.5)){work.rejections.center++;continue;}
    ellipse.centerAgreementPx=Math.max(...supported.map(center=>distance(center,ellipse)));
    ellipse.centerEvidenceAxes=supported.length;ellipse.centerEvidence=supported;
   }
   const contrast=contrastAt(ellipse,raw,width,height,pupilMask);if(contrast<15){work.rejections.contrast++;continue;}
   const locationPenalty=seed?distance(ellipse,seed)/width*.7:0;
   const temporalPenalty=previous?.pupil?Math.min(.1,distance(ellipse,previous.pupil)/width*.2):0;
   const score=ellipse.fraction*.45+ellipse.coverage*.2+Math.min(1,contrast/80)*.25-locationPenalty-temporalPenalty;
   const candidate={...ellipse,area:blob.area,pixels:blob.pixels,threshold,contrast,score};
   const duplicate=candidates.findIndex(c=>{
    if(distance(c,candidate)>=2)return false;
    if(Math.abs(c.a/candidate.a-1)<.25)return true;
    // A short arc can produce different hidden-axis estimates at nearby
    // thresholds. Shared measured pixels identify one physical candidate,
    // rather than reporting two pupils at the same measured center.
    if(Math.min(c.area,candidate.area)/Math.max(c.area,candidate.area)<.75)return false;
    const pixels=new Set(c.pixels);return candidate.pixels.filter(p=>pixels.has(p)).length/Math.max(c.area,candidate.area)>.8;
   });
   if(duplicate<0)candidates.push(candidate);else if(candidate.score>candidates[duplicate].score)candidates[duplicate]=candidate;
  }
 }
 // Prefer a supported, darker inner boundary over an enclosing iris ellipse.
 // Both candidates must have independently passed arc/contrast checks.
 const enclosingIris=outer=>candidates.some(inner=>inner!==outer&&inner.threshold<outer.threshold-5&&inner.a<outer.a*.8&&inner.b<outer.b*.8&&distance(inner,outer)+inner.a<outer.a*1.1);
 const pupils=candidates.filter(candidate=>!enclosingIris(candidate));
 pupils.sort((a,b)=>b.score-a.score);
 if(!candidates.length){
  const most=Object.entries(work.rejections).sort((a,b)=>b[1]-a[1])[0];
  const detail=most?.[1]?{boundary:'too few consistent visible edges',center:'visible arcs disagree about the pupil center',contrast:'insufficient unmasked pupil–iris contrast'}[most[0]]:null;
  return fail(cluttered?'Eye image too cluttered; tighten the crop or adjust the dark threshold':hadDark?'Dark component lacks a supported elliptical pupil boundary'+(detail?' · '+detail:''):'No resolved dark pupil');
 }
 const pupil=pupils[0];if(!pupil)return fail('No distinct inner pupil boundary');if(pupils[1]&&pupil.score-pupils[1].score<.07)return fail('Ambiguous dark pupil');
 // An unfit inner pupil must not disappear from the evidence and promote
 // its enclosing iris to a supposedly valid pupil measurement.
 const pupilPixels=new Set(pupil.pixels);
 const unresolvedInner=regions.some(region=>{
  if(region.threshold>=pupil.threshold-5||region.area<pupil.area*.15||region.area>pupil.area*.8||distance(region,pupil)>pupil.a*.7)return false;
  const innerPixels=new Set(region.pixels),overlap=region.pixels.filter(p=>pupilPixels.has(p)).length;
  if(overlap<region.area*.9)return false;
  const inner=median(region.pixels.map(p=>gray[p])),outer=median(pupil.pixels.filter(p=>!innerPixels.has(p)).map(p=>gray[p]));
  return outer-inner>=15;
 });
 if(unresolvedInner)return fail('Darker inner pupil boundary is unresolved inside the iris');
 if(unresolvedDarkerInterior(pupil,gray,width,height,mask))return fail('Inner pupil boundary unresolved; improve focus or lighting');
 acceptedPupil=pupil;
 if(!reflections.valid)return fail(reflections.reason);
 const glint=reflections.glint,vector={x:(pupil.x-glint.x)/normalizationWidth,y:(pupil.y-glint.y)/normalizationWidth};
 // A saccade is not a segmentation failure. Recovery checks stable destination
 // frames in session.js; never reject a visible pair merely for displacement.
 return {valid:true,pupil,glint,vector,boundaryError:pupil.residual,confidence:Math.max(0,Math.min(.99,pupil.score)),reason:'Pixel pupil + P1 candidate',threshold:pupil.threshold,glintCandidates:reflections.candidates,glintReason:reflections.reason,glintTracked:!!reflections.tracked};
}
