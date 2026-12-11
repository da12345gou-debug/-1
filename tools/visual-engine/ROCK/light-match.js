// V0.8: local image-based lighting estimate, not physical inverse rendering.
const LightMatch=(()=>{
 const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)), rad=Math.PI/180, wrap=x=>((x+180)%360+360)%360-180;
 const norm=v=>{let l=Math.hypot(...v)||1;return v.map(x=>x/l)};
 const direction=(a,e)=>[Math.sin(a*rad)*Math.cos(e*rad),Math.sin(e*rad),Math.cos(a*rad)*Math.cos(e*rad)];
 const angles=v=>[wrap(Math.atan2(v[0],v[2])/rad),Math.asin(clamp(v[1],-1,1))/rad];
 const rx=(v,t)=>[v[0],v[1]*Math.cos(t*rad)-v[2]*Math.sin(t*rad),v[1]*Math.sin(t*rad)+v[2]*Math.cos(t*rad)];
 // Energy-weighted centroid of the dominant upper-hemisphere bright component in supplied GSG HDR (actual float texture).
 let peak=[0,45];function setPeak(p){peak=p.slice();}
 function hdrWorld(rotation,tilt){return norm(rx(direction(peak[0]+rotation,peak[1]),-tilt));}
 function align(target,preferred=0){let best=null;for(let t=-90;t<=90;t++){let v=rx(target,t),a=angles(v),r=(a[0]-peak[0]+360)%360,actual=hdrWorld(r,t),err=Math.acos(clamp(actual.reduce((sum,x,i)=>sum+x*target[i],0),-1,1))/rad;let score=err+.002*Math.abs(t-preferred);if(!best||score<best.score)best={rotation:Math.round(r)%360,tilt:t,error:err,score};}return best;}
 function analyze(data,w,h){let bins=Array.from({length:16},()=>({sum:0,n:0})),samples=[];for(let y=0;y<h;y++)for(let x=0;x<w;x++){let i=(y*w+x)*4;if(data[i+3]<220)continue;let rgb=[data[i],data[i+1],data[i+2]],l=(.2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2])/255;let b=bins[Math.min(3,Math.floor(y*4/h))*4+Math.min(3,Math.floor(x*4/w))];b.sum+=l;b.n++;samples.push({x:x/(w-1),y:y/(h-1),l,rgb});}if(samples.length<w*h*.25)return null;
 let means=bins.map(b=>b.n?b.sum/b.n:0);let average=ids=>ids.reduce((s,i)=>s+means[i],0)/ids.length;let left=average([0,1,4,5,8,9]),right=average([2,3,6,7,10,11]),top=average([0,1,2,3]),bottom=average([12,13,14,15]);let dx=left-right,dy=top-bottom;let ordered=samples.slice().sort((a,b)=>b.l-a.l);let bright=ordered.slice(0,Math.max(1,Math.floor(ordered.length*.18))), rgb=[0,1,2].map(k=>bright.reduce((s,p)=>s+p.rgb[k],0)/bright.length),mx=Math.max(...rgb,1),hex='#'+rgb.map(v=>Math.round(v/mx*255).toString(16).padStart(2,'0')).join('');
 let mean=samples.reduce((s,p)=>s+p.l,0)/samples.length;let contrast=ordered[Math.floor(ordered.length*.1)].l-ordered[Math.floor(ordered.length*.85)].l;let confidence=Math.abs(dx)>.19?'较明显':Math.abs(dx)>.065?'有一定线索':'较弱';let side=Math.abs(dx)<.065?'方向不明确':dx>0?'画面左侧偏亮':'画面右侧偏亮';
 return {dx,dy,relativeAz:clamp(-dx*420,-70,70),elevation:clamp(43+dy*80,23,72),confidence,side,color:hex,contrast,mean};}
 return {analyze,align,hdrWorld,direction,angles,wrap,rx,setPeak};
})();
if(typeof module!=='undefined')module.exports=LightMatch;
