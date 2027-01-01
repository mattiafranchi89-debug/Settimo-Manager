import { useEffect, useMemo, useState } from 'react';
import { writeBatch, doc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useCollection, useClub, addDocument, setDocument, updateDocument, serverTimestamp, where, orderBy, limit, audit } from '../lib/db';
import { notifyEvent } from '../lib/notify';
import { settled } from '../lib/salva';
import { Card, Button, Field, Input, Select, Sheet, Badge, Empty, Loading, useToast, Textarea, Alert, ConfirmDialog } from '../components/ui';
import { fmtShort, fmtTime, fmtLong, capitalize, sortPlayers, toInputValue, toDate, seasonStart } from '../lib/format';
import { can, isClassicUx } from '../lib/permissions';
import { deleteEventCascade } from '../lib/remove';
import { refreshStats } from '../lib/stats';
import { errorText } from './Rosa';
import { buildTrainingMessage, copyText } from '../lib/callup';
import { attendanceSummary, publicSummary, reasonsRef, reasonsDoc, dayKey, ensureAttendanceSummaries } from '../lib/trainings';
import { collection, setDoc, serverTimestamp as ts } from 'firebase/firestore';
import CaricoSheet from '../components/CaricoSheet';
import { loadable } from '../lib/srpe';

const MOTIVI = { assente: 'Assente', giustificato: 'Giustificato', infortunato: 'Infortunato' };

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
  // La rosa serve solo a chi registra le presenze (il preparatore no).
  const { data: players } = useCollection('players', useMemo(() => [where('active', '==', true)], []), canAttend);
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
  const [attendFor, setAttendFor] = useState(null);
  const [loadFor, setLoadFor] = useState(null);
  const [removing, setRemoving] = useState(null);
  const [generating, setGenerating] = useState(false);
  const [openPast, setOpenPast] = useState(true);
  const [openUpcoming, setOpenUpcoming] = useState(true);

  /** Copia l'avviso e apre il gruppo: WhatsApp non precompila i messaggi di gruppo. */
  const announce = async (s) => {
    await copyText(buildTrainingMessage({ club, session: s }));
    toast(club.groupLink ? 'Avviso copiato: incolla nel gruppo' : 'Avviso copiato');
    if (club.groupLink) window.open(club.groupLink, '_blank', 'noopener');
  };
  const canDelete = can(user?.role, 'events.delete');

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
      setAttendFor({ id: ref.id, ...data });
    } catch (e) { toast(errorText(e), 'error'); }
  };

  if (loading) return <Loading />;

  // Una seduta annullata non riceve presenze: prima si ripristina (dalla seduta).
  const attendOn = (s) => (canAttend && !s.cancelled ? () => setAttendFor(s) : null);
  const twinOf = (s) => sessions.find((x) => x.id !== s.id && !x.cancelled && toDate(x.date) && toDate(s.date) && dayKey(toDate(x.date)) === dayKey(toDate(s.date)));
  const upcoming = sessions.filter((s) => (s.date?.toDate?.() || new Date(s.date)) >= new Date()).reverse();
  const past = sessions.filter((s) => (s.date?.toDate?.() || new Date(s.date)) < new Date());

  return (
    <>
      <div className="pagehead">
        <div><h1>Allenamenti</h1><p>{upcoming.filter((s) => !s.cancelled).length} sedute in programma</p></div>
        <div className="btnrow">
          {can(user?.role, 'training.plan') && isClassicUx(user?.role) && <Button size="sm" variant="secondary" onClick={() => navigate('/lavagna')}>🧲 Idee per seduta</Button>}
          {canWrite && <Button size="sm" variant="secondary" onClick={() => navigate('/importa?tipo=allenamenti')}>⬆ Importa</Button>}
          {canWrite && <Button size="sm" variant="secondary" onClick={() => setGenerating(true)}>🗓 Genera</Button>}
          {canWrite && <Button size="sm" onClick={() => setCreating(true)}>＋ Seduta</Button>}
          {canWrite && canAttend && !isClassicUx(user?.role) && <Button size="sm" variant="secondary" onClick={extraToday}>⚡ Extra di oggi</Button>}
        </div>
      </div>

      {error && <Alert level="error">Lettura degli allenamenti non riuscita: {error.code || error.message}</Alert>}

      {sessions.length === 0 && (
        <Card><Empty title="Nessun allenamento"
          action={canWrite && <Button onClick={() => setCreating(true)}>Crea la prima seduta</Button>}>
          Il gruppo si allena tre volte a settimana: inserisci le sedute per tracciare le presenze.
        </Empty></Card>
      )}

      {past.length > 0 && (
        <button className="grouphead grouphead--toggle" aria-expanded={openPast} onClick={() => setOpenPast((v) => !v)}>
          <span>{openPast ? '▾' : '▸'} Svolti</span> <small>{past.length}</small>
        </button>
      )}
      {openPast && (
        <div className="plist">
          {past.map((s) => <SessionRow key={s.id} s={s} onAttend={attendOn(s)} onDelete={canDelete ? () => setRemoving(s) : null} past
            onLoad={canLoad && loadable(s) ? () => setLoadFor(s) : null} load={votesOf.get(s.id)} counts={canAttend || canWrite} waiting={canLoad && !canAttend && !loadable(s)} />)}
        </div>
      )}

      {upcoming.length > 0 && (
        <button className="grouphead grouphead--toggle" aria-expanded={openUpcoming} onClick={() => setOpenUpcoming((v) => !v)}>
          <span>{openUpcoming ? '▾' : '▸'} In programma</span> <small>{upcoming.length}</small>
        </button>
      )}
      {openUpcoming && (
        <div className="plist">
          {upcoming.map((s) => <SessionRow key={s.id} s={s} onAttend={attendOn(s)} onDelete={canDelete ? () => setRemoving(s) : null} onAnnounce={canWrite ? () => announce(s) : null} counts={canAttend || canWrite} />)}
        </div>
      )}

      {removing && (autoFuture(removing) && !twinOf(removing) ? (
        // Una seduta futura del calendario automatico, eliminata, verrebbe
        // ricreata il giorno dopo (si rigenera dopo l'ultima in calendario):
        // si annulla, così resta il segno e non torna. Un doppione (stesso giorno di
        // un'altra seduta) invece si elimina davvero: il giorno resta occupato.
        <ConfirmDialog
          title="Annullare la seduta?"
          destructive
          confirmLabel="Annulla seduta"
          message={`Allenamento del ${fmtShort(removing.date)}, creato dal calendario automatico: se lo elimino viene ricreato. Lo segno come annullato: resta in calendario barrato e i giocatori ricevono l'avviso. Si può ripristinare dalla seduta.`}
          onConfirm={async () => {
            try {
              await updateDocument('events', removing.id, { cancelled: true, date: removing.date, updatedAt: serverTimestamp() });
              await audit(user, 'training.cancel', removing.id, {});
              toast('Seduta annullata');
            } catch (e) { toast(errorText(e), 'error'); }
          }}
          onClose={() => setRemoving(null)}
        />
      ) : (
        <ConfirmDialog
          title="Eliminare la seduta?"
          destructive
          confirmLabel="Elimina"
          message={`Allenamento del ${fmtShort(removing.date)}. Verranno rimosse anche le presenze registrate. L'operazione non è reversibile.`}
          onConfirm={async () => {
            try {
              await deleteEventCascade(removing.id, { role: user?.role, season: club.season });
              await audit(user, 'training.delete', removing.id, {});
              toast('Seduta eliminata');
            } catch (e) { toast(e.code ? errorText(e) : e.message, 'error'); }
          }}
          onClose={() => setRemoving(null)}
        />
      ))}

      {generating && (
        <GeneraSedute club={club} sessions={sessions} matches={matches} user={user} onClose={() => setGenerating(false)} />
      )}

      {creating && <SessionForm club={club} onSave={create} onClose={() => setCreating(false)} />}
      {attendFor && <Attendance session={attendFor} players={players} user={user} onClose={() => setAttendFor(null)} />}
      {loadFor && <CaricoSheet session={sessions.find((x) => x.id === loadFor.id) || loadFor} user={user} onClose={() => setLoadFor(null)} />}
    </>
  );
}

