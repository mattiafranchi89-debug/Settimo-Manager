import { useEffect, useMemo, useState } from 'react';
import Icon from '../components/Icon';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useCollection, useClub, addDocument, updateDocument, serverTimestamp, where, orderBy, limit, audit } from '../lib/db';
import { Card, Button, Field, Input, Select, Sheet, Badge, Empty, Loading, useToast, Textarea, Alert, ConfirmDialog } from '../components/ui';
import { fmtShort, fmtTime, fmtLong, capitalize, toInputValue, toDate } from '../lib/format';
import { can, isClassicUx } from '../lib/permissions';
import { deleteEventCascade, countEventDependencies } from '../lib/remove';
import { refreshActiveStats } from '../lib/stats';
import { ourResult } from '../lib/gameStates';
import { errorText } from './Rosa';
import { useFixtures, fixtureFor, fixtureStart, missingFixtures } from '../lib/fixtures';
import { teamTitle } from '../lib/scouting';
import { readResultNote, saveResult } from '../lib/matchNote';

export default function Partite() {
  const { user } = useAuth();
  const { club } = useClub();
  const toast = useToast();
  const navigate = useNavigate();
  const canWrite = can(user?.role, 'events.write');

  // Filtro per tipo e ordinamento in memoria: gli allenamenti generati non
  // consumano più lo spazio della query, e non serve alcun indice composito.
  const q = useMemo(() => [where('type', '==', 'match'), limit(150)], []);
  const { data: events, loading, error } = useCollection('events', q);
  const matches = useMemo(
    () => [...events].sort((a, b) => (toDate(b.date)?.getTime() || 0) - (toDate(a.date)?.getTime() || 0)),
    [events]
  );
  const [editing, setEditing] = useState(null);
  const [result, setResult] = useState(null);
  const [removing, setRemoving] = useState(null);
  const canDelete = can(user?.role, 'events.delete');
  const fixtureData = useFixtures();
  const fixtures = useMemo(() => fixtureData?.fixtures || [], [fixtureData]);
  const missing = useMemo(() => missingFixtures(fixtures, matches), [fixtures, matches]);

  const save = async (form) => {
    try {
    const payload = matchPayload(form, club);
    if (form.id) {
      await updateDocument('events', form.id, payload);
      toast('Partita aggiornata');
    } else {
      await addDocument('events', { ...payload, createdBy: user.uid, createdAt: serverTimestamp() });
      await audit(user, 'match.create', form.opponent);
      toast('Partita creata');
    }
    setEditing(null);
    } catch (e) { toast(errorText(e), 'error'); }
  };

  if (loading) return <Loading />;
  const now = new Date();
  const next = matches.filter((m) => (m.date?.toDate?.() || new Date(m.date)) >= now).reverse();
  const played = matches.filter((m) => (m.date?.toDate?.() || new Date(m.date)) < now);

  // Sul telefono i pulsanti vanno su una riga a parte: affiancati al nome lo coprivano.
  // Tutto il resto (avversario, formazione, migliore in campo) è nella scheda evento.
  const Row = ({ m, past }) => (
    <div className="prow prow--card">
      <button className="prow__main" onClick={() => navigate(isClassicUx(user?.role) ? `/partite/${m.id}` : `/evento/${m.id}`)}>
        <span className="prow__num">{past ? (m.scoreHome != null ? `${m.scoreHome}-${m.scoreAway}` : '—') : <Icon name="ball" size={20} />}</span>
        <span className="prow__body">
          <span className="prow__name">{m.home === false ? `${m.opponent} (T)` : m.opponent}</span>
          <span className="prow__meta">
            <span>{capitalize(fmtShort(m.date))} · {fmtTime(m.date)}</span><span>{m.competition}</span>
            {/* Il punteggio è casa–trasferta: fuori casa «1-2» è una vittoria, e va detto. */}
            {past && ourResult(m) && <span>{{ 3: 'vinta', 1: 'pareggiata', 0: 'persa' }[ourResult(m).pts]}</span>}
            {!past && m.kickoffSync && <span title={m.kickoffSync.source}>orario ufficiale</span>}
          </span>
        </span>
        <Icon name="dx" size={20} />
      </button>
      <div className="prow__actions">
        {!past && can(user?.role, 'callup.draft') && (
          <Button size="sm" variant="secondary" onClick={() => navigate(`/convocazioni/nuova?event=${m.id}`)}>Convoca</Button>
        )}
        {canWrite && past && (
          <Button size="sm" variant="secondary" onClick={() => setResult(m)}>{m.scoreHome == null ? 'Inserisci il risultato' : 'Risultato'}</Button>
        )}
        {past && <Button size="sm" variant="ghost" onClick={() => navigate(`/partite/${m.id}`)}>Scheda gara</Button>}
        {canWrite && !past && <Button size="sm" variant="ghost" onClick={() => setEditing(toForm(m))}>Modifica</Button>}
      </div>
    </div>
  );

  return (
    <>
      <div className="pagehead">
        <div><h1>Partite</h1><p>{next.length} in calendario · {played.length} giocate</p></div>
        <div className="btnrow">
          {canWrite && <Button icon="up" size="sm" variant="secondary" onClick={() => navigate('/importa?tipo=partite')}>Importa</Button>}
          {canWrite && <Button icon="plus" size="sm" onClick={() => setEditing(emptyForm(club))}>Partita</Button>}
        </div>
      </div>

      {error && <Alert level="error">Lettura del calendario non riuscita: {error.code || error.message}</Alert>}

      {matches.length === 0 && (
        <Card><Empty title="Calendario vuoto"
          action={canWrite && <Button onClick={() => setEditing(emptyForm(club))}>Aggiungi la prima partita</Button>}>
          Inserisci le gare di campionato per attivare convocazioni e distinta.
        </Empty></Card>
      )}

      {canWrite && missing.length > 0 && (
        <Card title="Dai programmi gare del CRL">
          <p style={{ marginTop: 0 }}><small>Gare ufficiali non ancora in calendario: aggiungile con data, ora e campo già compilati.</small></p>
          <div className="plist">
            {missing.map((f) => (
              <div key={`${f.competition}-${f.round}-${f.opponent}`} className="prow">
                <span className="prow__body">
                  <span className="prow__name">{teamTitle(f.opponent)}{f.home ? '' : ' (T)'}</span>
                  <span className="prow__meta"><span>{capitalize(fmtShort(fixtureStart(f)))} · {f.time}</span><span>{f.competition}{f.round ? ` · ${f.round.replace('A', 'ª').replace('R', 'ª rit.')}` : ''}</span></span>
                </span>
                <Button size="sm" onClick={() => setEditing(fromFixture(f, club))}>Aggiungi</Button>
              </div>
            ))}
          </div>
        </Card>
      )}

      {next.length > 0 && <div className="grouphead">In calendario</div>}
      <div className="plist">{next.map((m) => <Row key={m.id} m={m} />)}</div>
      {played.length > 0 && <div className="grouphead">Giocate</div>}
      <div className="plist">{played.map((m) => <Row key={m.id} m={m} past />)}</div>

      {removing && <EliminaPartita match={removing} user={user} club={club} onClose={() => setRemoving(null)} />}

      {editing && <MatchForm club={club} initial={editing} onSave={save} onClose={() => setEditing(null)}
        onDelete={editing.id && canDelete ? () => { setRemoving(matches.find((m) => m.id === editing.id)); setEditing(null); } : null}
        official={editing.id ? fixtureFor({ ...editing, date: new Date(editing.date) }, fixtures) : null} />}
      {result && <ResultForm match={result} onClose={() => setResult(null)} onSave={async (r) => {
        try {
          await saveResult(result, r, user);
          toast('Risultato registrato'); setResult(null);
          // Una gara giocata sconta una giornata di squalifica: i numeri salvati si riallineano.
          refreshActiveStats(club.season).catch((e) => console.warn('statistiche non aggiornate', e));
        } catch (e) { toast(errorText(e), 'error'); }
      }} />}
    </>
  );
}

