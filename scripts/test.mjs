// Run from any directory: node scripts/test.mjs. No network or browser required.
import { readdirSync, existsSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
const root = fileURLToPath(new URL('../', import.meta.url));
const required = JSON.parse(readFileSync(new URL('./test-baseline.json', import.meta.url), 'utf8'));
const skip = new Set(['.git','node_modules','vendor','private','exports','samples','reports']);
const collect = dir => readdirSync(dir,{withFileTypes:true}).flatMap(entry => {
  const name=join(dir,entry.name);
  return entry.isDirectory()&&!skip.has(entry.name) ? collect(name) :
    entry.isFile()&&entry.name.endsWith('.test.mjs') ? [relative(root,name)] : [];
});
const missing=required.filter(name=>!existsSync(resolve(root,name)));
if(missing.length){console.error('Incomplete checkout; missing tests:',missing.join(', '));process.exit(1)}
const files=collect(root).sort();
console.log('Running',files.length,'test files');
const result=spawnSync(process.execPath,['--test',...files],{cwd:root,stdio:'inherit'});
if(result.error)console.error(result.error.message);
process.exit(result.status??1);
