function validRoi(r){return r&&['x','y','w','h'].every(k=>Number.isFinite(r[k]))&&r.x>=0&&r.y>=0&&r.w>0&&r.h>0&&r.x+r.w<=1.000001&&r.y+r.h<=1.000001}
function projectTrack(track,width,height,roi){
 if(!track||![track.x,track.y,track.area,width,height].every(Number.isFinite)||width<=0||height<=0)return null;
 if(track.roi){
  if(!validRoi(track.roi)||!validRoi(roi))return null;
  return {x:(track.roi.x+track.x*track.roi.w-roi.x)/roi.w*width,y:(track.roi.y+track.y*track.roi.h-roi.y)/roi.h*height,area:track.area*track.roi.w*track.roi.h/(roi.w*roi.h)*width*height};
 }
 return {x:track.x*width,y:track.y*height,area:track.area*width*height};
}
export function glintReference(track,width,height,time,{identity=null,locked=false,roi=null}={}){
 const fresh=track?.confirmed&&time>=track.at&&time-track.at<=(track.source==='user'?2000:250);
 const reference=fresh?track:locked&&identity?.confirmed&&time>=identity.at?identity:null;
 if(!reference)return null;
 const projected=projectTrack(reference,width,height,roi);
 return projected?{...projected,maxDistance:Math.max(2.5,Math.min(8,width*.06))}:null;
}
export function observeGlint(track,glint,width,height,time,{roi=null}={}){
 if(track&&time===track.at)return track;
 if(!glint)return track&&time>=track.at&&time-track.at<=(track.source==='user'?2000:250)?{...track,streak:0}:null;
 const previous=track&&time>=track.at&&time-track.at<=(track.source==='user'?2000:250)?track:null;
 const projected=projectTrack(previous,width,height,roi);
 const areaRatio=projected?glint.area/projected.area:0;
 const stable=projected&&areaRatio>=.35&&areaRatio<=2.8&&Math.hypot(glint.x-projected.x,glint.y-projected.y)<=Math.max(2.5,Math.min(8,width*.06));
 const streak=stable?previous.streak+1:1;
 return {x:glint.x/width,y:glint.y/height,area:glint.area/(width*height),at:time,streak,confirmed:!!(stable&&previous.confirmed)||streak>=3,source:previous?.source||'auto',...(validRoi(roi)?{roi:{...roi}}:{})};
}
