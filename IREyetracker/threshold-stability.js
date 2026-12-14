// Temporal setup control only. It never supplies pupil/P1 measurements.
export const THRESHOLD_STABILITY_SETTINGS=Object.freeze({samples:3,maxGapMs:2000,
 dark:{min:8,max:200,spread:6,deadband:2,ratePerSecond:8},
 bright:{min:32,max:255,spread:8,deadband:3,ratePerSecond:12}});
const bounded=(value,settings)=>Math.max(settings.min,Math.min(settings.max,Math.round(value)));
const median=values=>[...values].sort((a,b)=>a-b)[Math.floor(values.length/2)];
function advance(channel,applied,target,settings,dt){
 const delta=target-applied,direction=Math.sign(delta);
 if(channel.direction!==direction)channel.credit=0;
 channel.direction=direction;
 const allowance=(channel.credit||0)+settings.ratePerSecond*dt;
 const step=Math.min(Math.abs(delta),Math.floor(allowance+1e-9));
 channel.credit=step===Math.abs(delta)?0:allowance-step;
 return applied+direction*step;
}

export class AutoThresholdStabilizer {
 constructor(){this.reset();}
 reset(){this.last=null;this.channels={dark:{history:[],initialized:false},bright:{history:[],initialized:false}};}
 update(suggestion,{now,current={dark:65,bright:225},validate=null}={}){
  const config=THRESHOLD_STABILITY_SETTINGS;
  if(!Number.isFinite(now)){this.reset();return {...suggestion,dark:current.dark,bright:current.bright,darkReady:false,glintReady:false,reason:'Waiting for a valid threshold timestamp'};}
  if(this.last!==null&&(now<=this.last||now-this.last>config.maxGapMs))this.reset();
  const dt=this.last===null?0:Math.min(1,(now-this.last)/1000);this.last=now;
  const proposed={},stable={},counts={},heldTargets={};
  for(const name of ['dark','bright']){
   const settings=config[name],channel=this.channels[name],key=name==='dark'?'darkReady':'glintReady';
   const present=!!suggestion[key]&&Number.isFinite(suggestion[name])&&(name==='dark'||!suggestion.ambiguous&&!suggestion.unstable);
   const applied=bounded(Number.isFinite(current[name])?current[name]:name==='dark'?65:225,settings);
   if(!present){channel.history=[];channel.credit=0;proposed[name]=applied;stable[name]=false;counts[name]=0;continue;}
   channel.history.push(bounded(suggestion[name],settings));channel.history=channel.history.slice(-config.samples);
   counts[name]=channel.history.length;
   stable[name]=counts[name]===config.samples&&Math.max(...channel.history)-Math.min(...channel.history)<=settings.spread;
   if(!stable[name]){channel.credit=0;proposed[name]=applied;continue;}
   const target=median(channel.history),delta=target-applied;
   if(!channel.initialized){proposed[name]=target;channel.initialized=true;channel.credit=0;}
   else if(Math.abs(delta)<=settings.deadband){proposed[name]=applied;if(delta)heldTargets[name]=target;else channel.credit=0;}
   else proposed[name]=advance(channel,applied,target,settings,dt);
  }
  // The median or an intermediate slew-limited value may not isolate P1 in
  // this frame. Readiness must be checked at the actual returned thresholds.
  const check=()=>{try{return typeof validate==='function'?validate(proposed,suggestion):{darkReady:proposed.dark===suggestion.dark,glintReady:proposed.bright===suggestion.bright};}catch{return {darkReady:false,glintReady:false};}};
  let checked=check(),moved=false;
  // Deadband suppresses harmless jitter only while the held cutoff still
  // works. If current evidence rejects it, adapt toward the supported median.
  for(const name of Object.keys(heldTargets)){
   const key=name==='dark'?'darkReady':'glintReady',channel=this.channels[name];
   if(checked?.[key]){channel.credit=0;continue;}
   const value=advance(channel,proposed[name],heldTargets[name],config[name],dt);
   moved||=value!==proposed[name];proposed[name]=value;
  }
  if(moved)checked=check();
  const darkReady=stable.dark&&!!checked?.darkReady,glintReady=stable.bright&&!!checked?.glintReady;
  const reason=suggestion.ambiguous||suggestion.unstable?suggestion.reason:
   !stable.dark||!stable.bright?`Waiting for ${config.samples} consistent automatic estimates (${counts.dark} dark, ${counts.bright} glint samples). ${suggestion.reason||''}`:
   !darkReady||!glintReady?'Automatic thresholds settling; current applied cutoffs need supported pupil/P1 evidence':
   'Stable automatic thresholds; adapting gradually to supported image changes';
  return {...suggestion,...proposed,darkReady,glintReady,reason,
   stability:{samples:counts,darkStable:stable.dark,brightStable:stable.bright,appliedValidated:{dark:!!checked?.darkReady,bright:!!checked?.glintReady},parameters:config}};
 }
}
