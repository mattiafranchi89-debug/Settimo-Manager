import { compBucket, isSuspendedFor } from './discipline';
import { GROUPS, groupOf, fmtLong, fmtTime, capitalize, sortPlayers, toDate } from './format';

/** Stati di una convocazione arrivata ai giocatori: come in firestore.rules (callups). */
export const LIVE_STATUSES = ['pubblicata', 'condivisa', 'parzialmente_confermata', 'completamente_confermata', 'chiusa'];
const touched = (c) => toDate(c.updatedAt || c.createdAt)?.getTime() || 0;

/**
 * La convocazione che vale per una gara. Ne possono esistere più d'una (una
 * "Nuova convocazione" creata invece di modificare la precedente): conta
 * l'ultima modificata, mai una annullata. Senza `drafts` contano solo quelle
 * inviate, come per statistiche e giocatori.
 */
export function callupFor(callups, eventId, { drafts = false } = {}) {
  if (!eventId) return null;
  return (callups || [])
    .filter((c) => c.eventId === eventId
      && (drafts ? c.status !== 'annullata' : LIVE_STATUSES.includes(c.status)))
    .sort((a, b) => touched(b) - touched(a))[0] || null;
}

/**
 * Google Maps search link. The address is more reliable than the pitch name,
 * so it goes first when available.
 */
