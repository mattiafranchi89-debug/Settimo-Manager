import { useMemo, useState } from 'react';
import Icon from './Icon';
import { SchedaGiorno } from './Settimana';
import { toDate, dayIso, capitalize, seasonStart } from '../lib/format';

const GIORNI = ['Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato', 'Domenica'];
const alle12 = (a, m, g) => new Date(a, m, g, 12);
const mesi = (d) => d.getFullYear() * 12 + d.getMonth();
const inizioMese = (d, n = 0) => alle12(d.getFullYear(), d.getMonth() + n, 1);

/**
 * Il mese a colpo d'occhio: la partita è un riquadro pieno, la seduta un punto,
 * quindi si distinguono anche senza il colore. Sotto, gli impegni del giorno
 * toccato. Le frecce vanno dall'inizio della stagione all'ultimo impegno.
 */
export default function Mese({ events, season, clubName, canAttend, staff, onOpen, onAdd }) {
  const now = useMemo(() => new Date(), []);
  const oggi = dayIso(now);
  const [da, setDa] = useState(() => inizioMese(now));
  const [scelto, setScelto] = useState(oggi);

  const perGiorno = useMemo(() => {
    const m = {};
    events.forEach((e) => { const k = dayIso(e.date); if (k) (m[k] ||= []).push(e); });
    return m;
  }, [events]);
  const ultimo = events.length ? toDate(events[events.length - 1].date) : now;
  const indietro = mesi(da) > mesi(seasonStart(season));
  const avanti = mesi(da) < Math.max(mesi(ultimo), mesi(now));

  const vuoti = (da.getDay() + 6) % 7;
  const giorniDi = (m) => Array.from({ length: new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate() }, (_, i) => alle12(m.getFullYear(), m.getMonth(), i + 1));

  // Cambiando mese si sceglie oggi, se c'è, altrimenti il primo giorno con un impegno.
  const vai = (n) => {
    const nuovo = inizioMese(da, n);
    const isos = giorniDi(nuovo).map(dayIso);
    setDa(nuovo);
    setScelto(isos.includes(oggi) ? oggi : isos.find((k) => perGiorno[k]?.some((e) => !e.cancelled)) || isos[0]);
  };
  const [a, m, g] = scelto.split('-').map(Number);

  return (
    <>
      <div className="mese__testa">
        <h1 aria-live="polite">{capitalize(da.toLocaleDateString('it-IT', { month: 'long' }))}<small>{da.getFullYear()}</small></h1>
        <button type="button" className="sett__freccia" aria-label="Mese precedente" disabled={!indietro} onClick={() => vai(-1)}><Icon name="sx" size={22} /></button>
        <button type="button" className="sett__freccia" aria-label="Mese successivo" disabled={!avanti} onClick={() => vai(1)}><Icon name="dx" size={22} /></button>
        {onAdd && <button type="button" className="tondo" aria-label="Aggiungi un impegno" onClick={onAdd}><Icon name="plus" size={24} /></button>}
      </div>

      <div className="mese">
        {GIORNI.map((n) => <span key={n} className="mese__nome" aria-hidden="true">{n.slice(0, 3)}</span>)}
        {giorniDi(da).map((d, i) => {
          const k = dayIso(d);
          const visti = (perGiorno[k] || []).filter((e) => !e.cancelled);
          const gara = visti.find((e) => e.type === 'match');
          return (
            <button key={k} type="button" style={i === 0 ? { gridColumnStart: vuoti + 1 } : undefined}
              className={`mese__g${gara ? ' mese__g--gara' : visti.length ? ' mese__g--seduta' : ''}${k === oggi ? ' mese__g--oggi' : ''}`}
              aria-pressed={k === scelto} aria-current={k === oggi ? 'date' : undefined}
              aria-label={`${GIORNI[(d.getDay() + 6) % 7]} ${i + 1}${gara ? `, partita con ${gara.opponent}` : visti.length ? ', allenamento' : ''}`}
              onClick={() => setScelto(k)}>
              {i + 1}<i />
            </button>
          );
        })}
      </div>
      <p className="mese__legenda" aria-hidden="true"><span className="mese__l-gara" />Partita<span className="mese__l-seduta" />Allenamento</p>

      <SchedaGiorno {...{ d: alle12(a, m - 1, g), lista: perGiorno[scelto] || [], oggi, clubName, canAttend, staff, onOpen }} />
    </>
  );
}
