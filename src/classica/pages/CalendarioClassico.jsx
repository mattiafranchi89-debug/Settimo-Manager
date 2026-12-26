import { useMemo, useState } from 'react';
import { useCollection, useClub, where, orderBy } from '../../lib/db';
import { buildIcs, downloadIcs } from '../../lib/ics';
import { ourResult } from '../../lib/gameStates';
import { Button } from '../components/ui';
import SostaNatalizia from '../components/SostaNatalizia';
import { Card, Badge, Empty, Loading } from '../components/ui';
import { fmtShort, fmtTime, toDate, capitalize, seasonStart } from '../../lib/format';

/** Calendario com'era al 9 ottobre 2026 (esperienza classica, vedi CLASSIC_UX_ROLES). */
export default function CalendarioClassico() {
  const [filter, setFilter] = useState('tutti');
  const { club } = useClub();
  // Solo la stagione in corso: le precedenti restano nell'archivio e non pesano sulle letture.
  const { data: events, loading } = useCollection('events', useMemo(() => [where('date', '>=', seasonStart(club.season)), orderBy('date', 'asc')], [club.season]));

  const exportCalendar = (onlyMatches) => {
    const future = events.filter((e) => toDate(e.date) >= new Date() && (!onlyMatches || e.type === 'match'));
    downloadIcs(`${onlyMatches ? 'partite' : 'calendario'}-settimo.ics`, buildIcs({ club, events: future }));
  };

  const months = useMemo(() => {
    const map = new Map();
    events
      .filter((e) => filter === 'tutti' || e.type === filter)
      .forEach((e) => {
        const d = toDate(e.date);
        if (!d) return;
        const key = new Intl.DateTimeFormat('it-IT', { month: 'long', year: 'numeric', timeZone: 'Europe/Rome' }).format(d);
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(e);
      });
    return [...map.entries()];
  }, [events, filter]);

  if (loading) return <Loading />;

  return (
    <>
      <div className="pagehead">
        <div><h1>Calendario</h1><p>{events.length} eventi in stagione</p></div>
      </div>

      <SostaNatalizia />

      <div className="btnrow" style={{ marginBottom: 12 }}>
        <Button size="sm" variant="secondary" onClick={() => exportCalendar(true)}>📅 Partite sul telefono</Button>
        <Button size="sm" variant="ghost" onClick={() => exportCalendar(false)}>Tutto, allenamenti compresi</Button>
      </div>

      <div className="chiprow">
        {[['tutti', 'Tutto'], ['match', '⚽ Partite'], ['training', '🏃 Allenamenti']].map(([k, l]) => (
          <button key={k} className={`chip ${filter === k ? 'chip--on' : ''}`} onClick={() => setFilter(k)}>{l}</button>
        ))}
      </div>

      {months.length === 0 ? (
        <Card><Empty title="Calendario vuoto">Aggiungi partite e allenamenti per vederli qui.</Empty></Card>
      ) : (
        months.map(([month, list]) => (
          <div key={month}>
            <div className="grouphead">{capitalize(month)} <small>{list.length}</small></div>
            <div className="plist">
              {list.map((e) => {
                const past = toDate(e.date) < new Date();
                return (
                  <div key={e.id} className="prow" style={past ? { opacity: .62 } : undefined}>
                    <span className="prow__num">{e.type === 'match' ? '⚽' : '🏃'}</span>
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
                  </div>
                );
              })}
            </div>
          </div>
        ))
      )}
    </>
  );
}
