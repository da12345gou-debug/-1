'use strict';
// Stable GM32 role keys. FBX supplies geometry/UVs, not recoverable Octane materials.
const GM32_PRODUCT = {
  name: '32寸闺蜜机',
  materials: {
    housing: [.83,.84,.845,.32,.15,0],
    frame: [.83,.84,.845,.34,.15,0],
    column: [.83,.84,.845,.34,.15,0],
    base: [.83,.84,.845,.40,.12,0],
    hinge: [.19,.20,.215,.34,.30,0],
    screen: [.01,.01,.01,.25,.03,1],
    screenEdge: [.009,.009,.010,.34,.15,0],
    screenInnerRim: [.58,.60,.62,.50,.12,0],
    cameraLens: [.009,.009,.012,.24,.45,0],
    cameraImage: [.009,.009,.012,.24,.45,6],
    dark: [.025,.027,.030,.52,.10,0],
    metal: [.43,.45,.47,.27,.60,0],
    columnCap: [.83,.84,.845,.34,.15,0],
    rearHingeCover: [.83,.84,.845,.32,.15,0],
    rearHingeDisc: [.83,.84,.845,.38,.15,0],
    columnStrip: [.62,.64,.65,.50,.12,0],
    baseSurface: [.83,.84,.845,.65,.12,0],
    baseLowerShell: [.62,.635,.65,.65,.12,0],
    topEdgeWhite: [.83,.84,.845,.32,.15,0],
    rearCapsuleWhite: [.83,.84,.845,.32,.15,0],
    whiteModel: [.75,.75,.75,.50,.025,0]
  },
  labels: {housing:'白色背壳',frame:'白色屏幕边框',column:'白色立柱',base:'白色底座',hinge:'转轴 / VESA 支架',screen:'显示桌面（主显示面）',screenEdge:'显示面侧壁 / 背面',screenInnerRim:'屏幕浅灰内缘',cameraLens:'摄像头侧壁 / 镜头',cameraImage:'摄像头正面图像',dark:'深色结构件',metal:'金属结构件',columnCap:'立柱浅色顶帽',rearHingeCover:'背面浅色转轴盖',rearHingeDisc:'背面浅色转轴内盘',columnStrip:'立柱内部浅灰细条',baseSurface:'底盘柔和哑光外壳',baseLowerShell:'底盘浅灰下侧圈',topEdgeWhite:'上沿四处白色窄件',rearCapsuleWhite:'背部胶囊形白色件'},
  materialOverrides: [
    {model:'2831921745264',geometry:'2820711338144',key:'columnCap'},
    {model:'2831921878192',geometry:'2826400942064',key:'rearHingeCover'},
    {model:'2831921844464',geometry:'2826400943312',key:'rearHingeDisc'},
    {model:'2831921767088',geometry:'2820711346880',key:'columnStrip'},
    {model:'2832441519280',geometry:'2825425954160',key:'baseSurface'},
    {model:'2832441092336',geometry:'2830360214896',key:'rearCapsuleWhite'}
  ],
  // Source triangle runs (start/count), not a height mask or a whole-camera override.
  // Verified source-world bounds: Y>=137.8/Z<29.3/|X bbox|>2.15 for buttons;
  // Y>=138.0848/Z<29.3 for the slider. Camera/frame lips and inner slots stay protected.
  materialRangeOverrides: [
    // Front-facing rim only; packed tri0/1 remain the desktop, rear/side faces stay screenEdge.
    {model:'2832441120112',geometry:'2830360196592',role:'screenEdge',key:'screenInnerRim',ranges:[[6,58]]},
    // Outer lower-shell component only: 5654 source triangles; bottom plate/feet stay base.
    {model:'2832441499440',geometry:'2825425944176',role:'base',key:'baseLowerShell',ranges:[
      [41423,1],[41515,1],[41547,1],[41815,1],[46370,906],[47277,141],[47630,915],[48546,147],
      [59843,2552],[62959,238],[63198,233],[70418,257],[70676,5],[70682,256]
    ]},
    {model:'2831921896048',geometry:'2826400938736',role:'cameraLens',key:'topEdgeWhite',ranges:[
      [144,1],[197,1],[433,1],[446,1],[1787,1],[1795,1],[2024,1],[2382,1],[2574,1],[2650,1],[2669,1],[2754,1],
      [2899,19],[2931,10],[3019,3],[3023,3],[3465,6],[3695,8],[3704,2],[4131,7],[4139,1],[4713,28],[5309,6],
      [5710,18],[5729,22],[5752,171],[5924,22],[5947,54],[6005,2],[6013,2],[6021,2],[6029,2],[6161,31],[6196,3],
      [6237,10],[6274,41],[7059,30],[7090,11],[7103,23],[7127,1],[7140,1],[7146,2],[7149,10],[7325,5],[7376,8],
      [7390,16],[7806,25],[7833,89],[7923,2],[8531,97],[8630,24],[9128,103],[9232,211],[9444,42],[9560,179],
      [9741,25],[9919,16],[9938,7],[9946,23],[10000,9],[10010,2],[10080,14],[10095,3],[10099,11],[10111,9],
      [10121,1],[10126,2],[10130,6],[12882,78],[12979,11],[13022,68],[13104,39],[13145,2],[13162,25],[13188,113],
      [13302,80],[13383,22],[13406,8],[13944,6],[14518,43],[14565,2],[14573,2],[14581,2],[14589,2],[15535,1],
      [15605,1],[15607,1],[15798,1],[15800,1],[16146,1],[16154,1],[16506,1],[16568,1],[16729,1],[16731,1],
      [17084,1],[17130,1],[17205,1],[17517,1],[17520,1],[17522,78],[17601,9],[17611,1],[17644,6],[17651,1],
      [17708,46],[17755,26],[17798,2],[17801,5],[17864,6],[17879,1],[17894,1],[17966,1],[17981,1],[17989,104],
      [18094,21],[18136,9],[18146,1],[18213,30],[18244,8],[18282,20],[18303,1],[18326,26],[18473,65],[18540,1],
      [18543,9],[18554,156],[18712,1],[18740,1],[18757,1],[18765,1],[18784,114],[18900,8],[18918,1],[18977,1],
      [18982,1],[18984,1],[19022,1],[19047,1],[19054,1],[19065,1],[19120,1],[19146,1],[19174,1],[19203,1],
      [19210,116],[19345,279],[19643,130]
    ]},
    {model:'2831921943664',geometry:'2832665025872',role:'cameraLens',key:'topEdgeWhite',ranges:[
      [247,1],[290,1],[322,9],[431,8],[487,1],[521,1],[534,269],[807,5],[814,1],[817,6],
      [825,15],[843,1],[855,1],[873,72],[951,1],[960,1],[965,1],[974,1],[977,1],[986,2496]
    ]},
    // Preserve the existing white triangles outside the new selection, without overlapping keys.
    {model:'2831921896048',geometry:'2826400938736',role:'cameraLens',key:'housing',triangles:[1359,8296,8300,10557,15570,15972,15975,16150]},
    {model:'2831921943664',geometry:'2832665025872',role:'cameraLens',key:'housing',triangles:[958,967,971]}
  ],
  materialKeyFor(instance,geometry,role){const override=instance.visible===true&&this.materialOverrides.find(o=>o.model===instance.id&&o.geometry===geometry);return override?override.key:role;},
  materialRangesFor(instance,geometry,role){return instance.visible===true?this.materialRangeOverrides.filter(o=>o.model===instance.id&&o.geometry===geometry&&(!o.role||o.role===role)):[];},
  // Reference-image appearance fit, not a new physical size or a source mesh edit.
  screenProportion: {scaleXY:1.20,anchor:'headWorldMatrix',thicknessScale:1,provenance:'2026-12-04 user reference: visible head height / overall height approximately .340; source .291, XY 1.20 gives .340. Scale the complete source head about H before mode/tilt; retain thickness, aspect ratio, fixed parts and original payload.'},
  screenTilt: {min:-5,max:30,step:1,axis:{verified:true,source:'headWorldMatrix',direction:[1,0,0],provenance:'绕来源验证的头部控制点 H、固定世界 X 轴的软件几何预览；连接件可能穿插，非机械运动或限位。垫圈轴不作为固定关节。'}},
  normalizeScreenTilt(value){if((typeof value!=='number'&&typeof value!=='string')||value==='')return 0;const angle=Number(value);return Number.isFinite(angle)?Math.min(this.screenTilt.max,Math.max(this.screenTilt.min,angle)):0;},
  displayAdapter: {model:'2832441120112',geometry:'2830360196592',sourceTriangles:[2,3],sourceDirection:[0,0,1],offsetCm:.3,provenance:'gm32-surface-audit.json: display Z28.907204cm, rear lip Z29.498065cm; bounded fixed-camera 0/+1/+3mm comparison and same-row pixel measurement found residual dark-strip widths13/10/5px, selecting effective +3mm narrowing with remaining recess2.9086mm. Runtime display-range adapter only; original positions/indices/instance matrices and screenEdge are unchanged.'},
  isDisplayAdapterBatch(batch,meta){const adapter=this.displayAdapter;return batch.role==='screen'&&batch.indexCount===6&&meta.meshes[batch.mesh].id===adapter.geometry&&batch.instances.length===1&&batch.instances[0].id===adapter.model&&batch.instances[0].visible===true;},
  defaultHDR: 'metal002',
  preview: {minScale:1.5,maxScale:2,maxPixels:4000000},
  desktopAnisotropy: 8,
  applyDesktopAnisotropy(gl,texture){
    const ext=gl.getExtension('EXT_texture_filter_anisotropic')||gl.getExtension('WEBKIT_EXT_texture_filter_anisotropic');
    const report={supported:!!ext,enabled:false,requested:this.desktopAnisotropy,max:1,applied:1};
    if(ext){report.max=Math.max(1,Number(gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT))||1);gl.bindTexture(gl.TEXTURE_2D,texture);gl.texParameterf(gl.TEXTURE_2D,ext.TEXTURE_MAX_ANISOTROPY_EXT,Math.min(this.desktopAnisotropy,report.max));report.applied=Number(gl.getTexParameter(gl.TEXTURE_2D,ext.TEXTURE_MAX_ANISOTROPY_EXT));report.enabled=report.applied>1;}
    return report;
  },
  previewBuffer(cssWidth,cssHeight,dpr,limits){
    const w=Math.max(1,Number(cssWidth)||1),h=Math.max(1,Number(cssHeight)||1),targetScale=Math.min(this.preview.maxScale,Math.max(this.preview.minScale,Number(dpr)||1));
    const maxW=Math.min(limits.texture,limits.renderbuffer,limits.viewport[0]),maxH=Math.min(limits.texture,limits.renderbuffer,limits.viewport[1]);
    const scale=Math.min(targetScale,Math.sqrt(this.preview.maxPixels/(w*h)),maxW/w,maxH/h);
    const width=Math.max(1,Math.floor(w*scale)),height=Math.max(1,Math.floor(h*scale));
    return {css:[w,h],width,height,pixels:width*height,targetScale,effectiveScale:Math.min(width/w,height/h),budgetLimited:scale<targetScale-1e-8,maxPixels:this.preview.maxPixels};
  },
  materialDefaults: {metal:{metal:.45},hinge:{metal:.20},baseSurface:{spec:.85},baseLowerShell:{spec:.85},screenInnerRim:{spec:.75}},
  cameraROI: [363/1000,363/1000,636/1000,636/1000],
  cameraUVRange: [0,.013027430,1,.986972645],
  // Reference-fit print on the existing curved front cap; NOT recovered original UVs.
  // Exact source local->world cm matrix and measured top-surface plane bound the mask.
  logoAdapter: (()=>{
    const world=[.9999999999783002,5.306870504631087e-14,.000006583952912839328,0,.000006583952912839327,-8.06031057974862e-9,-.9999999999783001,0,1.1217991774169818e-21,.9999999999999745,-8.060310579923315e-9,0,-.0028764920111537823,3.6956519289267646,19.646212554022107,1];
    const width=4,height=width*2000/7299,center=[0,31],localToUV=Array(16).fill(0);
    for(let c=0;c<3;c++){localToUV[c*4]=world[c*4]/width;localToUV[c*4+1]=world[c*4+2]/height;}
    localToUV[12]=(world[12]-center[0])/width+.5;localToUV[13]=(world[14]-center[1])/height+.5;localToUV[15]=1;
    const topPlane=[.000005536,1,.012291383,-6.726589975];
    const plane=Array.from({length:4},(_,c)=>topPlane.reduce((sum,n,r)=>sum+n*world[c*4+r],0));
    return {enabled:true,model:'2832441519280',geometry:'2825425954160',localToUV,plane,tolerance:.003,upwardMin:.95,ink:[.20,.20,.20],
      sourceLocalToWorldCm:world,centerXZcm:center,widthCm:width,heightCm:height,
      provenance:'reference-fit: ref1.png centered front print + centered-logo-surface-evidence.json; approximate placement, not original UV/printing coordinates or absence of fused engraving',
      imageBottomDirection:'source-world +Z (R8 alpha upload flipY=false)',
      matches(batch,meta){return this.enabled&&meta.meshes[batch.mesh].id===this.geometry&&batch.instances.length===1&&batch.instances[0].id===this.model&&batch.instances[0].visible===true;}
    };
  })(),
  references: ['ref1.png'],
  textureReport: {}
};
if(typeof module!=='undefined')module.exports=GM32_PRODUCT;
