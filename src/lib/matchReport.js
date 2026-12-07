// La scheda gara in PDF, da mandare (WhatsApp, mail) o stampare: risultato,
// formazione con minuti, cambi e cartellini, cronologia con il punteggio,
// migliore in campo e, se si vuole, la nota post-gara. Prima i dati
// (matchReportModel, funzione pura), poi la pagina (renderMatchReport).

import { PdfDoc, A4, wrapText, fitText } from './pdf';
import { MODULES } from './modules';
import { causeLabel } from './goalCauses';
import { STAFF_ROLES } from './staffDiscipline';
import { titleName } from './statsShare';
import { fmtLong, fmtTime, fmtDate, toDate, capitalize, sortPlayers } from './format';

const at = (e, duration) => (e.minute == null || e.minute === '' ? duration + 1 : Number(e.minute));
const min = (e) => (e.minute == null || e.minute === '' ? '' : `${e.minute}'`);
/** «al 66'», «all'8'», «all'80'»: davanti a vocale l'articolo si apostrofa. */
export const alMinuto = (m) => (m == null || m === '' ? 'nel finale' : `${/^(8|11|8\d)$/.test(String(m)) ? "all'" : 'al '}${m}'`);

/**
 * I dati della scheda. `starters`, `bench`, `events`, `duration` e `totals`
 * sono quelli della pagina (computeMatchTotals); `byId` i giocatori;
 * `benchKnown` dice se la panchina viene da formazione o convocazione (se no,
 * chi non è entrato non si elenca: sarebbe tutta la rosa).
 */
