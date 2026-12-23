import test from 'node:test';
import assert from 'node:assert/strict';
import {TerrainStream,TerrainMask} from '../terrain-stream.js';
import {parentHash} from '../terrain-coverage.js';
import {makeTerrain} from '../world.js';
import {ORIGIN} from '../geo.js';
import {RegionalDetail} from '../regional.js';
import {Scene} from '../../vendor/three.module.js';

function grid(start,width,height){
 return {w:width,h:2,elev:Array(width*2).fill(height),vegetation:Array(width*2).fill(0),
  meta:{georef:{bE:ORIGIN[0]+start*100,bN:ORIGIN[1],aE:100,aN:-100}}};
}
function fixture({read,digest}={}){
 const data=grid(0,22,5),requests=[];
 const index={a:[0,0,1,1],b:[20,0,21,1]};
 const manifest={terrainPatches:[{url:'a'},{url:'b'}],
  tiles:[{id:'east',bounds:[2000,0,2100,100]},{id:'west',bounds:[0,0,100,100]}]};
 const response=url=>Response.json({...grid(index[url][0],2,url==='a'?12:24),coarseCells:index[url]});
 const stream=new TerrainStream({data,manifest,profile:'mobile',index,
  water:{attachShoreline(){}},inspection:{register(){}},
  digest:digest??(url=>url==='city/data/terrain.json'?parentHash:url),
  fetcher:(url,{signal})=>{requests.push(url);return read?read(url,signal,response):response(url);}});
 return {stream,requests,data};
}

test('only nearby patches load, mask the parent and change the sampler together, then release on travel',async()=>{
 const {stream:s,requests,data}=fixture();
 const coarse=s.root.geometry.index.array,first=coarse.slice(0,6);
 assert.equal(s.sampler.height(20,30),5);
 s.plan(['west'],50,50);
 assert.equal(s.readyAt(30,30,350),false);
 await s.waitFor(['west']);
 assert.equal(s.readyAt(30,30,350),true);
 assert.deepEqual(requests,['a']);
 assert.equal(s.sampler.height(20,30),12);
 assert.equal(s.sampler.height(2050,30),5);
 assert.ok(coarse.slice(0,6).every(i=>i===0));
 let disposed=false;
 s.root.children[0].children[0].geometry.addEventListener('dispose',()=>{disposed=true;});
 s.plan(['east'],2050,50);
 assert.equal(disposed,true);
 assert.deepEqual(coarse.slice(0,6),first);
 assert.equal(s.sampler.height(20,30),5);
 await s.waitFor(['east']);
 assert.equal(s.sampler.height(2050,30),24);
 assert.equal(data.patches.length,1);
 s.plan(['west'],50,50);await s.waitFor(['west']);
 assert.deepEqual(requests,['a','b','a']);
 assert.equal(s.sampler.height(20,30),12);
 assert.equal(s.stats.loaded,1);
 assert.equal(s.stats.pending,0);
 s.cache.close();
 assert.equal(s.sampler.height(20,30),5);
});

test('surface meshes only refresh where terrain changed',async()=>{
 const {stream:s}=fixture(),regional=new RegionalDetail({scene:new Scene(),sampler:s.sampler});
 const tile=x=>({bounds:[x,0,x+20,20],surfaces:[{kind:'pitch',rings:[[[x,0],[x,20],[x+20,0],[x,0]]]}]});
 regional.tiles.set('west',tile(0));regional.tiles.set('east',tile(2000));
 regional.plan(0,0);
 const east=regional.cache.get('east');
 const y=()=>regional.cache.get('west').children[0].geometry.attributes.position.getY(0);
 assert.ok(Math.abs(y()-5.26)<.001);
 s.onSurfaceChange=bounds=>regional.invalidateTerrain(bounds);
 s.plan(['west'],20,20);await s.waitFor(['west']);
 assert.equal(regional.cache.has('west'),false);
 regional.plan(0,0);
 assert.equal(regional.cache.get('east'),east);
 assert.ok(Math.abs(y()-12.26)<.001);
 s.plan(['east'],2050,50);await s.waitFor(['east']);
 regional.plan(0,0);
 assert.ok(Math.abs(y()-5.26)<.001);
 regional.dispose();s.cache.close();
});

test('an obsolete response cannot change terrain after travel',async()=>{
 let finish;
 const {stream:s}=fixture({read:(url,signal,response)=>url==='b'?response(url):
  new Promise(resolve=>{finish=()=>resolve(response(url));})});
 s.plan(['west'],0,0);
 const waiting=s.waitFor(['west']);
 await Promise.resolve();
 s.plan(['east'],2050,0);finish();
 await assert.rejects(waiting,{name:'AbortError'});
 await s.waitFor(['east']);
 assert.equal(s.sampler.height(20,30),5);
 assert.equal(s.stats.loaded,1);
 assert.deepEqual(s.stats.errors,[]);
});

test('failed and mismatched refinements leave the parent intact and can be retried',async()=>{
 let attempt=0;
 const {stream:s}=fixture({read:(url,signal,response)=>{
  attempt++;
  if(attempt===1)return new Response(null,{status:503});
  return response(attempt===2?'b':url);
 }});
 s.plan(['west'],50,50);
 await assert.rejects(s.waitFor(['west']),/503/);
 s.cache.retry();
 await assert.rejects(s.waitFor(['west']),/coverage mismatch/);
 assert.equal(s.sampler.height(20,30),5);
 assert.equal(s.ready('west'),false);
 s.cache.retry();await s.waitFor(['west']);
 assert.equal(s.sampler.height(20,30),12);
});

test('a different parent cannot silently reuse old coverage',async()=>{
 const {stream:s}=fixture({digest:url=>url==='city/data/terrain.json'?'another':url});
 s.plan(['west'],0,0);await s.waitFor(['west']);
 assert.equal(s.stats.loaded,2);
});

test('overlapping owners restore clipped shoreline triangles only after both leave',()=>{
 const data=grid(0,3,5),mask=new TerrainMask(data.w);
 data.hydro={terrainCuts:[{georef:data.meta.georef,cells:[{x:0,z:0,land:[0,5,0,0,5,100,100,5,0]}]}]};
 const root=makeTerrain(data,mask);
 const a=root.children[1].geometry.index.array;
 mask.change([0,0,1,1],1);mask.change([0,0,1,1],1);mask.change([0,0,1,1],-1);
 assert.deepEqual([...a],[0,0,0]);
 mask.change([0,0,1,1],-1);
 assert.deepEqual([...a],[0,1,2]);
});
