// Sedute generate da sole nei giorni fissi, così il calendario corrisponde
// agli allenamenti reali senza doverle creare a mano.

import { useMemo } from 'react';
import { collection, doc, getDoc, getDocs, query, where, writeBatch, runTransaction, serverTimestamp } from 'firebase/firestore';
import { db } from './firebase';
import { useCollection } from './db';
import { toDate } from './format';

const pad = (n) => String(n).padStart(2, '0');
export const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** Il giorno di una seduta e, se lo staff l'ha spostata, quello da cui viene: resta occupato anche lui. */
const daysOf = (e) => [toDate(e.date) && dayKey(toDate(e.date)), e.movedFrom].filter(Boolean);

/**
 * Date delle sedute da creare tra `from` e `to` (Date), nei giorni `days`
 * (0 = domenica) all'ora `time`, saltando i giorni con un impegno già in calendario.
 * Pura: si prova senza Firestore.
 */
export function plannedTrainings({ from, to, days = [2, 3, 5], time = '19:15', busyDays = new Set() }) {
  const [h, m] = (time || '19:15').split(':').map(Number);
  const out = [];
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  while (d <= to) {
    if (days.includes(d.getDay()) && !busyDays.has(dayKey(d))) {
      out.push(new Date(d.getFullYear(), d.getMonth(), d.getDate(), h || 0, m || 0));
    }
    d.setDate(d.getDate() + 1);
  }
  return out;
}

/**
 * Giorni di un programma di sosta (public/data/sosta-natalizia.json) in cui non
 * ci si allena: riposo, partite e amichevoli. Il generatore non ci mette sedute,
 * altrimenti a Natale e a Capodanno comparivano allenamenti nei giorni fissi.
 */
export function breakRestDays(program) {
  const out = new Set();
  (program?.days || []).forEach((d) => { if (d?.date && d.type !== 'allenamento') out.add(d.date); });
  return out;
}

/**
 * Calendario allineato al programma della sosta. Le sedute automatiche future
 * nei giorni di riposo, partita o amichevole si annullano (restano visibili,
 * barrate, e si ripristinano dalla seduta); i giorni di allenamento del
 * programma ancora senza seduta ne ricevono una, all'orario abituale. Non
 * tocca sedute fatte a mano, passate o con presenze, né un giorno che ha già
 * una seduta, anche annullata: lì ha deciso lo staff. Lo stesso vale per una
 * seduta ripristinata (`cancelledBy` dice che il programma l'aveva già annullata)
 * o spostata (`staffSet`, `movedFrom`): prima, il giorno dopo, tornava annullata
 * o ricompariva nel giorno di partenza. Pura: si prova senza Firestore.
 */
export function breakAlignment(program, events = [], now = new Date()) {
  const days = program?.days || [];
  if (!days.length) return { cancel: [], create: [] };
  const typeOf = new Map(days.map((d) => [d.date, d.type]));
  const trainings = events.filter((e) => e.type === 'training');
  const cancel = trainings.filter((e) => {
    const d = toDate(e.date);
    if (!d || d <= now || !e.auto || e.cancelled || e.cancelledBy || e.staffSet || e.attendanceSummary) return false;
    const t = typeOf.get(dayKey(d));
    return !!t && t !== 'allenamento';
  }).map((e) => e.id);
  const hasTraining = new Set(trainings.flatMap(daysOf));
  const today = dayKey(now);
  const create = days.filter((d) => d.type === 'allenamento' && d.date > today && !hasTraining.has(d.date)).map((d) => d.date);
  return { cancel, create };
}

async function breakProgram() {
  try {
    const r = await fetch('/data/sosta-natalizia.json', { cache: 'no-store' });
    return r.ok ? await r.json() : null;
  } catch {
    return null; // senza programma: si seguono i giorni fissi
  }
}

/**
 * Crea le sedute mancanti fino a tre settimane avanti. Parte dal giorno dopo
 * l'ultima seduta già in calendario: una seduta cancellata a mano non torna.
 * Gira al massimo una volta al giorno per telefono.
 *
 * Ogni giorno ha un documento fisso (`auto-AAAA-MM-GG`), scritto solo se non
 * esiste: due telefoni dello staff che aprivano l'app insieme, prima che la
 * scrittura dell'uno arrivasse all'altro, creavano ognuno le stesse sedute. Senza
 * rete la transazione non parte e si riprova alla prossima apertura.
 */
