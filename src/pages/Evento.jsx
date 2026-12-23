import { useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useCollection, useDoc, useClub, visibleCallups, updateDocument, serverTimestamp, where } from '../lib/db';
import { Card, Button, Badge, Empty, Loading, useToast, Alert, Input } from '../components/ui';
import Icon from '../components/Icon';
import { Riga } from '../components/Foglio';
import EliminaSeduta from '../components/EliminaSeduta';
import { useTestata } from '../lib/testata';
import { capitalize, fmtDay, fmtTime, toDate, toInputValue, CALLUP_STATUS } from '../lib/format';
import { can } from '../lib/permissions';
import { LIVE_STATUSES as PUBLISHED, callupFor, buildTrainingMessage, copyText } from '../lib/callup';
import { ResultForm, MatchForm, EliminaPartita, matchPayload, toForm } from './Partite';
import { useFixtures, fixtureFor } from '../lib/fixtures';
import CaricoSheet from '../components/CaricoSheet';
import { loadable } from '../lib/srpe';
import { dayKey } from '../lib/trainings';
import { refreshActiveStats } from '../lib/stats';
import { noteId, saveResult } from '../lib/matchNote';
import { errorText } from './Rosa';


/**
 * Scheda di un impegno: tutto ciò che riguarda una partita (o un
 * allenamento) in una pagina sola, nell'ordine in cui serve.
 * Prima: avversario, convocazione, formazione. Dopo: risultato, scheda gara.
 */
export default function Evento() {
  const { id } = useParams();
  const { data: ev, loading } = useDoc('events', id);

  if (loading) return <Loading />;
  if (!ev) return <Card><Empty title="Impegno non trovato">Potrebbe essere stato eliminato.</Empty></Card>;
  return ev.type === 'training' ? <Training ev={ev} /> : <Match ev={ev} />;
}

