// MediaPipe anatomical eye contours. Iris landmarks guide pupil search in
// PCCR mode and provide the center in explicitly selected experimental iris
// mode. P1 always requires a current pixel measurement.
export const EYES = {
 right:{contour:[33,7,163,144,145,153,154,155,133,173,157,158,159,160,161,246],corners:[33,133],lids:[159,145],iris:468},
 left:{contour:[263,249,390,373,374,380,381,382,362,398,384,385,386,387,388,466],corners:[362,263],lids:[386,374],iris:473}
};
export const EYE_CONNECTIONS=Object.values(EYES).flatMap(config=>[
 ...config.contour.map((start,i)=>({start,end:config.contour[(i+1)%config.contour.length]})),
 ...Array.from({length:4},(_,i)=>({start:config.iris+1+i,end:config.iris+1+(i+1)%4}))
]);
export const EYE_LANDMARK_IDS=[...new Set(Object.values(EYES).flatMap(config=>[...config.contour,...Array.from({length:5},(_,i)=>config.iris+i)]))];
export function retainEyeLandmarks(landmarks){
 if(!landmarks)return null;return Object.fromEntries(EYE_LANDMARK_IDS.filter(id=>landmarks[id]).map(id=>[id,{...landmarks[id]}]));
}
export function irisOutline(landmarks,centerId,width,height,origin,eyeWidth){
 const center=landmarks[centerId],ring=Array.from({length:4},(_,i)=>landmarks[centerId+1+i]);
 if(!center||ring.some(p=>!p||![p.x,p.y].every(Number.isFinite)))return null;
 let xx=0,xy=0,yy=0;
 for(const p of ring){const dx=(p.x-center.x)*width,dy=(p.y-center.y)*height;xx+=dx*dx/4;xy+=dx*dy/4;yy+=dy*dy/4}
 const root=Math.hypot(xx-yy,2*xy),a=Math.sqrt(Math.max(0,xx+yy+root)),b=Math.sqrt(Math.max(0,xx+yy-root));
 if(b<2||a>eyeWidth*.45||a/b>5)return null;
 return {x:center.x*width-origin.x,y:center.y*height-origin.y,a,b,angle:.5*Math.atan2(2*xy,xx-yy)};
}
export function eyeRegion(landmarks,side,width,height){
 const config=EYES[side];if(!config||!landmarks||width<=0||height<=0)return null;
 const ids=[...config.contour,...config.lids,...config.corners,config.iris];
 if(ids.some(i=>!landmarks[i]||![landmarks[i].x,landmarks[i].y].every(Number.isFinite)))return null;
 const pixel=i=>({x:landmarks[i].x*width,y:landmarks[i].y*height});
 const [a,b]=config.corners.map(pixel),eyeWidth=Math.hypot(b.x-a.x,b.y-a.y);
 if(eyeWidth<32)return null;
 const [top,bottom]=config.lids.map(pixel),aperture=Math.hypot(top.x-bottom.x,top.y-bottom.y)/eyeWidth;
 // Naturally lowered lids are not a blink. Pixel/arc evidence in detectEye
 // determines whether the visible pupil is measurable in a narrow opening.
 if(aperture<.045||aperture*eyeWidth<3)return null;
 const contour=config.contour.map(pixel),xs=contour.map(p=>p.x),ys=contour.map(p=>p.y);
 // Width-derived vertical padding keeps ROI scale independent of lid opening.
 const cx=(a.x+b.x)/2,cy=(a.y+b.y)/2,pad=eyeWidth*.12;
 const x=Math.max(0,Math.floor(Math.min(...xs)-pad)),y=Math.max(0,Math.floor(Math.min(cy-eyeWidth*.38,...ys)-pad*.15));
 const right=Math.min(width,Math.ceil(Math.max(...xs)+pad)),bottomY=Math.min(height,Math.ceil(Math.max(cy+eyeWidth*.38,...ys)+pad*.15));
 if(right-x<40||bottomY-y<20)return null;
 const iris=pixel(config.iris);
 return {side,x:x/width,y:y/height,w:(right-x)/width,h:(bottomY-y)/height,eyeWidth,headPose:{x:cx/width,y:cy/height,span:eyeWidth/width},
  contour:contour.map(p=>({x:p.x-x,y:p.y-y})),seed:{x:iris.x-x,y:iris.y-y},irisGuide:irisOutline(landmarks,config.iris,width,height,{x,y},eyeWidth),aperture};
}
export function polygonMask(width,height,polygon){
 if(!polygon?.length)return null;
 const mask=new Uint8Array(width*height);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  let inside=false;
  for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){
   const a=polygon[i],b=polygon[j];if((a.y>y+.5)!==(b.y>y+.5)&&(x+.5)<(b.x-a.x)*(y+.5-a.y)/(b.y-a.y)+a.x)inside=!inside;
  }
  if(inside)mask[y*width+x]=1;
 }
 return mask;
}
