// La Lavagna: sedute in quattro blocchi (attivazione, principi, scenari,
// partita) secondo gli appunti del corso UEFA C. Funzioni pure, senza Firestore
// né React: si provano da sole.

import { RIGHE, METODO } from './esercizi';
import { POSITIONS, toDate } from './format';

export const BLOCCHI = { A: 'Attivazione', P: 'Principi', S: 'Scenari', G: 'Partita', X: 'Abilità e forza' };
export const CATEGORIE = {
  att: 'Attivazione', pos: 'Possesso', cos: 'Costruzione', pre: 'Pressing', dif: 'Difesa', tra: 'Transizioni',
  fin: 'Finalizzazione', pi: 'Palle inattive', par: 'Partite a tema', fis: 'Fisico', por: 'Portieri'
};
export const OBIETTIVI = {
  ric: ['Ricostruzione', 'Dopo il recupero: consolidare finché la palla è libera.'],
  svi: ['Costruzione e sviluppo', 'Superare le linee e guadagnare campo.'],
  fin: ['Finalizzazione', 'Attaccare l\'ultima linea e creare l\'occasione da gol.'],
  np: ['Non possesso', 'Chi pressa, chi marca, chi tiene l\'equilibrio.'],
  tr: ['Ciclo del gioco', 'Palla persa o recuperata: pensare già alla fase dopo.']
};
export const FUNZIONI = {
  A: ['Attrattore', 'muove la difesa attirando marcature, anche senza toccare palla'],
  F: ['Fissatore', 'blocca un avversario e libera spazio altrove'],
  I: ['Invasore', 'entra in uno spazio o attacca la profondità'],
  E: ['Equilibratore', 'prepara già la palla persa con coperture e marcature preventive'],
  P: ['Pressatore', 'va su chi ha palla e toglie tempo'],
  M: ['Marcatore', 'toglie gli appoggi vicini'],
  Q: ['Equilibratore difensivo', 'occupa il campo e tiene la squadra corta'],
  V: ['Attacco preventivo', 'si mette dove serve per ripartire']
};
export const TIPI = {
  mo: ['Lavoro motorio', 'Stile direttivo: ritmo e qualità di esecuzione. Accordati prima con chi cura la parte fisica.'],
  tn: ['Tecnica senza avversari', 'Non pone problemi di scelta: usala per ripassare cose già capite.'],
  ta: ['Tecnica applicata', 'Il movimento dipende dal compagno. Correggi la lettura, non solo il gesto.'],
  gp: ['Gioco di posizione', 'Allena le scelte, non uno scenario. Correggi senza fermare e non farlo diventare possesso fine a sé stesso.'],
  pf: ['Possesso finalizzato', 'I passaggi servono a fare punto: richiama spesso la meta.'],
  ls: ['Lavoro a settori', 'Controlla che i numeri nei settori siano equilibrati e che nessuno resti fermo a lungo.'],
  st: ['Situazione', 'Crea il problema e lascia scegliere. Chiedi il perché, non dire quando andare.'],
  du: ['Duelli', 'File corte: servono a recuperare, non a distrarsi.'],
  sc: ['Scenario', 'È il blocco più vicino alla gara. Usa ruoli veri e ferma tutti solo se il concetto è nuovo.'],
  pt: ['Partita', 'Osserva da fuori, annota, correggi poco.'],
  ab: ['Abilità specifica', 'In piccoli gruppi, prima o dopo la seduta o a stazioni. Stile direttivo, tante ripetizioni.']
};
/** Come gioca l'avversario: nome, consiglio, obiettivo di primo giorno, giorno forte e vigilia. */
export const STILI = {
  nd: ['Non ancora indicato', 'Indica come gioca l\'avversario: gli obiettivi e gli esercizi si adattano.', ['ric', 'np', 'fin']],
  alto: ['Pressa alto', 'Preparate l\'uscita dal basso e un\'alternativa lunga. Le due punte devono attaccare subito lo spazio dietro la loro linea.', ['ric', 'svi', 'fin']],
  basso: ['Si chiude basso', 'Serve ampiezza dai terzini, perché il 4-3-1-2 non ha esterni alti. Lavorate su cambio di lato, trequartista tra le linee e area piena.', ['svi', 'fin', 'fin']],
  lunga: ['Palla lunga e duelli', 'La gara si decide sulle seconde palle. Mediano e mezzali vicini alla linea, e cura delle palle inattive contro.', ['np', 'tr', 'ric']],
  possesso: ['Costruisce dal basso', 'Le due punte e il trequartista possono disturbare bene la costruzione. Decidete prima chi esce sui loro terzini.', ['np', 'tr', 'np']],
  riparte: ['Riparte in velocità', 'Attaccate restando coperti: marcature preventive, riaggressione immediata e linea pronta a scappare.', ['tr', 'np', 'svi']],
  quinti: ['Spinge sulle fasce', 'È il punto delicato del 4-3-1-2. Insistete sulla catena laterale: il terzino esce, la mezzala di parte copre alle spalle.', ['np', 'tr', 'svi']]
};
export const CARICHI = {
  medio: { label: 'Giorno medio: almeno 80 m/min', max: 3, ideale: 2, i: 0 },
  forte: { label: 'Giorno forte: oltre 90 m/min', max: 3, ideale: 3, i: 1 },
  leggero: { label: 'Giorno leggero: sotto 80 m/min', max: 2, ideale: 1.5, i: 2 }
};
export const ESITI = {
  f: ['Troppo facile', 'Ultima volta troppo facile: usa la variante'],
  g: ['Giusto, 7 su 10', 'Ultima volta giusto: conosciuto'],
  d: ['Troppo difficile', 'Ultima volta difficile: aggiungi un jolly o togli un vincolo']
};

