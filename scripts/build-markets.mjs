import {mkdir,writeFile,readFile,readdir} from 'node:fs/promises';

const assets = {};
for (const name of await readdir('web')) {
  if (!/^[\w-]+\.(html|js)$/.test(name)) continue;
  assets['/'+name] = await readFile('web/'+name,'utf8');
}
await mkdir('dist/server',{recursive:true});
await writeFile('dist/server/index.js','const assets = '+JSON.stringify(assets)+';\n'+await readFile('worker/markets.js','utf8'));
