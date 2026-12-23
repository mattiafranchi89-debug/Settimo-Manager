import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useCollection, useDoc, useClub, visibleCallups, updateDocument, serverTimestamp, where } from '../lib/db';
import { Card, Button, Badge, Empty, Loading, useToast, Alert, Input } from '../components/ui';
import { capitalize, fmtLong, fmtTime, countdown, toDate, toInputValue, CALLUP_STATUS } from '../lib/format';
import { can } from '../lib/permissions';
import { LIVE_STATUSES as PUBLISHED, callupFor } from '../lib/callup';
import { ResultForm } from './Partite';
import { Attendance } from './Allenamenti';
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

/** Riga d'azione: icona, stato e un tocco per andare dove serve. */
function Step({ icon, title, status, tone = 'grey', meta, onClick, disabled }) {
  const clickable = onClick && !disabled;
  return (
    <button className="prow" onClick={clickable ? onClick : undefined} disabled={!clickable}
      style={{ width: '100%', textAlign: 'left', cursor: clickable ? 'pointer' : 'default', opacity: disabled ? 0.55 : 1 }}>
      <span className="prow__num" aria-hidden="true">{icon}</span>
      <span className="prow__body">
        <span className="prow__name">{title}</span>
        {meta && <span className="prow__meta"><span>{meta}</span></span>}
      </span>
      {status && <Badge tone={tone}>{status}</Badge>}
      {clickable && <span aria-hidden="true" style={{ color: 'var(--muted)', fontSize: 'var(--fs-head)', marginLeft: 4 }}>›</span>}
    </button>
  );
}