export function mapsLink(match) {
  const query = match.venueAddress || match.venue || '';
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

/** Split selected players into the four message blocks. */
export function byGroup(players) {
  const out = { portieri: [], difensori: [], centrocampisti: [], attaccanti: [] };
  sortPlayers(players).forEach((p) => out[groupOf(p.position)].push(p));
  return out;
}

/**
 * Squad-balance checks. Every warning is blocking-by-default in the UI:
 * the coach can publish anyway, but only after typing a reason (audit-logged).
 */
export function validateCallup({ selected, maxCallup, competition = '', insights = {}, module = '4-3-1-2' }) {
  // Quanti ne servono dal modulo di riferimento (Impostazioni): «4-3-3» → 4 difensori, 3 attaccanti.
  const lines = String(module || '').split('-').map(Number).filter((n) => n > 0);
  const [needDef, needAtt] = lines.length >= 3 ? [lines[0], lines[lines.length - 1]] : [4, 2];
  const shape = lines.length >= 3 ? module : '4-3-1-2';
  const bucket = compBucket(competition);
  const w = [];
  const g = byGroup(selected);

  if (g.portieri.length === 0) w.push({ level: 'error', code: 'no_gk', msg: 'Nessun portiere convocato.' });
  else if (g.portieri.length === 1) w.push({ level: 'warn', code: 'one_gk', msg: 'Un solo portiere convocato: nessuna alternativa in panchina.' });
  if (g.difensori.length < needDef) w.push({ level: 'warn', code: 'few_def', msg: `Solo ${g.difensori.length} difensori: copertura insufficiente per il ${shape}.` });
  if (g.centrocampisti.length < 4) w.push({ level: 'warn', code: 'few_mid', msg: `Solo ${g.centrocampisti.length} centrocampisti in lista.` });
  if (g.attaccanti.length < needAtt) w.push({ level: 'warn', code: 'few_att', msg: `Solo ${g.attaccanti.length} attaccanti: il ${shape} ne richiede ${needAtt} titolari.` });
  if (selected.length > maxCallup) w.push({ level: 'error', code: 'max', msg: `Superato il limite di ${maxCallup} convocati (${selected.length}).` });
  if (selected.length < 11) w.push({ level: 'error', code: 'min', msg: `Solo ${selected.length} convocati: non bastano per scendere in campo.` });

  selected.forEach((p) => {
    if (p.injury?.active) w.push({ level: 'error', code: 'injured', msg: `${p.fullName} risulta infortunato.` });
    if (isSuspendedFor(p, bucket, insights[p.id])) w.push({ level: 'error', code: 'suspended', msg: `${p.fullName} risulta squalificato${bucket === 'coppa' ? ' in coppa' : bucket === 'campionato' ? ' in campionato' : ''}.` });
  });

  return w;
}

/**
 * L'ultima motivazione dell'allenatore su una convocazione, con gli avvisi che
 * copriva: { reason, warnings } o null. Sta nello storico delle versioni, che
 * legge solo lo staff: nel documento della convocazione la leggevano anche i
 * giocatori. `callup`: le convocazioni salvate prima la tengono ancora lì.
 */
export function lastOverride(versions = [], callup = null) {
  // A pari versione quella con gli avvisi: le voci più vecchie hanno solo il motivo.
  const v = [...versions].sort((a, b) => (b.version || 0) - (a.version || 0) || !!b.warnings - !!a.warnings).find((x) => x.reason);
  if (v) return { reason: v.reason, warnings: v.warnings || [] };
  return callup?.overrideReason ? { reason: callup.overrideReason, warnings: callup.overrideWarnings || [] } : null;
}

/**
 * Avvisi bloccanti ancora da motivare: quelli già motivati dall'allenatore su
 * questa convocazione (vedi lastOverride) non bloccano più chi la invia. Uno
 * nuovo o diverso (altro giocatore, altro problema) sì.
 */
export function openBlocking(blocking = [], override = null) {
  const ok = new Set(override?.reason ? override.warnings || [] : []);
  return blocking.filter((w) => !ok.has(w.msg));
}

export function summarise(selected) {
  const g = byGroup(selected);
  return {
    total: selected.length,
    portieri: g.portieri.length,
    difensori: g.difensori.length,
    centrocampisti: g.centrocampisti.length,
    attaccanti: g.attaccanti.length
  };
}

/**
 * WhatsApp-ready Italian message. Plain text only — WhatsApp strips markdown
 * other than *bold*, so emoji + line breaks carry the structure.
 */
export function buildMessage({ club, match, selected, options = {} }) {
  const { short = false, withPositions = true, withLogistics = true } = options;
  const g = byGroup(selected);
  const L = [];

  L.push('📋 CONVOCAZIONE UFFICIALE');
  L.push('');
  L.push(`⚽ ${club.clubName} vs ${match.opponent || '—'}${match.home === false ? ' (trasferta)' : ''}`);
  if (match.competition) L.push(`🏆 ${match.competition}`);
  L.push(`📅 ${capitalize(fmtLong(match.date))}`);
  L.push(`🕒 Inizio partita: ${fmtTime(match.date)}`);
  if (withLogistics) {
    if (match.venue) {
      L.push(`📍 Campo: ${match.venue}`);
      L.push(`🗺️ ${mapsLink(match)}`);
    }
    if (match.meetingTime) L.push(`⏰ Ritrovo: ${fmtTime(match.meetingTime)}`);
  }
  L.push('');
  L.push('CONVOCATI');

  if (withPositions) {
    GROUPS.forEach(({ key, label, emoji }) => {
      if (!g[key].length) return;
      L.push('');
      L.push(`${emoji} ${label.toUpperCase()}`);
      g[key].forEach((p) => L.push(`- ${p.fullName}`));
    });
  } else {
    L.push('');
    sortPlayers(selected).forEach((p, i) => L.push(`${i + 1}. ${p.fullName}`));
  }

  L.push('');
  L.push(club.closingLine || 'Forza Settimo! 🔴⚪');

  return L.join('\n');
}

/**
 * Ordina per numero di maglia crescente; chi non ha ancora un numero finisce
 * in fondo, in ordine alfabetico, così non sparisce dalla lista senza avvisare.
 */
function byShirtNumber(rows) {
  return [...rows].sort((a, b) => {
    const na = Number(a.number) || Infinity;
    const nb = Number(b.number) || Infinity;
    if (na !== nb) return na - nb;
    return a.name.localeCompare(b.name, 'it');
  });
}

/**
 * Message for whoever fills in the official team sheet. Deliberately does not
 * include identity document numbers: those stay in the app, where access is
 * restricted, rather than travelling through a chat.
 *
 * L'ordine è quello del portale LND, che chiede i tesserati per numero di
 * maglia crescente: si compila leggendo dall'alto in basso, senza cercare.
 */
/**
 * I numeri dei soli giocatori in formazione (titolari e panchina). Chi esce
 * dalla convocazione tiene il suo numero nel documento salvato: senza questo
 * filtro risultava un doppione invisibile e il referto poteva abbinare quel
 * numero a lui invece che a chi ha giocato. `ids` null: nessun filtro.
 */
export function lineupNumbers(numbers = {}, ids = null) {
  if (!ids) return numbers || {};
  const keep = new Set(ids);
  return Object.fromEntries(Object.entries(numbers || {}).filter(([id, n]) => keep.has(id) && n));
}

/** Numeri dati a più giocatori («7» e «07» sono lo stesso numero). */
export function duplicateNumbers(numbers = {}) {
  const by = {};
  Object.values(numbers || {}).forEach((n) => { if (n) (by[String(Number(n))] ||= []).push(n); });
  return new Set(Object.values(by).filter((list) => list.length > 1).flat());
}

export function buildLineupMessage({ club, match, module, slots, byId, bench, captain, vice, numbers = {} }) {
  const row = (p, label) => ({ id: p.id, name: p.fullName, label, number: numbers[p.id] || '' });
  const fascia = (id) => (captain === id ? ' — C' : vice === id ? ' — VC' : '');
  const line = (r) => `${r.number || '–'}. ${r.name}${r.label ? ` (${r.label})` : ''}${fascia(r.id)}`;

  const starters = byShirtNumber(
    (slots || []).map((s) => (byId[s.playerId] ? row(byId[s.playerId], s.label) : null)).filter(Boolean)
  );
  const reserves = byShirtNumber((bench || []).map((p) => row(p, p.position)));
  const all = [...starters, ...reserves];
  const named = (id) => {
    const r = all.find((x) => x.id === id);
    return r ? `${r.number ? `${r.number}. ` : ''}${r.name}` : '';
  };

  const L = [];
  L.push('📝 FORMAZIONE PER LA DISTINTA');
  L.push('');
  L.push(`⚽ ${club.clubName} vs ${match.opponent || '—'}${match.home === false ? ' (trasferta)' : ''}`);
  L.push(`📅 ${capitalize(fmtLong(match.date))} · ${fmtTime(match.date)}`);
  L.push(`🎯 Modulo: ${module}`);
  L.push('');
  L.push('TITOLARI (in ordine di numero)');
  starters.forEach((r) => L.push(line(r)));
  if (reserves.length) {
    L.push('');
    L.push('PANCHINA (in ordine di numero)');
    reserves.forEach((r) => L.push(line(r)));
  }
  L.push('');
  if (named(captain)) L.push(`Capitano: ${named(captain)}`);
  if (named(vice)) L.push(`Vice capitano: ${named(vice)}`);
  if (club.staff?.head_coach) L.push(`Allenatore: ${club.staff.head_coach}`);
  return L.join('\n');
}

/** Avviso di allenamento per il gruppo, stessa forma della convocazione. Se la seduta è annullata, lo dice. */
export function buildTrainingMessage({ club, session }) {
  const L = [session.cancelled ? '❌ ALLENAMENTO ANNULLATO' : '🏃 ALLENAMENTO', ''];
  L.push(`📅 ${capitalize(fmtLong(session.date))}`);
  L.push(`🕒 Ore ${fmtTime(session.date)}`);
  if (session.cancelled) {
    L.push('', club.closingLine || 'Forza Settimo! 🔴⚪');
    return L.join('\n');
  }
  if (session.venue) L.push(`📍 ${session.venue}`);
  if (session.focus) L.push(`🎯 ${session.focus}`);
  if (session.notes) { L.push(''); L.push(session.notes); }
  L.push('');
  L.push(club.closingLine || 'Forza Settimo! 🔴⚪');
  return L.join('\n');
}

export function onlyNames(selected) {
  const g = byGroup(selected);
  return GROUPS.filter(({ key }) => g[key].length)
    .map(({ key, label, emoji }) => `${emoji} ${label.toUpperCase()}\n${g[key].map((p) => `- ${p.fullName}`).join('\n')}`)
    .join('\n\n');
}

/**
 * Link che apre WhatsApp con il testo già scritto. Non passa da wa.me: il suo
 * reindirizzamento rovina le emoji, che arrivano come punti di domanda.
 */
export function whatsappLink(phone, text) {
  const p = String(phone || '').replace(/\D/g, '');
  return `https://api.whatsapp.com/send?${p ? `phone=${p}&` : ''}text=${encodeURIComponent(text)}`;
}

export async function shareMessage(text, title = 'Convocazione') {
  if (navigator.share) {
    try { await navigator.share({ title, text }); return 'shared'; }
    catch (e) { if (e.name === 'AbortError') return 'cancelled'; }
  }
  window.open(whatsappLink('', text), '_blank', 'noopener');
  return 'whatsapp';
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text; document.body.appendChild(ta); ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  }
}

