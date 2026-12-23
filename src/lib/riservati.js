// Spostamento dei dati riservati salvati prima che avessero un posto a parte.
// Schede giocatore, sedute, schede gara e convocazioni le leggono tutti gli
// account attivi: infortuni, motivi delle assenze, contatti, note tecniche e
// motivazioni del mister vanno nei documenti che legge solo chi deve.
//
// `planMove` è una funzione pura: dice cosa cambiare e com'era prima. Copia,
// spostamento, controllo e ritorno indietro partono tutti da quel piano. Si può
// ripetere: ciò che è già a posto non compare più.

import { collection, doc, getDoc, getDocs, writeBatch, arrayUnion, deleteField, serverTimestamp, Timestamp } from 'firebase/firestore';
import { db } from './firebase';
import { toDate } from './format';
import { attendanceSummary, publicSummary, reasonsDoc, rowsFromSummary } from './trainings';
import { publicInjury, hasOpenDetails } from './medical';
import { noteId } from './matchNote';

const CONTACTS = ['phone', 'email', 'address', 'emergencyContact', 'emergencyPhone'];
const LEGACY_MEDICAL = ['medicalNotes', 'medicalCertExpiry'];
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
const filled = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null && v !== '' && !(Array.isArray(v) && !v.length)));
const day = (v) => toDate(v)?.getTime() ?? null;

/** Le voci che entrano nello storico: quelle già lì e l'ultimo infortunio chiuso, se non c'era. */
function historyOf(p) {
  const list = p.injuryHistory || [];
  const last = !p.injury?.active && p.injury?.type ? p.injury : null;
  if (!last || list.some((x) => x.type === last.type && day(x.date) === day(last.date))) return list;
  return [...list, Object.fromEntries(Object.entries(last).filter(([k]) => !['active', 'expectedReturn'].includes(k)))];
}

/**
 * Una voce per documento da sistemare: { path, what, before, move, clean }.
 * `before`: i campi com'erano (per la copia e il ritorno indietro); `move`: dove
 * scrivere i dati; `clean`: cosa resta (null = campo da togliere).
 */
