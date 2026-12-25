import { Chess } from './vendor/chess.js';

const VAL={n:3,b:3,r:5,q:9};
export function phaseOf(fen, ply) {
  let tot = 0, q = 0;
  for (const ch of fen.split(' ')[0]) { const t = ch.toLowerCase(); if ('nbrq'.includes(t)) { tot += VAL[t]; if (t === 'q') q++; } }
  if (tot <= 26 || (q === 0 && tot <= 32)) return 'end';
  return ply < 20 ? 'open' : 'mid';
}

// Names are independent of the move grade and the original book hash set.
let pending;
export function openingCatalog() {
  return pending ??= fetch('opening-names.json?v=1').then(r=>{
    if(!r.ok) throw Error('Opening catalog '+r.status);
    return r.json();
  }).catch(error=>{
    pending = null;
    console.warn('openings',error);
    return null;
  });
}

const families = new Map(Object.entries({
  "King's Pawn Game":"Дебют королевской пешки", "Queen's Pawn Game":"Дебют ферзевой пешки",
  "Sicilian Defense":"Сицилианская защита", "Ruy Lopez":"Испанская партия",
  "Italian Game":"Итальянская партия", "French Defense":"Французская защита",
  "English Opening":"Английское начало", "Caro-Kann Defense":"Защита Каро-Канн",
  "Queen's Gambit":"Ферзевый гамбит", "Queen's Gambit Declined":"Отказанный ферзевый гамбит",
  "Queen's Gambit Accepted":"Принятый ферзевый гамбит", "London System":"Лондонская система",
  "Scandinavian Defense":"Скандинавская защита", "Scotch Game":"Шотландская партия",
  "Scotch Gambit":"Шотландский гамбит", "Petrov's Defense":"Русская партия",
  "Philidor Defense":"Защита Филидора", "Four Knights Game":"Дебют четырёх коней",
  "Vienna Game":"Венская партия", "Vienna Gambit":"Венский гамбит",
  "Bishop's Opening":"Дебют слона", "King's Gambit":"Королевский гамбит",
  "King's Gambit Accepted":"Принятый королевский гамбит", "King's Gambit Declined":"Отказанный королевский гамбит",
  "King's Indian Defense":"Староиндийская защита", "King's Indian Attack":"Староиндийское начало",
  "Nimzo-Indian Defense":"Защита Нимцовича", "Queen's Indian Defense":"Новоиндийская защита",
  "Indian Defense":"Индийская защита", "Slav Defense":"Славянская защита",
  "Semi-Slav Defense":"Полуславянская защита", "Dutch Defense":"Голландская защита",
  "Benoni Defense":"Защита Бенони", "Grünfeld Defense":"Защита Грюнфельда",
  "Alekhine Defense":"Защита Алехина", "Modern Defense":"Современная защита",
  "Réti Opening":"Дебют Рети", "Zukertort Opening":"Дебют Цукерторта",
  "Catalan Opening":"Каталонское начало", "Pirc Defense":"Защита Пирца — Уфимцева",
  "Bird Opening":"Дебют Берда", "Center Game":"Центральный дебют",
  "Tarrasch Defense":"Защита Тарраша", "Polish Opening":"Дебют Сокольского",
  "Nimzo-Larsen Attack":"Дебют Ларсена", "Grob Opening":"Дебют Гроба",
  "Van Geet Opening":"Дебют ван Гета", "Nimzowitsch Defense":"Защита Нимцовича (1.e4 Nc6)",
  "Pterodactyl Defense":"Защита Птеродактиль", "Neo-Grünfeld Defense":"Новогрюнфельдская защита",
  "Blackmar-Diemer Gambit":"Гамбит Блэкмара — Димера",
  "Blackmar-Diemer Gambit Accepted":"Принятый гамбит Блэкмара — Димера",
  "Blackmar-Diemer Gambit Declined":"Отказанный гамбит Блэкмара — Димера",
  "Bogo-Indian Defense":"Защита Боголюбова", "Hungarian Opening":"Венгерское начало",
  "Latvian Gambit":"Латышский гамбит", "Latvian Gambit Accepted":"Принятый латышский гамбит",
  "Ponziani Opening":"Дебют Понциани", "Old Indian Defense":"Древнеиндийская защита",
  "Rat Defense":"Защита Крыса", "Trompowsky Attack":"Атака Тромповского",
  "Benko Gambit":"Волжский гамбит", "Benko Gambit Accepted":"Принятый волжский гамбит",
  "Benko Gambit Declined":"Отказанный волжский гамбит", "Kádas Opening":"Дебют Кадаша",
  "Englund Gambit":"Гамбит Энглунда", "Englund Gambit Declined":"Отказанный гамбит Энглунда",
  "Owen Defense":"Защита Оуэна", "Richter-Veresov Attack":"Дебют Вересова",
  "Ware Opening":"Дебют Уэра", "Ware Defense":"Защита Уэра",
  "English Defense":"Английская защита", "Barnes Opening":"Дебют Барнса", "Barnes Defense":"Защита Барнса",
  "Torre Attack":"Атака Торре", "Lion Defense":"Защита Лев",
  "Danish Gambit":"Северный гамбит", "Danish Gambit Accepted":"Принятый северный гамбит",
  "Danish Gambit Declined":"Отказанный северный гамбит", "Three Knights Opening":"Дебют трёх коней",
  "Rubinstein Opening":"Дебют Рубинштейна", "Van't Kruijs Opening":"Дебют ван Крейса",
  "Borg Defense":"Защита Борга", "Mieses Opening":"Дебют Мизеса", "Sodium Attack":"Дебют Натрий",
  "Mikenas Defense":"Защита Микенаса", "St. George Defense":"Защита Святого Георгия",
  "Elephant Gambit":"Гамбит слона", "Rapport-Jobava System":"Система Раппорта — Джобавы",
  "Amar Opening":"Дебют Амара", "Colle System":"Система Колле",
  "King's Pawn Opening":"Дебют королевской пешки", "King's Knight Opening":"Дебют королевского коня",
  "Portuguese Opening":"Португальское начало", "Blumenfeld Countergambit":"Контргамбит Блюменфельда",
  "Blumenfeld Countergambit Accepted":"Принятый контргамбит Блюменфельда",
  "Anderssen's Opening":"Дебют Андерсена", "Clemenz Opening":"Дебют Клеменца",
  "Formation":"Построение", "Zukertort Defense":"Защита Цукерторта",
  "English Orangutan":"Английский орангутан", "Horwitz Defense":"Защита Горвица",
  "Kangaroo Defense":"Защита Кенгуру", "Polish Defense":"Польская защита",
  "Slav Indian":"Славяно-индийская защита", "Amazon Attack":"Атака Амазонка",
  "Marienbad System":"Мариенбадская система", "Pseudo Queen's Indian Defense":"Псевдоновоиндийская защита",
  "Mexican Defense":"Мексиканская защита", "Carr Defense":"Защита Карра",
  "Goldsmith Defense":"Защита Голдсмита", "Hippopotamus Defense":"Защита Бегемот",
  "Amsterdam Attack":"Амстердамская атака", "Creepy Crawly Formation":"Построение Creepy Crawly",
  "Global Opening":"Глобальный дебют", "Lasker Simul Special":"Дебют Ласкера (сеанс)",
  "Saragossa Opening":"Сарагосское начало", "Valencia Opening":"Валенсийское начало",
  "Australian Defense":"Австралийская защита", "Montevideo Defense":"Защита Монтевидео",
  "Zaire Defense":"Защита Заир", "Robatsch Defense":"Защита Робача", "Wade Defense":"Защита Уэйда",
  "Basque Opening":"Баскский дебют", "Canard Opening":"Дебют Утка", "Paleface Attack":"Атака Бледнолицый",
  "Döry Defense":"Защита Дори", "Yusupov-Rubinstein System":"Система Юсупова — Рубинштейна",
  "East Indian Defense":"Восточноиндийская защита", "Queen's Indian Accelerated":"Ускоренная новоиндийская защита",
  "Vulture Defense":"Защита Стервятник", "Duras Gambit":"Гамбит Дураса",
  "Fried Fox Defense":"Защита Fried Fox", "Lemming Defense":"Защита Лемминга",
  "Czech Defense":"Чешская защита", "Bongcloud Attack":"Атака Бонгклауд",
  "Center Game Accepted":"Принятый центральный дебют", "Gunderam Defense":"Защита Гундерама",
  "Dresden Opening":"Дрезденский дебют", "Irish Gambit":"Ирландский гамбит",
  "Semi-Slav Defense Accepted":"Принятая полуславянская защита",
  "Queen's Pawn, Mengarini Attack":"Дебют ферзевой пешки, атака Менгарини"
}));

