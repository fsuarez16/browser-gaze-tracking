// Current measured observations only. Light identity is NOT a gaze mapping.
export class TwoLightTracker {
 constructor(){this.reset();}
 reset(){this.tracks=null;this.streak=0;this.confirmed=false;this.activeId='A';this.time=null;}
 update(result,width,height,time,roi={x:0,y:0,w:1,h:1}){
  const fail=reason=>({...result,valid:false,glint:null,tracked:false,lights:[],activeId:null,reason});
  const rejectFrame=reason=>{
   if(!this.confirmed){this.tracks=null;this.streak=0;}
   return fail(reason);
  };
  if(![width,height,time,roi?.x,roi?.y,roi?.w,roi?.h].every(Number.isFinite)||width<=0||height<=0||roi.w<=0||roi.h<=0)return rejectFrame('Invalid two-light camera geometry');
  if(this.time!==null&&time<this.time){this.reset();return fail('Two-light camera time moved backwards; reacquire both lights');}
  if(time===this.time)return fail('Duplicate two-light observation withheld');
  if(!this.confirmed&&this.time!==null&&time-this.time>250){this.tracks=null;this.streak=0;}
  this.time=time;
  if(!result.valid||!result.glints?.length)return rejectFrame(result.reason||'No current P1 reflections');
  if(result.glints.length>2)return rejectFrame('More than two P1 observations');
  const toCamera=g=>({x:roi.x+g.x/width*roi.w,y:roi.y+g.y/height*roi.h,area:g.area/(width*height)*roi.w*roi.h});
  const local=t=>({x:(t.x-roi.x)/roi.w*width,y:(t.y-roi.y)/roi.h*height,area:t.area/(roi.w*roi.h)*width*height});
  const limit=Math.max(2.5,Math.min(8,width*.06)),observations=result.glints;
  if(observations.some(g=>!g||![g.x,g.y,g.area].every(Number.isFinite)||g.area<=0||g.x<0||g.x>=width||g.y<0||g.y>=height))return rejectFrame('Invalid two-light P1 measurement');
  if(!this.tracks){
   if(observations.length!==2)return fail('Two-light setup: briefly show both reflections to identify A and B');
   const sorted=[...observations].sort((a,b)=>a.x-b.x||a.y-b.y);
   if(Math.hypot(sorted[1].x-sorted[0].x,sorted[1].y-sorted[0].y)<4)return fail('Two reflections are too close to distinguish');
   this.tracks={A:toCamera(sorted[0]),B:toCamera(sorted[1])};this.streak=1;
   return fail('Confirming two-light identities · 1 / 3');
  }
  if(observations.length===1&&observations[0].support?.length){
   const support=observations[0].support;
   const covers=Object.values(this.tracks).every(t=>{const p=local(t),radius=Math.max(1,Math.sqrt(p.area/Math.PI)*.5);return support.some(i=>Math.hypot(i%width-p.x,Math.floor(i/width)-p.y)<=radius);});
   if(covers)return rejectFrame('Two reflections appear merged; separate P1 measurements are required');
  }
  const options=observations.map(g=>Object.entries(this.tracks).map(([id,t])=>{const p=local(t),ratio=g.area/p.area;return {id,g,d:Math.hypot(g.x-p.x,g.y-p.y),allowed:ratio>=.35&&ratio<=2.8};}).filter(v=>v.allowed&&v.d<=limit));
  const assignments=[];
  for(const a of options[0])if(options.length===1)assignments.push({lights:[a],cost:a.d});
  else for(const b of options[1])if(a.id!==b.id)assignments.push({lights:[a,b],cost:a.d+b.d});
  assignments.sort((a,b)=>a.cost-b.cost);
  // A second unrelated highlight must not mask an identifiable measured P1.
  // Only retain a partial match when the other spot is outside BOTH spatial
  // gates, even if its area alone would have disqualified it.
  if(this.confirmed&&!assignments.length&&options.length===2){
   const index=options.findIndex(o=>o.length===1);
   if(index!==-1){
    const stray=observations[1-index];
    const isolated=Object.values(this.tracks).every(t=>{const p=local(t);return Math.hypot(stray.x-p.x,stray.y-p.y)>limit+2;});
    if(isolated)assignments.push({lights:options[index],cost:options[index][0].d});
   }
  }
  if(!assignments.length||assignments[1]&&assignments[1].cost-assignments[0].cost<2)return rejectFrame('Two-light P1 identity lost or ambiguous; show both reflections');
  const chosen=assignments[0].lights;
  // Both reflections must establish identity before single-light operation.
  if(!this.confirmed&&chosen.length!==2)return rejectFrame('Confirm both light identities before using one reflection');
  if(chosen.length===1){
   // Carry the hidden light's search window along with common camera motion.
   // A window can assist association but is never emitted as a measurement.
   const {id,g}=chosen[0],next=toCamera(g),old=this.tracks[id],hidden=this.tracks[id==='A'?'B':'A'];
   hidden.x+=next.x-old.x;hidden.y+=next.y-old.y;
  }
  for(const {id,g} of chosen)this.tracks[id]=toCamera(g);
  this.streak=Math.min(3,this.streak+1);
  if(this.streak<3)return fail(`Confirming two-light identities · ${this.streak} / 3`);
  this.confirmed=true;
  if(!chosen.some(v=>v.id===this.activeId))this.activeId=chosen[0].id;
  const lights=chosen.map(({id,g})=>({id,glint:{...g,lightId:id}})),active=lights.find(v=>v.id===this.activeId);
  return {...result,valid:true,tracked:true,glint:active.glint,lights,activeId:this.activeId,reason:`Tracking confirmed P1 ${this.activeId} · ${lights.length} of 2 lights visible`};
 }
}
