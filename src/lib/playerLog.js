// Il dettaglio della stagione di un giocatore, partita per partita e seduta per
// seduta. Funzioni pure, senza Firestore: contano come il ricalcolo delle
// statistiche (stats.js), così i totali del dettaglio tornano con i numeri
// salvati sulla scheda del giocatore.

import { compBucket } from './discipline';
import { sheetTotals } from './matchTotals';
import { ourResult } from './gameStates';
import { callupFor } from './callup';
import { toDate } from './format';

const ms = (v) => toDate(v)?.getTime() || 0;
const endOfDay = (now) => { const d = new Date(now); d.setHours(23, 59, 59, 999); return d.getTime(); };

/**
 * Quando è entrato e quando è uscito, con le stesse regole del minutaggio
 * (computeMatchTotals): un evento senza minuto vale come fine gara; si esce
 * con il cambio, l'espulsione o la seconda ammonizione.
 */
export function playerSpan(sheet, pid) {
  const duration = Number(sheet?.duration) || 90;
  const at = (e) => (e.minute == null || e.minute === '' ? duration : Number(e.minute));
  let inAt = (sheet?.starters || []).includes(pid) ? 0 : null;
  let outAt = null, outReason = null, yellows = 0;
  [...(sheet?.events || [])].sort((a, b) => at(a) - at(b)).forEach((e) => {
    if (e.type === 'sostituzione' && e.playerInId === pid && inAt == null) inAt = at(e);
    if (e.playerId !== pid || outAt != null) return;
    if (e.type === 'gialla' && ++yellows >= 2) { outAt = at(e); outReason = 'doppia ammonizione'; }
    if (e.type === 'rossa') { outAt = at(e); outReason = 'espulsione'; }
    if (e.type === 'sostituzione') { outAt = at(e); outReason = 'cambio'; }
  });
  if (inAt == null) return null;
  return { inAt: Math.min(duration, inAt), outAt: outAt == null ? duration : Math.min(duration, outAt), outReason, duration };
}

/** Le gare di stagione con il ruolo del giocatore, dalla più recente. */
export function matchLog({ pid, events = [], sheets = [], callups = [], season = null, now = new Date() }) {
  const seasonOf = Object.fromEntries(events.map((e) => [e.id, e.seasonId]));
  const inSeason = (docSeason, eventId) => !season || (docSeason || seasonOf[eventId] || season) === season;
  const byEvent = Object.fromEntries(events.filter((e) => e.type === 'match').map((e) => [e.id, e]));
  const sheetOf = new Map();
  sheets.forEach((m) => { const id = m.eventId || m.id; if (inSeason(m.seasonId, id)) sheetOf.set(id, m); });

  const rows = [];
  const seen = new Set();
  const push = (eventId, ev, sheet) => {
    if (seen.has(eventId)) return;
    seen.add(eventId);
    const competition = ev?.competition || sheet?.competition || '';
    const bucket = compBucket(competition);
    const base = {
      eventId, date: toDate(ev?.date || sheet?.date), opponent: ev?.opponent || sheet?.opponent || '—',
      home: ev?.home !== false, competition, bucket, official: bucket !== 'amichevole',
      result: ourResult(ev), minutes: 0, goals: 0, assists: 0, yellow: 0, red: 0, span: null
    };
    const cu = callupFor(callups, eventId);
    const called = (cu?.players || []).includes(pid);
    if (!sheet?.closed || !(sheet.totals || sheet.events)) {
      rows.push({ ...base, status: 'attesa', called, hasCallup: !!cu, closed: false });
      return;
    }
    const t = sheetTotals(sheet)[pid];
    const status = t?.started ? 'titolare' : t?.played ? 'subentrato' : t ? 'panchina' : 'fuori';
    rows.push({
      ...base, status, called, hasCallup: !!cu, closed: true,
      minutes: t?.minutes || 0, goals: t?.goals || 0, assists: t?.assists || 0, yellow: t?.yellow || 0, red: t?.red || 0,
      span: t?.played ? playerSpan(sheet, pid) : null, duration: Number(sheet.duration) || 90
    });
  };
  // Prima le schede (contano per le statistiche), poi le gare già giocate ancora senza scheda chiusa.
  sheetOf.forEach((sheet, id) => push(id, byEvent[id], sheet));
  const cutoff = now.getTime();
  Object.values(byEvent).forEach((ev) => {
    if (ev.cancelled || !inSeason(ev.seasonId, ev.id) || ms(ev.date) > cutoff) return;
    push(ev.id, ev, null);
  });
  return rows.sort((a, b) => (b.date?.getTime() || 0) - (a.date?.getTime() || 0));
}