// Display translations use exact catalog terms. Unrecognized proper names keep their
// original spelling so a rare subvariation is never assigned an invented name.
const variants = new Map(Object.entries({
  "Classical Variation":"Классический вариант", "Exchange Variation":"Разменный вариант",
  "Closed":"Закрытый вариант", "Open":"Открытый вариант", "Main Line":"Основной вариант",
  "Fianchetto Variation":"Вариант с фианкетто", "Fianchetto Line":"Вариант с фианкетто",
  "Symmetrical Variation":"Симметричный вариант", "Advance Variation":"Вариант с продвижением пешки",
  "Normal Variation":"Основной вариант", "Modern Variation":"Современный вариант",
  "Modern Line":"Современный вариант", "Classical Defense":"Классическая защита",
  "Dragon Variation":"Вариант дракона", "Accelerated Dragon":"Ускоренный дракон",
  "Hyperaccelerated Dragon":"Гиперускоренный дракон", "Najdorf Variation":"Вариант Найдорфа",
  "Scheveningen Variation":"Схевенингенский вариант", "Taimanov Variation":"Вариант Тайманова",
  "Kan Variation":"Вариант Кана", "Paulsen Variation":"Вариант Паульсена",
  "Alapin Variation":"Вариант Алапина", "O'Kelly Variation":"Вариант О’Келли",
  "Richter-Rauzer Variation":"Атака Рихтера — Раузера", "Yugoslav Attack":"Югославская атака",
  "English Attack":"Английская атака", "Sozin Attack":"Атака Созина",
  "Nyezhmetdinov-Rossolimo Attack":"Атака Нежметдинова — Россолимо",
  "Moscow Variation":"Московский вариант", "Maróczy Bind":"Построение Мароци",
  "Poisoned Pawn Variation":"Вариант отравленной пешки",
  "Winawer Variation":"Вариант Винавера", "Tarrasch Variation":"Вариант Тарраша",
  "Rubinstein Variation":"Вариант Рубинштейна", "McCutcheon Variation":"Вариант Мак-Кетчона",
  "Panov Attack":"Атака Панова", "Two Knights Defense":"Защита двух коней",
  "Two Knights Variation":"Вариант двух коней", "Four Knights Variation":"Вариант четырёх коней",
  "Three Knights Variation":"Вариант трёх коней", "Evans Gambit":"Гамбит Эванса",
  "Evans Gambit Declined":"Отказанный гамбит Эванса", "Giuoco Pianissimo":"Тихая итальянская партия",
  "Giuoco Piano":"Тихая игра", "Greco Gambit":"Гамбит Греко",
  "Max Lange Attack":"Атака Макса Ланге", "Morphy Defense":"Защита Морфи",
  "Berlin Defense":"Берлинская защита", "Steinitz Variation":"Вариант Стейница",
  "Modern Steinitz Defense":"Улучшенная защита Стейница", "Open Defense":"Открытый вариант",
  "Marshall Attack":"Атака Маршалла", "Marshall Gambit":"Гамбит Маршалла",
  "Breyer Variation":"Вариант Брейера", "Chigorin Defense":"Защита Чигорина",
  "Chigorin Variation":"Вариант Чигорина", "Schliemann Defense":"Гамбит Яниша",
  "Spanish Variation":"Испанский вариант", "King's English Variation":"Английское начало с ...e5",
  "Anglo-Slav Variation":"Англо-славянский вариант", "Anglo-Indian Defense":"Англо-индийская защита",
  "Orthodox Defense":"Ортодоксальная защита", "Orthodox Variation":"Ортодоксальный вариант",
  "Semi-Tarrasch Defense":"Улучшенная защита Тарраша", "Meran Variation":"Меранский вариант",
  "Cambridge Springs Defense":"Защита Кембридж-Спрингс", "Albin Countergambit":"Контргамбит Альбина",
  "Tartakower Variation":"Вариант Тартаковера", "Sämisch Variation":"Вариант Земиша",
  "Four Pawns Attack":"Атака четырёх пешек", "Averbakh Variation":"Вариант Авербаха",
  "Leningrad Variation":"Ленинградский вариант", "Botvinnik Variation":"Вариант Ботвинника",
  "Botvinnik System Reversed":"Система Ботвинника с переменой цвета",
  "Petrosian Variation":"Вариант Петросяна", "Keres Variation":"Вариант Кереса",
  "Capablanca Variation":"Вариант Капабланки", "Smyslov Variation":"Вариант Смыслова",
  "Karpov Variation":"Вариант Карпова", "Spassky Variation":"Вариант Спасского",
  "Alekhine Variation":"Вариант Алехина", "Bogoljubow Variation":"Вариант Боголюбова",
  "Bogoljubow Defense":"Защита Боголюбова", "Nimzowitsch Variation":"Вариант Нимцовича",
  "Lasker Variation":"Вариант Ласкера", "Lasker Defense":"Защита Ласкера",
  "Kasparov-Petrosian Variation":"Вариант Каспарова — Петросяна", "Russian Variation":"Русский вариант",
  "Scandinavian Variation":"Скандинавский вариант", "Positional Variation":"Позиционный вариант",
  "Retreat Variation":"Вариант с отступлением", "Bishop's Gambit":"Гамбит слона",
  "Falkbeer Countergambit":"Контргамбит Фалькбеера", "Kieseritzky Gambit":"Гамбит Кизерицкого",
  "Smith-Morra Gambit Accepted":"Принятый гамбит Морра", "Wing Gambit":"Фланговый гамбит",
  "St. Petersburg Variation":"Петербургский вариант", "Czech Variation":"Чешский вариант",
  "Closed Variation":"Закрытый вариант", "Quiet Variation":"Тихий вариант",
  "Stonewall Variation":"Каменная стена", "Austrian Attack":"Австрийская атака",
  "Marshall Variation":"Вариант Маршалла", "Classical Attack":"Классическая атака",
  "London System":"Лондонская система", "Accelerated London System":"Ускоренная лондонская система"
}));

