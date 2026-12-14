// All coordinates returned to the app are in original eye-crop pixels.
import {reflectionMask,dilateEvidenceMask,interpolateForLocalization} from './glint-exclusion.js';
export function prepareSwirskiInput(rgba,width,height,{mask=null,minRadius=3,maxRadius=45,reflections=[],bright=225}={}){
 if(!Number.isInteger(width)||!Number.isInteger(height)||width<24||height<24||width*height>300000||rgba.length!==width*height*4||mask&&mask.length!==width*height)throw Error('Unsupported Świrski eye crop');
 if(!Number.isFinite(minRadius)||!Number.isFinite(maxRadius)||minRadius<2||maxRadius<=minRadius||maxRadius>200)throw Error('Invalid pupil radius range');
 if(!Number.isFinite(bright)||bright<0||bright>255)throw Error('Invalid reflection threshold');
 const scale=Math.min(1,320/width,240/height),w=Math.floor(width*scale),h=Math.floor(height*scale);
 if(w<24||h<24)throw Error('Eye crop is too narrow for Świrski');
 const sx=width/w,sy=height/h,evidence=new Uint8Array(w*h),eyeExcluded=new Uint8Array(w*h),glare=new Uint8Array(w*h);
 const raw=new Uint8Array(width*height);
 for(let p=0;p<raw.length;p++)raw[p]=Math.round(.299*rgba[p*4]+.587*rgba[p*4+1]+.114*rgba[p*4+2]);
 const sourceGlare=reflectionMask(raw,width,height,reflections,maxRadius,mask,bright);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const p=Math.min(height-1,Math.floor((y+.5)*sy))*width+Math.min(width-1,Math.floor((x+.5)*sx));
  evidence[y*w+x]=raw[p];
  // Max-pool masks: a glint between nearest-neighbor samples must not vanish.
  for(let yy=Math.floor(y*sy);yy<Math.min(height,Math.ceil((y+1)*sy));yy++)for(let xx=Math.floor(x*sx);xx<Math.min(width,Math.ceil((x+1)*sx));xx++){
   const q=yy*width+xx;if(sourceGlare[q])glare[y*w+x]=1;if(mask&&!mask[q])eyeExcluded[y*w+x]=1;
  }
 }
 const min=Math.max(2,Math.round(minRadius/Math.max(sx,sy))),max=Math.min(Math.floor(Math.min(w,h)/2),Math.round(maxRadius/Math.max(sx,sy)));
 if(max<=min)throw Error('Pupil radius range does not fit the eye crop');
 // Use the actual raster scales, including rounding, for center and ellipse.
 const unavailable=Uint8Array.from(glare,(v,p)=>v||eyeExcluded[p]?1:0);
 // OpenCV 4.12 uses a 7x7 kernel (radius 3) for uint8 sigma=1;
 // Sobel/Canny adds radius 1. Do not discard an extra ring of real edges.
 // The native evidence path deliberately skips morphological reconstruction.
 const excluded=dilateEvidenceMask(unavailable,w,h,4);
 const gray=interpolateForLocalization(evidence,glare,eyeExcluded,w,h);
 return {gray,evidence,excluded,glare,width:w,height:h,sx,sy,minRadius:min,maxRadius:max};
}

export function decodeSwirskiEllipse(values,input){
 if(values.length<7||!Array.from(values).every(Number.isFinite))throw Error('Invalid Świrski result');
 const [x,y,a,b,angle,support,threshold]=values,{sx,sy}=input;
 if(x<0||y<0||x>=input.width||y>=input.height||a<=0||b<=0||a>input.width/2||b>input.height/2)throw Error('Invalid Świrski ellipse');
 // Transform the ellipse covariance for small nonuniform raster rounding.
 const c=Math.cos(angle),s=Math.sin(angle),xx=sx*sx*(a*a*c*c+b*b*s*s),yy=sy*sy*(a*a*s*s+b*b*c*c),xy=sx*sy*(a*a-b*b)*c*s;
 const disc=Math.hypot(xx-yy,2*xy),major=Math.sqrt((xx+yy+disc)/2),minor=Math.sqrt(Math.max(0,(xx+yy-disc)/2));
 let available=0;
 for(let i=0;i<72;i++){
  const t=i*Math.PI*2/72,px=Math.round(x+a*c*Math.cos(t)-b*s*Math.sin(t)),py=Math.round(y+a*s*Math.cos(t)+b*c*Math.sin(t));
  if(px>=0&&py>=0&&px<input.width&&py<input.height&&(!input.excluded||!input.excluded[py*input.width+px]))available++;
 }
 const visibleFraction=available/72;
 // At integral decimation every sample is at the same offset within its
 // source block. For 2:1 these are pixels 1,3,5,... in the full-size crop.
 const sourceCoordinate=(v,scale)=>Number.isInteger(scale)?v*scale+Math.floor(scale/2):(v+.5)*scale-.5;
 return {x:sourceCoordinate(x,sx),y:sourceCoordinate(y,sy),a:major,b:minor,angle:.5*Math.atan2(2*xy,xx-yy),partial:available<72,visibleFraction,residual:null,score:Math.max(0,Math.min(1,support)),threshold,source:'swirski-wasm'};
}
