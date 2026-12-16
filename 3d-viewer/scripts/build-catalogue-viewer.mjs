// Standalone preview. Require a fresh destination and a pinned catalogue URL.
import {cp, mkdir, readFile, readdir, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join, resolve} from 'node:path';

const [destination, url, digest]=process.argv.slice(2);
if(!destination||!url||!/^[0-9a-f]{64}$/.test(digest))throw Error('Expected output directory, catalogue URL and SHA-256');
const base=new URL(url);
if(!/^https?:$/.test(base.protocol)||base.username||base.password||base.search||base.hash||
   (base.protocol!=='https:'&&!['localhost','127.0.0.1','[::1]'].includes(base.hostname))||
   !/\/v1\/hk\/hong-kong\/[a-z0-9-]+\/catalogue\.json$/.test(base.pathname))throw Error('Invalid catalogue URL');
const src=fileURLToPath(new URL('../',import.meta.url)), out=resolve(destination);
if(out.startsWith(src))throw Error('Choose an output directory outside the viewer');
await mkdir(out);
const files=['favicon.ico','vendor','data/models','data/hko-stations.json','data/epd-aqhi-stations.json','data/hk-sky.json',
 'data/hk-dtm5m.json','data/hk-georef.json','data/hk-b50k-landcover.json','data/hk-texbb.json',
 'water-surface.js','shoreline-surface.js','tide-series.js','sky-colour.js','audio.js','meteor-trails.js'];
for(const file of await readdir(join(src,'city')))if(/\.(js|css)$/.test(file))files.push('city/'+file);
for(const file of files)await cp(join(src,file),join(out,file),{recursive:true});
const html=(await readFile(join(src,'city.html'),'utf8'))
 .replace('</head>',`<meta name="city-catalogue" content="${base.href}" data-sha256="${digest}">\n</head>`)
 .replace(' · <a href="city/data/activity.json" target="_blank">Building-use sources ↗</a>', '')
 .replaceAll('href="city/data/',`href="${new URL('city/data/',base).href}`);
await writeFile(join(out,'city.html'),html);