export function planMove({ players = [], events = [], matchStats = [], callups = [] }) {
  const out = [];
  players.forEach((p) => {
    const contacts = filled(pick(p, CONTACTS)), legacy = filled(pick(p, LEGACY_MEDICAL));
    const touched = [...CONTACTS, ...LEGACY_MEDICAL].filter((k) => p[k] !== undefined);
    const injury = hasOpenDetails(p);
    if (!injury && !touched.length) return;
    const history = historyOf(p);
    const medical = {
      ...(p.injury?.active && injury ? { current: { type: p.injury.type || '', date: p.injury.date || null, expectedReturn: p.injury.expectedReturn || null, note: p.injury.note || p.injury.notes || '' } } : {}),
      ...(history.length ? { history } : {}),
      ...(Object.keys(legacy).length ? { legacy } : {})
    };
    out.push({
      path: `players/${p.id}`,
      what: [Object.keys(medical).length && 'infortuni', Object.keys(contacts).length && 'contatti'].filter(Boolean),
      before: pick(p, ['injury', 'injuryHistory', ...CONTACTS, ...LEGACY_MEDICAL]),
      move: [
        ...(Object.keys(medical).length ? [{ path: `players/${p.id}/medical/infortuni`, data: medical }] : []),
        ...(Object.keys(contacts).length ? [{ path: `players/${p.id}/riservato/contatti`, data: contacts }] : [])
      ],
      clean: { ...(injury ? { injury: publicInjury(p.injury) } : {}), ...(p.injuryHistory !== undefined ? { injuryHistory: null } : {}), ...Object.fromEntries(touched.map((k) => [k, null])) }
    });
  });
  events.forEach((e) => {
    const s = e.attendanceSummary, open = !!s && !s.reserved, note = e.resultNotes;
    if (!open && note === undefined) return;
    // Rifatto dalle righe: un riepilogo vecchio può non avere presenti e totale.
    const full = open ? { ...attendanceSummary(rowsFromSummary(e.id, s)) } : null;
    out.push({
      path: `events/${e.id}`,
      what: [open && full.total > 0 && 'presenze', note && 'note'].filter(Boolean),
      before: pick(e, [...(open ? ['attendanceSummary'] : []), 'resultNotes']),
      move: [
        ...(open && full.total > 0 ? [{ path: `attendance/motivi_${e.id}`, data: reasonsDoc(e, full) }] : []),
        ...(note ? [{ path: `matchFiles/${noteId(e.id)}`, data: { eventId: e.id, slot: 'nota', kind: 'note', resultText: note } }] : [])
      ],
      clean: { ...(open ? { attendanceSummary: publicSummary(full) } : {}), ...(note !== undefined ? { resultNotes: null } : {}) }
    });
  });
  matchStats.forEach((m) => {
    if (m.postNote === undefined) return;
    const eventId = m.eventId || m.id;
    out.push({
      path: `matchStats/${m.id}`, what: m.postNote ? ['note'] : [], before: { postNote: m.postNote },
      move: m.postNote ? [{ path: `matchFiles/${noteId(eventId)}`, data: { eventId, slot: 'nota', kind: 'note', text: m.postNote } }] : [],
      clean: { postNote: null }
    });
  });
  callups.forEach((c) => {
    if (c.overrideReason === undefined && c.overrideWarnings === undefined) return;
    out.push({
      path: `callups/${c.id}`, what: c.overrideReason ? ['motivazioni'] : [], before: pick(c, ['overrideReason', 'overrideWarnings']),
      // Lo storico è in sola aggiunta: un documento nuovo a ogni spostamento.
      move: c.overrideReason ? [{ path: `callups/${c.id}/versions/spostamento-${c.version || 0}`, once: true,
        data: { version: c.version || 0, status: c.status || '', players: c.players || [], reason: c.overrideReason, warnings: c.overrideWarnings || [], by: 'spostamento dati riservati' } }] : [],
      clean: { overrideReason: null, overrideWarnings: null }
    });
  });
  return out;
}

/** Quante schede per tipo di dato: { infortuni, contatti, presenze, note, motivazioni }. */
export const countMove = (plan) => plan.reduce((acc, x) => { x.what.forEach((w) => { acc[w] = (acc[w] || 0) + 1; }); return acc; }, {});

export async function readForMove() {
  const read = async (name) => (await getDocs(collection(db, name))).docs.map((d) => ({ id: d.id, ...d.data() }));
  const [players, events, matchStats, callups] = await Promise.all(['players', 'events', 'matchStats', 'callups'].map(read));
  return { players, events, matchStats, callups };
}

/* ---------------------------------- copia ---------------------------------- */

/** Le date restano date anche nel file: { __ts: [secondi, nanosecondi] }. */
export function encode(v) {
  if (v && typeof v.toDate === 'function') return { __ts: [v.seconds, v.nanoseconds] };
  if (v instanceof Date) return { __ts: [Math.floor(v.getTime() / 1000), (v.getTime() % 1000) * 1e6] };
  if (Array.isArray(v)) return v.map(encode);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, encode(x)]));
  return v;
}
export function decode(v) {
  if (v && typeof v === 'object' && Array.isArray(v.__ts)) return new Timestamp(v.__ts[0], v.__ts[1]);
  if (Array.isArray(v)) return v.map(decode);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, decode(x)]));
  return v;
}

const KIND = 'settimo-dati-riservati';
export const copyOf = (plan, project) => ({ kind: KIND, version: 1, project, createdAt: new Date().toISOString(), docs: Object.fromEntries(plan.map((x) => [x.path, encode(x.before)])) });

/* -------------------------------- scritture -------------------------------- */

