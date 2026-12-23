// Analisi dell'avversario: funzioni pure, senza Firestore né React, così si
// possono provare da sole. I dati arrivano incollati dall'utente (rosa e
// risultati copiati da Tuttocampo, dal comunicato del CRL o scritti a mano):
// l'app non scarica nulla da siti esterni.

import { slug } from './seedData';
import { toDate } from './format';

export const SCOUT_ROLES = {
  POR: { label: 'Portiere', plural: 'Portieri', short: 'POR', order: 1 },
  DIF: { label: 'Difensore', plural: 'Difensori', short: 'DIF', order: 2 },
  CEN: { label: 'Centrocampista', plural: 'Centrocampisti', short: 'CEN', order: 3 },
  ATT: { label: 'Attaccante', plural: 'Attaccanti', short: 'ATT', order: 4 }
};

export const scoutId = (name = '') => slug(name.trim()).replace(/^-+|-+$/g, '') || 'avversario';

/* ---------------- nomi delle squadre ---------------- */

// Sigle e parole che non distinguono una squadra dall'altra.
const GENERIC = new Set([
  'asd', 'ssd', 'ssdarl', 'ssdrl', 'srl', 'arl', 'rl', 'ac', 'acd', 'as', 'us', 'usd', 'gs', 'gsd', 'fc', 'sc', 'ss', 'cs',
  'pol', 'pold', 'polisportiva', 'calcio', 'sport', 'sportiva', 'societa', 'football', 'club', 'academy', 'di', 'del', 'della', 'de'
]);

// «U.S.», «A.S.D.» sono sigle: si tolgono i punti prima di spezzare il nome,
// e le lettere isolate non distinguono una squadra dall'altra.
const teamTokens = (name = '') =>
  name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\./g, '')
    .split(/[^a-z0-9]+/).filter((t) => t.length > 1 && !GENERIC.has(t));

// Il nome senza sigle generiche, spazi e punti: «Or. Pa. S.» e «OR.PA.S.» diventano entrambi «orpas».
const compactName = (name = '') =>
  name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z0-9]+/).filter((t) => t && !GENERIC.has(t)).join('');

/** 0..1: quanto due nomi indicano la stessa squadra ("Leone XIII" ≈ "SSDARL Leone XIII Sport"). */
export function teamSimilarity(a, b) {
  const ca = compactName(a);
  if (ca.length >= 3 && ca === compactName(b)) return 1;
  const ta = teamTokens(a), tb = new Set(teamTokens(b));
  if (!ta.length || !tb.size) return 0;
  const common = ta.filter((t) => tb.has(t)).length;
  return common / Math.min(ta.length, tb.size);
}
export const sameTeam = (a, b) => teamSimilarity(a, b) >= 0.6;

/* ---------------- date ---------------- */

const pad = (n) => String(n).padStart(2, '0');
export const isoDay = (d) => (d ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` : '');

export function fmtDay(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y.slice(2)}`;
}

function isoFromParts(d, m, y) {
  const dt = new Date(Number(y), Number(m) - 1, Number(d));
  return Number.isNaN(dt.getTime()) || dt.getDate() !== Number(d) ? '' : isoDay(dt);
}

/** Età (anni compiuti) alla data di riferimento; con il solo anno di nascita usa la «classe». */
export function playerAge(p, ref = new Date()) {
  if (p?.birthDate) {
    const b = new Date(p.birthDate + 'T12:00:00');
    if (!Number.isNaN(b.getTime())) {
      let a = ref.getFullYear() - b.getFullYear();
      if (ref.getMonth() < b.getMonth() || (ref.getMonth() === b.getMonth() && ref.getDate() < b.getDate())) a--;
      return a;
    }
  }
  if (p?.birthYear) return ref.getFullYear() - Number(p.birthYear);
  return null;
}
export const birthYearOf = (p) => (p?.birthDate ? Number(p.birthDate.slice(0, 4)) : p?.birthYear ? Number(p.birthYear) : null);

/* ---------------- rosa incollata ---------------- */

const ROLE_WORDS = [
  [/^(portiere|portieri|por|pt|gk)$/i, 'POR'],
  [/^(difensore|difensori|dif|terzino|centrale|dc|td|ts|df)$/i, 'DIF'],
  [/^(centrocampista|centrocampisti|cen|cc|cdc|mediano|mezzala|regista|trequartista|trq|esterno|cc)$/i, 'CEN'],
  [/^(attaccante|attaccanti|att|punta|ala|prima punta|seconda punta|pc)$/i, 'ATT']
];
const ROLE_LETTERS = { P: 'POR', D: 'DIF', C: 'CEN', A: 'ATT' };

// Parole che compaiono nelle tabelle copiate ma non fanno parte del nome.
const NOISE = new Set([
  'anni', 'anno', 'classe', 'nato', 'nata', 'il', 'nel', 'presenze', 'presenza', 'pres', 'gol', 'reti', 'rete', 'goal',
  'ruolo', 'giocatore', 'giocatori', 'nome', 'cognome', 'data', 'nascita', 'eta', 'età', 'minuti', 'min', 'ammonizioni',
  'espulsioni', 'pg', 'squadra', 'rosa', 'n', 'nr', 'num', 'maglia', 'scheda'
]);

const titleCase = (s) => s.toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (m, sep, ch) => sep + ch.toUpperCase());

function roleOf(word) {
  for (const [re, role] of ROLE_WORDS) if (re.test(word)) return role;
  return null;
}

