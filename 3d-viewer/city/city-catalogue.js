import {sha256Hex} from './sha256.js';

let root;
export function cityDataURL(path){
 if(!root)return path;
 if(!/^city\/data\/[A-Za-z0-9._/-]+$/.test(path)||path.split('/').some(s=>!s||s==='.'||s==='..'))throw Error('Invalid city data path');
 return new URL(path,root).href;
}

async function verifiedJSON(url,hash,fetcher){
 if(!/^[a-f0-9]{64}$/.test(hash))throw Error('Missing catalogue integrity pin');
 const response=await fetcher(url,{redirect:'error',credentials:'omit'});
 if(!response.ok)throw Error('Catalogue HTTP '+response.status);
 const bytes=new Uint8Array(await response.arrayBuffer());
 if(await sha256Hex(bytes)!==hash)throw Error('Catalogue integrity mismatch');
 return JSON.parse(new TextDecoder().decode(bytes));
}

// Provisioned in the page by the build. No URL parameter can select a data source.
export async function openCityCatalogue(meta,fetcher=fetch){
 root=undefined;
 if(!meta)return null;
 const url=new URL(meta.content);
 const local=['localhost','127.0.0.1','[::1]'].includes(url.hostname);
 if((url.protocol!=='https:'&&!(local&&url.protocol==='http:'))||url.username||url.password||url.search||url.hash)
  throw Error('Unsafe catalogue origin');
 const entry=await verifiedJSON(url.href,meta.dataset.sha256,fetcher);
 if(entry.schema!=='city-catalogue-v1'||entry.country!=='hk'||entry.city!=='hong-kong'||
    entry.crs!=='EPSG:2326'||entry.verticalDatum!=='Hong Kong Principal Datum'||
    !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(entry.revision)||
    !url.pathname.endsWith('/v1/hk/hong-kong/'+entry.revision+'/catalogue.json')||
    entry.manifest!=='city/data/manifest.json'||
    !(entry.audience==='release'||(local&&entry.audience==='private-preview')))
  throw Error('Incompatible city catalogue');
 const manifest=await verifiedJSON(new URL(entry.manifest,url).href,entry.manifestSha256,fetcher);
 if(manifest.crs!==entry.crs||JSON.stringify(manifest.origin)!==JSON.stringify(entry.origin)||
    manifest.counts?.buildings!==entry.baseCount)throw Error('City manifest mismatch');
 root=new URL('.',url);
 return manifest;
}
