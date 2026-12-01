// Le statistiche dei giocatori da mandare alla squadra: un'immagine (per il
// gruppo WhatsApp) e lo stesso in testo. Solo i numeri della tabella
// Statistiche: presenze, minuti, gol, cartellini, allenamenti; niente dati
// sanitari né contatti. L'immagine si disegna su un canvas, senza librerie.

const it = (n) => Number(n || 0).toLocaleString('it-IT');

/** «DI BENEDETTO ANDREA» → «Di Benedetto Andrea», «D'ANNA» → «D'Anna». */
export const titleName = (s = '') => String(s).toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()).trim();

/** Le colonne che si possono mandare, nell'ordine della pagina. */
export const SHARE_COLUMNS = [
  { key: 'appearances', label: 'Pres.', word: 'pres.', value: (r) => it(r.appearances), extra: (r) => r.friendly?.appearances },
  { key: 'minutes', label: 'Min.', word: '′', value: (r) => it(r.minutes) },
  { key: 'goals', label: 'Gol', word: 'gol', value: (r) => it(r.goals), extra: (r) => r.friendly?.goals },
  { key: 'ammTot', label: 'Amm.', card: '#F5C518', word: '🟨', value: (r) => `${r.cd.campionato.y}·${r.cd.coppa.y}` },
  { key: 'espTot', label: 'Esp.', card: '#D40000', word: '🟥', value: (r) => `${r.cd.campionato.r}·${r.cd.coppa.r}` },
  { key: 'att', label: 'Allen.', word: 'allen.', value: (r) => `${r.att} · ${r.attPct}%` }
];
const SORT_LABEL = { fullName: 'nome', appearances: 'presenze', minutes: 'minuti', goals: 'gol', ammTot: 'ammonizioni', espTot: 'espulsioni', att: 'allenamenti' };
export const sortLabel = (key) => SORT_LABEL[key] || key;

/**
 * Posizione in classifica con i pari merito (1, 2, 2, 4) sulla colonna
 * dell'ordinamento; per nome nessuna posizione.
 */
export function ranks(rows = [], sortKey) {
  if (!sortKey || sortKey === 'fullName') return rows.map(() => null);
  let last, rank = 0;
  return rows.map((r, i) => {
    const v = r[sortKey] || 0;
    if (i === 0 || v !== last) { rank = i + 1; last = v; }
    return rank;
  });
}

const dateIt = (d) => new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Rome' }).format(d);

/** Lo stesso contenuto in testo, per WhatsApp (*grassetto*). */
export function statsText({ rows = [], cols = SHARE_COLUMNS, totals, teamName = '', season = '', matches = 0, sortKey, now = new Date() }) {
  const rk = ranks(rows, sortKey);
  const line = (r, i) => {
    const parts = cols.map((c) => {
      const v = c.value(r);
      const x = c.extra?.(r) ? ` (+${c.extra(r)} amich.)` : '';
      if (c.key === 'minutes') return `${v}′`;
      if (c.card) return `${c.word} ${v}`;
      return `${v} ${c.word}${x}`;
    });
    return `${rk[i] ? `${rk[i]}. ` : '• '}${titleName(r.fullName)}${parts.length ? ` — ${parts.join(' · ')}` : ''}`;
  };
  const tot = totals ? [
    cols.some((c) => c.key === 'goals') && `${it(totals.goals)} gol`,
    cols.some((c) => c.key === 'minutes') && `${it(totals.minutes)}′`,
    cols.some((c) => c.key === 'ammTot') && `🟨 ${totals.yellow}·${totals.yellowCup}`,
    cols.some((c) => c.key === 'espTot') && `🟥 ${totals.red}·${totals.redCup}`
  ].filter(Boolean) : [];
  return [
    `📊 *Statistiche giocatori* — ${teamName}${season ? `, stagione ${season}` : ''}`,
    `${matches} gare ufficiali · al ${dateIt(now)} · in ordine di ${sortLabel(sortKey)}`,
    '',
    ...rows.map(line),
    ...(tot.length ? ['', `*Squadra:* ${tot.join(' · ')}`] : []),
    '',
    '_Campionato e coppa dalle schede gara (cartellini: campionato·coppa); le amichevoli sono a parte._'
  ].join('\n');
}

