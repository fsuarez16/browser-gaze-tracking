#pragma once
#include <opencv2/core.hpp>
#include <cmath>
#include <algorithm>
#include <cstdint>
// A fitted conic is not sufficient: require a distributed, currently visible
// dark-to-light boundary in the untouched image, outside the exclusion mask.
inline bool observable(const cv::RotatedRect& e,const cv::Mat& raw,const cv::Mat& excluded,double darkThreshold,double minContrast=15,const cv::Mat& reflectionFootprint=cv::Mat()){
 if(!std::isfinite(darkThreshold)||darkThreshold<=0||darkThreshold>=255)return false;
 if(!std::isfinite(e.center.x)||!std::isfinite(e.center.y)||!std::isfinite(e.angle)||
    !std::isfinite(e.size.width)||!std::isfinite(e.size.height)||e.size.width<=0||e.size.height<=0)return false;
 bool bins[36]{},reflectionBins[36]{},tightBins[36]{};int quadrants[4]{};
 const double c=std::cos(e.angle*CV_PI/180),s=std::sin(e.angle*CV_PI/180),a=e.size.width/2,b=e.size.height/2;
 for(int i=0;i<72;i++){
  const double t=i*2*CV_PI/72,u=std::cos(t),v=std::sin(t);
  const double x=e.center.x+c*a*u-s*b*v,y=e.center.y+s*a*u+c*b*v;
  double nx=c*u/a-s*v/b,ny=s*u/a+c*v/b,n=std::hypot(nx,ny);nx/=n;ny/=n;
  double samples[2]{};bool valid=true;
  for(int k=0;k<3;k++){
   const double offset=k==0?0:k==1?-2:2;
   const int px=std::lround(x+offset*nx),py=std::lround(y+offset*ny);
   if(px<1||py<1||px>=raw.cols-1||py>=raw.rows-1){valid=false;break;}
   if(excluded.at<uint8_t>(py,px)){
    if(!reflectionFootprint.empty()&&reflectionFootprint.at<uint8_t>(py,px))reflectionBins[i/2]=true;
    valid=false;break;
   }
   if(k)samples[k-1]=raw.at<uint8_t>(py,px);
  }
  // Iris-to-sclera edges also have positive contrast. They are not pupil
  // evidence: the inside sample must belong to this frame's dark class.
  if(valid && samples[0]<=darkThreshold && samples[1]>darkThreshold && samples[1]-samples[0]>=minContrast){
   bins[i/2]=true;
   const int ix=std::lround(x-.75*nx),iy=std::lround(y-.75*ny),ox=std::lround(x+.75*nx),oy=std::lround(y+.75*ny);
   if(ix>=0&&iy>=0&&ox>=0&&oy>=0&&ix<raw.cols&&ox<raw.cols&&iy<raw.rows&&oy<raw.rows&&
      !excluded.at<uint8_t>(iy,ix)&&!excluded.at<uint8_t>(oy,ox)&&
      raw.at<uint8_t>(iy,ix)<=darkThreshold&&raw.at<uint8_t>(oy,ox)>darkThreshold)tightBins[i/2]=true;
  }
 }
 int count=0,gap=0,longest=0;
 for(int i=0;i<72;i++){if(bins[i%36])gap=0;else longest=std::max(longest,++gap);}
 for(int i=0;i<36;i++)if(bins[i]){++count;++quadrants[i/9];}
 // A large continuous gap leaves foreshortened centers poorly
 // constrained: reject instead of accepting a stable-looking biased conic.
 if(count>=20 && longest<=10 && *std::min_element(quadrants,quadrants+4)>=2)return true;
 // A compact reflection on the rim can hide one contiguous arc and straddle
 // the arbitrary quadrant origin. Require MORE real evidence for this path,
 // and explain every missing bin with the current reflection footprint.
 // Eyelid/crop exclusions or unexplained absent edges cannot enable it.
 if(reflectionFootprint.empty()||count<22||longest>14)return false;
 int tight=0;for(int i=0;i<36;i++)if(tightBins[i])++tight;
 // More missing arc demands tighter localization on the remaining real
 // boundary. A broad glare gradient must not certify a displaced conic.
 if(tight<count)return false;
 for(int i=0;i<36;i++)if(!bins[i]&&!reflectionBins[i])return false;
 // Test angular partitions independently of OpenCV's ellipse-axis convention.
 for(int phase=0;phase<9;phase++){
  int sectors[4]{};for(int i=0;i<36;i++)if(bins[i])++sectors[((i+phase)%36)/9];
  if(*std::min_element(sectors,sectors+4)>=2)return true;
 }
 return false;
}

