// La pagina «Stats» di una squadra su Tuttocampo, copiata dall'utente (seleziona
// tutto, copia) e incollata in «Incolla da Tuttocampo». Nessun accesso al sito.
// Dal testo si ricavano: «In evidenza», «La squadra in numeri» (classifica,
// serie, rigori, età media…), le partite elencate (vittorie più larghe,
// sconfitte più pesanti, partite con più gol) e le classifiche dei giocatori
// (marcatori, assist, minuti, presenze, MVP). I grafici sono immagini: non
// arrivano nel testo, si leggono dalle schermate (tuttocampoShots.js).
//
// Il testo arriva in tre forme: dal computer con i link in Markdown
// («[Partizan Bonola](https://…)»), dal telefono tutto attaccato
// («15/11/26Partizan Bonola3 - 1Iris 19142gol di scarto») o a celle, un pezzo
// per riga. I confini dei link e gli a capo diventano un separatore; senza
// separatori, punteggi e nomi si dividono con i conti (scarto, totale gol).

import { sameTeam, teamSimilarity, playerKey } from './scouting';

const SEP = '¦';
const norm = (s = '') => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(SEP, ' ').replace(/\s+/g, ' ').trim();
const clean = (s = '') => s.split(SEP).join(' ').replace(/\s+/g, ' ').trim();

// Intestazioni delle sezioni: il testo deve essere tutta la riga.
const HEADINGS = {
  'in evidenza': 'highlights',
  'la squadra in numeri': 'numbers',
  'vittorie piu larghe': 'wins',
  'sconfitte piu pesanti': 'losses',
  'partite con piu gol': 'goalfest',
  marcatori: 'goals',
  assist: 'assists',
  'gol + assist': 'goalsAssists',
  'minuti per gol': 'minPerGoal',
  'piu minuti giocati': 'minutes',
  'piu presenze': 'apps',
  mvp: 'mvp',
  // I titoli dei grafici: niente dati nel testo, chiudono la sezione precedente.
  risultati: 'charts'
};
const END = /^alcune statistiche possono/;

// «La squadra in numeri»: etichetta (senza accenti) → campo.
const NUMBERS = {
  'posizione attuale': 'pos', punti: 'pts', 'partite giocate': 'g', vittorie: 'v', pareggi: 'n', sconfitte: 'p',
  'gol segnati': 'gf', 'gol subiti': 'gs', 'differenza reti': 'dr', 'media gol a partita': 'avgGoals',
  'massimo vittorie consecutive': 'streakW', 'massimo pareggi consecutivi': 'streakD', 'massimo sconfitte consecutive': 'streakL',
  'massima imbattibilita': 'unbeaten', 'gol su rigore': 'penalties', 'rigori a favore': 'penFor', 'rigori contro': 'penAgainst',
  'eta media': 'avgAge', ammonizioni: 'yellow', espulsioni: 'red', 'giocatori schierati': 'playersUsed'
};
const MARKERS = ['la squadra in numeri', 'massima imbattibilita', 'giocatori schierati', 'media gol a partita', 'vittorie piu larghe', 'piu minuti giocati', 'minuti per gol', 'partite con piu gol'];

/** Righe pulite: link → testo tra separatori, via punti elenco e numeri dell'elenco Markdown. */
function lines(text) {
  return text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\((?:[^()\s]|\([^)]*\))*\)/g, (m, label) => `${SEP}${label}${SEP}`)
    .split(/\r?\n/)
    .map((l) => l.replace(/ /g, ' ').trim()
      .replace(/^[*•·–-]\s+/, '')
      .replace(/^\d{1,2}\.\s+(?=\S)/, '')
      .trim())
    .filter((l) => clean(l));
}

export function isTcStatsPage(text = '') {
  const t = norm(text);
  return MARKERS.filter((m) => t.includes(m)).length >= 3;
}

const num = (s) => Number(String(s).replace(',', '.'));
const VALUE = /^([+-]?\d+(?:[.,]\d+)?)\s*°?\s*(?:\(\s*\d+\s*%\s*\))?/;