function Match({ ev }) {
  const { user } = useAuth();
  const { club } = useClub();
  const navigate = useNavigate();
  const toast = useToast();
  const role = user?.role;
  const [editingResult, setEditingResult] = useState(false);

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
      return { status: CALLUP_STATUS[callup.status] || callup.status, tone: published ? 'green' : 'orange',
        meta: `${(callup.players || []).length} giocatori`, onClick: () => navigate(`/convocazioni/${callup.id}`) };
    }
    return { status: 'Da fare', tone: 'orange', meta: 'Scegli i convocati e invia il messaggio',
      onClick: can(role, 'callup.draft') ? () => navigate(`/convocazioni/nuova?event=${ev.id}`) : null };
  };
  const c = callupStep();

  return (
    <>
      <div className="pagehead">
        <div>
          <h1 style={{ fontSize: 'var(--fs-head)' }}>{ev.home === false ? `${ev.opponent} — ${club.clubName}` : `${club.clubName} — ${ev.opponent}`}</h1>
          <p>{capitalize(fmtLong(ev.date))} · {fmtTime(ev.date)} · {ev.competition}</p>
        </div>
        {hasScore
          // Nell'ordine del titolo (casa — trasferta), come in Partite e Calendario.
          ? <Badge tone={us > them ? 'green' : us === them ? 'grey' : 'red'}>{ev.scoreHome}-{ev.scoreAway}</Badge>
          : !past && <Badge tone="red">{countdown(ev.date)}</Badge>}
      </div>

      <Card>
        <div style={{ fontSize: 'var(--fs-small)' }}>📍 {ev.venue || club.homeStadium}{ev.venueAddress ? ` · ${ev.venueAddress}` : ''}</div>
        {ev.meetingTime && <div style={{ fontSize: 'var(--fs-small)', marginTop: 2 }}>⏰ Ritrovo {fmtTime(ev.meetingTime)}</div>}
        <div className="btnrow" style={{ marginTop: 10 }}>
          {(ev.venueAddress || ev.venue) && (
            <Button size="sm" variant="secondary" as="a" target="_blank" rel="noopener noreferrer"
              href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(ev.venueAddress || ev.venue)}`}>🗺 Mappa</Button>
          )}
          {can(role, 'events.write') && <Button size="sm" variant="ghost" onClick={() => navigate('/partite')}>Modifica</Button>}
        </div>
      </Card>

      <div className="grouphead">Prima della partita</div>
      <div className="plist">
        {can(role, 'scouting.read') && (
          <Step icon="🔍" title="Avversario" meta="Classifica, forma, rosa, squalificati, note"
            onClick={() => navigate(`/avversari?nome=${encodeURIComponent(ev.opponent)}`)} />
        )}
        <Step icon="📋" title="Convocazione" {...c} />
        <Step icon="⚽" title="Formazione"
          status={lineup ? (lineup.module || 'Salvata') : 'Da fare'} tone={lineup ? 'green' : 'grey'}
          meta={lineup ? 'Titolari e panchina' : 'Disponibile dopo la convocazione'}
          onClick={can(role, 'lineup.write') || (lineup && can(role, 'lineup.read')) ? () => navigate(`/formazioni?event=${ev.id}`) : null} />
      </div>

      <div className="grouphead">Dopo la partita</div>
      <div className="plist">
        <Step icon="🏁" title="Risultato"
          status={hasScore ? `${ev.scoreHome}-${ev.scoreAway}` : past ? 'Da registrare' : 'Non ancora'}
          tone={hasScore ? (us > them ? 'green' : us === them ? 'grey' : 'red') : past ? 'orange' : 'grey'}
          meta={note?.resultText || ev.resultNotes || (past ? null : 'Si registra a fine gara')}
          onClick={can(role, 'events.write') && past ? () => setEditingResult(true) : null} disabled={!past} />
        <Step icon="📝" title="Scheda gara"
          status={stats?.closed ? 'Chiusa' : stats ? 'Aperta' : past ? 'Da compilare' : 'Non ancora'}
          tone={stats?.closed ? 'green' : past ? 'orange' : 'grey'}
          meta="Gol, assist, cartellini, cambi e minuti"
          onClick={past ? () => navigate(`/partite/${ev.id}`) : null} disabled={!past} />
        {club.mvpEnabled !== false && (
          <Step icon="⭐" title="Migliore in campo"
            status={stats?.mvp ? 'Pubblicato' : past ? 'Votazione' : 'Non ancora'} tone={stats?.mvp ? 'green' : 'grey'}
            onClick={past ? () => navigate(`/partite/${ev.id}`) : null} disabled={!past} />
        )}
      </div>

      {editingResult && (
        <ResultForm match={ev} onClose={() => setEditingResult(false)} onSave={async (r) => {
          try {
            await saveResult(ev, r, user);
            toast('Risultato registrato');
            // Una gara giocata sconta una giornata di squalifica: i numeri salvati si riallineano.
            refreshActiveStats(club.season).catch((e) => console.warn('statistiche non aggiornate', e));
            setEditingResult(false);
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
  const [attending, setAttending] = useState(false);
  const [loadOpen, setLoadOpen] = useState(false);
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

  // Presenti e assenti dal riepilogo della seduta: le righe, con i motivi, le legge solo lo staff.
  const recorded = ev.attendanceSummary?.total || 0;
  const present = ev.attendanceSummary?.present || 0;
  const { data: players } = useCollection('players', useMemo(() => [where('active', '==', true)], []), canAttend);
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
      <div className="pagehead">
        <div>
          <h1 style={{ fontSize: 'var(--fs-head)' }}>{ev.focus || 'Allenamento'}</h1>
          <p>{capitalize(fmtLong(ev.date))} · {fmtTime(ev.date)}</p>
        </div>
        {date > new Date() && <Badge tone="grey">{countdown(ev.date)}</Badge>}
      </div>

      <Card>
        <div style={{ fontSize: 'var(--fs-small)' }}>📍 {ev.venue || '—'}</div>
        {ev.notes && <div style={{ fontSize: 'var(--fs-small)', marginTop: 6, whiteSpace: 'pre-wrap' }}>{ev.notes}</div>}
        {ev.cancelled && <Alert level="warn">Seduta annullata.</Alert>}
        {canEdit && (
          <div className="btnrow" style={{ marginTop: 10 }}>
            {!ev.cancelled && <Button size="sm" variant="secondary" onClick={() => setMoving((v) => !v)}>Sposta</Button>}
            <Button size="sm" variant={ev.cancelled ? 'secondary' : 'ghost'}
              onClick={toggleCancelled}>
              {ev.cancelled ? 'Ripristina' : 'Annulla seduta'}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => navigate('/allenamenti')}>Avvisa il gruppo</Button>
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

      {!ev.cancelled && <div className="plist" style={{ marginTop: 12 }}>
        <Step icon="✅" title="Presenze"
          status={recorded ? `${present} presenti` : started ? 'Da registrare' : 'Non ancora'}
          tone={recorded ? 'green' : started ? 'orange' : 'grey'}
          meta={recorded ? `${recorded - present} assenti` : 'Tutti presenti salvo chi segni assente'}
          onClick={canAttend ? () => setAttending(true) : null} />
        {seesLoad && (
          <Step icon="📈" title="Carico (RPE)"
            status={!ready ? 'Dopo le presenze' : `${votes}/${presentNow} voti`}
            tone={!ready ? 'grey' : votes >= presentNow ? 'green' : votes ? 'orange' : 'red'}
            meta={!ready ? 'Si compila sui presenti segnati dal mister' : 'RPE da 0 a 10 e minuti di ogni presente'}
            onClick={() => setLoadOpen(true)} disabled={!ready} />
        )}
      </div>}

      {attending && <Attendance session={ev} players={players} user={user} onClose={() => setAttending(false)} />}
      {loadOpen && <CaricoSheet session={ev} user={user} onClose={() => setLoadOpen(false)} />}
    </>
  );
}
