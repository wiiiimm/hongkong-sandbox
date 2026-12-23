import * as THREE from '../vendor/three.module.js';
import * as catalogue from './city-catalogue.js';
import {TileCache} from './tile-cache.js?v=20260913-load2';
import {makeTerrainSampler,ORIGIN} from './geo.js?v=20261223-terrain1';
import {makeTerrain,addTerrainPatch} from './world.js?v=20261223-terrain1';
import {coverage,parentHash} from './terrain-coverage.js';

// Coarse triangles stay allocated. Degenerate only the cells owned by a
// resident refinement, including the irregular triangles at mapped waterways.
// Restoring indices avoids rebuilding the 70 m mesh or changing its normals.
export class TerrainMask {
 constructor(width){
  this.width=width;
  this.owners=new Map();
  this.cuts=new Map();
 }
 trackGrid(geometry){
  this.grid=geometry.index;
  this.offsets=new Int32Array(geometry.attributes.position.count).fill(-1);
  const a=this.grid.array;
  for(let i=0;i<a.length;i+=6)this.offsets[a[i]]=i;
 }
 trackCuts(geometry,cells){
  const count=geometry.attributes.position.count;
  geometry.setIndex(new THREE.BufferAttribute(Uint32Array.from({length:count},(_,i)=>i),1));
  this.cutIndex=geometry.index;
  let start=0;
  for(const [cell,{land}] of cells){
   const length=land.length/3;
   if(length)this.cuts.set(cell,{start,length});
   start+=length;
  }
 }
 change([x,z,X,Z],delta){
  const w=this.width;
  for(let j=z;j<Z;j++){
   let first=Infinity,last=-1;
   for(let i=x;i<X;i++){
    const cell=j*w+i,was=this.owners.get(cell)||0,n=was+delta;
    if(n)this.owners.set(cell,n);else this.owners.delete(cell);
    if(!!was===!!n)continue;
    const offset=this.offsets[cell];
    if(offset>=0){
     if(n)this.grid.array.fill(cell,offset,offset+6);
     else this.grid.array.set([cell,cell+w,cell+1,cell+1,cell+w,cell+w+1],offset);
     first=Math.min(first,offset);last=offset+6;
    }
    const cut=this.cuts.get(cell);
    if(cut){
     const {start,length}=cut;
     for(let k=start;k<start+length;k++)this.cutIndex.array[k]=n?start:k;
     this.cutIndex.needsUpdate=true;
    }
   }
   if(last>=0){
    this.grid.addUpdateRange(first,last-first);
    this.grid.needsUpdate=true;
   }
  }
 }
}

function intersects(a,b,halo=0){
 return a[0]<=b[2]+halo&&a[2]>=b[0]-halo&&a[1]<=b[3]+halo&&a[3]>=b[1]-halo;
}
function boundsFor([x,z,X,Z],g){
 const a=g.bE-ORIGIN[0],b=ORIGIN[1]-g.bN;
 return [a+x*g.aE,b-z*g.aN,a+X*g.aE,b-Z*g.aN];
}
function dispose(root){
 root.removeFromParent();
 const materials=new Set();
 root.traverse(node=>{node.geometry?.dispose();if(node.material)materials.add(node.material);});
 for(const material of materials)material.dispose();
}

