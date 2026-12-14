// Generate a portable copy; keep the downloaded MIT upstream source unchanged.
import {cpSync,readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const out=root+'build/swirski-src/';
mkdirSync(out,{recursive:true});
cpSync(root+'vendor/swirski-pupiltracker/lib',out,{recursive:true});
function edit(name,fn){writeFileSync(out+name,fn(readFileSync(out+name,'utf8')));}
edit('PupilTracker.cpp',s=>s.replace('#include <boost/foreach.hpp>','#include <cmath>\n#include <algorithm>')
 .replace('#include <opencv2/highgui/highgui.hpp>','')
 .replace('#include <tbb/tbb.h>','#include "serial-tbb.h"')
 .replaceAll('boost::math::isnormal','std::isnormal')
 .replace(/BOOST_FOREACH\(([^,]+),\s*([^\)]+)\)/g,'for ($1 : $2)'));
edit('pupiltracker/PupilTracker.h',s=>s.replace('#include <boost/lexical_cast.hpp>','#include <sstream>')
 .replace('m_log.push_back(std::make_pair(key, boost::lexical_cast<std::string>(val)));','std::ostringstream stream; stream << val; m_log.push_back(std::make_pair(key, stream.str()));'));
// Localization may use a filled image. Fitting must use original pixels only.
function replaceRequired(text,pattern,replacement){if(!pattern.test(text))throw Error('Upstream evidence patch no longer matches');return text.replace(pattern,replacement);}
edit('pupiltracker/PupilTracker.h',s=>replaceRequired(s,/tracker_log& log\r?\n    \);/,
 'tracker_log& log, const cv::Mat& evidence = cv::Mat(), const cv::Mat& excluded = cv::Mat()\n    );'));
edit('pupiltracker/PupilTracker.h',s=>replaceRequired(s,/    int Seed;/,
 '    int Seed;\n    cv::Mat OriginalEvidence, ExcludedEvidence, ReflectionFootprint;\n    cv::Point EvidenceOffset;\n    double EvidenceThreshold, EvidenceMinContrast;\n    bool EnhancedSegmentation;'));
