import test from 'node:test';
import assert from 'node:assert/strict';
import {EllipseFilter,stabilizePupilDetection} from '../ellipse-filter.js';
const context={cameraWidth:1000,cameraHeight:700,offsetX:0,offsetY:0};
const pupil=(x=300,y=200,angle=.2)=>({x,y,a:25,b:18,angle});
const spread=a=>{const mean=a.reduce((x,y)=>x+y,0)/a.length;return Math.sqrt(a.reduce((s,v)=>s+(v-mean)**2,0)/a.length);};

test('One-Euro reduces stationary center/axis jitter using capture time',()=>{
 const f=new EllipseFilter(),keys=['x','y','a','b','angle'],raw=Object.fromEntries(keys.map(k=>[k,[]])),filtered=Object.fromEntries(keys.map(k=>[k,[]]));
 for(let i=0;i<180;i++){
  const p={...pupil(300+Math.sin(i*2.3),200+Math.cos(i*1.7)),a:25+.6*Math.sin(i*2.1),b:18+.5*Math.cos(i*2.7),angle:.2+.02*Math.cos(i*2.4)},q=f.update(p,i/30,context);
  if(i>30)for(const k of keys){raw[k].push(p[k]);filtered[k].push(q[k]);}
 }
 for(const k of keys)assert.ok(spread(filtered[k])<spread(raw[k])*.6,k);
});

test('saccades, timestamp gaps and resolution changes reset rather than lag',()=>{
 const f=new EllipseFilter();f.update(pupil(),0,context);f.update(pupil(300.8),.03,context);
 assert.equal(f.update(pupil(350),.06,context).x,350);
 assert.equal(f.update(pupil(358),.09,context).x,358);
 assert.equal(f.update(pupil(352),1,context).x,352);
 assert.equal(f.update(pupil(355),1.03,{...context,cameraWidth:1200}).x,355);
});

test('camera-coordinate filtering does not turn crop translation into gaze movement',()=>{
 const f=new EllipseFilter();f.update(pupil(40,50),0,{...context,offsetX:260,offsetY:150});
 const p=f.update(pupil(30,45),.033,{...context,offsetX:270,offsetY:155});
 assert.ok(Math.abs(p.x-30)<1e-9&&Math.abs(p.y-45)<1e-9);
});

test('ellipse angle wrap and canonical axes do not produce a half-turn jitter',()=>{
 const f=new EllipseFilter();const a=f.update(pupil(300,200,Math.PI/2-.01),0,context),b=f.update(pupil(300,200,-Math.PI/2+.01),.033,context);
 assert.ok(Math.abs(Math.cos(2*a.angle)-Math.cos(2*b.angle))<.01);
 const g=new EllipseFilter(),p=g.update({...pupil(),a:18,b:25,angle:.1},0,context);
 assert.ok(p.a>=p.b&&p.a>0&&p.b>0);
});

test('a missing or invalid pair resets and never returns a stored pupil/vector',()=>{
 const f=new EllipseFilter(),d={valid:true,centerMode:'pupil',pupil:pupil(),glint:{x:310,y:200},vector:{x:-.01,y:0}};
 const opts={enabled:true,timestamp:0,...context,normalizationWidth:1000};
 const first=stabilizePupilDetection(d,f,opts);assert.equal(first.rawPupil.x,300);assert.equal(first.vector.x,-.01);
 const lost={valid:false,centerMode:'pupil',reason:'No pupil'};assert.equal(stabilizePupilDetection(lost,f,{...opts,timestamp:.03}),lost);
 const next=stabilizePupilDetection({...d,pupil:pupil(305)},f,{...opts,timestamp:.06});assert.equal(next.pupil.x,305);
 assert.equal(f.update({...pupil(),a:0},.09,context),null);
});

test('single-light 2D preserves a constant PCCR difference while both endpoints move',()=>{
 const filter=new EllipseFilter();
 for(let i=0;i<24;i++){
  const p=pupil(300+i,200+i/2),g={x:p.x+8,y:p.y-3},vector={x:-.08,y:.03};
  const d=stabilizePupilDetection({valid:true,centerMode:'pupil',pupil:p,glint:g,vector},filter,
   {enabled:true,timestamp:i/30,...context,normalizationWidth:100});
  assert.deepEqual(d.vector,vector);
  if(i>0)assert.ok(d.pupil.x<p.x);
 }
});

test('single-light iris feature smoothing uses current measured pairs and resets on loss',()=>{
 const f=new EllipseFilter(),opts={enabled:true,...context,normalizationWidth:100};
 const image=x=>({valid:true,centerMode:'iris',trackingCenter:{x:100+x,y:80},glint:{x:100,y:80},vector:{x:x/100,y:0}});
 stabilizePupilDetection(image(1),f,{...opts,timestamp:0});
 const b=stabilizePupilDetection(image(2),f,{...opts,timestamp:.03});
 assert.ok(b.vector.x>.01&&b.vector.x<.02);assert.equal(b.rawVector.x,.02);assert.equal(b.trackingCenter.x,102);
 stabilizePupilDetection({valid:false},f,{...opts,timestamp:.06});
 assert.equal(stabilizePupilDetection(image(3),f,{...opts,timestamp:.09}).vector.x,.03);
});
