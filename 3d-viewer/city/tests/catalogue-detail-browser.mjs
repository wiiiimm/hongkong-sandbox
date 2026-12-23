// Exercise fallback, Retry and real model visibility on the Ngong Ping release.
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)('playwright');
const viewer=new URL(process.env.CITY_URL||'http://127.0.0.1:4176/city.html');
viewer.searchParams.set('district','ngongping');
const uid='landsd/337237:0';
const browser=await chromium.launch({args:['--enable-webgl','--ignore-gpu-blocklist','--enable-unsafe-swiftshader']});
try{
 const page=await browser.newPage({viewport:{width:960,height:680},deviceScaleFactor:0.6,reducedMotion:'reduce'});
 page.setDefaultTimeout(360000);
 const errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 // Test-only scene access, following official-models-browser.mjs. The viewer
 // handles catalogues, tile loading, selection, retry, rendering and placement.
 await page.route('**/city/app.js*',async route=>{
  const response=await route.fetch();
  await route.fulfill({response,body:await response.text()+'\nObject.defineProperty(window,"review",{get:()=>({stream,officialModels,visitBuilding,camera,controls,renderer,THREE,controlSheet,sampler})});'});
 });
 await page.goto(viewer.href);
 await page.waitForFunction(()=>window.__city?.ready&&!window.__city.state.loadingTravel&&!window.__city.state.stream.pending);
 const asset=await page.evaluate(async uid=>{
  const {cityDataURL}=await import('/city/city-catalogue.js');
  const {stream,officialModels}=window.review;
  const ok=await officialModels.loadCatalogue(cityDataURL('city/data/official-models/government-lantau-remaining-11-20260916/catalogue.json'));
  if(!ok||!stream.getLoadedBuilding(uid))throw Error('Missing Ngong Ping detail or base row');
  return officialModels.models.get(uid).assetURL;
 },uid);
 console.log('Loaded remote base and catalogue',uid,asset);
 assert.notEqual(new URL(asset).origin,viewer.origin);
 const logical=new URL(asset);
 const r2Path=logical.pathname.replace(/^\/v1\/hk\/hong-kong\/([^/]+)\//,'/city-models/hk/hong-kong/releases/$1/');
 const isAsset=url=>url.href===asset||(
  url.protocol==='https:'&&/^[a-f0-9]{32}\.r2\.cloudflarestorage\.com$/.test(url.host)&&
  url.pathname===r2Path&&url.searchParams.has('X-Amz-Signature'));
 await page.route(isAsset,route=>route.fulfill({body:'altered',headers:{'Access-Control-Allow-Origin':'*'}}));
 await page.evaluate(uid=>window.review.visitBuilding(window.review.stream.getLoadedBuilding(uid)),uid);
 await page.waitForFunction(uid=>window.review.officialModels.cache.errors.has(uid),uid);
 assert.equal(await page.evaluate(uid=>window.__city.state.selectedId===uid&&!window.review.stream.getLoadedBuilding(uid).modelGeometry,uid),true);
 console.log('Retained base after failed integrity check');
 await page.unroute(isAsset);
 await page.locator('#stream-retry').click();
 await page.waitForFunction(uid=>window.review.stream.detailedModels.get(uid)?.active&&document.querySelector('#building-height-label').textContent==='OUTLINE HEIGHT',uid);
 const proof=await page.evaluate(async uid=>{
  const {stream,renderer,THREE,camera,controls,controlSheet,sampler}=window.review;
  const model=stream.detailedModels.get(uid),centre=model.bounds.getCenter(new THREE.Vector3());
  controls.target.copy(centre);camera.position.copy(centre).add(new THREE.Vector3(29,48,41));controls.update();
  controlSheet.close({restoreFocus:false});
  await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  const ray=new THREE.Raycaster();
  let hits=0;
  for(let i=-6;i<=6;i++)for(let j=-6;j<=6;j++){
   ray.setFromCamera({x:i/10,y:j/10},camera);
   const hit=ray.intersectObjects(stream.pickMeshes(ray.ray),false)[0];
   if(hit&&stream.featureAt(hit)?.uid===uid)hits++;
  }
  const compiled=model.meshes.some(mesh=>[].concat(mesh.material).some(m=>renderer.properties.get(m).uniforms?.uCityNight===stream.lighting.night));
  return {uid,visible:model.group.visible,compiled,hits,triangles:model.entry.triangles,ground:sampler.height(centre.x,centre.z),bounds:model.entry.worldBounds};
 },uid);
 console.log(proof);
 assert.ok(proof.visible&&proof.compiled&&proof.hits>0&&Number.isFinite(proof.ground));
 assert.deepEqual(errors,[]);
 if(process.env.CITY_SCREENSHOT)await page.screenshot({path:process.env.CITY_SCREENSHOT});
}finally{await browser.close();}