/* ---------------- libreria ---------------- */

const META = Object.fromEntries(METODO.trim().split('\n').map((r) => {
  const [id, b, t, f, n] = r.split(' ');
  return [id, { b, t, f: f ? f.split(',') : [], n: n || '' }];
}));
export const ESERCIZI = RIGHE.trim().split('\n').map((r) => {
  const a = r.split('|');
  return {
    id: a[0], t: a[1], c: a[2], lo: +a[3], hi: +a[4], s: +a[5], i: +a[6], gk: +a[7], f: a[8], m: +a[9], y: a[10].split(','),
    src: a[11], set: a[12], how: a[13], pt: a[14].split(';'), va: a[15], k: a[16], g: a[17]
  };
});
const CAT_BLOCCO = { att: 'A', pos: 'P', cos: 'P', pre: 'P', dif: 'P', tra: 'P', fin: 'P', pi: 'X', par: 'G', fis: 'X', por: 'X' };
const CAT_OBIETTIVO = { pos: 'ric', cos: 'svi', pre: 'np', dif: 'np', tra: 'tr', fin: 'fin' };

/** Blocco, tipo, obiettivi e funzioni; per gli esercizi aggiunti dallo staff si ricavano dalla categoria. */
export const metaDi = (d) => META[d.id] || { b: d.b || CAT_BLOCCO[d.c] || 'P', t: '', f: CAT_OBIETTIVO[d.c] ? [CAT_OBIETTIVO[d.c]] : [], n: '' };
/** Con avversari e scelte da fare: il metodo ne chiede almeno tre blocchi su quattro. */
export const situazionale = (d) => { const m = metaDi(d); return m.t ? !['mo', 'tn', 'ta', 'ab'].includes(m.t) : 'PSG'.includes(m.b); };

/** Stretto, medio o ampio: metri quadri a testa, o il nome del campo se mancano le misure. */
export function spazio(d) {
  const f = d.f || '';
  if (/^quadrato/.test(f)) return 'Stretto';
  const a = /(\d+)×(\d+)/.exec(f);
  if (!a) return /metà|quarti|terzi|intero|proporzione/.test(f) ? 'Ampio' : 'Medio';
  const q = (a[1] * a[2]) / Math.max(2, d.lo + d.gk);
  return q < 50 ? 'Stretto' : q > 110 ? 'Ampio' : 'Medio';
}

