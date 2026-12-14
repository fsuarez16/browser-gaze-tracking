#pragma once
#include "evidence-support.h"
#include <opencv2/imgproc.hpp>
#include <vector>
#include <limits>

// Bilinear samples never cross into unavailable pixels. No interpolated
// localization values enter this calculation.
inline bool samplePupilEvidence(const cv::Mat& raw,const cv::Mat& excluded,double x,double y,double& value){
 const int ix=std::floor(x),iy=std::floor(y);
 if(ix<0||iy<0||ix+1>=raw.cols||iy+1>=raw.rows)return false;
 for(int dy=0;dy<2;dy++)for(int dx=0;dx<2;dx++)if(excluded.at<uint8_t>(iy+dy,ix+dx))return false;
 const double fx=x-ix,fy=y-iy;
 value=(1-fy)*((1-fx)*raw.at<uint8_t>(iy,ix)+fx*raw.at<uint8_t>(iy,ix+1))+
       fy*((1-fx)*raw.at<uint8_t>(iy+1,ix)+fx*raw.at<uint8_t>(iy+1,ix+1));
 return true;
}

inline std::vector<cv::Point2f> refinePupilEdges(const std::vector<cv::Point2f>& points,
 const cv::Mat& raw,const cv::Mat& excluded,const cv::Point& offset,
 const cv::Mat_<float>& gx,const cv::Mat_<float>& gy,double threshold,double minContrast=15){
 std::vector<cv::Point2f> refined;refined.reserve(points.size());
 for(const auto& p:points){
  const int ix=std::floor(p.x),iy=std::floor(p.y);
  if(ix<0||iy<0||ix>=gx.cols||iy>=gx.rows)continue;
  double nx=gx(iy,ix),ny=gy(iy,ix),length=std::hypot(nx,ny);
  if(length<1)continue;nx/=length;ny/=length;
  const double x=ix+offset.x,y=iy+offset.y;double inside,outside;
  if(!samplePupilEvidence(raw,excluded,x-2*nx,y-2*ny,inside)||
     !samplePupilEvidence(raw,excluded,x+2*nx,y+2*ny,outside)||
     inside>threshold||outside<=threshold||outside-inside<minContrast)continue;
  const double level=(inside+outside)/2;
  double best=std::numeric_limits<double>::infinity(),bestDistance=3,previous;
  if(!samplePupilEvidence(raw,excluded,x-2*nx,y-2*ny,previous))continue;
  bool complete=true;
  for(int step=1;step<=16;step++){
   const double t=-2+step*.25;double current;
   if(!samplePupilEvidence(raw,excluded,x+t*nx,y+t*ny,current)){complete=false;break;}
   if(previous<=level&&current>level){
    const double crossing=t-.25+.25*(level-previous)/(current-previous);
    if(std::abs(crossing)<bestDistance){bestDistance=std::abs(crossing);best=crossing;}
   }
   previous=current;
  }
  if(complete&&std::isfinite(best)){
   const cv::Point2f point(x+best*nx-offset.x,y+best*ny-offset.y);
   // RANSAC later indexes the ROI's gradient matrices using these points.
   if(point.x>=0&&point.y>=0&&point.x<gx.cols-1&&point.y<gx.rows-1)refined.push_back(point);
  }
 }
 return refined;
}

inline bool pupilEdgeConsensus(const cv::RotatedRect& ellipse,const std::vector<cv::Point2f>& points,double fraction){
 const double a=ellipse.size.width/2,b=ellipse.size.height/2;
 if(points.size()<16||!std::isfinite(a)||!std::isfinite(b)||a<=0||b<=0||
    !std::isfinite(ellipse.angle)||!std::isfinite(ellipse.center.x)||!std::isfinite(ellipse.center.y))return false;
 const double c=std::cos(ellipse.angle*CV_PI/180),s=std::sin(ellipse.angle*CV_PI/180);
 int near=0;
 for(const auto& p:points){const double x=p.x-ellipse.center.x,y=p.y-ellipse.center.y,
  u=(c*x+s*y)/a,v=(-s*x+c*y)/b;
  if(std::abs(std::hypot(u,v)-1)*std::min(a,b)<=1.25)near++;
 }
 return near>=fraction*points.size();
}

// A direct fit to the refined boundary avoids losing a well-observed pupil
// because random samples landed on iris edges. Outlier-rich sets still use
// RANSAC, with exactly the same original-evidence acceptance gate.
inline bool fitRefinedPupil(const std::vector<cv::Point2f>& points,const cv::Point& offset,
 const cv::Size& roi,const cv::Mat& raw,const cv::Mat& excluded,double threshold,
 int radiusMin,int radiusMax,cv::RotatedRect& ellipse,double minContrast=15,const cv::Mat& reflectionFootprint=cv::Mat()){
 if(points.size()<16)return false;
 ellipse=cv::fitEllipse(points);
 const double a=ellipse.size.width/2,b=ellipse.size.height/2;
 if(!std::isfinite(a)||!std::isfinite(b)||!std::isfinite(ellipse.angle)||
    !std::isfinite(ellipse.center.x)||!std::isfinite(ellipse.center.y))return false;
 if(a<=0||b<=0||std::max(a,b)>radiusMax||std::max(a,b)<radiusMin||
    std::max(a,b)>4*std::min(a,b)||ellipse.center.x<0||ellipse.center.y<0||
    ellipse.center.x>=roi.width||ellipse.center.y>=roi.height)return false;
 if(!pupilEdgeConsensus(ellipse,points,.85))return false;
 auto original=ellipse;original.center+=cv::Point2f(offset);
 return observable(original,raw,excluded,threshold,minContrast,reflectionFootprint);
}
