import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useCollection, useDoc, useClub, visibleCallups, updateDocument, serverTimestamp, where, orderBy, limit } from '../lib/db';
import { Alert, Card, Button, Empty, Loading } from '../components/ui';
import Icon from '../components/Icon';
import { Riga } from '../components/Foglio';
import Settimana from '../components/Settimana';
import { fmtShort, fmtTime, fmtDay, toDate, dayIso, capitalize, euro } from '../lib/format';
import { nomeCorto, inNome } from '../lib/nomi';
import { leggiBozza, cambiata } from '../lib/bozza';
import { LIVE_STATUSES as PUBLISHED, callupFor } from '../lib/callup';
import { can } from '../lib/permissions';
import { buildInsights, squadAlerts } from '../lib/insights';
import { useStaffDiscipline, staffAlerts, ROLE_SHORT } from '../lib/staffDiscipline';
import { useCrl, sortCrl, CRL_TYPES, useAutoOpponent, useGirone } from '../lib/crl';
import { autoVisible, applyAuto, applyGirone, splitAbsent, formOf, outcome, sameTeam, gironeRow } from '../lib/scouting';
import { ourResult } from '../lib/gameStates';
import PushCard from '../components/PushCard';
import { useStatsUpgrade } from '../lib/useStatsUpgrade';
import { suspendedIn, COMPS, suspensionProposals, compBucket } from '../lib/discipline';

const DAY = 86400000;
// Chi sta in campo con la squadra: per loro la prima cosa è la seduta di oggi.
// La convocazione sta subito sotto, con il pulsante quando è il lavoro da fare; la
// scheda gara la vedono con il suo stato, non come compito.
const COACHES = ['head_coach', 'assistant_coach', 'gk_coach'];

/**
 * La Home dello staff, una per tutti i ruoli. Nell'ordine: la settimana, aperta
 * su oggi, cosa c'è da fare (con un pulsante solo), la prossima partita con lo stato di ogni passo,
 * chi non è disponibile, le novità. Ogni voce apre direttamente la gara o la
 * seduta giusta, e compare solo a chi può farci qualcosa.
 */
