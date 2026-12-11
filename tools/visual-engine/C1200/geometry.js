'use strict';
// C1200 version 2 / stride40: Float32 position3, normal3, UV0_2, UV1_2; Uint32 mesh-local indices.
// Preserve every source mesh; inherited source Visibility filters only GPU instances.
// Main, self-shadow, directional and contact depth all use this same draw route.
class C1200Geometry {
  constructor(gl,meta,raw,product=null) {
    if(!(raw instanceof ArrayBuffer))throw Error('C1200 payload must be an ArrayBuffer');
    if(meta.version!==2||meta.stride!==40)throw Error('Unsupported C1200 geometry contract');
    if(raw.byteLength!==meta.vertexBytes+meta.indexBytes||meta.vertexBytes!==meta.vertexCount*40||meta.indexBytes!==meta.indexCount*4)throw Error('C1200 payload byte count mismatch');
    const vertices=new Float32Array(raw,0,meta.vertexBytes/4),indices=new Uint32Array(raw,meta.vertexBytes,meta.indexCount);
    for(let i=0;i<vertices.length;i++)if(!Number.isFinite(vertices[i]))throw Error('Non-finite C1200 vertex');
    for(const mesh of meta.meshes){
      if(mesh.vertexByteOffset%4||mesh.indexByteOffset%4||mesh.vertexByteOffset<0||mesh.indexByteOffset<0||mesh.vertexByteOffset+mesh.vertexCount*40>meta.vertexBytes||mesh.indexByteOffset+mesh.indexCount*4>meta.indexBytes)throw Error('C1200 mesh range out of bounds');
      for(let i=mesh.indexByteOffset/4,end=i+mesh.indexCount;i<end;i++)if(indices[i]>=mesh.vertexCount)throw Error('C1200 index is not mesh local');
    }
    this.gl=gl;this.meta=meta;this.product=product;this.locations=new WeakMap();this.vaos=[];this.instanceBuffers=[];this.batches=[];
    this.pose=new Float32Array(meta.poseMatrices.landscape);this.identity=new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]);
    this.vertexBuffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,this.vertexBuffer);gl.bufferData(gl.ARRAY_BUFFER,vertices,gl.STATIC_DRAW);
    this.indexBuffer=gl.createBuffer();gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,this.indexBuffer);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.STATIC_DRAW);
    let instanceBytes=0,triangles=0,sourceTriangles=0,sourceRangeInstances=0,visibleRangeInstances=0,sourceVisibleBatchCount=0;
    const sourceIDs=new Set(),visibleIDs=new Set(),visibleHeadIDs=new Set(),visibleFixedIDs=new Set();
    for(let sourceBatchIndex=0;sourceBatchIndex<meta.batches.length;sourceBatchIndex++){
      const sourceBatch=meta.batches[sourceBatchIndex],mesh=meta.meshes[sourceBatch.mesh];
      if(!mesh||sourceBatch.indexCount%3||sourceBatch.indexByteOffset%4||sourceBatch.indexByteOffset<mesh.indexByteOffset||sourceBatch.indexByteOffset+sourceBatch.indexCount*4>mesh.indexByteOffset+mesh.indexCount*4||!sourceBatch.instances.length)throw Error('C1200 batch range mismatch');
      for(const instance of sourceBatch.instances){
        if(typeof instance.visible!=='boolean')throw Error('C1200 instance requires inherited source visible:boolean');
        if(instance.matrix.length!==16||instance.normalMatrix.length!==9||![...instance.matrix,...instance.normalMatrix].every(Number.isFinite))throw Error('Invalid C1200 instance matrix');
        sourceIDs.add(instance.id);
        if(instance.visible){visibleIDs.add(instance.id);(sourceBatch.head?visibleHeadIDs:visibleFixedIDs).add(instance.id);}
      }
      sourceRangeInstances+=sourceBatch.instances.length;sourceTriangles+=sourceBatch.indexCount/3*sourceBatch.instances.length;
      const instances=sourceBatch.instances.filter(instance=>instance.visible);
      // Do not allocate an instance buffer/VAO or submit a draw for a hidden-only batch.
      if(!instances.length)continue;
      sourceVisibleBatchCount++;
      const materialGroups=new Map();
      for(const instance of instances){
        const ranges=product&&product.materialRangesFor?product.materialRangesFor(instance,mesh.id,sourceBatch.role):[];
        for(const range of ranges)if(product.materials&&!product.materials[range.key])throw Error('Unknown C1200 material range key');
        const defaultKey=product?product.materialKeyFor(instance,mesh.id,sourceBatch.role):sourceBatch.role;
        const batchStart=(sourceBatch.indexByteOffset-mesh.indexByteOffset)/12;
        for(const segment of C1200Geometry.materialSegments(ranges,mesh.indexCount/3,batchStart,sourceBatch.indexCount/3,defaultKey)){
          const {key,start,count}=segment,groupKey=key+'@'+start+':'+(start+count),group=materialGroups.get(groupKey)||{materialKey:key,start,count,instances:[]};
          group.instances.push(instance);materialGroups.set(groupKey,group);
        }
      }
      // Material segments with the same ordered instances share one VAO/buffer, not duplicate GPU data.
      const resources=new Map();
      for(const group of materialGroups.values()){
        const materialKey=group.materialKey,batch={...sourceBatch,instances:group.instances,sourceBatchIndex,materialKey,indexByteOffset:sourceBatch.indexByteOffset+group.start*12,indexCount:group.count*3,sourceTriangleStart:(sourceBatch.indexByteOffset-mesh.indexByteOffset)/12+group.start,sourceTriangleCount:group.count};
        const resourceKey=JSON.stringify(group.instances.map(instance=>instance.id));let resource=resources.get(resourceKey);
        if(!resource){
          const packed=new Float32Array(group.instances.length*25);
          group.instances.forEach((instance,i)=>{packed.set(instance.matrix,i*25);packed.set(instance.normalMatrix,i*25+16);});
          const vao=gl.createVertexArray();gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,this.vertexBuffer);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,this.indexBuffer);
          for(const [location,size,offset] of [[0,3,0],[1,3,12],[2,2,24],[10,2,32]]){gl.enableVertexAttribArray(location);gl.vertexAttribPointer(location,size,gl.FLOAT,false,40,mesh.vertexByteOffset+offset);gl.vertexAttribDivisor(location,0);}
          const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,packed,gl.STATIC_DRAW);
          for(let col=0;col<4;col++){const loc=3+col;gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,4,gl.FLOAT,false,100,col*16);gl.vertexAttribDivisor(loc,1);}
          for(let col=0;col<3;col++){const loc=7+col;gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,3,gl.FLOAT,false,100,64+col*12);gl.vertexAttribDivisor(loc,1);}
          resource={vao,buffer};resources.set(resourceKey,resource);instanceBytes+=packed.byteLength;
        }
        this.batches.push(batch);this.vaos.push(resource.vao);this.instanceBuffers.push(resource.buffer);triangles+=batch.indexCount/3*group.instances.length;visibleRangeInstances+=group.instances.length;
      }
    }
    gl.bindVertexArray(null);gl.bindBuffer(gl.ARRAY_BUFFER,null);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,null);
    this.identityNormal=new Float32Array([1,0,0,0,1,0,0,0,1]);
    this.setPose('landscape');
    if(gl.getError()!==gl.NO_ERROR)throw Error('C1200 GPU geometry upload failed');
    this.stats={vertexBytes:meta.vertexBytes,indexBytes:meta.indexBytes,instanceBytes,uniqueInstanceBufferCount:new Set(this.instanceBuffers).size,uniqueVaoCount:new Set(this.vaos).size,gpuBytes:meta.vertexBytes+meta.indexBytes+instanceBytes,sourceBatchCount:meta.batches.length,sourceVisibleBatchCount,visibleBatchCount:this.batches.length,sourceRangeInstances,visibleRangeInstances,sourceMeshInstances:sourceIDs.size,visibleMeshInstances:visibleIDs.size,hiddenMeshInstances:sourceIDs.size-visibleIDs.size,sourceInstanceTriangles:sourceTriangles,drawsPerPass:this.batches.length,instanceTriangles:triangles,passes:{}};
  }
  // Work is bounded by adapter interval count, never by the number of triangles in a run.
  static materialSegments(ranges,triangleCount,batchStart,batchCount,defaultKey){
   if(!Array.isArray(ranges)||ranges.length>4096||![triangleCount,batchStart,batchCount].every(Number.isInteger)||triangleCount<0||batchStart<0||batchCount<=0||batchStart+batchCount>triangleCount||typeof defaultKey!=='string'||!defaultKey)throw Error('Invalid C1200 material segment input');
   const intervals=[];
   for(const range of ranges){
    if(!range||typeof range.key!=='string'||!range.key||!Array.isArray(range.triangles||[])||!Array.isArray(range.ranges||[]))throw Error('Invalid C1200 material range');
    if(intervals.length+(range.triangles||[]).length+(range.ranges||[]).length>4096)throw Error('C1200 adapter interval budget exceeded');
    for(const t of range.triangles||[]){if(!Number.isInteger(t)||t<0||t>=triangleCount)throw Error('C1200 material triangle out of bounds');intervals.push({start:t,end:t+1,key:range.key});}
    for(const run of range.ranges||[]){if(!Array.isArray(run)||run.length!==2||!run.every(Number.isInteger)||run[0]<0||run[1]<=0||run[0]+run[1]>triangleCount)throw Error('C1200 material run out of bounds');intervals.push({start:run[0],end:run[0]+run[1],key:range.key});}
   }
   intervals.sort((a,b)=>a.start-b.start||a.end-b.end);
   const merged=[];
   for(const current of intervals){const previous=merged[merged.length-1];if(previous&&current.start<previous.end&&current.key!==previous.key)throw Error('C1200 overlapping material range');if(previous&&current.key===previous.key&&current.start<=previous.end)previous.end=Math.max(previous.end,current.end);else merged.push({...current});}
   const result=[],batchEnd=batchStart+batchCount;
   const append=(start,end,key)=>{if(end<=start)return;const previous=result[result.length-1];if(previous&&previous.key===key&&previous.start+previous.count===start-batchStart)previous.count+=end-start;else result.push({key,start:start-batchStart,count:end-start});};
   let cursor=batchStart;
   for(const run of merged){const start=Math.max(batchStart,run.start),end=Math.min(batchEnd,run.end);if(end<=start)continue;append(cursor,start,defaultKey);append(start,end,run.key);cursor=end;}
   append(cursor,batchEnd,defaultKey);
   return result;
  }
  setPose(name,tilt=0){
   if(name!=='landscape'||tilt!==0||this.meta.batches.some(b=>b.head!==false))throw Error('C1200 supports only the original static source pose');
   const m=this.meta.poseMatrices.landscape;if(!m||m.length!==16||m.some((v,i)=>v!==this.identity[i]))throw Error('C1200 pose must be identity');
   this.poseName=name;this.signature='source-static';
  }
  draw(program,pass,beforeBatch){
   const gl=this.gl;let locations=this.locations.get(program);
   if(locations===undefined){locations={pose:gl.getUniformLocation(program,'pose'),normal:gl.getUniformLocation(program,'poseNormal')};this.locations.set(program,locations);}
   let submitted=0;
   for(let i=0;i<this.batches.length;i++){
    const batch=this.batches[i];gl.bindVertexArray(this.vaos[i]);gl.frontFace(batch.mirrored?gl.CW:gl.CCW);
    gl.uniformMatrix4fv(locations.pose,false,this.identity);if(locations.normal!==null)gl.uniformMatrix3fv(locations.normal,false,this.identityNormal);
    if(beforeBatch)beforeBatch(batch,batch.sourceBatchIndex);
    gl.drawElementsInstanced(gl.TRIANGLES,batch.indexCount,gl.UNSIGNED_INT,batch.indexByteOffset,batch.instances.length);submitted++;
   }
   gl.frontFace(gl.CCW);gl.bindVertexArray(null);this.stats.passes[pass]=submitted;
  }
}
if(typeof module!=='undefined')module.exports=C1200Geometry;
