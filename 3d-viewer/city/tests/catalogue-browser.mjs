// Use a built viewer on one origin and an independently hosted release on another.
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright');
import assert from 'node:assert/strict';
const viewer=new URL(process.env.CITY_URL||'http://127.0.0.1:4176/city.html');
const browser=await chromium.launch({args:['--enable-webgl','--ignore-gpu-blocklist','--enable-unsafe-swiftshader']});
try{
 // Reject a changed inventory before any scene data is trusted.
 const probe=await browser.newPage();
 await probe.route('**/hashes.json',route=>route.fulfill({body:'{}',headers:{'Access-Control-Allow-Origin':'*'}}));
 await probe.goto(viewer.href);
 await probe.waitForFunction(()=>document.querySelector('#loading-detail')?.textContent.includes('integrity mismatch'));
 assert.equal(await probe.evaluate(()=>!!window.__city),false);
 const pin=await probe.locator('meta[name=city-catalogue]').evaluate(el=>({content:el.content,dataset:{sha256:el.dataset.sha256}}));
 assert.notEqual(new URL(pin.content).origin,viewer.origin);
 await probe.unroute('**/hashes.json');
 await probe.goto(new URL('city/city-catalogue.js',viewer).href);
 await probe.route(url=>url.pathname.endsWith('/city/data/terrain.json'),route=>route.fulfill({body:'{}',headers:{'Access-Control-Allow-Origin':'*'}}));
 await probe.route(url=>url.pathname.endsWith('.glb.gz'),route=>route.fulfill({body:'altered',headers:{'Access-Control-Allow-Origin':'*'}}),{times:1});
 // Decode a real GLB through the renderer. This checks the recorded base, roof,
 // footprint, source identity, translated bounds, geometry and collision buffers.
 const result=await probe.evaluate(async pin=>{
  const {cityDataURL,fetchCityData,openCityCatalogue}=await import('./city-catalogue.js');
  const manifest=await openCityCatalogue(pin);
  const invalid=await fetchCityData('city/data/terrain.json').then(()=>false,()=>true);
  if(!invalid)throw Error('Modified terrain accepted');
  const {prepareModelCatalogue,loadOfficialModel,disposeOfficialModel}=await import('./official-model-assets.js');
  const path=manifest.officialModelCatalogues[0];
  const catalogue=await (await fetchCityData(path)).json();
  const entries=prepareModelCatalogue(catalogue,cityDataURL(path));
  const entry=entries.find(e=>!e.supportDependencies?.length&&!e.activationGroup);
  const [[left,,top],[right,,bottom]]=entry.worldBounds;
  for(const tile of manifest.tiles){
   const [x,z,x2,z2]=tile.bounds;
   if(x>right||z>bottom||x2<left||z2<top)continue;
   const data=await (await fetchCityData(tile.url)).json();
   const row=data.buildings.find(b=>b.uid===entry.uid);
   if(!row)continue;
   const THREE=await import('../vendor/three.module.js');
   const lighting={night:{value:0},activity:{value:new Float32Array(4)},retail:{value:0},elapsed:{value:0},shimmer:{value:0}};
   const rejected=await loadOfficialModel(entry,row,lighting).then(()=>false,()=>true);
   if(!rejected||row.modelGeometry)throw Error('Altered model displaced base geometry');
   const model=await loadOfficialModel(entry,row,lighting);
   const renderer=new THREE.WebGLRenderer({preserveDrawingBuffer:true});
   renderer.setSize(320,320);
   const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(50,1,.1,10000);
   const center=model.bounds.getCenter(new THREE.Vector3()),extent=model.bounds.getSize(new THREE.Vector3()).length();
   camera.position.set(.8,.65,1).multiplyScalar(extent).add(center);
   camera.lookAt(center);
   scene.add(model.group,new THREE.HemisphereLight(0xffffff,0x888888,2));model.group.visible=true;
   renderer.render(scene,camera);
   const gl=renderer.getContext(),pixels=new Uint8Array(320*320*4);
   gl.readPixels(0,0,320,320,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
   let visiblePixels=0;
   for(let i=0;i<pixels.length;i+=4)if(pixels[i]||pixels[i+1]||pixels[i+2])visiblePixels++;
   renderer.dispose();
   const info={uid:row.uid,visiblePixels,triangles:model.record.modelGeometry.triangles,source:model.record.modelSource.sha256};
   disposeOfficialModel(model);
   return info;
  }
  throw Error('Missing base row for '+entry.uid);
 },pin);
 assert.ok(result.triangles>0&&result.visiblePixels>100);
 console.log('Rejected altered inventory, terrain and GLB. Rendered original on retry',result);
 await probe.close();

 if(!process.argv.includes('--integrity-only'))for(const [width,place] of [[1200,'pengchau'],[390,'ngongping']]){
  const mobile=width<760;
  const page=await browser.newPage({deviceScaleFactor:0.55,isMobile:mobile,hasTouch:mobile,viewport:{width,height:680},reducedMotion:'reduce'});
  const errors=[],remote=[],root=new URL('.',pin.content).href;
  const storage='/city-models/hk/hong-kong/releases/'+new URL(root).pathname.split('/').at(-2)+'/city/data/';
  const direct=u=>u.protocol==='https:'&&/^[0-9a-f]{32}\.r2\.cloudflarestorage\.com$/.test(u.host)&&
   u.pathname.startsWith(storage)&&u.searchParams.has('X-Amz-Signature');
  const resolver=u=>u.origin===new URL(root).origin&&u.pathname==='/api/download';
  page.on('pageerror',error=>errors.push(error.message.replace(/\?[^\s]*/g,'[query omitted]')));
  page.on('request',request=>{
   const url=new URL(request.url());
   if(url.href.startsWith(root)||direct(url))remote.push(url.pathname);
   else if(url.pathname.includes('/city/data/'))errors.push('Unexpected city origin '+url.origin+url.pathname);
  });
  page.on('response',r=>{
   const u=new URL(r.url());
   if((r.url().startsWith(root)||direct(u)||resolver(u)||u.origin===viewer.origin)&&!r.ok()&&r.status()!==304)
    errors.push(r.status()+' '+u.origin+u.pathname);
  });
  const url=new URL(viewer);url.searchParams.set('district',place);
  await page.goto(url.href);
  page.on('pageerror',error=>console.error(error.name,error.message.split('?')[0]));
  await page.waitForFunction(()=>{
   const s=window.__city?.state;
   return s?.stream.pending===0&&!s.loadingTravel&&!s.travelling&&s.models.catalogues>0;
  },null,{timeout:480000});
  const {stream,models,place:arrived}=await page.evaluate(()=>window.__city.state);
  assert.equal(arrived,place);
  assert.equal(models.nearbyOnly,true);
  assert.ok(stream.wanted<=(models.profile==='mobile'?12:24));
  assert.ok(models.skyline<=(models.profile==='mobile'?256:512));
  await page.locator('#progress-open').click();
  const near=page.locator('#model-nearby');
  assert.equal(await near.isChecked(),true);
  await near.uncheck();
  assert.equal(await page.evaluate(()=>window.__city.state.models.nearbyOnly),false);
  await near.check();
  assert.equal(await page.evaluate(()=>window.__city.state.models.nearbyOnly),true);
  await page.locator('#progress-close').click();
  assert.ok(stream.forms>0&&stream.wanted>0&&stream.loaded===stream.wanted);
  assert.deepEqual([...errors,...stream.errors,...models.errors],[]);
  if(mobile)assert.equal(models.profile,'mobile');
  for(const part of ['/tiles/','/activity/','/official-models/','/terrain.json'])assert.ok(remote.some(name=>name.includes(part)),part);
  const {terrain}=stream;
  assert.ok(terrain.loaded>0&&terrain.loaded===terrain.wanted&&terrain.loaded<terrain.total);
  assert.ok(terrain.loadedBytes>0&&terrain.bytesRead>=terrain.loadedBytes);
  console.log({place,width,tiles:stream.loaded,forms:stream.forms,profile:models.profile,terrain});
  if(!mobile){
   // Reuse the same scene. A new district must release the previous surface,
   // then restore the original patch set when returning.
   for(const destination of ['ngongping',place]){
    await page.locator('.district[data-place="'+destination+'"]').evaluate(button=>button.click());
    await page.waitForFunction(target=>{
     const s=window.__city.state;
     return s.place===target&&!s.travelling&&!s.loadingTravel&&!s.stream.pending&&s.stream.forms>0;
    },destination,{timeout:420000});
    const next=await page.evaluate(()=>window.__city.state.stream);
    assert.deepEqual([...errors,...next.errors],[]);
    assert.equal(next.loaded,next.wanted);
    assert.equal(next.terrain.loaded,next.terrain.wanted);
    assert.ok(next.terrain.bytesRead>next.terrain.loadedBytes);
    console.log({destination,terrain:next.terrain});
   }
  }
  await page.close();
 }
}finally{await browser.close();}
