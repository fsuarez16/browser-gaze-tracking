import {findCornealReflections,selectGlintCandidate} from './pupil-detector.js';
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,Math.round(v)));
function split(histogram,limit){
 let count=0,sum=0;for(let i=0;i<=limit;i++){count+=histogram[i];sum+=i*histogram[i]}
 let lowerCount=0,lowerSum=0,best=null;
 for(let i=0;i<limit;i++){
  lowerCount+=histogram[i];lowerSum+=i*histogram[i];const upperCount=count-lowerCount;
  if(lowerCount<15||upperCount<15)continue;
  const low=lowerSum/lowerCount,high=(sum-lowerSum)/upperCount,score=lowerCount*upperCount*(high-low)**2;
  if(!best||score>best.score)best={cut:i+1,low,high,score};
 }return best;
}
export function suggestThresholds(rgba,width,height,{mask=null,current={dark:65,bright:225},reference=null}={}){
 const unchanged=reason=>({...current,darkReady:false,glintReady:false,darkRange:null,glintTarget:null,glintFloor:null,ambiguous:false,reason,histogram:[]});
 if(width*height>300000||rgba.length!==width*height*4||mask&&mask.length!==width*height)return unchanged('Select a valid, tighter eye region');
 if(width*height>60000)return unchanged('Automatic tuning needs a tighter eye crop (maximum 60,000 source pixels); manual thresholds remain available');
 const gray=new Uint8Array(width*height),histogram=new Uint32Array(256);let count=0,max=0;
 for(let i=0;i<gray.length;i++){gray[i]=Math.round(.299*rgba[i*4]+.587*rgba[i*4+1]+.114*rgba[i*4+2]);if(!mask||mask[i]){histogram[gray[i]]++;count++;max=Math.max(max,gray[i])}}
 if(count<40)return unchanged('Not enough visible eye pixels');
 const quantile=p=>{let n=0;for(let i=0;i<256;i++){n+=histogram[i];if(n>=count*p)return i}return 255};
 const outer=split(histogram,Math.min(254,quantile(.98))),inner=outer?split(histogram,outer.cut-1):null;
 const pupilSplit=inner&&inner.high-inner.low>=15?inner:outer;
 const range=pupilSplit?{min:Math.max(8,Math.floor(pupilSplit.low)+1),max:Math.min(200,Math.ceil(pupilSplit.high)-1)}:null;
 const darkReady=!!pupilSplit&&pupilSplit.high-pupilSplit.low>=15&&range.min<=range.max;
 const darkRange=darkReady?range:null;
 let dark=darkReady?clamp((pupilSplit.low+pupilSplit.high)/2,8,200):current.dark;
 // A dim reflection may have strong contrast against a local pupil patch
 // despite being below the eye's global intensity modes.
 const lower=32,clusters=[];
 // Eight-level coverage prevents a dim compact reflection from disappearing
 // between sparse probes before it merges into the surrounding iris.
 const cuts=[];for(let value=max;value>=lower;value-=8)cuts.push(value);if(cuts.at(-1)!==lower)cuts.push(lower);
 for(const bright of cuts){
  const result=findCornealReflections(gray,width,height,{bright,mask,includeSupport:true,minDiameter:current.p1MinDiameter??1.5});
  for(const glint of result.candidates){
   const known=clusters.find(c=>glint.support.some(p=>c.support.has(p)))||clusters.find(c=>Math.hypot(c.x-glint.x,c.y-glint.y)<2);
   if(known){known.hits++;known.level=Math.min(known.level,glint.level);known.background=Math.max(known.background,glint.background);known.minArea=Math.min(known.minArea,glint.area);known.maxArea=Math.max(known.maxArea,glint.area);known.maxShift=Math.max(known.maxShift,Math.hypot(known.x-glint.x,known.y-glint.y));for(const p of glint.support)known.support.add(p)}
   else clusters.push({...glint,support:new Set(glint.support),hits:1,minArea:glint.area,maxArea:glint.area,maxShift:0});
  }
 }
 const two=current.lightMode==='two',rankedClusters=clusters.map((c,i)=>({...c,area:(c.minArea+c.maxArea)/2,clusterId:i}));
 const association=two&&rankedClusters.length>=1&&rankedClusters.length<=2?{valid:true,glint:[...rankedClusters].sort((a,b)=>a.x-b.x||a.y-b.y)[0]}:selectGlintCandidate(rankedClusters,two?null:reference);
 const target=association.valid?clusters[association.glint.clusterId]:null;
 const unstable=(two?clusters:target?[target]:clusters).some(c=>c.maxShift>.5&&c.maxArea/c.minArea>=1.5);
 let ambiguous=!association.valid&&clusters.length>1||unstable;const chosen=target?.hits>=2?target:null;
 // Native masking excludes every above-cutoff region, not only P1. Keep
 // ordinary sclera below the cutoff, but remove the candidate's own pixels
 // from this background statistic: a compact P1 may fill >2% of a tight crop.
 let glintFloor=32;
 if(current.pupilBackend==='swirski'&&current.centerMode!=='iris'){
  const background=new Uint32Array(histogram);let backgroundCount=count;
  const support=new Set((two?clusters:chosen?[chosen]:[]).flatMap(c=>[...c.support]));
  for(const p of support){if(!mask||mask[p]){background[gray[p]]--;backgroundCount--;}}
  let accumulated=0;glintFloor=256;
  if(backgroundCount>=40)for(let v=0;v<256;v++){accumulated+=background[v];if(accumulated>=backgroundCount*.98){glintFloor=v+1;break;}}
 }
 let glintReady=!!chosen&&!ambiguous&&glintFloor<=255&&(!two||clusters.every(c=>c.hits>=2));
 let bright=glintReady?clamp(Math.max(glintFloor,...(two?[Math.min(...clusters.map(c=>(c.level+c.background)/2))]:[(chosen.level+chosen.background)/2])),32,255):current.bright;
 let alternateCutoff=false;
 if(glintReady){
  const options={mask,reference:two?null:reference,maxGlints:two?2:1,refine:true,includeSupport:true,roiRadius:current.p1RoiRadius??0,minDiameter:current.p1MinDiameter??1.5};
  let final=findCornealReflections(gray,width,height,{...options,bright});
  const resolvesBoth=probe=>probe.valid&&probe.glints?.length===clusters.length&&clusters.every(c=>probe.glints.some(g=>Math.hypot(g.x-c.x,g.y-c.y)<2));
  if(two&&!resolvesBoth(final))for(const cutoff of cuts.filter(v=>v>=glintFloor).sort((a,b)=>Math.abs(a-bright)-Math.abs(b-bright))){
   const probe=findCornealReflections(gray,width,height,{...options,bright:cutoff});
   if(resolvesBoth(probe)){bright=cutoff;final=probe;alternateCutoff=true;break;}
  }
  const candidate=final.candidates.length===1?final.candidates[0]:null;
  const areaRatio=candidate&&reference?.area?candidate.area/reference.area:1;
  // A lower cutoff can grow the SAME component beyond the confirmed area
  // gate. During setup, search existing bounded probes for a cutoff that
  // satisfies that gate; never weaken it or use a different reflection.
  if(!final.valid&&candidate&&reference&&Number.isFinite(reference.area)&&reference.area>0&&
     (areaRatio<.35||areaRatio>2.8)&&Math.hypot(candidate.x-chosen.x,candidate.y-chosen.y)<2&&
     Math.hypot(candidate.x-reference.x,candidate.y-reference.y)<=(reference.maxDistance||4)){
   const support=new Set(candidate.support||[]);
   for(const cutoff of cuts.filter(v=>v>=glintFloor).sort((a,b)=>Math.abs(a-bright)-Math.abs(b-bright))){
    const probe=findCornealReflections(gray,width,height,{...options,bright:cutoff});
    if(probe.valid&&Math.hypot(probe.glint.x-chosen.x,probe.glint.y-chosen.y)<2&&probe.glint.support?.some(p=>support.has(p))){
     bright=cutoff;final=probe;alternateCutoff=true;break;
    }
   }
  }
  if(!final.valid||Math.hypot(final.glint.x-chosen.x,final.glint.y-chosen.y)>=2||two&&(final.glints?.length!==clusters.length||clusters.some(c=>!final.glints.some(g=>Math.hypot(g.x-c.x,g.y-c.y)<2)))){glintReady=false;ambiguous=final.candidates.length>(two?2:1);bright=current.bright;for(const candidate of final.candidates)if(!clusters.some(c=>Math.hypot(c.x-candidate.x,c.y-candidate.y)<2))clusters.push(candidate)}
 }

 const reason=unstable?'Reflection center changes across cutoffs; automatic glint estimate withheld':ambiguous?'Multiple reflection candidates: select the visible P1 in the eye crop':glintFloor>255?'Native automatic cutoff cannot separate the bright eye background; reduce saturation or inspect the crop':!darkReady?'No separable dark pupil/iris groups':!glintReady?'Dark threshold estimated; no stable isolated P1 candidate':association.tracked&&clusters.length>1?'Tracking selected P1 among additional highlights':'Dark and glint thresholds estimated from the selected eye';
 return {dark,bright,darkReady,glintReady,darkRange,glintTarget:glintReady?{x:chosen.x,y:chosen.y}:null,glintFloor,alternateCutoff,ambiguous,unstable,reason,histogram:Array.from(histogram),glintCandidates:clusters.map(({x,y,area})=>({x,y,area})),source:'masked-eye-histogram-and-reflection-support'};
}
