import { useMemo, useState } from 'react';
import { useAuth } from '../lib/auth';
import { useCollection, where, orderBy, limit } from '../lib/db';
import { Loading } from '../components/ui';
import { Riga } from '../components/Foglio';
import CaricoSheet from '../components/CaricoSheet';
import PushCard, { TRAINER_PUSH } from '../components/PushCard';
import { fmtShort, fmtDay, fmtTime, capitalize, toDate } from '../lib/format';
import { loadable, presentIds } from '../lib/srpe';

const DAY = 86400000;

/**
 * Home del preparatore atletico: il carico da compilare, il prossimo
 * allenamento e il giorno della prossima gara (per programmare la settimana).
 * Nient'altro della squadra: niente convocazioni, avversari, rosa o statistiche.
 */
export default function HomePreparatore() {
  const { user } = useAuth();
  const [voting, setVoting] = useState(null);
  const nowTs = useMemo(() => new Date(), []);
  const now = nowTs.getTime();

  const upcomingQ = useMemo(() => [where('date', '>=', nowTs), orderBy('date', 'asc'), limit(25)], [nowTs]);
  const pastQ = useMemo(() => [where('date', '<', nowTs), orderBy('date', 'desc'), limit(20)], [nowTs]);
  // Le ultime due settimane, come «Da compilare» in Carico: con sette giorni la
  // Home diceva «nessun RPE da compilare» e Carico ne elencava ancora.
  const loadQ = useMemo(() => [where('date', '>=', new Date(now - 14 * DAY))], [now]);
  const { data: upcoming, loading } = useCollection('events', upcomingQ);
  const { data: past } = useCollection('events', pastQ);
  const { data: loads, loading: loadsLoading } = useCollection('trainingLoad', loadQ);

  const nextTraining = upcoming.find((e) => e.type === 'training' && !e.cancelled);
  const nextMatch = upcoming.find((e) => e.type === 'match' && !e.cancelled);
  const recent = past.filter((e) => e.type === 'training' && !e.cancelled && now - toDate(e.date).getTime() < 14 * DAY);
  const loadOf = new Map(loads.map((l) => [l.eventId || l.id, l]));
  // Sedute recenti con le presenze ma senza tutti i voti; e quelle che aspettano le presenze.
  const missing = recent.filter((e) => loadable(e) && presentIds(e).some((pid) => loadOf.get(e.id)?.players?.[pid]?.rpe == null));
  const waiting = recent.filter((e) => !loadable(e));

  if (loading) return <Loading />;
  const days = nextMatch ? Math.round((new Date(toDate(nextMatch.date)).setHours(0, 0, 0, 0) - new Date(nowTs).setHours(0, 0, 0, 0)) / DAY) : null;

  const votes = (e) => presentIds(e).filter((pid) => loadOf.get(e.id)?.players?.[pid]?.rpe != null).length;

  return (
    <>
      <h1 className="solo-lettori">Home</h1>
      <h2 className="sez">Da fare</h2>
      <div className="lista">
        {/* Ogni voce apre i voti di quella seduta, non un altro elenco. */}
        {!loadsLoading && missing.map((e) => (
          <Riga key={e.id} icon="trend" title={`Voti RPE di ${fmtShort(e.date)}`} sub={`${votes(e)} su ${presentIds(e).length} presenti`} onClick={() => setVoting(e)} />
        ))}
        {!loadsLoading && !missing.length && <Riga icon="ok" title="Nessun voto da raccogliere" />}
        {waiting.length > 0 && <Riga icon="clock" title="In attesa delle presenze del mister" sub={waiting.map((e) => fmtShort(e.date)).join(', ')} />}
      </div>

      <h2 className="sez">Prossimi impegni</h2>
      <div className="lista">
        {nextTraining ? <Riga icon="watch" title={`${capitalize(fmtDay(nextTraining.date))}, ${fmtTime(nextTraining.date)}`} sub={['Allenamento', nextTraining.venue, nextTraining.focus].filter(Boolean).join(' · ')} />
          : <Riga icon="watch" title="Nessun allenamento in calendario" />}
        {nextMatch && <Riga icon="ball" title={`${capitalize(fmtDay(nextMatch.date))}, ${fmtTime(nextMatch.date)}`} sub="Prossima gara" tag={days === 0 ? 'oggi' : `MD-${days}`} />}
      </div>

      <div style={{ marginTop: 16 }}><PushCard compact staff={false} text={TRAINER_PUSH} /></div>
      {voting && <CaricoSheet session={recent.find((e) => e.id === voting.id) || voting} user={user} onClose={() => setVoting(null)} />}
    </>
  );
}
