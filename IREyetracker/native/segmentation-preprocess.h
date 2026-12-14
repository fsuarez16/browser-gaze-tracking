#pragma once
#include <opencv2/imgproc.hpp>
#include <opencv2/photo.hpp>
#include <algorithm>
#include <cmath>

// Only localization pixels are repaired. Original camera pixels continue to
// supply boundary evidence and P1; the caller's exclusion mask covers holes.
inline int inpaintPupilGlare(const cv::Mat& raw,const cv::Mat& glare,cv::Mat& restored,cv::Mat* dilated=nullptr){
 cv::Mat holes;
 cv::dilate(glare,holes,cv::getStructuringElement(cv::MORPH_ELLIPSE,{3,3}));
 if(dilated)*dilated=holes;
 const int count=cv::countNonZero(holes);
 if(!count){restored=raw.clone();return 0;}
 if(count==raw.rows*raw.cols){restored=raw.clone();return -1;}
 cv::inpaint(raw,holes,restored,3,cv::INPAINT_TELEA);
 return count;
}

inline void cleanPupilMask(cv::Mat& mask){
 cv::morphologyEx(mask,mask,cv::MORPH_OPEN,cv::getStructuringElement(cv::MORPH_RECT,{3,1}));
 cv::morphologyEx(mask,mask,cv::MORPH_OPEN,cv::getStructuringElement(cv::MORPH_RECT,{1,3}));
}

struct DarkPupilSplit {double threshold,minContrast;};
inline DarkPupilSplit localPupilSplit(const cv::Mat& image,double outerThreshold){
 int hist[256]{};for(int y=0;y<image.rows;y++)for(int x=0;x<image.cols;x++)hist[image.at<uint8_t>(y,x)]++;
 const int limit=std::clamp(int(outerThreshold),1,254),minimum=std::max(20,int(image.total()*.04));
 double total=0,sum=0,squares=0;
 for(int i=0;i<limit;i++){total+=hist[i];sum+=hist[i]*i;squares+=hist[i]*i*i;}
 double lowN=0,lowSum=0,lowSquares=0,best=-1,cut=outerThreshold;
 for(int i=0;i<limit-1;i++){
  lowN+=hist[i];lowSum+=hist[i]*i;lowSquares+=hist[i]*i*i;
  const double highN=total-lowN;if(lowN<minimum||highN<minimum)continue;
  const double lo=lowSum/lowN,hi=(sum-lowSum)/highN,gap=hi-lo;
  const double sdLo=std::sqrt(std::max(0.,lowSquares/lowN-lo*lo));
  const double sdHi=std::sqrt(std::max(0.,(squares-lowSquares)/highN-hi*hi));
  const double score=lowN*highN*gap*gap;
  if(gap>=6&&sdLo<gap*.4&&sdHi<gap*.4&&score>best){best=score;cut=(lo+hi)/2;}
 }
 // The adjacent light class, not distant bright sclera, determines whether
 // this is a genuinely low-contrast pupil/iris edge.
 int lowerCount=0,upperCount=0;for(int i=0;i<256;i++)(i<=cut?lowerCount:upperCount)+=hist[i];
 int n=0,low=0,high=255;
 for(int i=0;i<=int(cut);i++){n+=hist[i];if(n>=lowerCount*.5){low=i;break;}}
 n=0;for(int i=int(cut)+1;i<256;i++){n+=hist[i];if(n>=upperCount*.05){high=i;break;}}
 return {cut,std::clamp((high-low)*.35,5.,15.)};
}

inline void pupilCLAHE(const cv::Mat& raw,cv::Mat& enhanced){
 auto clahe=cv::createCLAHE(2.0,{std::clamp(raw.cols/16,2,4),std::clamp(raw.rows/16,2,4)});
 clahe->apply(raw,enhanced);
}
