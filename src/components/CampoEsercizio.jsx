import { useEffect, useRef } from 'react';
import { segni } from '../lib/lavagna';

const COLORE = { o: '#FF6A1A', w: '#FFFFFF', j: '#FFD23F', p: '#0B2C1A' };
const L = { stroke: '#fff', strokeOpacity: 0.75, strokeWidth: 0.5, fill: 'none' };

/** Dove scrivere ogni nome: sotto la pedina, sopra se lì coprirebbe un altro nome o un'altra pedina. */
function etichette(ped, nomi) {
  const occupati = ped.map(({ n }) => [n[0] - 2.4, n[1] - 2.4, n[0] + 2.4, n[1] + 2.4]);
  return ped.map(({ n }, i) => {
    if (!nomi?.[i]) return null;
    const largo = nomi[i].length * 1.65 + 1, ancora = n[0] + largo / 2 > 99 ? 'end' : n[0] - largo / 2 < 1 ? 'start' : 'middle';
    const x = ancora === 'end' ? n[0] + 2 - largo : ancora === 'start' ? n[0] - 2 : n[0] - largo / 2;
    const prove = [5.3, -3.1, 8, -5.8].map((dy) => {
      const r = [x, n[1] + dy - 2.5, x + largo, n[1] + dy + 0.6];
      const sopra = occupati.reduce((s, o, k) => (k === i ? s : s + Math.max(0, Math.min(r[2], o[2]) - Math.max(r[0], o[0])) * Math.max(0, Math.min(r[3], o[3]) - Math.max(r[1], o[1]))), 0);
      return { dy, r, costo: sopra + (r[1] < 1 || r[3] > 63 ? 50 : 0) + Math.abs(dy) * 0.05 };
    });
    const m = prove.reduce((a, b) => (b.costo < a.costo ? b : a));
    occupati.push(m.r);
    return { y: m.dy, ancora, dx: ancora === 'end' ? 2 : ancora === 'start' ? -2 : 0 };
  });
}

/**
 * Il disegno di un esercizio su un campo 100 × 64. Con `nomi` (un nome o null per
 * pedina, nell'ordine del disegno) scrive chi sta dove. Quando `avvio` cambia,
 * muove palla e giocatori nell'ordine delle frecce.
 */