// `counts`: presenti e assenti della seduta (non per il preparatore, che vede solo il carico);
// `waiting`: seduta passata ancora senza presenze del mister.
const SessionRow = ({ s, onAttend, onDelete, onAnnounce, onLoad, load, past, counts = true, waiting = false }) => {
  const sum = s.attendanceSummary;
  const recorded = (sum?.total || 0) > 0;
  const absent = recorded ? sum.total - sum.present : 0;
  // Voti RPE dei presenti di oggi (chi è stato poi segnato assente non conta).
  const votes = onLoad ? Object.entries(load?.players || {}).filter(([pid, e]) => e.rpe != null && sum.players.includes(pid) && !sum.absent?.[pid]).length : 0;
  return (
    <div className="prow">
      <span className="prow__num">{s.cancelled ? '✕' : recorded ? '✓' : past ? '!' : '🏃'}</span>
      <span className="prow__body" onClick={onAttend || onLoad || undefined} style={onAttend || onLoad ? { cursor: 'pointer' } : undefined}>
        <span className="prow__name">{capitalize(fmtShort(s.date))} · {fmtTime(s.date)}</span>
        <span className="prow__meta">
          <span>{s.venue}</span>
          {s.focus && <span>🎯 {s.focus}</span>}
          {recorded && counts && !s.cancelled && <span>{sum.present} presenti · {absent} assenti</span>}
        </span>
      </span>
      {onAnnounce && !past && <button className="iconbtn" aria-label="Avvisa il gruppo" title="Avvisa il gruppo" onClick={onAnnounce}>💬</button>}
      {s.cancelled ? <Badge tone="red">Annullata</Badge>
        : onAttend ? <Badge tone={recorded ? 'green' : past ? 'orange' : 'red'}>{recorded ? 'Modifica' : past ? 'Da fare' : 'Presenze'}</Badge>
          : waiting && <span title="In attesa delle presenze del mister"><Badge tone="grey">In attesa</Badge></span>}
      {onLoad && (
        <button className={`badge badge--${votes >= sum.present ? 'green' : votes ? 'orange' : 'red'}`}
          style={{ border: 0, cursor: 'pointer', minHeight: 32 }} aria-label={`Carico RPE: ${votes} voti su ${sum.present}`} onClick={onLoad}>
          RPE {votes}/{sum.present}
        </button>
      )}
      {onDelete && <button className="iconbtn" aria-label="Elimina seduta" onClick={onDelete}>🗑</button>}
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

/** Seduta futura creata dal calendario automatico (non ancora annullata). */
export const autoFuture = (s, now = new Date()) => !!s?.auto && !s.cancelled && toDate(s.date) > now;

export function Attendance({ session, players: squad, user, onClose }) {
  const toast = useToast();
  const { club } = useClub();
  const q = useMemo(() => [where('eventId', '==', session.id)], [session.id]);
  const { data: rows, loading: rowsLoading, error: rowsError } = useCollection('attendance', q);

  // Chi è entrato in rosa dopo la seduta non va aggiunto, che la seduta sia già
  // registrata o la si registri in ritardo: risulterebbe presente a un
  // allenamento a cui non c'era. Per le sedute future non cambia nulla.
  const players = useMemo(() => {
    const recorded = new Set(rows.map((r) => r.playerId));
    const end = toDate(session.date) ? new Date(toDate(session.date)) : null;
    if (end) end.setHours(23, 59, 59, 999);
    const kept = squad.filter((p) => recorded.has(p.id) || !end || !toDate(p.createdAt) || toDate(p.createdAt) <= end);
    // Se «arrivati dopo» sarebbe mezza rosa, la data di creazione non è quella
    // d'arrivo (un'importazione l'ha riscritta): meglio non escludere nessuno.
    return kept.length < squad.length / 2 ? squad : kept;
  }, [squad, rows, session.date]);

  // Everyone is present unless listed here. Only absences get selected.
  const [absent, setAbsent] = useState(null);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);

  /**
   * Si parte dalle assenze già registrate, ma solo quando la lettura è finita:
   * leggere una collezione ancora vuota farebbe ripartire ogni seduta da zero
   * e il salvataggio successivo segnerebbe presenti tutti quanti.
   * Finché non si tocca nulla si segue ogni aggiornamento: la prima lettura può
   * venire dalla memoria del telefono, più vecchia di quanto salvato da altri.
   */
  useEffect(() => {
    if (touched || rowsLoading) return;
    const map = {};
    rows.filter((r) => r.status !== 'presente').forEach((r) => { map[r.playerId] = r.status; });
    setAbsent(map);
  }, [rows, rowsLoading, touched]);

  if (rowsError) {
    return (
      <Sheet title="Presenze" onClose={onClose}>
        <Alert level="error">
          Non riesco a leggere le presenze già registrate ({errorText(rowsError)}). Non salvo nulla per non
          sovrascrivere quelle esistenti: riprova fra poco.
        </Alert>
        <Button variant="ghost" onClick={onClose}>Chiudi</Button>
      </Sheet>
    );
  }
  if (absent === null) return <Sheet title="Presenze" onClose={onClose}><Loading /></Sheet>;

  const toggle = (pid) => { setTouched(true); setAbsent((a) => {
    const next = { ...a };
    if (next[pid]) delete next[pid]; else next[pid] = 'assente';
    return next;
  }); };
  const setReason = (pid, reason) => { setTouched(true); setAbsent((a) => ({ ...a, [pid]: reason })); };

  const absentCount = Object.keys(absent).length;
  const presentCount = players.length - absentCount;

  const save = async () => {
    setBusy(true);
    try {
      const batch = writeBatch(db);
      const rows = players.map((p) => ({ playerId: p.id, status: absent[p.id] || 'presente' }));
      rows.forEach((r) => {
        batch.set(doc(db, 'attendance', `${session.id}_${r.playerId}`), {
          eventId: session.id, ...r,
          updatedBy: user.uid, updatedAt: serverTimestamp()
        }, { merge: true });
      });
      // Lo stesso, in breve: con i motivi per lo staff, senza sulla seduta (la leggono tutti).
      const summary = attendanceSummary(rows);
      batch.set(reasonsRef(session.id), reasonsDoc(session, summary));
      batch.update(doc(db, 'events', session.id), { attendanceSummary: publicSummary(summary) });
      const partita = batch.commit();
      const late = await settled(partita);
      toast(late || `Presenze salvate: ${presentCount} presenti, ${absentCount} assenti`);
      // Registro e statistiche vengono dopo la conferma: se falliscono, il
      // salvataggio resta valido e non deve apparire come un errore.
      partita.then(() => {
        notifyEvent('attendance', session.id, { summary: `${presentCount} presenti, ${absentCount} assenti` });
        audit(user, 'attendance.save', session.id, { presenti: presentCount, assenti: absentCount })
          .catch((e) => console.warn('registro non aggiornato', e));
        refreshStats(players, club?.season).catch((e) => console.warn('statistiche non aggiornate', e));
      }).catch((e) => { if (late) toast(errorText(e), 'error'); });
      setBusy(false);
      onClose();
      return;
    } catch (e) {
      toast(errorText(e), 'error');
    }
    setBusy(false);
  };

  return (
    <Sheet title={`Presenze · ${fmtShort(session.date)}`} onClose={onClose}>
      <p style={{ color: 'var(--muted)', fontSize: 13.5 }}>{capitalize(fmtLong(session.date))} · {session.venue}</p>
      <Alert level="info">Tocca solo chi <strong>manca</strong>. Tutti gli altri risultano presenti.</Alert>

      <div className="chiprow">
        <span className="badge badge--green">Presenti: {presentCount}</span>
        <span className="badge badge--red">Assenti: {absentCount}</span>
        {absentCount > 0 && (
          <button className="chip" onClick={() => { setTouched(true); setAbsent({}); }}>Azzera assenze</button>
        )}
      </div>

      <div className="plist">
        {sortPlayers(players).map((p) => {
          const st = absent[p.id];
          return (
            <div key={p.id} className={`prow ${st ? 'prow--selected' : ''}`}>
              <button className="prow__check" aria-label={st ? 'Segna presente' : 'Segna assente'}
                onClick={() => toggle(p.id)}
                style={{ background: st ? 'var(--red)' : 'var(--green)', borderColor: st ? 'var(--red)' : 'var(--green)', cursor: 'pointer' }}>
                {st ? '✕' : '✓'}
              </button>
              <span className="prow__body" onClick={() => toggle(p.id)} style={{ cursor: 'pointer' }}>
                <span className="prow__name">{p.fullName}</span>
                <span className="prow__meta"><span>{st ? MOTIVI[st] : 'Presente'}</span></span>
              </span>
              {st && (
                <div className="btnrow" style={{ gap: 4 }}>
                  {Object.entries(MOTIVI).map(([k, label]) => (
                    <button key={k} className={`chip ${st === k ? 'chip--on' : ''}`} title={label}
                      onClick={() => setReason(p.id, k)}>{label[0]}</button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <p style={{ fontSize: 12, color: 'var(--muted)', marginTop: 8 }}>
        Per chi manca: A = assente · G = giustificato · I = infortunato
      </p>

      <div className="btnrow" style={{ marginTop: 12 }}>
        <Button onClick={save} disabled={busy}>{busy ? 'Salvo…' : `Salva (${presentCount} presenti)`}</Button>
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
