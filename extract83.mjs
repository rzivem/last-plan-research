import fs from 'node:fs';
import {measure81} from './style-features.js';
import {context83} from './style-context.js';
const n=process.argv[2],games=JSON.parse(fs.readFileSync(n)).games;
const rows=[];
for(const [id,g] of games.entries())measure81(g,t=>{
 const x=context83(g,t);
 if(x)rows.push([id,x,t.values.slice(0,17)]);
});
process.stdout.write(JSON.stringify(rows));
