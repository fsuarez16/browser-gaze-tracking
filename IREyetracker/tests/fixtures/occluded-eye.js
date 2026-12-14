import {polygonMask} from '../../eye-regions.js';
export function occludedEye({top=29,bottom=41,x=60,y=35,a=11,b=9,angle=0,noise=0,glint=true,glintY=34,pupil=true,iris=true,rectangle=false,scale=1}={}){
 const width=120*scale,height=70*scale,rgba=new Uint8ClampedArray(width*height*4),mask=polygonMask(width,height,[{x:10,y:top},{x:110,y:top},{x:110,y:bottom},{x:10,y:bottom}].map(p=>({x:p.x*scale,y:p.y*scale})));
 let random=17;const c=Math.cos(angle),s=Math.sin(angle);
 for(let py=0;py<height;py++)for(let px=0;px<width;px++){
  random=(random*1664525+1013904223)>>>0;const dx=px/scale-x,dy=py/scale-y;
  let value=iris&&((px/scale-x)/22)**2+((py/scale-y)/20)**2<1?50:145;
  if(pupil&&(rectangle?Math.abs(dx)<=a&&Math.abs(dy)<=b:((dx*c+dy*s)/a)**2+((-dx*s+dy*c)/b)**2<1))value=15;
  value+=Math.round((random/2**32*2-1)*noise);
  if(py/scale<top||py/scale>=bottom)value=90;
  if(glint&&Math.hypot(px/scale-63,py/scale-glintY)<=1.5)value=255;
  rgba.set([value,value,value,255],(py*width+px)*4);
 }
 return {rgba,width,height,mask};
}
