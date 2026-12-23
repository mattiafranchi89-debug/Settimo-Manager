import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useCollection, useClub, where, orderBy, limit } from '../lib/db';
import { Card, Kpi, Button, Badge, Empty, Loading, Alert } from '../components/ui';
import { fmtShort, fmtTime, fmtDateTime, countdown, toDate, capitalize, fmtLong, euro, CALLUP_STATUS } from '../lib/format';
import { can } from '../lib/permissions';
import { buildInsights, squadAlerts } from '../lib/insights';
import { useStatsUpgrade } from '../lib/useStatsUpgrade';
import { useStaffDiscipline, staffAlerts, dayIso } from '../lib/staffDiscipline';
import { compBucket } from '../lib/discipline';
import { staffAlertText } from '../components/Discipline';

/**
 * Dashboard com'era al 9 ottobre 2026, per chi usa l'esperienza classica
 * (vedi CLASSIC_UX_ROLES). Unici adattamenti: diffide/squalifiche con le
 * regole attuali e le sedute annullate non contano come prossimo allenamento.
 */
export default function DashboardClassica() {
  const { user } = useAuth();
  const { club } = useClub();
  const navigate = useNavigate();
  const staff = can(user?.role, 'players.read');

  const nowTs = useMemo(() => new Date(), []);
  const upcomingQ = useMemo(() => [where('date', '>=', nowTs), orderBy('date', 'asc'), limit(25)], [nowTs]);
  const pastQ = useMemo(() => [where('date', '<', nowTs), orderBy('date', 'desc'), limit(20)], [nowTs]);

  const { data: upcoming, loading } = useCollection('events', upcomingQ);
  const { data: pastEvents } = useCollection('events', pastQ);
  const lastMatch = useMemo(() => pastEvents.filter((e) => e.type === 'match').slice(0, 1), [pastEvents]);
  const { data: players } = useCollection('players', useMemo(() => [where('active', '==', true)], []));

  const nextMatch = upcoming.find((e) => e.type === 'match');
  const nextTraining = upcoming.find((e) => e.type === 'training' && !e.cancelled);

  const finesQ = useMemo(() => [where('status', '==', 'aperto')], []);
  const seesFinance = can(user?.role, 'finance.read');
  const { data: openFines } = useCollection('fines', finesQ, seesFinance);
  const { data: openPayments } = useCollection('payments', finesQ, seesFinance);

  const injured = players.filter((p) => p.injury?.active).length;

  const insights = useMemo(
    () => buildInsights({ players, club }),
    [players, club]
  );
  // Diffide e squalifiche della competizione della prossima partita: campionato e
  // coppa non fanno cumulo, e in amichevole non contano. Senza partite in programma: tutte.
  const nextBucket = nextMatch ? compBucket(nextMatch.competition || '') : null;
  const alerts = useMemo(() => squadAlerts(players, insights, nextBucket), [players, insights, nextBucket]);
  useStatsUpgrade(players, user?.role, club.season);
  const staffPeople = useStaffDiscipline({ club, enabled: staff });
  // Solo le competizioni con partite in programma: dopo l'eliminazione la coppa non è un avviso.
  const staffWatch = useMemo(
    () => (nextMatch ? staffAlerts(staffPeople, nextBucket, dayIso(nextMatch.date))
      : staffAlerts(staffPeople, null, null, [...new Set(upcoming.filter((e) => e.type === 'match').map((e) => compBucket(e.competition)))])),
    [staffPeople, upcoming, nextMatch, nextBucket]
  );

  // Compleanni nei prossimi sette giorni: piccola cosa, fa gruppo.
  const birthdays = useMemo(() => {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    return players.map((p) => {
      const b = toDate(p.birthDate);
      if (!b) return null;
      const next = new Date(today.getFullYear(), b.getMonth(), b.getDate());
      if (next < today) next.setFullYear(today.getFullYear() + 1);
      const days = Math.round((next - today) / 86400000);
      return days <= 7 ? { p, days, age: next.getFullYear() - b.getFullYear() } : null;
    }).filter(Boolean).sort((a, b) => a.days - b.days);
  }, [players]);

  const { data: callups } = useCollection('callups', useMemo(() => [orderBy('matchDate', 'desc'), limit(1)], []), staff);

  const lastCallup = callups[0];

  if (loading) return <Loading />;

  return (
    <>
      <div className="pagehead">
        <div>
          <h1>Ciao, {(user?.name || '').split(' ')[0]}</h1>
          <p>{club.teamName} · {club.season}</p>
        </div>
      </div>

      {nextMatch ? (
        <Card className="card" title="Prossima partita" action={<Badge tone="red">{countdown(nextMatch.date)}</Badge>}>
          <div style={{ fontFamily: 'var(--display)', fontSize: 'var(--fs-head)', fontWeight: 700 }}>
            {nextMatch.home === false ? `${nextMatch.opponent} — ${club.clubName}` : `${club.clubName} — ${nextMatch.opponent}`}
          </div>
          <div style={{ color: 'var(--muted)', fontSize: 'var(--fs-small)', marginTop: 2 }}>
            {capitalize(fmtLong(nextMatch.date))} · {fmtTime(nextMatch.date)} · {nextMatch.competition}
          </div>
          <div style={{ fontSize: 'var(--fs-small)', marginTop: 6 }}>📍 {nextMatch.venue || club.homeStadium}</div>
          {nextMatch.meetingTime && <div style={{ fontSize: 'var(--fs-small)' }}>⏰ Ritrovo {fmtTime(nextMatch.meetingTime)}</div>}
          {can(user?.role, 'callup.draft') && (
            <div className="btnrow" style={{ marginTop: 12 }}>
              <Button onClick={() => navigate(`/convocazioni/nuova?event=${nextMatch.id}`)}>Prepara convocazione</Button>
              <Button variant="secondary" onClick={() => navigate('/campionato')}>Campionato</Button>
            </div>
          )}
        </Card>
      ) : (
        <Card>
          <Empty title="Nessuna partita in calendario"
            action={can(user?.role, 'events.write') && <Button onClick={() => navigate('/partite')}>Aggiungi partita</Button>}>
            Inserisci il calendario per attivare le convocazioni.
          </Empty>
        </Card>
      )}

      {staff && (
        <>
          <h2 style={{ marginTop: 20 }}>Rosa</h2>
          <div className="grid grid--kpi">
            <Kpi value={players.length} label="Giocatori in rosa" accent />
            <Kpi value={players.filter((p) => p.position === 'POR').length} label="Portieri" />
            <Kpi value={injured} label="Infortunati" tone={injured ? 'red' : undefined} />
            {/* Come in Calendario ma senza le annullate; la lettura si ferma a 25. */}
            <Kpi value={upcoming.length >= 25 ? '25+' : upcoming.filter((e) => !e.cancelled).length} label="Impegni in programma" />
          </div>
          {injured > 0 && <Alert level="warn">{injured} giocatori risultano infortunati: verifica prima di convocarli.</Alert>}
          {alerts.squalificati.length > 0 && (
            <Alert level="error">Squalificati per la prossima partita: {alerts.squalificati.map((p) => p.fullName).join(', ')}.</Alert>
          )}
          {alerts.diffidati.length > 0 && (
            <Alert level="warn">In diffida{nextBucket === 'coppa' ? ' in Coppa' : nextBucket === 'campionato' ? ' in campionato' : ''}: {alerts.diffidati.map((p) => p.fullName).join(', ')} — alla prossima ammonizione saltano una gara.</Alert>
          )}
          {staffWatch.squalificati.length > 0 && (
            <Alert level="error">Staff squalificato: {staffAlertText(staffWatch.squalificati)}.</Alert>
          )}
          {staffWatch.diffidati.length > 0 && (
            <Alert level="warn">Staff in diffida: {staffWatch.diffidati.map(({ person, comps }) => `${person.name} (${comps.map((c) => (c === 'coppa' ? 'coppa' : 'campionato')).join(' e ')})`).join(', ')} — alla prossima ammonizione salta una gara.</Alert>
          )}
          {alerts.dimenticati.length > 0 && (
            <Alert level="info">Si allenano ma non giocano da tempo: {alerts.dimenticati.map((p) => p.fullName).join(', ')}.</Alert>
          )}
        </>
      )}

      {birthdays.length > 0 && (
        <Card title="🎂 Compleanni">
          <div className="plist">
            {birthdays.map(({ p, days, age }) => (
              <div key={p.id} className="prow">
                <span className="prow__body">
                  <span className="prow__name">{p.fullName}</span>
                  <span className="prow__meta"><span>{days === 0 ? 'Oggi' : days === 1 ? 'Domani' : `Fra ${days} giorni`} · compie {age} anni</span></span>
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}

      <div className="grid grid--2" style={{ marginTop: 16 }}>
        <Card title="Prossimo allenamento">
          {nextTraining ? (
            <>
              <div style={{ fontWeight: 600 }}>{capitalize(fmtLong(nextTraining.date))}</div>
              <div style={{ color: 'var(--muted)', fontSize: 'var(--fs-small)' }}>{fmtTime(nextTraining.date)} · {nextTraining.venue}</div>
              {nextTraining.focus && <div style={{ marginTop: 6, fontSize: 'var(--fs-small)' }}>🎯 {nextTraining.focus}</div>}
              <div className="btnrow" style={{ marginTop: 10 }}>
                <Button variant="secondary" size="sm" onClick={() => navigate('/allenamenti')}>Registra presenze</Button>
              </div>
            </>
          ) : <Empty title="Nessuna seduta programmata">Il gruppo si allena tre volte a settimana: pianifica la prossima.</Empty>}
        </Card>

        <Card title="Ultimo risultato">
          {lastMatch[0] ? (
            <>
              <div style={{ fontWeight: 600 }}>
                {lastMatch[0].home === false ? lastMatch[0].opponent : club.clubName} {lastMatch[0].scoreHome ?? '-'} – {lastMatch[0].scoreAway ?? '-'} {lastMatch[0].home === false ? club.clubName : lastMatch[0].opponent}
              </div>
              <div style={{ color: 'var(--muted)', fontSize: 'var(--fs-small)' }}>{fmtShort(lastMatch[0].date)} · {lastMatch[0].competition}</div>
              {lastMatch[0].scoreHome == null && <Alert level="info">Risultato non ancora registrato.</Alert>}
            </>
          ) : <Empty title="Nessuna partita giocata" />}
        </Card>
      </div>

      {staff && lastCallup && (
        <Card title="Ultima convocazione" className="card" action={<Badge tone={lastCallup.status === 'pubblicata' || lastCallup.status === 'condivisa' ? 'green' : 'grey'}>{CALLUP_STATUS[lastCallup.status] || lastCallup.status}</Badge>}>
          <div className="spread">
            <div>
              <div style={{ fontWeight: 600 }}>vs {lastCallup.opponent}</div>
              <small>{fmtDateTime(lastCallup.matchDate)} · {(lastCallup.players || []).length} convocati</small>
            </div>
            <Button size="sm" variant="secondary" onClick={() => navigate(`/convocazioni/${lastCallup.id}`)}>Apri</Button>
          </div>
        </Card>
      )}

      {can(user?.role, 'finance.read') && (openFines.length > 0 || openPayments.length > 0) && (
        <Card title="Quote e multe aperte">
          <div className="grid grid--kpi">
            <Kpi value={openPayments.length} label="Quote da incassare" />
            <Kpi value={euro(openPayments.reduce((s, p) => s + (p.amount || 0), 0))} label="Totale quote" />
            <Kpi value={openFines.length} label="Multe aperte" />
            <Kpi value={euro(openFines.reduce((s, f) => s + (f.amount || 0), 0))} label="Totale multe" />
          </div>
        </Card>
      )}
    </>
  );
}
