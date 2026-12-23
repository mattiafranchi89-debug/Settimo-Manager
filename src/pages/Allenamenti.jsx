import { useEffect, useMemo, useState } from 'react';
import { writeBatch, doc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useNavigate } from 'react-router-dom';
import Icon from '../components/Icon';
import { useAuth } from '../lib/auth';
import { useCollection, useClub, addDocument, serverTimestamp, where, orderBy, limit, audit } from '../lib/db';
import { notifyEvent } from '../lib/notify';
import { Card, Button, Field, Input, Select, Sheet, Badge, Empty, Loading, useToast, Textarea, Alert } from '../components/ui';
import { fmtShort, fmtTime, capitalize, toInputValue, toDate, seasonStart } from '../lib/format';
import { can } from '../lib/permissions';
import { errorText } from './Rosa';
import { dayKey, ensureAttendanceSummaries } from '../lib/trainings';
import { collection, setDoc, serverTimestamp as ts } from 'firebase/firestore';
import CaricoSheet from '../components/CaricoSheet';
import { loadable } from '../lib/srpe';

const GIORNO = 86400000;

/**
 * Le sedute, prima quelle che servono adesso: oggi, poi quelle passate ancora da
 * segnare, poi le prossime. Le altre già svolte stanno chiuse in fondo. Per
 * spostare, annullare, avvisare o eliminare si apre la seduta.
 */