export function openingVariantLabel(opening) {
  if (!opening) return '';
  const source = opening.name?.includes('Accelerated London System')
    ? ['Ускоренный вариант', opening.variant].filter(Boolean).join(', ')
    : opening.variant || '';
  return source.split(', ').filter(Boolean).map(term => {
    const known = variants.get(term) || families.get(term);
    if (known) return known;
    return /^with [a-hNBRQKO]/.test(term) ? 'с ' + term.slice(5) : term;
  }).join(' · ');
}

function lookup(catalog,key,ply) {
  const entry = catalog[key];
  if(!entry) return null;
  const [eco,name] = entry;
  const [base,...rest] = name.split(': ');
  const family = /^(Indian Defense|Queen's Pawn Game): (Accelerated )?London System/.test(name)
    ? 'London System' : base.split(', with ')[0];
  const label = families.get(family) || family;
  const variant = family===base ? rest.join(': ') : name.slice(name.indexOf(family)+family.length).replace(/^, /,'');
  return {eco,name,family,label,variant,ply};
}

// Same boundary as the application's opening accuracy. A later match after a
// transposition is valid even if an intermediate position had no name.
export function openingLine(g,catalog,fens) {
  const line=[];
  if(!catalog) return line;
  const board=fens?null:new Chess();
  let current=null;
  let before=fens?.[0] || board?.fen();
  const seen=new Set();
  for(let i=0;i<Math.min(g.moves.length,20);i++) {
    if(!before || phaseOf(before,i)!=='open') break;
    let fen=fens?.[i+1];
    if(board) {
      const u=g.moves[i];
      if(typeof u!=='string'||!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(u)) return [];
      const square=s=>(8-Number(s[1]))*16+s.charCodeAt(0)-97;
      const target=square(u.slice(2));
      // Same vendored 0x88 move API as style-v4. Avoid SAN generation per game.
      const move=board._moves({square:u.slice(0,2)}).find(m=>m.to===target&&m.promotion===u[4]);
      if(!move) return [];
      board._makeMove(move);
      fen=board.fen();
    }
    if(!fen) break;
    const key=fen.split(' ').slice(0,4).join(' ');
    if(!seen.has(key)) {
      current=lookup(catalog,key,i+1) || current;
      seen.add(key);
    }
    before=fen;
    line.push(current);
  }
  return line;
}

export async function openingStats(games,catalog,active=()=>true) {
  const rows=new Map(),gameOpenings=[];
  let start=performance.now(), unknown=0;
  for(const g of games) {
    if(!active()) return null;
    if(!Array.isArray(g.moves)||!['white','black'].includes(g.color)) { gameOpenings.push(null); continue; }
    const opening=openingLine(g,catalog).at(-1);
    gameOpenings.push(opening||null);
    if(!opening) unknown++;
    else {
      const key=g.color+'/'+opening.family;
      const row=rows.get(key) || {color:g.color,family:opening.family,label:opening.label,games:0,finished:0,wins:0,analyzed:0,sum:0};
      rows.set(key,row);
      row.games++;
      if(['w','l','d'].includes(g.result) && (g.resultRaw==null || ['1-0','0-1','1/2-1/2'].includes(g.resultRaw))
          && g.text!=='Партия не завершена') {
        row.finished++;
        if(g.result==='w') row.wins++;
      }
      const acc=g.analysis?.ph?.[g.color[0]+'open'];
      if(Number.isFinite(acc)&&acc>=0&&acc<=100) { row.analyzed++; row.sum+=acc; }
    }
    if(performance.now()-start>10) {
      await new Promise(resolve=>setTimeout(resolve,0));
      start=performance.now();
    }
  }
  return {unknown,gameOpenings,rows:[...rows.values()].map(r=>({...r,
    accuracy:r.analyzed?r.sum/r.analyzed:null,winRate:r.finished?100*r.wins/r.finished:null
  })).sort((a,b)=>b.games-a.games||a.label.localeCompare(b.label,'ru'))};
}

const percent=v=>v==null?'—':Math.round(v)+'%';

export function renderOpeningStats(node,stats) {
  node.replaceChildren();
  const add=(parent,tag,text='',cls='')=>{
    const el=document.createElement(tag);
    el.className=cls;
    el.textContent=text;
    parent.append(el);
    return el;
  };
  for(const color of ['white','black']) {
    const rows=stats.rows.filter(r=>r.color===color);
    const section=add(node,'section','','opening-side');
    add(section,'h3',color==='white'?'♔ За белых':'♚ За чёрных');
    if(!rows.length) {
      add(section,'p','Пока нет распознанных дебютов.','opening-muted');
      continue;
    }
    const table=add(section,'table','','opening-table');
    const head=add(add(table,'thead'),'tr');
    for(const label of ['Дебют','Точность','Победы']) {
      const th=add(head,'th',label);
      th.scope='col';
    }
    const body=add(table,'tbody');
    for(const r of rows) {
      const row=add(body,'tr');
      const name=add(row,'th');
      name.scope='row';
      add(name,'span',r.label,'opening-name');
      add(name,'small',r.games+' парт.','opening-muted');
      const accuracy=add(row,'td');
      add(accuracy,'b',percent(r.accuracy),'opening-metric');
      add(accuracy,'small',r.analyzed+' с разбором','opening-muted');
      const wins=add(row,'td');
      add(wins,'b',percent(r.winRate),'opening-metric');
      add(wins,'small',r.finished?r.wins+' из '+r.finished:'Нет итога','opening-muted');
    }
  }
  if(stats.unknown) add(node,'p','Дебют не определён: '+stats.unknown+' парт.','opening-muted opening-foot');
  if(stats.rows.length) add(node,'p','Точность — средняя по твоим ходам в дебюте в разобранных партиях. Победы — доля выигранных среди всех завершённых партий, включая ничьи.','opening-muted opening-foot');
}

export async function showOpenings(node,games,active) {
  node.textContent=games.length?'Определяю дебюты…':'Здесь появятся дебюты сыгранных партий.';
  if(!games.length) return {unknown:0,gameOpenings:[],rows:[]};
  const catalog=await openingCatalog();
  if(!active()) return;
  if(!catalog) { node.textContent='Справочник дебютов недоступен. Открой профиль ещё раз.'; return; }
  const stats=await openingStats(games,catalog,active);
  if(!stats||!active()) return;
  renderOpeningStats(node,stats);
  return stats;
}
