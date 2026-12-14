#include <pupiltracker/PupilTracker.h>
#include <opencv2/core.hpp>
#include <cmath>
#include <algorithm>
#include <cstdint>

#include "evidence-support.h"
#include "segmentation-preprocess.h"

static int diagnostic[10]{};
extern "C" int swirski_abi_version(){return 4;}
extern "C" int swirski_diagnostic(int field){return field>=0&&field<10?diagnostic[field]:-1;}
extern "C" int swirski_inpaint(const uint8_t* raw,int width,int height,const uint8_t* glare,uint8_t* destination){
 if(!raw||!glare||!destination||width<24||height<24||width>640||height>480)return -1;
 try{
  cv::Mat restored;const int count=inpaintPupilGlare(cv::Mat(height,width,CV_8UC1,const_cast<uint8_t*>(raw)),cv::Mat(height,width,CV_8UC1,const_cast<uint8_t*>(glare)),restored);
  restored.copyTo(cv::Mat(height,width,CV_8UC1,destination));return count;
 }catch(const std::exception&){return -2;}
}

// Input is a single-channel eye crop. Output: center, semiaxes, radians,
// inlier fraction, selected intensity threshold. Negative status is failure.
extern "C" int swirski_detect(const uint8_t* pixels,int width,int height,
 int radiusMin,int radiusMax,double* result,const uint8_t* evidence,const uint8_t* excluded,const uint8_t* glare) {
 std::fill(diagnostic,diagnostic+10,0);
 if(!pixels || !result || width<24 || height<24 || width>640 || height>480 ||
    radiusMin<2 || radiusMax<=radiusMin || radiusMax>std::min(width,height)/2) return -1;
 std::fill(result,result+7,0.0);
 try {
  pupiltracker::TrackerParams params{};
  params.Radius_Min=radiusMin; params.Radius_Max=radiusMax;
  params.CannyBlur=1; params.CannyThreshold1=20; params.CannyThreshold2=40;
  params.StarburstPoints=0; params.PercentageInliers=30;
  params.InlierIterations=2; params.ImageAwareSupport=true;
  params.EarlyTerminationPercentage=95; params.EarlyRejection=true; params.Seed=1;
  pupiltracker::findPupilEllipse_out out;
  out.ransacIterations=0;
  pupiltracker::tracker_log log;
  cv::Mat image(height,width,CV_8UC1,const_cast<uint8_t*>(pixels));
  const cv::Mat original=evidence?cv::Mat(height,width,CV_8UC1,const_cast<uint8_t*>(evidence)):cv::Mat();
  const cv::Mat exclusion=excluded?cv::Mat(height,width,CV_8UC1,const_cast<uint8_t*>(excluded)):cv::Mat();
  if(bool(evidence)!=bool(excluded))return -1;
  params.OriginalEvidence=original;params.ExcludedEvidence=exclusion;
  if(glare)cv::dilate(cv::Mat(height,width,CV_8UC1,const_cast<uint8_t*>(glare)),params.ReflectionFootprint,cv::getStructuringElement(cv::MORPH_RECT,{9,9}));
  if(excluded)diagnostic[2]=std::lround(1000.0*cv::countNonZero(exclusion)/(width*height));
  cv::Mat localization=image;
  if(glare&&evidence){
   cv::Mat filled,holes;diagnostic[6]=inpaintPupilGlare(original,cv::Mat(height,width,CV_8UC1,const_cast<uint8_t*>(glare)),filled,&holes);
   localization=image.clone();if(diagnostic[6]>=0)filled.copyTo(localization,holes);
   params.EnhancedSegmentation=true;
  }
  bool found=pupiltracker::findPupilEllipse(params,localization,out,log,original,exclusion);
  diagnostic[7]=params.EnhancedSegmentation?1:0;
  if(!found&&params.EnhancedSegmentation){
   // Contrast enhancement can be counterproductive for an already clean
   // image. A bounded original-gradient pass retains the same evidence gate.
   params.EnhancedSegmentation=false;diagnostic[8]=1;
   out=pupiltracker::findPupilEllipse_out();out.ransacIterations=0;
   found=pupiltracker::findPupilEllipse(params,image,out,log,original,exclusion);
  }
  diagnostic[9]=std::lround(out.requiredContrast);
  diagnostic[1]=out.mPupilEdges.empty()?0:cv::countNonZero(out.mPupilEdges);
  diagnostic[3]=std::isfinite(out.threshold)?std::lround(out.threshold):-1;
  diagnostic[4]=out.edgePoints.size();
  diagnostic[5]=found?(out.ransacIterations==0?1:2):0;
  diagnostic[0]=out.threshold<0?1:out.mPupilEdges.empty()?2:diagnostic[1]<12?3:diagnostic[4]<12?4:5;
  if(!found)return 0;
  const auto& e=out.elPupil;
  if(!std::isfinite(e.center.x)||!std::isfinite(e.center.y)||
     !std::isfinite(e.size.width)||!std::isfinite(e.size.height)||!std::isfinite(e.angle)||
     e.center.x<0||e.center.x>=width||e.center.y<0||e.center.y>=height||
     e.size.width<=0||e.size.height<=0||e.size.width>width||e.size.height>height)return 0;
  if(evidence&&!observable(e,original,exclusion,out.threshold,out.requiredContrast,params.ReflectionFootprint))return -4;
  diagnostic[0]=0;
  result[0]=e.center.x; result[1]=e.center.y;
  result[2]=e.size.width/2; result[3]=e.size.height/2;
  result[4]=e.angle*CV_PI/180;
  result[5]=out.edgePoints.empty()?0:double(out.inliers.size())/out.edgePoints.size();
  result[6]=out.threshold;
  return 1;
 } catch(const cv::Exception&) {return -2;}
   catch(const std::exception&) {return -3;}
}