export default function Dashboard() {
  const { user } = useAuth();
  const { club } = useClub();
  const navigate = useNavigate();
  const role = user?.role;
  const staff = can(role, 'players.read');
  const coach = COACHES.includes(role);

  const nowTs = useMemo(() => new Date(), []);
  const now = nowTs.getTime();
  const today = dayIso(nowTs);
  const upcomingQ = useMemo(() => [where('date', '>=', nowTs), orderBy('date', 'asc'), limit(25)], [nowTs]);
  const pastQ = useMemo(() => [where('date', '<', nowTs), orderBy('date', 'desc'), limit(20)], [nowTs]);
  const { data: upcoming, loading } = useCollection('events', upcomingQ);
  const { data: pastEvents, loading: pastLoading } = useCollection('events', pastQ);
  const { data: players } = useCollection('players', useMemo(() => [where('active', '==', true)], []));

  const nextMatch = upcoming.find((e) => e.type === 'match');
  const lastMatch = pastEvents.find((e) => e.type === 'match');
  // Tutte le sedute passate senza presenze, non solo l'ultima: il preparatore le aspetta (stesse due settimane).
  const noAttendance = useMemo(() => pastEvents.filter((e) => e.type === 'training' && !e.cancelled && dayIso(e.date) !== today
    && now - toDate(e.date).getTime() < 14 * DAY && !(e.attendanceSummary?.total > 0)), [pastEvents, now, today]);

  // Convocazione della prossima partita e scheda dell'ultima.
  const callupQ = useMemo(() => [where('eventId', '==', nextMatch?.id || '-'), ...visibleCallups(role)], [nextMatch?.id, role]);
  const { data: nextCallups, ready, fromCache } = useCollection('callups', callupQ, staff && !!nextMatch, { metadata: true });
  // Come nel resto dell'app: l'ultima modificata, mai una annullata.
  const callup = useMemo(() => callupFor(nextCallups, nextMatch?.id, { drafts: true }), [nextCallups, nextMatch?.id]);
  // «Da preparare» si dice quando lo conferma il server, non perché il telefono non la conosce ancora.
  const callupReady = ready && (!fromCache || !!callup || navigator.onLine === false);
  const { data: lineup, ready: lineupReady } = useDoc('lineups', nextMatch?.id, can(role, 'lineup.read') && !!nextMatch);
  const { data: lastStats, ready: lastStatsReady } = useDoc('matchStats', lastMatch?.id, staff && !!lastMatch);
  const canAttend = can(role, 'attendance.write');

  // Quote e multe da incassare: solo a chi le può incassare. Al direttore
  // sportivo comparivano fra le cose da fare, ma lui le vede e basta.
  const collects = can(role, 'finance.write');
  const openQ = useMemo(() => [where('status', '==', 'aperto')], []);
  const { data: openFines } = useCollection('fines', openQ, collects);
  const { data: openPayments } = useCollection('payments', openQ, collects);
  // Chi si è registrato e aspetta: prima si scopriva solo aprendo le Impostazioni.
  const { data: inactive } = useCollection('users', useMemo(() => [where('active', '==', false)], []), can(role, 'users.manage'));
  const pending = useMemo(() => inactive.filter((u) => !u.revokedAt), [inactive]);

  const insights = useMemo(
    () => buildInsights({ players, club }),
    [players, club]
  );
  // Diffide e squalifiche della competizione della prossima partita: campionato e
  // coppa non fanno cumulo, e in amichevole non contano. Senza partite in programma: tutte.
  const nextBucket = nextMatch ? compBucket(nextMatch.competition || '') : null;
  const alerts = useMemo(() => squadAlerts(players, insights, nextBucket), [players, insights, nextBucket]);
  const injured = players.filter((p) => p.injury?.active);
  // Staff squalificato o in diffida: cartellini delle schede gara e comunicati CRL.
  const staffPeople = useStaffDiscipline({ club, enabled: staff });
  // Solo le competizioni con partite in programma: dopo l'eliminazione la coppa non è un avviso.
  const staffWatch = useMemo(
    () => (nextMatch ? staffAlerts(staffPeople, nextBucket, dayIso(nextMatch.date))
      : staffAlerts(staffPeople, null, null, [...new Set(upcoming.filter((e) => e.type === 'match').map((e) => compBucket(e.competition)))])),
    [staffPeople, upcoming, nextMatch, nextBucket]
  );

  // Statistiche contate con un metodo più vecchio: si ricalcolano da sole.
  useStatsUpgrade(players, role, club.season);

  const { data: autoOpp } = useAutoOpponent();
  // Classifica e risultati come nella scheda Avversari (girone, provvisorio compreso):
  // il file dell'avversario può essere di qualche giorno prima.
  const { data: girone } = useGirone();
  const opp = useMemo(() => (nextMatch && can(role, 'scouting.read') && autoVisible(autoOpp, nowTs) && sameTeam(autoOpp.next.opponent, nextMatch.opponent || '')
    ? applyGirone(applyAuto({ name: autoOpp.next.opponent }, autoOpp), girone) : null), [nextMatch, role, autoOpp, nowTs, girone]);
  const { data: crl } = useCrl();

  // Squalifiche lette nei comunicati CRL e non ancora confermate in app.
  const [ignored, setIgnored] = useState(() => { try { return JSON.parse(localStorage.getItem('sm-crl-ignored') || '[]'); } catch { return []; } });
  const crlSusp = useMemo(
    () => (can(role, 'players.write') ? suspensionProposals(crl?.items || [], players).filter((x) => !ignored.includes(x.source)) : []),
    [crl, players, role, ignored]
  );
  const ignore = (source) => {
    const next = [...ignored, source];
    setIgnored(next);
    try { localStorage.setItem('sm-crl-ignored', JSON.stringify(next)); } catch { /* ignorabile */ }
  };
  const confirmSuspension = async (x) => {
    try {
      await updateDocument('players', x.player.id, {
        suspensions: [...(x.player.suspensions || []), { comp: x.comp, games: x.games, fromDate: x.fromDate, source: x.source, note: x.item.doc || '', at: new Date().toISOString() }],
        updatedAt: serverTimestamp()
      });
    } catch (e) { /* l'errore compare dal salvataggio */ }
  };

  /* ---------- da fare: solo voci verificabili dai dati, dalla più urgente ---------- */
  const todo = useMemo(() => {
    const out = [];
    const casa = (e) => (e.home === false ? 'in trasferta' : 'in casa');
    // Le presenze di oggi non sono qui: stanno nella scheda del giorno, in cima.
    // Senza la scheda letta non si sa se è chiusa: meglio un attimo dopo che una voce sbagliata.
    if (lastMatch && !coach && lastStatsReady) {
      const ago = now - toDate(lastMatch.date).getTime();
      const senza = lastMatch.scoreHome == null;
      if (can(role, 'matchstats.write') && (senza || (ago < 10 * DAY && !lastStats?.closed))) {
        out.push({ key: 'scheda', big: 1, when: lastMatch.date, icon: 'edit', text: `Scheda gara, ${lastMatch.opponent}`, meta: 'Risultato, cambi, cartellini e gol', to: `/partite/${lastMatch.id}`, azione: lastStats ? 'Completa la scheda' : 'Compila la scheda' });
      } else if (senza && can(role, 'events.write')) {
        out.push({ key: 'risultato', big: 1, when: lastMatch.date, icon: 'flag', text: `Risultato, ${lastMatch.opponent}`, meta: capitalize(fmtDay(lastMatch.date)), to: `/evento/${lastMatch.id}?risultato=1`, azione: 'Inserisci il risultato' });
      }
    }
    if (nextMatch && !coach && callupReady && can(role, 'callup.draft')) {
      const until = toDate(nextMatch.date).getTime() - now;
      const voce = { key: 'convocazione', big: 2, when: nextMatch.date, icon: 'clip', urgent: until < 2 * DAY };
      if (callup?.status === 'da_revisionare') {
        // Passaggio di mano: chi l'ha preparata aspetta, chi la invia la vede in cima.
        if (callup.readyBy !== user?.uid && can(role, 'callup.share')) {
          out.push({ ...voce, urgent: true, text: `Convocazione pronta, ${nextMatch.opponent}`, meta: `Da ${callup.readyByName || 'il mister'} · ${(callup.players || []).length} convocati`, to: `/convocazioni/${callup.id}`, azione: 'Invia al gruppo' });
        }
      } else if (until < 4 * DAY && !callup) {
        out.push({ ...voce, text: `Convocazione, ${nextMatch.opponent}`, meta: `${capitalize(casa(nextMatch))} alle ${fmtTime(nextMatch.date)}, ${manca(until)}`, to: `/convocazioni/nuova?event=${nextMatch.id}`, azione: 'Prepara la convocazione' });
      } else if (until < 4 * DAY && !PUBLISHED.includes(callup.status)) {
        out.push({ ...voce, text: `Convocazione, ${nextMatch.opponent}`, meta: `Bozza con ${(callup.players || []).length} giocatori`, to: `/convocazioni/${callup.id}`, azione: 'Completa la convocazione' });
      }
    }
    if (pending.length) {
      out.push({ key: 'iscritti', icon: 'user', text: pending.length === 1 ? 'Nuovo iscritto da abilitare' : `${pending.length} iscritti da abilitare`,
        meta: pending.slice(0, 3).map((u) => u.name || u.email).join(', '), to: '/impostazioni' });
    }
    if (canAttend) {
      // Fino a quattro una per una, ognuna apre la sua; oltre, l'elenco.
      const mostra = noAttendance.length > 4 ? 3 : 4;
      noAttendance.slice(0, mostra).forEach((e) => out.push({ key: `p-${e.id}`, icon: 'watch', text: `Presenze di ${fmtShort(e.date)}`, meta: 'Ancora da segnare', to: `/presenze/${e.id}` }));
      if (noAttendance.length > mostra) out.push({ key: 'altre', icon: 'watch', text: `Altre ${noAttendance.length - mostra} sedute senza presenze`, meta: '', to: '/allenamenti' });
    }
    if (openPayments.length || openFines.length) {
      const total = [...openPayments, ...openFines].reduce((s, x) => s + (x.amount || 0), 0);
      const parts = [
        openPayments.length && `${openPayments.length} ${openPayments.length === 1 ? 'quota' : 'quote'}`,
        openFines.length && `${openFines.length} ${openFines.length === 1 ? 'multa' : 'multe'}`
      ].filter(Boolean);
      out.push({ key: 'cassa', icon: 'wallet', text: `${parts.join(' e ')} da incassare`, meta: euro(total), to: '/quote' });
    }
    return out;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastMatch, lastStats, lastStatsReady, nextMatch, callup, callupReady, noAttendance, openPayments, openFines, pending, role, canAttend, now]);
  // Il pulsante grande è uno: prima la partita giocata, poi quella da preparare.
  const main = todo.filter((t) => t.big).sort((a, b) => a.big - b.big)[0];
  const rows = todo.filter((t) => t !== main);

  /* ---------- novità: massimo quattro righe ---------- */
  const news = useMemo(() => {
    const out = [];
    // Il direttore sportivo ha l'ultimo risultato in cima alla pagina.
    if (role !== 'sporting_director' && lastMatch && lastMatch.scoreHome != null && now - toDate(lastMatch.date).getTime() < 7 * DAY) {
      const us = lastMatch.home === false ? lastMatch.scoreAway : lastMatch.scoreHome;
      const them = lastMatch.home === false ? lastMatch.scoreHome : lastMatch.scoreAway;
      out.push({ key: 'res', icon: 'flag', text: `${us > them ? 'Vinta' : us === them ? 'Pareggiata' : 'Persa'} ${us}-${them} con ${lastMatch.opponent}`, to: `/evento/${lastMatch.id}` });
    }
    const today = new Date(); today.setHours(0, 0, 0, 0);
    players.forEach((p) => {
      const b = toDate(p.birthDate);
      if (!b) return;
      const next = new Date(today.getFullYear(), b.getMonth(), b.getDate());
      if (next < today) next.setFullYear(today.getFullYear() + 1);
      const days = Math.round((next - today) / DAY);
      if (days <= 7) out.push({ key: `bd-${p.id}`, icon: 'cake', days, text: `${inNome(p.fullName)} compie ${next.getFullYear() - b.getFullYear()} anni ${days === 0 ? 'oggi' : days === 1 ? 'domani' : `fra ${days} giorni`}` });
    });
    if (can(role, 'scouting.read')) {
      const since = new Date(now - 7 * DAY).toISOString().slice(0, 10);
      sortCrl(crl?.items || [])
        // Classifica e risultati del Settimo sono già altrove: dal CRL tengo il resto.
        .filter((i) => (i.date || '') >= since && !['classifica', 'risultato'].includes(i.type))
        .slice(0, 2)
        .forEach((i) => out.push({ key: i.id, icon: CRL_TYPES[i.type]?.icon || 'doc', text: i.text, to: '/comunicati' }));
    }
    return out.slice(0, 4);
  }, [lastMatch, players, crl, role, now]);

  if (loading || pastLoading) return <Loading />;

  const ours = role === 'sporting_director' ? gironeRow(girone, club.clubName) : null;
  const lastPlayed = pastEvents.find((e) => e.type === 'match' && e.scoreHome != null);
  const called = callup && (PUBLISHED.includes(callup.status) || can(role, 'callup.draft')) ? callup : null;
  // Per chi allena, nella settimana della gara la convocazione sta subito sotto la
  // seduta: più in basso finiva sotto il menu proprio il sabato. È il pulsante rosso
  // quando manca poco e le presenze di oggi non aspettano.
  const fraQuanto = nextMatch ? toDate(nextMatch.date).getTime() - now : Infinity;
  const inPrimoPiano = coach && callupReady && can(role, 'callup.draft') && fraQuanto < 7 * DAY;
  const tenuta = called && leggiBozza(`convocazione:${called.id}`);
  const nonMandata = !!tenuta && ['da_revisionare', ...PUBLISHED].includes(called.status) && tenuta.version === (called.version || 0) && cambiata(tenuta, called);
  const presenzeOggi = canAttend && [...pastEvents, ...upcoming].some((e) => e.type === 'training' && !e.cancelled && dayIso(e.date) === today && !(e.attendanceSummary?.total > 0));
  const daFinire = !called || called.status === 'bozza' || nonMandata;
  const convocazioneRossa = inPrimoPiano && daFinire && fraQuanto < 4 * DAY && !presenzeOggi;
  const apriConvocazione = () => navigate(called ? `/convocazioni/${called.id}` : `/convocazioni/nuova?event=${nextMatch.id}`);
  const statoConvocazione = nonMandata ? 'Modifiche non ancora mandate' : called ? CALLUP_SUB[called.status] || '' : '';
  const inLineup = (lineup?.starters || []).length;
  const matchDay = nextMatch && `${capitalize(fmtDay(nextMatch.date))}, ${fmtTime(nextMatch.date)}`;

  // Chi non c'è per la prossima gara, una riga per persona; i diffidati insieme.
  const out = [
    // Campionato e coppa non fanno cumulo: l'etichetta dice dove vale.
    ...alerts.squalificati.map((p) => ({ key: `s-${p.id}`, name: nomeCorto(p.fullName), sub: `Squalificato${compTag([...new Set([...suspendedIn(p), ...(insights[p.id]?.autoSuspendedIn || [])])])}`, tone: 'red', tag: 'fuori', to: '/rosa' })),
    ...staffWatch.squalificati.map(({ person, list }) => ({ key: `ss-${person.name}`, name: person.name, sub: `${capitalize(ROLE_SHORT[person.role] || 'staff')} squalificato${list.some((s) => s.comp == null) ? '' : compTag([...new Set(list.map((s) => s.comp))])}`, tone: 'red', tag: 'fuori', to: '/statistiche' })),
    ...injured.map((p) => ({ key: `i-${p.id}`, name: nomeCorto(p.fullName), sub: p.injury.expectedReturn ? `Rientro previsto ${fmtShort(p.injury.expectedReturn)}` : '', tone: 'purple', tag: 'infortunato', to: '/rosa' }))
  ];
  const diffidati = [
    ...alerts.diffidati.map((p) => `${nomeCorto(p.fullName)}${compTag(insights[p.id]?.diffidaIn || [], true)}`),
    ...staffWatch.diffidati.map(({ person, comps }) => `${person.name} (${ROLE_SHORT[person.role] || 'staff'})${compTag(comps, true)}`)
  ];

  return (
    <>
      {/* Direttore sportivo: come va la squadra, a colpo d'occhio. */}
      {role === 'sporting_director' && (ours || lastPlayed) && (
        <>
          <h2 className="sez">Come va</h2>
          <div className="lista">
            {ours && <Riga icon="cup" title={`${ours.pos}° con ${ours.pts} punti`} sub={`${ours.g} giocate · ${ours.v} vinte, ${ours.n} pari, ${ours.p} perse`} onClick={() => navigate('/campionato')} />}
            {lastPlayed && <Riga icon="flag" title={lastPlayed.home === false ? `${lastPlayed.opponent} ${lastPlayed.scoreHome}-${lastPlayed.scoreAway} ${club.clubName}` : `${club.clubName} ${lastPlayed.scoreHome}-${lastPlayed.scoreAway} ${lastPlayed.opponent}`}
              sub={`Ultima gara, ${fmtShort(lastPlayed.date)}`} tag={ESITO[ourResult(lastPlayed)?.pts]?.[0]} tone={ESITO[ourResult(lastPlayed)?.pts]?.[1]} onClick={() => navigate(`/evento/${lastPlayed.id}`)} />}
          </div>
        </>
      )}

      {/* Aperta su oggi: per chi sta in campo le presenze restano a un tocco. */}
      <Settimana events={[...pastEvents, ...upcoming]} now={nowTs} clubName={club.clubName} canAttend={canAttend} staff={staff} principale={!main && !convocazioneRossa} onOpen={navigate} />

      {inPrimoPiano && (convocazioneRossa ? (
        <button type="button" className="azione primopiano" onClick={apriConvocazione}>
          <span><b>{nonMandata ? 'Aggiorna la convocazione' : called ? 'Completa la convocazione' : 'Prepara la convocazione'}</b><small>{nextMatch.opponent}, {fmtShort(nextMatch.date)}{called ? `. ${statoConvocazione}, ${(called.players || []).length} giocatori` : ` alle ${fmtTime(nextMatch.date)}`}</small></span>
          <span className="azione__freccia"><Icon name="dx" size={22} /></span>
        </button>
      ) : (
        <div className="lista primopiano">
          <Riga icon="clip" title="Convocazione" sub={[`${nextMatch.opponent}, ${fmtShort(nextMatch.date)}`, statoConvocazione].filter(Boolean).join(' · ')}
            tag={called ? `${(called.players || []).length} giocatori` : 'da preparare'} tone={called && !nonMandata && PUBLISHED.includes(called.status) ? 'green' : 'orange'} onClick={apriConvocazione} />
        </div>
      ))}

      {todo.length > 0 && (
        <>
          <h2 className="sez">Da fare</h2>
          {main && (
            <button type="button" className="azione" onClick={() => navigate(main.to)}>
              <span><b>{main.azione}</b><small>{main.text.replace(/^[^,]+, /, '')}, {fmtShort(main.when)}. {main.meta}</small></span>
              <span className="azione__freccia"><Icon name="dx" size={22} /></span>
            </button>
          )}
          {rows.length > 0 && <div className="lista">{rows.map((t) => <Riga key={t.key} icon={t.icon} title={t.text} sub={t.meta} onClick={() => navigate(t.to)} />)}</div>}
        </>
      )}

      {nextMatch ? (
        <>
          <h2 className="sez">{matchDay}</h2>
          <div className="lista">
            <Riga icon="ball" title={`${nextMatch.opponent}, ${nextMatch.home === false ? 'in trasferta' : 'in casa'}`}
              sub={[nextMatch.meetingTime && `Ritrovo ${fmtTime(nextMatch.meetingTime)}`, nextMatch.home === false && nextMatch.venue, nextMatch.competition].filter(Boolean).join(' · ')}
              onClick={staff ? () => navigate(`/evento/${nextMatch.id}`) : null} />
            {opp && <OpponentRow opp={opp} name={nextMatch.opponent} onClick={() => navigate(`/avversari?nome=${encodeURIComponent(nextMatch.opponent)}`)} />}
            {staff && callupReady && !inPrimoPiano && (
              <Riga icon="clip" title="Convocazione" sub={called ? CALLUP_SUB[called.status] || '' : ''}
                tag={called ? `${(called.players || []).length} giocatori` : 'da preparare'} tone={called && PUBLISHED.includes(called.status) ? 'green' : 'orange'}
                onClick={called ? () => navigate(`/convocazioni/${called.id}`) : can(role, 'callup.draft') ? () => navigate(`/convocazioni/nuova?event=${nextMatch.id}`) : null} />
            )}
            {can(role, 'lineup.read') && lineupReady && (
              <Riga icon="users" title="Formazione" sub={lineup?.ready ? `Pronta, da ${lineup.ready.byName || 'il mister'}` : ''}
                tag={inLineup === 11 ? '11 titolari' : inLineup ? `${inLineup} su 11` : 'da fare'} tone={inLineup === 11 ? 'green' : 'orange'}
                onClick={can(role, 'lineup.write') || inLineup ? () => navigate(`/formazioni?event=${nextMatch.id}`) : null} />
            )}
          </div>
        </>
      ) : (
        <Card>
          <Empty title="Nessuna partita in calendario"
            action={can(role, 'events.write') && <Button variant="secondary" onClick={() => navigate('/partite')}>Aggiungi una partita</Button>}>
            Con il calendario partono convocazioni e promemoria.
          </Empty>
        </Card>
      )}

      {staff && (out.length > 0 || diffidati.length > 0 || alerts.dimenticati.length > 0 || crlSusp.length > 0) && (
        <>
          <h2 className="sez">Da sapere</h2>
          {crlSusp.map((x) => (
            <Alert key={x.source} level="error">
              <b>{x.item.doc}</b>: {x.player ? x.player.fullName : x.name} squalificato {x.games} {x.games === 1 ? 'giornata' : 'giornate'} in {COMPS[x.comp].label}
              {!x.player && <div>Nome non trovato in rosa: controlla e segnalo a mano dalla scheda giocatore.</div>}
              <div className="btnrow" style={{ marginTop: 8 }}>
                {x.player && <Button size="sm" variant="secondary" onClick={() => confirmSuspension(x)}>Conferma</Button>}
                <Button size="sm" variant="ghost" onClick={() => ignore(x.source)}>Ignora</Button>
              </div>
            </Alert>
          ))}
          <div className="lista">
            {out.map((w) => <Riga key={w.key} title={w.name} sub={w.sub} tag={w.tag} tone={w.tone} onClick={() => navigate(w.to)} />)}
            {diffidati.length > 0 && <Riga title={diffidati.join(', ')} sub="Alla prossima ammonizione saltano una gara" tag="in diffida" tone="orange" />}
            {alerts.dimenticati.length > 0 && <Riga title={alerts.dimenticati.map((p) => nomeCorto(p.fullName)).join(', ')} sub="Si allenano ma non giocano da tempo" />}
          </div>
        </>
      )}

      {news.length > 0 && (
        <>
          <h2 className="sez">Novità</h2>
          <div className="lista">{news.map((n) => <Riga key={n.key} icon={n.icon} title={n.text} onClick={n.to ? () => navigate(n.to) : null} />)}</div>
        </>
      )}

      <div style={{ marginTop: 16 }}><PushCard compact staff={role !== 'sporting_director'} /></div>
    </>
  );
}