/** Totali di una lista di gare (le sole chiuse contano). */
export function matchSummary(rows) {
  const closed = rows.filter((r) => r.closed);
  const count = (s) => closed.filter((r) => r.status === s).length;
  const sum = (k) => closed.reduce((a, r) => a + (r[k] || 0), 0);
  const appearances = count('titolare') + count('subentrato');
  const minutes = sum('minutes');
  const available = closed.reduce((a, r) => a + (r.duration || 90), 0);
  return {
    matches: closed.length, pending: rows.length - closed.length,
    appearances, starts: count('titolare'), subs: count('subentrato'), bench: count('panchina'), out: count('fuori'),
    minutes, goals: sum('goals'), assists: sum('assists'), yellow: sum('yellow'), red: sum('red'),
    available, minutesPct: available ? Math.round((minutes / available) * 100) : null,
    perApp: appearances ? Math.round(minutes / appearances) : null
  };
}

/* ------------------------------- allenamenti ------------------------------- */

export const TRAINING_STATUS = {
  presente: { label: 'Presente', short: 'P', tone: 'green' },
  giustificato: { label: 'Giustificato', short: 'G', tone: 'blue' },
  infortunato: { label: 'Infortunato', short: 'I', tone: 'purple' },
  assente: { label: 'Assente', short: 'A', tone: 'red' }
};

/**
 * Le sedute di stagione già arrivate (non annullate) in cui il giocatore era in
 * elenco, con il suo stato, dalla più recente. Lo stato viene dal riepilogo salvato sulla
 * seduta; il motivo di un'assenza (e le sedute senza riepilogo) dalle proprie righe di /attendance.
 */
export function trainingLog({ pid, events = [], rows = [], season = null, now = new Date() }) {
  const limit = endOfDay(now);
  const fromRows = {};
  rows.forEach((r) => { if (r.playerId === pid) fromRows[r.eventId] = r.status; });
  return events
    .filter((e) => e.type === 'training' && !e.cancelled && (!season || !e.seasonId || e.seasonId === season) && ms(e.date) && ms(e.date) <= limit)
    .map((e) => {
      const s = e.attendanceSummary;
      // Con il riepilogo senza motivi (`reserved`) il perché dell'assenza viene dalla propria riga.
      const away = s?.absent?.[pid];
      const status = s ? ((s.players || []).includes(pid) ? (away ? (s.reserved && fromRows[e.id]) || away : 'presente') : null) : fromRows[e.id] || null;
      return status ? { eventId: e.id, date: toDate(e.date), status, focus: e.focus || '' } : null;
    })
    .filter(Boolean)
    .sort((a, b) => b.date - a.date);
}

const MONTHS = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre'];
const monthKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

/** Presenze, assenze per motivo, mesi e strisce di una lista di sedute (dalla più recente). */
export function trainingSummary(log) {
  const by = { presente: 0, giustificato: 0, infortunato: 0, assente: 0 };
  log.forEach((r) => { by[r.status in by ? r.status : 'assente'] += 1; });
  const total = log.length;
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);

  const months = new Map();
  [...log].reverse().forEach((r) => {
    const k = monthKey(r.date);
    if (!months.has(k)) months.set(k, { key: k, label: MONTHS[r.date.getMonth()], year: r.date.getFullYear(), present: 0, total: 0 });
    const m = months.get(k);
    m.total += 1;
    if (r.status === 'presente') m.present += 1;
  });

  let current = 0;
  for (const r of log) { if (r.status !== 'presente') break; current += 1; }
  let best = 0, run = 0;
  [...log].reverse().forEach((r) => { run = r.status === 'presente' ? run + 1 : 0; best = Math.max(best, run); });

  const last = log.slice(0, 10);
  const fit = total - by.infortunato;
  return {
    total, present: by.presente, by, pct: pct(by.presente, total),
    // Senza le sedute saltate per infortunio: quanto c'è quando può esserci.
    fitPct: by.infortunato ? pct(by.presente, fit) : null,
    months: [...months.values()].map((m) => ({ ...m, pct: pct(m.present, m.total) })),
    streak: current, bestStreak: best,
    last: { present: last.filter((r) => r.status === 'presente').length, total: last.length }
  };
}