export default function Allenamenti() {
  const { user } = useAuth();
  const { club } = useClub();
  const toast = useToast();
  const navigate = useNavigate();
  const canWrite = can(user?.role, 'events.write');
  const canAttend = can(user?.role, 'attendance.write');
  // Il preparatore compila il carico (sRPE) delle sedute con le presenze.
  const canLoad = can(user?.role, 'load.write');

  // Gli eventi della stagione in ordine di data: con il solo filtro per tipo e
  // un limite, oltre le 200 sedute Firestore ne avrebbe restituite 200 a caso.
  const q = useMemo(() => [where('date', '>=', seasonStart(club.season)), orderBy('date', 'desc'), limit(500)], [club.season]);
  const { data: events, loading, error } = useCollection('events', q);
  const sessions = useMemo(() => events.filter((e) => e.type === 'training'), [events]);
  // Le sedute registrate prima del riepilogo lo ricevono una volta sola.
  useEffect(() => {
    if (!canAttend || loading) return;
    ensureAttendanceSummaries(events.filter((e) => e.type === 'training')).catch((e) => console.warn('riepilogo presenze', e));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canAttend, loading]);
  // Serve al generatore per sapere quali settimane hanno una gara.
  const matchesQ = useMemo(() => [where('type', '==', 'match'), limit(120)], []);
  const { data: matches } = useCollection('events', matchesQ, canWrite);
  const loadQ = useMemo(() => [where('date', '>=', seasonStart(club.season))], [club.season]);
  const { data: loads } = useCollection('trainingLoad', loadQ, canLoad);
  const votesOf = useMemo(() => new Map(loads.map((l) => [l.eventId || l.id, l])), [loads]);

  const [creating, setCreating] = useState(false);
  const [loadFor, setLoadFor] = useState(null);
  const [generating, setGenerating] = useState(false);
  const [openPast, setOpenPast] = useState(false);

  const create = async (form) => {
    try {
    await addDocument('events', {
      type: 'training',
      date: new Date(form.date),
      venue: form.venue,
      focus: form.focus,
      notes: form.notes || '',
      seasonId: club.season,
      createdBy: user.uid,
      createdAt: serverTimestamp()
    });
    await audit(user, 'training.create', form.date);
    toast('Allenamento creato');
    setCreating(false);
    } catch (e) { toast(errorText(e), 'error'); }
  };

  /**
   * Allenamento non in calendario: crea la seduta adesso e apre subito le
   * presenze, in un solo passaggio.
   */
  const extraToday = async () => {
    try {
      const date = new Date();
      const data = {
        type: 'training', date, venue: club.trainingLocations?.[0] || '', focus: 'Allenamento extra', notes: '',
        seasonId: club.season, createdBy: user.uid, createdAt: serverTimestamp()
      };
      const ref = await addDocument('events', data);
      await audit(user, 'training.create', 'extra', {});
      navigate(`/presenze/${ref.id}`);
    } catch (e) { toast(errorText(e), 'error'); }
  };

  if (loading) return <Loading />;

  const at = (s) => toDate(s.date)?.getTime() || 0;
  const now = Date.now();
  const today = dayKey(new Date());
  const isToday = (s) => toDate(s.date) && dayKey(toDate(s.date)) === today;
  // Da segnare: le presenze per chi le registra, i voti RPE per il preparatore.
  const missing = (s) => !s.cancelled && now - at(s) < 14 * GIORNO && (canAttend ? !(s.attendanceSummary?.total > 0)
    : canLoad && loadable(s) && votesIn(s, votesOf.get(s.id)) < s.attendanceSummary.present);
  const oggi = sessions.filter(isToday).reverse();
  const upcoming = sessions.filter((s) => !isToday(s) && at(s) >= now).reverse();
  const before = sessions.filter((s) => !isToday(s) && at(s) < now);
  const todo = before.filter(missing);
  const past = before.filter((s) => !missing(s));

  const Row = ({ s }) => (
    <SessionRow s={s} past={at(s) < now} counts={canAttend || canWrite}
      onOpen={can(user?.role, 'players.read') ? () => navigate(`/evento/${s.id}`) : null}
      // Una seduta annullata non riceve presenze: prima si ripristina (dalla seduta).
      onAttend={canAttend && !s.cancelled && (at(s) < now || isToday(s)) ? () => navigate(`/presenze/${s.id}`) : null}
      onLoad={canLoad && loadable(s) ? () => setLoadFor(s) : null} load={votesOf.get(s.id)}
      waiting={canLoad && !canAttend && !loadable(s) && !s.cancelled && at(s) < now} />
  );

  return (
    <>
      <div className="pagehead">
        <div><h1>Allenamenti</h1></div>
        {canWrite && <Button icon="plus" size="sm" variant="secondary" onClick={() => setCreating(true)}>Seduta</Button>}
      </div>

      {error && <Alert level="error">Lettura degli allenamenti non riuscita: {error.code || error.message}</Alert>}

      {sessions.length === 0 && (
        <Card><Empty title="Nessun allenamento"
          action={canWrite && <Button onClick={() => setCreating(true)}>Crea la prima seduta</Button>}>
          Il gruppo si allena tre volte a settimana: inserisci le sedute per tracciare le presenze.
        </Empty></Card>
      )}

      {oggi.length > 0 && <h2 className="sez">Oggi</h2>}
      <div className="plist">{oggi.map((s) => <Row key={s.id} s={s} />)}</div>

      {todo.length > 0 && <h2 className="sez">{canAttend ? 'Presenze da segnare' : 'Voti da raccogliere'}</h2>}
      <div className="plist">{todo.map((s) => <Row key={s.id} s={s} />)}</div>

      {upcoming.length > 0 && <h2 className="sez">Prossime</h2>}
      <div className="plist">{upcoming.map((s) => <Row key={s.id} s={s} />)}</div>

      {past.length > 0 && (
        <button className="grouphead grouphead--toggle" style={{ marginTop: 24 }} aria-expanded={openPast} onClick={() => setOpenPast((v) => !v)}>
          <Icon name={openPast ? 'giu' : 'dx'} size={20} /><span>Già svolte</span> <small>{past.length}</small>
        </button>
      )}
      {openPast && <div className="plist">{past.map((s) => <Row key={s.id} s={s} />)}</div>}

      {canWrite && (
        <div className="btnrow" style={{ marginTop: 16 }}>
          {canAttend && <Button icon="plus" size="sm" variant="ghost" onClick={extraToday}>Seduta extra di oggi</Button>}
          <Button icon="cal" size="sm" variant="ghost" onClick={() => setGenerating(true)}>Genera più sedute</Button>
          <Button icon="up" size="sm" variant="ghost" onClick={() => navigate('/importa?tipo=allenamenti')}>Importa da file</Button>
        </div>
      )}

      {generating && (
        <GeneraSedute club={club} sessions={sessions} matches={matches} user={user} onClose={() => setGenerating(false)} />
      )}

      {creating && <SessionForm club={club} onSave={create} onClose={() => setCreating(false)} />}
      {loadFor && <CaricoSheet session={sessions.find((x) => x.id === loadFor.id) || loadFor} user={user} onClose={() => setLoadFor(null)} />}
    </>
  );
}

/** Voti RPE dei presenti di oggi (chi è stato poi segnato assente non conta). */
const votesIn = (s, load) => Object.entries(load?.players || {}).filter(([pid, e]) => e.rpe != null && s.attendanceSummary?.players?.includes(pid) && !s.attendanceSummary.absent?.[pid]).length;