const emptyForm = (club) => ({
  opponent: '', competition: club.competitions?.[0] || 'Prima Categoria', home: 'casa',
  date: toInputValue(new Date(Date.now() + 7 * 86400000)), venue: club.homeStadium, venueAddress: '',
  meetingTime: ''
});

/** Nuova partita compilata dal programma gare del CRL. */
const fromFixture = (f, club) => {
  const start = fixtureStart(f);
  const meeting = new Date(start.getTime() - 75 * 60000);
  const comp = (club.competitions || []).find((c) => c.toLowerCase().includes(f.competition.toLowerCase().split(' ')[0])) || f.competition;
  return {
    opponent: teamTitle(f.opponent), competition: comp, home: f.home ? 'casa' : 'trasferta',
    date: toInputValue(start), venue: f.venue || '', venueAddress: [f.address, f.city].filter(Boolean).join(', '),
    meetingTime: toInputValue(meeting)
  };
};

/** Quello che si salva di una partita, dal modulo. */
export const matchPayload = (form, club) => ({
  type: 'match',
  opponent: form.opponent.trim(),
  competition: form.competition,
  home: form.home === 'casa',
  date: new Date(form.date),
  venue: form.venue,
  venueAddress: form.venueAddress,
  meetingTime: form.meetingTime ? new Date(form.meetingTime) : null,
  seasonId: club.season,
  updatedAt: serverTimestamp()
});

