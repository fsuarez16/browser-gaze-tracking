import test from 'node:test';
import assert from 'node:assert/strict';
import {AutoThresholdStabilizer} from '../threshold-stability.js';
const supported=(dark=60,bright=180)=>({dark,bright,darkReady:true,glintReady:true,ambiguous:false,reason:'Supported eye'});
function run(controller,inputs,{start=0,current={dark:65,bright:225},validate=()=>({darkReady:true,glintReady:true})}={}){
 return inputs.map((suggestion,i)=>{const result=controller.update(suggestion,{now:start+i*500,current,validate});current={dark:result.dark,bright:result.bright};return result;});
}

test('automatic readiness requires three consistent frames and deadband suppresses jitter',()=>{
 const c=new AutoThresholdStabilizer(),rows=run(c,[supported(60,180),supported(61,182),supported(60,181),supported(61,180),supported(59,182),supported(60,181)]);
 assert.equal(rows[0].glintReady,false);assert.equal(rows[1].darkReady,false);
 assert.equal(rows[2].darkReady,true);assert.equal(rows[2].glintReady,true);
 assert.deepEqual(rows.slice(2).map(r=>[r.dark,r.bright]),[[60,181],[60,181],[60,181],[60,181]]);
});

test('a single threshold outlier cannot move the applied cutoffs or claim stability',()=>{
 const c=new AutoThresholdStabilizer(),rows=run(c,[supported(),supported(),supported(),supported(140,250),supported(),supported(),supported()]);
 assert.ok(rows.slice(2).every(r=>r.dark===60&&r.bright===180));
 assert.equal(rows[3].glintReady,false);assert.equal(rows[5].glintReady,false);assert.equal(rows[6].glintReady,true);
});

test('persistent illumination change requires consensus then adapts with bounded steps',()=>{
 const c=new AutoThresholdStabilizer(),inputs=[supported(),supported(),supported(),...Array.from({length:12},()=>supported(84,216))],rows=run(c,inputs);
 assert.deepEqual(rows.slice(3,5).map(r=>[r.dark,r.bright]),[[60,180],[60,180]]);
 for(let i=5;i<rows.length;i++){assert.ok(Math.abs(rows[i].dark-rows[i-1].dark)<=4);assert.ok(Math.abs(rows[i].bright-rows[i-1].bright)<=6);}
 assert.equal(rows.at(-1).dark,84);assert.equal(rows.at(-1).bright,216);
});

test('unsupported and ambiguous P1 withdraw readiness without blocking independent dark control',()=>{
 const c=new AutoThresholdStabilizer(),rows=run(c,[supported(),supported(),supported(),{...supported(),ambiguous:true,reason:'Multiple reflections'},supported(),supported(),supported()]);
 assert.equal(rows[3].glintReady,false);assert.equal(rows[3].darkReady,true);assert.equal(rows[3].bright,180);
 assert.equal(rows[4].glintReady,false);assert.equal(rows[5].glintReady,false);assert.equal(rows[6].glintReady,true);
 const missing=c.update({...supported(),darkReady:false,glintReady:false},{now:3500,current:{dark:60,bright:180}});
 assert.equal(missing.darkReady,false);assert.equal(missing.glintReady,false);assert.equal(missing.bright,180);
});

test('readiness validates the actually applied threshold rather than the raw suggestion',()=>{
 const c=new AutoThresholdStabilizer();run(c,[supported(),supported(),supported()]);
 let called;const rows=run(c,[supported(84,216),supported(84,216),supported(84,216)],{start:1500,current:{dark:60,bright:180},validate:p=>{called=p;return {darkReady:true,glintReady:p.bright>=210};}});
 assert.equal(rows.at(-1).bright,186);assert.deepEqual(called,{dark:64,bright:186});assert.equal(rows.at(-1).glintReady,false);
});

test('reset and capture gaps require fresh consensus, and validation exceptions cannot claim readiness',()=>{
 const c=new AutoThresholdStabilizer();run(c,[supported(),supported(),supported()]);
 const gap=c.update(supported(),{now:4000,current:{dark:60,bright:180}});assert.equal(gap.glintReady,false);
 c.reset();const rows=run(c,[supported(),supported(),supported()],{validate:()=>{throw Error('No current evidence');}});
 assert.equal(rows.at(-1).darkReady,false);assert.equal(rows.at(-1).glintReady,false);
 assert.equal(c.update(supported(),{now:NaN}).glintReady,false);
});

test('an unsupported held cutoff escapes the deadband on both channels',()=>{
 const c=new AutoThresholdStabilizer();run(c,[supported(),supported(),supported()]);
 const rows=run(c,[supported(62,183),supported(62,183),supported(62,183)],{start:1500,current:{dark:60,bright:180},validate:p=>({darkReady:p.dark>=62,glintReady:p.bright>=183})});
 assert.equal(rows.at(-1).dark,62);assert.equal(rows.at(-1).bright,183);
 assert.equal(rows.at(-1).darkReady,true);assert.equal(rows.at(-1).glintReady,true);
 for(let i=1;i<rows.length;i++){assert.ok(Math.abs(rows[i].dark-rows[i-1].dark)<=4);assert.ok(Math.abs(rows[i].bright-rows[i-1].bright)<=6);}
});

test('fractional rate allowance prevents high-frequency calls from exceeding slew rates',()=>{
 const c=new AutoThresholdStabilizer();run(c,[supported(),supported(),supported()]);
 let current={dark:60,bright:180};
 for(let now=1010;now<=2000;now+=10){
  const out=c.update(supported(84,216),{now,current,validate:()=>({darkReady:true,glintReady:true})});
  current={dark:out.dark,bright:out.bright};
 }
 assert.ok(current.dark>60&&current.dark<=68,JSON.stringify(current));
 assert.ok(current.bright>180&&current.bright<=192,JSON.stringify(current));
});