/**
 * Campo, indirizzo e ritrovo della convocazione inviata da riportare sulla
 * partita: i giocatori li leggono in app dalla partita, e devono coincidere
 * con il messaggio arrivato su WhatsApp. Null se sono già uguali.
 */
export function logisticsPatch(event, logistics) {
  if (!event || !logistics) return null;
  const patch = {};
  const venue = (logistics.venue || '').trim();
  const address = (logistics.venueAddress || '').trim();
  if (venue && venue !== (event.venue || '')) patch.venue = venue;
  if (address && address !== (event.venueAddress || '')) patch.venueAddress = address;
  const meeting = logistics.meetingTime ? new Date(logistics.meetingTime) : null;
  const old = toDate(event.meetingTime);
  if (meeting && !Number.isNaN(meeting.getTime()) && (!old || old.getTime() !== meeting.getTime())) patch.meetingTime = meeting;
  return Object.keys(patch).length ? patch : null;
}

/* ---------------- assenze non giustificate prima della convocazione ---------------- */

const DAY_MS = 86400000;

/**
 * La settimana di lavoro che porta alla partita: dall'ultima gara giocata
 * prima di questa (altrimenti dai sette giorni prima) fino a oggi, senza
 * andare oltre l'inizio della partita. Null se non c'è niente da guardare.
 */
export function trainingWindow(match, matches = [], now = new Date()) {
  const at = toDate(match?.date);
  if (!at) return null;
  const prev = matches.map((m) => toDate(m.date)).filter((d) => d && d < at).sort((a, b) => b - a)[0];
  const from = prev || new Date(at.getTime() - 7 * DAY_MS);
  const to = new Date(Math.min(at.getTime(), now.getTime()));
  return to > from ? { from, to } : null;
}

/**
 * Chi è stato segnato «assente» (non giustificato né infortunato) nelle
 * sedute indicate: { idGiocatore: [date] }. Serve solo all'avviso in
 * convocazione: nella percentuale di presenza ogni assenza conta allo stesso modo.
 */
export function unexcusedAbsences(trainings = [], summaries = {}) {
  const out = {};
  trainings.forEach((t) => {
    const s = summaries[t.id] || t.attendanceSummary;
    if (s?.reserved) return; // senza i motivi non si sa chi era giustificato
    Object.entries(s?.absent || {}).forEach(([pid, status]) => {
      if (status === 'assente') (out[pid] ||= []).push(toDate(t.date));
    });
  });
  Object.values(out).forEach((list) => list.sort((a, b) => a - b));
  return out;
}