function readNumbers(rows) {
  const out = {};
  let pending = null;
  for (const raw of rows) {
    const l = clean(raw);
    const scorer = l.match(/^(.+?)\s*\((\d+)\)\s*capocannoniere$/i);
    if (scorer) { out.topScorer = { name: scorer[1].trim(), goals: Number(scorer[2]) }; pending = null; continue; }
    const m = l.match(VALUE);
    const rest = m ? l.slice(m[0].length).trim() : l;
    if (m && !rest) { pending = num(m[1]); continue; } // valore da solo: l'etichetta è sulla riga dopo
    const key = NUMBERS[norm(rest)];
    if (key && m) out[key] = num(m[1]);
    else if (key && pending != null) out[key] = pending;
    pending = null;
  }
  return out;
}

/** Le righe di una partita, una per voce (a celle arrivano su più righe). */
function entries(rows, startsEntry) {
  const out = [];
  for (const l of rows) {
    if (startsEntry(l) || !out.length) out.push(l);
    else out[out.length - 1] += SEP + l;
  }
  return out;
}

const DATE = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/;
const isoOf = (d, m, y) => `${y.length === 2 ? `20${y}` : y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;

/**
 * «15/11/26 ¦Partizan Bonola¦ ¦3 - 1¦ ¦Iris 1914¦ 2gol di scarto» → la partita.
 * Senza separatori le cifre attaccate ai nomi («Iris 19142gol») si dividono
 * scegliendo la lettura in cui scarto o totale tornano con il punteggio.
 */
export function parseMatchEntry(entry) {
  const s = entry.replace(/\s+/g, ' ').trim();
  const d = s.match(DATE);
  if (!d) return null;
  const rest = s.slice(d[0].length);
  const tail = rest.match(/(\d+)\s*¦?\s*gol(\s*di\s*scarto)?[\s¦]*$/i);
  if (!tail) return null;
  const body = rest.slice(0, tail.index);
  const sc = body.match(/(\d+)\s*¦?\s*[-–]\s*¦?\s*(\d+)/);
  if (!sc) return null;
  const L = sc[1], R = sc[2], T = tail[1];
  const before = body.slice(0, sc.index), after = body.slice(sc.index + sc[0].length);
  // Un separatore accanto alle cifre vuol dire nomi già divisi: nessuna cifra va spostata.
  const lens = (digits, locked) => (locked ? [digits.length] : [1, 2].filter((n) => n <= digits.length));
  for (const a of lens(L, /¦\s*$/.test(before))) {
    for (const b of lens(R, /^\s*¦/.test(after))) {
      for (const t of lens(T, /¦\s*$/.test(after))) {
        const gh = Number(L.slice(-a)), ga = Number(R.slice(0, b)), n = Number(T.slice(-t));
        if (gh > 20 || ga > 20) continue;
        if (tail[2] ? Math.abs(gh - ga) !== n : gh + ga !== n) continue;
        const home = clean(before + L.slice(0, L.length - a));
        const away = clean(R.slice(b) + after + T.slice(0, T.length - t));
        if (!home || !away) continue;
        return { date: isoOf(d[1], d[2], d[3]), home, away, gh, ga };
      }
    }
  }
  return null;
}

const UNIT = { goals: 'gol', assists: 'assist', goalsAssists: 'gol + assist', minPerGoal: 'minuti', minutes: 'minuti', apps: 'presenze', mvp: 'mvp' };
const RANK_ENTRY = /(?:^|¦)\s*\d{1,3}\s*¦?\s*([^¦]+?)\s*¦?\s*(POR|DIF|CEN|ATT)?\s*¦?\s*(\d+)\s*(?:da titolare\s*¦?\s*(\d+)\s*)?(gol \+ assist|gol|assist|minuti|presenze|MVP)(?=\s*(?:¦|$))/g;

/** Una classifica dei giocatori: voci e quante ne ha in tutto («Mostra tutti (10)»). */
function readRanking(rows, key) {
  const all = rows.join(SEP);
  const total = Number(all.match(/mostra tutti\s*\((\d+)\)/i)?.[1]) || null;
  const list = [];
  for (const m of all.replace(/mostra tutti\s*\(\d+\)/gi, '').matchAll(RANK_ENTRY)) {
    if (m[5].toLowerCase() !== UNIT[key]) continue;
    const name = clean(m[1]).replace(/^\d+\s*/, '');
    if (!/\p{L}{2,}/u.test(name)) continue;
    const item = { name, role: m[2] || null, value: Number(m[3]) };
    if (key === 'apps') { item.starts = Number(m[3]); item.value = Number(m[4] ?? m[3]); }
    list.push(item);
  }
  return { list, total: total || list.length };
}

const FIELD = { goals: 'goals', assists: 'assists', minutes: 'minutes', apps: 'apps', mvp: 'mvp', minPerGoal: 'minPerGoal' };

/**
 * Tutto quello che c'è nel testo della pagina «Stats», o null se il testo non
 * è quella pagina. `teamOk` è false se la pagina è di un'altra squadra.
 */
export function parseTcStats(text = '', teamName = '') {
  if (!isTcStatsPage(text)) return null;
  const sections = {};
  let cur = 'head';
  for (const l of lines(text)) {
    const n = norm(clean(l));
    if (END.test(n)) break;
    if (HEADINGS[n]) { cur = HEADINGS[n]; continue; }
    (sections[cur] ||= []).push(l);
  }

  const numbers = readNumbers(sections.numbers || []);
  const highlights = (sections.highlights || [])
    .map((l) => clean(l).replace(/^[^\p{L}\p{N}]+/u, '').trim())
    .filter((l) => l.length > 3 && l.length <= 140).slice(0, 8);

  // Partite elencate: ognuna una volta sola.
  const seen = new Map();
  for (const k of ['wins', 'losses', 'goalfest']) {
    for (const e of entries(sections[k] || [], (l) => DATE.test(clean(l)))) {
      const m = parseMatchEntry(e);
      if (m) seen.set(`${m.date}|${norm(m.home)}|${norm(m.away)}`, m);
    }
  }
  const matches = [...seen.values()];

  // La squadra della pagina è quella presente in tutte le partite.
  const count = new Map();
  matches.forEach((m) => [m.home, m.away].forEach((t) => count.set(t, (count.get(t) || 0) + 1)));
  // Senza partite: la prima riga della pagina è il nome della squadra.
  const first = clean((sections.head || [])[0] || '');
  const pageTeam = [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || (first.length <= 40 && /\p{L}{3}/u.test(first) ? first : '');
  const ref = teamName || pageTeam;
  const teamOk = !teamName || !pageTeam || sameTeam(pageTeam, teamName);

  const results = matches.flatMap((m) => {
    const sh = teamSimilarity(ref, m.home), sa = teamSimilarity(ref, m.away);
    if (Math.max(sh, sa) < 0.5) return [];
    const home = sh >= sa;
    return [{ date: m.date, home, against: home ? m.away : m.home, gf: home ? m.gh : m.ga, gs: home ? m.ga : m.gh, competition: '' }];
  });

  // Classifiche dei giocatori → un giocatore con tutti i suoi numeri.
  const rankings = {};
  const byKey = new Map();
  for (const k of Object.keys(UNIT)) {
    if (!sections[k]) continue;
    const r = readRanking(sections[k], k);
    rankings[k] = { shown: r.list.length, total: r.total };
    if (!FIELD[k]) continue;
    for (const it of r.list) {
      const key = playerKey(it.name);
      const p = byKey.get(key) || { name: it.name };
      if (it.role && !p.role) p.role = it.role;
      p[FIELD[k]] = it.value;
      if (k === 'apps') p.starts = it.starts;
      byKey.set(key, p);
    }
  }
  const players = [...byKey.values()].map((p) => ({ id: playerKey(p.name).replace(/\s+/g, '-'), ...p }));

  const pick = (keys) => Object.fromEntries(keys.filter((k) => numbers[k] != null && Number.isFinite(numbers[k])).map((k) => [k, numbers[k]]));
  const standing = pick(['pos', 'pts', 'g', 'v', 'n', 'p', 'gf', 'gs']);
  const stats = {
    ...pick(['avgGoals', 'streakW', 'streakD', 'streakL', 'unbeaten', 'penalties', 'penFor', 'penAgainst', 'avgAge', 'yellow', 'red', 'playersUsed']),
    ...(highlights.length ? { highlights } : {}),
    ...(numbers.topScorer ? { topScorers: [numbers.topScorer] } : {}),
    ...(Object.keys(rankings).length ? { rankings } : {})
  };

  return {
    pageTeam, teamOk,
    standing: Object.keys(standing).length ? standing : null,
    stats: Object.keys(stats).length ? stats : null,
    results, players
  };
}
