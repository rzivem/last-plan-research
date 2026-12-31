// Offline verification only: node style-pool85.mjs report1.json report2.json ...
// Keep both rating and sample fixed in permutations. Never emit player names.
import fs from 'node:fs';
import {stability,adjust,overlaps} from './style-diagnostics.js?v=8.3';
import {chanceKeys} from './style-opportunities.js?v=8.4';

const files=process.argv.slice(2);
if(!files.length)throw Error('Provide STYLE_V8.5 Lichess position exports');
const participants=new Set(),games=new Set(),rows=[];
for(const [index,file] of files.entries()){
  const data=JSON.parse(fs.readFileSync(file,'utf8'));
  if(data.detector!=='STYLE_V8.5')throw Error('Expected STYLE_V8.5');
  const tags=new Map(),sample=new Set();
  for(const g of data.games){
    if(!g.lichess?.id||g.clock!=='600+0'||games.has(g.lichess.id))throw Error('Missing, duplicate or incompatible game');
    games.add(g.lichess.id);
    for(const p of g.players){
      const name=p.name.trim().toLowerCase();
      if(participants.has(name))throw Error('Shared participant between reports');
      sample.add(name);
    }
    for(const {j} of g.sides){
      const p=g.players[j],name=p.name.trim().toLowerCase();
      if(!Number.isFinite(p.rating))throw Error('Missing native rating');
      const tag=index+'/'+Math.floor(p.rating/100);
      if(tags.has(name)&&tags.get(name)!==tag)throw Error('Inconsistent rating group');
      tags.set(name,tag);
    }
  }
  for(const name of sample)participants.add(name);
  for(const [name,player] of Object.entries(data.opportunities.local.players)){
    const tag=tags.get(name.trim().toLowerCase());
    if(!tag)throw Error('Unmatched player');
    const row={tag};
    for(const k of chanceKeys)row[k]=player[k].halves;
    for(const [n,panel] of Object.entries(data.sequences.byLength)){
      for(const [k,v] of Object.entries(panel.players[name]))row[n+'_'+k]=v.halves;
    }
    rows.push(row);
  }
}
if(!rows.length)throw Error('No profiles');
const tests=Object.keys(rows[0]).filter(k=>k!=='tag').map(key=>({key,...stability(rows.map(t=>({tag:t.tag,pair:t[key]})),9999)}));
adjust(tests);
const passed=tests.filter(t=>t.q!==null&&t.q<=.05).map(t=>t.key);
console.log(JSON.stringify({reports:files.length,games:games.size,players:rows.length,draws:9999,
  tested:tests.filter(t=>t.p!==null).length,tests,overlap:overlaps(rows,passed)},null,2));