const TESI = 'https://figc.dev/media/65261/castorina_versione-sito.pdf';
/** [testo, link] della fonte. */
export function fonte(d) {
  if (d.own) return d.u ? ['La fonte indicata dallo staff', d.u] : ['Aggiunto dallo staff'];
  switch (d.src) {
    case 'U': return ['Dagli appunti del corso UEFA C. Misure e tempi che mancavano sono aggiunti'];
    case 'C': return ['Tratto dalla tesi UEFA Pro di Gianpaolo Castorina sul 4-3-1-2, Settore Tecnico FIGC', TESI];
    case 'E': return ['Basato sul programma FIFA 11+', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC3717809'];
    case 'K': return ['Esercitazione classica, di uso comune: senza una fonte unica'];
    case 'S': return ['Ideata per il nostro 4-3-1-2: da provare e correggere sul campo'];
    default: return [d.src?.includes('fifa') ? 'Basato su una scheda FIFA Training Centre' : 'Basato su un\'esercitazione di Alessio Dionisi, da Zona Calcio', d.src];
  }
}

/* ---------------- numeri ---------------- */

/** Campi in parallelo e quanti ruotano fuori, con `n` giocatori di movimento e `gk` portieri. */
export function organizza(d, n, gk) {
  if (d.c === 'por') return gk < 2 ? { no: true, testo: 'Servono almeno 2 portieri', campi: 0, fuori: 0 } : { testo: `${gk} portieri, in parallelo alla squadra`, campi: 1, fuori: 0 };
  if (n < d.lo) return { no: true, testo: `Servono almeno ${d.lo} giocatori`, campi: 0, fuori: 0 };
  const campi = Math.max(1, Math.min(d.s, Math.floor(n / d.lo)));
  const fuori = Math.max(0, n - d.hi * campi);
  const per = Math.floor((n - fuori) / campi), resto = (n - fuori) % campi;
  let testo = campi > 1 ? `${campi} campi da ${per}${resto ? `-${per + 1}` : ''}` : `Un campo, ${n - fuori} in gioco`;
  if (fuori) testo += `, ${fuori} a rotazione`;
  if (gk < d.gk) testo += gk ? '. Manca un portiere: una porticina al suo posto' : '. Senza portieri: usa le porticine';
  return { testo, campi, fuori };
}

/* ---------------- settimana ---------------- */

const pad = (n) => String(n).padStart(2, '0');
/** Lunedì della settimana, come AAAA-MM-GG: raggruppa sedute e gara. */
export function lunedi(v) {
  const d = toDate(v);
  const m = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
  return `${m.getFullYear()}-${pad(m.getMonth() + 1)}-${pad(m.getDate())}`;
}

/**
 * Carico di ogni seduta della settimana, in ordine di data: l'ultima prima di una
 * gara vicina è leggera, quella ancora prima è la più forte, le altre medie. Con la
 * coppa in mezzo alla settimana vale per entrambe le gare. Senza gare vicine, la
 * forte è la penultima.
 */
export function carichiSettimana(sedute, gare = []) {
  const t = sedute.map((s) => toDate(s.date).getTime());
  const g = gare.map((x) => toDate(x.date).getTime()).sort((a, b) => a - b);
  const dopo = t.map((x) => g.find((y) => y > x) ?? Infinity);
  const out = t.map((x, i) => (dopo[i] - x < 2.8 * 86400000 && (t[i + 1] ?? Infinity) > dopo[i] ? 'leggero' : 'medio'));
  if (out.includes('leggero')) out.forEach((c, i) => { if (c === 'leggero' && i > 0 && out[i - 1] === 'medio' && dopo[i - 1] === dopo[i]) out[i - 1] = 'forte'; });
  else if (t.length) out[Math.max(0, t.length - 2)] = 'forte';
  return out;
}
export const obiettivoDi = (stile, carico) => (STILI[stile] || STILI.nd)[2][CARICHI[carico].i];

/* ---------------- composizione della seduta ---------------- */

/** Il migliore fra gli esercizi adatti a un blocco, con un po' di caso per non ripetersi. */
export function scegli(b, ctx, usati = new Set()) {
  const { n, gk = 0, obiettivo, carico, stile, fav = {}, fb = {}, tutti, rnd = Math.random } = ctx;
  const C = CARICHI[carico];
  const voto = (d) => {
    const m = metaDi(d);
    return (m.f.includes(obiettivo) ? (b === 'A' ? 1.5 : 6) : 0) + (d.y?.includes(stile) ? 2.5 : 0) + (fav[d.id] ? 2 : 0)
      + ({ g: 2, f: 1, d: -3 }[fb[d.id]] || 0) - Math.abs(d.i - C.ideale) * 1.2 - Math.max(0, n - d.hi * d.s) * 0.25
      // La forza sta a inizio seduta: l'11+ apre i giorni medio e forte, mai la vigilia.
      + (d.id === 'undici' ? (carico === 'leggero' ? -9 : 9) : 0) + (d.id === 'undicib' ? -9 : 0)
      - (d.gk > gk ? 1 : 0) + rnd() * 2;
  };
  const cerca = (bl) => tutti
    .filter((d) => metaDi(d).b === bl && d.lo <= n && d.i <= C.max && !usati.has(d.id) && d.c !== 'por'
      && (bl === 'A' || bl === 'X' || situazionale(d)) && (!(bl === 'X' && carico === 'leggero') || d.c === 'pi'))
    .map((d) => [d, voto(d)]).sort((x, y) => y[1] - x[1])[0]?.[0] || null;
  return cerca(b) || (b === 'S' ? cerca('P') : b === 'P' ? cerca('S') : null);
}

/** Minuti: 12% di pause, 10 minuti alle palle inattive, il resto diviso fra i blocchi. */
export function ripartisci(voci, durata) {
  const eff = Math.round(durata * 0.88);
  const extra = voci.filter((v) => v.b === 'X').length;
  const k = voci.length - extra;
  if (!k) return voci.map((v) => ({ ...v, m: 10 }));
  const tot = eff - 10 * extra, base = Math.floor(tot / k);
  let avanzo = tot - base * k;
  const out = voci.map((v) => ({ ...v, m: v.b === 'X' ? 10 : base }));
  for (let j = out.length - 1; j >= 0 && avanzo > 0; j--) if (out[j].b !== 'X') { out[j].m++; avanzo--; }
  return out;
}

const seme = () => Math.floor(Math.random() * 1e6);
export const nuovaVoce = (id, b, m = 0) => ({ id, b, m, sd: seme() });

export function componi(ctx, durata, usati = new Set()) {
  const voci = [];
  for (const b of ctx.carico === 'leggero' ? ['A', 'P', 'S', 'G', 'X'] : ['A', 'P', 'S', 'G']) {
    const d = scegli(b, ctx, usati);
    if (!d) continue;
    if (d.id !== 'undici') usati.add(d.id);
    voci.push(nuovaVoce(d.id, b));
  }
  return ripartisci(voci, durata);
}

export const minuti = (voci) => voci.reduce((a, v) => a + v.m, 0);

/** Cosa non torna rispetto al metodo; vuoto se la seduta è in regola. */
export function controlla(voci, trova, { n, gk, durata }) {
  const o = [];
  const ds = voci.map((v) => trova(v.id)).filter(Boolean);
  const manca = ['A', 'P', 'S', 'G'].filter((b) => !voci.some((v) => v.b === b));
  if (manca.length) o.push(`Manca: ${manca.map((b) => BLOCCHI[b].toLowerCase()).join(', ')}`);
  const seq = voci.filter((v) => v.b !== 'X').map((v) => 'APSG'.indexOf(v.b));
  if (seq.some((v, j) => j && v < seq[j - 1])) o.push('I blocchi non sono in progressione');
  if (new Set(voci.filter((v) => trova(v.id) && situazionale(trova(v.id))).map((v) => v.b)).size < 3) o.push('Meno di tre blocchi con avversari e scelte');
  const pausa = durata - minuti(voci), q = pausa / durata;
  if (pausa < 0) o.push(`Sfori di ${-pausa} minuti`);
  else if (q > 0.13) o.push(`Tempi morti al ${Math.round(q * 100)}%: punta al 12%`);
  else if (q < 0.07) o.push('Poco margine per acqua, cambi e spiegazioni');
  const no = ds.filter((d) => organizza(d, n, gk).no);
  if (no.length) o.push(`Con questi presenti non si può fare: ${no.map((d) => d.t).join(', ')}`);
  if (ds.length > 2 && !ds.some((d) => situazionale(d) && spazio(d) === 'Ampio')) o.push('Solo spazi ridotti: inserisci un esercizio in campo ampio');
  return o;
}

/** Ora d'inizio di ogni voce, con le pause distribuite in mezzo. */
export function orari(voci, inizio, durata) {
  const d = toDate(inizio);
  const pausa = voci.length > 1 ? Math.max(0, durata - minuti(voci)) / (voci.length - 1) : 0;
  let t = d.getHours() * 60 + d.getMinutes();
  return voci.map((v) => { const r = Math.round(t); t += v.m + pausa; return `${pad(Math.floor(r / 60) % 24)}:${pad(r % 60)}`; });
}

/** Alternativa se all'ultimo ne mancano tanti. */
export function pianoB(d, n, tutti) {
  const m = metaDi(d);
  if (!'PSGA'.includes(m.b)) return null;
  const max = Math.max(4, Math.min(n - 5, d.lo - 1));
  const tema = (x) => metaDi(x).f.some((f) => m.f.includes(f));
  const d2 = tutti.filter((x) => x.id !== d.id && x.lo <= max && x.c !== 'por'
    && (metaDi(x).b === m.b || (m.b === 'S' && metaDi(x).b === 'P')) && (m.b === 'A' || situazionale(x)))
    .sort((a, b) => tema(b) - tema(a) || b.lo - a.lo)[0];
  return d2 ? { d: d2, max } : null;
}

/* ---------------- segni del disegno ---------------- */

const num = (t) => t.slice(1).split(',').map(Number);
export const segni = (d) => (d.g || '').split(' ').filter(Boolean).map((t) => ({ c: t[0], n: num(t) }));
export const pedine = (d) => segni(d).filter((s) => 'owjp'.includes(s.c));

/* ---------------- squadre con i nomi ---------------- */

/** Numeri casuali ripetibili: lo stesso seme dà le stesse squadre su ogni telefono. */
export function caso(testo) {
  let h = 2166136261;
  for (const ch of String(testo)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => {
    h = (h + 0x6D2B79F5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const mescola = (a, rnd) => { const v = [...a]; for (let i = v.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [v[i], v[j]] = [v[j], v[i]]; } return v; };

const REPARTI = ['DC', 'TD', 'TS', 'CC', 'TRQ', 'ES', 'ATT'];
const TERZ = ['TD', 'TS'], DIF = ['DC', 'TD', 'TS'], CEN = ['CC', 'ES', 'TRQ'];
// In che ordine si riempie la nostra squadra, così anche in pochi ci sono i ruoli giusti.
const DIETRO = [['DC'], TERZ, ['CC'], ['DC'], TERZ, ['CC'], ['CC'], ['TRQ']];
const LINEA = [['DC'], TERZ, ['DC'], TERZ, ['CC'], ['CC'], ['CC'], ['TRQ']];
const DAVANTI = [['ATT'], ['CC'], ['TRQ'], ['ATT'], ['CC'], TERZ, ['CC'], TERZ, ['DC'], ['DC']];
const JOLLY = ['CC', 'TRQ', 'ES', 'TD', 'TS', 'ATT', 'DC'];
const ordina = (ps, ordine) => [...ps].sort((a, b) => ordine.indexOf(a.position) - ordine.indexOf(b.position));
// Chi costruisce o difende è la linea vera con i centrocampisti, gli attaccanti
// fanno gli avversari; chi attacca o pressa parte da punte e trequartista.
const DI_LINEA = new Set(['c6', 'crossdif', 'profondita', 'secondepalle', 'c2']);
const PARI = new Set(['tresquadre', 'onda32', 'uduelli', 'duedue', 'unouno', 'vantaggio', 'u1010', 'libera', 'c5']);
function preferenza(d) {
  if (PARI.has(d.id) || metaDi(d).t === 'pt') return null;
  if (d.id === 'bloccobasso' || d.c === 'fin' || d.c === 'pre') return DAVANTI;
  if (DI_LINEA.has(d.id)) return LINEA;
  if (d.c === 'cos' || d.c === 'dif') return DIETRO;
  return null;
}
/** `n` giocatori presi seguendo i ruoli di `ordine`; se un ruolo manca, il più vicino dello stesso reparto. */
function perRuolo(ps, ordine, n) {
  const resto = [...ps], presi = [];
  const togli = (i) => presi.push(resto.splice(i, 1)[0]);
  for (const ruoli of ordine) {
    if (presi.length >= n) break;
    // Il secondo terzino dell'altro lato, se c'è.
    let i = ruoli === TERZ ? resto.findIndex((p) => TERZ.includes(p.position) && !presi.some((x) => x.position === p.position)) : -1;
    if (i < 0) i = resto.findIndex((p) => ruoli.includes(p.position));
    if (i < 0) { const r = [DIF, CEN, ['ATT']].find((x) => x.includes(ruoli[0])); i = resto.findIndex((p) => r.includes(p.position)); }
    if (i >= 0) togli(i);
  }
  // Oltre lo schema: difensori se si difende o costruisce, centrocampisti se si attacca.
  const poi = ordine === DAVANTI ? [CEN, TERZ, ['ATT'], ['DC']] : [CEN, DIF, ['ATT']];
  while (presi.length < n && resto.length) {
    const i = poi.map((r) => resto.findIndex((p) => r.includes(p.position))).find((x) => x >= 0);
    togli(i ?? 0);
  }
  return [presi, resto];
}

/** Quanti arancio, bianchi e jolly su un campo con `n` giocatori, nelle proporzioni del disegno. */
export function numeri(d, n) {
  const q = { o: 0, w: 0, j: 0 };
  segni(d).forEach((s) => { if (s.c in q) q[s.c]++; });
  if (!q.w) return { o: n, w: 0, j: 0 };
  if (d.id === 'tresquadre') { const a = Math.ceil(n / 3), b = Math.ceil((n - a) / 2); return { o: a, w: b, j: n - a - b }; }
  if (q.o === q.w || PARI.has(d.id) || metaDi(d).t === 'pt') {
    const j0 = Math.min(q.j, Math.max(0, n - 2)), lato = Math.floor((n - j0) / 2);
    return { o: lato, w: lato, j: n - 2 * lato };
  }
  const T = q.o + q.w + q.j;
  const j = q.j ? Math.max(1, Math.round((n * q.j) / T)) : 0;
  const w = Math.max(1, Math.round(((n - j) * q.w) / (q.o + q.w)));
  return { o: n - j - w, w, j };
}

/**
 * Squadre per un esercizio: { campi: [{ o, w, j }], fuori } con gli id dei
 * giocatori di movimento. `sd` è il seme: cambiandolo si rimescola.
 */
export function squadre(d, presenti, sd = 0) {
  const mov = presenti.filter((p) => p.position !== 'POR');
  const gk = presenti.length - mov.length;
  const o = organizza(d, mov.length, gk);
  if (o.no || d.c === 'por') return null;
  const rnd = caso(`${d.id}-${sd}`);
  const mix = mescola([...mov].sort((a, b) => (a.id < b.id ? -1 : 1)), rnd);
  const fuori = mix.slice(0, o.fuori), dentro = ordina(mix.slice(o.fuori), REPARTI);
  // Ogni campo riceve un po' di tutti i reparti: si distribuisce in ordine di ruolo.
  const campi = Array.from({ length: o.campi }, () => []);
  dentro.forEach((p, i) => campi[i % o.campi].push(p));
  const pref = preferenza(d);
  return {
    fuori: fuori.map((p) => p.id),
    campi: campi.map((ps) => {
      const q = numeri(d, ps.length);
      if (!q.w) return { o: ps.map((p) => p.id), w: [], j: [] };
      let resto = ps;
      let jolly = [];
      if (q.j && d.id !== 'tresquadre') { jolly = ordina(resto, JOLLY).slice(0, q.j); resto = resto.filter((p) => !jolly.includes(p)); }
      let a, b;
      if (pref) [a, b] = perRuolo(resto, pref, q.o);
      else {
        // Squadre equilibrate: un giocatore per reparto a testa, a serpentina.
        a = []; b = [];
        const terza = [];
        resto.forEach((p, i) => {
          const giro = d.id === 'tresquadre' ? [a, b, terza][i % 3] : (i % 4 === 0 || i % 4 === 3) ? a : b;
          const posto = giro === a && a.length >= q.o ? (b.length < q.w ? b : terza) : giro === b && b.length >= q.w ? (a.length < q.o ? a : terza) : giro;
          posto.push(p);
        });
        if (d.id === 'tresquadre') jolly = terza;
      }
      return { o: a.map((p) => p.id), w: b.map((p) => p.id), j: jolly.map((p) => p.id) };
    })
  };
}

/** Squadre ritoccate a mano, riallineate a chi c'è: via gli assenti, i nuovi nella squadra più corta. */
export function riallinea(tm, presenti) {
  const ci = new Set(presenti.filter((p) => p.position !== 'POR').map((p) => p.id));
  const visti = new Set();
  const pulisci = (ids = []) => ids.filter((id) => ci.has(id) && !visti.has(id) && visti.add(id));
  const campi = (tm.campi || []).map((c) => ({ o: pulisci(c.o), w: pulisci(c.w), j: pulisci(c.j) }));
  const fuori = pulisci(tm.fuori);
  ci.forEach((id) => {
    if (visti.has(id)) return;
    const liste = campi.flatMap((c) => (c.w.length || c.j.length ? [c.o, c.w] : [c.o]));
    (liste.sort((a, b) => a.length - b.length)[0] || fuori).push(id);
  });
  return { campi, fuori };
}

/** Scambia due giocatori di posto, ovunque siano. */
export function scambia(tm, a, b) {
  const s = (ids) => ids.map((id) => (id === a ? b : id === b ? a : id));
  return { campi: tm.campi.map((c) => ({ o: s(c.o), w: s(c.w), j: s(c.j) })), fuori: s(tm.fuori) };
}

// Posto ideale di un ruolo: quanto è avanzato e da che lato (0 sinistra, 1 destra).
const IDEALE = { DC: [0, 0.5], TD: [0.15, 1], TS: [0.15, 0], CC: [0.5, 0.5], ES: [0.6, 0.5], TRQ: [0.75, 0.5], ATT: [1, 0.5] };

/**
 * I nomi sulle pedine del disegno: per ogni pedina l'id di chi la occupa, o null.
 * Le squadre più numerose del disegno ruotano: sul campo va chi parte.
 */
export function nomiSulCampo(d, campo, portieri, byId) {
  const ped = pedine(d);
  const out = ped.map(() => null);
  const H = d.k === 'H';
  // Verso di gioco: 1 se i difensori di quella squadra stanno a sinistra nel disegno.
  let vo = 1, vw = -1;
  if (d.c === 'dif') { vo = -1; vw = 1; }
  if (d.c === 'pre' && !H) { vo = -1; vw = 1; }
  // Contro chi si chiude i terzini danno ampiezza: stanno alti, non in linea.
  const alti = d.c !== 'pre' && preferenza(d) === DAVANTI;
  const metti = (c, ids, verso) => {
    const idx = ped.map((p, i) => i).filter((i) => ped[i].c === c);
    if (!idx.length || !ids?.length) return;
    const xs = idx.map((i) => ped[i].n[0]), ys = idx.map((i) => ped[i].n[1]);
    const x0 = Math.min(...xs), dx = Math.max(...xs) - x0 || 1, y0 = Math.min(...ys), dy = Math.max(...ys) - y0 || 1;
    const gente = ids.slice(0, idx.length);
    const costo = (id, i) => {
      let [ax, ay] = IDEALE[byId[id]?.position] || [0.5, 0.5];
      if (alti && c === 'o' && TERZ.includes(byId[id]?.position)) ax = 0.6;
      let px = (ped[i].n[0] - x0) / dx, py = (ped[i].n[1] - y0) / dy;
      if (verso < 0) { px = 1 - px; py = 1 - py; }
      return Math.abs(px - ax) * 1.5 + Math.abs(py - ay);
    };
    // Si parte da un ordine qualunque e si scambia finché ogni ruolo è al suo posto.
    const posti = idx.map((_, k) => gente[k] ?? null);
    const c2 = (id, i) => (id == null ? 0 : costo(id, i));
    for (let giro = 0, meglio = true; meglio && giro < 20; giro++) {
      meglio = false;
      for (let a = 0; a < idx.length; a++) for (let b = a + 1; b < idx.length; b++) {
        if (c2(posti[a], idx[b]) + c2(posti[b], idx[a]) < c2(posti[a], idx[a]) + c2(posti[b], idx[b]) - 1e-9) {
          [posti[a], posti[b]] = [posti[b], posti[a]]; meglio = true;
        }
      }
    }
    idx.forEach((i, k) => { out[i] = posti[k]; });
  };
  metti('o', campo?.o, vo); metti('w', campo?.w, vw); metti('j', campo?.j, 1);
  ped.map((p, i) => i).filter((i) => ped[i].c === 'p').forEach((i, k) => { out[i] = portieri[k] || null; });
  return out;
}

/* ---------------- presenti ---------------- */

/**
 * Chi c'è a una seduta. Se il mister ha già segnato le presenze valgono quelle;
 * prima, la rosa meno gli infortunati e chi si sa già che manca (`out`).
 */
export function presentiDi(seduta, rosa, out = []) {
  const sum = seduta?.attendanceSummary;
  if ((sum?.total || 0) > 0) {
    const c = new Set((sum.players || []).filter((id) => !sum.absent?.[id]));
    return { lista: rosa.filter((p) => c.has(p.id)), registrate: true };
  }
  const via = new Set(out);
  return { lista: rosa.filter((p) => !p.injury?.active && !via.has(p.id)), registrate: false };
}