edit('PupilTracker.cpp',s=>{
 s='#include "pupil-refinement.h"\n#include "segmentation-preprocess.h"\n'+s;
 s=replaceRequired(s,/pupiltracker::tracker_log& log\r?\n    \)/,
  'pupiltracker::tracker_log& log, const cv::Mat& evidence, const cv::Mat& excluded\n    )');
 s=replaceRequired(s,/cvx::getROI\(mEye, mPupil, roiPadded, cv::BORDER_REPLICATE\);/,
  'cvx::getROI(evidence.empty() ? mEye : evidence, mPupil, roiPadded, cv::BORDER_REPLICATE);');
 s=replaceRequired(s,/cv::morphologyEx\(mPupil, mPupilOpened, cv::MORPH_OPEN, morphologyDisk, cv::Point\(-1,-1\), 2\);/,
  'if (evidence.empty()) cv::morphologyEx(mPupil, mPupilOpened, cv::MORPH_OPEN, morphologyDisk, cv::Point(-1,-1), 2);\n        else if (params.EnhancedSegmentation) pupilCLAHE(mPupil,mPupilOpened);\n        else mPupilOpened = mPupil; // never reconstruct evidence');
 s=replaceRequired(s,/cv::Canny\(mPupilBlurred, mPupilEdges, params.CannyThreshold1, params.CannyThreshold2\);/,
 `cv::Canny(mPupilBlurred, mPupilEdges, params.CannyThreshold1, params.CannyThreshold2);
        // Exclude glint/halo and their complete filter footprint before edge
        // sampling, gradient rejection, RANSAC inliers or image-aware scoring.
        if (!excluded.empty()) for (int yy=0; yy<mPupilEdges.rows; ++yy)
            for (int xx=0; xx<mPupilEdges.cols; ++xx) {
                const int gx=roiPadded.x+xx, gy=roiPadded.y+yy;
                const int bx=gx-roiHaarPupil.x,by=gy-roiHaarPupil.y;
                const bool awayFromCleanBoundary=!cleanBoundaryBand.empty() &&
                    (bx<0||by<0||bx>=cleanBoundaryBand.cols||by>=cleanBoundaryBand.rows||!cleanBoundaryBand.at<uchar>(by,bx));
                if (awayFromCleanBoundary || gx<0 || gy<0 || gx>=excluded.cols || gy>=excluded.rows || excluded.at<uchar>(gy,gx)) {
                    mPupilEdges(yy,xx)=0; mPupilSobelX(yy,xx)=0; mPupilSobelY(yy,xx)=0;
                }
            }
 `);
 s=replaceRequired(s,/double ellipseGoodness = 0;/,`double ellipseGoodness = 0;
                        if (!params.OriginalEvidence.empty()) {
                            if (!pupilEdgeConsensus(ellipseInlierFit,edgePoints,.70)) continue;
                            cv::RotatedRect originalFit=ellipseInlierFit;
                            originalFit.center += cv::Point2f(params.EvidenceOffset);
                            if (!observable(originalFit, params.OriginalEvidence, params.ExcludedEvidence, params.EvidenceThreshold, params.EvidenceMinContrast, params.ReflectionFootprint)) continue;
                        }`);
 s=replaceRequired(s,/EllipseRansac ransac\(params, edgePoints,/,
  'TrackerParams evidenceParams=params; evidenceParams.EvidenceOffset=roiPupil.tl(); evidenceParams.EvidenceThreshold=threshold; evidenceParams.EvidenceMinContrast=requiredContrast;\n            EllipseRansac ransac(evidenceParams, edgePoints,');
 s=replaceRequired(s,/float threshold;/,'float threshold; double requiredContrast=15;');
 s=replaceRequired(s,/    cv::Mat_<uchar> mPupilThresh;/,`    if (params.EnhancedSegmentation) {
        const auto split=localPupilSplit(mHaarPupil,threshold);threshold=split.threshold;requiredContrast=split.minContrast;
    }
    out.requiredContrast=requiredContrast;
    cv::Mat_<uchar> mPupilThresh;`);
 s=replaceRequired(s,/cv::threshold\(mHaarPupil, mPupilThresh, threshold, 255, cv::THRESH_BINARY_INV\);/,
  'cv::threshold(mHaarPupil, mPupilThresh, threshold, 255, cv::THRESH_BINARY_INV);\n        if (params.EnhancedSegmentation) cleanPupilMask(mPupilThresh);');
 s=replaceRequired(s,/    cv::Rect bbPupilThresh;/,'    cv::Mat cleanBoundaryBand;\n    cv::Rect bbPupilThresh;');
 s=replaceRequired(s,/cv::Moments momentsPupilThresh = cv::moments\(maxContour\);/,`cv::Moments momentsPupilThresh = cv::moments(maxContour);
        if (params.EnhancedSegmentation) {
            cv::Mat selected=cv::Mat::zeros(mPupilThresh.size(),CV_8UC1);
            cv::drawContours(selected,std::vector<std::vector<cv::Point>>{maxContour},0,cv::Scalar(255),cv::FILLED);
            cv::morphologyEx(selected,cleanBoundaryBand,cv::MORPH_GRADIENT,cv::getStructuringElement(cv::MORPH_ELLIPSE,{7,7}));
        }`);
 s=replaceRequired(s,/cv::Canny\(mPupilBlurred, mPupilEdges, params.CannyThreshold1, params.CannyThreshold2\);/,
  'cv::Canny(mPupilBlurred, mPupilEdges, params.EnhancedSegmentation && requiredContrast<15 ? 8 : params.CannyThreshold1, params.EnhancedSegmentation && requiredContrast<15 ? 16 : params.CannyThreshold2);');
 s=replaceRequired(s,/out.ransacIterations = k;/,
  'if (!params.OriginalEvidence.empty()) k=std::min(k,768); // bounded browser work; unsupported frames remain invalid\n            out.ransacIterations = k;');
 s=replaceRequired(s,/    cv::RotatedRect elPupil;/,`
    if (!evidence.empty()) {
        edgePoints=refinePupilEdges(edgePoints,evidence,excluded,roiPupil.tl(),mPupilSobelX,mPupilSobelY,threshold,requiredContrast);
        cv::RotatedRect refined;
        if (fitRefinedPupil(edgePoints,roiPupil.tl(),mPupil.size(),evidence,excluded,threshold,params.Radius_Min,params.Radius_Max,refined,requiredContrast,params.ReflectionFootprint)) {
            out.inliers=edgePoints;
            for (const auto& p:edgePoints) out.edgePoints.push_back(EdgePoint(p,1));
            refined.center+=cv::Point2f(roiPupil.tl());
            out.elPupil=refined;out.pPupil=refined.center;
            return true;
        }
    }
    cv::RotatedRect elPupil;`);
 return s;
});
edit('pupiltracker/PupilTracker.h',s=>replaceRequired(s,/    double threshold;/,'    double threshold;\n    double requiredContrast=15;'));
edit('pupiltracker/cvx.h',s=>s.replaceAll('CV_AA','cv::LINE_AA'));
edit('pupiltracker/timer.h',s=>s.replace('boost::high_resolution_timer','pupiltracker_web::clock_timer'));
writeFileSync(out+'pupiltracker/high_resolution_timer.hpp',`#pragma once
#include <chrono>
namespace pupiltracker_web {
class clock_timer {
 using clock = std::chrono::steady_clock;
 clock::time_point start = clock::now();
 public: void restart() { start = clock::now(); }
 double elapsed() const { return std::chrono::duration<double>(clock::now()-start).count(); }
};
}
`);
writeFileSync(out+'serial-tbb.h',`// Browser port: serial equivalents of the three TBB operations used upstream.
#pragma once
#include <vector>
namespace tbb {
struct split {};
template<class T> class blocked_range {
 T first, last;
 public: blocked_range(T a,T b,size_t=1):first(a),last(b){}
 T begin() const{return first;} T end() const{return last;}
};
template<class T> using concurrent_vector = std::vector<T>;
template<class T,class F> void parallel_for(T a,T b,F f){for(T i=a;i<b;++i)f(i);}
template<class R,class V,class F,class Join> V parallel_reduce(R r,V value,F f,Join){return f(r,value);}
template<class R,class Body> void parallel_reduce(R r,Body& body){body(r);}
}
`);
console.log('Prepared portable upstream sources in build/swirski-src');