export default function CampoEsercizio({ d, nomi, avvio = 0, grande = false }) {
  const svg = useRef(null);
  const s = segni(d);
  const ped = s.filter((x) => 'owjp'.includes(x.c));
  const frecce = s.filter((x) => '>~=!'.includes(x.c));
  const prima = frecce.find((x) => x.c !== '~');
  const scritte = nomi ? etichette(ped, nomi) : [];

  useEffect(() => {
    if (!avvio || !svg.current) return undefined;
    const g = [...svg.current.querySelectorAll('[data-p]')];
    const palla = svg.current.querySelector('[data-palla]');
    const base = ped.map((p) => p.n), pos = base.map((n) => [...n]);
    const metti = () => g.forEach((el, i) => el.setAttribute('transform', `translate(${pos[i][0]} ${pos[i][1]})`));
    const passi = [];
    let corse = [];
    frecce.forEach((f) => { if (f.c === '~') corse.push(f.n); else { passi.push({ ...f, corse }); corse = []; } });
    if (corse.length) passi.push({ corse });
    const vicino = (x, y) => pos.reduce((k, p, i) => (Math.hypot(p[0] - x, p[1] - y) < Math.hypot(pos[k][0] - x, pos[k][1] - y) ? i : k), 0);
    let vivo = true, timer, frame;
    const passo = (i) => {
      if (!vivo) return;
      if (i >= passi.length) {
        timer = setTimeout(() => { base.forEach((n, k) => { pos[k] = [...n]; }); metti(); }, 1400);
        return;
      }
      const f = passi[i];
      const mossi = f.corse.map((n) => [vicino(n[0], n[1]), n]);
      if (f.c === '=') mossi.push([vicino(f.n[0], f.n[1]), f.n]);
      const durata = mossi.length ? 1300 : 800, scarto = f.c === '!' ? 0 : 2;
      let t0;
      const quadro = (t) => {
        if (!vivo) return;
        t0 ??= t;
        const k = Math.min(1, (t - t0) / durata);
        mossi.forEach(([j, n]) => { pos[j] = [n[0] + (n[2] - n[0]) * k, n[1] + (n[3] - n[1]) * k]; });
        metti();
        if (f.n && palla) palla.setAttribute('transform', `translate(${f.n[0] + (f.n[2] - f.n[0]) * k + scarto} ${f.n[1] + (f.n[3] - f.n[1]) * k + scarto})`);
        if (k < 1) frame = requestAnimationFrame(quadro); else timer = setTimeout(() => passo(i + 1), 180);
      };
      frame = requestAnimationFrame(quadro);
    };
    metti();
    passo(0);
    return () => { vivo = false; clearTimeout(timer); cancelAnimationFrame(frame); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [avvio, d.id]);

  return (
    <svg ref={svg} className="lv-campo" viewBox="0 0 100 64" role={grande ? 'img' : undefined} aria-label={grande ? `Schema: ${d.t}` : undefined} aria-hidden={grande ? undefined : true}>
      {d.k === 'H' ? (
        <><path {...L} d="M4 3H97V61H4ZM97 12H78V52H97M97 23H90V41H97M4 22a10 10 0 0 1 0 20M78 26a8 8 0 0 0 0 12" /><path stroke="#fff" strokeWidth="1.4" d="M97.6 27V37" /></>
      ) : d.k === 'F' ? (
        <><path {...L} d="M8 4H92V60H8ZM50 4V60M8 17H20V47H8M92 17H80V47H92" /><circle cx="50" cy="32" r="8" {...L} /><path stroke="#fff" strokeWidth="1.4" d="M7.4 27V37M92.6 27V37" /></>
      ) : (
        <><path {...L} d="M8 6H92V58H8Z" />{d.k === 'B' && <path stroke="#fff" strokeWidth="1.4" d="M7.4 26V38M92.6 26V38" />}</>
      )}
      {s.map(({ c, n }, i) => {
        if (c === 'z') return <rect key={i} x={n[0]} y={n[1]} width={n[2]} height={n[3]} fill="#fff" fillOpacity=".13" />;
        if (c === 'c') return <path key={i} d={`M${n[0] - 1.3} ${n[1] + 1.2}h2.6L${n[0]} ${n[1] - 1.6}Z`} fill="#FFD23F" />;
        if (c === 'm') return <rect key={i} x={n[0] - 0.9} y={n[1] - 2.4} width="1.8" height="4.8" rx=".9" fill="#0B2C1A" />;
        if (c === 'g') return <rect key={i} x={n[0] - 0.7} y={n[1] - 3} width="1.4" height="6" fill="none" stroke="#fff" strokeWidth=".8" />;
        return null;
      })}
      {frecce.map(({ c, n }, i) => {
        const len = Math.hypot(n[2] - n[0], n[3] - n[1]) || 1, x = (n[2] - n[0]) / len, y = (n[3] - n[1]) / len, e = c === '!' ? 0 : 2.6;
        const X = n[2] - x * e, Y = n[3] - y * e, col = c === '~' ? '#BDF5CF' : '#fff';
        return (
          <g key={i}>
            <path d={`M${n[0] + x * 2.6} ${n[1] + y * 2.6}L${X} ${Y}`} stroke={col} strokeWidth={c === '!' ? 1 : 0.6} strokeDasharray={c === '~' ? '1.6 1.2' : undefined} />
            <path d={`M${X} ${Y}L${X - x * 2.4 - y * 1.2} ${Y - y * 2.4 + x * 1.2}L${X - x * 2.4 + y * 1.2} ${Y - y * 2.4 - x * 1.2}Z`} fill={col} />
          </g>
        );
      })}
      {ped.map(({ c, n }, i) => (
        <g key={i} data-p="" transform={`translate(${n[0]} ${n[1]})`}>
          <circle r="2.3" fill={COLORE[c]} stroke={c === 'p' ? '#fff' : '#0B2C1A'} strokeWidth=".5" />
          {scritte[i] && <text className="lv-nome" x={scritte[i].dx} y={scritte[i].y} textAnchor={scritte[i].ancora}>{nomi[i]}</text>}
        </g>
      ))}
      {prima && grande && <circle data-palla="" r="1.3" fill="#fff" stroke="#000" strokeWidth=".5" transform={`translate(${prima.n[0] + 2} ${prima.n[1] + 2})`} />}
    </svg>
  );
}
