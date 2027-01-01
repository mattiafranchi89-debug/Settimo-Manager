// Idee per seduta: allenamenti in quattro blocchi (attivazione, principi,
// scenari, partita) secondo gli appunti del corso UEFA C, con la parte fisica in
// apertura e gli stimoli da cercare con il GPS. Funzioni pure, senza Firestore né
// React: si provano da sole. Nel codice e nei dati salvati il nome resta «lavagna».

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
    src: a[11], set: a[12], how: a[13], pt: a[14].split(';'), va: a[15], k: a[16], g: a[17], ds: a[18] || ''
  };
});
const PER_ID = Object.fromEntries(ESERCIZI.map((d) => [d.id, d]));
const CAT_BLOCCO = { att: 'A', pos: 'P', cos: 'P', pre: 'P', dif: 'P', tra: 'P', fin: 'P', pi: 'X', par: 'G', fis: 'X', por: 'X' };
const CAT_OBIETTIVO = { pos: 'ric', cos: 'svi', pre: 'np', dif: 'np', tra: 'tr', fin: 'fin' };

/** Blocco, tipo, obiettivi e funzioni; per gli esercizi aggiunti dallo staff si ricavano dalla categoria. */
export const metaDi = (d) => META[d.id] || { b: d.b || CAT_BLOCCO[d.c] || 'P', t: '', f: CAT_OBIETTIVO[d.c] ? [CAT_OBIETTIVO[d.c]] : [], n: '' };
/** Con avversari e scelte da fare: il metodo ne chiede almeno tre blocchi su quattro. */
export const situazionale = (d) => { const m = metaDi(d); return m.t ? !['mo', 'tn', 'ta', 'ab'].includes(m.t) : 'PSG'.includes(m.b); };

// Le misure scritte a parole, in metri quadri (campo da 100 × 60).
const SUPERFICI = [[/campo intero/, 6000], [/tre quarti/, 4500], [/due terzi/, 4000], [/metà campo allargata|oltre metà/, 3600],
  [/trequarti offensiva/, 1800], [/area di rigore/, 660], [/corsi[ae]/, 1200], [/metà campo/, 3000]];
/** Metri quadri a testa, portieri compresi, con `n` giocatori (o il minimo dell'esercizio); null se il campo non dice nulla. */
export function metriATesta(d, n = d.lo) {
  const f = d.f || '';
  const nota = SUPERFICI.find(([re]) => re.test(f)), largo = /larg[oa] (\d+)/.exec(f), lunga = /^(\d+) m per tutta/.exec(f);
  const misure = [...f.matchAll(/(\d+)×(\d+)/g)].map((m) => m[1] * m[2]);
  let area = null;
  if (lunga) area = lunga[1] * 60;
  else if (largo) area = 50 * largo[1];
  else if (misure.length && !(nota && f.search(nota[0]) === 0 && /quadrato/.test(f))) {
    area = /^campi /.test(f) ? misure.reduce((x, y) => x + y, 0) : misure[0] * (/^due (metà|rettangoli|quadrati|zone)/.test(f) ? 2 : 1);
  } else area = nota?.[1] ?? null;
  return area ? Math.round(area / Math.max(2, Math.max(d.lo, Math.min(n, d.hi)) + d.gk)) : null;
}
/** Stretto fino a 80 m² a testa, ampio da 150: le soglie con cui negli studi cambiano corsa veloce e sprint. */
export function spazio(d, n) {
  if (/proporzione/.test(d.f || '')) return 'Ampio';
  const q = metriATesta(d, n);
  return q == null ? 'Medio' : q <= 80 ? 'Stretto' : q >= 150 ? 'Ampio' : 'Medio';
}

/* ---------------- stimoli, da confrontare con il GPS ---------------- */

