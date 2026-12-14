// Reflection pixels are missing evidence, not reconstructed pupil boundaries.
// The returned fill is used only for localization; evidence stays untouched.
// P1 has strict size/contrast/identity requirements. Evidence exclusion must
// also cover bright components that fail those requirements, without naming
// them P1 or making a gaze vector from them.
function unclassifiedHighlights(raw,width,height,bright,eyeMask,known){
 const visited=new Uint8Array(raw.length),covered=new Uint8Array(raw.length),queue=new Int32Array(raw.length),extra=[];
 for(const r of known)for(const p of r.support||[])if(Number.isInteger(p)&&p>=0&&p<raw.length)covered[p]=1;
 for(let start=0;start<raw.length;start++){
  if(visited[start]||raw[start]<bright||eyeMask&&!eyeMask[start])continue;
  let read=0,write=1,xsum=0,ysum=0,matched=false;queue[0]=start;visited[start]=1;
  while(read<write){
   const p=queue[read++],x=p%width,y=Math.floor(p/width);xsum+=x;ysum+=y;matched||=!!covered[p];
   if(write>4096)throw Error('Large saturated region obscures the eye; reduce exposure or tighten the eye crop');
   for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
    const nx=x+dx,ny=y+dy;if(nx<0||ny<0||nx>=width||ny>=height)continue;
    const q=ny*width+nx;if(!visited[q]&&raw[q]>=bright&&(!eyeMask||eyeMask[q])){visited[q]=1;queue[write++]=q;}
   }
  }
  if(!matched){extra.push({x:xsum/write,y:ysum/write,area:write,support:Array.from(queue.subarray(0,write))});if(extra.length+known.length>32)throw Error('Too many bright regions for reliable pupil evidence');}
 }
 return extra;
}

export function reflectionMask(raw,width,height,reflections=[],searchRadius=45,eyeMask=null,bright=225){
 const glare=new Uint8Array(raw.length);
 const all=[...reflections.slice(0,32),...unclassifiedHighlights(raw,width,height,bright,eyeMask,reflections.slice(0,32))];
 for(const reflection of all){
  if(![reflection.x,reflection.y,reflection.area].every(Number.isFinite)||reflection.area<=0)continue;
  const radius=Math.sqrt(reflection.area/Math.PI),margin=Math.ceil(2+.6*radius);
  const support=reflection.support?.length?reflection.support:null;
  const seeds=support||[Math.round(reflection.y)*width+Math.round(reflection.x)];
  // Bound work even for malformed external calls; production support comes
  // from compact, currently measured reflection components.
  for(const p of seeds.slice(0,4096)){
   if(!Number.isInteger(p)||p<0||p>=raw.length)continue;
   const cx=p%width,cy=Math.floor(p/width),r=support?Math.min(32,margin):Math.min(64,Math.ceil(radius)+margin);
   for(let y=Math.max(0,cy-r);y<=Math.min(height-1,cy+r);y++)for(let x=Math.max(0,cx-r);x<=Math.min(width-1,cx+r);x++)if((x-cx)**2+(y-cy)**2<=r*r)glare[y*width+x]=1;
  }
  // Measure bloom beyond the saturated core. Each direction has its own
  // local dark background so a pupil/iris boundary crossing does not impose
  // a distant bright sclera intensity on a halo over the pupil.
  // Probe beyond the configured pupil diameter, rather than assuming that a
  // small saturated core implies a small halo. A wide plateau needs an outer
  // background sample beyond the plateau to be identified at all.
  const reach=Math.min(Math.max(width,height),Math.max(48,Math.ceil(searchRadius*2+8)));
  for(let ray=0;ray<128;ray++){
   const theta=ray*Math.PI*2/128,dx=Math.cos(theta),dy=Math.sin(theta);
   const profile=[];
   for(let r=Math.max(1,radius);r<=reach;r+=.75){
    const x=Math.round(reflection.x+dx*r),y=Math.round(reflection.y+dy*r);
    if(x<0||y<0||x>=width||y>=height||eyeMask&&!eyeMask[y*width+x])break;
    profile.push({r,value:raw[y*width+x]});
   }
   // A distant sclera pixel is not the background of a halo over the dark
   // pupil. Use the darkest three-sample median on this same ray. Isolated
   // dark noise cannot establish it, while a clean visible pupil arc can.
   let background=255;
   for(let i=1;i<profile.length-1;i++){
    const a=profile[i-1].value,b=profile[i].value,c=profile[i+1].value;
    background=Math.min(background,Math.max(Math.min(a,b),Math.min(Math.max(a,b),c)));
   }
   let cold=0,last=radius;
   for(const {r,value} of profile){
    // The saturated core already has its geometric margin above. Stop bloom
    // at the first sustained local dark background, even inside that margin:
    // otherwise a narrow real pupil strip is crossed and the next iris/sclera
    // intensity rise can be mistaken for a halo extending to the crop edge.
    if(value>background+12){last=Math.max(last,r);cold=0;}else if(++cold>=2)break;
   }
   for(let r=0;r<=last;r+=.75){
    const x=Math.round(reflection.x+dx*r),y=Math.round(reflection.y+dy*r);
    // One-pixel padding joins adjacent rays and covers raster rounding.
    for(let yy=Math.max(0,y-1);yy<=Math.min(height-1,y+1);yy++)for(let xx=Math.max(0,x-1);xx<=Math.min(width-1,x+1);xx++)glare[yy*width+xx]=1;
   }
  }
 }
 return glare;
}

export function dilateEvidenceMask(mask,width,height,radius=5){
 const stride=width+1,integral=new Uint32Array(stride*(height+1)),out=new Uint8Array(mask.length);
 for(let y=0;y<height;y++){let row=0;for(let x=0;x<width;x++){row+=mask[y*width+x]?1:0;integral[(y+1)*stride+x+1]=integral[y*stride+x+1]+row;}}
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const x0=Math.max(0,x-radius),x1=Math.min(width,x+radius+1),y0=Math.max(0,y-radius),y1=Math.min(height,y+radius+1);
  out[y*width+x]=integral[y1*stride+x1]-integral[y0*stride+x1]-integral[y1*stride+x0]+integral[y0*stride+x0]>0?1:0;
 }
 return out;
}

export function interpolateForLocalization(evidence,glare,eyeExcluded,width,height){
 const filled=new Uint8Array(evidence);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const p=y*width+x;
  if(eyeExcluded[p]){filled[p]=255;continue;}
  if(!glare[p])continue;
  let weight=0,sum=0;
  for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]])for(let step=1;step<=64;step++){
   const nx=x+dx*step,ny=y+dy*step;if(nx<0||nx>=width||ny<0||ny>=height)break;
   const q=ny*width+nx;if(eyeExcluded[q])break;
   if(!glare[q]){const w=1/step;sum+=w*evidence[q];weight+=w;break;}
  }
  filled[p]=weight?Math.round(sum/weight):255;
 }
 return filled;
}