// `counts`: presenti e assenti della seduta (non per il preparatore, che vede solo il carico);
// `waiting`: seduta passata ancora senza presenze del mister.
const SessionRow = ({ s, onOpen, onAttend, onLoad, load, past, counts = true, waiting = false }) => {
  const sum = s.attendanceSummary;
  const recorded = (sum?.total || 0) > 0;
  const absent = recorded ? sum.total - sum.present : 0;
  const votes = onLoad ? votesIn(s, load) : 0;
  const open = onOpen || onLoad;
  const Main = open ? 'button' : 'div';
  return (
    <div className={`prow ${s.cancelled || (past && recorded) ? 'prow--past' : ''}`}>
      <Main className="prow__main" style={{ flex: 1, cursor: open ? 'pointer' : 'default' }} {...(open ? { type: 'button', onClick: open } : {})}>
        <span className="prow__num"><Icon name={s.cancelled ? 'x' : recorded ? 'check' : 'watch'} size={20} /></span>
        <span className="prow__body">
          <span className="prow__name" style={s.cancelled ? { textDecoration: 'line-through' } : undefined}>{capitalize(fmtShort(s.date))} · {fmtTime(s.date)}</span>
          <span className="prow__meta">
            {recorded && counts && !s.cancelled ? <span>{sum.present} presenti · {absent} {absent === 1 ? 'assente' : 'assenti'}</span> : <span>{s.venue}</span>}
            {s.focus && <span>{s.focus}</span>}
          </span>
        </span>
      </Main>
      {s.cancelled ? <Badge tone="red">Annullata</Badge>
        : onAttend ? <Button size="sm" variant="secondary" onClick={onAttend}>{recorded ? 'Correggi' : 'Segna'}</Button>
          : waiting ? <Badge tone="grey">In attesa delle presenze</Badge>
            : !onLoad && open && <Icon name="dx" size={20} />}
      {onLoad && (
        <Button size="sm" variant="secondary" aria-label={`Carico RPE: ${votes} voti su ${sum.present}`} onClick={onLoad}>
          RPE {votes}/{sum.present}
        </Button>
      )}
    </div>
  );
};

function SessionForm({ club, onSave, onClose }) {
  const [form, setForm] = useState({
    date: toInputValue(new Date(Date.now() + 86400000)),
    venue: club.trainingLocations?.[0] || '',
    focus: '', notes: ''
  });
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  return (
    <Sheet title="Nuova seduta" onClose={onClose}>
      <Field label="Data e ora"><Input type="datetime-local" value={form.date} onChange={set('date')} /></Field>
      <Field label="Campo">
        <Select value={form.venue} onChange={set('venue')} options={club.trainingLocations || []} />
      </Field>
      <Field label="Obiettivo della seduta" hint="Es. catena laterale, transizioni, palle inattive.">
        <Input value={form.focus} onChange={set('focus')} />
      </Field>
      <Field label="Note"><Textarea rows={2} value={form.notes} onChange={set('notes')} /></Field>
      <div className="btnrow">
        <Button onClick={() => onSave(form)} disabled={!form.date}>Crea seduta</Button>
        <Button variant="ghost" onClick={onClose}>Annulla</Button>
      </div>
    </Sheet>
  );
}

/* --------------------- generazione delle sedute ricorrenti --------------------- */

const DAYS = ['Domenica', 'Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato'];
const isoWeek = (d) => {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
  const start = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return `${t.getUTCFullYear()}-${Math.ceil(((t - start) / 86400000 + 1) / 7)}`;
};