/** Legge una riga «libera»: restituisce i campi trovati (nome compreso, se c'è). */
function readLine(line, refYear) {
  let rest = ` ${line} `;
  const out = {};

  const date = rest.match(/(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})/);
  if (date) {
    const iso = isoFromParts(date[1], date[2], date[3]);
    if (iso) out.birthDate = iso;
    rest = rest.replace(date[0], ' ');
  }
  if (!out.birthDate) {
    const age = rest.match(/\b(\d{2})\s*anni\b/i);
    if (age) { out.birthYear = refYear - Number(age[1]); rest = rest.replace(age[0], ' '); }
  }
  if (!out.birthDate && !out.birthYear) {
    const year = rest.match(/\b(19[5-9]\d|20[0-2]\d)\b/);
    if (year) { out.birthYear = Number(year[1]); rest = rest.replace(year[0], ' '); }
  }

  const words = rest.split(/[\s\t;,|()]+/).filter(Boolean);
  const nameParts = [];
  const nums = [];
  for (const w of words) {
    const clean = w.replace(/[.:]+$/, '');
    if (/^\d{1,3}$/.test(clean)) { nums.push(Number(clean)); continue; }
    const role = roleOf(clean);
    if (role) { out.role = out.role || role; continue; }
    if (/^[PDCA]$/.test(clean)) { out.role = out.role || ROLE_LETTERS[clean]; continue; }
    if (NOISE.has(clean.toLowerCase())) continue;
    if (/\p{L}{2,}/u.test(clean) || /^\p{L}['’]?$/u.test(clean)) nameParts.push(clean);
  }
  // Con due o più numeri gli ultimi due sono presenze e gol (un eventuale
  // numero di maglia sta prima); con uno solo sono le presenze.
  if (nums.length >= 2) { out.apps = nums[nums.length - 2]; out.goals = nums[nums.length - 1]; }
  else if (nums.length === 1) out.apps = nums[0];

  const name = nameParts.join(' ').trim();
  if (name.replace(/[^\p{L}]/gu, '').length >= 3) out.name = name === name.toUpperCase() ? titleCase(name) : name;
  return out;
}

/** Tabella con intestazione (copiata da un foglio o separata da tab/;): colonne riconosciute per nome. */
function readTable(rows, refYear) {
  const header = rows[0].map((c) => c.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim());
  const col = (...keys) => header.findIndex((h) => keys.some((k) => h === k || h.startsWith(k)));
  const ix = {
    name: col('giocatore', 'nome e cognome', 'cognome e nome', 'nominativo'),
    surname: col('cognome'),
    first: col('nome'),
    role: col('ruolo'),
    birth: col('data di nascita', 'nascita', 'nato'),
    year: col('anno', 'classe'),
    age: col('eta'),
    apps: col('presenze', 'pres', 'pg'),
    goals: col('gol', 'reti', 'goal'),
    note: col('note')
  };
  if (ix.name < 0 && ix.surname < 0 && ix.first < 0) return null;

  // Tuttocampo ripete il nome (testo del logo + nome): la riga ha una cella in
  // più dell'intestazione e tutte le colonne slittano. Si toglie il doppione.
  const align = (cells) => {
    if (cells.length <= header.length) return cells;
    const c = [...cells];
    for (let i = 0; i + 1 < c.length && c.length > header.length; i++) {
      if (c[i].trim() && c[i].trim().toLowerCase() === c[i + 1].trim().toLowerCase()) c.splice(i + 1, 1);
    }
    return c;
  };

  const out = rows.slice(1).map((raw) => {
    const cells = align(raw);
    const get = (i) => (i >= 0 ? (cells[i] || '').trim() : '');
    let name = get(ix.name);
    if (!name) name = [get(ix.surname), ix.first !== ix.surname ? get(ix.first) : ''].filter(Boolean).join(' ');
    if (!name) return null;
    const p = { name: name === name.toUpperCase() ? titleCase(name) : name };
    const role = get(ix.role).split(/\s+/).map(roleOf).find(Boolean) || ROLE_LETTERS[get(ix.role).toUpperCase()];
    if (role) p.role = role;
    const birth = readLine(get(ix.birth) || get(ix.year), refYear);
    if (birth.birthDate) p.birthDate = birth.birthDate;
    else if (birth.birthYear) p.birthYear = birth.birthYear;
    else if (/^\d{2}$/.test(get(ix.age))) p.birthYear = refYear - Number(get(ix.age));
    if (/^\d+$/.test(get(ix.apps))) p.apps = Number(get(ix.apps));
    if (/^\d+$/.test(get(ix.goals))) p.goals = Number(get(ix.goals));
    if (get(ix.note)) p.note = get(ix.note);
    return p;
  }).filter(Boolean);
  // Presenze tutte a zero ma con gol segnati: colonna non compilata, meglio non mostrarla.
  if (out.some((p) => p.goals > 0) && out.every((p) => !p.apps)) out.forEach((p) => { delete p.apps; });
  return out;
}

export const playerKey = (name) => teamTokens(name).sort().join(' ') || name.toLowerCase();

/**
 * Trasforma il testo incollato in giocatori. Accetta una riga per giocatore
 * («Mario Rossi Attaccante 12/03/2001 6 3»), tabelle con intestazione e il
 * formato «a blocchi» che si ottiene copiando dal telefono (nome su una riga,
 * ruolo e data sulle righe successive).
 */
export function parseRoster(text = '', ref = new Date()) {
  const refYear = ref.getFullYear();
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return [];

  const delimited = lines.filter((l) => /\t|;/.test(l)).length >= Math.max(2, lines.length * 0.6);
  let parsed = null;
  if (delimited) parsed = readTable(lines.map((l) => l.split(/\t|;/)), refYear);

  if (!parsed) {
    parsed = [];
    for (const line of lines) {
      const f = readLine(line.replace(/\t|;/g, ' '), refYear);
      if (f.name) parsed.push(f);
      else if (parsed.length) {
        // Riga senza nome: completa il giocatore precedente.
        const prev = parsed[parsed.length - 1];
        for (const k of ['role', 'birthDate', 'birthYear', 'apps', 'goals']) if (prev[k] == null && f[k] != null) prev[k] = f[k];
      }
    }
  }

  const seen = new Map();
  for (const p of parsed) {
    const key = playerKey(p.name);
    if (!seen.has(key)) seen.set(key, { id: key.replace(/\s+/g, '-'), ...p });
  }
  return [...seen.values()];
}

// Campi di un giocatore che un'importazione può aggiornare (dalla rosa o dalle
// classifiche della pagina «Stats» di Tuttocampo: assist, minuti, titolarità, MVP).
const PLAYER_FIELDS = ['role', 'birthDate', 'birthYear', 'apps', 'goals', 'assists', 'minutes', 'starts', 'mvp', 'minPerGoal'];

/** Unisce i giocatori importati a quelli già salvati: aggiorna i campi nuovi, non cancella le note. */
export function mergeRoster(current = [], incoming = []) {
  const byKey = new Map(current.map((p) => [playerKey(p.name), { ...p }]));
  for (const p of incoming) {
    const key = playerKey(p.name);
    const old = byKey.get(key);
    if (!old) { byKey.set(key, p); continue; }
    for (const k of PLAYER_FIELDS) if (p[k] != null && p[k] !== '') old[k] = p[k];
  }
  return [...byKey.values()];
}

/* ---------------- risultati incollati ---------------- */

/**
 * Una riga per partita, con o senza data: «04/10 Pro Peschiera - Leone XIII 4-0»,
 * «Pro Peschiera 4 - 0 Leone XIII», anche più gare in fila dal comunicato.
 * Tiene solo le partite in cui gioca la squadra analizzata.
 */
export function parseResults(text = '', teamName = '', ref = new Date()) {
  const results = [];
  let skipped = 0;
  for (const raw of text.split(/\r?\n/)) {
    let line = raw.replace(/["“”]/g, '').replace(/\s+/g, ' ').trim();
    if (!line) continue;

    let date = '';
    const d = line.match(/(?:^|\s)(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2,4}))?(?=\s|$)/);
    if (d) {
      let y = d[3] ? Number(d[3].length === 2 ? '20' + d[3] : d[3]) : ref.getFullYear();
      let iso = isoFromParts(d[1], d[2], y);
      // Senza anno: una data di molto successiva a oggi è dell'anno scorso.
      if (!d[3] && iso && new Date(iso) - ref > 45 * 86400000) iso = isoFromParts(d[1], d[2], y - 1);
      date = iso;
      line = line.replace(d[0], ' ').trim();
    }
    const competition = /coppa/i.test(line) ? 'Coppa' : '';
    line = line.replace(/\((?:coppa[^)]*|campionato|andata|ritorno)\)/ig, ' ').replace(/\bcoppa\b.*?:/i, ' ').trim();

    let m = line.match(/^(.+?)\s+[-–]\s+(.+?)\s+(\d{1,2})\s*[-–:]\s*(\d{1,2})\b/);
    let home, away, hs, as;
    if (m) [, home, away, hs, as] = m;
    else if ((m = line.match(/^(.+?)\s+(\d{1,2})\s*[-–:]\s*(\d{1,2})\s+(.+)$/))) [, home, hs, as, away] = m;
    if (!m) { skipped++; continue; }

    const sh = teamSimilarity(teamName, home), sa = teamSimilarity(teamName, away);
    if (Math.max(sh, sa) < 0.5) { skipped++; continue; }
    const atHome = sh >= sa;
    results.push({
      date,
      home: atHome,
      against: (atHome ? away : home).trim(),
      gf: Number(atHome ? hs : as),
      gs: Number(atHome ? as : hs),
      competition
    });
  }
  return { results, skipped };
}