export const STIMOLI = {
  ritmo: ['Ritmo', 'metri al minuto'], veloce: ['Corsa veloce', 'oltre 20 km/h'],
  sprint: ['Sprint', 'oltre 25 km/h'], freni: ['Frenate e scatti', 'accelerazioni e decelerazioni']
};
const FISICI = {
  velnordic: [1, 1, 3, 3], compensa: [2, 3, 3, 2], recupera: [1, 0, 0, 0], richiamo: [1, 1, 1, 1], sprint: [1, 2, 2, 3], lanciata: [1, 3, 3, 2],
  curvi: [1, 2, 2, 2], frenate: [1, 0, 1, 3], balzi: [0, 0, 0, 2], palla10: [1, 1, 1, 3], rsadritto: [2, 3, 3, 3], rsanavetta: [2, 2, 1, 3],
  aeroporto20: [3, 2, 1, 1], aeroporto10: [3, 2, 1, 1], quattro4: [3, 0, 0, 0], stazioni: [2, 1, 1, 2], intermittente: [3, 1, 0, 2],
  undici: [1, 1, 1, 1], undicib: [1, 1, 1, 1],
  no15: [1, 1, 1, 3], no16: [1, 0, 1, 3], no17: [1, 0, 1, 2], no18: [3, 2, 1, 1], dk3: [1, 1, 1, 3]
};
// Cosa danno in media i formati: due studi su professionisti (README, «Idee per seduta»).
const FORMATI = {
  ampio: [[3, 3, 2, 2], 'Nei professionisti, oltre 200 m² a testa: 111-140 metri al minuto, circa 6 al minuto di corsa veloce.'],
  mezzo: [[3, 2, 1, 3], 'Nei professionisti, tra 150 e 200 m² a testa: poco più di 100 metri al minuto, circa 3 al minuto di corsa veloce, molte accelerazioni.'],
  ridotto: [[2, 1, 0, 3], 'Nei professionisti, tra 80 e 150 m² a testa: circa 105 metri al minuto, 2 al minuto di corsa veloce, tante frenate e quasi nessuno sprint.'],
  possesso: [[2, 0, 0, 2], 'Nei professionisti, sotto gli 80 m² a testa: 77-108 metri al minuto ma quasi niente corsa veloce.']
};
/** Cosa stimola un esercizio, da 0 a 3, e il riferimento misurato. Sono attese: le conferma il GPS. */
export function stimoli(d, n) {
  const k = ['ritmo', 'veloce', 'sprint', 'freni'];
  const fuori = (v, rif = '') => ({ ...Object.fromEntries(k.map((x, i) => [x, Math.max(0, Math.min(3, v[i]))])), rif });
  if (FISICI[d.id]) return fuori(FISICI[d.id]);
  const m = metaDi(d);
  if (d.c === 'por' || d.c === 'pi') return fuori([0, 0, 0, 1]);
  if (['mo', 'tn', 'ta', 'ab'].includes(m.t)) return fuori([1, 0, 0, d.i > 2 ? 2 : 1]);
  const q = metriATesta(d, n) ?? 110;
  const onda = d.c === 'tra' && q >= 80;
  if (m.t === 'du') return fuori([1, q >= 80 ? 1 : 0, 0, 3], 'Duelli: pochi metri, tante frenate e ripartenze.');
  const [v, rif] = FORMATI[q >= 200 ? 'ampio' : q >= 150 ? 'mezzo' : q > 80 ? 'ridotto' : 'possesso'];
  const piano = d.i === 1 ? 1 : 0;
  return fuori([v[0] - piano, v[1] - piano + (onda && v[1] < 3 ? 1 : 0), v[2] - piano + (onda ? 1 : 0), v[3] - piano],
    onda ? `${rif} Le transizioni danno ancora più corsa veloce e velocità di punta.` : rif);
}

