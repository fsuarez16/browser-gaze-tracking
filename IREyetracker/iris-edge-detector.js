// Independent adaptation of visible-arc search ideas in Yu et al. (2015),
// https://doi.org/10.16910/jemr.8.3.5 . Predicted positions guide search only.
import {conicEllipse,median} from './pupil-detector.js';
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
export function refineIrisEdges(rgba,width,height,{hint,mask=null,reflections=[],bright=225}={}){
 if(!Number.isInteger(width)||!Number.isInteger(height)||width<40||height<20||width*height>300000||rgba?.length!==width*height*4||mask&&mask.length!==width*height||
    !hint||![hint.x,hint.y,hint.a,hint.b,hint.angle].every(Number.isFinite)||hint.b<3||hint.a<hint.b||hint.a/hint.b>4||hint.x<0||hint.x>=width||hint.y<0||hint.y>=height)return null;
 const gray=new Uint8Array(width*height);
 for(let i=0;i<gray.length;i++)gray[i]=Math.round(.299*rgba[i*4]+.587*rgba[i*4+1]+.114*rgba[i*4+2]);
 const highlights=reflections.filter(g=>[g.x,g.y,g.area].every(Number.isFinite)&&g.area>0).map(g=>({...g,r:Math.sqrt(g.area/Math.PI)+4}));
 function sample(x,y){
  const ix=Math.floor(x),iy=Math.floor(y);
  if(ix<1||iy<1||ix+1>=width-1||iy+1>=height-1||highlights.some(g=>Math.hypot(x-g.x,y-g.y)<=g.r))return null;
  for(let dy=0;dy<2;dy++)for(let dx=0;dx<2;dx++)if(mask&&!mask[(iy+dy)*width+ix+dx])return null;
  const fx=x-ix,fy=y-iy,p=iy*width+ix;
  return (1-fy)*((1-fx)*gray[p]+fx*gray[p+1])+fy*((1-fx)*gray[p+width]+fx*gray[p+width+1]);
 }
 const c=Math.cos(hint.angle),s=Math.sin(hint.angle),range=Math.min(14,Math.max(4,hint.b*.35)),points=[];
 for(let i=0;i<72;i++){
  const theta=i*Math.PI/36,u=Math.cos(theta),v=Math.sin(theta),x=hint.x+c*hint.a*u-s*hint.b*v,y=hint.y+s*hint.a*u+c*hint.b*v;
  let nx=c*u/hint.a-s*v/hint.b,ny=s*u/hint.a+c*v/hint.b;const n=Math.hypot(nx,ny);nx/=n;ny/=n;
  let best=null;
  for(let offset=-range;offset<=range;offset+=.5){
   const px=x+offset*nx,py=y+offset*ny,inside=sample(px-1.5*nx,py-1.5*ny),outside=sample(px+1.5*nx,py+1.5*ny);
   if(inside===null||outside===null||inside>=bright||outside-inside<12)continue;
   const score=outside-inside-.25*Math.abs(offset);
   if(!best||score>best.score)best={x:px,y:py,nx,ny,inside,outside,offset,score,bin:i};
  }
  if(!best)continue;
  // Locate the measured grayscale transition at subpixel precision. No
  // point is returned when the search crosses a mask, highlight or eyelid.
  const level=(best.inside+best.outside)/2;let before=sample(best.x-1.5*nx,best.y-1.5*ny),crossing=null;
  for(let step=1;step<=12;step++){
   const t=-1.5+step*.25,after=sample(best.x+t*nx,best.y+t*ny);
   if(after===null){crossing=null;break;}
   if(crossing===null&&before<=level&&after>level)crossing=t-.25+.25*(level-before)/(after-before);
   before=after;
  }
  if(crossing!==null)points.push({...best,x:best.x+crossing*nx,y:best.y+crossing*ny});
 }
 // Reject abrupt arc excursions rather than extending a lash into the iris.
 const clean=points.filter(p=>{const near=points.filter(q=>Math.min((p.bin-q.bin+72)%72,(q.bin-p.bin+72)%72)<=2);return near.length<3||Math.abs(p.offset-median(near.map(q=>q.offset)))<=Math.max(3,hint.b*.15);});
 if(clean.length<18)return null;
 const error=(p,e)=>{const dx=p.x-e.x,dy=p.y-e.y,ec=Math.cos(e.angle),es=Math.sin(e.angle);return Math.abs(Math.hypot((dx*ec+dy*es)/e.a,(-dx*es+dy*ec)/e.b)-1)*e.b;};
 let best=null,random=179;
 function consider(e){
  if(!e||![e.x,e.y,e.a,e.b,e.angle].every(Number.isFinite)||e.a<hint.a*.7||e.a>hint.a*1.35||e.b<hint.b*.65||e.b>hint.b*1.4||e.a/e.b>4||distance(e,hint)>hint.a*.35)return;
  const inliers=clean.filter(p=>error(p,e)<1),fraction=inliers.length/clean.length;
  if(inliers.length<18||fraction<.75)return;
  const residual=Math.sqrt(inliers.reduce((sum,p)=>sum+error(p,e)**2,0)/inliers.length),score=inliers.length-residual*10;
  if(!best||score>best.score)best={...e,inliers,residual,score};
 }
 consider(conicEllipse(clean));
 for(let k=0;k<32;k++){const selected=new Set();while(selected.size<6){random=(Math.imul(random,1664525)+1013904223)>>>0;selected.add(random%clean.length);}consider(conicEllipse([...selected].map(i=>clean[i])));}
 if(!best)return null;
 consider(conicEllipse(best.inliers));
 if(best.residual>.6)return null;
 // Two separated measured arcs must constrain both center coordinates.
 // A mesh hint or synthetic continuation cannot certify a one-sided fit.
 const ec=Math.cos(best.angle),es=Math.sin(best.angle),uv=best.inliers.map(p=>{const dx=p.x-best.x,dy=p.y-best.y;return {u:(dx*ec+dy*es)/best.a,v:(-dx*es+dy*ec)/best.b};});
 if(Math.min(...uv.map(p=>p.u))>-.45||Math.max(...uv.map(p=>p.u))<.45||Math.min(...uv.map(p=>p.v))>-.25||Math.max(...uv.map(p=>p.v))<.25)return null;
 const bins=new Set(uv.map(p=>Math.floor((Math.atan2(p.v,p.u)+Math.PI)*12/(2*Math.PI))%12));
 if(bins.size<6)return null;
 const {inliers,score,...ellipse}=best;
 return {...ellipse,partial:inliers.length<66,support:inliers.length/72,measuredPoints:inliers.length,predictedEvidencePoints:0,source:'pixel-iris-active-edge'};
}