function GeneraSedute({ club, sessions, matches, user, onClose }) {
  const toast = useToast();
  const today = new Date();
  const [from, setFrom] = useState(toInputValue(today).slice(0, 10));
  const [to, setTo] = useState(toInputValue(new Date(today.getTime() + 90 * 86400000)).slice(0, 10));
  const [days, setDays] = useState(club.trainingDays || [2, 3, 5]);
  const [time, setTime] = useState(club.trainingTime || '19:15');
  const [venue, setVenue] = useState(club.trainingLocations?.[0] || '');
  const [onlyMatchWeeks, setOnlyMatchWeeks] = useState(true);
  const [busy, setBusy] = useState(false);

  // Weeks that actually contain a fixture, so an empty week produces no sessions.
  const matchWeeks = useMemo(() => new Set(
    matches.map((e) => toDate(e.date)).filter(Boolean).map(isoWeek)
  ), [matches]);

  // I giorni che hanno già una seduta, a qualunque ora: con l'ora nel confronto,
  // generare alle 20:00 raddoppiava le sedute automatiche delle 19:15.
  const existing = useMemo(() => new Set(
    sessions.flatMap((e) => [toDate(e.date) && dayKey(toDate(e.date)), e.movedFrom]).filter(Boolean)
  ), [sessions]);

  const planned = useMemo(() => {
    if (!from || !to) return [];
    const [h, m] = time.split(':').map(Number);
    const out = [];
    const cursor = new Date(`${from}T00:00:00`);
    const end = new Date(`${to}T23:59:59`);
    while (cursor <= end && out.length < 300) {
      if (days.includes(cursor.getDay())) {
        const d = new Date(cursor);
        d.setHours(h || 0, m || 0, 0, 0);
        const inMatchWeek = matchWeeks.has(isoWeek(d));
        if ((!onlyMatchWeeks || inMatchWeek) && !existing.has(dayKey(d)) && d > new Date()) out.push(d);
      }
      cursor.setDate(cursor.getDate() + 1);
    }
    return out;
  }, [from, to, days, time, onlyMatchWeeks, matchWeeks, existing]);

  const create = async () => {
    setBusy(true);
    try {
      const batchId = `gen_${Date.now()}`;
      for (let i = 0; i < planned.length; i += 400) {
        const batch = writeBatch(db);
        planned.slice(i, i + 400).forEach((d) => {
          batch.set(doc(collection(db, 'events')), {
            type: 'training', date: d, venue, focus: '', notes: '',
            seasonId: club.season, importBatchId: batchId,
            createdBy: user.uid, createdAt: ts()
          });
        });
        await batch.commit();
      }
      await setDoc(doc(db, 'imports', batchId), {
        kind: 'allenamenti', label: 'Allenamenti', collection: 'events',
        count: planned.length, file: 'generazione automatica', by: user.name, at: ts()
      });
      await audit(user, 'training.generate', batchId, { count: planned.length, days, time });
      toast(`${planned.length} sedute create`);
      notifyEvent('events', batchId, { type: 'training', venue, date: planned[0] }, 'add');
      onClose();
    } catch (e) {
      toast(errorText(e), 'error');
    }
    setBusy(false);
  };

  return (
    <Sheet title="Genera sedute" onClose={onClose}>
      <div className="row2">
        <Field label="Dal"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="Al"><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>

      <Field label="Giorni">
        <div className="chiprow" style={{ marginBottom: 0 }}>
          {DAYS.map((d, i) => (
            <button key={d} className={`chip ${days.includes(i) ? 'chip--on' : ''}`}
              onClick={() => setDays((v) => (v.includes(i) ? v.filter((x) => x !== i) : [...v, i].sort()))}>
              {d.slice(0, 3)}
            </button>
          ))}
        </div>
      </Field>

      <div className="row2">
        <Field label="Orario"><Input type="time" value={time} onChange={(e) => setTime(e.target.value)} /></Field>
        <Field label="Campo"><Select value={venue} onChange={(e) => setVenue(e.target.value)} options={club.trainingLocations || []} /></Field>
      </div>

      <Field label="Quando allenarsi">
        <div className="stack">
          <button className={`prow ${onlyMatchWeeks ? 'prow--selected' : ''}`} onClick={() => setOnlyMatchWeeks(true)}>
            <span className="prow__check">{onlyMatchWeeks ? '✓' : ''}</span>
            <span className="prow__body">
              <span className="prow__name">Solo nelle settimane con una partita</span>
              <span className="prow__meta"><span>Le settimane di sosta restano libere</span></span>
            </span>
          </button>
          <button className={`prow ${!onlyMatchWeeks ? 'prow--selected' : ''}`} onClick={() => setOnlyMatchWeeks(false)}>
            <span className="prow__check">{!onlyMatchWeeks ? '✓' : ''}</span>
            <span className="prow__body"><span className="prow__name">Tutte le settimane del periodo</span></span>
          </button>
        </div>
      </Field>

      {onlyMatchWeeks && matchWeeks.size === 0 && (
        <Alert level="warn">Non ci sono partite in calendario: nessuna settimana risulta valida. Carica prima le gare o scegli «tutte le settimane».</Alert>
      )}

      <Alert level={planned.length ? 'ok' : 'info'}>
        {planned.length
          ? `${planned.length} sedute da creare, dalla prima del ${fmtShort(planned[0])}.`
          : 'Nessuna seduta da creare con questi criteri: i giorni che hanno già una seduta e quelli passati vengono saltati.'}
      </Alert>

      <div className="btnrow">
        <Button disabled={busy || !planned.length} onClick={create}>{busy ? 'Creo…' : `Crea ${planned.length} sedute`}</Button>
        <Button variant="ghost" onClick={onClose}>Annulla</Button>
      </div>
      <p><small>Se sbagli, le trovi in Importazioni come blocco unico e le elimini tutte insieme.</small></p>
    </Sheet>
  );
}
