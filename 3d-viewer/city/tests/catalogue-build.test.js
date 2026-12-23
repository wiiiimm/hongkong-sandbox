import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const builder=fileURLToPath(new URL('../../scripts/build-catalogue-viewer.mjs',import.meta.url));
const url='https://cdn.example.org/v1/hk/hong-kong/a1/catalogue.json';
const digest='a'.repeat(64);
const build=(out,env)=>execFileSync(process.execPath,[builder,out],{env,stdio:'pipe'});

test('environment-pinned static site includes both entry points without a bundled catalogue or tooling',async t=>{
 const root=await mkdtemp(join(tmpdir(),'catalogue-build-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const out=join(root,'site');
 build(out,{CITY_CATALOGUE_URL:url,CITY_CATALOGUE_SHA256:digest});
 const html=await readFile(join(out,'city.html'),'utf8');
 assert.ok(html.includes(`content="${url}" data-sha256="${digest}"`));
 assert.doesNotMatch(html,/href="city\/data\//);
 for(const file of ['index.html','main.js','sw.js','manifest.webmanifest','city/app.js','city/city-catalogue.js','city/building-bake-worker.js','data/models/hiker-adventurer.glb','vendor/three.module.js'])
  assert.ok((await stat(join(out,file))).isFile(),file);
 for(const file of ['city/data','city/tests','scripts','city/source-bound-basic-geometry-private.js','modelling-effort-comparison.html'])
  await assert.rejects(stat(join(out,file)),{code:'ENOENT'});
 assert.throws(()=>build(out,{CITY_CATALOGUE_URL:url,CITY_CATALOGUE_SHA256:digest}),/EEXIST/);
});

test('partial pins, signed URLs, non-TLS remote URLs and deployed private origins fail before copying',async()=>{
 const env={CITY_CATALOGUE_URL:url,CITY_CATALOGUE_SHA256:digest};
 for(const change of [{CITY_CATALOGUE_URL:undefined},{CITY_CATALOGUE_SHA256:undefined},{CITY_CATALOGUE_URL:url+'?secret=1'},{CITY_CATALOGUE_URL:url.replace('https:','http:')},{VERCEL:'1',CITY_CATALOGUE_URL:url.replace('cdn.example.org','localhost')}])
  assert.throws(()=>build(join(tmpdir(),'unused-catalogue-destination'),{...env,...change}),/Expected catalogue|Unsafe catalogue|public catalogue/);
});
