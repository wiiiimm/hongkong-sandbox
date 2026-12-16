import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {openCityCatalogue,cityDataURL} from '../city-catalogue.js';
const hash=data=>createHash('sha256').update(data).digest('hex');
const url='http://127.0.0.1:8921/v1/hk/hong-kong/a1/';
const file='city/data/manifest.json';
const manifest=JSON.stringify({crs:'EPSG:2326',origin:[1,2],counts:{buildings:1}});
const entry={schema:'city-catalogue-v1',country:'hk',city:'hong-kong',revision:'a1',audience:'private-preview',crs:'EPSG:2326',verticalDatum:'Hong Kong Principal Datum',origin:[1,2],manifest:file,baseCount:1,manifestSha256:hash(manifest)};
const open=(doc=entry,base=url,data=manifest)=>openCityCatalogue(
 {content:base+'catalogue.json',dataset:{sha256:hash(JSON.stringify(doc))}},
 path=>new Response(path.endsWith(file)?data:JSON.stringify(doc)));
test('preview resolves city paths and keeps the original manifest intact',async()=>{
 assert.deepEqual(await open(),JSON.parse(manifest));
 assert.equal(cityDataURL(file),url+file);
 for(const invalid of ['city/data/../private','https://other/','city/data/%2e%2e/other','city/data//test'])assert.throws(()=>cityDataURL(invalid));
 await openCityCatalogue(null);
 assert.equal(cityDataURL(file),file);
});
test('private, wrong-revision or tampered inputs fail closed',async()=>{
 await assert.rejects(open(entry,url.replace('http://127.0.0.1:8921','https://example.org')));
 await assert.rejects(open({...entry,revision:'b'}));
 await assert.rejects(open({...entry,origin:[0,0]}));
 await assert.rejects(open(entry,url,manifest+' '));
 await assert.rejects(openCityCatalogue({content:url+'catalogue.json',dataset:{sha256:'0'.repeat(64)}},()=>new Response('{}')));
});
