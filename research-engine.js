// Standalone research build of Last Plan's scoring functions (app.js 4.7).
// No profile database or Maia initialization.
import {Chess} from './vendor/chess.js';
const SF_WASM = 'https://unpkg.com/stockfish@19.0.2/bin/stockfish-19-lite-single.wasm';
const lanes=new Map();
function makeLane(){
  let sf = null, sfQueue = Promise.resolve(), cancel = null;
  function discardSf(w) {
    if (sf === w) sf = null;
    // Messages queued by a dead worker must never reach the next position.
    w.onmessage = w.onerror = null;
    try { w.terminate(); } catch {}
  }
  // One worker/one search. A false result means no trustworthy completed search.
  // A cold worker gets time to load its WASM before starting the search timer.
  function sfRun(cmds, onLine, timeoutMs, accept = () => true) {
    const job=rvJob;
    const p = sfQueue.then(() => new Promise(res => {
      if(job!==rvJob){res(false);return;}
      const cold = !sf;
      let w;
      try { w = sf ||= new Worker('vendor/sf19.js#' + encodeURIComponent(SF_WASM)); }
      catch { res(false); return; }
  
      let done = false, started = false, timer, grace;
      const fin = ok => {
        if (done) return;
        done = true; clearTimeout(timer); clearTimeout(grace);
        cancel = null;
        if (!ok) discardSf(w);
        else {
          w.onmessage = null;
          w.onerror = () => discardSf(w);
        }
        res(ok);
      };
      cancel=()=>fin(false);
      const search = () => {
        if (done || started) return;
        started = true; clearTimeout(timer);
        timer = setTimeout(() => {
          try { w.postMessage('stop'); } catch { fin(false); return; }
          grace = setTimeout(() => fin(false), 800);
        }, timeoutMs);
        try { cmds.forEach(c => w.postMessage(c)); } catch { fin(false); }
      };
      w.onerror = () => fin(false);
      w.onmessage = e => {
        if (done || sf !== w || typeof e.data !== 'string') return;
        const l = e.data;
        if (!started) { if (l.trim() === 'readyok') search(); return; }
        try {
          onLine(l);
          if (l.startsWith('bestmove')) fin(accept(l));
        } catch { fin(false); }
      };
      if (cold) {
        timer = setTimeout(() => fin(false), 25000);
        try {
          w.postMessage('uci'); w.postMessage('setoption name Hash value 16'); w.postMessage('isready');
        } catch { fin(false); }
      } else search();
    }));
    sfQueue = p.catch(() => {});
    return p;
  }
  return {search:sfRun,close(){cancel?.();if(sf)discardSf(sf);}};
}
function lane(i){
  if(!lanes.has(i))lanes.set(i,makeLane());
  return lanes.get(i);
}
export function retire(i){
  lanes.get(i)?.close();lanes.delete(i);
}