export class TerrainStream {
 constructor({data,manifest,water,inspection,profile,fetcher=catalogue.fetchCityData,digest=catalogue.cityDataDigest,index=coverage}){
  const grid=data.meta.georef,baseHash=digest?.('city/data/terrain.json');
  this.mask=new TerrainMask(data.w);
  this.sampler=makeTerrainSampler(data);
  this.root=makeTerrain(data,this.mask);
  this.root.userData.data=data;
  water.attachShoreline(this.root);
  inspection.register(this.root,'terrain');
  const patches=manifest.terrainPatches||[];
  this.rows=patches.map(({url,sha256},id)=>{
   // Unknown revisions are mandatory everywhere. Never guess by file name.
   const hash=digest?.(url)??sha256;
   const cells=(!baseHash||baseHash===parentHash)&&Object.hasOwn(index,hash)?index[hash]:null;
   return {id,url,cells,bounds:cells&&boundsFor(cells,grid)};
  });
  this.dependencies=new Map();
  for(const tile of manifest.tiles){
   // Include the apron around the tile for vegetation jitter and seam samples.
   this.dependencies.set(tile.id,this.inBounds(tile.bounds,70));
  }
  const changed=[];
  this.bytesRead=0;
  this.cache=new TileCache({
   limit:patches.length,concurrency:profile==='mobile'?2:3,abortOnPause:false,
   load:async(id,signal)=>{
    const {url,cells}=this.rows[id];
    const response=await fetcher(url,{signal});
    if(!response.ok)throw Error('Terrain patch HTTP '+response.status);
    const bytes=await response.arrayBuffer();
    signal.throwIfAborted();
    this.bytesRead+=bytes.byteLength;
    const patch=JSON.parse(new TextDecoder().decode(bytes));
    const rect=patch.coarseCells;
    if(!Array.isArray(rect)||rect.length!==4||!rect.every(Number.isInteger)||
       rect[0]<0||rect[1]<0||rect[2]>=data.w||rect[3]>=data.h||rect[0]>=rect[2]||rect[1]>=rect[3]||
       cells&&cells.some((value,i)=>rect[i]!==value))throw Error('Terrain coverage mismatch');
    const root=new THREE.Group();
    try{
     addTerrainPatch(root,patch,data.hydro);
     water.attachShoreline(root);
     return {root,patch,bytes:bytes.byteLength};
    }catch(error){dispose(root);throw error;}
   },
   dispose:entry=>{
    if(entry.root.parent){this.mask.change(entry.patch.coarseCells,-1);changed.push(boundsFor(entry.patch.coarseCells,grid));}
    dispose(entry.root);
   },
   onChange:()=>{
    for(const {root,patch} of this.cache.entries.values()){
     if(root.parent)continue;
     this.mask.change(patch.coarseCells,1);
     this.root.add(root);
     inspection.register(root,'terrain');
     changed.push(boundsFor(patch.coarseCells,grid));
    }
    if(changed.length){
     // Restore manifest order even when neighbours finish out of order.
     data.patches=[...this.cache.entries].sort(([a],[b])=>a-b).map(([,entry])=>entry.patch);
     this.sampler.setPatches(data.patches);
     this.onSurfaceChange?.(changed.splice(0));
    }
    this.onChange?.();
   },
  });
 }
 inBounds(bounds,halo=0){
  return this.rows.filter(row=>!row.bounds||intersects(row.bounds,bounds,halo)).map(row=>row.id);
 }
 around(x,z,r){return this.inBounds([x-r,z-r,x+r,z+r]);}
 plan(ids,x,z){
  const nearby=this.around(x,z,500);
  this.safety={x,z,nearby};
  const wanted=new Set(nearby);
  for(const tile of ids)for(const id of this.dependencies.get(tile))wanted.add(id);
  const cache=this.cache;
  if(wanted.size===cache.wanted.length&&cache.wanted.every(id=>wanted.has(id)))return;
  for(const [id,entry] of cache.entries)if(!wanted.has(id)){
   cache.entries.delete(id);cache.dispose(entry);
  }
  for(const id of cache.errors.keys())if(!wanted.has(id))cache.errors.delete(id);
  cache.plan([...wanted]);
 }
 ready(id){return this.cache.ready(this.dependencies.get(id));}
 readyAt(x,z,r){
  // Most frames stay inside the last planned ring. Only query again near a
  // boundary, or when a still-loading neighbour might be outside this radius.
  const ring=this.safety;
  if(ring&&Math.max(Math.abs(x-ring.x),Math.abs(z-ring.z))+r<=500&&this.cache.ready(ring.nearby))return true;
  return this.cache.ready(this.around(x,z,r));
 }
 waitFor(ids,x,z){
  const deps=ids.flatMap(id=>this.dependencies.get(id));
  if(x!==undefined)deps.push(...this.around(x,z,500));
  return this.cache.waitFor([...new Set(deps)]);
 }
 get stats(){
  const c=this.cache;
  return {total:this.rows.length,wanted:c.wanted.length,loaded:c.entries.size,
   pending:c.wanted.length-c.entries.size-c.errors.size,errors:[...c.errors.keys()],
   loadedBytes:[...c.entries.values()].reduce((n,e)=>n+e.bytes,0),bytesRead:this.bytesRead};
 }
}
