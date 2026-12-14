// Bounded, ellipse-aware radial-gradient search (integrodifferential family).
// This detects a pixel boundary; a mesh iris landmark is only a search hint.
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const angles=Array.from({length:72},(_,i)=>({c:Math.cos(i*Math.PI/36),s:Math.sin(i*Math.PI/36)}));

export function findLimbus(rgba,width,height,{mask=null,pupil=null,hint=null,bright=225}={}){
 if(!pupil||![pupil.x,pupil.y,pupil.a,pupil.b,pupil.angle].every(Number.isFinite)||pupil.b<3||pupil.a<pupil.b||
    width*height>300000||rgba.length!==width*height*4||mask&&mask.length!==width*height)return null;
 const scale=Math.min(1,160/width,120/height),w=Math.floor(width*scale),h=Math.floor(height*scale);
 const sx=width/w,sy=height/h,gray=new Uint8Array(w*h),available=new Uint8Array(w*h);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const p=Math.min(height-1,Math.floor((y+.5)*sy))*width+Math.min(width-1,Math.floor((x+.5)*sx));
  gray[y*w+x]=Math.round(.299*rgba[p*4]+.587*rgba[p*4+1]+.114*rgba[p*4+2]);
  available[y*w+x]=!mask||mask[p]?1:0;
 }
 const sample=(x,y)=>{x=Math.round(x);y=Math.round(y);return x>=1&&y>=1&&x<w-1&&y<h-1&&available[y*w+x]?gray[y*w+x]:null;};
 const unit=Math.max(sx,sy),pa=pupil.a/unit;
 const center=hint&&[hint.x,hint.y,hint.a,hint.b].every(Number.isFinite)?hint:pupil;
 const start={x:(center.x+.5)/sx-.5,y:(center.y+.5)/sy-.5};
 const minA=Math.max(6,pa*1.25),maxA=Math.min(w*.48,h*.85,pa*3.2);
 if(maxA<=minA)return null;
 function evaluate(e,stride=2){
  const c=Math.cos(e.angle),s=Math.sin(e.angle),bins=Array(36).fill(false),contrasts=[];
  for(let i=0;i<72;i+=stride){
   const {c:u,s:v}=angles[i],x=e.x+c*e.a*u-s*e.b*v,y=e.y+s*e.a*u+c*e.b*v;
   let nx=c*u/e.a-s*v/e.b,ny=s*u/e.a+c*v/e.b;const n=Math.hypot(nx,ny);nx/=n;ny/=n;
   const inside=sample(x-2*nx,y-2*ny),outside=sample(x+2*nx,y+2*ny),edge=sample(x,y);
   if(inside===null||outside===null||edge===null||inside>=bright)continue;
   const contrast=outside-inside;
   if(contrast>=18){bins[Math.floor(i/2)]=true;contrasts.push(Math.min(100,contrast));}
  }
  const count=bins.filter(Boolean).length,quads=[0,0,0,0];for(let i=0;i<36;i++)if(bins[i])quads[Math.floor(i/9)]++;
  let gap=0,longest=0;for(let i=0;i<72;i++){gap=bins[i%36]?0:gap+1;longest=Math.max(longest,gap);}
  if(count<18||Math.min(...quads)<2||longest>14)return null;
  const mean=contrasts.reduce((a,b)=>a+b,0)/contrasts.length;
  return {...e,support:count/36,contrast:mean,score:count/36*mean};
 }
 let best=null;
 const radiusStep=Math.max(1.5,(maxA-minA)/12),centerStep=Math.max(1,pa*.13);
 const ratios=hint?[clamp(hint.b/hint.a,.55,1)]:[.65,.8,.95,1];
 const angle=hint?.angle??pupil.angle;
 // 5x5 center grid and at most 13 radii: bounded work on the eye crop only.
 for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++)for(let a=minA;a<=maxA;a+=radiusStep)for(const ratio of ratios){
  const e=evaluate({x:start.x+dx*centerStep,y:start.y+dy*centerStep,a,b:a*ratio,angle});
  if(e&&(!best||e.score>best.score))best=e;
 }
 if(!best)return null;
 for(const step of [1,.5])for(let pass=0;pass<2;pass++){
  const origin=best;
  for(const key of ['x','y','a','b'])for(const sign of [-1,1]){
   const next={...origin,[key]:origin[key]+sign*step};
   if(next.a<minA||next.a>maxA||next.b<next.a*.5||next.b>next.a||Math.hypot(next.x-start.x,next.y-start.y)>pa*.6)continue;
   const e=evaluate(next,1);if(e&&e.score>best.score)best=e;
  }
 }
 // Rival highlights do not provide a dark-to-light limbus edge. Nonetheless
 // radius/center plausibility and current-image support are required.
 if(best.a<pa*1.25||Math.hypot(best.x-(pupil.x+.5)/sx+.5,best.y-(pupil.y+.5)/sy+.5)>best.a*.5)return null;
 return {x:(best.x+.5)*sx-.5,y:(best.y+.5)*sy-.5,a:best.a*unit,b:best.b*unit,angle:best.angle,
  support:best.support,contrast:best.contrast,source:'pixel-limbus-gradient',confidence:Math.min(.75,best.support*.7)};
}

