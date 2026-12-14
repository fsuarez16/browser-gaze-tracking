import test from 'node:test';
import assert from 'node:assert/strict';
import {fitCalibration,predict} from '../pccr.js';
import {fitAffineCalibration} from '../pccr.js';

test('3D affine cross-validation reports held-out ray separation in degrees',()=>{
 const groups=grid((x,y)=>({x:.4+3*x,y:2*y}));groups[0].target.x+=.12;
 const model=fitAffineCalibration(groups,'angular');
 const squared=groups.map(({target,vector},i)=>{
  const fold=fitAffineCalibration(groups.filter((_,j)=>i!==j));
  const p=predict(fold,vector);
  const cosine=(1+p.x*target.x+p.y*target.y)/(Math.hypot(1,p.x,p.y)*Math.hypot(1,target.x,target.y));
  return (Math.acos(Math.min(1,cosine))*180/Math.PI)**2;
 });
 assert.equal(model.modelSelection.units,'degrees');
 assert.ok(Math.abs(model.modelSelection.affineCvRms-Math.sqrt(squared.reduce((a,b)=>a+b)/groups.length))<1e-8);
});

function grid(mapping,centerOffset=0){
 const samples=[];
 for(const x of [-.1,0,.1])for(const y of [-.1,0,.1])samples.push({vector:{x:x+(x===0&&y===0?centerOffset:0),y},target:mapping(x,y)});
 return samples;
}

test('calibration-only cross-validation prefers affine over fitting one noisy fixation',()=>{
 const samples=grid((x,y)=>({x:.5+4*x,y:.5+4*y}),.02),model=fitCalibration(samples),d=model.modelSelection;
 assert.equal(d.selected,'affine');
 assert.ok(d.quadraticTrainingRms<d.affineTrainingRms,'more flexible model fits corrupted training point better');
 assert.ok(d.quadraticCvRms>d.affineCvRms,'omitted target prediction exposes overfit');
 // Independent clean positions are test observations, never supplied to fitting.
 for(const x of [-.08,0,.08])for(const y of [-.08,0,.08]){
  const p=predict(model,{x,y});
  assert.ok(Math.hypot(p.x-(.5+4*x),p.y-(.5+4*y))<.013);
 }
 assert.equal(samples[4].vector.x,.02,'selection does not alter observations');
});

test('reproducible curvature earns quadratic complexity on omitted calibration targets',()=>{
 const truth=(x,y)=>({x:.5+3*x+2*x*y,y:.5+4*y+x*x}),model=fitCalibration(grid(truth));
 assert.equal(model.modelSelection.selected,'quadratic');
 for(const [x,y]of [[.04,-.03],[-.07,.05]]){
  const p=predict(model,{x,y}),t=truth(x,y);
  assert.ok(Math.hypot(p.x-t.x,p.y-t.y)<.001);
 }
});

test('selection supports negative 3D angular targets and legacy serialized mappings',()=>{
 const model=fitCalibration(grid((x,y)=>({x:2*x-.2,y:3*y-.1})));
 assert.equal(model.modelSelection.selected,'affine');
 const p=predict(model,{x:.03,y:-.02});
 assert.ok(Math.abs(p.x+.14)<1e-4&&Math.abs(p.y+.16)<1e-4);
 const legacy={mean:model.mean,scale:model.scale,x:model.x,y:model.y};
 assert.deepEqual(predict(legacy,{x:.03,y:-.02}),p);
 assert.equal(JSON.parse(JSON.stringify(model)).modelSelection.affineCvRms,model.modelSelection.affineCvRms);
});
test('wide 2D viewport selects the mapping using held-out CSS pixel errors',()=>{
 const samples=grid((x,y)=>({x:.5+3*x+x*x,y:.5+3*y+(x===0&&y===0?.02:0)}));
 const normalized=fitCalibration(samples),wide=fitCalibration(samples,{width:1920,height:1080});
 assert.equal(normalized.modelSelection.selected,'affine');
 assert.equal(wide.modelSelection.selected,'quadratic');
 assert.equal(wide.modelSelection.units,'CSS pixels');
 assert.ok(wide.modelSelection.quadraticCvRms<.9*wide.modelSelection.affineCvRms);
});
test('a calibration cross cannot identify the quadratic interaction term',()=>{
 const vectors=[[0,0],[-.1,0],[.1,0],[-.05,0],[.05,0],[0,-.1],[0,.1],[0,-.05],[0,.05]];
 assert.throws(()=>fitCalibration(vectors.map(([x,y])=>({vector:{x,y},target:{x:.5+3*x,y:.5+3*y}}))),/rank deficient/);
});