/** Conferma di eliminazione: dice prima quante cose spariscono con la partita. */
export function EliminaPartita({ match, user, club, onDone, onClose }) {
  const toast = useToast();
  const [deps, setDeps] = useState(null);
  useEffect(() => { let alive = true; countEventDependencies(match.id).then((d) => { if (alive) setDeps(d); }).catch((e) => { toast(errorText(e), 'error'); onClose(); }); return () => { alive = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [match.id]);
  if (!deps) return null;
  return (
    <ConfirmDialog
      title="Eliminare la partita?"
      destructive
      confirmLabel="Elimina"
      message={`${match.opponent} del ${fmtShort(match.date)}. Verranno rimosse anche ${deps.callups} convocazioni, formazione, scheda gara, voti${deps.files ? ` e ${deps.files} allegati (referto e distinte)` : ''}. L'operazione non è reversibile.`}
      onConfirm={async () => {
        try {
          const r = await deleteEventCascade(match.id, { role: user?.role, season: club.season });
          await audit(user, 'match.delete', match.id, { opponent: match.opponent, deleted: r.deleted });
          toast(r.statsRefreshed ? 'Partita eliminata e statistiche ricalcolate' : 'Partita eliminata');
          onDone?.();
        } catch (e) { toast(e.code ? errorText(e) : e.message, 'error'); }
      }}
      onClose={onClose}
    />
  );
}

export const toForm = (m) => ({
  ...m, home: m.home === false ? 'trasferta' : 'casa',
  date: toInputValue(m.date), meetingTime: toInputValue(m.meetingTime)
});

export function MatchForm({ club, initial, onSave, onClose, onDelete, official }) {
  const [form, setForm] = useState(initial);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  // Default meeting time: 75 minutes before kick-off, editable.
  const suggestMeeting = () => {
    if (!form.date) return;
    const d = new Date(form.date);
    d.setMinutes(d.getMinutes() - 75);
    setForm((f) => ({ ...f, meetingTime: toInputValue(d) }));
  };

  return (
    <Sheet title={form.id ? 'Modifica partita' : 'Nuova partita'} onClose={onClose}>
      <Field label="Avversario"><Input value={form.opponent} onChange={set('opponent')} placeholder="Es. Cornaredo" /></Field>
      <div className="row2">
        <Field label="Competizione"><Select value={form.competition} onChange={set('competition')} options={club.competitions || []} /></Field>
        <Field label="Campo"><Select value={form.home} onChange={set('home')} options={['casa', 'trasferta']} /></Field>
      </div>
      <Field label="Data e orario di inizio"
        hint={official ? `Ufficiale CRL: ${fmtShort(fixtureStart(official))} alle ${official.time}, ${official.venue}${official.city ? ` (${official.city})` : ''} · ${official.source}` : undefined}>
        <Input type="datetime-local" value={form.date} onChange={set('date')} />
      </Field>
      {official && toInputValue(fixtureStart(official)) !== form.date && (
        <Button size="sm" variant="secondary" style={{ marginBottom: 12 }} onClick={() => setForm((f) => ({
          ...f, date: toInputValue(fixtureStart(official)), venue: official.venue || f.venue,
          venueAddress: [official.address, official.city].filter(Boolean).join(', ') || f.venueAddress
        }))}>Usa data, ora e campo del CRL</Button>
      )}
      <Field label="Impianto"><Input value={form.venue} onChange={set('venue')} /></Field>
      <Field label="Indirizzo" hint="Genera il link a Google Maps nella convocazione: via, numero e città.">
        <Input value={form.venueAddress} onChange={set('venueAddress')} placeholder="Via Gramsci SNC, Buccinasco" />
      </Field>
      <Field label="Ritrovo" hint="Suggerimento: 75 minuti prima del fischio d'inizio.">
        <Input type="datetime-local" value={form.meetingTime} onChange={set('meetingTime')} />
      </Field>
      <Button size="sm" variant="ghost" onClick={suggestMeeting} style={{ marginBottom: 12 }}>Calcola ritrovo</Button>
      <div className="btnrow">
        <Button onClick={() => onSave(form)} disabled={!form.opponent.trim() || !form.date}>Salva</Button>
        <Button variant="ghost" onClick={onClose}>Annulla</Button>
        {onDelete && <Button icon="trash" variant="ghost" style={{ marginLeft: 'auto' }} onClick={onDelete}>Elimina partita</Button>}
      </div>
    </Sheet>
  );
}

export function ResultForm({ match, onSave, onClose }) {
  const [home, setHome] = useState(match.scoreHome ?? '');
  const [away, setAway] = useState(match.scoreAway ?? '');
  // La nota arriva dopo l'apertura: finché non la si tocca segue quella salvata.
  const [notes, setNotes] = useState('');
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    let alive = true;
    readResultNote(match).then((n) => { if (alive) setNotes((old) => old || n); });
    return () => { alive = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [match.id]);
  return (
    <Sheet title="Registra risultato" onClose={onClose}>
      <p style={{ color: 'var(--muted)', fontSize: 'var(--fs-small)' }}>{capitalize(fmtLong(match.date))} · {match.opponent}</p>
      <div className="row2">
        <Field label={match.home === false ? match.opponent : 'Settimo Milanese'}>
          <Input type="number" inputMode="numeric" min="0" value={home} onChange={(e) => setHome(e.target.value)} />
        </Field>
        <Field label={match.home === false ? 'Settimo Milanese' : match.opponent}>
          <Input type="number" inputMode="numeric" min="0" value={away} onChange={(e) => setAway(e.target.value)} />
        </Field>
      </div>
      <Field label="Note tecniche" hint="Le legge solo lo staff.">
        <Textarea rows={3} value={notes} onChange={(e) => { setTouched(true); setNotes(e.target.value); }} />
      </Field>
      <div className="btnrow">
        <Button disabled={home === '' || away === ''} onClick={() => onSave({ scoreHome: Number(home), scoreAway: Number(away), note: touched ? notes.trim() : undefined })}>Salva</Button>
        <Button variant="ghost" onClick={onClose}>Annulla</Button>
      </div>
    </Sheet>
  );
}
