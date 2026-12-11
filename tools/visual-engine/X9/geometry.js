'use strict';
// Raw payload: one Float32 p3/n3/UV2 block, then one Uint32 LOCAL-index block.
// Preserve every source mesh; inherited source Visibility filters only GPU instances.
// Main, self-shadow, directional and contact depth all use this same draw route.
class X9Geometry {
  constructor(gl,meta,raw,product=null) {
    if(meta.version!==1||meta.stride!==32)throw Error('Unsupported X9 geometry contract');
    if(raw.byteLength!==meta.vertexBytes+meta.indexBytes||meta.vertexBytes!==meta.vertexCount*32||meta.indexBytes!==meta.indexCount*4)throw Error('X9 payload byte count mismatch');
    const vertices=new Float32Array(raw,0,meta.vertexBytes/4),indices=new Uint32Array(raw,meta.vertexBytes,meta.indexCount);
    for(let i=0;i<vertices.length;i++)if(!Number.isFinite(vertices[i]))throw Error('Non-finite X9 vertex');
    for(const mesh of meta.meshes){
      if(mesh.vertexByteOffset%32||mesh.indexByteOffset%4||mesh.vertexByteOffset<0||mesh.indexByteOffset<0||mesh.vertexByteOffset+mesh.vertexCount*32>meta.vertexBytes||mesh.indexByteOffset+mesh.indexCount*4>meta.indexBytes)throw Error('X9 mesh range out of bounds');
      for(let i=mesh.indexByteOffset/4,end=i+mesh.indexCount;i<end;i++)if(indices[i]>=mesh.vertexCount)throw Error('X9 index is not mesh local');
    }
    this.gl=gl;this.meta=meta;this.product=product;this.locations=new WeakMap();this.vaos=[];this.instanceBuffers=[];this.batches=[];
    this.pose=new Float32Array(meta.poseMatrices.landscape);this.identity=new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]);
    this.vertexBuffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,this.vertexBuffer);gl.bufferData(gl.ARRAY_BUFFER,vertices,gl.STATIC_DRAW);
    this.indexBuffer=gl.createBuffer();gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,this.indexBuffer);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.STATIC_DRAW);
    let instanceBytes=0,triangles=0,sourceTriangles=0,sourceRangeInstances=0,visibleRangeInstances=0,sourceVisibleBatchCount=0;
    const sourceIDs=new Set(),visibleIDs=new Set(),visibleHeadIDs=new Set(),visibleFixedIDs=new Set();
    for(let sourceBatchIndex=0;sourceBatchIndex<meta.batches.length;sourceBatchIndex++){
      const sourceBatch=meta.batches[sourceBatchIndex],mesh=meta.meshes[sourceBatch.mesh];
      if(!mesh||sourceBatch.indexCount%3||sourceBatch.indexByteOffset%4||sourceBatch.indexByteOffset<mesh.indexByteOffset||sourceBatch.indexByteOffset+sourceBatch.indexCount*4>mesh.indexByteOffset+mesh.indexCount*4||!sourceBatch.instances.length)throw Error('X9 batch range mismatch');
      for(const instance of sourceBatch.instances){
        if(typeof instance.visible!=='boolean')throw Error('X9 instance requires inherited source visible:boolean');
        if(instance.matrix.length!==16||instance.normalMatrix.length!==9||![...instance.matrix,...instance.normalMatrix].every(Number.isFinite))throw Error('Invalid X9 instance matrix');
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
        const split=new Map();
        for(const range of ranges){
          if(product.materials&&!product.materials[range.key])throw Error('Unknown X9 material range key');
          const selected=X9Geometry.materialSelection(range,mesh.indexCount/3);
          for(let t=0;t<sourceBatch.indexCount/3;t++)if(selected.has((sourceBatch.indexByteOffset-mesh.indexByteOffset)/12+t)){const prev=split.get(t);if(prev&&prev!==range.key)throw Error('X9 overlapping material range');split.set(t,range.key);}
        }
        let start=0;
        while(start<sourceBatch.indexCount/3){const defaultKey=product?product.materialKeyFor(instance,mesh.id,sourceBatch.role):sourceBatch.role;const key=split.get(start)||defaultKey;let end=start+1;while(end<sourceBatch.indexCount/3&&(split.get(end)||defaultKey)===key)end++;const groupKey=key+'@'+start+':'+end,group=materialGroups.get(groupKey)||{materialKey:key,start,count:end-start,instances:[]};group.instances.push(instance);materialGroups.set(groupKey,group);start=end;}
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
          for(const [location,size,offset] of [[0,3,0],[1,3,12],[2,2,24]]){gl.enableVertexAttribArray(location);gl.vertexAttribPointer(location,size,gl.FLOAT,false,32,mesh.vertexByteOffset+offset);gl.vertexAttribDivisor(location,0);}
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
    if(gl.getError()!==gl.NO_ERROR)throw Error('X9 GPU geometry upload failed');
    this.stats={vertexBytes:meta.vertexBytes,indexBytes:meta.indexBytes,instanceBytes,uniqueInstanceBufferCount:new Set(this.instanceBuffers).size,uniqueVaoCount:new Set(this.vaos).size,gpuBytes:meta.vertexBytes+meta.indexBytes+instanceBytes,sourceBatchCount:meta.batches.length,sourceVisibleBatchCount,visibleBatchCount:this.batches.length,sourceRangeInstances,visibleRangeInstances,sourceMeshInstances:sourceIDs.size,visibleMeshInstances:visibleIDs.size,hiddenMeshInstances:sourceIDs.size-visibleIDs.size,sourceInstanceTriangles:sourceTriangles,drawsPerPass:this.batches.length,instanceTriangles:triangles,passes:{}};
  }
  static materialSelection(range,triangleCount){
    if(typeof range.key!=='string'||!range.key||!Array.isArray(range.triangles||[])||!Array.isArray(range.ranges||[]))throw Error('Invalid X9 material range');
    const selected=new Set();
    for(const t of range.triangles||[]){if(!Number.isInteger(t)||t<0||t>=triangleCount)throw Error('X9 material triangle out of bounds');selected.add(t);}
    for(const run of range.ranges||[]){
      if(!Array.isArray(run)||run.length!==2||!run.every(Number.isInteger)||run[0]<0||run[1]<=0||run[0]+run[1]>triangleCount)throw Error('X9 material run out of bounds');
      for(let t=run[0];t<run[0]+run[1];t++)selected.add(t);
    }
    return selected;
  }
  setPose(name,tilt=0){
    if(name!=='landscape'||tilt!==0||this.meta.batches.some(b=>b.head!==false))throw Error('X9 supports only the original static source pose');
    const m=this.meta.poseMatrices.landscape;
    if(!m||m.length!==16||m.some((v,i)=>v!==this.identity[i]))throw Error('X9 pose must be identity');
    this.poseName=name;this.signature='source-static';
  }
  draw(program,pass,beforeBatch){
    const gl=this.gl;let locations=this.locations.get(program);
    if(locations===undefined){locations={pose:gl.getUniformLocation(program,'pose'),normal:gl.getUniformLocation(program,'poseNormal')};this.locations.set(program,locations);}
    let submitted=0;
    for(let i=0;i<this.batches.length;i++){
      const batch=this.batches[i];gl.bindVertexArray(this.vaos[i]);gl.frontFace(batch.mirrored?gl.CW:gl.CCW);
      gl.uniformMatrix4fv(locations.pose,false,this.identity);
      if(locations.normal!==null)gl.uniformMatrix3fv(locations.normal,false,this.identityNormal);
      if(beforeBatch)beforeBatch(batch,batch.sourceBatchIndex);
      gl.drawElementsInstanced(gl.TRIANGLES,batch.indexCount,gl.UNSIGNED_INT,batch.indexByteOffset,batch.instances.length);submitted++;
    }
    gl.frontFace(gl.CCW);gl.bindVertexArray(null);this.stats.passes[pass]=submitted;
  }
}
if(typeof module!=='undefined')module.exports=X9Geometry;
