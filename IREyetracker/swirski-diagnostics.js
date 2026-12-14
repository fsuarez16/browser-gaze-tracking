export function swirskiFailureReason(status,diagnostics,input){
 const scale=Math.max(input.sx,input.sy),range=`search radius ${(input.minRadius*scale).toFixed(0)}–${(input.maxRadius*scale).toFixed(0)} source px`;
 if(status===-4)return 'Pupil boundary is too obscured or inconsistent to locate its center reliably';
 if(status!==0)return `Świrski detector failed (${status})`;
 const {stage,edgeCount,excludedFraction}=diagnostics;
 if(stage===1)return `No separable dark pupil region; tighten the eye crop and check focus/contrast (${range})`;
 if(stage===2)return `Dark region found, but pupil outline could not be isolated; check eye crop and ${range}`;
 if(stage===3)return `Too few unmasked eye edges (${edgeCount}); ${(excludedFraction*100).toFixed(0)}% of crop excluded by glare/eye mask. Inspect the excluded-pixel overlay`;
 if(stage===4)return 'Visible edges do not resolve a dark pupil boundary; improve focus/contrast or inspect the eye mask';
 return `Pupil edges found (${edgeCount}), but no ellipse passed the pupil/coverage checks; inspect the excluded-pixel overlay and ${range}`;
}
