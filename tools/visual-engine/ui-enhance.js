// Shared workbench UI extension. Loaded by archive.js for every product after the
// product's inline script and before archive initialization. It adds an angle-lock
// toggle for canvas rotation, background reference zoom/position, and a conservative
// background-brightness pass that fills in the HDRI/reflection/exposure values the
// product's own scene matcher does not set. It does not change geometry or materials.
(()=>{
'use strict';
if(window.__visualEngineUiEnhance)return;
window.__visualEngineUiEnhance=true;
const doc=document;
const $=id=>doc.getElementById(id);
const aside=doc.querySelector('aside');
const canvas=$('canvas');
const sceneImage=$('sceneImage');
if(!aside||!canvas||!sceneImage)return;

// ---- Multi-product scene entry ------------------------------------------------
// The seven product pages stay byte-identical: this shared script adds the entry
// link that opens the current product inside the shared camera/lighting scene.
// SCENE unshifts ?add=<KEY> into the user's saved scene without resetting it.
const productEntryKey=(location.pathname.match(/\/(ROCK|C800|GM32|X9|X10|MOON|C1200)\/index\.html$/i)||[])[1];
const entryHost=doc.querySelector('header > small');
if(productEntryKey&&entryHost&&!$('multiProductEntry')){
 const entryLink=doc.createElement('a');
 entryLink.id='multiProductEntry';
 entryLink.href='../SCENE/index.html?add='+productEntryKey.toUpperCase();
 entryLink.textContent='多产品场景 →';
 entryLink.title='在共享相机、光照与阴影的多产品场景中加入 '+productEntryKey.toUpperCase();
 entryLink.style.color='inherit';
 entryHost.append(doc.createTextNode(' · '),entryLink);
}

// ---- Background reference zoom and position -----------------------------------
// Zoom and the drag/reset buttons stay in the simple view; the two offset sliders
// remain in the folded background details for precise fine-tuning.
let scale=$('sceneScale'),offsetX=$('sceneOffsetX'),offsetY=$('sceneOffsetY');
let moveButton=$('sceneMoveButton'),resetPosition=$('resetScenePosition');
if(!scale){
 const opacity=$('sceneOpacity');
 const sceneInfo=$('sceneInfo');
 const sceneControls=$('sceneControls');
 if(opacity){
  const row=doc.createElement('div');row.className='row';
  const label=doc.createElement('label');label.htmlFor='sceneScale';label.textContent='背景参考图缩放';
  const out=doc.createElement('span');out.id='sceneScaleV';out.textContent='100%';
  row.append(label,out);
  scale=doc.createElement('input');scale.type='range';scale.id='sceneScale';scale.min='50';scale.max='200';scale.step='1';scale.value='100';
  // Simple view: directly under the loaded scene name, before the action grid.
  if(sceneInfo&&sceneInfo.parentNode){
   sceneInfo.insertAdjacentElement('afterend',row);
   row.insertAdjacentElement('afterend',scale);
  }else{
   opacity.insertAdjacentElement('afterend',scale);
   scale.insertAdjacentElement('beforebegin',row);
  }
  const addOffset=(id,text,after)=>{
   const r=doc.createElement('div');r.className='row';
   const l=doc.createElement('label');l.htmlFor=id;l.textContent=text;
   const o=doc.createElement('span');o.id=id+'V';o.textContent='0%';
   r.append(l,o);
   const input=doc.createElement('input');input.type='range';input.id=id;input.min='-100';input.max='100';input.step='1';input.value='0';
   after.insertAdjacentElement('afterend',r);
   r.insertAdjacentElement('afterend',input);
   return input;
  };
  // Keep precise offsets folded inside 背景显示与对位.
  offsetX=addOffset('sceneOffsetX','背景水平位置',opacity);
  offsetY=addOffset('sceneOffsetY','背景垂直位置',offsetX);
  moveButton=doc.createElement('button');moveButton.type='button';moveButton.id='sceneMoveButton';moveButton.textContent='拖动背景';
  moveButton.title='开启后，在画布上拖动可移动背景参考图；不会旋转或移动产品';
  resetPosition=doc.createElement('button');resetPosition.type='button';resetPosition.id='resetScenePosition';resetPosition.textContent='复位背景';
  resetPosition.title='背景恢复 100% 大小，并清空水平/垂直位置';
  const sceneActions=doc.querySelector('#sceneControls .scene-actions');
  if(sceneActions){sceneActions.insertBefore(resetPosition,sceneActions.firstChild);sceneActions.insertBefore(moveButton,resetPosition);}
  else if(sceneControls){
   const actions=doc.createElement('div');actions.className='scene-actions';actions.append(moveButton,resetPosition);
   scale.insertAdjacentElement('afterend',actions);
  }
 }
}
function boundedOffset(input){
 const n=Number(input&&input.value);
 return Number.isFinite(n)?Math.min(100,Math.max(-100,n)):0;
}
function offsetValues(){return {x:boundedOffset(offsetX),y:boundedOffset(offsetY)};}
function scaleFactor(){
 const n=Number(scale&&scale.value);
 return Number.isFinite(n)&&n>0?Math.min(2,Math.max(.5,n/100)):1;
}
function applySceneView(){
 const factor=scaleFactor(),{x,y}=offsetValues(),parts=[];
 sceneImage.style.transformOrigin='50% 50%';
 if(x||y)parts.push('translate('+x+'%, '+y+'%)');
 if(factor!==1)parts.push('scale('+factor+')');
 sceneImage.style.transform=parts.join(' ');
 const scaleOut=$('sceneScaleV');if(scaleOut)scaleOut.textContent=Math.round(factor*100)+'%';
 const xOut=$('sceneOffsetXV');if(xOut)xOut.textContent=x+'%';
 const yOut=$('sceneOffsetYV');if(yOut)yOut.textContent=y+'%';
}
const baseDrawScene=window.drawScene;
if(typeof baseDrawScene==='function'){
 window.drawScene=function(ctx,w,h,img,fit,opacity){
  const factor=scaleFactor(),{x,y}=offsetValues();
  const ratio=(fit==='cover'?Math.max(w/img.naturalWidth,h/img.naturalHeight):Math.min(w/img.naturalWidth,h/img.naturalHeight))*factor;
  const dw=img.naturalWidth*ratio,dh=img.naturalHeight*ratio;
  ctx.globalAlpha=opacity;
  ctx.drawImage(img,(w-dw)/2+w*x/100,(h-dh)/2+h*y/100,dw,dh);
  ctx.globalAlpha=1;
 };
}

// ---- Background-brightness auto tune for HDRI, reflection and exposure --------
// The product's matchSceneLighting() already estimates the key-light side and
// aligns the HDRI peak. It leaves environment intensity, reflection, exposure,
// fill, contact shadow and shadow softness at their previous values. This pass
// fills those from the same background sample. It is a conservative luminance
// estimate, not inverse rendering: weak or uniform backgrounds keep the current
// HDRI direction and only receive gentle brightness adjustments.
const tuneClamp=(value,min,max)=>Math.min(max,Math.max(min,value));
// Every workbench tonemaps its product to about 243/255 at the highlight
// ceiling. Raising both the HDRI intensity and the exposure on a bright scene
// drove white shells almost flat (measured up to 45% of product pixels at the
// ceiling). Keep the auto pass inside the studio-safe envelope instead: moving
// the natural range from 1.60x/84% up to at most 2.40x/100% still brightens the
// product for a brighter scene without changing the camera exposure the user
// sees as "overexposed".
const TUNE_MAX_HDR_INTENSITY=240,TUNE_MAX_EXPOSURE=100;
// The scene matcher aligns the studio HDRI's bright side with the background key.
// On a bright directional scene the white shell then catches both the aligned HDRI
// peak and the key light: measured up to 30% of the product at the near-white
// tonemap shoulder even with the intensity/exposure caps. The key light itself is
// not the driver (keyPower 0..18 changed almost nothing); the aligned HDRI peak is.
// After the auto pass, sample the real product canvas and, only when that shoulder
// is crowded, ease the HDRI rotation back toward the product's default studio
// orientation. A flat scene still takes the full default reset above; a normal or
// dark scene keeps the full matched rotation. If even the default orientation is
// hot, intensity/exposure step down within the same studio-safe envelope.
const TUNE_HIGHLIGHT_TAIL=.06,TUNE_TAIL_PROBE_WIDTH=480;
function tuneTailRatio(){
 if(!canvas||!canvas.width||!canvas.height)return null;
 const width=Math.min(TUNE_TAIL_PROBE_WIDTH,canvas.width),height=Math.max(1,Math.round(canvas.height*width/canvas.width));
 const probe=doc.createElement('canvas');probe.width=width;probe.height=height;
 let pixels;
 try{
  const ctx=probe.getContext('2d',{willReadFrequently:true});
  ctx.clearRect(0,0,width,height);
  ctx.imageSmoothingEnabled=false;
  ctx.drawImage(canvas,0,0,width,height);
  pixels=ctx.getImageData(0,0,width,height).data;
 }catch{return null;}
 let count=0,tail=0;
 for(let i=0;i<pixels.length;i+=4){
  if(pixels[i+3]<250)continue;
  count++;
  if(.2126*pixels[i]+.7152*pixels[i+1]+.0722*pixels[i+2]>=235)tail++;
 }
 return count>500?{count,tail:tail/count}:null;
}
let tuneGeneration=0;
function tuneFrames(count){
 return new Promise(resolve=>{
  let left=count;
  const step=()=>{if(--left<=0)resolve();else requestAnimationFrame(step);};
  requestAnimationFrame(step);
 });
}
async function tuneGuardHighlights(generation){
 if(typeof window.update!=='function')return null;
 // update() schedules its draw on requestAnimationFrame; wait for that frame and
 // one more before reading, otherwise the probe sees the previous render.
 await tuneFrames(2);
 if(generation!==tuneGeneration)return null;
 const first=tuneTailRatio();
 if(!first||first.tail<=TUNE_HIGHLIGHT_TAIL)return null;
 const hdrR=$('hdrR'),fromR=tuneValue('hdrR');
 if(!hdrR||hdrR.defaultValue===''||fromR===null)return null;
 const baseR=Number(hdrR.defaultValue);
 if(!Number.isFinite(baseR))return null;
 const hdrTilt=$('hdrTilt'),baseT=hdrTilt&&hdrTilt.defaultValue!==''?Number(hdrTilt.defaultValue):0;
 const fromT=tuneValue('hdrTilt'),tilt=fromT===null?baseT:fromT;
 const deltaR=((fromR-baseR+540)%360)-180,deltaT=tilt-baseT;
 let tail=first.tail,rotation=fromR,tiltValue=tilt;
 const measure=async()=>{
  window.update();
  await tuneFrames(2);
  if(generation!==tuneGeneration)return null;
  return tuneTailRatio();
 };
 for(const fraction of [.25,.5,.75,1]){
  rotation=((Math.round(baseR+deltaR*(1-fraction))%360)+360)%360;
  tiltValue=Math.round(baseT+deltaT*(1-fraction));
  tuneSet('hdrR',rotation);tuneSet('hdrTilt',tiltValue);
  const sample=await measure();
  if(generation!==tuneGeneration)return null;
  if(!sample)return null;
  tail=sample.tail;
  if(tail<=TUNE_HIGHLIGHT_TAIL)return {rotation,tilt:tiltValue,tail,before:first.tail};
 }
 let hdrIntensity=Number(tuneValue('hdrI')),exposure=Number(tuneValue('exposure'));
 while(tail>TUNE_HIGHLIGHT_TAIL&&hdrIntensity>160){
  hdrIntensity=Math.max(160,hdrIntensity-20);tuneSet('hdrI',hdrIntensity);
  const sample=await measure();
  if(generation!==tuneGeneration)return null;
  if(!sample)return null;
  tail=sample.tail;
 }
 while(tail>TUNE_HIGHLIGHT_TAIL&&exposure>84){
  exposure=Math.max(84,exposure-4);tuneSet('exposure',exposure);
  const sample=await measure();
  if(generation!==tuneGeneration)return null;
  if(!sample)return null;
  tail=sample.tail;
 }
 return {rotation,tilt:tiltValue,tail,before:first.tail,hdrIntensity,exposure};
}
function tuneValue(id){
 const input=$(id);if(!input)return null;
 const value=Number(input.value);
 return Number.isFinite(value)?value:null;
}
function tuneSet(id,value){
 const input=$(id);
 if(input)input.value=String(value);
}
function analyzeBackgroundBrightness(){
 let source=null;
 try{source=typeof scene!=='undefined'?scene:null;}catch{return null;}
 const image=source&&source.im;
 if(!image||!image.naturalWidth||!image.naturalHeight)return null;
 const probe=doc.createElement('canvas');probe.width=96;probe.height=96;
 let pixels;
 try{
  const ctx=probe.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(image,0,0,96,96);
  pixels=ctx.getImageData(0,0,96,96).data;
 }catch{return null;}
 const levels=[];
 for(let i=0;i<pixels.length;i+=4){
  if(pixels[i+3]<220)continue;
  levels.push((.2126*pixels[i]+.7152*pixels[i+1]+.0722*pixels[i+2])/255);
 }
 if(levels.length<96*96*.25)return null;
 const sorted=levels.slice().sort((a,b)=>a-b);
 const mean=levels.reduce((sum,value)=>sum+value,0)/levels.length;
 const low=sorted[Math.floor((sorted.length-1)*.1)],high=sorted[Math.floor((sorted.length-1)*.9)];
 return {mean,contrast:tuneClamp(high-low,0,1),levels:levels.length};
}
async function autoTuneSceneLighting(){
 const generation=++tuneGeneration;
 const analysis=analyzeBackgroundBrightness();
 if(!analysis)return null;
 const {mean,contrast}=analysis;
 let hdrIntensity=tuneClamp(Math.round(160+mean*160),160,TUNE_MAX_HDR_INTENSITY);
 let exposure=tuneClamp(Math.round(84+mean*30),84,TUNE_MAX_EXPOSURE);
 const reflectivity=tuneClamp(Math.round(70+contrast*110),70,170);
 const contact=tuneClamp(Math.round(75+contrast*70),75,145);
 const keySoft=tuneValue('keySoft');
 const keyAz=tuneValue('keyAz');
 const keyEl=tuneValue('keyEl');
 const matchResult=$('matchResult');
 const weak=!!matchResult&&matchResult.textContent.includes('线索较弱');
 const fillPower=weak?0:Math.max(0,Math.round((contrast-.15)*45));
 // A flat background has no direction of its own. The product matcher keeps
 // the previous scene's HDRI rotation in that case, which can aim the studio
 // HDRI's brightest softbox at the product (measured 16-33% of a white shell at
 // the tonemap ceiling before this reset). Return rotation to the product's
 // default studio orientation; the caps above bound intensity/exposure.
 if(weak){
  const baseHdrR=$('hdrR'),baseHdrTilt=$('hdrTilt');
  if(baseHdrR&&baseHdrR.defaultValue!=='')tuneSet('hdrR',Number(baseHdrR.defaultValue));
  if(baseHdrTilt&&baseHdrTilt.defaultValue!=='')tuneSet('hdrTilt',Number(baseHdrTilt.defaultValue));
 }
 tuneSet('hdrI',hdrIntensity);
 tuneSet('exposure',exposure);
 tuneSet('reflectivity',reflectivity);
 tuneSet('ao',contact);
 if(fillPower>0&&keyAz!==null&&keyEl!==null){
  tuneSet('fillPower',fillPower);
  tuneSet('fillAz',((keyAz+180+540)%360)-180);
  tuneSet('fillEl',tuneClamp(Math.round(keyEl-8),-80,85));
 }else{
  tuneSet('fillPower',0);
 }
 if(keySoft!==null)tuneSet('shadowSoft',tuneClamp(Math.round(keySoft),5,100));
 // Render once with the matched values, then ease only a genuinely blown-out
 // product back into the tonemap shoulder. Weak scenes already took the full
 // default reset above and skip this measurement.
 if(typeof window.update==='function')window.update();
 const guard=weak?null:await tuneGuardHighlights(generation);
 if(generation!==tuneGeneration)return null;
 if(guard){
  if(Number.isFinite(guard.hdrIntensity))hdrIntensity=guard.hdrIntensity;
  if(Number.isFinite(guard.exposure))exposure=guard.exposure;
 }
 if(matchResult){
  const base=matchResult.textContent.replace(/\s*HDRI 环境已自动：[\s\S]*$/,'');
  const corrected=weak?base.replace('保留当前 HDRI 和阴影方向','HDRI 旋转回到默认朝向'):base;
  matchResult.textContent=corrected+' HDRI 环境已自动：强度 '+(hdrIntensity/100).toFixed(2)+'×、反射 '+(reflectivity/100).toFixed(2)+'×、曝光 '+exposure+'%。';
 }
 const lightStatus=$('lightStatus');
 if(lightStatus){
  const base=lightStatus.textContent.replace(/\s*已按背景亮度自动设置[\s\S]*$/,'');
  const note=weak?'主光方向线索较弱，HDRI 旋转回到默认朝向；':'HDRI 水平旋转 '+(tuneValue('hdrR')===null?'—':tuneValue('hdrR'))+'°'+(guard?'（高光保护）':'')+'；';
  lightStatus.textContent=(base?base+' ':'')+'已按背景亮度自动设置 '+note+'环境光强度 '+(hdrIntensity/100).toFixed(2)+'×、反射 '+(reflectivity/100).toFixed(2)+'×、曝光 '+exposure+'%。';
 }
 return {mean,contrast,hdrIntensity,exposure,reflectivity,contact,fillPower,guarded:guard};
}
let autoTuneQueued=false;
const autoLightSwitch=$('autoSceneLight');
function autoTuneIfEnabled(){
 if(autoLightSwitch&&!autoLightSwitch.checked)return;
 autoTuneSceneLighting().catch(()=>{});
}
function queueAutoTune(){
 if(autoTuneQueued)return;
 autoTuneQueued=true;
 Promise.resolve().then(()=>{autoTuneQueued=false;autoTuneIfEnabled();});
}
const tuneSceneInfo=$('sceneInfo');
if(tuneSceneInfo&&typeof MutationObserver==='function'){
 new MutationObserver(()=>autoTuneIfEnabled()).observe(tuneSceneInfo,{childList:true,subtree:true,characterData:true});
}
const tuneSampleButton=$('sampleScene');
// The button's own onclick runs the product matcher synchronously; queue after it.
if(tuneSampleButton)tuneSampleButton.addEventListener('click',()=>{
 if(autoTuneQueued)return;
 autoTuneQueued=true;
 Promise.resolve().then(()=>{autoTuneQueued=false;autoTuneSceneLighting().catch(()=>{});});
});
// A very fast upload can finish before this shared script is evaluated. If a
// scene is already present, tune it now; archive.js turns the auto switch off
// before restoring a saved plan, so restored values are not overwritten.
if(autoLightSwitch&&autoLightSwitch.checked&&typeof scene!=='undefined'&&scene&&scene.im)queueAutoTune();

// Direct background movement: a mode button plus window-level capture so the
// product's own rotate/pan handler never starts while the background is dragged.
let movingBackground=false,backgroundDrag=null;
function sceneReadyForMove(){
 const controls=$('sceneControls');
 return !!sceneImage.getAttribute('src')&&!!controls&&!controls.hidden&&sceneImage.classList.contains('visible');
}
function syncMoveButton(){
 if(moveButton){
  moveButton.classList.toggle('active',movingBackground);
  moveButton.setAttribute('aria-pressed',movingBackground?'true':'false');
  moveButton.textContent=movingBackground?'结束拖动':'拖动背景';
 }
 canvas.style.cursor=movingBackground?'move':(($('panMode')&&$('panMode').classList.contains('active'))?'move':'grab');
}
function stopBackgroundMove(){
 movingBackground=false;backgroundDrag=null;syncMoveButton();
}
function onBackgroundPointerDown(event){
 if(!movingBackground||event.button!==0||event.target!==canvas||!sceneReadyForMove())return;
 event.preventDefault();event.stopPropagation();event.stopImmediatePropagation();
 const rect=canvas.getBoundingClientRect(),offset=offsetValues();
 backgroundDrag={id:event.pointerId,x:event.clientX,y:event.clientY,ox:offset.x,oy:offset.y,w:Math.max(1,rect.width),h:Math.max(1,rect.height)};
 try{canvas.setPointerCapture(event.pointerId);}catch{}
}
function onBackgroundPointerMove(event){
 if(!backgroundDrag||event.pointerId!==backgroundDrag.id)return;
 event.preventDefault();
 const nx=Math.round(Math.min(100,Math.max(-100,backgroundDrag.ox+(event.clientX-backgroundDrag.x)/backgroundDrag.w*100)));
 const ny=Math.round(Math.min(100,Math.max(-100,backgroundDrag.oy+(event.clientY-backgroundDrag.y)/backgroundDrag.h*100)));
 if(offsetX)offsetX.value=String(nx);
 if(offsetY)offsetY.value=String(ny);
 applySceneView();
 if(typeof window.update==='function')window.update();
}
function endBackgroundDrag(event){
 if(backgroundDrag&&event.pointerId===backgroundDrag.id)backgroundDrag=null;
}
window.addEventListener('pointerdown',onBackgroundPointerDown,true);
window.addEventListener('pointermove',onBackgroundPointerMove,true);
window.addEventListener('pointerup',endBackgroundDrag,true);
window.addEventListener('pointercancel',endBackgroundDrag,true);

// ---- Angle lock ---------------------------------------------------------------
let lockState=$('angleLock');
let lockButton=$('angleLockButton');
const resetFrame=$('resetFrame');
const tools=resetFrame&&resetFrame.parentNode;
if(!lockState&&tools){
 lockState=doc.createElement('input');lockState.type='checkbox';lockState.id='angleLock';lockState.hidden=true;
 lockButton=doc.createElement('button');lockButton.type='button';lockButton.id='angleLockButton';lockButton.textContent='锁定角度';
 lockButton.title='锁定后，在画布上拖拽不会改变水平/垂直视角；移动与滚轮缩放仍可使用';
 tools.insertBefore(lockButton,resetFrame);
 tools.insertBefore(lockState,lockButton.nextSibling);
}
function locked(){return !!lockState&&lockState.checked;}
function syncLock(){
 const on=locked();
 if(lockButton){
  lockButton.classList.toggle('active',on);
  lockButton.setAttribute('aria-pressed',on?'true':'false');
  lockButton.textContent=on?'角度已锁定':'锁定角度';
 }
}
const basePointerDown=canvas.onpointerdown;
if(typeof basePointerDown==='function'){
 canvas.onpointerdown=function(event){
  const pan=($('panMode')&&$('panMode').classList.contains('active'))||event.shiftKey||event.button!==0;
  if(locked()&&!pan){event.preventDefault();return;}
  return basePointerDown.call(this,event);
 };
}
const baseUpdate=window.update;
if(typeof baseUpdate==='function'){
 window.update=function(...args){
  const result=baseUpdate.apply(this,args);
  if(movingBackground&&!sceneReadyForMove())stopBackgroundMove();
  applySceneView();syncMoveButton();syncLock();return result;
 };
}
const sceneInputs=[scale,offsetX,offsetY].filter(Boolean);
for(const input of sceneInputs)input.addEventListener('input',()=>{applySceneView();if(typeof window.update==='function')window.update();});
if(moveButton)moveButton.addEventListener('click',()=>{
 if(movingBackground)stopBackgroundMove();
 else if(sceneReadyForMove()){movingBackground=true;syncMoveButton();}
});
if(resetPosition)resetPosition.addEventListener('click',()=>{
 if(scale)scale.value='100';
 if(offsetX)offsetX.value='0';if(offsetY)offsetY.value='0';applySceneView();
 if(typeof window.update==='function')window.update();
});
for(const id of ['rotateMode','panMode','removeScene']){
 const button=$(id);if(button)button.addEventListener('click',stopBackgroundMove);
}
if(lockButton)lockButton.addEventListener('click',()=>{
 lockState.checked=!lockState.checked;syncLock();
 if(typeof window.update==='function')window.update();
});
// Older archives have no values for the new controls: fill explicit defaults so
// restoring a plan is deterministic instead of inheriting the current state.
const basePrepare=window.prepareProductArchiveValues;
window.prepareProductArchiveValues=function(values){
 let copy=typeof basePrepare==='function'?basePrepare.call(this,values):{...(values||{})};
 if(copy&&typeof copy==='object'){
  if(!Object.prototype.hasOwnProperty.call(copy,'angleLock'))copy.angleLock=false;
  if(!Object.prototype.hasOwnProperty.call(copy,'sceneScale'))copy.sceneScale='100';
  if(!Object.prototype.hasOwnProperty.call(copy,'sceneOffsetX'))copy.sceneOffsetX='0';
  if(!Object.prototype.hasOwnProperty.call(copy,'sceneOffsetY'))copy.sceneOffsetY='0';
 }
 return copy;
};
applySceneView();syncMoveButton();syncLock();
})();