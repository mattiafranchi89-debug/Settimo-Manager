// PDF scritti a mano, senza librerie (come l'Excel in xlsx.js): pagine A4,
// testo con i due font standard (Helvetica e Helvetica-Bold, nessun font da
// incorporare), linee, rettangoli e immagini JPEG. Coordinate in punti
// tipografici, con l'origine in alto a sinistra come sullo schermo.
//
// Il testo passa per la codifica WinAnsi: lettere accentate italiane, «€»,
// «–», «·» e le virgolette ci sono; quello che non c'è (emoji, simboli) si
// sostituisce o si toglie, così il file si apre ovunque uguale.

import { WIDTHS } from './pdfFonts';

export const A4 = { width: 595.28, height: 841.89 };

// Caratteri Unicode fuori da Latin-1 che WinAnsi ha nei codici 128-159.
const WIN = {
  0x20ac: 128, 0x201a: 130, 0x0192: 131, 0x201e: 132, 0x2026: 133, 0x2020: 134, 0x2021: 135, 0x02c6: 136, 0x2030: 137,
  0x0160: 138, 0x2039: 139, 0x0152: 140, 0x017d: 142, 0x2018: 145, 0x2019: 146, 0x201c: 147, 0x201d: 148, 0x2022: 149,
  0x2013: 150, 0x2014: 151, 0x02dc: 152, 0x2122: 153, 0x0161: 154, 0x203a: 155, 0x0153: 156, 0x017e: 158, 0x0178: 159
};
// Sostituti per i caratteri che WinAnsi non ha.
const SUBST = { '′': "'", '″': '"', '−': '-', '‐': '-', '‑': '-', '×': 'x', '→': '>', '←': '<', '✓': 'v', '✔': 'v', '●': '•', '▪': '•', '★': '*', '⭐': '*' };

/** Testo → codici WinAnsi (0-255). Emoji e caratteri senza equivalente si tolgono. */
export function winAnsi(str = '') {
  const out = [];
  for (const ch of String(str).normalize('NFC')) {
    const s = SUBST[ch] ?? ch;
    for (const c of s) {
      const cp = c.codePointAt(0);
      if (cp === 9 || cp === 10 || cp === 13) out.push(32);
      else if (cp >= 32 && cp <= 126) out.push(cp);
      else if (cp >= 160 && cp <= 255) out.push(cp);
      else if (WIN[cp]) out.push(WIN[cp]);
      // il resto (emoji, variation selector, ecc.) non si scrive
    }
  }
  // Spazi doppi lasciati da un carattere tolto.
  return out.filter((c, i) => !(c === 32 && out[i - 1] === 32));
}

/** Larghezza del testo in punti. */
export function textWidth(str, size, bold = false) {
  const w = WIDTHS[bold ? 'bold' : 'regular'];
  return winAnsi(str).reduce((a, c) => a + (w[c - 32] || 0), 0) * size / 1000;
}

/** Il testo su più righe, entro `maxWidth`; le parole troppo lunghe si spezzano. */
export function wrapText(str, maxWidth, size, bold = false) {
  const lines = [];
  for (const para of String(str ?? '').split(/\r?\n/)) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (textWidth(next, size, bold) <= maxWidth) { line = next; continue; }
      if (line) lines.push(line);
      line = word;
      while (textWidth(line, size, bold) > maxWidth && line.length > 1) {
        let cut = line.length - 1;
        while (cut > 1 && textWidth(line.slice(0, cut), size, bold) > maxWidth) cut--;
        lines.push(line.slice(0, cut));
        line = line.slice(cut);
      }
    }
    lines.push(line);
  }
  return lines;
}

/** Il testo accorciato con «…» finché sta in `maxWidth`. */
export function fitText(str, maxWidth, size, bold = false) {
  const s = String(str ?? '');
  if (textWidth(s, size, bold) <= maxWidth) return s;
  let n = s.length;
  while (n > 1 && textWidth(`${s.slice(0, n)}…`, size, bold) > maxWidth) n--;
  return `${s.slice(0, n).trimEnd()}…`;
}

const num = (v) => (Math.round(v * 100) / 100).toString();
/** Colore '#rrggbb' → «r g b» tra 0 e 1. */
const rgb = (hex = '#000000') => {
  const h = hex.replace('#', '');
  return [0, 2, 4].map((i) => num(parseInt(h.slice(i, i + 2), 16) / 255)).join(' ');
};
/** Stringa PDF con i soli caratteri ASCII: i codici sopra 126 come \ooo. */
const pdfString = (str) => `(${winAnsi(str).map((c) => (c === 40 || c === 41 || c === 92 ? `\\${String.fromCharCode(c)}` : c > 126 ? `\\${c.toString(8).padStart(3, '0')}` : String.fromCharCode(c))).join('')})`;

