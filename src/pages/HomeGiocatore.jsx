import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useCollection, useClub, useDoc, visibleCallups, where, orderBy, limit } from '../lib/db';
import { Card, Button, Empty, Loading, Alert } from '../components/ui';
import Icon from '../components/Icon';
import { Riga } from '../components/Foglio';
import { fmtShort, fmtTime, fmtDay, dayIso, capitalize, toDate, euro } from '../lib/format';
import { inNome } from '../lib/nomi';
import { mapsLink, callupFor } from '../lib/callup';
import { playerInsight } from '../lib/insights';
import PushCard from '../components/PushCard';
import { suspendedIn } from '../lib/discipline';

/** Oltre questo tempo senza risposta dal server si mostra l'ultima cosa nota, dicendolo. */
const ATTESA_RETE = 8000;

/**
 * La home di un giocatore risponde a tre domande, in quest'ordine: sono
 * convocato, dove e a che ora; quando si torna in campo; come sto andando.
 * La prima ha tutto lo spazio che serve, come un biglietto.
 */
export default function HomeGiocatore() {
  const { user } = useAuth();
  const { club } = useClub();
  const navigate = useNavigate();
  const pid = user?.playerId;

  const now = useMemo(() => new Date(), []);
  const nextQ = useMemo(() => [where('date', '>=', now), orderBy('date', 'asc'), limit(25)], [now]);
  const pastQ = useMemo(() => [where('date', '<', now), orderBy('date', 'desc'), limit(20)], [now]);
  const { data: upcoming, loading } = useCollection('events', nextQ);
  const { data: past } = useCollection('events', pastQ);

  const { data: me } = useDoc('players', pid, !!pid);
  const { data: squad } = useCollection('players', useMemo(() => [where('active', '==', true)], []));

  // Le proprie multe: la query è filtrata perché le regole non consentono
  // di leggere quelle degli altri.
  const minesQ = useMemo(() => [where('playerId', '==', pid || '-')], [pid]);
  const { data: myFines } = useCollection('fines', minesQ, !!pid);
  const { data: myPayments } = useCollection('payments', minesQ, !!pid);

  const nextMatch = upcoming.find((e) => e.type === 'match' && !e.cancelled);
  const trainings = upcoming.filter((e) => e.type === 'training' && !e.cancelled).slice(0, 2);
  const lastMatch = past.find((e) => e.type === 'match' && e.scoreHome != null);
  // Solo quella della prossima gara, e solo se inviata: le bozze restano allo staff.
  const callupQ = useMemo(() => [where('eventId', '==', nextMatch?.id || '-'), ...visibleCallups(user?.role)], [nextMatch?.id, user?.role]);
  const { data: callups, ready, fromCache } = useCollection('callups', callupQ, !!nextMatch, { metadata: true });
  const callup = useMemo(() => callupFor(callups, nextMatch?.id), [callups, nextMatch]);
  const called = !!(callup && pid && (callup.players || []).includes(pid));

  // «Non sei in lista» e «non ancora uscita» si dicono solo quando lo conferma il
  // server: la memoria del telefono può essere rimasta a ieri, e per un attimo
  // anche i convocati leggevano una cosa falsa. «Sei convocato» si mostra subito.
  const [late, setLate] = useState(false);
  const sure = ready && !fromCache;
  useEffect(() => {
    if (sure || !nextMatch) return undefined;
    const t = setTimeout(() => setLate(true), navigator.onLine === false ? 0 : ATTESA_RETE);
    return () => clearTimeout(t);
  }, [sure, nextMatch]);
  const stato = !(sure || called || late) ? 'controllo' : !callup ? 'attesa' : !pid ? 'uscita' : called ? 'si' : 'no';

  const insight = useMemo(() => (me ? playerInsight(me, club) : null), [me, club]);
  const s = me?.stats || {};
  const openMoney = [...myFines, ...myPayments].filter((r) => r.status !== 'saldato');

  const birthdays = useMemo(() => {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    return squad.map((p) => {
      const b = toDate(p.birthDate);
      if (!b) return null;
      const next = new Date(today.getFullYear(), b.getMonth(), b.getDate());
      if (next < today) next.setFullYear(today.getFullYear() + 1);
      const days = Math.round((next - today) / 86400000);
      return days <= 7 ? { p, days } : null;
    }).filter(Boolean).sort((a, b) => a.days - b.days);
  }, [squad]);

  if (loading) return <Loading />;

  const away = nextMatch?.home === false;
  const venue = nextMatch && (nextMatch.venue || (away ? '' : club.homeStadium));
  const again = trainings[0];

  return (
    <>
      <h1 className="solo-lettori">Home</h1>

      {/* Solo ai giocatori: un dirigente in sola lettura non ha una scheda da collegare. */}
      {!pid && user?.role === 'player' && (
        <Alert level="info">
          Il tuo account non è ancora collegato alla tua scheda: chiedi a un responsabile di collegarlo e qui vedrai
          convocazioni e numeri tuoi.
        </Alert>
      )}

      {/* ---------- sono convocato? ---------- */}
      {nextMatch ? (
        <section className="biglietto" aria-label="Prossima partita">
          <div className={`biglietto__stato biglietto__stato--${stato}`} role="status">
            {stato === 'si' && <><Icon name="check" size={28} /> Sei convocato</>}
            {stato === 'no' && 'Non sei in lista'}
            {stato === 'attesa' && <><Icon name="clock" /> Convocazione non ancora uscita</>}
            {stato === 'uscita' && `Convocazione uscita: ${(callup.players || []).length} giocatori`}
            {stato === 'controllo' && 'Controllo la convocazione…'}
          </div>
          <div className="biglietto__corpo">
            <h2>{dayIso(nextMatch.date) === dayIso(now) ? `Oggi, ${fmtDay(nextMatch.date)}` : capitalize(fmtDay(nextMatch.date))}{stato === 'no' ? `, ${fmtTime(nextMatch.date)}` : ''}</h2>
            <div className="biglietto__gara">{away ? `${nextMatch.opponent} – ${club.clubName}` : `${club.clubName} – ${nextMatch.opponent}`}</div>
            <div style={{ color: 'var(--muted)' }}>{[away ? 'In trasferta' : 'In casa', nextMatch.competition, stato === 'no' && venue].filter(Boolean).join(' · ')}</div>
            {stato !== 'no' ? (
              <>
                <div className="biglietto__ore">
                  <div><span>Ritrovo</span>{(called || !pid) && nextMatch.meetingTime ? <b>{fmtTime(nextMatch.meetingTime)}</b> : <b className="biglietto__poi">{stato === 'controllo' ? '…' : called ? 'da definire' : 'con la lista'}</b>}</div>
                  <div><span>Inizio</span><b>{fmtTime(nextMatch.date)}</b></div>
                </div>
                {venue && (
                  <>
                    <div className="biglietto__campo">
                      <Icon name="pin" />
                      <div><b>{venue}</b>{nextMatch.venueAddress && <span>{nextMatch.venueAddress}</span>}</div>
                    </div>
                    <Button as="a" block icon="map" href={mapsLink({ ...nextMatch, venue })} target="_blank" rel="noopener">Apri la mappa</Button>
                  </>
                )}
              </>
            ) : again && (
              <p className="biglietto__nota">Ci vediamo {fmtDay(again.date)} alle {fmtTime(again.date)}{again.venue ? `, ${again.venue}` : ''}.</p>
            )}
            {late && !sure && <p className="biglietto__nota">Sei senza rete: potrebbe non essere l'ultima versione.</p>}
          </div>
        </section>
      ) : (
        <Card><Empty title="Nessuna partita in calendario">Appena esce il calendario la trovi qui.</Empty></Card>
      )}

      {me?.injury?.active && (
        <div style={{ marginTop: 12 }}>
          <Alert level="info">
            Risulti infortunato{me.injury.expectedReturn ? `, rientro previsto ${fmtShort(me.injury.expectedReturn)}` : ''}.
            Senti lo staff prima di riprendere.
          </Alert>
        </div>
      )}
      {me && (suspendedIn(me).length > 0 || insight?.autoSuspendedIn?.length > 0) && <div style={{ marginTop: 12 }}><Alert level="warn">Risulti squalificato: i dettagli sono in «I miei numeri».</Alert></div>}
      {insight?.diffidaIn?.length > 0 && (
        <div style={{ marginTop: 12 }}><Alert level="warn">Sei in diffida in {insight.diffidaIn.map((k) => (k === 'coppa' ? 'Coppa Lombardia' : 'campionato')).join(' e ')}: alla prossima ammonizione salti una partita.</Alert></div>
      )}

      {/* ---------- quando si torna in campo ---------- */}
      <h2 className="sez">{nextMatch ? 'Poi' : 'Prossimi allenamenti'}</h2>
      <div className="lista">
        {trainings.map((e) => (
          <Riga key={e.id} icon="watch" title={`${capitalize(fmtDay(e.date))}, ${fmtTime(e.date)}`} sub={['Allenamento', e.venue, e.focus, e.notes].filter(Boolean).join(' · ')} />
        ))}
        {!trainings.length && <Riga icon="watch" title="Nessun allenamento in programma" />}
      </div>

      {/* ---------- come sto andando ---------- */}
      {pid && me && (
        <>
          <h2 className="sez">I miei numeri</h2>
          <button type="button" className="numeri" onClick={() => navigate('/io')}>
            <span><b>{s.appearances || 0}</b>presenze</span>
            <span><b>{s.minutes || 0}</b>minuti</span>
            <span><b>{insight.attended}/{insight.totalTrainings}</b>allenamenti</span>
            <Icon name="dx" size={20} />
          </button>
        </>
      )}

      {openMoney.length > 0 && (
        <>
          <h2 className="sez">Da versare</h2>
          <div className="lista">
            {openMoney.map((r) => <Riga key={r.id} icon="wallet" title={r.reason} sub={r.dueDate ? `Entro ${fmtShort(r.dueDate)}` : ''} tag={euro(r.amount)} tone="orange" onClick={() => navigate('/cassa')} />)}
          </div>
        </>
      )}

      {/* ---------- la squadra ---------- */}
      {(lastMatch || birthdays.length > 0) && (
        <>
          <h2 className="sez">La squadra</h2>
          <div className="lista">
            {lastMatch && (
              <Riga icon="flag" title={lastMatch.home === false ? `${lastMatch.opponent} ${lastMatch.scoreHome}-${lastMatch.scoreAway} ${club.clubName}` : `${club.clubName} ${lastMatch.scoreHome}-${lastMatch.scoreAway} ${lastMatch.opponent}`}
                sub={`Ultima gara, ${fmtShort(lastMatch.date)}`} onClick={() => navigate('/campionato')} />
            )}
            {birthdays.map(({ p, days }) => (
              <Riga key={p.id} icon="cake" title={`Compleanno di ${inNome(p.fullName)}`} sub={days === 0 ? 'Oggi' : days === 1 ? 'Domani' : `Fra ${days} giorni`} />
            ))}
          </div>
        </>
      )}

      <div style={{ marginTop: 16 }}><PushCard compact staff={false} titolo="Avvisami quando esce la lista" /></div>
    </>
  );
}
