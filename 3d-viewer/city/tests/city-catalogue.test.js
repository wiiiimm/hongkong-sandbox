import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {cityDataURL,fetchCityData,modelAssetURL,openCityCatalogue} from '../city-catalogue.js';

const hash=data=>createHash('sha256').update(data).digest('hex');
const url='http://127.0.0.1:8921/v1/hk/hong-kong/a1/';
const file='city/data/manifest.json', origin=[834500,816500];
const manifest=JSON.stringify({crs:'EPSG:2326',origin,counts:{buildings:1}});
const inventory=JSON.stringify({
 [file]:{sha256:hash(manifest),bytes:manifest.length},
 'city/data/terrain.json':{sha256:hash('terrain'),bytes:7},
 'city/data/x/models/a.glb.gz':{sha256:hash('original'),bytes:8},
 'city/data/x/variants/a.glb.gz':{sha256:hash('variant'),bytes:7},
});
const entry={schema:'city-catalogue-v1',country:'hk',city:'hong-kong',revision:'a1',audience:'private-preview',crs:'EPSG:2326',verticalDatum:'Hong Kong Principal Datum',origin,manifest:file,baseCount:1,manifestSha256:hash(manifest),hashes:'hashes.json',hashesSha256:hash(inventory)};
const open=(doc=entry,base=url,data=manifest,hashes=inventory)=>openCityCatalogue(
 {content:base+'catalogue.json',dataset:{sha256:hash(JSON.stringify(doc))}},
 path=>new Response(path.endsWith(file)?data:path.endsWith('/hashes.json')?hashes:JSON.stringify(doc)));

test('preview resolves city paths and keeps the original manifest intact',async()=>{
 assert.deepEqual(await open(),JSON.parse(manifest));
 assert.equal(cityDataURL(file),url+file);
 for(const invalid of ['city/data/../private','https://other/','city/data/%2e%2e/other','city/data//test'])assert.throws(()=>cityDataURL(invalid));
 await openCityCatalogue(null);
 assert.equal(cityDataURL(file),file);
});
test('private, wrong-revision or tampered inputs fail closed',async()=>{
 const remote=url.replace('http://127.0.0.1:8921','https://example.org');
 await open({...entry,audience:'release'},remote);
 await assert.rejects(open(entry,remote));
 await assert.rejects(open({...entry,revision:'b'}));
 await assert.rejects(open({...entry,origin:[0,0]}));
 await assert.rejects(open(entry,url,manifest+' '));
 await assert.rejects(open(entry,url,manifest,inventory+' '));
 await assert.rejects(openCityCatalogue({content:url+'catalogue.json',dataset:{sha256:'0'.repeat(64)}},()=>new Response('{}')));
});
test('terrain and support requests require inventory integrity and cannot follow redirects',async()=>{
 await open();
 const signal=new AbortController().signal;
 await fetchCityData('city/data/terrain.json',{signal},(path,options)=>{
  assert.equal(path,url+'city/data/terrain.json');
  assert.equal(options.signal,signal);
  assert.equal(options.credentials,'omit');
  assert.equal(options.redirect,'error');
  assert.equal(options.integrity,'sha256-'+Buffer.from(hash('terrain'),'hex').toString('base64'));
 });
 for(const path of ['city/data/missing.json',url+'city/data/terrain.json?v=bad',url.replace('a1/','a2/')+file])
  await assert.rejects(fetchCityData(path),/Missing|Invalid|outside/);
});
test('originals and approved variants must match their revision, bytes and digest',async()=>{
 await open();
 const base=cityDataURL('city/data/x/catalogue.json');
 const original={asset:'models/a.glb.gz',bytes:8,sha256:hash('original')};
 const variant={asset:'variants/a.glb.gz',bytes:7,sha256:hash('variant')};
 for(const item of [original,variant]){
  assert.equal(modelAssetURL(item,base),url+'city/data/x/'+item.asset);
  assert.throws(()=>modelAssetURL({...item,bytes:1},base));
  assert.throws(()=>modelAssetURL({...item,sha256:hash('fake')},base));
  for(const asset of ['../x/'+item.asset,'/another.glb.gz','https://other.example/a.glb.gz',item.asset+'?signed'])
   assert.throws(()=>modelAssetURL({...item,asset},base));
 }
});
test('projected releases display verified model counts without carrying forward government review percentages',async()=>{
 const {bindBuildingProgress}=await import('../building-progress.js');
 const nodes=new Map(),doc={getElementById(id){
  if(!nodes.has(id))nodes.set(id,{addEventListener(){},setAttribute(){}});
  return nodes.get(id);
 }};
 const counts={status:'unavailable',version:3,baseCount:1200,originalCount:35};
 const show=originalCount=>bindBuildingProgress({counts:{buildings:1200}},{doc,originalCount,fetcher:()=>new Response(JSON.stringify(counts))});
 await show(35);
 assert.equal(nodes.get('progress-chip-total').textContent,'1,200');
 assert.equal(nodes.get('progress-chip').textContent,'35');
 assert.equal(nodes.get('progress-values').hidden,true);
 await show(10);
 assert.equal(nodes.get('progress-chip').textContent,'—');
});

test('direct R2 mode signs only indexed paths and keeps integrity on the actual bytes',async()=>{
 const meta={content:url+'catalogue.json',dataset:{sha256:hash(JSON.stringify(entry))}};
 await openCityCatalogue(meta,path=>new Response(path.endsWith(file)?manifest:path.endsWith('/hashes.json')?inventory:JSON.stringify(entry),
   {headers:{'X-City-Downloads':'r2-v1'}}));
 const target='https://'+'a'.repeat(32)+'.r2.cloudflarestorage.com/city-models/hk/hong-kong/releases/a1/city/data/terrain.json?X-Amz-Signature=test';
 const path='city/data/terrain.json';
 let count=0;
 const result=await fetchCityData(path,{},(u,options)=>{
  count++;
  assert.equal(options.redirect,'error');
  assert.equal(options.credentials,'omit');
  if(count===1){
   assert.equal(new URL(u).pathname,'/api/download');
   assert.equal(new URL(u).searchParams.get('path'),new URL(url+path).pathname);
   return Response.json({url:target});
  }
  assert.equal(u,target);
  assert.equal(options.integrity,'sha256-'+createHash('sha256').update('terrain').digest('base64'));
  return new Response('terrain');
 });
 assert.equal(count,2);
 assert.equal(await result.text(),'terrain');
 for(const destination of [target.replace('https:','http:'),target.replace('terrain','other'),
   target.replace('releases','snapshots'),target.replace('cloudflarestorage.com','example.org'),target.split('?')[0]]){
  await assert.rejects(fetchCityData(path,{},()=>Response.json({url:destination})),/Invalid R2/);
 }
 await assert.rejects(fetchCityData(path,{},()=>new Response(null,{status:503})),/unavailable/);
 await openCityCatalogue(null);
});