const TESI = 'https://figc.dev/media/65261/castorina_versione-sito.pdf';
const FONTI = {
  U: ['Dagli appunti del corso UEFA C. Misure e tempi che mancavano sono aggiunti'],
  C: ['Tratto dalla tesi UEFA Pro di Gianpaolo Castorina sul 4-3-1-2, Settore Tecnico FIGC', TESI],
  E: ['Basato sul programma FIFA 11+', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC3717809'],
  K: ['Esercitazione classica, di uso comune: senza una fonte unica'],
  S: ['Ideata per il nostro 4-3-1-2: da provare e correggere sul campo'],
  T1: ['Misure, serie e tempi da una tesi UEFA Pro 2015/16, Settore Tecnico FIGC', 'https://files.figc.it/version/c:ZmI4NjlmNWItOTRhZS00:NThhMDQyYmUtODc0OS00/15122016184447.pdf'],
  T2: ['Tratto dalla tesi UEFA Pro di Vincenzo Italiano, Settore Tecnico FIGC', 'https://www.figc.it/media/124923/vincenzo-italiano_tesi.pdf'],
  T3: ['Tratto da una tesi UEFA Pro sull\'allenamento per principi, Settore Tecnico FIGC', 'https://www.figc.it/media/1780/tesi_allenamento_principi_14231.pdf'],
  DE1: ['Tradotto e adattato dal tedesco: Schaefer, congresso degli allenatori tedeschi 2011. Dove mancavano, misure e tempi sono nostri', 'https://www.bdfl.de/images/ITK/2011/06_Schaefer.pdf'],
  DE2: ['Tradotto e adattato dal tedesco: Peter Hyballa, congresso degli allenatori tedeschi 2011. Dove mancavano, misure e tempi sono nostri', 'https://www.bdfl.de/images/ITK/2011/12_Hyballa.pdf'],
  DE3: ['Tradotto e adattato dal tedesco: Christoph Daum e Gunnar Gerisch, congresso degli allenatori tedeschi 2016. Dove mancavano, misure e tempi sono nostri', 'https://www.bdfl.de/images/ITK/2016/Dokumentation/daum_gerisch_end.pdf'],
  DE4: ['Tradotto e adattato dal tedesco: Kegel, congresso degli allenatori tedeschi 2018. Dove mancavano, misure e tempi sono nostri', 'https://www.bdfl.de/images/ITK/2018/Kegel_2018.pdf'],
  NO1: ['Tradotto e adattato dal norvegese: esercizi di Knut Torbjørn Eggen. Dove mancavano, misure e tempi sono nostri', 'https://www.orklafk.no/assets/Felles/Sport/Eggens-Trenerskole/2011/EggenKnutTorbjornTreningsovelser.pdf'],
  NO2: ['Tradotto e adattato dal norvegese: raccolta della scuola allenatori Eggen, 2010. Dove mancavano, misure e tempi sono nostri', 'https://www.orklafk.no/assets/Felles/Sport/Eggens-Trenerskole/2011/Ovelsesbank2010.pdf'],
  DK1: ['Tradotto e adattato dal danese: programma U19 della federazione danese, DBU Sjælland. Dove mancavano, misure e tempi sono nostri', 'https://dbusjaelland.dk/media/16778/u19a-traeningsprogram-uge-25.pdf'],
  NL1: ['Tradotto e adattato dall\'olandese: Voetbalmethode, rivista De Voetbaltrainer. Dove mancavano, misure e tempi sono nostri', 'https://www.voetbaltrainer.nl/wp-content/uploads/2016/01/Voetbalmethode-eBook-deel-3-fundamentele-oefenvormen.pdf'],
  ES1: ['Tradotto e adattato dallo spagnolo: raccolta LevelUp, pubblicata dall\'istituto universitario argentino IUYMCA. Dove mancavano, misure e tempi sono nostri', 'https://iuymca.edu.ar/wp-content/uploads/2022/06/300-ejercicios-LEVELUP_compressed.pdf'],
  CO1: ['Tradotto e adattato dallo spagnolo: manuale delle categorie giovanili CONMEBOL. Dove mancavano, misure e tempi sono nostri', 'https://www.conmebol.com/wp-content/uploads/2022/01/Manual-Juvenil-Esp.pdf'],
  FR1: ['Tradotto e adattato dal francese: scheda del FIFA Training Centre. Dove mancavano, misure e tempi sono nostri', 'https://www.fifatrainingcentre.com/media/native/test/FIFA_Session_Plan_Jennings_FRA.pdf'],
  FR2: ['Tradotto e adattato dal francese: seduta di un corso della federazione francese, distretto del Puy-de-Dôme. Dove mancavano, misure e tempi sono nostri', 'https://foot63.fff.fr/wp-content/uploads/sites/111/2022/11/S%C3%A9ance-U18-DES-Soppposer-%C3%A0-la-progression-nov-2022.pdf'],
  PT1: ['Tradotto e adattato dal portoghese: documento nell\'archivio dell\'Università della Beira Interior. Dove mancavano, misure e tempi sono nostri', 'https://ubibliorum.ubi.pt/bitstreams/b979f80b-d909-407c-b4ae-4b5cd13c7793/download'],
  S1: ['Formato misurato con il GPS su professionisti. Regole e disegno sono nostri', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC10110967/']
};
/** [testo, link] della fonte. */
export function fonte(d) {
  if (d.own) return d.u ? ['La fonte indicata dallo staff', d.u] : ['Aggiunto dallo staff'];
  if (FONTI[d.src]) return FONTI[d.src];
  const [nome, link] = (d.src || '').slice(1).split('@');
  if (d.src?.startsWith('=')) return [`Basato su: ${nome}`, link];
  // Schede riscritte dal Generatore seduta dello staff: la pagina citata non è stata riletta.
  if (d.src?.startsWith('~')) return [nome ? `Dal Generatore seduta dello staff, che cita ${nome}: da confrontare con l'originale` : 'Dal Generatore seduta dello staff', link];
  return [d.src?.includes('fifa') ? 'Basato su una scheda FIFA Training Centre' : 'Basato su un\'esercitazione di Alessio Dionisi, da Zona Calcio', d.src];
}

/** Le scuole da cui arriva un esercizio; vuoto per quelli classici, ideati da noi o aggiunti dallo staff. */
export const SCUOLE = { DE: 'Germania', NO: 'Norvegia', DK: 'Danimarca', NL: 'Olanda', ES: 'Spagna e Sudamerica', FR: 'Francia', PT: 'Portogallo', FI: 'FIFA', IT: 'Italia' };
export function scuola(d) {
  const s = d.src || '';
  const k = /^([A-Z]{2})\d$/.exec(s)?.[1];
  if (k) return s === 'FR1' ? 'FI' : k === 'CO' ? 'ES' : k;
  return /^(U|C|T\d)$/.test(s) || /zonacalcio|zona-calcio/i.test(s) ? 'IT' : /fifa/i.test(s) ? 'FI' : '';
}

/* ---------------- numeri ---------------- */

/** Campi in parallelo e quanti ruotano fuori, con `n` giocatori di movimento e `gk` portieri. */
export function organizza(d, n, gk) {
  if (d.c === 'por') return gk < 1 ? { no: true, testo: 'Serve almeno un portiere', campi: 0, fuori: 0 } : { testo: gk === 1 ? 'Un portiere: palloni e tiri li serve chi lo allena' : `${gk} portieri, in parallelo alla squadra`, campi: 1, fuori: 0 };
  if (n < d.lo) return { no: true, testo: `Servono almeno ${d.lo} giocatori`, campi: 0, fuori: 0 };
  if (d.c === 'fis') return { testo: `Tutti insieme, ${n} giocatori`, campi: 1, fuori: 0 };
  const campi = Math.max(1, Math.min(d.s, Math.floor(n / d.lo)));
  const fuori = Math.max(0, n - d.hi * campi);
  const per = Math.floor((n - fuori) / campi), resto = (n - fuori) % campi;
  let testo = campi > 1 ? `${campi} campi da ${per}${resto ? `-${per + 1}` : ''}` : `Un campo, ${n - fuori} in gioco`;
  if (fuori) testo += `, ${fuori} a rotazione`;
  if (gk < d.gk) testo += gk ? '. Manca un portiere: una porticina al suo posto' : '. Senza portieri: usa le porticine';
  else if (d.gk && gk > d.gk * campi) testo += `. ${gk - d.gk * campi === 1 ? 'Un portiere' : `${gk - d.gk * campi} portieri`} a rotazione`;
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

/** Giorno forte: principi stretti, poi campo ampio per la corsa veloce. Giorno medio: spazi medi, per frenate e scatti. Vigilia: niente campo lungo. */
const spazi = (b, carico, sp) => {
  if (!'PSG'.includes(b)) return 0;
  if (carico === 'forte') return b === 'P' ? (sp === 'Ampio' ? -1 : 1) : sp === 'Ampio' ? 4 : -2;
  if (carico === 'medio') return sp === 'Medio' ? 1.5 : sp === 'Stretto' && b === 'G' ? -3 : 0;
  return sp !== 'Ampio' ? 1 : b === 'G' ? -3 : -1;
};
/** Il migliore fra gli esercizi adatti a un blocco, con un po' di caso per non ripetersi. */
export function scegli(b, ctx, usati = new Set()) {
  const { n, gk = 0, obiettivo, carico, stile, fav = {}, fb = {}, tutti, fisico, recenti, rnd = Math.random } = ctx;
  const C = CARICHI[carico];
  const voto = (d) => {
    const m = metaDi(d);
    return (m.f.includes(obiettivo) ? (b === 'A' ? 1.5 : 6) : 0) + (d.y?.includes(stile) ? 2.5 : 0) + (fav[d.id] ? 2 : 0) - (recenti?.has(d.id) ? 3 : 0)
      + ({ g: 2, f: 1, d: -3 }[fb[d.id]] || 0) - Math.abs(d.i - C.ideale) * 1.2 - Math.max(0, n - d.hi * d.s) * 0.6
      // La forza sta a inizio seduta: senza la parte fisica, l'11+ apre i giorni medio e forte.
      + (d.id === 'undici' ? (carico === 'leggero' ? -9 : 9) : 0) + (d.id === 'undicib' ? -9 : 0)
      + spazi(b, carico, spazio(d, n)) - Math.max(0, d.gk - gk) * 1.5 + rnd() * 2;
  };
  const cerca = (bl) => tutti
    .filter((d) => metaDi(d).b === bl && d.lo <= n && d.i <= C.max && !usati.has(d.id) && d.c !== 'por'
      && (bl === 'A' || bl === 'X' || situazionale(d)) && (!(bl === 'X' && carico === 'leggero') || d.c === 'pi')
      && (bl !== 'A' || d.c !== 'fis') && !(fisico && d.id.startsWith('undici')))
    .map((d) => [d, voto(d)]).sort((x, y) => y[1] - x[1])[0]?.[0] || null;
  return cerca(b) || (b === 'S' ? cerca('P') : b === 'P' ? cerca('S') : null);
}

/* ---------------- parte fisica e portieri ---------------- */

/** Da quanti minuti in gara, nell'ultima partita, si fa recupero invece del lavoro compensativo. Valore di lavoro. */
export const SOGLIA_MINUTI = 60;
/** Lavori di resistenza: al massimo uno a settimana, mai in automatico. */
export const RESISTENZA = ['intermittente', 'rsadritto', 'rsanavetta', 'aeroporto20', 'aeroporto10', 'quattro4', 'stazioni', 'no18'];
/** Le alternative per l'apertura, in ordine. `dopoGara`: una partita nei tre giorni prima. */
export function apertureFisiche(carico, dopoGara) {
  if (carico === 'leggero') return ['richiamo', 'mobilita', 'elastici', 'undicib'];
  if (dopoGara) return ['recupera', 'mobilita', 'undici'];
  return carico === 'forte' ? ['velnordic', 'lanciata', 'curvi', 'frenate', 'no15', 'dk3', 'undici'] : ['forzaa', 'forzab', 'frenate', 'balzi', 'undici'];
}
export const COMPENSATIVI = ['compensa', 'forzaa', 'forzab', 'rsanavetta', 'rsadritto'];
/** La partita giocata nei tre giorni scarsi prima della seduta, se c'è. */
export function garaPrima(seduta, gare = []) {
  const t = toDate(seduta.date).getTime();
  return gare.filter((g) => { const x = t - toDate(g.date).getTime(); return x > 0 && x < 2.8 * 86400000; }).sort((a, b) => toDate(b.date) - toDate(a.date))[0] || null;
}
/** Chi ha giocato almeno un'ora e chi meno, portieri esclusi; null finché i minuti di quella gara non ci sono. */
export function gruppi(lista, minutiGara) {
  if (!minutiGara || !Object.values(minutiGara).some((m) => m > 0)) return null;
  const mov = lista.filter((p) => p.position !== 'POR');
  const tanto = (p) => (minutiGara[p.id] || 0) >= SOGLIA_MINUTI;
  return { tanto: mov.filter(tanto).map((p) => p.id), poco: mov.filter((p) => !tanto(p)).map((p) => p.id) };
}
/** La voce della parte fisica: con una gara alle spalle porta anche `alt`, il lavoro di chi ha giocato poco. */
export function voceFisica(carico, dopoGara, usati = new Set()) {
  const id = apertureFisiche(carico, dopoGara).find((x) => !usati.has(x)) || apertureFisiche(carico, dopoGara)[0];
  return { ...nuovaVoce(id, 'A'), fi: true, ...(dopoGara && carico !== 'leggero' ? { alt: COMPENSATIVI[0] } : {}) };
}
/** L'esercizio dei portieri, in parallelo alla parte fisica e ai principi. */
export function lavoroPortieri(carico, gk, usati = new Set(), rnd = Math.random) {
  if (gk < 1) return null;
  const tutti = ESERCIZI.filter((d) => d.c === 'por' && d.i <= CARICHI[carico].max);
  const liberi = tutti.filter((d) => !usati.has(d.id));
  const lista = liberi.length ? liberi : tutti;
  return lista[Math.floor(rnd() * lista.length)]?.id || null;
}

/**
 * Minuti: 12% di pause, la parte fisica con i suoi (al massimo 15 nelle sedute da
 * 75), 10 alle palle inattive e al riscaldamento con la palla che la segue, il
 * resto diviso fra i blocchi.
 */
export function ripartisci(voci, durata) {
  const eff = Math.round(durata * 0.88), fisica = voci.some((v) => v.fi);
  const fissi = voci.map((v) => (v.fi ? Math.min(PER_ID[v.id]?.m || 15, durata < 90 ? 15 : 20) : v.b === 'X' || (fisica && v.b === 'A') ? 10 : 0));
  const k = fissi.filter((m) => !m).length;
  if (!k) return voci.map((v, i) => ({ ...v, m: fissi[i] }));
  const tot = eff - fissi.reduce((a, b) => a + b, 0), base = Math.floor(tot / k);
  let avanzo = tot - base * k;
  const out = voci.map((v, i) => ({ ...v, m: fissi[i] || base }));
  for (let j = out.length - 1; j >= 0 && avanzo > 0; j--) if (!fissi[j]) { out[j].m++; avanzo--; }
  return out;
}

const seme = () => Math.floor(Math.random() * 1e6);
export const nuovaVoce = (id, b, m = 0) => ({ id, b, m, sd: seme() });

/** La seduta: `ctx.fisico` la apre con la parte fisica, `ctx.dopoGara` la divide in due gruppi. */
export function componi(ctx, durata, usati = new Set()) {
  const voci = [], leggero = ctx.carico === 'leggero';
  if (ctx.fisico) {
    const v = voceFisica(ctx.carico, ctx.dopoGara, usati);
    usati.add(v.id); voci.push(v);
  }
  // Con la parte fisica il blocco di attivazione c'è già; alla vigilia è breve e resta posto per la palla.
  const blocchi = [...(!ctx.fisico || (leggero && durata >= 90) ? ['A'] : []), 'P', 'S', 'G', ...(leggero ? ['X'] : [])];
  for (const b of blocchi) {
    const d = scegli(b, ctx, usati);
    if (!d) continue;
    if (d.id !== 'undici') usati.add(d.id);
    voci.push(nuovaVoce(d.id, b));
  }
  return ripartisci(voci, durata);
}

export const minuti = (voci) => voci.reduce((a, v) => a + v.m, 0);

/** Cosa non torna rispetto al metodo; vuoto se la seduta è in regola. */
export function controlla(voci, trova, { n, gk, durata, carico }) {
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
  const st = ds.map((d) => stimoli(d, n));
  if (ds.length > 2 && carico === 'forte' && !st.some((x) => x.veloce >= 2)) o.push('Giorno forte senza corsa veloce: serve un esercizio in campo ampio o la velocità lanciata');
  else if (ds.length > 2 && n > 11 && carico !== 'leggero' && ds.filter(situazionale).every((d) => spazio(d, n) === 'Stretto')) o.push('Solo spazi stretti: inserisci un esercizio in campo più ampio');
  if (carico === 'leggero') {
    const no2 = ds.filter((d) => RESISTENZA.includes(d.id) || ['forzaa', 'forzab', 'compensa', 'lanciata', 'velnordic'].includes(d.id));
    if (no2.length) o.push(`Troppo vicino alla gara per: ${no2.map((d) => d.t).join(', ')}`);
  }
  return o;
}

/** Cosa manca alla settimana intera: lo sprint vero una volta, la resistenza non più di una. */
export function controllaSettimana(sedute, trova) {
  const ids = sedute.flatMap((voci) => voci.flatMap((v) => [v.id, v.alt]).filter(Boolean));
  if (!ids.length) return [];
  const o = [];
  if (ids.filter((id) => RESISTENZA.includes(id)).length > 1) o.push('Più di un lavoro di resistenza in settimana: tienine uno solo');
  // Il compensativo è solo per chi ha giocato poco: lo sprint deve esserci per tutti.
  const perTutti = sedute.flatMap((voci) => voci.map((v) => trova(v.id)).filter(Boolean));
  if (sedute.length > 1 && !perTutti.some((d) => stimoli(d).sprint >= 2)) o.push('Nessuno sprint vicino al massimo in settimana: aggiungi la velocità lanciata nel giorno forte');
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
  if (!'PSGA'.includes(m.b) || d.c === 'fis') return null;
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

/* ---------------- numeri, materiale e tempi di una scheda ---------------- */

/** Chi gioca contro chi con `n` di movimento e `gk` portieri: { campi: [{ o, w, j }], fuori }, o null se non si può fare. */
export function formazioni(d, n, gk) {
  const org = organizza(d, n, gk);
  if (org.no || d.c === 'por') return null;
  const dentro = n - org.fuori;
  const campi = Array.from({ length: org.campi }, (_, i) => numeri(d, Math.floor(dentro / org.campi) + (i < dentro % org.campi ? 1 : 0)));
  return { campi, fuori: org.fuori };
}
// Esercizi a file: chi gioca per volta. Gli altri aspettano il turno, non allargano le squadre.
const A_FILE = {
  unouno: '1 contro 1', duedue: '2 contro 2', onda32: '3 contro 2', dueuno: '2 contro 1, più un difensore che rientra', uduelli: '1 contro 1', u21: '2 contro 1', u212: '2 contro 1 in ogni zona',
  utaglio: '1 contro 1, più chi passa', unoportiere: '1 contro 1, più chi passa', g2: '1 contro 1', f13: '3 contro 3', gp5: '4 contro 3', m10: '1 contro 1, più chi crossa', m23: '3 contro 2',
  f14: '5 contro 3, poi 5 contro 5', catena: '4 contro 4', reazione: '1 contro 1', de2: '2 contro 2, poi 4 contro 2', co2: '1 contro 1'
};
export const aFile = (d) => d.id in A_FILE;
const quanti = (q, uno, tanti) => `${q} ${q === 1 ? uno : tanti}`;
/** Una formazione in parole: «5 arancio contro 5 bianchi, più 3 jolly gialli». */
export function aParole(d, { o, w, j }) {
  if (treSquadre(d)) return `${o} arancio, ${w} bianchi e ${j} gialli`;
  if (!w) return `${o} insieme`;
  return `${quanti(o, 'arancio', 'arancio')} contro ${quanti(w, 'bianco', 'bianchi')}${j ? `, più ${quanti(j, 'jolly giallo', 'jolly gialli')}` : ''}`;
}
/** Le righe da leggere allo staff: un campo per riga, campi uguali insieme, chi ruota, cosa fanno i portieri. */
export function righeNumeri(d, n, gk) {
  const org = organizza(d, n, gk);
  if (org.no || d.c === 'por' || d.c === 'fis') return [org.testo];
  const f = formazioni(d, n, gk), conta = new Map(), out = [];
  const disegno = pedine(d).filter((p) => p.c === 'o').length;
  f.campi.forEach((c) => {
    const q = c.o + c.w + c.j;
    const t = aFile(d) || (!c.w && f.campi.length > 1) ? `da ${q}` : aParole(d, c);
    conta.set(t, (conta.get(t) || 0) + 1);
  });
  const solo = f.campi.length === 1;
  conta.forEach((q, t) => out.push(t.startsWith('da ') ? (solo ? `Un campo, ${t.slice(3)} giocatori` : `${quanti(q, 'campo', 'campi')} ${t}`) : solo ? t : `${quanti(q, 'campo', 'campi')}: ${t}`));
  if (aFile(d)) out.push(`In gioco per volta: ${A_FILE[d.id]}. Gli altri in fila, pronti a entrare`);
  else if (['ta', 'ab'].includes(metaDi(d).t) && !f.campi[0].w && f.campi[0].o > disegno + 1) out.push(`${disegno} per volta nei posti del disegno, gli altri in fila`);
  if (f.fuori) out.push(`${f.fuori} a rotazione: ${f.fuori === 1 ? 'entra' : 'entrano'} ${d.i === 3 ? 'a ogni ripresa' : 'ogni 2-3 minuti'}`);
  const serve = d.gk * f.campi.length;
  if (!d.gk) { if (gk) out.push(gk === 1 ? 'Il portiere lavora a parte, oppure fa da appoggio' : `I ${gk} portieri lavorano a parte, oppure fanno da appoggio`); }
  else if (!gk) out.push('Senza portieri: porticine al posto delle porte');
  else if (gk < d.gk) out.push('Un solo portiere: dall\'altra parte una porticina');
  else out.push(`${quanti(d.gk, 'portiere', 'portieri')}${solo ? ' in porta' : ' per campo'}${gk > serve ? `, ${gk - serve} a rotazione` : gk < serve ? '; dove manca, una porticina' : ''}`);
  return out;
}

/** Il materiale da preparare, contato dal disegno e dai numeri del giorno. */
export function materiale(d, n, gk) {
  const c = {};
  segni(d).forEach((s) => { c[s.c] = (c[s.c] || 0) + 1; });
  const f = formazioni(d, n, gk), campi = f?.campi.length || 1, out = [];
  const palla = ['>', '=', '!'].some((x) => c[x]);
  if (palla) out.push(d.c === 'att' || d.c === 'fis' ? 'Palloni: uno ogni due giocatori' : `Palloni: almeno ${campi > 1 ? `5 per campo` : 8}, tutto attorno`);
  const somma = (k) => (f ? f.campi.reduce((a, x) => a + x[k], 0) : 0);
  if (aFile(d) && f) { const q = n - f.fuori; out.push(`Casacche: ${Math.ceil(q / 2)} di un colore, ${Math.floor(q / 2)} di un altro`); } else if (somma('w')) out.push(`Casacche: ${somma('o')} di un colore, ${somma('w')} di un altro${somma('j') ? `, ${somma('j')} di un terzo per ${treSquadre(d) ? 'l\'ultima squadra' : 'i jolly'}` : ''}`);
  const porte = d.k === 'B' || d.k === 'F' ? 2 : d.k === 'H' && (c.p || c['!']) ? 1 : 0;
  if (porte && d.c !== 'fis') out.push(`Porte: ${porte * campi}${porte * campi > 2 ? ', anche mobili o fatte di paletti' : ''}`);
  if (c.g) out.push(`Porticine: ${c.g * campi}, anche fatte con due coni`);
  if (c.m) out.push(`Sagome: ${c.m * campi}, o paletti`);
  const coni = ((c.c || 0) + (d.k === 'R' || d.k === 'B' ? 4 : 0) + (c.z || 0) * 2) * campi;
  if (coni) out.push(`Coni: circa ${coni}`);
  if (/elastic/i.test(`${d.t} ${d.set}`)) out.push('Elastici corti: uno a testa');
  return out;
}

/** Come dividere gli `m` minuti a disposizione. Le dosi delle tesi e degli studi sono più lunghe di un blocco: si citano a parte. */
export function riprese(d, m) {
  const t = metaDi(d).t, intera = d.c !== 'fis' && (/^(T|S|NO|DE|DK)\d/.test(d.src || '') || d.id === 'gp5');
  if (d.ds && !intera) return d.ds;
  const nota = d.ds ? ` Nella fonte: ${d.ds}.` : '';
  if (['mo', 'ab', 'tn', 'ta'].includes(t)) {
    if (m <= 12) return `${m} minuti, con un cambio di lato o di compito a metà.`;
    const q = Math.round(m / 6);
    return `${q} blocchi da ${Math.floor((m - q + 1) / q)}', 1' per bere e cambiare compito.`;
  }
  if (t === 'du') return `Duelli brevi e almeno il triplo di recupero, in gruppi da 4 minuti con 1 di pausa.${nota}`;
  const [lavoro, pausa] = d.i === 3 ? [3, 1.5] : d.i === 2 ? [5, 1.5] : [7, 1];
  const q = Math.max(1, Math.round((m + pausa) / (lavoro + pausa)));
  const l = Math.max(2, Math.round(((m + pausa) / q - pausa) * 2) / 2);
  const min = (x) => `${Math.floor(x)}'${x % 1 ? '30"' : ''}`;
  return (q === 1 ? `Un solo tempo da ${min(l)}.` : `${q} riprese da ${min(l)}, recupero ${min(pausa)}.`) + nota;
}

/** La scheda completa come testo, da mandare allo staff. `sp`: la spiegazione, se c'è. */
export function testoScheda(d, sp, { n, gk, m, squadre: nomi = [] }) {
  const elenco = (l) => l.map((x) => `- ${x}`).join('\n');
  return [
    `*${d.t}*\n${[d.f || 'campo libero', `${m} minuti`].join(', ')}`,
    sp && `*A cosa serve*\n${sp.serve}`,
    `*Con ${n} giocatori di movimento e ${quanti(gk, 'portiere', 'portieri')}*\n${elenco(righeNumeri(d, n, gk))}`,
    nomi.length && `*Squadre*\n${nomi.join('\n')}`,
    `*Materiale*\n${elenco(materiale(d, n, gk))}`,
    !sp && d.set && `*Preparazione*\n${d.set}`,
    `*Svolgimento*\n${sp ? sp.passi.map((x, i) => `${i + 1}. ${x}`).join('\n') : d.how}`,
    sp && `*Regole e punti*\n${sp.regole}`,
    `*Serie e tempi*\n${riprese(d, m)}`,
    sp ? `*Errori da correggere*\n${elenco(sp.errori.map(([a, b]) => `${a}: ${b}`))}` : d.pt?.length && `*Cosa correggere*\n${elenco(d.pt)}`,
    sp && `*Cosa dire*\n${sp.frasi.join(', ')}`,
    sp && `*Più facile*\n${sp.facile}`,
    d.va && `*Variante*\n${d.va}`
  ].filter(Boolean).join('\n\n');
}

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
/** Tre squadre invece di due più i jolly. */
const TRE = new Set(['tresquadre', 'g6', 'g16', 'de1', 'de8', 'de14', 'es8']);
export const treSquadre = (d) => TRE.has(d.id);
const PARI = new Set(['tresquadre', 'onda32', 'uduelli', 'duedue', 'unouno', 'vantaggio', 'u1010', 'libera', 'c5', 'de7', 'de9', 'no1', 'no2']);
function preferenza(d) {
  if (PARI.has(d.id) || TRE.has(d.id) || metaDi(d).t === 'pt') return null;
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
  if (treSquadre(d)) { const a = Math.ceil(n / 3), b = Math.ceil((n - a) / 2); return { o: a, w: b, j: n - a - b }; }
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
      if (q.j && !treSquadre(d)) { jolly = ordina(resto, JOLLY).slice(0, q.j); resto = resto.filter((p) => !jolly.includes(p)); }
      let a, b;
      if (pref) [a, b] = perRuolo(resto, pref, q.o);
      else {
        // Squadre equilibrate: un giocatore per reparto a testa, a serpentina.
        a = []; b = [];
        const terza = [];
        resto.forEach((p, i) => {
          const giro = treSquadre(d) ? [a, b, terza][i % 3] : (i % 4 === 0 || i % 4 === 3) ? a : b;
          const posto = giro === a && a.length >= q.o ? (b.length < q.w ? b : terza) : giro === b && b.length >= q.w ? (a.length < q.o ? a : terza) : giro;
          posto.push(p);
        });
        if (treSquadre(d)) jolly = terza;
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
// Dove il disegno va al contrario della sua categoria: 1 se la nostra porta è a sinistra, -1 se è a destra.
const VERSO = { m26: 1, m13: -1, corndif: -1, de6: 1, de8: 1, de10: 1, de12: 1 };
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
  if (VERSO[d.id]) { vo = VERSO[d.id]; vw = -vo; }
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
