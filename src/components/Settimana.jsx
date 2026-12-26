import { useMemo, useState } from 'react';
import Icon from './Icon';
import { Button } from './ui';
import { fmtTime, toDate, dayIso } from '../lib/format';

const NOMI = ['Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato', 'Domenica'];
const mese = (d) => d.toLocaleDateString('it-IT', { month: 'long' });
const giorni = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12);
const lunedi = (d) => giorni(d, -((d.getDay() + 6) % 7));

/** «21-27 dicembre», «28 dicembre - 3 gennaio». */
function periodo(da) {
  const a = giorni(da, 6);
  return da.getMonth() === a.getMonth() ? `${da.getDate()}-${a.getDate()} ${mese(a)}` : `${da.getDate()} ${mese(da)} - ${a.getDate()} ${mese(a)}`;
}

/**
 * La settimana della squadra: sette giorni da toccare e, sotto, gli impegni del
 * giorno scelto. Si apre su oggi. Le frecce arrivano fin dove ci sono impegni
 * già letti (`events`), così una settimana vuota vuol dire davvero «riposo».
 * Il segno sotto al giorno è un punto per la seduta e una barra per la partita:
 * si distinguono anche senza il colore.
 */
export default function Settimana({ events, now, clubName, canAttend, staff, principale, onOpen }) {
  const oggi = dayIso(now);
  const [scelto, setScelto] = useState(oggi);
  const [da, setDa] = useState(() => lunedi(now));

  const perGiorno = useMemo(() => {
    const m = {};
    [...events].sort((a, b) => toDate(a.date) - toDate(b.date)).forEach((e) => { (m[dayIso(e.date)] ||= []).push(e); });
    return m;
  }, [events]);
  const letti = Object.keys(perGiorno).sort();
  const settimana = NOMI.map((nome, i) => { const d = giorni(da, i); return { nome, d, iso: dayIso(d), lista: perGiorno[dayIso(d)] || [] }; });
  const primo = settimana[0].iso;
  const ultimo = settimana[6].iso;
  const indietro = primo > oggi || (letti[0] || oggi) < primo;
  const avanti = ultimo < oggi || (letti[letti.length - 1] || oggi) > ultimo;

  // Cambiando settimana si sceglie oggi, se c'è, altrimenti il primo giorno con un impegno.
  const vai = (n) => {
    const nuovo = giorni(da, n * 7);
    const isos = NOMI.map((_, i) => dayIso(giorni(nuovo, i)));
    setDa(nuovo);
    setScelto(isos.includes(oggi) ? oggi : isos.find((x) => perGiorno[x]?.some((e) => !e.cancelled)) || isos[0]);
  };

  const g = settimana.find((x) => x.iso === scelto) || settimana[0];
  return (
    <section className="sett" aria-label="La settimana">
      <div className="sett__testa">
        <button type="button" className="sett__freccia" aria-label="Settimana precedente" disabled={!indietro} onClick={() => vai(-1)}><Icon name="sx" size={20} /></button>
        <span aria-live="polite">{periodo(da)}</span>
        <button type="button" className="sett__freccia" aria-label="Settimana successiva" disabled={!avanti} onClick={() => vai(1)}><Icon name="dx" size={20} /></button>
      </div>
      <div className="sett__giorni" role="group" aria-label="Giorni">
        {settimana.map(({ nome, d, iso, lista }) => {
          const attivi = lista.filter((e) => !e.cancelled);
          const gara = attivi.some((e) => e.type === 'match');
          return (
            <button key={iso} type="button" className={`sett__g${iso === oggi ? ' sett__g--oggi' : ''}`} aria-pressed={iso === g.iso} aria-current={iso === oggi ? 'date' : undefined}
              aria-label={`${nome} ${d.getDate()}, ${gara ? 'partita' : attivi.length ? 'allenamento' : 'riposo'}`} onClick={() => setScelto(iso)}>
              <span>{nome.slice(0, 3)}</span><b>{d.getDate()}</b><i className={gara ? 'gara' : attivi.length ? 'seduta' : ''} />
            </button>
          );
        })}
      </div>
      <SchedaGiorno {...{ d: g.d, lista: g.lista, oggi, clubName, canAttend, staff, principale, onOpen }} />
    </section>
  );
}

/** Gli impegni di un giorno, con l'azione che serve. La usano la Home e il Calendario. */
export function SchedaGiorno({ d, lista, oggi, ...resto }) {
  const nome = NOMI[(d.getDay() + 6) % 7];
  return (
    <div className="card sett__scheda" aria-live="polite">
      <p className="sett__quando">{dayIso(d) === oggi ? `Oggi, ${nome.toLowerCase()} ${d.getDate()}` : `${nome} ${d.getDate()} ${mese(d)}`}</p>
      {lista.length ? lista.map((e) => <Impegno key={e.id} e={e} oggi={oggi} {...resto} />) : (
        <><p className="sett__riposo">Riposo</p><p className="sett__dove">Nessun impegno con la squadra</p></>
      )}
    </div>
  );
}

function Impegno({ e, oggi, clubName, canAttend, staff, principale, onOpen }) {
  const gara = e.type === 'match';
  if (e.cancelled) return <div className="sett__impegno"><h2 className="sett__cosa">{gara ? 'Partita annullata' : 'Allenamento annullato'}</h2></div>;
  const noi = clubName.replace(/^U\.?S\.?\s+/i, '').split(' ')[0];
  const conRisultato = gara && e.scoreHome != null;
  const presenze = !gara && e.attendanceSummary?.total > 0 ? e.attendanceSummary : null;
  const daSegnare = !gara && canAttend && dayIso(e.date) <= oggi;
  const assenti = presenze ? presenze.total - presenze.present : 0;
  return (
    <div className="sett__impegno">
      <p className="sett__ora">{conRisultato ? `${e.scoreHome}-${e.scoreAway}` : fmtTime(e.date)}</p>
      <h2 className="sett__cosa">{gara ? (e.home === false ? `${e.opponent} - ${noi}` : `${noi} - ${e.opponent}`) : 'Allenamento'}</h2>
      <p className="sett__dove">{(gara ? [!conRisultato && e.meetingTime && `Ritrovo ${fmtTime(e.meetingTime)}`, e.venue, e.competition] : [e.venue, e.focus]).filter(Boolean).join(', ')}</p>
      {presenze && <p className="adesso__esito"><Icon name="ok" size={22} /><span><b>{presenze.present} presenti</b>, {assenti} {assenti === 1 ? 'assente' : 'assenti'}</span></p>}
      {daSegnare ? (
        <Button block variant={principale && !presenze ? 'primary' : 'secondary'} onClick={() => onOpen(`/presenze/${e.id}`)}>{presenze ? 'Correggi le presenze' : 'Segna le presenze'}</Button>
      ) : staff && <Button block variant="secondary" onClick={() => onOpen(`/evento/${e.id}`)}>{gara ? 'Apri la partita' : 'Apri la seduta'}</Button>}
    </div>
  );
}
