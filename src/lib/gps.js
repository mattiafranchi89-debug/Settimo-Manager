// Dati GPS di una seduta: si legge il file (.csv, .xlsx) o il testo esportato dal
// programma delle pettorine, qualunque sia la marca. Le colonne si riconoscono dal
// titolo, in italiano o in inglese, e si possono correggere a mano. Funzioni pure,
// senza Firestore né React.

import { rowsFromText, rowsFromFile, matchName, isoOfCell } from './srpeImport';
import { toDate, dayIso } from './format';

/** Le misure che l'app tiene, con unità e decimali. */
export const MISURE = {
  d: ['Distanza', 'm', 0], mm: ['Ritmo', 'm/min', 0], hsr: ['Corsa veloce', 'm', 0], spr: ['Sprint', 'm', 0],
  v: ['Velocità massima', 'km/h', 1], acc: ['Accelerazioni', '', 0], dec: ['Decelerazioni', '', 0]
};
/** Le colonne da indicare: le misure più nome e durata. */
export const COLONNE = { nome: 'Giocatore', d: 'Distanza totale', min: 'Durata', mm: 'Metri al minuto', hsr: 'Corsa veloce (metri)', spr: 'Sprint (metri)', v: 'Velocità massima', acc: 'Accelerazioni', dec: 'Decelerazioni' };

const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9%/>]+/g, ' ').trim();
const AL_MINUTO = /per min|\/ ?min|m min\b|al minuto|meterage/;
const CONTO = /count|number|effort|numero|\bn\b|%|time|tempo|durat/;
// In ordine: ogni colonna del file si assegna una volta sola.
const TITOLI = [
  ['nome', [/^(player|athlete|giocatore|atleta|calciatore|nominativo)( (display )?name| nome)?$/, /^(name|cognome e nome|nome e cognome|cognome nome|nome cognome|nome (giocatore|atleta)|full name)$/, /^nome$/], null],
  ['mm', [/^(distance|distanza|metri|metres|meters|meterage|total distance|m)?( m)? ?(per min(ute)?|\/ ?min|al minuto|min)\b/, /(relative distance|distanza relativa|work ?rate)/], /accel|decel|speed|sprint|veloc|load|hml/],
  ['hsr', [/(high speed|hsr|alta velocita|corsa veloce)(?!.*(relative|relativ))/, /(high intensity|alta intensita|hid\b|high speed|hsr)/, /(dist|metri).*>\s*(19|20|21)/], CONTO],
  ['spr', [/sprint.*(dist|metri|metres|meters| m$)/, /(dist|metri).*sprint/, /(dist|metri).*>\s*(24|25)/], CONTO],
  ['v', [/(max|top|peak|massima)\w* (speed|velocity|vel)/, /vel\w* (max|massima|di punta)/, /(speed|velocity|vel) max/, /\bv ?max\b/], /%|accel|zone|avg|average|media/],
  ['dec', [/decel/, /^dec\b/], /dist|max|load|metri|%|time/],
  ['acc', [/accel/, /^acc\b/], /dist|max|load|metri|%|time|decel/],
  ['d', [/^(total distance|distanza totale|distance total|tot dist\w*)/, /^(distance|distanza|dist)( m| km)?$/], null],
  ['min', [/^(total |session |playing |field )?(duration|time|minutes)( min| mins| h mm ss| hh mm ss)?$/, /^(durata|minuti|min|tempo)( totale| giocati| min)?$/], null]
];
const PARTE = /^(period|drill|split|segment|phase|activity|task|fase|esercizio|frazione)( name| title| nome)?$/;
const INTERA = /entire|whole|full|total|intera|completa|sessione|session|allenamento/;
const SQUADRA = /^(average|avg|media|team|squadra|total|totale|totali|mean|sum|somma)\b/;