export function matchReportModel({
  club = {}, match = {}, lineup = null, starters = [], bench = [], benchKnown = true, events = [], duration = 90,
  totals = {}, byId = {}, mvp = null, note = '', includeNote = false, includeCauses = true
}) {
  const name = (pid) => titleName(byId[pid]?.fullName || '') || '—';
  const numberOf = (pid) => lineup?.numbers?.[pid] || byId[pid]?.shirtNumber || '';
  const us = club.clubName || 'Settimo Milanese';
  const home = match.home !== false;
  const teams = { home: home ? us : match.opponent || 'Avversario', away: home ? match.opponent || 'Avversario' : us };

  // Il risultato ufficiale; se manca, quello degli eventi registrati.
  const goalsUs = events.filter((e) => e.type === 'gol').length;
  const goalsThem = events.filter((e) => e.type === 'gol_subito').length;
  const official = match.scoreHome != null && match.scoreAway != null && match.scoreHome !== '' && match.scoreAway !== '';
  const score = official
    ? { home: Number(match.scoreHome), away: Number(match.scoreAway), fromEvents: false }
    : events.length ? { home: home ? goalsUs : goalsThem, away: home ? goalsThem : goalsUs, fromEvents: true } : null;
  const ours = score ? (home ? score.home - score.away : score.away - score.home) : null;
  const outcome = ours == null ? null : ours > 0 ? 'Vittoria' : ours === 0 ? 'Pareggio' : 'Sconfitta';

  const d = toDate(match.date);
  const meta = [
    d && `${capitalize(fmtLong(d))} · ore ${fmtTime(d)}`,
    [match.competition, match.round ? `${match.round}ª giornata` : null].filter(Boolean).join(' · '),
    (match.venue || (home && club.homeStadium)) && `Campo: ${match.venue || club.homeStadium}`
  ].filter(Boolean);

  // Ordine dei titolari: quello del modulo (portiere, difesa, centrocampo, attacco).
  const slots = MODULES[lineup?.module] || [];
  const roleOf = {};
  const order = [];
  slots.forEach((s) => { const pid = lineup?.slots?.[s.id]; if (pid) { roleOf[pid] = s.label; order.push(pid); } });
  const sortedStarters = [
    ...order.filter((pid) => starters.includes(pid)),
    ...sortPlayers(starters.filter((pid) => !order.includes(pid)).map((pid) => byId[pid] || { id: pid })).map((p) => p.id)
  ];

  // Entrate e uscite: chi esce, chi entra, quando e perché.
  const sorted = [...events].sort((a, b) => at(a, duration) - at(b, duration));
  const outInfo = {}, inInfo = {}, yellows = {};
  sorted.forEach((e) => {
    if (e.type === 'sostituzione') {
      if (e.playerId && !outInfo[e.playerId]) outInfo[e.playerId] = `uscito ${alMinuto(e.minute)}${e.playerInId ? ` (entra ${name(e.playerInId)})` : ''}`;
      if (e.playerInId && !inInfo[e.playerInId]) inInfo[e.playerInId] = `entrato ${alMinuto(e.minute)}${e.playerId ? ` per ${name(e.playerId)}` : ''}`;
    }
    if (e.type === 'gialla' && e.playerId) {
      yellows[e.playerId] = (yellows[e.playerId] || 0) + 1;
      if (yellows[e.playerId] === 2 && !outInfo[e.playerId]) outInfo[e.playerId] = `espulso ${alMinuto(e.minute)} (doppia ammonizione)`;
    }
    if (e.type === 'rossa' && e.playerId && !outInfo[e.playerId]) outInfo[e.playerId] = `espulso ${alMinuto(e.minute)}`;
  });

  const row = (pid, extra = {}) => {
    const t = totals[pid] || {};
    return {
      id: pid, number: numberOf(pid), name: name(pid), role: roleOf[pid] || byId[pid]?.position || '',
      minutes: t.minutes || 0, goals: t.goals || 0, assists: t.assists || 0, yellow: t.yellow || 0, red: t.red || 0,
      captain: lineup?.captain === pid, vice: lineup?.vice === pid, ...extra
    };
  };
  const startersRows = sortedStarters.map((pid) => row(pid, { note: outInfo[pid] || '' }));
  const subs = bench.filter((pid) => totals[pid]?.played)
    .sort((a, b) => (totals[b]?.minutes || 0) - (totals[a]?.minutes || 0))
    .map((pid) => row(pid, { note: [inInfo[pid], outInfo[pid]].filter(Boolean).join(', ') }));
  const unused = benchKnown ? sortPlayers(bench.filter((pid) => !totals[pid]?.played).map((pid) => byId[pid]).filter(Boolean)).map((p) => ({ number: numberOf(p.id), name: name(p.id) })) : [];

  // Cronologia, con il punteggio dopo ogni gol (casa-ospiti).
  let gh = 0, ga = 0;
  const assistsAt = {};
  sorted.filter((e) => e.type === 'assist').forEach((e) => { (assistsAt[e.minute] ||= []).push(e); });
  const usedAssist = new Set();
  const timeline = [];
  const seen = {};
  sorted.forEach((e) => {
    const item = { minute: min(e), text: '', kind: e.type, score: '' };
    if (e.type === 'gol' || e.type === 'gol_subito') {
      const mine = e.type === 'gol';
      if (mine === home) gh++; else ga++;
      item.score = `${gh}-${ga}`;
    }
    if (e.type === 'gol') {
      const a = (assistsAt[e.minute] || []).find((x) => !usedAssist.has(x) && x.playerId !== e.playerId);
      if (a) usedAssist.add(a);
      item.text = e.og ? 'Gol (autogol avversario)' : `Gol di ${name(e.playerId)}${a ? `, assist di ${name(a.playerId)}` : ''}`;
      if (includeCauses && e.cause && !e.og) item.detail = causeLabel(e.cause, true);
    } else if (e.type === 'gol_subito') {
      item.text = `Gol di ${match.opponent || 'avversario'}`;
      if (includeCauses && e.cause) item.detail = causeLabel(e.cause);
    } else if (e.type === 'assist') {
      return; // si aggiunge dopo, se non è accanto a un gol
    } else if (e.type === 'gialla') {
      seen[e.playerId] = (seen[e.playerId] || 0) + 1;
      item.text = seen[e.playerId] >= 2 ? `Seconda ammonizione a ${name(e.playerId)}, espulso` : `Ammonizione a ${name(e.playerId)}`;
    } else if (e.type === 'rossa') {
      item.text = `Espulsione di ${name(e.playerId)}`;
    } else if (e.type === 'sostituzione') {
      item.text = `Cambio: esce ${name(e.playerId)}${e.playerInId ? `, entra ${name(e.playerInId)}` : ''}`;
    } else if (e.type === 'staff') {
      item.text = `${e.card === 'rossa' ? 'Espulsione' : 'Ammonizione'} allo staff: ${e.staffName || '—'}${e.staffRole ? ` (${(STAFF_ROLES[e.staffRole] || e.staffRole).toLowerCase()})` : ''}`;
    } else return;
    timeline.push(item);
  });
  // Assist senza un gol allo stesso minuto: in cronologia da soli.
  sorted.filter((e) => e.type === 'assist' && !usedAssist.has(e)).forEach((e) => {
    timeline.push({ minute: min(e), text: `Assist di ${name(e.playerId)}`, kind: 'assist', score: '' });
  });
  timeline.sort((a, b) => (parseInt(a.minute, 10) || duration + 1) - (parseInt(b.minute, 10) || duration + 1));

  const count = (t) => events.filter((e) => e.type === t).length;
  // Espulsi: rosso diretto o seconda ammonizione (una volta sola a giocatore).
  const sentOff = new Set([...events.filter((e) => e.type === 'rossa' && e.playerId).map((e) => e.playerId), ...Object.keys(yellows).filter((pid) => yellows[pid] >= 2)]);
  return {
    club: us, team: club.teamName || '', season: club.season || '',
    teams, score, outcome, meta, module: lineup?.module || '',
    starters: startersRows, subs, unused, timeline,
    summary: { goals: goalsUs, conceded: goalsThem, yellow: count('gialla'), red: sentOff.size, subs: count('sostituzione'), duration },
    mvp: mvp?.playerId ? { name: name(mvp.playerId), votes: mvp.votes || null } : null,
    note: includeNote && note?.trim() ? note.trim() : '',
    date: d
  };
}

