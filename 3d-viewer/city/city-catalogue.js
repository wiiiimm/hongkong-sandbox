import {sha256Hex} from './sha256.js';

const digest=/^[a-f0-9]{64}$/;
const localHost=url=>['localhost','127.0.0.1','[::1]'].includes(url.hostname);
let release;

export function catalogueURL(value){
 const url=new URL(value);
 if((url.protocol!=='https:'&&!(localHost(url)&&url.protocol==='http:'))||
    url.username||url.password||url.href!==url.origin+url.pathname||
    !/^\/(?:[A-Za-z0-9._-]+\/)*v1\/hk\/hong-kong\/[a-z0-9]+(?:-[a-z0-9]+)*\/catalogue\.json$/.test(url.pathname))
  throw Error('Unsafe catalogue URL');
 return url;
}

export function releasedOriginalCount(){return release?.originalCount;}
export function cityDataDigest(path){return release&&inventoryItem(cityDataURL(path)).sha256;}

export function cityDataURL(path){
 if(!release)return path;
 if(typeof path!=='string'||!/^city\/data\/[A-Za-z0-9._/-]+$/.test(path)||path.split('/').some(s=>!s||s==='.'||s==='..'))
  throw Error('Invalid city data path');
 return release.root+path;
}

function inventoryItem(url){
 if(!url.startsWith(release.root))throw Error('Asset outside pinned revision');
 const path=url.slice(release.root.length), item=release.hashes[path];
 if(cityDataURL(path)!==url||!item||!digest.test(item.sha256)||!Number.isSafeInteger(item.bytes)||item.bytes<=0)
  throw Error('Missing city asset integrity record for '+path);
 return item;
}

// Fetch integrity covers the decoded response bytes, including compressed JSON
// served with HTTP Content-Encoding. GLBs are stored and served as raw .gz.
export async function fetchCityData(input,options={},fetcher=fetch){
 if(!release)return fetcher(input,options);
 const url=input.startsWith('city/data/')?cityDataURL(input):input;
 const {sha256}=inventoryItem(url);
 const integrity='sha256-'+btoa(String.fromCharCode(...sha256.match(/../g).map(byte=>parseInt(byte,16))));
 let target=url;
 if(release.direct&&url!==release.root+'city/data/manifest.json'){
  const path=new URL(url).pathname;
  const resolver=new URL('/api/download',release.root);
  resolver.searchParams.set('resolve','1');
  resolver.searchParams.set('path',path);
  const response=await fetcher(resolver.href,{signal:options.signal,credentials:'omit',redirect:'error'});
  if(!response.ok)throw Error('Download URL unavailable (HTTP '+response.status+')');
  const signed=new URL((await response.json()).url);
  const revision=release.root.split('/').at(-2);
  const expected='/city-models/hk/hong-kong/releases/'+revision+'/'+url.slice(release.root.length);
  if(signed.protocol!=='https:'||signed.username||signed.password||signed.port||signed.hash||
     !/^[a-f0-9]{32}\.r2\.cloudflarestorage\.com$/.test(signed.hostname)||
     signed.pathname!==expected||!signed.searchParams.has('X-Amz-Signature'))throw Error('Invalid R2 download URL');
  target=signed.href;
 }
 return fetcher(target,{...options,integrity,credentials:'omit',redirect:'error'});
}

export function modelAssetURL(entry,catalogue){
 const url=new URL(entry.asset,catalogue);
 if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.origin!==new URL(catalogue).origin)
  throw Error('Model assets must share catalogue origin');
 if(release){
  if(!/^[A-Za-z0-9._/-]+\.glb\.gz$/.test(entry.asset)||entry.asset.split('/').some(s=>!s||s==='.'||s==='..'))
   throw Error('Invalid model asset path');
  const item=inventoryItem(url.href);
  if(item.sha256!==entry.sha256||item.bytes!==entry.bytes)throw Error('Model inventory mismatch');
 }else url.searchParams.set('v',entry.sha256);
 return url.href;
}

async function verifiedJSON(url,hash,fetcher,onVerified){
 if(!digest.test(hash))throw Error('Missing catalogue integrity pin');
 const response=await fetcher(url,{redirect:'error',credentials:'omit'});
 if(!response.ok)throw Error('Catalogue HTTP '+response.status);
 const bytes=new Uint8Array(await response.arrayBuffer());
 if(await sha256Hex(bytes)!==hash)throw Error('Catalogue integrity mismatch');
 onVerified?.(response);
 return JSON.parse(new TextDecoder().decode(bytes));
}

// Provisioned in the page by the build. No URL parameter can select a data source.
export async function openCityCatalogue(meta,fetcher=fetch){
 release=undefined;
 if(!meta)return null;
 const url=catalogueURL(meta.content);
 let direct=false;
 const entry=await verifiedJSON(url.href,meta.dataset.sha256,fetcher,response=>{
  direct=response.headers.get('X-City-Downloads')==='r2-v1';
 });
 if(entry.schema!=='city-catalogue-v1'||entry.country!=='hk'||entry.city!=='hong-kong'||
    entry.crs!=='EPSG:2326'||entry.verticalDatum!=='Hong Kong Principal Datum'||
    JSON.stringify(entry.origin)!=='[834500,816500]'||!Number.isSafeInteger(entry.baseCount)||entry.baseCount<=0||
    entry.revision!==url.pathname.split('/').at(-2)||entry.manifest!=='city/data/manifest.json'||entry.hashes!=='hashes.json'||
    !(entry.audience==='release'||(localHost(url)&&entry.audience==='private-preview')))
  throw Error('Incompatible city catalogue');
 const root=new URL('.',url).href;
 const [manifest,hashes]=await Promise.all([
  verifiedJSON(root+entry.manifest,entry.manifestSha256,fetcher),
  verifiedJSON(root+entry.hashes,entry.hashesSha256,fetcher),
 ]);
 if(manifest.crs!==entry.crs||JSON.stringify(manifest.origin)!==JSON.stringify(entry.origin)||
    manifest.counts?.buildings!==entry.baseCount||hashes[entry.manifest]?.sha256!==entry.manifestSha256)
  throw Error('City manifest mismatch');
 release={root,hashes,direct,originalCount:entry.originalCount};
 return manifest;
}