const ESITO = { 3: ['vinta', 'green'], 1: ['pari', 'grey'], 0: ['persa', 'red'] };
const CALLUP_SUB = { bozza: 'Bozza', da_revisionare: 'Pronta da inviare', pubblicata: 'Inviata', condivisa: 'Già sul gruppo' };

/** Quanto manca, in parole: «domani», «fra 3 giorni». */
function manca(ms) {
  const h = Math.max(0, Math.round(ms / 3600000));
  if (h < 24) return h <= 1 ? 'fra un\'ora' : `fra ${h} ore`;
  const d = Math.round(h / 24);
  return d === 1 ? 'fra un giorno' : `fra ${d} giorni`;
}

/** « in coppa» / « in campionato»; vuoto se vale ovunque (squalifica) o se non serve. */
function compTag(list = [], always = false) {
  if (!list.length || (!always && list.length > 1)) return '';
  return always ? ` (${list.map((b) => COMPS[b]?.short || b).join(' e ')})` : ` in ${list.map((b) => (b === 'coppa' ? 'Coppa' : 'campionato')).join(' e ')}`;
}

/** Com'è messo l'avversario: con il nome, altrimenti «10°, 18 punti» sembrava la nostra classifica. */
function OpponentRow({ opp, name, onClick }) {
  const st = opp.standing || {};
  const f = formOf(opp.results || [], 3);
  const absent = splitAbsent(opp.suspended);
  const sub = [
    f.played && `ultime ${f.list.map(outcome).join(' ')}`,
    absent.out.length && `${absent.out.length} ${absent.out.length === 1 ? 'assente' : 'assenti'}`,
    absent.diffidati.length && `${absent.diffidati.length} in diffida`
  ].filter(Boolean).join(' · ');
  if (st.pos == null && !sub) return null;
  return <Riga icon="search" title={st.pos != null ? `${name} è ${st.pos}° con ${st.pts} punti` : name} sub={sub} onClick={onClick} />;
}
