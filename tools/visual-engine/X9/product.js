'use strict';
// X9 source supplies geometry and UVs, but no Material/Texture objects.
// These are reference-fit neutral materials, not recovered Octane shading.
const X9_PRODUCT={
 name:'X9 ultra 观星智能屏',
 materials:{
  housing:[.83,.84,.845,.34,.15,0],
  bezel:[.009,.010,.012,.31,.25,0],
  screen:[.01,.01,.01,.25,.03,1],
  screenEdge:[.009,.009,.010,.34,.15,0],
  cameraHousing:[.83,.84,.845,.30,.20,0],
  cameraFace:[.004,.005,.007,.22,.45,0],
  cameraLens:[.009,.009,.012,.24,.45,0],
  cameraImage:[.009,.009,.012,.24,.45,6],
  cameraGlass:[.009,.009,.012,.24,.45,8],
  rightWindow:[.009,.009,.012,.24,.45,9],
  grille:[.80,.81,.815,.48,.12,0],
  grilleBacking:[.085,.086275,.087125,.65,.06,0],
  sideDot:[.55,.565,.575,.72,.07,0],
  metal:[.43,.45,.47,.27,.60,0],
  cdMetal:[.028,.030,.034,.31,.45,7],
  dark:[.022,.025,.029,.50,.10,0],
  rubber:[.018,.019,.020,.75,.06,0],
  whiteModel:[.75,.75,.75,.50,.025,0]
 },
 labels:{housing:'白色机身',bezel:'黑色屏幕边框',screen:'新壁纸（真实显示面）',screenEdge:'显示面侧壁 / 背面',cameraHousing:'摄像头白色外壳',cameraFace:'摄像头亮黑面板',cameraLens:'镜头结构',cameraImage:'摄像头 PSD 镜片',cameraGlass:'真实前镜片 / 近似透射贴图',rightWindow:'右侧光学窗口 / 参考灰色玻璃',grille:'白色孔网 / 灰色 XIAODU 标识',grilleBacking:'网孔内部灰色内衬',sideDot:'左右侧圆点 / 柔和浅灰',metal:'金属结构件',cdMetal:'CD 细纹金属',dark:'深色内部结构',rubber:'橡胶 / 底脚'},
 materialDefaults:{metal:{metal:.45},cdMetal:{metal:.45},cameraGlass:{rough:.24,spec:1,metal:0,coat:.69,coatR:.20,tex:.52},rightWindow:{rough:.24,spec:1.33,metal:0,coat:0,coatR:.20,tex:.08}},
 materialKeyFor(instance,geometry,role){
  // Only the two audited lateral round parts; connector metal stays unchanged.
  if((instance.id==='2344995369120'&&geometry==='2339974388240')||(instance.id==='2344995418720'&&geometry==='2339974390736'))return 'sideDot';
  // Only the audited real perforation backing; other dark internals unchanged.
  if(instance.id==='2341595088160'&&geometry==='2339966530464')return 'grilleBacking';
  // Exact source right window; the shader samples only its convex optical cap.
  if(instance.id==='2350660512368'&&geometry==='2339974372016')return 'rightWindow';
  if(role==='screen'||role==='cdMetal')return role;
  if(role==='screenRear')return 'screenEdge';
  const byModel={'2340251735200':'cameraGlass','2350660563952':'bezel','2350660506416':'cameraHousing','2350660508400':'cameraFace','2350660468720':'cameraImage','2344995386976':'grille'};
  return byModel[instance.id]||(this.materials[role]?role:'housing');
 },
 materialRangesFor(){return [];},
 // Original UV0 atlas preserved in the mesh; sampling adapter matches its UV2 orientation.
 screenUVRange:[.00446005072445,.531472384929657,.77048999071121,.9955399492755532],
 cameraUVRange:[.245706,.267385,.754257,.758051],
 cameraUV:{u:[1.9663716784540686,-3.55e-15,-.48315008853917263],v:[-5.33e-15,-2.035737865431196,1.5437584284138524]},
 cdUVFor(batch,meta){
  if(batch.role!=='cdMetal')throw Error('CD texture only applies to source annulus front ranges');
  const id=meta.meshes[batch.mesh].id;
  const rows={
   '2339974362032':{u:[1.9976144660388,-.35223333264171686,.2637645513919935],v:[.35223331542127845,1.9976144473703439,-1.0855643329602191]},
   '2339974361200':{u:[1.997614457955005,-.3522333366857495,.2637645900280212],v:[.35223332253650597,1.9976144489284522,-1.0855643303652034]}
  };
  if(!rows[id])throw Error('Unknown CD ring UV adapter');return rows[id];
 },
 // Widen the sampled PSD rectangle: its image footprint is 34/56 of the old
 // footprint; the real lens radius and Disc/cap projection are unchanged.
 cameraROI:[.22,.22,.78,.78],
 cameraWorldRows(meta){
  if(this._cameraRows)return this._cameraRows;
  const b=meta.batches.find(b=>b.role==='cameraImage'&&meta.meshes[b.mesh].id==='2339974374096');
  if(!b||b.instances.length!==1||b.instances[0].id!=='2350660468720')throw Error('Missing audited camera disc');
  const a=b.instances[0].matrix;
  const rows=Array.from({length:4},(_,r)=>[a[r],a[4+r],a[8+r],a[12+r],...Array.from({length:4},(_,c)=>Number(r===c))]);
  for(let c=0;c<4;c++){let k=c;for(let r=c+1;r<4;r++)if(Math.abs(rows[r][c])>Math.abs(rows[k][c]))k=r;if(Math.abs(rows[k][c])<1.e-16)throw Error('Singular camera projection');[rows[c],rows[k]]=[rows[k],rows[c]];const d=rows[c][c];for(let j=0;j<8;j++)rows[c][j]/=d;for(let r=0;r<4;r++)if(r!==c){const f=rows[r][c];for(let j=0;j<8;j++)rows[r][j]-=f*rows[c][j];}}
  const u=[.07984287162073037,8.463412107663423e-18,.4999999987582366],v=[6.721135036717189e-18,-.07984286957211728,.5000000106749323];
  const project=row=>Array.from({length:4},(_,c)=>row[0]*rows[0][4+c]+row[1]*rows[2][4+c]+(c===3?row[2]:0));
  return this._cameraRows={u:project(u),v:project(v)};
 },
 cameraMapping:'Saved PSD lens crop on original Disc and projection onto source convex front glass Model2340251735200/Geometry2339974373264 run[0,1628]; original optical geometry remains. Source Disc-plane sampling projection, but color/transmission and ROI are approximate reference fitting, not recovered material.',
 // X9_RIGHT_WINDOW_BEGIN
 // Source name PRT0025 / 光感, not the tiny center 红外_2 sensor. The user's
 // right-window reference is projected onto its real convex cap. Mesh-local
 // front runs [[2578,635],[5890,614]] (1249 triangles); no new plane or mask.
 // Preserved source-local normals distinguish outward cap vs inward annulus;
 // source world-space lighting normals and all four draw passes stay unchanged.
 rightWindowUV:{u:[.07549306864029234,0,0,.4999999640020997],v:[0,-.07549308494584762,0,.5]},
 rightWindowMapping:'Reference P0-05 RGB glass on real PRT0025 convex cap only; side/rear/flat rim/inward annulus excluded. Source geometry, UV0, normals and transforms unchanged; infrared function and original material not recovered.',
 // X9_RIGHT_WINDOW_END
 // Reference print alpha on the existing unperforated front badge. No new
 // plane/mesh and no UV0 or source-normal rewrite. These coordinates are fit,
 // not recovered source Logo UVs. The local plane band includes the measured
 // shallow relief at offsets 2.35/2.37/2.40, while excluding the rear structure.
 logoAdapter:{
  matches(batch,meta){return !!batch&&!!meta&&batch.role==='grille'&&batch.materialKey==='grille'&&batch.instances.length===1&&batch.instances[0].id==='2344995386976'&&meta.meshes[batch.mesh].id==='2339974372432';},
  plane:[0,.25881248712539673,.9659062623977661,-2.4004020001084427],
  tolerance:.075,
  // Source smooth normals vary across this flat patch; an upward-only gate
  // would clip real glyph strokes. Exact batch+plane+UV bounds constrain ink.
  upwardMin:-1,
  ink:[.095,.095,.095],
  // Center between the actual hole-facing Y edges -16.898609 / -10.919529.
  // Keep print size/U unchanged; its 4.58-high image has equal .69954 clearance.
  localToUV:[1/28.3,0,0,0,0,-1/4.58,0,0,0,0,1,0,.5,.5-13.909069061279297/4.58,0,1]
 },
 defaultHDR:'metal002',
 preview:{minScale:1.5,maxScale:2,maxPixels:4000000},
 desktopAnisotropy:8,
 applyDesktopAnisotropy(gl,texture){
  const ext=gl.getExtension('EXT_texture_filter_anisotropic')||gl.getExtension('WEBKIT_EXT_texture_filter_anisotropic');
  const r={supported:!!ext,enabled:false,requested:this.desktopAnisotropy,max:1,applied:1};
  if(ext){r.max=Math.max(1,Number(gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT))||1);gl.bindTexture(gl.TEXTURE_2D,texture);gl.texParameterf(gl.TEXTURE_2D,ext.TEXTURE_MAX_ANISOTROPY_EXT,Math.min(this.desktopAnisotropy,r.max));r.applied=Number(gl.getTexParameter(gl.TEXTURE_2D,ext.TEXTURE_MAX_ANISOTROPY_EXT));r.enabled=r.applied>1;}return r;
 },
 previewBuffer(cssWidth,cssHeight,dpr,limits){
  const w=Math.max(1,Number(cssWidth)||1),h=Math.max(1,Number(cssHeight)||1),targetScale=Math.min(this.preview.maxScale,Math.max(this.preview.minScale,Number(dpr)||1));
  const maxW=Math.min(limits.texture,limits.renderbuffer,limits.viewport[0]),maxH=Math.min(limits.texture,limits.renderbuffer,limits.viewport[1]);
  const scale=Math.min(targetScale,Math.sqrt(this.preview.maxPixels/(w*h)),maxW/w,maxH/h);
  const width=Math.max(1,Math.floor(w*scale)),height=Math.max(1,Math.floor(h*scale));
  return {css:[w,h],width,height,pixels:width*height,targetScale,effectiveScale:Math.min(width/w,height/h),budgetLimited:scale<targetScale-1e-8,maxPixels:this.preview.maxPixels};
 },
 textureReport:{},
 references:Array.from({length:9},(_,i)=>'ref'+(i+1)+'.png')
};
if(typeof module!=='undefined')module.exports=X9_PRODUCT;