/** Ordine: dalla più recente. Senza data contano come inserite per ultime. */
export function sortResults(results = []) {
  return results
    .map((r, i) => ({ ...r, _i: i }))
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.round || 0) - (a.round || 0) || b._i - a._i)
    .map(({ _i, ...r }) => r);
}

const dayDiff = (a, b) => Math.abs(new Date(a) - new Date(b)) / 86400000;

/**
 * Stessa partita da due fonti (comunicato CRL con la data esatta, Tuttocampo
 * con la data stimata dalla giornata): stesso avversario, stesso punteggio,
 * date vicine o mancanti. Vince la data esatta.
 */
function samePlayed(a, b) {
  if (!sameTeam(a.against || '', b.against || '') || a.gf !== b.gf || a.gs !== b.gs || a.home !== b.home) return false;
  if (a.round != null && b.round != null && a.round !== b.round) return false;
  if (!a.date || !b.date) return true;
  return a.date === b.date || ((a.dateApprox || b.dateApprox) && dayDiff(a.date, b.date) <= 5);
}

export function mergeResults(current = [], incoming = []) {
  const list = [...current];
  for (const r of incoming) {
    const i = list.findIndex((x) => samePlayed(x, r));
    if (i < 0) { list.push(r); continue; }
    const old = list[i];
    const exact = old.date && !old.dateApprox ? old : r.date && !r.dateApprox ? r : old.date ? old : r;
    list[i] = { ...old, ...r, date: exact.date, dateApprox: exact === old ? old.dateApprox : r.dateApprox, round: r.round ?? old.round };
    if (!list[i].dateApprox) delete list[i].dateApprox;
    if (list[i].round == null) delete list[i].round;
  }
  return sortResults(list);
}

export const outcome = (r) => (r.gf > r.gs ? 'V' : r.gf === r.gs ? 'N' : 'P');

export function formOf(results = [], n = 3, filter = () => true) {
  const list = sortResults(results).filter(filter).slice(0, n);
  const pts = list.reduce((s, r) => s + (outcome(r) === 'V' ? 3 : outcome(r) === 'N' ? 1 : 0), 0);
  const gf = list.reduce((s, r) => s + r.gf, 0);
  const gs = list.reduce((s, r) => s + r.gs, 0);
  const count = (o) => list.filter((r) => outcome(r) === o).length;
  return { list, played: list.length, pts, max: list.length * 3, gf, gs, v: count('V'), n: count('N'), p: count('P') };
}

/* ---------------- rosa ---------------- */

export function rosterSummary(players = [], ref = new Date()) {
  const ages = players.map((p) => playerAge(p, ref)).filter((a) => a != null && a > 12 && a < 60);
  const avg = ages.length ? ages.reduce((a, b) => a + b, 0) / ages.length : null;
  const goals = players.reduce((s, p) => s + (p.goals || 0), 0);
  const scorers = players.filter((p) => p.goals > 0).sort((a, b) => b.goals - a.goals || (a.apps || 0) - (b.apps || 0));
  const regulars = players.filter((p) => p.apps > 0).sort((a, b) => b.apps - a.apps);
  const byRole = Object.fromEntries(Object.keys(SCOUT_ROLES).map((r) => [r, players.filter((p) => p.role === r).length]));
  return {
    count: players.length,
    withAge: ages.length,
    avgAge: avg,
    young: ages.filter((a) => a <= 21).length,
    veterans: ages.filter((a) => a >= 30).length,
    oldest: ages.length ? Math.max(...ages) : null,
    youngest: ages.length ? Math.min(...ages) : null,
    goals,
    scorers,
    regulars,
    byRole
  };
}

export function sortRoster(players = []) {
  return [...players].sort((a, b) =>
    (SCOUT_ROLES[a.role]?.order || 9) - (SCOUT_ROLES[b.role]?.order || 9) || (a.name || '').localeCompare(b.name || '', 'it'));
}

/* ---------------- numeri della pagina «Stats» di Tuttocampo ---------------- */

/** Le sei fasce del grafico «Gol per minuto». */
export const BAND_LABELS = ["1'-15'", "16'-30'", "31'-45'+", "46'-60'", "61'-75'", "76'-90'+"];
const BAND_TEXT = ['tra il 1′ e il 15′', 'tra il 16′ e il 30′', 'tra il 31′ e la fine del primo tempo', 'tra il 46′ e il 60′', 'tra il 61′ e il 75′', 'dopo il 75′'];

/**
 * La fascia di minuti in cui si concentrano i gol, se è netta: almeno 4 gol e
 * un quarto del totale, e nessun'altra fascia con lo stesso numero.
 */
