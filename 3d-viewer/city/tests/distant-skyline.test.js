import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../vendor/three.module.js';
import {ModelSpatialIndex} from '../model-spatial-index.js';
import {DistantSkyline} from '../distant-skyline.js';
import {CityStreaming} from '../streaming.js';

function lookNorth(){
 const camera=new THREE.PerspectiveCamera(50,1,1,30000);
 camera.position.set(0,50,0);camera.lookAt(0,50,-1000);camera.updateMatrixWorld();
 return camera;
}

test('a bounded skyline uses only distant visible envelopes and yields to a loaded base tile',()=>{
 const model=(uid,z)=>[uid,{uid,worldBounds:[[-10,0,z],[10,100,z+20]]}];
 const index=new ModelSpatialIndex(new Map([model('near',-100),model('behind',4000),model('far',-4000),model('far2',-4100)]));
 const parent=new THREE.Group(),skyline=new DistantSkyline(parent,1);
 const camera=lookNorth(),frustum=new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
 const stream={infrastructureBuildingUids:new Set(),cache:{wanted:['far'],entries:new Map()},meta:new Map([['far',{bounds:[-500,-5000,500,-3000]}]])};
 const update=()=>skyline.update(index,frustum,camera.position,stream);
 update();
 assert.equal(skyline.mesh.count,1);
 const matrix=new THREE.Matrix4();skyline.mesh.getMatrixAt(0,matrix);
 assert.ok(matrix.elements[14]<-3900);assert.equal(matrix.elements[5],100);
 assert.equal(skyline.mesh.castShadow,false);
 stream.cache.entries.set('far',{});update();assert.equal(skyline.mesh.count,0);
 stream.cache.wanted=[];update();assert.equal(skyline.mesh.count,1);
 skyline.dispose();assert.equal(parent.children.length,0);
});

test('camera-aware base tiles preserve the safety ring on reversal and skip the opposite direction',()=>{
 const tile=(id,z)=>({id,bounds:[-100,z-100,100,z+100],centre:[0,z]});
 const camera=lookNorth();
 const stream=new CityStreaming({manifest:{tiles:[tile('local',300),tile('north',-1800),tile('south',1800)]},scene:new THREE.Scene(),viewProfile:'mobile'});
 stream.setLoadingPaused(true);
 assert.deepEqual(stream.plan(0,0,3200,camera),['local','north']);
 camera.lookAt(0,50,1000);
 assert.deepEqual(stream.plan(0,0,3200,camera),['local','south']);
 assert.deepEqual(stream.plan(0,0,3200),['local']);
 stream.cache.close();
});
