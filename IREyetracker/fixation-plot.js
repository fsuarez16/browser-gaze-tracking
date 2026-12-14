// Input coordinates are raw camera-frame center minus P1, normalized by eye width.
const colors=['#84caff','#fda99c','#b29bff','#73d7a6','#ffca65','#79dce1','#f09bc9','#b3dd74','#ff9b61'];
const median=values=>{
 const sorted=values.slice().sort((a,b)=>a-b),mid=Math.floor(sorted.length/2);
 return sorted.length%2?sorted[mid]:(sorted[mid-1]+sorted[mid])/2;
};

function screenLayout(rows,selected,aspect){
 const w=Math.min(510,236*aspect),h=w/aspect,left=(600-w)/2,top=(300-h)/2;
 const x=v=>left+w*v,y=v=>top+h*v;
 const svg=['<rect x="'+left+'" y="'+top+'" width="'+w+'" height="'+h+'" fill="none" stroke="#71848c"/>'];
 let outside=0,total=0;
 for(const row of rows){
  for(const p of row.screenGaze){
   total++;
   if(p.x<0||p.x>1||p.y<0||p.y>1){outside++;continue;}
   svg.push('<circle class="gaze-sample" cx="'+x(p.x).toFixed(2)+'" cy="'+y(p.y).toFixed(2)+'" r="2.4" fill="'+colors[row.targetIndex]+'" opacity="'+(row.targetIndex===selected?.9:.55)+'"/>');
  }
 }
 for(const row of rows){
  const id=row.targetIndex;
  svg.push('<g data-dot="'+id+'" transform="translate('+x(row.target.x)+' '+y(row.target.y)+')" style="cursor:pointer"><title>Target '+(id+1)+' · '+row.screenGaze.length+' gaze estimates</title>',
   '<circle r="9" fill="transparent" stroke="'+colors[id]+'" stroke-width="'+(id===selected?3:1)+'"/>',
   '<text x="12" y="-10" fill="'+colors[id]+'" stroke="#101b22" stroke-width="3" paint-order="stroke" font-weight="bold">'+(id+1)+'</text></g>');
 }
 svg.push('<text x="300" y="320" text-anchor="middle">'+(total?(total-outside)+' on-screen estimates · '+outside+' outside screen':'No gaze estimates available')+'</text>');
 return svg.join('');
}

export function fixationPlot(groups,selected,view='raw',review=null){
 if(view==='screen')return screenLayout(review.rows,selected,review.viewportAspect);
 const clusters=groups.map((group,id)=>{
  const points=group.trace.map(frame=>frame.rawVector).filter(p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y));
  return {id,target:group.target,points,center:points.length?{x:median(points.map(p=>p.x)),y:median(points.map(p=>p.y))}:null};
 });

 const all=clusters.flatMap(c=>c.points);
 if(!all.length)return '<text x="300" y="170" text-anchor="middle" fill="currentColor">No measured center–P1 samples</text>';
 const left=76,top=28,width=480,height=256;
 let xmin=Infinity,xmax=-Infinity,ymin=Infinity,ymax=-Infinity;
 for(const p of all){xmin=Math.min(xmin,p.x);xmax=Math.max(xmax,p.x);ymin=Math.min(ymin,p.y);ymax=Math.max(ymax,p.y);}
 // Equal units on both axes preserve the true shapes and distances.
 const unit=Math.max((xmax-xmin)/width,(ymax-ymin)/height,.005/height)*1.2;
 const xmid=(xmin+xmax)/2,ymid=(ymin+ymax)/2;
 const x=v=>left+width/2+(v-xmid)/unit,y=v=>top+height/2+(v-ymid)/unit;
 const svg=[];
 for(let i=0;i<=4;i++){
  const px=left+i*width/4,py=top+i*height/4;
  svg.push('<path stroke="#384953" d="M'+px+' '+top+'v'+height+' M'+left+' '+py+'h'+width+'"/>',
   '<text x="'+px+'" y="305" text-anchor="middle">'+(xmid+(px-left-width/2)*unit).toFixed(3)+'</text>',
   '<text x="68" y="'+(py+4)+'" text-anchor="end">'+(ymid+(py-top-height/2)*unit).toFixed(3)+'</text>');
 }
 svg.push('<text x="316" y="328" text-anchor="middle">Horizontal displacement (eye widths)</text>',
  '<text transform="translate(15 156) rotate(-90)" text-anchor="middle">Vertical displacement (eye widths)</text>');
 for(const c of clusters){
  if(!c.center)continue;
  for(const neighbor of [c.id%3<2?c.id+1:-1,c.id+3]){
   const next=clusters[neighbor]?.center;
   if(next)svg.push('<line class="cluster-neighbor" x1="'+x(c.center.x)+'" y1="'+y(c.center.y)+'" x2="'+x(next.x)+'" y2="'+y(next.y)+'" stroke="#9aadb5" stroke-opacity=".65"/>');
  }
 }
 const ordered=clusters.filter(c=>c.id!==selected).concat(clusters.filter(c=>c.id===selected));
 for(const c of ordered){
  svg.push('<g fill="'+colors[c.id]+'" opacity="'+(c.id===selected?.86:.45)+'">');
  for(const p of c.points)svg.push('<circle cx="'+x(p.x).toFixed(2)+'" cy="'+y(p.y).toFixed(2)+'" r="2.5"/>');
  svg.push('</g>');
 }
 const labels=[];
 for(const c of clusters){
  if(!c.center)continue;
  const px=x(c.center.x),py=y(c.center.y);
  let lx=px+12,ly=py-12;
  // Give even coincident medians distinct, selectable labels.
  for(let k=0;k<72;k++){
   const a=(k%8-1)*Math.PI/4,r=17+Math.floor(k/8)*12;
   const tx=px+r*Math.cos(a),ty=py+r*Math.sin(a);
   if(tx<left||tx>left+width||ty<top||ty>top+height||labels.some(p=>Math.hypot(tx-p.x,ty-p.y)<22))continue;
   lx=tx;ly=ty;break;
  }
  labels.push({x:lx,y:ly});
  svg.push('<g data-dot="'+c.id+'" style="cursor:pointer"><title>Dot '+(c.id+1)+' · '+c.points.length+' measured samples</title>',
   '<path stroke="'+colors[c.id]+'" d="M'+px+' '+py+' L'+lx+' '+ly+'"/><circle cx="'+px+'" cy="'+py+'" r="3.5" fill="'+colors[c.id]+'"/>',
   '<circle cx="'+lx+'" cy="'+ly+'" r="10" fill="#15212a" stroke="'+colors[c.id]+'" stroke-width="'+(c.id===selected?3:1)+'"/>',
   '<text x="'+lx+'" y="'+(ly+4)+'" text-anchor="middle" fill="'+colors[c.id]+'">'+(c.id+1)+'</text></g>');
 }
 return svg.join('');
}