export async function ensureUpcomingTrainings({ club, user, weeks = 3 }) {
  const flag = `sm-train-gen-${dayKey(new Date())}`;
  try { if (localStorage.getItem(flag)) return 0; } catch { /* ignorabile */ }

  // Da `weeks` settimane fa in avanti. Per i giorni occupati e l'ultima seduta
  // basterebbe da oggi, ma una seduta anticipata e già svolta tiene occupato il
  // giorno futuro da cui viene (`movedFrom`): senza leggerla, lì ne nasceva un'altra.
  const since = new Date(); since.setHours(0, 0, 0, 0); since.setDate(since.getDate() - weeks * 7);
  const snap = await getDocs(query(collection(db, 'events'), where('date', '>=', since)));
  const events = snap.docs.map((x) => ({ id: x.id, ...x.data() }));
  const trainings = events.filter((e) => e.type === 'training');
  const busyDays = new Set(events.flatMap(daysOf));
  const program = await breakProgram();
  breakRestDays(program).forEach((d) => busyDays.add(d));

  const today = new Date();
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  const last = trainings.map((e) => toDate(e.date)).filter(Boolean).sort((a, b) => b - a)[0];
  const afterLast = last ? new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1) : tomorrow;
  const from = afterLast > tomorrow ? afterLast : tomorrow;
  const to = new Date(today.getFullYear(), today.getMonth(), today.getDate() + weeks * 7);

  const time = club.trainingTime || '19:15';
  const dates = plannedTrainings({ from, to, days: club.trainingDays || [2, 3, 5], time, busyDays });
  // Programma della sosta: annulla le sedute automatiche nei giorni senza
  // allenamento e aggiunge quelle fuori dai giorni fissi (id fisso per giorno,
  // così due telefoni dello staff non la creano due volte).
  const planned = new Set(dates.map(dayKey));
  const align = breakAlignment(program, events, today);
  const extra = align.create.filter((d) => !planned.has(d));
  let created = 0;
  if (dates.length || align.cancel.length || extra.length) {
    const base = { type: 'training', venue: club.trainingLocations?.[0] || '', focus: '', notes: '', auto: true, seasonId: club.season, createdBy: user.uid, createdAt: serverTimestamp() };
    const [h, m] = time.split(':').map(Number);
    const wanted = [
      ...dates.map((date) => ({ id: `auto-${dayKey(date)}`, data: { ...base, date } })),
      ...extra.map((d) => {
        const [y, mo, da] = d.split('-').map(Number);
        return { id: `sosta-${d}`, data: { ...base, date: new Date(y, mo - 1, da, h || 0, m || 0), fromBreakProgram: true } };
      })
    ];
    created = await runTransaction(db, async (tx) => {
      const refs = wanted.map((w) => doc(db, 'events', w.id));
      const found = await Promise.all(refs.map((r) => tx.get(r)));
      const missing = wanted.map((w, i) => ({ ...w, ref: refs[i] })).filter((_, i) => !found[i].exists());
      missing.forEach((w) => tx.set(w.ref, w.data));
      align.cancel.forEach((id) => tx.update(doc(db, 'events', id), { cancelled: true, cancelledBy: 'programma sosta', updatedAt: serverTimestamp() }));
      return missing.length;
    });
  }
  try { localStorage.setItem(flag, '1'); } catch { /* ignorabile */ }
  return created;
}

/* ---------------------- riepilogo presenze sulla seduta ---------------------- */

/**
 * Chi era registrato e chi mancava, salvato sull'evento della seduta insieme
 * alle presenze. Statistiche e pagine leggono questo invece di tutte le righe
 * di /attendance: a fine stagione sono migliaia di letture risparmiate a ogni
 * ricalcolo (il piano gratuito di Firestore ne concede 50.000 al giorno).
 */
export function attendanceSummary(rows) {
  const players = [];
  const absent = {};
  rows.forEach((r) => {
    players.push(r.playerId);
    if (r.status !== 'presente') absent[r.playerId] = r.status;
  });
  return { players, absent, present: players.length - Object.keys(absent).length, total: players.length };
}