export function peakBand(arr) {
  if (!Array.isArray(arr) || arr.length !== 6 || arr.some((x) => !Number.isFinite(x))) return null;
  const tot = arr.reduce((a, b) => a + b, 0);
  const max = Math.max(...arr);
  if (tot < 8 || max < 4 || max / tot < 0.25 || arr.filter((x) => x === max).length > 1) return null;
  const i = arr.indexOf(max);
  return { i, n: max, tot, text: BAND_TEXT[i] };
}

// Campi che arrivano dalle schermate dei grafici: il resto arriva anche dal testo.
const CHART_KEYS = ['ptsHome', 'ptsAway', 'gfHome', 'gfAway', 'gsHome', 'gsAway', 'halves', 'bands'];

/** Aggiunge a `base` i valori presenti in `add` (niente null né elenchi vuoti). */
export function mergeTcStats(base = {}, add = {}) {
  const out = { ...(base || {}) };
  Object.entries(add || {}).forEach(([k, v]) => {
    if (v == null || (Array.isArray(v) && !v.length)) return;
    out[k] = v;
  });
  return out;
}
export const hasChartStats = (s = {}) => CHART_KEYS.some((k) => s?.[k] != null);
/** Numeri dei riquadri (serie, rigori, età…): dal testo, o da una schermata della pagina vecchia. */
const hasNumberStats = (s = {}) => Object.entries(s || {}).some(([k, v]) => !CHART_KEYS.includes(k) && v != null && !(Array.isArray(v) && !v.length));

/**
 * I numeri di Tuttocampo da salvare nella scheda: quelli già salvati più i
 * nuovi (sui campi in comune il testo vince sulle schermate). Ogni data dice da
 * quando valgono i suoi dati: `asOf` i numeri, `chartsAsOf` i grafici. Una sola
 * schermata dei grafici non rende «di oggi» i numeri importati giorni prima.
 */
export function tcStatsPatch(current = {}, shotStats = null, textStats = null, day = '') {
  const out = mergeTcStats(mergeTcStats(current || {}, shotStats), textStats);
  if (hasNumberStats(textStats) || hasNumberStats(shotStats)) out.asOf = day;
  if (hasChartStats(shotStats)) out.chartsAsOf = day;
  return out;
}

/** Giocatori con i numeri di Tuttocampo, dai più impiegati: minuti, presenze, gol + assist. */
export function keyPlayers(players = []) {
  const v = (x) => Number(x) || 0;
  return players
    .filter((p) => [p.minutes, p.apps, p.goals, p.assists, p.mvp].some((x) => x != null && x !== ''))
    .sort((a, b) => v(b.minutes) - v(a.minutes) || v(b.apps) - v(a.apps) || (v(b.goals) + v(b.assists)) - (v(a.goals) + v(a.assists)) || v(b.mvp) - v(a.mvp));
}

/** Il rifinitore: più assist (almeno 4). */
export function assistMan(players = []) {
  return [...players].filter((p) => Number(p.assists) >= 4).sort((a, b) => b.assists - a.assists || (b.goals || 0) - (a.goals || 0))[0] || null;
}

/** Sempre titolari: in campo dall'inizio in tutte le gare, o tutte tranne una. */
export function everStarters(players = [], games = 0) {
  if (games < 5) return [];
  return players.filter((p) => Number(p.starts) >= games - 1).sort((a, b) => (SCOUT_ROLES[a.role]?.order || 9) - (SCOUT_ROLES[b.role]?.order || 9));
}

/* ---------------- precedenti dal nostro calendario ---------------- */

export function headToHead(events = [], name = '') {
  return events
    .filter((e) => e.type === 'match' && e.scoreHome != null && sameTeam(e.opponent || '', name))
    .map((e) => {
      const us = e.home === false ? e.scoreAway : e.scoreHome;
      const them = e.home === false ? e.scoreHome : e.scoreAway;
      return { id: e.id, date: toDate(e.date), home: e.home !== false, us, them, competition: e.competition };
    })
    .sort((a, b) => b.date - a.date);
}

/* ---------------- assenti ---------------- */

/**
 * L'elenco «Squalificati e assenti» diviso per ciò che dice ogni voce. Lo
 * riempiono lo staff («Rossi – 1 giornata») e l'aggiornamento automatico, che
 * ci scrive anche i diffidati, le squalifiche già scontate e «Nessuna
 * squalifica…»: contati tutti insieme, la Home annunciava squalificati che non
 * c'erano. `out`: non giocano; `diffidati`: giocano ma rischiano; `info`: il resto.
 */
export function splitAbsent(list = []) {
  const res = { out: [], diffidati: [], info: [] };
  (list || []).filter((x) => typeof x === 'string' && x.trim()).forEach((raw) => {
    const s = raw.trim();
    const name = s.split(/\s[–-]\s/)[0].trim();
    if (/^nessun/i.test(s)) res.info.push(s);
    // «diffidato: alla prossima ammonizione salta la gara dopo»: contro di noi gioca.
    else if (/diffid/i.test(s) && /(prossima|altra) ammonizione|se (viene )?ammonito/i.test(s)) res.diffidati.push(name);
    // «scontate 8/11 e 15/11, resta fuori contro di noi (4ª su 5)»: scontata solo in parte, manca ancora.
    else if (/salta la gara|\bresta fuori|\bnon disponibile|indisponibile|\bnon (ancora )?scontat/i.test(s)) res.out.push(s);
    else if (/squalificat/i.test(s) && !/scontat/i.test(s)) res.out.push(s);
    else if (/diffid/i.test(s)) res.diffidati.push(name);
    else if (/scontat|\bdisponibile contro di noi/i.test(s)) res.info.push(s);
    else res.out.push(s);
  });
  return res;
}

/* ---------------- sintesi ---------------- */