/** Nome del file: «scheda-gara-2026-12-07-settimo-milanese-pro-novate.pdf». */
export function reportFileName(model) {
  const d = model.date;
  const day = d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : 'gara';
  const slug = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `scheda-gara-${day}-${slug(model.teams.home)}-${slug(model.teams.away)}.pdf`;
}

/* ----------------------------------- pagina ----------------------------------- */

const RED = '#d40000', INK = '#1f2937', SOFT = '#4b5563', MUTED = '#6b7280', LINE = '#d1d5db', BAND = '#f3f4f6';
const M = 40; // margine
const W = A4.width - 2 * M;

/**
 * Il PDF della scheda. `logo`: { bytes, width, height } di un JPEG (facoltativo).
 * Restituisce i byte del file.
 */
export function renderMatchReport(model, { logo = null, now = new Date() } = {}) {
  const doc = new PdfDoc({ title: `Scheda gara · ${model.teams.home} - ${model.teams.away}`, author: model.club });
  let y = 0;
  const pages = [];
  const footer = () => {
    doc.line(M, A4.height - 34, A4.width - M, A4.height - 34, { color: LINE });
    doc.text(fitText(`${model.club}${model.team ? ` · ${model.team}` : ''}${model.season ? ` · stagione ${model.season}` : ''} · scheda del ${fmtDate(now)}`, W - 80, 7.5), M, A4.height - 22, { size: 7.5, color: MUTED });
  };
  const newPage = (first = false) => {
    if (doc.page) footer();
    pages.push(doc.addPage());
    if (first) { y = M; return; }
    doc.text(fitText(`Scheda gara · ${model.teams.home} ${model.score ? `${model.score.home}-${model.score.away}` : '-'} ${model.teams.away}`, W, 9, true), M, M + 4, { size: 9, bold: true, color: SOFT });
    doc.line(M, M + 12, A4.width - M, M + 12, { color: LINE });
    y = M + 30;
  };
  const ensure = (h) => { if (y + h > A4.height - 50) newPage(); };
  const section = (title, right = '') => {
    ensure(40);
    y += 8;
    doc.text(title.toUpperCase(), M, y, { size: 9, bold: true, color: RED });
    if (right) doc.text(right, A4.width - M, y, { size: 8.5, color: MUTED, align: 'right' });
    doc.line(M, y + 5, A4.width - M, y + 5, { color: RED, width: 0.8 });
    y += 18;
  };

  newPage(true);

  // Intestazione: fascia rossa, logo, squadra, stagione.
  doc.rect(0, 0, A4.width, 74, { fill: RED });
  let tx = M;
  if (logo) {
    const h = 46, w = Math.min(72, (logo.width / logo.height) * h);
    doc.rect(M - 4, 10, w + 8, h + 8, { fill: '#ffffff' });
    doc.image(logo, M, 14, w, h);
    tx = M + w + 18;
  }
  doc.text('SCHEDA GARA', tx, 30, { size: 9, bold: true, color: '#ffd6d6' });
  doc.text(fitText(model.club, A4.width - M - tx, 18, true), tx, 50, { size: 18, bold: true, color: '#ffffff' });
  const sub = [model.team, model.season && `stagione ${model.season}`].filter(Boolean).join(' · ');
  if (sub) doc.text(sub, tx, 64, { size: 9, color: '#ffe4e4' });
  y = 74 + 32;

  // Risultato: casa e ospiti ai lati, punteggio al centro.
  const mid = A4.width / 2;
  const nameSize = 15;
  doc.text(fitText(model.teams.home, W / 2 - 50, nameSize, true), mid - 46, y + 6, { size: nameSize, bold: true, align: 'right' });
  doc.text(fitText(model.teams.away, W / 2 - 50, nameSize, true), mid + 46, y + 6, { size: nameSize, bold: true });
  doc.rect(mid - 38, y - 18, 76, 34, { fill: INK });
  doc.text(model.score ? `${model.score.home} - ${model.score.away}` : '-', mid, y + 6, { size: 20, bold: true, color: '#ffffff', align: 'center' });
  y += 30;
  if (model.outcome) {
    const label = `${model.outcome}${model.score?.fromEvents ? ' (dagli eventi registrati)' : ''}`;
    doc.text(label, mid, y, { size: 9.5, bold: true, color: model.outcome === 'Vittoria' ? '#15803d' : model.outcome === 'Sconfitta' ? RED : SOFT, align: 'center' });
    y += 14;
  }
  model.meta.forEach((m) => { doc.text(fitText(m, W, 9), mid, y, { size: 9, color: SOFT, align: 'center' }); y += 12; });
  if (model.mvp) {
    doc.text(fitText(`Migliore in campo: ${model.mvp.name}${model.mvp.votes ? ` (${model.mvp.votes} ${model.mvp.votes === 1 ? 'voto' : 'voti'} della squadra)` : ''}`, W, 9.5, true), mid, y + 2, { size: 9.5, bold: true, color: INK, align: 'center' });
    y += 14;
  }
  y += 2;

  // Numeri della gara.
  const s = model.summary;
  const facts = [['Gol fatti', s.goals], ['Gol subiti', s.conceded], ['Ammonizioni', s.yellow], ['Espulsioni', s.red], ['Cambi', s.subs], ['Durata', `${s.duration}'`]];
  const fw = W / facts.length;
  doc.rect(M, y, W, 36, { fill: BAND });
  facts.forEach(([label, v], i) => {
    doc.text(String(v), M + fw * i + fw / 2, y + 17, { size: 13, bold: true, align: 'center' });
    doc.text(label, M + fw * i + fw / 2, y + 29, { size: 7.5, color: MUTED, align: 'center' });
  });
  y += 46;

  // Formazione: tabella dei titolari e dei subentrati.
  const cols = [
    { key: 'number', label: 'N°', w: 24, align: 'right' },
    { key: 'name', label: 'Giocatore', w: 150 },
    { key: 'role', label: 'Ruolo', w: 38 },
    { key: 'minutes', label: 'Min', w: 30, align: 'right' },
    { key: 'goals', label: 'Gol', w: 26, align: 'right' },
    { key: 'assists', label: 'Ass', w: 26, align: 'right' },
    { key: 'cards', label: 'Cart.', w: 34, align: 'right' },
    { key: 'note', label: 'Note', w: W - (24 + 150 + 38 + 30 + 26 + 26 + 34) - 6 }
  ];
  const colX = []; cols.reduce((x, c) => { colX.push(x); return x + c.w + (c === cols[0] ? 6 : 0); }, M);
  const head = () => {
    ensure(20);
    doc.rect(M, y - 10, W, 15, { fill: BAND });
    cols.forEach((c, i) => doc.text(c.label, c.align === 'right' ? colX[i] + c.w - 4 : colX[i] + 4, y, { size: 7.5, bold: true, color: MUTED, align: c.align || 'left' }));
    y += 14;
  };
  const playerRow = (r) => {
    const noteLines = r.note ? wrapText(r.note, cols[7].w - 8, 8) : [''];
    const h = Math.max(14, 10.5 * noteLines.length + 3.5);
    if (y + h > A4.height - 50) { newPage(); head(); }
    const cards = [r.yellow ? `${r.yellow} A` : '', r.red ? `${r.red} E` : ''].filter(Boolean).join(' ');
    const values = {
      number: String(r.number || ''), name: `${r.name}${r.captain ? ' (C)' : r.vice ? ' (VC)' : ''}`, role: r.role,
      minutes: `${r.minutes}'`, goals: r.goals ? String(r.goals) : '', assists: r.assists ? String(r.assists) : '', cards
    };
    cols.slice(0, 7).forEach((c, i) => {
      const v = c.key === 'name' ? fitText(values.name, c.w - 8, 9, true) : values[c.key];
      doc.text(v, c.align === 'right' ? colX[i] + c.w - 4 : colX[i] + 4, y, { size: 9, bold: c.key === 'name', color: c.key === 'name' ? INK : SOFT, align: c.align || 'left' });
    });
    noteLines.forEach((l, k) => doc.text(l, colX[7] + 4, y + k * 10.5, { size: 8, color: SOFT }));
    doc.line(M, y + h - 10, A4.width - M, y + h - 10, { color: '#e5e7eb' });
    y += h;
  };

  if (model.starters.length) {
    section('Formazione', model.module ? `modulo ${model.module}` : '');
    head();
    model.starters.forEach(playerRow);
    if (model.subs.length) {
      ensure(30);
      y += 4;
      doc.text('Subentrati', M + 4, y, { size: 8.5, bold: true, color: SOFT });
      y += 12;
      model.subs.forEach(playerRow);
    }
    if (model.unused.length) {
      const txt = `In panchina, non entrati: ${model.unused.map((p) => `${p.number ? `${p.number} ` : ''}${p.name}`).join(', ')}`;
      const lines = wrapText(txt, W - 8, 8.5);
      ensure(lines.length * 11 + 8);
      y += 4;
      lines.forEach((l) => { doc.text(l, M + 4, y, { size: 8.5, color: SOFT }); y += 11; });
    }
    ensure(14);
    y += 2;
    doc.text('Minuti calcolati da titolari, cambi ed espulsioni registrati. (C) capitano, (VC) vice. A ammonizione, E espulsione.', M + 4, y, { size: 7.5, color: MUTED });
    y += 14;
  }

  // Cronologia.
  if (model.timeline.length) {
    section('Cronologia');
    model.timeline.forEach((t) => {
      const lines = wrapText(t.text, W - 100, 9.5, t.kind === 'gol' || t.kind === 'gol_subito');
      const h = 12.5 * lines.length + (t.detail ? 10 : 0) + 2.5;
      ensure(h);
      doc.text(t.minute || '-', M + 26, y, { size: 9.5, bold: true, align: 'right', color: INK });
      const goal = t.kind === 'gol' || t.kind === 'gol_subito';
      if (goal) {
        doc.rect(M + 34, y - 9, 34, 12, { fill: t.kind === 'gol' ? '#15803d' : RED });
        doc.text(t.score, M + 51, y, { size: 8.5, bold: true, color: '#ffffff', align: 'center' });
      }
      lines.forEach((l, k) => doc.text(l, M + 78, y + k * 12.5, { size: 9.5, bold: goal, color: goal ? INK : SOFT }));
      if (t.detail) doc.text(t.detail, M + 78, y + lines.length * 12.5 - 2.5, { size: 8, color: MUTED });
      y += h;
    });
  }

  if (model.note) {
    section('Nota post-gara');
    wrapText(model.note, W - 8, 9.5).forEach((l) => { ensure(13); doc.text(l, M + 4, y, { size: 9.5, color: INK }); y += 13; });
  }

  footer();
  // Numeri di pagina, ora che si sa quante sono.
  pages.forEach((p, i) => {
    doc.page = p;
    doc.text(`pagina ${i + 1} di ${pages.length}`, A4.width - M, A4.height - 22, { size: 7.5, color: MUTED, align: 'right' });
  });
  return doc.toBytes();
}

/**
 * Il logo come JPEG per il PDF (nel browser): quello della società, poi quello
 * dell'app. Sfondo bianco (il JPEG non ha trasparenza). null se non si carica.
 */
export async function logoForPdf(list = []) {
  for (const src of list.filter(Boolean)) {
    const img = await new Promise((resolve) => {
      const im = new Image();
      try { if (new URL(src, location.href).origin !== location.origin) im.crossOrigin = 'anonymous'; } catch { /* relativo */ }
      im.onload = () => resolve(im);
      im.onerror = () => resolve(null);
      im.src = src;
    });
    if (!img) continue;
    try {
      const scale = Math.min(1, 300 / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(1, Math.round(img.naturalWidth * scale)), h = Math.max(1, Math.round(img.naturalHeight * scale));
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      const blob = await new Promise((r) => { c.toBlob(r, 'image/jpeg', 0.92); });
      if (!blob) continue;
      return { bytes: new Uint8Array(await blob.arrayBuffer()), width: w, height: h };
    } catch { /* canvas «sporco» (CORS): si prova il prossimo */ }
  }
  return null;
}

