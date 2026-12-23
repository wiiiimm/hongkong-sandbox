import * as THREE from '../vendor/three.module.js';

// Render-only envelopes. Never add them to the building index, collision,
// picking, or shadow passes. No downloads or fabricated heights.
export class DistantSkyline {
 constructor(parent, limit) {
  this.mesh=new THREE.InstancedMesh(new THREE.BoxGeometry(),new THREE.MeshLambertMaterial({color:0xb7b7ad}),limit);
  this.mesh.name='Distant building envelopes';
  this.mesh.count=0;
  this.mesh.frustumCulled=false; // Cull individual boxes in the bounded spatial query.
  this.mesh.raycast=()=>{};
  parent.add(this.mesh);
  this.matrix=new THREE.Matrix4();
 }
 update(index,frustum,eye,stream) {
  const mesh=this.mesh;
  mesh.count=0;
  if(!index)return;
  const tiles=stream.cache.wanted.filter(id=>stream.cache.entries.has(id)).map(id=>stream.meta.get(id).bounds);
  const eligible=({box,entry})=>{
   const {min:a,max:b}=box;
   const height=b.y-a.y, width=b.x-a.x, depth=b.z-a.z;
   if(height<30||width<2||depth<2||Math.max(width,depth)>150||stream.infrastructureBuildingUids.has(entry.uid))return false;
   // Broad podiums, visible close-ups, and overlapping base tiles would make
   // a box misleading. Let the real geometry own those locations.
   const distance=box.distanceToPoint(eye);
   return distance>=Math.max(2800,12*Math.max(width,depth,height)) &&
    !tiles.some(([x,z,X,Z])=>a.x<=X&&b.x>=x&&a.z<=Z&&b.z>=z);
  };
  const {rows}=index.query(frustum,eye,{eligible,maxCandidates:mesh.instanceMatrix.count,maxNodes:1024});
  for(const {box:{min:a,max:b}} of rows){
   this.matrix.makeScale(b.x-a.x,b.y-a.y,b.z-a.z);
   this.matrix.setPosition((a.x+b.x)/2,(a.y+b.y)/2,(a.z+b.z)/2);
   mesh.setMatrixAt(mesh.count++,this.matrix);
  }
  mesh.visible=mesh.count>0;
  mesh.instanceMatrix.needsUpdate=true;
 }
 dispose(){
  this.mesh.removeFromParent();this.mesh.dispose();this.mesh.geometry.dispose();this.mesh.material.dispose();
 }
}