const one = (x) => x.toLocaleString('it-IT', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const formString = (list) => list.map(outcome).join(' ');

/**
 * Le osservazioni che contano prima di una partita, in ordine di utilità.
 * `match` è la nostra prossima gara contro di loro (può mancare).
 */
export function buildScoutInsights(scout = {}, { match, ref = new Date(), h2h = [] } = {}) {
  const out = [];
  const st = scout.standing || {};
  const results = scout.results || [];
  const g = Number(st.g) || 0;

  if (st.pos) {
    const rec = g ? ` (${st.v ?? 0}V ${st.n ?? 0}N ${st.p ?? 0}P)` : '';
    out.push({ tone: 'info', text: `${st.pos}° in classifica${st.of ? ` su ${st.of}` : ''} con ${st.pts ?? 0} punti in ${g} partite${rec}.` });
  }

  const f = formOf(results, 3);
  if (f.played) {
    out.push({
      tone: f.pts >= 7 ? 'warn' : f.v === 0 ? 'ok' : 'info',
      text: `${f.played === 1 ? 'Ultima partita' : `Ultime ${f.played}`}: ${formString(f.list)}${f.played > 1 ? ' (dalla più recente)' : ''} — ${f.pts} ${f.pts === 1 ? 'punto' : 'punti'} su ${f.max}, ${f.gf} gol fatti e ${f.gs} subiti.`
    });
    if (f.played >= 3 && f.v === 0) out.push({ tone: 'ok', text: `Senza vittorie nelle ultime ${f.played}: squadra in difficoltà, ma anche affamata di punti.` });
    if (f.played >= 3 && f.v === f.played) out.push({ tone: 'warn', text: `${f.played} vittorie di fila: arrivano in fiducia.` });
  }

  // Medie: dalla classifica se c'è (più completa), altrimenti dai risultati inseriti.
  const games = g || results.length;
  const gf = g ? Number(st.gf) || 0 : results.reduce((s, r) => s + r.gf, 0);
  const gs = g ? Number(st.gs) || 0 : results.reduce((s, r) => s + r.gs, 0);
  if (games >= 2) {
    if (gs / games >= 2) out.push({ tone: 'ok', text: `Difesa vulnerabile: ${one(gs / games)} gol subiti a partita. Conviene attaccarli con continuità.` });
    else if (gs / games <= 0.75) out.push({ tone: 'warn', text: `Difesa solida: solo ${one(gs / games)} gol subiti a partita.` });
    if (gf / games >= 2) out.push({ tone: 'warn', text: `Attacco pericoloso: ${one(gf / games)} gol segnati a partita.` });
    else if (gf / games <= 0.75) out.push({ tone: 'ok', text: `Fanno fatica a segnare: ${one(gf / games)} gol a partita.` });
  }

  // Rendimento nel campo in cui li affrontiamo.
  if (match) {
    const theyHome = match.home === false;
    const split = formOf(results, 99, (r) => r.home === theyHome);
    const tcs = scout.tcStats || {};
    const [pts, gfx, gsx] = theyHome ? [tcs.ptsHome, tcs.gfHome, tcs.gsHome] : [tcs.ptsAway, tcs.gfAway, tcs.gsAway];
    if (split.played >= 2) {
      out.push({ tone: 'info', text: `${theyHome ? 'In casa' : 'In trasferta'}: ${split.v}V ${split.n}N ${split.p}P, ${split.gf} fatti e ${split.gs} subiti.` });
    } else if (pts != null) {
      out.push({ tone: 'info', text: `${theyHome ? 'In casa' : 'In trasferta'}: ${pts} punti${gfx != null ? `, ${gfx} gol fatti e ${gsx ?? '?'} subiti` : ''} (Tuttocampo).` });
    }
  }

  // Dalla pagina «Stats» di Tuttocampo: quando segnano e subiscono, chi rifinisce, chi gioca sempre.
  const tc = scout.tcStats || {};
  const bandAgainst = peakBand(tc.bands?.against), bandFor = peakBand(tc.bands?.for);
  if (bandAgainst) out.push({ tone: 'ok', text: `Subiscono di più ${bandAgainst.text}: ${bandAgainst.n} dei ${bandAgainst.tot} gol con il minuto registrato.` });
  if (bandFor) out.push({ tone: 'warn', text: `Segnano di più ${bandFor.text}: ${bandFor.n} dei ${bandFor.tot} gol con il minuto registrato.` });
  const [f1, f2] = tc.halves?.for || [];
  if (Number.isFinite(f1) && Number.isFinite(f2) && f1 + f2 >= 8 && Math.max(f1, f2) >= 1.4 * Math.min(f1, f2)) {
    out.push({ tone: 'info', text: `Segnano soprattutto nel ${f2 > f1 ? 'secondo' : 'primo'} tempo: ${Math.max(f1, f2)} gol contro ${Math.min(f1, f2)}.` });
  }
  const [a1, a2] = tc.halves?.against || [];
  if (Number.isFinite(a1) && Number.isFinite(a2) && a1 + a2 >= 8 && Math.max(a1, a2) >= 1.4 * Math.min(a1, a2)) {
    out.push({ tone: 'info', text: `Subiscono soprattutto nel ${a2 > a1 ? 'secondo' : 'primo'} tempo: ${Math.max(a1, a2)} gol contro ${Math.min(a1, a2)}.` });
  }
  const am = assistMan(scout.players || []);
  if (am) out.push({ tone: 'warn', text: `Uomo assist: ${am.name}, ${am.assists} assist${am.goals ? ` e ${am.goals} gol` : ''}.` });
  const fixedXI = everStarters(scout.players || [], g);
  if (fixedXI.length) out.push({ tone: 'info', text: `Sempre titolari: ${fixedXI.map((p) => `${p.name}${p.role ? ` (${SCOUT_ROLES[p.role]?.short || p.role})` : ''}`).join(', ')}.` });

  const roster = rosterSummary(scout.players || [], ref);
  if (roster.withAge >= 5) {
    const parts = [`età media ${one(roster.avgAge)} anni`];
    if (roster.young) parts.push(`${roster.young} ${roster.young === 1 ? 'giocatore' : 'giocatori'} di 21 anni o meno`);
    if (roster.veterans) parts.push(`${roster.veterans} over 30`);
    const label = roster.avgAge < 23 ? 'Rosa giovane' : roster.avgAge > 27 ? 'Rosa esperta' : 'Rosa';
    out.push({ tone: 'info', text: `${label}: ${parts.join(', ')}.` });
  }
  // Gol di squadra: la classifica può contarne più di quelli attribuiti in rosa.
  const teamGoals = Math.max(roster.goals, Number(st.gf) || 0);
  if (teamGoals >= 3 && roster.scorers[0]) {
    const top = roster.scorers[0];
    const share = top.goals / teamGoals;
    if (share >= 0.4) out.push({ tone: 'warn', text: `Dipendono da ${top.name}: ${top.goals} dei loro ${teamGoals} gol. Va limitato.` });
    else out.push({ tone: 'info', text: `Gol distribuiti: il migliore è ${top.name} con ${top.goals}.` });
  }

  const absent = splitAbsent(scout.suspended);
  if (absent.out.length) out.push({ tone: 'ok', text: `Assenti: ${absent.out.join(', ')}.` });
  if (absent.diffidati.length) out.push({ tone: 'info', text: `In diffida: ${absent.diffidati.join(', ')}.` });

  if (h2h.length) {
    const last = h2h[0];
    const res = last.us > last.them ? 'vinta' : last.us === last.them ? 'pareggiata' : 'persa';
    out.push({ tone: 'info', text: `Ultimo precedente: ${res} ${last.us}-${last.them} (${last.home ? 'in casa' : 'in trasferta'}).` });
  }
  return out;
}

/** Testo pronto da incollare su WhatsApp allo staff. */
/** Dati dai comunicati CRL (crl-settimo.json → avversari) per la squadra indicata, se ci sono. */
export function crlForTeam(avversari = [], name = '', ref = new Date()) {
  const today = isoDay(ref);
  return (avversari || []).find((o) => o?.squadra && sameTeam(o.squadra, name) && (!o.data || o.data >= today)) || null;
}

/**
 * Riepilogo da condividere (WhatsApp o altre app): sezioni con titolo in
 * grassetto, una riga per dato, solo ciò che c'è. Il formato *grassetto* e
 * _corsivo_ è quello di WhatsApp; altrove resta leggibile come testo semplice.
 */
export function shareText(scout = {}, { match, insights = [], ref = new Date(), clubName = 'Settimo Milanese', crl = null, h2h = [] } = {}) {
  const out = [];
  const section = (title, rows) => { const r = rows.filter(Boolean); if (r.length) out.push('', `*${title}*`, ...r); };

  // Intestazione: chi, quando, dove.
  out.push(`🔍 *SCHEDA AVVERSARIO*`, `*${(scout.name || '').toUpperCase()}*`);
  if (match) {
    const d = toDate(match.date);
    const when = d ? d.toLocaleString('it-IT', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Rome' }) : '';
    out.push('');
    out.push(`⚽ ${match.home === false ? `${scout.name} – ${clubName}` : `${clubName} – ${scout.name}`} (${match.home === false ? 'in trasferta' : 'in casa'})`);
    if (when) out.push(`📅 ${when.charAt(0).toUpperCase()}${when.slice(1)}`);
    if (match.competition) out.push(`🏆 ${match.competition}`);
    if (match.venue) out.push(`📍 ${match.venue}`);
  }

  const st = scout.standing || {};
  if (st.pos != null || st.pts != null) {
    section('📊 Classifica', [
      `${st.pos ?? '?'}°${st.of ? ` su ${st.of}` : ''} · ${st.pts ?? '?'} punti in ${st.g ?? '?'} gare`,
      `${st.v ?? '?'} V · ${st.n ?? '?'} N · ${st.p ?? '?'} P${st.gf != null || st.gs != null ? ` · gol ${st.gf ?? '?'}-${st.gs ?? '?'}` : ''}`
    ]);
  }

  const form = formOf(scout.results || [], 5);
  if (form.played) {
    section(`📈 Ultime ${form.played} partite (${form.list.map(outcome).join(' ')})`,
      form.list.map((r) => `• ${r.date ? `${fmtDay(r.date)} ` : r.round ? `${r.round}ª ` : ''}${r.home ? 'vs' : '@'} ${r.against} ${r.gf}-${r.gs}`));
  }

  // Chi non ci sarà: dai comunicati ufficiali, poi quanto segnato a mano.
  const squal = crl?.squalificati || [];
  const diff = crl?.diffidati || [];
  const others = splitAbsent(scout.suspended).out.filter((x) => !squal.some((q) => x.toUpperCase().includes(q.nome.split(' ')[0])));
  if (crl) {
    section('🟥 Squalificati', [
      ...squal.map((q) => `• ${teamTitle(q.nome)}${q.ruolo && q.ruolo !== 'calciatore' ? ` (${q.ruolo})` : ''} – ${q.sanzione}${q.doc ? ` _(${q.doc.replace('Comunicato Ufficiale', 'CU')}${q.date ? ` del ${fmtDay(q.date)}` : ''})_` : ''}`),
      !squal.length && '• nessuno nei comunicati delle ultime settimane'
    ]);
    if (diff.length) section('⚠️ Diffidati', [`• ${diff.map((x) => teamTitle(x.nome)).join(', ')}`]);
  }
  // Assenze segnate a mano (squalifiche non ancora nei comunicati, infortuni).
  if (others.length) section(crl ? '🚑 Altri assenti' : '🟥 Assenti', others.map((x) => `• ${x}`));

  if (insights.length) section('💡 In sintesi', insights.map((i) => `• ${i.text}`));

  const roster = rosterSummary(scout.players || [], ref);
  if (roster.scorers.length) {
    section('🎯 Marcatori', roster.scorers.slice(0, 3).map((p) => `• ${p.name} – ${p.goals} gol${p.apps ? ` in ${p.apps} presenze` : ''}`));
  }

  const n = scout.notes || {};
  const notes = [['Modulo', n.modulo], ['Punti di forza', n.forza], ['Punti deboli', n.debolezza], ['Palle inattive', n.piazzati], ['Da tenere d\'occhio', n.chiave], ['Note', n.altro]]
    .filter(([, v]) => v && v.trim());
  if (notes.length) section('📝 Note tecniche', notes.map(([k, v]) => `• ${k}: ${v.trim().replace(/\n+/g, ' · ')}`));

  if (h2h.length) {
    section('🤝 Precedenti', h2h.slice(0, 3).map((r) => `• ${r.date ? r.date.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: '2-digit' }) : ''} ${r.home ? 'in casa' : 'in trasferta'} ${r.us}-${r.them}${r.competition ? ` (${r.competition})` : ''}`));
  }

  const asOf = [st.asOf, crl?.aggiornato && `comunicati CRL ${fmtDay(crl.aggiornato.slice(0, 10))}`].filter(Boolean).join(' · ');
  out.push('', `_${clubName} · aggiornato il ${ref.toLocaleDateString('it-IT')}${asOf ? ` · fonti: ${asOf}` : ''}_`);
  return out.join('\n');
}

/* ---------------- aggiornamento automatico (public/data/avversario.json) ---------------- */

/**
 * L'aggiornamento compare due giorni dopo l'ultima partita (`availableFrom`)
 * e resta finché non si gioca contro quell'avversario.
 */
export function autoVisible(auto, today = new Date()) {
  if (!auto?.next?.opponent || !auto.availableFrom) return false;
  const day = isoDay(today);
  return day >= auto.availableFrom && (!auto.next.date || day <= auto.next.date);
}

/** Scheda arricchita con i dati automatici, senza toccare quanto inserito a mano. */
export function applyAuto(scout = {}, auto) {
  if (!auto || !sameTeam(auto.next?.opponent || '', scout.name || '')) return scout;
  const out = { ...scout };
  const st = auto.standing;
  if (st && st.pos != null) {
    const mine = scout.standing || {};
    // La classifica automatica vince se ha più partite (è più recente).
    if (mine.pos == null || (Number(st.g) || 0) >= (Number(mine.g) || 0)) {
      const { asOf, ...rest } = st;
      out.standing = rest;
    }
  }
  if (auto.results?.length) out.results = mergeResults(scout.results || [], auto.results);
  if (auto.suspended?.length) {
    const have = scout.suspended || [];
    const extra = auto.suspended.filter((s) => !have.some((h) => sameTeam(h.split(/[–-]/)[0], s.split(/[–-]/)[0])));
    out.suspended = [...have, ...extra];
  }
  // Statistiche Tuttocampo e giocatori chiave dall'aggiornamento automatico:
  // i valori automatici, più recenti, vincono sui campi in comune.
  if (auto.tcStats) out.tcStats = mergeTcStats(scout.tcStats || {}, auto.tcStats);
  if (auto.players?.length) out.players = mergeRoster(scout.players || [], auto.players);
  return out;
}

/* ---------------- girone dai comunicati CRL (public/data/girone.json) ---------------- */

const KEEP_UPPER = /\.|^[IVXLC]+$|^(ASD|SSD|SSDARL|SRL|ARL|AC|ACD|AS|US|USD|GS|FC|SC|SS|CS|CVS|SDA|A|R|L)$/;
/** «POLISPORTIVA OR.PA.S.» → «Polisportiva OR.PA.S.»: nomi dei comunicati leggibili. */
export function teamTitle(name = '') {
  return name.trim().split(/\s+/).map((w, i) => (KEEP_UPPER.test(w) ? w
    : i > 0 && /^(DI|DEL|DELLA|DE|D)$/.test(w) ? w.toLowerCase() : w.charAt(0) + w.slice(1).toLowerCase())).join(' ');
}

/** «A.C. GARIBALDINA 1932» → «Garibaldina 1932»: senza le sigle societarie davanti. */
export function shortTeam(name = '') {
  const w = teamTitle(name).split(' ');
  while (w.length > 1 && (KEEP_UPPER.test(w[0]) || w[0] === 'Pol.') && !/^[IVXLC]+$/.test(w[0])) w.shift();
  return w.join(' ');
}

/** Riga di classifica del girone che corrisponde alla squadra (la più simile, se abbastanza). */
export function gironeRow(girone, name = '') {
  const rows = girone?.standing?.rows || [];
  let best = null, score = 0;
  for (const r of rows) {
    const s = teamSimilarity(name, r.team);
    if (s > score) { best = r; score = s; }
  }
  return score >= 0.6 ? best : null;
}

/** Classifica e risultati della squadra presi dal girone, nel formato della scheda. */
export function gironeData(girone, name = '') {
  const row = gironeRow(girone, name);
  if (!row) return null;
  const rows = girone.standing.rows;
  const isUs = (team) => gironeRow(girone, team) === row;
  const results = (girone.results || [])
    .filter((r) => isUs(r.home) || isUs(r.away))
    .map((r) => {
      const home = isUs(r.home);
      return {
        date: r.date, home, against: teamTitle(home ? r.away : r.home),
        gf: home ? r.hg : r.ag, gs: home ? r.ag : r.hg,
        competition: r.competition === 'Prima Categoria' ? '' : 'Coppa',
        ...(r.competition === 'Prima Categoria' && r.round ? { round: r.round } : {})
      };
    });
  const { pos, pts, g, v, n, p, gf, gs } = row;
  return {
    team: row.team,
    standing: { pos, of: rows.length, pts, g, v, n, p, gf, gs, asOf: girone.standing.provisional ? girone.standing.asOf : `CRL, ${girone.standing.asOf}` },
    results
  };
}

/** Scheda arricchita con classifica e risultati del girone, senza toccare quanto inserito a mano. */
export function applyGirone(scout = {}, girone) {
  const data = gironeData(girone, scout.name || '');
  if (!data) return scout;
  const out = { ...scout };
  const mine = scout.standing || {};
  if (mine.pos == null || (Number(data.standing.g) || 0) >= (Number(mine.g) || 0)) out.standing = data.standing;
  if (data.results.length) out.results = mergeResults(scout.results || [], data.results);
  return out;
}

/* ---------------- suggerimenti per la partita ---------------- */

const n1 = (x) => x.toLocaleString('it-IT', { maximumFractionDigits: 1 });

/** Rendimento del Settimo dalle partite con risultato (punti e gol a partita). */
export function ourForm(events = []) {
  const played = events.filter((e) => e.type === 'match' && e.scoreHome != null && e.scoreAway != null);
  if (!played.length) return null;
  let pts = 0, gf = 0, gs = 0;
  played.forEach((e) => {
    const us = e.home === false ? e.scoreAway : e.scoreHome;
    const them = e.home === false ? e.scoreHome : e.scoreAway;
    gf += us; gs += them; pts += us > them ? 3 : us === them ? 1 : 0;
  });
  return { g: played.length, ppg: pts / played.length, gf: gf / played.length, gs: gs / played.length };
}

/**
 * Indicazioni pratiche ricavate dai numeri disponibili: non sostituiscono
 * l'occhio del mister, mettono in fila ciò che i dati dicono.
 * `us`: { form (ourForm), diffidati: [nomi], squalificati: [nomi] }.
 */
export function buildSuggestions(scout = {}, { match, us = {} } = {}) {
  const out = [];
  const st = scout.standing || {};
  const results = sortResults(scout.results || []);
  const g = Number(st.g) || results.length;
  const gf = Number(st.g) ? Number(st.gf) || 0 : results.reduce((s, r) => s + r.gf, 0);
  const gs = Number(st.g) ? Number(st.gs) || 0 : results.reduce((s, r) => s + r.gs, 0);
  const few = g < 4 ? ` (su ${g} partite: dato ancora indicativo)` : '';

  if (g >= 2) {
    const conc = gs / g, scored = gf / g;
    if (conc >= 1.8) out.push({ icon: '⚡', title: 'Attaccali da subito', text: `Subiscono ${n1(conc)} gol a partita${few}. Pressione alta nei primi minuti e tanti tiri: un gol presto li obbliga a scoprirsi.` });
    else if (conc <= 0.8) out.push({ icon: '🧱', title: 'Serve pazienza in attacco', text: `Concedono solo ${n1(conc)} gol a partita${few}. Possesso paziente e palle inattive curate: lì si può fare la differenza.` });
    if (scored >= 2) out.push({ icon: '🛡️', title: 'Occhio alle ripartenze', text: `Segnano ${n1(scored)} gol a partita. Proteggi le transizioni: un mediano sempre dietro la linea della palla.` });
    else if (scored <= 1) out.push({ icon: '⬆️', title: 'Puoi alzare la squadra', text: `Segnano ${n1(scored)} gol a partita: rischio basso a spingere con i terzini e accorciare in avanti.` });
  }

  const f = formOf(results, 3);
  const last = results[0];
  if (last && last.gs - last.gf >= 3) {
    out.push({ icon: '🔥', title: 'Attenzione alla reazione', text: `Vengono da un ${last.gf}-${last.gs} contro ${last.against}: aspettati intensità e orgoglio nei primi 20 minuti.` });
  }
  if (f.played >= 2 && f.v === 0) {
    out.push({ icon: '🎯', title: 'Segnare per primi', text: `Nessuna vittoria nelle ultime ${f.played} (${f.list.map(outcome).join(' ')}). Una squadra senza fiducia crolla se va sotto: il primo gol pesa doppio.` });
  } else if (f.played >= 2 && f.v === f.played) {
    out.push({ icon: '📈', title: 'Arrivano in fiducia', text: `${f.v} vittorie di fila: partita da non sottovalutare, servono attenzione e ritmo dall'inizio.` });
  }

  if (match) {
    const theyHome = match.home === false;
    const split = formOf(results, 99, (r) => r.home === theyHome);
    if (split.played >= 2) {
      const ppg = (split.v * 3 + split.n) / split.played;
      if (theyHome && ppg >= 2) out.push({ icon: '🏟️', title: 'Forti in casa', text: `In casa ${split.v}V ${split.n}N ${split.p}P: primo tempo ordinato, senza regalare nulla.` });
      if (theyHome && ppg <= 0.7) out.push({ icon: '🏟️', title: 'Deboli in casa', text: `In casa ${split.v}V ${split.n}N ${split.p}P: il loro campo non li aiuta, si può fare la partita.` });
      if (!theyHome && ppg <= 0.7) out.push({ icon: '🧳', title: 'Soffrono in trasferta', text: `Fuori casa ${split.v}V ${split.n}N ${split.p}P: imponi il ritmo da subito.` });
      if (!theyHome && ppg >= 2) out.push({ icon: '🧳', title: 'Forti in trasferta', text: `Fuori casa ${split.v}V ${split.n}N ${split.p}P: non soffrono il campo altrui, servono ordine e nessuna ripartenza concessa.` });
    }
  }

  // Momenti della partita dal grafico «Gol per minuto» di Tuttocampo.
  const tc = scout.tcStats || {};
  const ba = peakBand(tc.bands?.against);
  if (ba) {
    const [title, how] = ba.i <= 1 ? ['Partenza forte', 'aggredisci dal primo minuto'] : ba.i >= 4 ? ['Spingi fino alla fine', 'forze fresche e pressione nel finale'] : ['Alza il ritmo a cavallo dell\'intervallo', 'lì calano'];
    out.push({ icon: '⏱️', title, text: `Subiscono ${ba.n} dei ${ba.tot} gol ${ba.text}: ${how}.` });
  }
  const bf = peakBand(tc.bands?.for);
  if (bf) {
    const when = bf.i <= 1 ? 'dal fischio d\'inizio' : bf.i >= 4 ? 'e cambi pronti nel finale' : 'a cavallo dell\'intervallo';
    out.push({ icon: '⚠️', title: `Occhio ${bf.text}`, text: `Segnano ${bf.n} dei loro ${bf.tot} gol in quella fase: concentrazione ${when}.` });
  }

  if (us.form && g >= 2) {
    const theirPpg = (Number(st.pts) || results.reduce((s, r) => s + (outcome(r) === 'V' ? 3 : outcome(r) === 'N' ? 1 : 0), 0)) / g;
    if (us.form.ppg - theirPpg >= 1.2) {
      out.push({ icon: '⚖️', title: 'Favoriti sulla carta', text: `Noi ${n1(us.form.ppg)} punti a partita, loro ${n1(theirPpg)}. Il rischio è la sufficienza: concentrazione e gestione se non si sblocca presto.` });
    } else if (theirPpg - us.form.ppg >= 0.8) {
      out.push({ icon: '⚖️', title: 'Avversario più in forma', text: `Loro ${n1(theirPpg)} punti a partita, noi ${n1(us.form.ppg)}: partita da giocare corti e compatti.` });
    }
  }

  const roster = rosterSummary(scout.players || []);
  const teamGoals = Math.max(roster.goals, Number(st.gf) || 0);
  const top = roster.scorers[0];
  if (top && teamGoals >= 3 && top.goals / teamGoals >= 0.4) {
    out.push({ icon: '👁️', title: `Marcatura su ${top.name}`, text: `Ha fatto ${top.goals} dei loro ${teamGoals} gol: limitarlo vuol dire spegnere il loro attacco.` });
  }
  const am = assistMan(scout.players || []);
  if (am && am !== top) out.push({ icon: '🎯', title: `Chiudi le linee di passaggio a ${am.name}`, text: `${am.assists} assist${am.goals ? ` e ${am.goals} gol` : ''}: è lui che rifinisce per gli attaccanti.` });
  const keys = (scout.players || []).filter((p) => p.key && p !== top && p !== am).slice(0, 2);
  if (keys.length) out.push({ icon: '⭐', title: 'Da tenere d\'occhio', text: keys.map((p) => `${p.name}${p.note ? ` (${p.note})` : ''}`).join('; ') + '.' });

  // Nessun dato estremo: almeno il profilo, così si vede che i numeri ci sono.
  if (!out.length && g >= 2) {
    const where = st.pos ? `${st.pos}° con ${st.pts} punti in ${g} partite` : `${g} partite`;
    out.push({ icon: '📊', title: 'Profilo dell\'avversario', text: `${where}: segnano ${n1(gf / g)} e subiscono ${n1(gs / g)} gol a partita${f.played ? `, ultime ${f.played}: ${f.list.map(outcome).join(' ')}` : ''}. Nessun dato fuori dalla norma: partita da preparare sui nostri principi di gioco.` });
  }

  // Al massimo cinque indicazioni sull'avversario, le più forti per prime;
  // poi le nostre (gli assenti avversari sono già nella scheda in alto).
  out.splice(5);

  if (us.squalificati?.length) out.push({ icon: '🟥', title: 'Nostri indisponibili', text: `Squalificati: ${us.squalificati.join(', ')}.` });
  if (us.diffidati?.length) out.push({ icon: '🟨', title: 'Diffidati in campo', text: `${us.diffidati.join(', ')}: con un'ammonizione saltano la prossima. Attenzione a proteste e falli tattici.` });

  return out;
}