/**
 * Il riepilogo salvato sulla seduta, che legge ogni account attivo: chi c'era e
 * chi no, senza il perché. `reserved` dice che «assente» qui non distingue
 * giustificati e infortunati: i motivi stanno in `reasonsRef`.
 */
export const publicSummary = (s) => ({
  players: s.players || [], absent: Object.fromEntries(Object.keys(s.absent || {}).map((id) => [id, 'assente'])),
  present: s.present || 0, total: s.total || 0, reserved: true
});

/** Il riepilogo con i motivi, uno per seduta: in /attendance, che legge solo lo staff (e ognuno le proprie righe). */
export const reasonsRef = (eventId) => doc(db, 'attendance', `motivi_${eventId}`);
// Senza `eventId` né `playerId`: non deve comparire fra le righe di presenza di una seduta o di un giocatore.
export const reasonsDoc = (event, s) => ({
  summaryOf: event.id, summaryDate: toDate(event.date), players: s.players || [], absent: s.absent || {}, present: s.present || 0, total: s.total || 0
});

/** I riepiloghi con i motivi delle sedute dal giorno `since`: { idSeduta: riepilogo }. Solo per lo staff. */
export function useReasons(since, enabled = true) {
  const { data } = useCollection('attendance', useMemo(() => [where('summaryDate', '>=', since)], [since]), enabled);
  return useMemo(() => Object.fromEntries(data.map((d) => [d.summaryOf, d])), [data]);
}
/** Le sedute con i motivi al posto del riepilogo pubblico, per i calcoli dello staff. */
export const withReasons = (sessions, reasons) => sessions.map((s) => (s.attendanceSummary && reasons[s.id] ? { ...s, attendanceSummary: reasons[s.id] } : s));

/** Come useReasons, ma per poche sedute e una volta sola: legge solo quelle con assenti. */
export async function readReasons(sessions, summaries = {}) {
  const out = {};
  await Promise.all(sessions.map(async (s) => {
    const sum = summaries[s.id] || s.attendanceSummary;
    if (!sum) return;
    if (!sum.reserved || !Object.keys(sum.absent || {}).length) { out[s.id] = sum; return; }
    const snap = await getDoc(reasonsRef(s.id));
    if (snap.exists()) out[s.id] = snap.data();
  }));
  return out;
}

/** Le righe di presenza ricostruite dal riepilogo, nella forma di /attendance. */
export const rowsFromSummary = (eventId, s) =>
  (s?.players || []).map((playerId) => ({ eventId, playerId, status: s.absent?.[playerId] || 'presente' }));

/**
 * Sedute già passate registrate prima del riepilogo: lo calcola dalle presenze
 * una volta sola e lo salva sull'evento (le volte dopo non si legge più nulla).
 * Restituisce { [eventId]: riepilogo } per tutte le sedute passate.
 */
export async function ensureAttendanceSummaries(sessions) {
  const now = new Date();
  const out = {};
  const missing = [];
  sessions.forEach((s) => {
    if (s.type && s.type !== 'training') return;
    if (s.attendanceSummary) out[s.id] = s.attendanceSummary;
    else if ((toDate(s.date) || now) < now) missing.push(s.id);
  });
  if (!missing.length) return out;

  const rows = [];
  for (let i = 0; i < missing.length; i += 30) {
    const snap = await getDocs(query(collection(db, 'attendance'), where('eventId', 'in', missing.slice(i, i + 30))));
    snap.docs.forEach((d) => rows.push(d.data()));
  }
  const byEvent = {};
  rows.forEach((r) => { (byEvent[r.eventId] ||= []).push(r); });
  // Anche le sedute senza presenze ricevono un riepilogo vuoto: non si rileggono più.
  missing.forEach((id) => { out[id] = attendanceSummary(byEvent[id] || []); });

  try {
    for (let i = 0; i < missing.length; i += 200) {
      const batch = writeBatch(db);
      missing.slice(i, i + 200).forEach((id) => {
        batch.update(doc(db, 'events', id), { attendanceSummary: publicSummary(out[id]) });
        if (out[id].total) batch.set(reasonsRef(id), reasonsDoc(sessions.find((s) => s.id === id), out[id]));
      });
      await batch.commit();
    }
  } catch (e) {
    console.warn('riepilogo presenze non salvato', e); // si ricalcola la prossima volta
  }
  return out;
}