/**
 * Un documento: si aggiungono pagine e ci si disegna sopra; `toBytes()` dà il
 * file. Le immagini sono JPEG (byte già compressi, così come sono).
 */
export class PdfDoc {
  constructor({ width = A4.width, height = A4.height, title = '', author = '' } = {}) {
    this.width = width; this.height = height;
    this.title = title; this.author = author;
    this.pages = [];
    this.images = [];
    this.page = null;
  }

  addPage() {
    this.page = { ops: [], images: new Set() };
    this.pages.push(this.page);
    return this.page;
  }

  y(top) { return num(this.height - top); }

  /** Testo con la linea di base a `top`. `align`: left, right (x = bordo destro), center. */
  text(str, x, top, { size = 10, bold = false, color = '#1f2937', align = 'left' } = {}) {
    const w = textWidth(str, size, bold);
    const left = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
    this.page.ops.push(`BT /${bold ? 'F2' : 'F1'} ${num(size)} Tf ${rgb(color)} rg ${num(left)} ${this.y(top)} Td ${pdfString(str)} Tj ET`);
    return w;
  }

  rect(x, top, w, h, { fill = null, stroke = null, lineWidth = 0.5 } = {}) {
    const path = `${num(x)} ${this.y(top + h)} ${num(w)} ${num(h)} re`;
    if (fill && stroke) this.page.ops.push(`${rgb(fill)} rg ${rgb(stroke)} RG ${num(lineWidth)} w ${path} B`);
    else if (fill) this.page.ops.push(`${rgb(fill)} rg ${path} f`);
    else this.page.ops.push(`${rgb(stroke || '#000000')} RG ${num(lineWidth)} w ${path} S`);
  }

  line(x1, top1, x2, top2, { color = '#d1d5db', width = 0.5 } = {}) {
    this.page.ops.push(`${rgb(color)} RG ${num(width)} w ${num(x1)} ${this.y(top1)} m ${num(x2)} ${this.y(top2)} l S`);
  }

  /** Un'immagine JPEG: { bytes: Uint8Array, width, height } (in pixel). */
  image(img, x, top, w, h) {
    let i = this.images.indexOf(img);
    if (i < 0) { this.images.push(img); i = this.images.length - 1; }
    this.page.images.add(i);
    this.page.ops.push(`q ${num(w)} 0 0 ${num(h)} ${num(x)} ${this.y(top + h)} cm /Im${i} Do Q`);
  }

  /** Il file PDF. */
  toBytes() {
    const enc = new TextEncoder();
    const chunks = [];
    const offsets = [];
    let size = 0;
    const push = (part) => { const b = typeof part === 'string' ? enc.encode(part) : part; chunks.push(b); size += b.length; };
    const obj = (n, body) => { offsets[n] = size; push(`${n} 0 obj\n`); [].concat(body).forEach(push); push('\nendobj\n'); };

    // Numeri degli oggetti: 1 catalogo, 2 pagine, 3-4 font, 5 info, poi immagini, poi pagina + contenuto.
    const imgBase = 6;
    const pageBase = imgBase + this.images.length;
    const pageIds = this.pages.map((_, i) => pageBase + i * 2);

    push('%PDF-1.4\n');
    push(new Uint8Array([37, 226, 227, 207, 211, 10])); // commento binario: il file è binario
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${this.pages.length} >>`);
    obj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    obj(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const date = `D:${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    obj(5, `<< /Title ${pdfString(this.title)} /Author ${pdfString(this.author)} /Producer (Settimo Manager) /CreationDate (${date}) >>`);
    this.images.forEach((img, i) => {
      obj(imgBase + i, [
        `<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.bytes.length} >>\nstream\n`,
        img.bytes, '\nendstream'
      ]);
    });
    this.pages.forEach((p, i) => {
      const content = p.ops.join('\n');
      const xobj = [...p.images].map((k) => `/Im${k} ${imgBase + k} 0 R`).join(' ');
      obj(pageIds[i], `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(this.width)} ${num(this.height)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>${xobj ? ` /XObject << ${xobj} >>` : ''} >> /Contents ${pageIds[i] + 1} 0 R >>`);
      const bytes = enc.encode(content);
      obj(pageIds[i] + 1, [`<< /Length ${bytes.length} >>\nstream\n`, bytes, '\nendstream']);
    });

    const count = pageBase + this.pages.length * 2;
    const xref = size;
    push(`xref\n0 ${count}\n0000000000 65535 f \n`);
    for (let n = 1; n < count; n++) push(`${String(offsets[n]).padStart(10, '0')} 00000 n \n`);
    push(`trailer\n<< /Size ${count} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

    const out = new Uint8Array(size);
    let at = 0;
    chunks.forEach((c) => { out.set(c, at); at += c.length; });
    return out;
  }
}