// Binary spatial moments of oversized, unclipped bright components. These are
// washout observations, not automatically a P1 or a pupil measurement.
export function washoutBlobs(rgba,width,height,{mask=null,bright=225,iris=null,pupil=null}={}){
 if(!iris||!pupil||rgba.length!==width*height*4||width*height>300000)return [];
 const visited=new Uint8Array(width*height),queue=new Int32Array(width*height),out=[];
 const c=Math.cos(iris.angle),s=Math.sin(iris.angle),pc=Math.cos(pupil.angle),ps=Math.sin(pupil.angle);
 const inIris=(x,y)=>{const dx=x-iris.x,dy=y-iris.y;return ((c*dx+s*dy)/iris.a)**2+((-s*dx+c*dy)/iris.b)**2<=.9**2;};
 const isBright=p=>.299*rgba[p*4]+.587*rgba[p*4+1]+.114*rgba[p*4+2]>=bright;
 let pupilPixels=0;for(let y=Math.max(0,Math.floor(pupil.y-pupil.a));y<Math.min(height,pupil.y+pupil.a+1);y++)for(let x=Math.max(0,Math.floor(pupil.x-pupil.a));x<Math.min(width,pupil.x+pupil.a+1);x++){
  const dx=x-pupil.x,dy=y-pupil.y;if(((pc*dx+ps*dy)/pupil.a)**2+((-ps*dx+pc*dy)/pupil.b)**2<=1)pupilPixels++;
 }
 let components=0;
 for(let start=0;start<visited.length;start++){
  if(visited[start]||mask&&!mask[start]||!isBright(start))continue;
  if(++components>64)return [];
  let read=0,write=1,sumX=0,sumY=0,xx=0,xy=0,yy=0,inside=0,overlap=0,clipped=false;
  queue[0]=start;visited[start]=1;
  while(read<write){
   const p=queue[read++],x=p%width,y=Math.floor(p/width);sumX+=x;sumY+=y;xx+=x*x;xy+=x*y;yy+=y*y;
   if(inIris(x,y))inside++;
   const dx=x-pupil.x,dy=y-pupil.y;if(((pc*dx+ps*dy)/pupil.a)**2+((-ps*dx+pc*dy)/pupil.b)**2<=1)overlap++;
   if(x===0||y===0||x===width-1||y===height-1)clipped=true;
   for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
    const nx=x+dx,ny=y+dy;if(nx<0||ny<0||nx>=width||ny>=height)continue;
    const q=ny*width+nx;if(mask&&!mask[q]){clipped=true;continue;}
    if(!visited[q]&&isBright(q)){visited[q]=1;queue[write++]=q;}
   }
  }
  if(clipped||inside/write<.9||write<Math.PI*pupil.a*pupil.b*.45)continue;
  const x=sumX/write,y=sumY/write,vx=xx/write-x*x,vy=yy/write-y*y,cov=xy/write-x*y,disc=Math.hypot(vx-vy,2*cov);
  const roundness=Math.sqrt(Math.max(0,(vx+vy-disc)/(vx+vy+disc)));
  if(roundness<.6)continue;
  out.push({x,y,area:write,roundness,overlapEstimate:overlap/Math.max(1,pupilPixels),source:'bright-component-moments'});
 }
 return out;
}