/** Gruppi di voci che stanno in un'unica scrittura (al massimo 500 operazioni). */
function* chunks(list, size) { for (let i = 0; i < list.length; i += size) yield list.slice(i, i + size); }

/**
 * Sposta. Per ogni documento il dato nuovo e la pulizia partono insieme, o
 * nessuno dei due: non c'è un momento in cui il dato non è da nessuna parte.
 */
export async function applyMove(plan, onProgress = () => {}) {
  let done = 0;
  for (const group of chunks(plan, 120)) {
    // Lo storico delle convocazioni non si riscrive: se la voce c'è già, basta quella.
    const once = group.flatMap((x) => x.move.filter((m) => m.once).map((m) => m.path));
    const there = new Set((await Promise.all(once.map(async (p) => [p, (await getDoc(doc(db, p))).exists()]))).filter(([, e]) => e).map(([p]) => p));
    const batch = writeBatch(db);
    group.forEach((x) => {
      x.move.filter((m) => !there.has(m.path)).forEach((m) => {
        const { history, ...rest } = m.data;
        batch.set(doc(db, m.path), {
          ...rest, ...(history ? { history: arrayUnion(...history) } : {}),
          ...(m.once ? { at: serverTimestamp() } : { movedAt: serverTimestamp() })
        }, { merge: true });
      });
      batch.update(doc(db, x.path), Object.fromEntries(Object.entries(x.clean).map(([k, v]) => [k, v === null ? deleteField() : v])));
    });
    await batch.commit();
    done += group.length;
    onProgress(done, plan.length);
  }
}

/** Rilegge ogni destinazione: i percorsi in cui manca qualcosa (vuoto = tutto a posto). */
export async function missingAfterMove(plan) {
  const bad = [];
  for (const group of chunks(plan.flatMap((x) => x.move), 50)) {
    const snaps = await Promise.all(group.map((m) => getDoc(doc(db, m.path))));
    snaps.forEach((s, i) => {
      const d = s.exists() ? s.data() : {};
      const ok = Object.entries(group[i].data).every(([k, v]) => (k === 'history'
        ? (d.history || []).length >= v.length
        : JSON.stringify(encode(d[k] ?? null)) === JSON.stringify(encode(v ?? null)) || (v && typeof v === 'object' && sameContent(d[k], v))));
      if (!s.exists() || !ok) bad.push(group[i].path);
    });
  }
  return bad;
}
/** Uguali a meno dell'ordine dei campi (Firestore non lo garantisce). */
const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
const sameContent = (a, b) => JSON.stringify(sorted(encode(a))) === JSON.stringify(sorted(encode(b)));

/**
 * Ritorno indietro: rimette i campi com'erano nella copia, sui documenti che
 * esistono ancora. I dati nei documenti riservati restano: non danno fastidio e
 * non si perde nulla. Con le regole nuove pubblicate viene rifiutato.
 */
export async function restoreCopy(copy) {
  if (copy?.kind !== KIND || !copy.docs) throw new Error('Questo file non è una copia dei dati riservati.');
  const all = Object.entries(copy.docs);
  const alive = [];
  for (const group of chunks(all, 50)) {
    const snaps = await Promise.all(group.map(([p]) => getDoc(doc(db, p))));
    snaps.forEach((s, i) => { if (s.exists()) alive.push(group[i]); });
  }
  for (const group of chunks(alive, 400)) {
    const batch = writeBatch(db);
    group.forEach(([p, before]) => batch.update(doc(db, p), decode(before)));
    await batch.commit();
  }
  return { restored: alive.length, gone: all.length - alive.length };
}

/**
 * Le regole nuove sono pubblicate? Le vecchie lasciavano leggere le conferme di
 * convocazione, funzione tolta; le nuove le negano. Null se non si può dire.
 */
export async function newRulesActive() {
  try {
    await getDoc(doc(db, 'callups', '_prova', 'confirmations', '_prova'));
    return false;
  } catch (e) {
    return e.code === 'permission-denied' ? true : null;
  }
}