const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const posKey = fen => fen.split(' ').slice(0, 4).join(' ');
// Дебютная база: позиции из открытого справочника дебютов Lichess (CC0), хранятся как хэши «расстановка + очередь хода»
let BOOK = null, bookP = null;
const bookHash = fen => { const s = fen.split(' ').slice(0, 2).join(' '); let x = 2166136261 >>> 0; for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619) >>> 0; } return x.toString(36); };
function bookReady() {
  if (!bookP) bookP = fetch('book.json').then(r => r.json()).then(d => { BOOK = new Set(d.p.split(',')); return BOOK; }).catch(e => { console.warn('book', e); bookP = null; return null; });
  return bookP;
}
const wpc = cp => { const c = Math.max(-1000, Math.min(1000, cp)); return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * c)) - 1); };
// Точность хода: сколько шансов потеряно этим ходом
const accOfDrop = d => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * Math.max(0, d)) + 1 - 3.1669));
const ACC_V = 3;
// Потеря шансов (в % на победу) каждым ходом, с точки зрения походившего.
// Если сыгранный ход есть среди 5 линий движка в позиции до хода — берём его оценку из ТОГО ЖЕ расчёта:
// два расчёта разных позиций слегка расходятся, и хороший ход иначе выглядит хуже, чем он есть.
function moveLosses(moves, whiteCp, mpv) {
  const out = [];
  for (let i = 0; i < moves.length; i++) {
    const sign = i % 2 === 0 ? 1 : -1;
    const before = wpc(sign * whiteCp[i]);
    let after = wpc(sign * whiteCp[i + 1]);
    const line = mpv && mpv[i] && mpv[i].find(x => x[0] === moves[i]);
    if (line) after = wpc(line[1]);
    out.push({ before, after, loss: Math.max(0, before - after) });
  }
  return out;
}
// Итоговая точность стороны: среднее двух средних — взвешенного по «напряжённости» позиции
// и гармонического (оно наказывает за грубые ошибки). Так считают Lichess и Chess.com; простое
// среднее завышает точность, потому что сотня спокойных ходов перекрывает один зевок.
function sideAccuracy(winPct, accs) {
  if (!accs.length) return 0;
  const n = Math.max(2, Math.min(8, Math.round(winPct.length / 10)));
  const sd = a => { const m = a.reduce((x, y) => x + y, 0) / a.length; return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / a.length); };
  const wins = [];
  for (let i = 0; i + n <= winPct.length; i++) wins.push(winPct.slice(i, i + n));
  while (wins.length && wins.length < accs.length) wins.unshift(wins[0]);
  let ws = 0, wsum = 0, hs = 0;
  accs.forEach((a, i) => {
    const w = wins.length ? Math.max(.5, Math.min(12, sd(wins[Math.min(i, wins.length - 1)]))) : 1;
    ws += a * w; wsum += w; hs += 1 / Math.max(.5, a);
  });
  const weighted = wsum ? ws / wsum : 0, harmonic = accs.length / hs;
  return Math.max(0, Math.min(100, (weighted + harmonic) / 2));
}
// Пересчёт точности по уже сохранённым оценкам — без повторного разбора движком
const CLS_V = 3;
// Жертва по схеме MoveLens: после хода смотрим каждую свою фигуру (кроме короля), которую соперник может взять.
// Незащищённая — рискуем всей стоимостью; защищённая — стоимостью минус самый дешёвый берущий.
// Вычитаем то, что ход взял сам (размен ферзей — не жертва). Жертва = риск ≥ 2 пешек.
function sacrificeValue(fenBefore, uci) {
  const c = new Chess(fenBefore);
  let m; try { m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); } catch { return 0; }
  if (!m || m.promotion) return 0;
  const enemy = c.turn(), me = enemy === 'w' ? 'b' : 'w';
  let risk = 0;
  for (const row of c.board()) for (const p of row) {
    if (!p || p.color !== me || p.type === 'k') continue;
    const att = c.attackers(p.square, enemy); if (!att.length) continue;
    const v = VAL[p.type];
    const minAtt = Math.min(...att.map(s => { const q = c.get(s); return q.type === 'k' ? 100 : VAL[q.type]; }));
    const defended = c.attackers(p.square, me).length > 0;
    const r = defended ? (minAtt === 100 ? 0 : Math.max(0, v - minAtt)) : (minAtt === 100 ? v : v);
    risk = Math.max(risk, r);
  }
  return risk - (m.captured ? VAL[m.captured] : 0);
}
// Категории ходов (по образцу открытого MoveLens / Chess.com). Порядок проверок важен:
// дебютный → вынужденный → потеря < 1%: блестящий / лучший(мат) / сильный (единственный) / лучший
// → иначе по потере: отличный < 2, хороший < 5, неточность < 10, ошибка < 20, зевок ≥ 20
// → упущенная возможность: соперник только что ошибся, ты потерял ≥ 10%, но позиция не проиграна (> 30%).
function classifyMoves(moves, fens, whiteCp, best, gap, mpv, L) {
  L = L || moveLosses(moves, whiteCp, mpv);
  const cls = []; let inBook = !!BOOK;
  for (let i = 0; i < moves.length; i++) {
    const { before, after, loss } = L[i];
    const c = new Chess(fens[i]);
    const legal = c.moves({ verbose: true });
    const played = legal.find(m => m.from + m.to + (m.promotion || '') === moves[i]);
    let k;
    if (inBook && BOOK.has(bookHash(fens[i + 1]))) k = 'book';
    else {
      inBook = false;
      if (legal.length === 1) k = 'forced';
      else if (loss < 1) {
        const second = mpv && mpv[i] && mpv[i][1];
        const prev = i > 0 ? moves[i - 1] : null;
        const recapture = played && played.captured && prev && prev.slice(2, 4) === played.to;
        if (before < 97 && after >= 48 && sacrificeValue(fens[i], moves[i]) >= 2) k = 'brilliant';
        else if (played && played.san.includes('#')) k = 'best';
        else if (second && gap[i] >= 10 && wpc(second[1]) < 90 && !recapture && !c.inCheck()) k = 'great';
        else k = 'best';
      }
      else if (loss < 2) k = 'excellent';
      else if (loss < 5) k = 'good';
      else if (loss < 10) k = 'inaccuracy';
      else if (loss < 20) k = 'mistake';
      else k = 'blunder';
      const pk = cls[i - 1];
      if ((k === 'mistake' || k === 'blunder') && (pk === 'mistake' || pk === 'blunder') && after > 30) k = 'miss';
    }
    cls.push(k);
  }
  return cls;
}
// Ключевые моменты: 3 хода с самым большим перепадом шансов (≥ 10%)
function keyMoments(L) {
  return L.map((x, i) => ({ i, loss: x.loss })).filter(x => x.loss >= 10).sort((a, b) => b.loss - a.loss).slice(0, 3).map(x => x.i).sort((a, b) => a - b);
}
// Ряд для графика: шансы белых, % — по позиции до каждого хода и после последнего
const winSeries = whiteCp => whiteCp.map(wpc);
function computeAcc(whiteCp, phase, plies, L) {
  const accM = [], winW = whiteCp.map(wpc);
  for (let i = 0; i < plies; i++) {
    if (L) { accM.push(accOfDrop(L[i].loss)); continue; }
    const sign = i % 2 === 0 ? 1 : -1;
    accM.push(accOfDrop(wpc(sign * whiteCp[i]) - wpc(sign * whiteCp[i + 1])));
  }
  const pick = (s, f) => accM.filter((_, i) => (i % 2 === 0) === (s === 'w') && (!f || phase[i] === f));
  const wins = s => winW.filter((_, i) => (i % 2 === 0) === (s === 'w')).map(v => s === 'w' ? v : 100 - v);
  const acc = { w: sideAccuracy(wins('w'), pick('w')), b: sideAccuracy(wins('b'), pick('b')) };
  const ph = {};
  for (const s of ['w', 'b']) for (const f of ['open', 'mid', 'end']) {
    const a = pick(s, f); ph[s + f] = a.length ? sideAccuracy(wins(s), a) : null;
  }
  return { accM, acc, ph, accV: ACC_V };
}