/**
 * Un'immagine da disegnare sul canvas. Da un altro sito (il logo caricato in
 * Firebase Storage) si chiede con CORS: senza, il canvas resterebbe «sporco» e
 * l'immagine non si potrebbe esportare; se il server non lo consente, null.
 */
const loadImage = (src) => new Promise((resolve) => {
  const img = new Image();
  try { if (new URL(src, location.href).origin !== location.origin) img.crossOrigin = 'anonymous'; } catch { /* indirizzo relativo */ }
  img.onload = () => resolve(img);
  img.onerror = () => resolve(null);
  img.src = src;
});

/** Il primo logo che si riesce a usare: quello della società, poi quello dell'app. */
async function firstImage(list) {
  for (const src of list.filter(Boolean)) {
    const img = await loadImage(src);
    if (img) return img;
  }
  return null;
}

/**
 * L'immagine PNG: intestazione con logo e stagione, i totali di squadra e la
 * tabella nell'ordine scelto. `rows` già ordinate; `logo`: uno o più indirizzi,
 * si usa il primo che si carica. Restituisce un Blob.
 */
export async function drawStatsImage({ rows = [], cols = SHARE_COLUMNS, totals, teamName = '', season = '', matches = 0, sortKey, now = new Date(), logo = ['/logo.png'] }) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext && canvas.getContext('2d');
  if (!ctx) throw new Error('Questo browser non disegna immagini: usa «Copia testo».');
  try { await Promise.all(['700 30px "Barlow Condensed"', '600 15px Inter', '400 13px Inter'].map((f) => document.fonts?.load(f))); } catch { /* si usa il carattere di sistema */ }
  const sans = 'Inter, -apple-system, "Segoe UI", Roboto, sans-serif';
  const display = '"Barlow Condensed", "Arial Narrow", Inter, sans-serif';
  const RED = '#D40000', INK = '#1F2937', MUTED = '#6B7280', LINE = '#E5E7EB';

  const S = 2, W = 760, M = 28, ROW = 38;
  const rk = ranks(rows, sortKey);
  const rankW = rk.some(Boolean) ? 34 : 0;
  const colW = cols.map((c) => (c.key === 'att' ? 92 : c.key === 'minutes' ? 74 : 66));
  const nameW = W - 2 * M - rankW - colW.reduce((a, b) => a + b, 0);
  const kpis = totals ? [
    ['Gol di squadra', it(totals.goals)],
    ['Minuti giocati', it(totals.minutes)],
    ['Ammonizioni camp.·coppa', `${totals.yellow} · ${totals.yellowCup}`],
    ['Espulsioni camp.·coppa', `${totals.red} · ${totals.redCup}`]
  ] : [];
  const HEAD = 128, KPI = kpis.length ? 96 : 0, TH = 40, FOOT = 74;
  const H = HEAD + KPI + 16 + TH + rows.length * ROW + FOOT;
  canvas.width = W * S; canvas.height = H * S;
  ctx.scale(S, S);
  ctx.textBaseline = 'middle';
  const text = (s, x, y, { font, color = INK, align = 'left', max } = {}) => {
    ctx.font = font; ctx.fillStyle = color; ctx.textAlign = align;
    let t = String(s);
    if (max && ctx.measureText(t).width > max) {
      while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1);
      t = `${t}…`;
    }
    ctx.fillText(t, x, y);
  };
  const box = (x, y, w, h, r, fill) => { ctx.fillStyle = fill; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h); ctx.fill(); };

  // Sfondo e intestazione rossa con il logo.
  ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = RED; ctx.fillRect(0, 0, W, HEAD);
  const img = await firstImage([].concat(logo || []));
  const tx = img ? M + 84 : M;
  if (img) { box(M, 26, 72, 72, 36, '#FFFFFF'); ctx.drawImage(img, M + 4, 30, 64, 64); }
  text('STATISTICHE GIOCATORI', tx, 46, { font: `700 32px ${display}`, color: '#FFFFFF' });
  text([teamName, season && `Stagione ${season}`].filter(Boolean).join(' · '), tx, 76, { font: `600 15px ${sans}`, color: '#FFFFFF', max: W - tx - M });
  text(`${matches} gare ufficiali · aggiornate al ${dateIt(now)}`, tx, 100, { font: `400 13px ${sans}`, color: 'rgba(255,255,255,.85)', max: W - tx - M });

  // Totali di squadra.
  let y = HEAD;
  if (kpis.length) {
    const kw = (W - 2 * M - 3 * 10) / 4;
    kpis.forEach(([label, value], i) => {
      const x = M + i * (kw + 10);
      box(x, y + 16, kw, 66, 10, '#F7F7F8');
      if (i === 0) box(x, y + 16, 4, 66, 2, RED);
      text(value, x + 14, y + 40, { font: `700 26px ${display}`, color: INK });
      text(label, x + 14, y + 66, { font: `400 11.5px ${sans}`, color: MUTED, max: kw - 20 });
    });
    y += KPI;
  }

  // Tabella.
  y += 16;
  box(M, y, W - 2 * M, TH, 8, '#F3F4F6');
  let x = M + rankW;
  text('Giocatore', x + 8, y + TH / 2, { font: `700 12.5px ${sans}`, color: sortKey === 'fullName' ? RED : MUTED });
  x += nameW;
  cols.forEach((c, i) => {
    const cx = x + colW[i] / 2;
    const on = sortKey === c.key;
    if (c.card) {
      ctx.font = `700 12.5px ${sans}`;
      const tw = ctx.measureText(c.label).width;
      box(cx - (tw + 14) / 2, y + TH / 2 - 6, 9, 12, 2, c.card);
      text(c.label, cx + 7, y + TH / 2, { font: `700 12.5px ${sans}`, color: on ? RED : MUTED, align: 'center' });
    } else {
      text(c.label, cx, y + TH / 2, { font: `700 12.5px ${sans}`, color: on ? RED : MUTED, align: 'center' });
    }
    x += colW[i];
  });
  y += TH;
  rows.forEach((r, n) => {
    if (n % 2 === 1) { ctx.fillStyle = '#FAFAFA'; ctx.fillRect(M, y, W - 2 * M, ROW); }
    ctx.fillStyle = LINE; ctx.fillRect(M, y + ROW - 1, W - 2 * M, 1);
    if (rankW && rk[n]) text(rk[n], M + rankW / 2, y + ROW / 2, { font: `700 15px ${display}`, color: rk[n] <= 3 ? RED : MUTED, align: 'center' });
    let cx = M + rankW;
    text(titleName(r.fullName), cx + 8, y + ROW / 2, { font: `600 15px ${sans}`, color: INK, max: nameW - 12 });
    cx += nameW;
    cols.forEach((c, i) => {
      const mid = cx + colW[i] / 2;
      const v = c.value(r), extra = c.extra?.(r);
      const on = sortKey === c.key;
      if (extra) {
        ctx.font = `${on ? 700 : 500} 15px ${sans}`;
        const vw = ctx.measureText(v).width;
        ctx.font = `500 11px ${sans}`;
        const ew = ctx.measureText(` +${extra}`).width;
        text(v, mid - (vw + ew) / 2, y + ROW / 2, { font: `${on ? 700 : 500} 15px ${sans}`, color: INK });
        text(` +${extra}`, mid - (vw + ew) / 2 + vw, y + ROW / 2 + 1, { font: `500 11px ${sans}`, color: MUTED });
      } else {
        text(v, mid, y + ROW / 2, { font: `${on ? 700 : 500} ${c.key === 'att' ? 13.5 : 15}px ${sans}`, color: INK, align: 'center' });
      }
      cx += colW[i];
    });
    y += ROW;
  });

  // Nota a piè di pagina.
  const notes = [
    `Campionato e coppa dalle schede gara ufficiali chiuse${cols.some((c) => c.card) ? '; cartellini: campionato · coppa' : ''}.`,
    [cols.some((c) => c.extra) && 'In grigio («+1») le amichevoli.', cols.some((c) => c.key === 'att') && 'Allenamenti: sedute svolte e percentuale.'].filter(Boolean).join(' ')
  ];
  text(notes[0], M, y + 24, { font: `400 12px ${sans}`, color: MUTED, max: W - 2 * M });
  if (notes[1]) text(notes[1], M, y + 42, { font: `400 12px ${sans}`, color: MUTED, max: W - 2 * M });
  text(`In ordine di ${sortLabel(sortKey)}`, W - M, y + 60, { font: `600 11px ${sans}`, color: MUTED, align: 'right' });

  return new Promise((resolve, reject) => { canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Immagine non creata.'))), 'image/png'); });
}
