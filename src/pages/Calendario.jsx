import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { can } from '../lib/permissions';
import { useCollection, useClub, where, orderBy } from '../lib/db';
import { buildIcs, downloadIcs } from '../lib/ics';
import { ourResult } from '../lib/gameStates';
import { Button } from '../components/ui';
import Icon from '../components/Icon';
import SostaNatalizia from '../components/SostaNatalizia';
import Mese from '../components/Mese';
import { Card, Badge, Empty, Loading, Sheet } from '../components/ui';
import { fmtShort, fmtTime, toDate, capitalize, seasonStart } from '../lib/format';

export default function Calendario() {
  const [filter, setFilter] = useState('tutti');
  const { club } = useClub();
  // Solo la stagione in corso: le precedenti restano nell'archivio e non pesano sulle letture.
  const { data: events, loading } = useCollection('events', useMemo(() => [where('date', '>=', seasonStart(club.season)), orderBy('date', 'asc')], [club.season]));
  const { user } = useAuth();
  const navigate = useNavigate();
  const staff = can(user?.role, 'players.read');
  const canWrite = can(user?.role, 'events.write');
  const [aggiungi, setAggiungi] = useState(false);
  // Sotto al mese restano gli elenchi, chiusi; la scelta resta su questo telefono.
  const [showNext, setShowNext] = useRemembered('sm-cal-elenco', false);
  const [showPast, setShowPast] = useRemembered('sm-cal-past', false);

  const exportCalendar = (onlyMatches) => {
    const future = events.filter((e) => toDate(e.date) >= new Date() && (!onlyMatches || e.type === 'match'));
    downloadIcs(`${onlyMatches ? 'partite' : 'calendario'}-settimo.ics`, buildIcs({ club, events: future }));
  };

  // In cima ciò che deve ancora succedere; il passato si apre a richiesta, dal più recente.
  const { months, pastMonths, pastCount, nextCount } = useMemo(() => {
    const now = new Date();
    const list = events.filter((e) => filter === 'tutti' || e.type === filter);
    const future = list.filter((e) => toDate(e.date) >= now);
    const past = list.filter((e) => toDate(e.date) < now).reverse();
    return { months: byMonth(future), pastMonths: byMonth(past), pastCount: past.length, nextCount: future.length };
  }, [events, filter]);

  if (loading) return <Loading />;

  // Chi legge soltanto non ha una pagina da aprire: la riga non è un pulsante.
  const Tag = staff ? 'button' : 'div';
  const Row = ({ e, past }) => (
    <Tag className={`prow ${past || e.cancelled ? 'prow--past' : ''}`} {...(staff ? { type: 'button', onClick: () => navigate(`/evento/${e.id}`) } : {})}
      style={{ ...(staff ? {} : { cursor: 'default' }), ...(e.cancelled ? { textDecoration: 'line-through' } : {}) }}>
      <span className="prow__num"><Icon name={e.type === 'match' ? 'ball' : 'watch'} size={20} /></span>
      <span className="prow__body">
        <span className="prow__name">
          {e.type === 'match' ? (e.home === false ? `${e.opponent} (trasferta)` : e.opponent) : (e.focus || 'Allenamento')}
        </span>
        <span className="prow__meta">
          <span>{capitalize(fmtShort(e.date))} · {fmtTime(e.date)}</span>
          <span>{e.venue}</span>
        </span>
      </span>
      {e.type === 'match' && ourResult(e) && <Badge tone={{ 3: 'green', 1: 'grey', 0: 'red' }[ourResult(e).pts]}>{e.scoreHome}–{e.scoreAway}</Badge>}
      {e.cancelled && <Badge tone="red">Annullato</Badge>}
      {staff && <Icon name="dx" size={20} />}
    </Tag>
  );

  const Months = ({ list, past }) => list.map(([month, items]) => (
    <div key={month}>
      <div className="grouphead">{capitalize(month)} <small>{items.length}</small></div>
      <div className="plist">{items.map((e) => <Row key={e.id} e={e} past={past} />)}</div>
    </div>
  ));

  return (
    <>
      <Mese events={events} season={club.season} clubName={club.clubName}
        canAttend={can(user?.role, 'attendance.write')} staff={staff} onOpen={navigate} onAdd={canWrite ? () => setAggiungi(true) : null} />

      <SostaNatalizia />

      {months.length === 0 && pastCount === 0 ? (
        <Card><Empty title="Calendario vuoto">Aggiungi partite e allenamenti per vederli qui.</Empty></Card>
      ) : (
        <>
          <button className="grouphead grouphead--toggle" aria-expanded={showNext} onClick={() => setShowNext((v) => !v)}>
            <Icon name={showNext ? 'giu' : 'dx'} size={20} /><span>In programma</span> <small>{nextCount}</small>
          </button>
          {/* Il filtro serve agli elenchi: nel mese partite e sedute si distinguono già. */}
          {(showNext || showPast) && (
            <div className="chiprow">
              {[['tutti', 'Tutto'], ['match', 'Partite'], ['training', 'Allenamenti']].map(([k, l]) => (
                <button key={k} type="button" aria-pressed={filter === k} className={`chip ${filter === k ? 'chip--on' : ''}`} onClick={() => setFilter(k)}>{l}</button>
              ))}
            </div>
          )}
          {showNext && (months.length === 0 ? <Card><Empty title="Nessun impegno in programma" /></Card> : <Months list={months} />)}
          {pastCount > 0 && (
            <button className="grouphead grouphead--toggle" aria-expanded={showPast} onClick={() => setShowPast((v) => !v)}>
              <Icon name={showPast ? 'giu' : 'dx'} size={20} /><span>Già svolti</span> <small>{pastCount}</small>
            </button>
          )}
          {showPast && <Months list={pastMonths} past />}
        </>
      )}

      <div className="btnrow" style={{ marginTop: 18 }}>
        <Button icon="cal" size="sm" variant="ghost" onClick={() => exportCalendar(true)}>Partite nel calendario del telefono</Button>
        <Button size="sm" variant="ghost" onClick={() => exportCalendar(false)}>Tutto, allenamenti compresi</Button>
      </div>

      {aggiungi && (
        <Sheet title="Cosa vuoi aggiungere?" onClose={() => setAggiungi(false)}>
          <div className="plist">
            {[['/partite', 'ball', 'Una partita'], ['/allenamenti', 'watch', 'Un allenamento']].map(([to, icon, testo]) => (
              <button key={to} type="button" className="prow" onClick={() => navigate(to)}>
                <Icon name={icon} /><span className="prow__body"><span className="prow__name">{testo}</span></span><Icon name="dx" size={20} />
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </>
  );
}

/** Stato aperto/chiuso ricordato sul telefono (se il browser lo permette). */
function useRemembered(key, initial) {
  const [value, setValue] = useState(() => {
    try { const v = localStorage.getItem(key); return v == null ? initial : v === '1'; } catch { return initial; }
  });
  const update = (next) => setValue((old) => {
    const v = typeof next === 'function' ? next(old) : next;
    try { localStorage.setItem(key, v ? '1' : '0'); } catch { /* ignorabile */ }
    return v;
  });
  return [value, update];
}

function byMonth(list) {
  const map = new Map();
  list.forEach((e) => {
    const d = toDate(e.date);
    if (!d) return;
    const key = new Intl.DateTimeFormat('it-IT', { month: 'long', year: 'numeric', timeZone: 'Europe/Rome' }).format(d);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(e);
  });
  return [...map.entries()];
}