/** Testo incollato o di un file → celle; i CSV inglesi con qualche riga di titolo sopra si leggono lo stesso. */
export function celleDaTesto(testo) {
  const righe = String(testo).split(/\r?\n/).filter((r) => r.trim());
  const conta = (c) => Math.max(0, ...righe.slice(0, 30).map((r) => r.split(c).length - 1));
  if (!conta('\t') && !conta(';') && conta(',') >= 3) {
    // Un'intestazione riconosciuta da srpeImport fa leggere ogni riga come CSV con le virgole.
    return rowsFromText(`nome,nome\n${testo}`).slice(1);
  }
  if (!conta('\t') && conta(';') >= 2) return rowsFromText(`nome;nome\n${testo}`).slice(1);
  return rowsFromText(testo);
}
export async function celleDaFile(file) {
  const capo = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  const binario = (capo[0] === 0x50 && capo[1] === 0x4b) || (capo[0] === 0xd0 && capo[1] === 0xcf);
  if (binario) return rowsFromFile(file);
  const buf = await file.arrayBuffer();
  let testo;
  try { testo = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { testo = new TextDecoder('windows-1252').decode(buf); }
  return celleDaTesto(testo);
}

/** Dove sta ogni colonna, dai titoli; `riga` è quella dei titoli, -1 se non si trova. */
export function riconosci(celle = []) {
  let meglio = { riga: -1, mappa: {}, n: 0 };
  celle.slice(0, 25).forEach((r, i) => {
    const t = (r || []).map(norm), presi = new Set(), mappa = {};
    TITOLI.forEach(([k, prove, non]) => {
      for (const re of prove) {
        const j = t.findIndex((x, c) => x && !presi.has(c) && re.test(x) && !(non && non.test(x)) && (k === 'mm' || !AL_MINUTO.test(x)));
        if (j >= 0) { mappa[k] = j; presi.add(j); break; }
      }
    });
    const cognome = t.findIndex((x) => /^(cognome|surname|last name)$/.test(x));
    if (cognome >= 0) { mappa.cognome = cognome; const no = t.findIndex((x) => /^(nome|first name|name)$/.test(x)); if (no >= 0) mappa.nome = no; else mappa.nome = cognome; }
    const n = Object.keys(mappa).filter((k) => k !== 'nome' && k !== 'cognome').length;
    if (mappa.nome != null && n > meglio.n) meglio = { riga: i, mappa, n, parte: t.findIndex((x) => PARTE.test(x)), data: t.findIndex((x) => /^(date|data|session date|giorno)$/.test(x)) };
  });
  return meglio;
}

const AMBIGUO = /^\d{1,3}[.,]\d{3}$/;
/** Una colonna di numeri: «5.832», «5,832», «1.234,5» e «27,4» si capiscono guardando tutta la colonna. */
function numeriDi(valori) {
  const testi = valori.map((v) => (typeof v === 'number' ? v : String(v ?? '').trim().replace(/[\s\u00a0']/g, '').replace(/[a-z/%²]+$/i, '')));
  const interi = testi.some((t) => typeof t === 'string' && /^\d{2,}$/.test(t)) && !testi.some((t) => typeof t === 'string' && /[.,]/.test(t) && !AMBIGUO.test(t));
  return testi.map((t) => {
    if (typeof t === 'number') return Number.isFinite(t) ? t : null;
    if (!t || !/^-?[\d.,]+$/.test(t)) return null;
    let x = t;
    if (x.includes('.') && x.includes(',')) x = x.lastIndexOf(',') > x.lastIndexOf('.') ? x.replace(/\./g, '').replace(',', '.') : x.replace(/,/g, '');
    else if (interi && AMBIGUO.test(x)) x = x.replace(/[.,]/, '');
    else x = x.replace(',', '.');
    const n = Number(x);
    return Number.isFinite(n) ? n : null;
  });
}
/** Durata in minuti: «01:18:30», «78:20», «78», secondi, o la frazione di giorno di Excel. */
function durataDi(v) {
  const s = String(v ?? '').trim();
  const p = /^(\d+):(\d{1,2})(?::(\d{1,2}))?$/.exec(s);
  if (p) { const [a, b, c] = [+p[1], +p[2], p[3] == null ? null : +p[3]]; return c != null ? a * 60 + b + c / 60 : a < 5 ? a * 60 + b : a + b / 60; }
  const n = typeof v === 'number' ? v : numeriDi([v])[0];
  if (n == null || n <= 0) return null;
  return n < 1 ? n * 1440 : n > 400 ? n / 60 : n;
}
const mediana = (l) => { const o = l.filter((x) => x != null && x > 0).sort((a, b) => a - b); return o.length ? o[Math.floor(o.length / 2)] : null; };
const tondo = (v, d = 0) => (v == null ? null : Math.round(v * 10 ** d) / 10 ** d);

/**
 * Celle → una riga per giocatore: { nome, d, min, mm, hsr, spr, v, acc, dec }, in
 * metri, minuti e km/h. Più righe dello stesso giocatore (una per esercizio): si
 * tiene quella dell'intera seduta se c'è, altrimenti si sommano.
 */
export function leggi(celle = [], { mappa: scelta, giorno } = {}) {
  const trovato = riconosci(celle);
  const mappa = { ...trovato.mappa, ...scelta };
  const titoli = (celle[trovato.riga] || []).map((c) => String(c ?? '').trim());
  if (trovato.riga < 0) return { titoli: [], mappa: {}, righe: [], errore: 'Non trovo la riga con i titoli delle colonne: servono almeno il nome e una misura.' };
  let corpo = celle.slice(trovato.riga + 1).filter((r) => r?.length);
  if (giorno && trovato.data >= 0) {
    const date = new Set(corpo.map((r) => isoOfCell(r[trovato.data])).filter(Boolean));
    if (date.size > 1) corpo = corpo.filter((r) => isoOfCell(r[trovato.data]) === giorno);
  }
  const nomeDi = (r) => [...new Set([mappa.cognome, mappa.nome])].filter((i) => i != null).map((i) => String(r[i] ?? '').trim()).filter(Boolean).join(' ');
  corpo = corpo.filter((r) => nomeDi(r) && !SQUADRA.test(norm(nomeDi(r))));
  const colonna = (k) => (mappa[k] == null || mappa[k] < 0 ? corpo.map(() => null) : k === 'min' ? corpo.map((r) => durataDi(r[mappa[k]])) : numeriDi(corpo.map((r) => r[mappa[k]])));
  const c = Object.fromEntries(['d', 'min', 'mm', 'hsr', 'spr', 'v', 'acc', 'dec'].map((k) => [k, colonna(k)]));
  const t = (k) => String(titoli[mappa[k]] ?? '').toLowerCase();
  // Chilometri invece di metri, metri al secondo o miglia invece di km/h.
  ['d', 'hsr', 'spr'].forEach((k) => { if (/\bkm\b(?!\/h)/.test(t(k)) || (k === 'd' && mediana(c[k]) != null && mediana(c[k]) < 50)) c[k] = c[k].map((x) => (x == null ? null : x * 1000)); });
  const vMax = Math.max(0, ...c.v.filter((x) => x != null));
  const f = /mph/.test(t('v')) ? 1.609 : /km ?\/? ?h|kph|kmh/.test(t('v')) ? 1 : /m ?\/ ?s/.test(t('v')) || (vMax > 0 && vMax < 13) ? 3.6 : 1;
  c.v = c.v.map((x) => (x == null ? null : x * f));
  const perNome = new Map();
  corpo.forEach((r, i) => {
    const nome = nomeDi(r), riga = Object.fromEntries(Object.entries(c).map(([k, l]) => [k, l[i]]));
    if (Object.values(riga).every((x) => x == null)) return;
    const parte = trovato.parte >= 0 ? norm(r[trovato.parte]) : '';
    perNome.set(nome, [...(perNome.get(nome) || []), { ...riga, parte }]);
  });
  const somma = (l, k) => (l.some((x) => x[k] != null) ? l.reduce((a, x) => a + (x[k] || 0), 0) : null);
  const righe = [...perNome].map(([nome, l]) => {
    let x = l[0];
    if (l.length > 1) {
      const resto = (y) => somma(l.filter((z) => z !== y), 'd') || 0;
      x = l.find((y) => INTERA.test(y.parte) && y.d >= Math.max(...l.map((z) => z.d || 0))) || l.find((y) => y.d && l.length > 2 && y.d >= resto(y) * 0.95)
        || { ...Object.fromEntries(['d', 'min', 'hsr', 'spr', 'acc', 'dec'].map((k) => [k, somma(l, k)])), v: Math.max(...l.map((y) => y.v || 0)) || null, mm: null };
    }
    return pulisci({ nome, d: x.d, min: x.min, mm: x.mm ?? (x.d && x.min ? x.d / x.min : null), hsr: x.hsr, spr: x.spr, v: x.v, acc: x.acc, dec: x.dec });
  });
  return { titoli, mappa, righe, piuRighe: corpo.length > righe.length };
}
/** Arrotonda e scarta i valori impossibili (una colonna sbagliata si vede subito). */
function pulisci(r) {
  const tra = (v, a, b) => (v != null && v >= a && v <= b ? v : null);
  return {
    nome: r.nome, d: tondo(tra(r.d, 1, 20000)), min: tondo(tra(r.min, 1, 300)), mm: tondo(tra(r.mm, 1, 250), 1), hsr: tondo(tra(r.hsr, 0, 5000)),
    spr: tondo(tra(r.spr, 0, 2500)), v: tondo(tra(r.v, 5, 42), 1), acc: tondo(tra(r.acc, 0, 500)), dec: tondo(tra(r.dec, 0, 500))
  };
}

const chiave = (s) => norm(s).slice(0, 60);
/** Nomi del programma GPS già abbinati in passato («Pettorina 7» → giocatore), dai dati salvati. */
export const nomiNoti = (carichi = []) => Object.assign({}, ...carichi.filter((l) => l.gps?.nomi).sort((a, b) => toDate(a.date) - toDate(b.date)).map((l) => l.gps.nomi));
/** Ogni riga con il suo giocatore: `pid`, oppure vuoto se va scelto a mano. */
export function abbina(righe, rosa, noti = {}, scelti = {}) {
  const candidati = rosa.map((p) => ({ id: p.id, name: p.fullName })), visti = new Set();
  return righe.map((r) => {
    const k = chiave(r.nome);
    let pid = scelti[k] !== undefined ? scelti[k] : rosa.some((p) => p.id === noti[k]) ? noti[k] : matchName(r.nome, candidati).id || '';
    if (pid && visti.has(pid)) pid = '';
    if (pid) visti.add(pid);
    return { ...r, k, pid };
  });
}
/** Il campo `gps` da salvare nel documento del carico. */
export function daSalvare(righe) {
  const giocatori = {}, nomi = {};
  righe.forEach(({ nome: _, k, pid, ...m }) => {
    if (!pid) return;
    nomi[k] = pid;
    giocatori[pid] = Object.fromEntries(Object.entries(m).filter(([, v]) => v != null));
  });
  return { giocatori, nomi };
}

/* ---------------- letture ---------------- */

const media = (l) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : null);
/** La media della squadra in una seduta. */
export function mediaSquadra(gps) {
  const l = Object.values(gps?.giocatori || {});
  return Object.fromEntries(Object.keys(MISURE).map((k) => [k, tondo(media(l.map((x) => x[k]).filter((x) => x != null)), MISURE[k][2])]));
}
/** Il ritmo misurato rispetto al giorno: 'sotto', 'giusto' o 'sopra'. */
export function rispetto(carico, mm) {
  if (mm == null) return null;
  if (carico === 'leggero') return mm < 80 ? 'giusto' : 'sopra';
  return mm >= (carico === 'forte' ? 90 : 80) ? 'giusto' : 'sotto';
}

const GIORNO = 86400000;
/** Dopo quanti giorni senza uno sprint vicino al proprio massimo si segnala, e da quante sedute misurate: valori di lavoro. */
export const GIORNI_SPRINT = 10, SEDUTE_MINIME = 4;
/**
 * Per giocatore: quanto ha fatto nei sette giorni fino a `al` e da quanto non corre
 * vicino alla sua velocità massima (90%). I segnali partono dopo quattro sedute
 * misurate: prima il massimo personale non è affidabile.
 */
export function quadro(carichi = [], al = new Date()) {
  const fine = toDate(al).getTime(), da = fine - 7 * GIORNO;
  const docs = carichi.filter((l) => l.gps?.giocatori && toDate(l.date).getTime() <= fine + GIORNO).sort((a, b) => toDate(a.date) - toDate(b.date));
  const out = {};
  docs.forEach((l) => {
    const t = toDate(l.date).getTime();
    Object.entries(l.gps.giocatori).forEach(([pid, x]) => {
      const p = (out[pid] ||= { sedute: 0, settimana: 0, d: 0, hsr: 0, spr: 0, v: 0, storia: [] });
      p.sedute++;
      if (x.v) { p.v = Math.max(p.v, x.v); p.storia.push([t, x.v]); }
      if (t > da) { p.settimana++; p.d += x.d || 0; p.hsr += x.hsr || 0; p.spr += x.spr || 0; }
    });
  });
  const attivi = Object.values(out).filter((p) => p.settimana);
  const hsr = media(attivi.map((p) => p.hsr));
  Object.values(out).forEach((p) => {
    const ultimo = p.storia.filter(([, v]) => v >= p.v * 0.9).pop();
    p.giorni = ultimo ? Math.floor((fine - ultimo[0]) / GIORNO) : null;
    p.segnali = [];
    if (p.sedute >= SEDUTE_MINIME && p.giorni != null && p.giorni > GIORNI_SPRINT) p.segnali.push(`Da ${p.giorni} giorni sotto il 90% della sua velocità massima`);
    if (p.sedute >= SEDUTE_MINIME && hsr && p.settimana && p.hsr < hsr / 2) p.segnali.push('Corsa veloce della settimana sotto la metà della media');
    delete p.storia;
  });
  return out;
}
export const giornoDi = (seduta) => dayIso(seduta?.date);