const isScore=x=>Number.isFinite(x)&&Math.abs(x)<=100000;
let rvJob=0;
export async function readyBook(){if(!await bookReady())throw Error('Не загрузилась дебютная база');}
export function stopEngine(){rvJob++;for(const i of lanes.keys())retire(i);}
export function releaseEngine(){stopEngine();}
export async function evaluate(fen,limits,slot=0){
  const c=new Chess(fen);
  if(c.isCheckmate()||c.isDraw())return {cp:c.isCheckmate()?-100000:0,best:null,mpv:[],terminal:true};
  const start=performance.now(),r=await evalPos(fen,rvJob,limits,slot);
  return r&&{...r,ms:Math.round(performance.now()-start)};
}
export function metrics(moves,fens,a,phaseOf){
  const gap=a.mpv.map(lines=>lines.length>1?Math.max(0,wpc(lines[0][1])-wpc(lines[1][1])):0);
  const phase=moves.map((_,i)=>phaseOf(fens[i],i)),L=moveLosses(moves,a.whiteCp,a.mpv);
  const cls=classifyMoves(moves,fens,a.whiteCp,a.best,gap,a.mpv,L);
  return {gap,phase,cls,clsV:CLS_V,loss:L.map(x=>x.loss),...computeAcc(a.whiteCp,phase,moves.length,L)};
}
export function principalLine(fen,text,limit=7){
  const c=new Chess(fen),line=[];
  for(const u of text.trim().split(/\s+/).slice(0,limit)){
    if(!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(u))break;
    try{const m=c.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]});
      if(m.lan!==u)break;line.push(u);
    }catch{break;}
  }
  return line;
}
async function evalPos(fen, job, depth, slot) {
  const legal = new Set(new Chess(fen).moves({verbose:true}).map(m => m.lan));
  for (let attempt = 0; attempt < 2; attempt++) {
    if (job !== rvJob) return null;
    const count=Math.min(5,legal.size);
    let batch=[],full=null,bm;
    const ok=await lane(slot).search(['setoption name MultiPV value 5','position fen '+fen,
      `go depth ${depth.d} movetime ${depth.t}`],l=>{
      if(l.startsWith('bestmove')){bm=l.split(/\s+/)[1];return;}
      if(!l.startsWith('info ')||!l.includes(' score '))return;
      const rank=Number(l.match(/ multipv (\d+)/)?.[1]||1);
      if(rank===1)batch=[];
      const d=Number(l.match(/ depth (\d+)/)?.[1]),m=l.match(/ score (cp|mate) (-?\d+)/),pv=l.match(/ pv (\S+)/);
      if(!m||!pv||!d||l.includes('bound')||!legal.has(pv[1])||rank!==batch.length+1||
          batch.some(x=>x.depth!==d||x.move===pv[1])){batch=[];return;}
      const cp=m[1]==='mate'?Math.sign(+m[2])*100000-100*Number(m[2]):Number(m[2]);
      if(!isScore(cp)||batch.at(-1)?.cp<cp){batch=[];return;}
      batch.push({depth:d,move:pv[1],cp,line:l.slice(pv.index+4)});
      // The final UCI iteration may contain ranks from the preceding depth.
      if(batch.length===count&&(!full||d>=full[0].depth))full=batch.slice();
    },Math.max(4000,depth.t+3000),()=>job===rvJob&&!!full&&legal.has(bm));
    if(job!==rvJob)return null;
    if(ok){
      const first=full[0],mpv=full.map(x=>[x.move,x.cp]);
      // Copy from this iteration only. The pool caches just the ordinary result.
      if(depth.onLines)depth.onLines(full.map(x=>x.line.trim().split(/\s+/).slice(0,7)));
      return {pv:principalLine(fen,first.line),depth:first.depth,cp:first.cp,best:first.move,
        engineBest:bm,cp2:full[1]?.cp??null,mpv,mpvDepths:full.map(x=>x.depth),
        ...(depth.audit?{lines:full.map(x=>principalLine(fen,x.line,32))}:{})};
    }
    // Failed acceptance discards the worker before the queue advances.
  }
  throw new Error('Stockfish не вернул достоверную оценку. Повтори разбор.');
}

export const inBook=fen=>BOOK?.has(bookHash(fen))??false;

// A shallow pass screens decisions. Recheck the pair of positions around
// each suspect move so a horizon change cannot silently replace just one side.
export function deepTargets(moves,a,threshold=4){
  const positions=new Set();
  const drops=moveLosses(moves,a.whiteCp,a.mpv);
  for(let i=0;i<moves.length;i++){
    const sign=i%2?-1:1,cp=sign*a.whiteCp[i],after=sign*a.whiteCp[i+1];
    const missedMate=cp>90000&&after<90000&&moves[i]!==a.best[i];
    const allowedMate=after< -90000&&cp>=-90000;
    if(drops[i].loss>=threshold||wpc(cp)-wpc(after)>=threshold||missedMate||allowedMate){
      if(a.best[i])positions.add(i);
      if(a.best[i+1])positions.add(i+1);
    }
  }
  return [...positions];
}
