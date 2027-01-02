// Inspect committed changes before publishing from a real checkout.
// Usage: node scripts/check-public.mjs BASE approved/path.js approved/other.test.mjs
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const cwd=fileURLToPath(new URL('../',import.meta.url));
const [base,...approved]=process.argv.slice(2);
if(!base||base.startsWith('-'))throw Error('Provide verified release base SHA followed by explicitly reviewed changed paths');
const git=(...args)=>execFileSync('git',args,{cwd,encoding:'utf8'}).split('\0').filter(Boolean);
const names=git('diff','--name-only','--no-renames','-z',base,'HEAD','--');
const allowed=new Set(approved);
const forbidden=p=>/(^|\/)(?:private|samples|exports|reports|checkpoints|\.env(?:\.[^/]+)?|secrets)(?:\/|$)/i.test(p)||
  /\.(?:zip|tar|gz|pgn|sqlite3?|db|pem|key|patch|log|onnx|wasm)$/i.test(p);
const rejected=names.filter(p=>forbidden(p)||!allowed.has(p));
const absent=approved.filter(p=>!names.includes(p));
console.log('Changed paths:',names);
if(rejected.length||absent.length){console.error('Unapproved/blocked:',rejected,'Not changed:',absent);process.exit(1)}
console.log('Path gate passed. Review file contents, licenses, and deployment separately.');
