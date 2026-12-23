// Produce a static site from a code-only checkout. No catalogue download during build.
import {cp, mkdir, readFile, readdir, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join, resolve} from 'node:path';
import {catalogueURL} from '../city/city-catalogue.js';

const [destination, url=process.env.CITY_CATALOGUE_URL, digest=process.env.CITY_CATALOGUE_SHA256]=process.argv.slice(2);
const src=fileURLToPath(new URL('../',import.meta.url));
const siteBuild=destination==='--site';
const out=siteBuild?join(src,'dist'):resolve(destination||'.');
if(!destination||(!siteBuild&&(out===resolve(src)||out.startsWith(src))))throw Error('Choose a new output directory outside the viewer');
const legacy=siteBuild&&url===undefined&&digest===undefined;
if(!legacy&&(!url||!/^[0-9a-f]{64}$/.test(digest)))throw Error('Expected catalogue URL and SHA-256');
const base=legacy?null:catalogueURL(url);
if(base&&process.env.VERCEL&&['localhost','127.0.0.1','[::1]'].includes(base.hostname))
 throw Error('A deployed viewer requires a public catalogue URL');
if(legacy)await import('./build_progress.mjs');

await mkdir(out);
const files=['vendor','icons','data','textures'];
for(const file of await readdir(src,{withFileTypes:true})){
 if(file.isFile()&&/\.(?:js|html|ico|png|webmanifest|txt|xml)$/.test(file.name)&&
    !['city.html','middleware.js','modelling-effort-comparison.html'].includes(file.name))files.push(file.name);
}
for(const file of await readdir(join(src,'city'))){
 if(/\.(js|css)$/.test(file)&&file!=='source-bound-basic-geometry-private.js'&&(legacy||!['comparison-gallery.js','whampoa-comparison.css','whampoa-comparison.js'].includes(file)))files.push('city/'+file);
}
if(legacy)files.push('city/data','modelling-effort-comparison.html');
for(const file of files)await cp(join(src,file),join(out,file),{recursive:true});

let html=await readFile(join(src,'city.html'),'utf8');
if(base){
 html=html.replace('</head>',`<meta name="city-catalogue" content="${base.href}" data-sha256="${digest}">\n</head>`)
  .replace(' · <a href="city/data/activity.json" target="_blank">Building-use sources ↗</a>', '')
  .replaceAll('href="city/data/',`href="${new URL('city/data/',base).href}`);
 if(!html.includes('<meta name="city-catalogue"'))throw Error('Missing catalogue metadata in city.html');
}
await writeFile(join(out,'city.html'),html);