function Match({ ev }) {
  const { user } = useAuth();
  const { club } = useClub();
  const navigate = useNavigate();
  const toast = useToast();
  const role = user?.role;
  // «Risultato» fra le cose da fare porta qui con il modulo già aperto.
  const [params, setParams] = useSearchParams();
  const [editingResult, setEditingResult] = useState(params.get('risultato') === '1' && can(role, 'events.write'));
  const closeResult = () => { setEditingResult(false); if (params.get('risultato')) setParams({}, { replace: true }); };
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const fixtures = useFixtures()?.fixtures || [];
  useTestata('Partita', `${capitalize(fmtDay(ev.date))}, ${fmtTime(ev.date)}`, { indietro: '/calendario' });

  const callupQ = useMemo(() => [where('eventId', '==', ev.id), ...visibleCallups(role)], [ev.id, role]);
  const { data: callups } = useCollection('callups', callupQ);
  // La stessa regola del resto dell'app: l'ultima modificata, mai una annullata.
  const callup = useMemo(() => callupFor(callups, ev.id, { drafts: true }), [callups, ev.id]);
  const { data: lineup } = useDoc('lineups', ev.id);
  const { data: stats } = useDoc('matchStats', ev.id);
  const { data: note } = useDoc('matchFiles', noteId(ev.id));

  const date = toDate(ev.date);
  const past = date && date < new Date();
  const hasScore = ev.scoreHome != null && ev.scoreAway != null;
  const us = ev.home === false ? ev.scoreAway : ev.scoreHome;
  const them = ev.home === false ? ev.scoreHome : ev.scoreAway;
  const published = callup && PUBLISHED.includes(callup.status);

  const callupStep = () => {
    if (callup) {
      return { tag: CALLUP_STATUS[callup.status] || callup.status, tone: published ? 'green' : 'orange',
        sub: `${(callup.players || []).length} giocatori`, onClick: () => navigate(`/convocazioni/${callup.id}`) };
    }
    return { tag: 'Da fare', tone: 'orange', sub: 'Scegli i convocati e invia il messaggio',
      onClick: can(role, 'callup.draft') ? () => navigate(`/convocazioni/nuova?event=${ev.id}`) : null };
  };
  const c = callupStep();

  return (
    <>
      <Card>
        <div className="spread" style={{ alignItems: 'flex-start' }}>
          <h2 style={{ margin: 0 }}>{ev.home === false ? `${ev.opponent} — ${club.clubName}` : `${club.clubName} — ${ev.opponent}`}</h2>
          {/* Nell'ordine del titolo (casa — trasferta), come in Partite e Calendario. */}
          {hasScore && <Badge tone={us > them ? 'green' : us === them ? 'grey' : 'red'}>{ev.scoreHome}-{ev.scoreAway}</Badge>}
        </div>
        <div style={{ color: 'var(--muted)', marginBottom: 8 }}>{ev.competition}</div>
        {ev.meetingTime && <div><Icon name="clock" size={20} inline /> Ritrovo {fmtTime(ev.meetingTime)}</div>}
        <div><Icon name="pin" size={20} inline /> {ev.venue || club.homeStadium}{ev.venueAddress ? `, ${ev.venueAddress}` : ''}</div>
        <div className="btnrow" style={{ marginTop: 12 }}>
          {(ev.venueAddress || ev.venue) && (
            <Button icon="map" size="sm" variant="secondary" as="a" target="_blank" rel="noopener noreferrer"
              href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(ev.venueAddress || ev.venue)}`}>Mappa</Button>
          )}
          {can(role, 'events.write') && <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>Modifica</Button>}
        </div>
      </Card>

      <h2 className="sez">Prima della partita</h2>
      <div className="lista">
        {can(role, 'scouting.read') && (
          <Riga icon="search" title="Avversario" sub="Classifica, forma, rosa, squalificati, note"
            onClick={() => navigate(`/avversari?nome=${encodeURIComponent(ev.opponent)}`)} />
        )}
        <Riga icon="clip" title="Convocazione" {...c} />
        <Riga icon="ball" title="Formazione"
          tag={lineup ? (lineup.module || 'Salvata') : 'Da fare'} tone={lineup ? 'green' : 'grey'}
          sub={lineup ? 'Titolari e panchina' : 'Dopo la convocazione'}
          onClick={can(role, 'lineup.write') || (lineup && can(role, 'lineup.read')) ? () => navigate(`/formazioni?event=${ev.id}`) : null} />
      </div>

      <h2 className="sez">Dopo la partita</h2>
      {past ? (
        <div className="lista">
          <Riga icon="flag" title="Risultato"
            tag={hasScore ? `${ev.scoreHome}-${ev.scoreAway}` : 'Da registrare'}
            tone={hasScore ? (us > them ? 'green' : us === them ? 'grey' : 'red') : 'orange'}
            sub={note?.resultText || ev.resultNotes || null}
            onClick={can(role, 'events.write') ? () => setEditingResult(true) : null} />
          <Riga icon="edit" title="Scheda gara"
            tag={stats?.closed ? 'Chiusa' : stats ? 'Aperta' : 'Da compilare'}
            tone={stats?.closed ? 'green' : 'orange'}
            sub="Gol, cartellini, cambi e minuti"
            onClick={() => navigate(`/partite/${ev.id}`)} />
          {club.mvpEnabled !== false && (
            <Riga icon="star" title="Migliore in campo"
              tag={stats?.mvp ? 'Pubblicato' : 'Votazione'} tone={stats?.mvp ? 'green' : 'grey'}
              onClick={() => navigate(`/partite/${ev.id}`)} />
          )}
        </div>
      ) : <p style={{ color: 'var(--muted)' }}>Risultato, scheda gara e migliore in campo si aprono dopo il fischio d'inizio.</p>}

      {editing && (
        <MatchForm club={club} initial={toForm(ev)} onClose={() => setEditing(false)}
          official={fixtureFor(ev, fixtures)}
          onDelete={can(role, 'events.delete') ? () => { setEditing(false); setRemoving(true); } : null}
          onSave={async (form) => {
            try { await updateDocument('events', ev.id, matchPayload(form, club)); toast('Partita aggiornata'); setEditing(false); }
            catch (e) { toast(errorText(e), 'error'); }
          }} />
      )}
      {removing && <EliminaPartita match={ev} user={user} club={club} onClose={() => setRemoving(false)} onDone={() => navigate('/calendario', { replace: true })} />}

      {editingResult && (
        <ResultForm match={ev} onClose={closeResult} onSave={async (r) => {
          try {
            await saveResult(ev, r, user);
            toast('Risultato registrato');
            // Una gara giocata sconta una giornata di squalifica: i numeri salvati si riallineano.
            refreshActiveStats(club.season).catch((e) => console.warn('statistiche non aggiornate', e));
            closeResult();
          } catch (e) { toast(errorText(e), 'error'); }
        }} />
      )}
    </>
  );
}

function Training({ ev }) {
  const { user } = useAuth();
  const { club } = useClub();
  const navigate = useNavigate();
  const toast = useToast();
  const role = user?.role;
  const [loadOpen, setLoadOpen] = useState(false);
  const [removing, setRemoving] = useState(false);
  useTestata('Allenamento', `${capitalize(fmtDay(ev.date))}, ${fmtTime(ev.date)}`, { indietro: '/allenamenti' });
  const [moving, setMoving] = useState(false);
  const [newDate, setNewDate] = useState(toInputValue(ev.date));
  const canEdit = can(role, 'events.write');

  const update = async (patch, msg) => {
    try { await updateDocument('events', ev.id, { ...patch, updatedAt: serverTimestamp() }); toast(msg); }
    catch (e) { toast(errorText(e), 'error'); }
  };
  /** Annulla o ripristina. Con le presenze già segnate cambia il conto delle sedute di tutti. */
  const toggleCancelled = async () => {
    await update({ cancelled: !ev.cancelled, date: ev.date, staffSet: true }, ev.cancelled ? 'Seduta ripristinata' : 'Seduta annullata');
    if (ev.attendanceSummary?.total) refreshActiveStats(club.season).catch((e) => console.warn('statistiche non aggiornate', e));
  };
  const canAttend = can(role, 'attendance.write');
  /** Copia l'avviso e apre il gruppo: WhatsApp non precompila i messaggi di gruppo. */
  const announce = async () => {
    await copyText(buildTrainingMessage({ club, session: ev }));
    if (club.groupLink) window.open(club.groupLink, '_blank', 'noopener');
    toast(club.groupLink ? 'Avviso copiato: incolla nel gruppo' : 'Avviso copiato');
  };

  // Presenti e assenti dal riepilogo della seduta: le righe, con i motivi, le legge solo lo staff.
  const recorded = ev.attendanceSummary?.total || 0;
  const present = ev.attendanceSummary?.present || 0;
  // Carico (sRPE): dopo le presenze, per chi lo compila (la vista del mister non cambia).
  const seesLoad = can(role, 'load.write');
  const { data: load } = useDoc('trainingLoad', ev.id, seesLoad);
  const ready = loadable(ev);
  const presentNow = ready ? ev.attendanceSummary.total - Object.keys(ev.attendanceSummary.absent || {}).length : 0;
  const votes = ready ? Object.entries(load?.players || {}).filter(([pid, e]) => e.rpe != null && !ev.attendanceSummary.absent?.[pid] && ev.attendanceSummary.players.includes(pid)).length : 0;
  const date = toDate(ev.date);
  const started = date && date.getTime() - Date.now() < 2 * 3600000;

  return (
    <>
      <Card>
        {ev.focus && <h2 style={{ margin: '0 0 4px' }}>{ev.focus}</h2>}
        <div><Icon name="pin" size={20} inline /> {ev.venue || 'Campo da indicare'}</div>
        {ev.notes && <div style={{ marginTop: 8, whiteSpace: 'pre-wrap' }}>{ev.notes}</div>}
        {ev.cancelled && <div style={{ marginTop: 8 }}><Alert level="warn">Seduta annullata.</Alert></div>}
        {canEdit && (
          <div className="btnrow" style={{ marginTop: 12 }}>
            <Button icon="chat" size="sm" variant="secondary" onClick={announce}>Avvisa il gruppo</Button>
            {!ev.cancelled && <Button size="sm" variant="ghost" onClick={() => setMoving((v) => !v)}>Sposta</Button>}
            <Button size="sm" variant={ev.cancelled ? 'secondary' : 'ghost'} onClick={toggleCancelled}>
              {ev.cancelled ? 'Ripristina' : 'Annulla seduta'}
            </Button>
            {can(role, 'events.delete') && <Button size="sm" variant="ghost" onClick={() => setRemoving(true)}>Elimina</Button>}
          </div>
        )}
        {moving && (
          <div className="btnrow" style={{ marginTop: 10, alignItems: 'center' }}>
            <Input type="datetime-local" value={newDate} onChange={(e) => setNewDate(e.target.value)} style={{ flex: 1 }} />
            <Button size="sm" disabled={!newDate} onClick={async () => {
              // Il giorno di partenza resta segnato: il calendario automatico non ci rimette una seduta.
              await update({ date: new Date(newDate), staffSet: true, movedFrom: ev.movedFrom || dayKey(toDate(ev.date)) }, 'Seduta spostata');
              setMoving(false);
            }}>Salva</Button>
          </div>
        )}
      </Card>

      {!ev.cancelled && <div className="lista" style={{ marginTop: 12 }}>
        <Riga icon="check" title="Presenze"
          tag={recorded ? `${present} presenti` : started ? 'Da registrare' : 'Non ancora'}
          tone={recorded ? 'green' : started ? 'orange' : 'grey'}
          sub={recorded ? `${recorded - present} assenti` : 'Tutti presenti salvo chi segni assente'}
          onClick={canAttend ? () => navigate(`/presenze/${ev.id}`) : null} />
        {seesLoad && (
          <Riga icon="trend" title="Carico (RPE)"
            tag={!ready ? 'Dopo le presenze' : `${votes}/${presentNow} voti`}
            tone={!ready ? 'grey' : votes >= presentNow ? 'green' : votes ? 'orange' : 'red'}
            sub={!ready ? 'Si compila sui presenti segnati dal mister' : 'RPE da 0 a 10 e minuti di ogni presente'}
            onClick={ready ? () => setLoadOpen(true) : null} />
        )}
      </div>}

      {removing && <EliminaSeduta seduta={ev} onClose={() => setRemoving(false)} onDone={() => navigate('/allenamenti', { replace: true })} />}
      {loadOpen && <CaricoSheet session={ev} user={user} onClose={() => setLoadOpen(false)} />}
    </>
  );
}
