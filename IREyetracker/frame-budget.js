export function createFrameBudget(){return {nextAt:null,seenTime:null,lastUsedTime:null,skippedFrames:0,analyzedFrames:0}}
export function takeFrame(budget,now,mediaTime,hz=20){
 if(![now,mediaTime,hz].every(Number.isFinite)||hz<=0)return false;
 if(mediaTime!==budget.seenTime){if(budget.seenTime!==null&&budget.seenTime!==budget.lastUsedTime)budget.skippedFrames++;budget.seenTime=mediaTime}
 if(mediaTime===budget.lastUsedTime||budget.nextAt!==null&&now+.01<budget.nextAt)return false;
 const period=1000/hz;
 budget.nextAt=budget.nextAt===null?now+period:budget.nextAt+period;
 if(budget.nextAt<=now)budget.nextAt=now+period;
 budget.lastUsedTime=mediaTime;budget.analyzedFrames++;return true;
}
