import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { doc, collection, getDoc, updateDoc, writeBatch, deleteField, serverTimestamp } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { useAuth } from '../../lib/auth';
import { useCollection, useDoc, useClub, where, orderBy, limit, audit } from '../../lib/db';
import { notifyEvent } from '../../lib/notify';
import { settled } from '../../lib/salva';
import {
  Card, Button, Field, Input, Select, Badge, Empty,
  Alert, Loading, useToast, ConfirmDialog
} from '../components/ui';
import {
  GROUPS, groupOf, sortPlayers, fmtShort, fmtTime, fmtLong, capitalize, toInputValue, toDate, plausibleMeeting, CALLUP_STATUS
} from '../../lib/format';
import { LIVE_STATUSES, callupFor, validateCallup, openBlocking, lastOverride, summarise, buildMessage, copyText, whatsappLink, logisticsPatch, trainingWindow, unexcusedAbsences } from '../../lib/callup';
import { ensureAttendanceSummaries, readReasons } from '../../lib/trainings';
import { buildInsights, insightLine, squadAlerts } from '../../lib/insights';
import { compBucket, isSuspendedFor, COMPS } from '../../lib/discipline';
import { useStaffDiscipline, staffAlerts, dayIso } from '../../lib/staffDiscipline';
import { staffAlertText } from '../components/Discipline';
import { can, isClassicUx } from '../lib/permissions';
import { errorText } from './Rosa';

const STEPS = ['Partita', 'Convocati', 'Messaggio'];

/**
 * Chi prepara le convocazioni le modifica; il direttore sportivo le legge. Due
 * componenti: le ricerche dell'editor (bozze, assenze) a lui sono negate.
 */
export default function Convocazione() {
  const { user } = useAuth();
  return can(user?.role, 'callup.draft') ? <Editor /> : <Lettura />;
}

function Editor() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { club } = useClub();
  const toast = useToast();

  const canPublish = can(user?.role, 'callup.publish');
  const canOverride = can(user?.role, 'callup.override');
  const canSetLineup = can(user?.role, 'lineup.write');

  const { data: existing, loading: loadingCallup } = useDoc('callups', id, !!id);
  const eventsQ = useMemo(() => [where('type', '==', 'match'), limit(120)], []);
  const { data: allEvents } = useCollection('events', eventsQ);
  /**
   * Prima le gare da giocare, dalla più vicina; poi quelle passate, dalla più
   * recente. Si convoca per la prossima partita, non per quella di ieri.
   */
  const events = useMemo(() => {
    const now = Date.now();
    const ms = (e) => toDate(e.date)?.getTime() || 0;
    const future = allEvents.filter((e) => ms(e) >= now).sort((x, y) => ms(x) - ms(y));
    const past = allEvents.filter((e) => ms(e) < now).sort((x, y) => ms(y) - ms(x));
    return [...future, ...past];
  }, [allEvents]);
  const { data: players, loading: loadingPlayers } = useCollection('players', useMemo(() => [where('active', '==', true)], []));
  const insights = useMemo(
    () => buildInsights({ players, club }),
    [players, club]
  );

  const [step, setStep] = useState(0);
  const [eventId, setEventId] = useState(params.get('event') || '');
  const [selected, setSelected] = useState([]);
  const [logistics, setLogistics] = useState(null);
  const [options, setOptions] = useState({ short: false, withPositions: true, withLogistics: true });
  const [confirmDialog, setConfirmDialog] = useState(null);
  const [busy, setBusy] = useState(false);
  const [inCoda, setInCoda] = useState(false); // salvata sul telefono, il server non l'ha ancora confermata

  const event = useMemo(() => events.find((e) => e.id === eventId), [events, eventId]);
  // Una nuova convocazione per una gara che ne ha già una: varrebbe l'ultima
  // salvata, e una bozza nasconderebbe quella inviata. Si propone di aprire la prima.
  const sameQ = useMemo(() => [where('eventId', '==', eventId || '-')], [eventId]);
  const { data: sameEvent } = useCollection('callups', sameQ, !id && !!eventId);
  const already = !id && eventId ? callupFor(sameEvent, eventId, { drafts: true }) : null;

  // Assenze non giustificate negli allenamenti dall'ultima partita: solo un avviso.
  const [openedAt] = useState(() => new Date());
  const week = useMemo(() => trainingWindow(event, allEvents, openedAt), [event, allEvents, openedAt]);
  const fromMs = week ? week.from.getTime() : null;
  const toMs = week ? week.to.getTime() : null;
  const weekQ = useMemo(() => (fromMs === null ? [] : [where('date', '>=', new Date(fromMs)), where('date', '<', new Date(toMs))]), [fromMs, toMs]);
  const { data: weekEvents } = useCollection('events', weekQ, fromMs !== null);
  const [unexcused, setUnexcused] = useState({});
  useEffect(() => {
    // Solo le sedute della finestra di questa partita: cambiando gara la query
    // precedente resta in memoria (anche se la nuova gara non ha una finestra).
    const sessions = fromMs === null ? [] : weekEvents.filter((e) => {
      const at = toDate(e.date)?.getTime();
      return e.type === 'training' && !e.cancelled && at >= fromMs && at < toMs;
    });
    if (!sessions.length) { setUnexcused({}); return undefined; }
    let alive = true;
    ensureAttendanceSummaries(sessions)
      .then((summaries) => readReasons(sessions, summaries))
      .then((reasons) => { if (alive) setUnexcused(unexcusedAbsences(sessions, reasons)); })
      // Senza i riepiloghi delle sedute vecchie si usano almeno quelli già salvati.
      .catch(() => { if (alive) setUnexcused(unexcusedAbsences(sessions, {})); });
    return () => { alive = false; };
  }, [weekEvents, fromMs, toMs]);
  // Diffide e squalifiche contano solo nella competizione della partita.
  const bucket = event ? compBucket(event.competition) : null;
  const alerts = useMemo(() => squadAlerts(players, insights, bucket), [players, insights, bucket]);
  const absentees = useMemo(() => players.filter((p) => unexcused[p.id]?.length).map((p) => ({ p, dates: unexcused[p.id] })), [players, unexcused]);
  // Staff fermo o in diffida per questa gara (stessa competizione; «fino al» vale per ogni gara).
  const staffPeople = useStaffDiscipline({ club });
  const staffWatch = useMemo(() => staffAlerts(staffPeople, bucket, event ? dayIso(event.date) : null), [staffPeople, bucket, event]);
  const absenceText = (list) => list.map(({ p, dates }) => `${p.fullName} (${dates.map((d) => fmtShort(d)).join(', ')})`).join('; ');

  // hydrate from an existing call-up
  // Una volta per versione: dopo un proprio salvataggio lo stato è già quello
  // e non si torna al passo dei convocati; si ricarica solo se l'ha cambiata un altro.
  const hydratedVersion = useRef(null);
  useEffect(() => {
    if (!existing) return;
    const v = `${existing.id}:${existing.version || 0}`;
    if (hydratedVersion.current === v) return;
    const ownSave = hydratedVersion.current?.startsWith(`${existing.id}:`) && existing.updatedBy === user?.uid;
    hydratedVersion.current = v;
    if (ownSave) return;
    setEventId(existing.eventId);
    setSelected(existing.players || []);
    setLogistics(existing.logistics || null);
    if (existing.options) setOptions(existing.options);
    // Chi riceve una convocazione pronta va dritto al messaggio da inviare.
    setStep(existing.status === 'da_revisionare' && existing.readyBy !== user?.uid ? 2 : 1);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existing]);

  // default logistics from the fixture
  useEffect(() => {
    if (!event || logistics) return;
    setLogistics({
      // Il campo di casa solo per le gare in casa: in trasferta si lascia vuoto da compilare.
      venue: event.venue || (event.home !== false ? club.homeStadium : ''),
      venueAddress: event.venueAddress || '',
      meetingTime: toInputValue(plausibleMeeting(event.date, event.meetingTime))
    });
  }, [event, club, logistics]);

  // Ritrovo salvato nella bozza ma non plausibile per l'inizio attuale (mezzanotte,
  // o dopo il fischio perché l'orario della partita è cambiato): quello della
  // partita se va bene, altrimenti 75 minuti prima.
  useEffect(() => {
    if (!event?.date || !logistics?.meetingTime) return;
    const fixed = plausibleMeeting(event.date, logistics.meetingTime);
    if (fixed && toInputValue(fixed) !== logistics.meetingTime) {
      const better = plausibleMeeting(event.date, event.meetingTime);
      setLogistics((l) => ({ ...l, meetingTime: toInputValue(better) }));
    }
  }, [event?.date, event?.meetingTime, logistics?.meetingTime]);


  const selectedPlayers = useMemo(() => players.filter((p) => selected.includes(p.id)), [players, selected]);
  const warnings = useMemo(
    () => validateCallup({ selected: selectedPlayers, maxCallup: club.maxCallup || 20, competition: event?.competition || '', insights, module: club.defaultModule }),
    [selectedPlayers, club.maxCallup, club.defaultModule, event?.competition, insights]
  );
  const blocking = warnings.filter((w) => w.level === 'error');
  // Avvisi già motivati dall'allenatore su questa convocazione: chi la manda poi
  // (il dirigente) non resta bloccato dagli stessi avvisi. Uno nuovo o diverso
  // (altro giocatore, altro problema) torna a bloccare.
  const { data: versions } = useCollection(`callups/${id}/versions`, [], !!id);
  const override = useMemo(() => lastOverride(versions, existing), [versions, existing]);
  const stillOpen = openBlocking(blocking, override);
  const acknowledged = new Set(blocking.filter((w) => !stillOpen.includes(w)).map((w) => w.msg));
  const stats = summarise(selectedPlayers);

  const match = useMemo(() => ({
    opponent: event?.opponent,
    competition: event?.competition,
    home: event?.home,
    date: event?.date,
    venue: logistics?.venue,
    venueAddress: logistics?.venueAddress,
    meetingTime: logistics?.meetingTime ? new Date(logistics.meetingTime) : null
  }), [event, logistics]);

  const generated = useMemo(
    () => (event ? buildMessage({ club, match, selected: selectedPlayers, options }) : ''),
    [club, match, selectedPlayers, options, event]
  );
  // Always regenerated from the fixture and the selected players: a stored
  // text would resurface outdated wording when an old call-up is reopened.
  const message = generated;

  const toggle = (pid) => setSelected((s) => (s.includes(pid) ? s.filter((x) => x !== pid) : [...s, pid]));

  const selectAll = () => setSelected(players.filter((p) => !p.injury?.active).map((p) => p.id));
  const excludeInjured = () => setSelected((s) => s.filter((pid) => !players.find((p) => p.id === pid)?.injury?.active));

  const { data: previousCallups } = useCollection('callups', useMemo(() => [orderBy('matchDate', 'desc'), limit(2)], []));
  const copyPrevious = () => {
    const prev = previousCallups.find((c) => c.id !== id);
    if (!prev) return toast('Nessuna convocazione precedente', 'error');
    // Solo chi è ancora in rosa: un archiviato non compare in lista ma restava fra i convocati salvati.
    const list = (prev.players || []).filter((pid) => players.some((p) => p.id === pid));
    setSelected(list);
    toast(`Copiati ${list.length} convocati dalla gara con ${prev.opponent}`);
  };

  // Già arrivata ai giocatori: finché non cambia stato la vedono in app.
  const live = !!existing && LIVE_STATUSES.includes(existing.status);

  /** `sending` falso: si aggiorna in app una convocazione già inviata, senza rimandare il messaggio. */
  const persist = async (status, overrideReason, { sending = true } = {}) => {
    setBusy(true);
    const payload = {
      eventId,
      opponent: event.opponent,
      competition: event.competition,
      matchDate: event.date,
      seasonId: club.season,
      players: selected,
      logistics,
      options,
      message,
      status,
      version: (existing?.version || 0) + 1,
      confirmed: existing?.confirmed || [],
      declined: existing?.declined || [],
      updatedBy: user.uid,
      updatedByName: user.name,
      updatedAt: serverTimestamp(),
      ...(existing ? {} : { createdBy: user.uid, createdByName: user.name, createdAt: serverTimestamp() }),
      ...(status === 'pubblicata' && sending ? { publishedAt: serverTimestamp() } : {}),
      ...(status === 'condivisa' && sending ? { sharedAt: serverTimestamp(), sharedByName: user.name } : {}),
      // Passaggio di mano: il mister la prepara, il dirigente la manda al gruppo.
      ...(status === 'da_revisionare' ? { readyAt: serverTimestamp(), readyBy: user.uid, readyByName: user.name } : {}),
      // La motivazione sta solo nello storico (versions): questo documento lo leggono i giocatori.
      ...(existing ? { overrideReason: deleteField(), overrideWarnings: deleteField() } : {})
    };

    const ref = existing ? doc(db, 'callups', existing.id) : doc(collection(db, 'callups'));
    const avvisa = () => notifyEvent('callups', ref.id, payload, existing ? 'update' : 'add');
    let late = '';
    // Come nella versione di tutti: lista e storico insieme, e senza rete restano
    // in coda sul telefono invece di lasciare i pulsanti fermi.
    try {
      const batch = writeBatch(db);
      batch.set(ref, payload, { merge: true });
      batch.set(doc(collection(db, 'callups', ref.id, 'versions')), {
        version: payload.version, status, players: selected, logistics,
        by: user.name, at: serverTimestamp(), reason: overrideReason || null,
        ...(overrideReason ? { warnings: blocking.map((w) => w.msg) } : {})
      });
      const partita = batch.commit();
      late = await settled(partita);
      setInCoda(!!late);
      if (late) partita.then(() => { avvisa(); toast('La linea è tornata: convocazione partita'); }, (e) => toast(errorText(e), 'error')).finally(() => setInCoda(false));
    } catch (e) {
      setBusy(false);
      toast(errorText(e), 'error');
      return null;
    }
    // Inviata al gruppo: ritrovo e campo del messaggio diventano quelli della partita in app.
    if (status === 'condivisa' || status === 'pubblicata') {
      const patch = logisticsPatch(event, logistics);
      const riporta = patch && updateDoc(doc(db, 'events', eventId), { ...patch, updatedAt: serverTimestamp() }).catch((e) => console.warn('logistica non riportata sulla partita', e));
      if (!late) await riporta;
    }
    if (status !== 'bozza') {
      const registro = audit(user, `callup.${status}`, ref.id, {
        opponent: event.opponent, count: selected.length, override: overrideReason || null
      });
      if (!late) await registro;
    }
    if (!late) avvisa();
    setBusy(false);
    toast(late || (!sending ? 'Aggiornata in app: ricordati di avvisare il gruppo' : status === 'bozza' ? 'Bozza salvata' : 'Convocazione registrata'));
    if (!existing) navigate(`/convocazioni/${ref.id}`, { replace: true });
    return late ? null : ref.id;
  };

  /**
   * WhatsApp non consente di precompilare un messaggio in un gruppo: il testo
   * va negli appunti e il gruppo si apre pronto per incollare.
   */
  // Destinatario singolo della convocazione: se non impostato, si usa quello
  // della distinta, che di solito è la stessa persona.
  const directPhone = (club.convocazionePhone || club.distintaPhone || '').replace(/\D/g, '');
  const directName = club.convocazioneNome || club.distintaNome || directPhone;

  // WhatsApp si apre subito, prima di aspettare il salvataggio: dopo un'attesa
  // di rete il telefono (iPhone in particolare) blocca l'apertura, e senza
  // rete al campo il salvataggio non risponde finché non torna la linea.
  const sendDirect = async (reason) => {
    window.open(whatsappLink(directPhone, message), '_blank', 'noopener');
    if (await persist('condivisa', reason)) toast(`Convocazione inviata a ${directName}`);
  };

  const shareToGroup = async (reason) => {
    await copyText(message);
    if (club.groupLink) window.open(club.groupLink, '_blank', 'noopener');
    if (await persist('condivisa', reason)) {
      toast(club.groupLink
        ? 'Messaggio copiato: tieni premuto nel gruppo e incolla'
        : 'Messaggio copiato');
    }
  };

  /** Un solo gesto: condividere è anche pubblicare, avvisi compresi. */
  /** Ogni invio passa dagli stessi controlli, qualunque sia la destinazione. */
  const withChecks = (action) => () => {
    if (stillOpen.length && canOverride) {
      setConfirmDialog({
        title: 'Procedere con avvisi aperti?',
        message: `Ci sono ${stillOpen.length} avvisi bloccanti. Puoi procedere solo motivando la scelta: la motivazione resta nel log e la responsabilità della lista è dell'allenatore.`,
        requireReason: true,
        onConfirm: (r) => action(r)
      });
      return;
    }
    if (stillOpen.length && !canOverride) {
      toast("Ci sono avvisi bloccanti: serve l'allenatore per procedere", 'error');
      return;
    }
    // Avvisi già motivati: la motivazione dell'allenatore resta e si riporta.
    action(blocking.length ? override?.reason : undefined);
  };

  const shareAndPublish = withChecks(shareToGroup);

  // Il mister non manda più il testo su WhatsApp al dirigente: segna la
  // convocazione come pronta e il dirigente riceve una notifica.
  const senderName = club.convocazioneNome || 'il dirigente';
  // Nell'esperienza classica il mister invia ancora il messaggio su WhatsApp, come al 9 ottobre.
  const classic = isClassicUx(user?.role);
  const isHandoff = ['head_coach', 'assistant_coach'].includes(user?.role) && !classic;
  const markReady = withChecks(async (reason) => {
    if (await persist('da_revisionare', reason)) toast(`Pronta: ${senderName} riceve una notifica per inviarla al gruppo`);
  });
  const waitingForMe = existing?.status === 'da_revisionare' && existing.readyBy !== user?.uid && can(user?.role, 'callup.share');
  const atTime = (v) => (toDate(v) ? fmtTime(v) : '');
  const sendAndPublish = withChecks(sendDirect);
  // Convocazione già inviata e poi corretta: resta visibile ai giocatori, con la lista nuova.
  // «Salva bozza» la riportava a bozza e a loro spariva («non sono ancora uscite»).
  const updateLive = withChecks((reason) => persist(existing.status, reason, { sending: false }));

  if (loadingPlayers || (id && loadingCallup)) return <Loading />;

  return (
    <>
      <div className="pagehead">
        <div>
          <h1>{existing ? `vs ${existing.opponent}` : 'Nuova convocazione'}</h1>
          <p>{event ? `${capitalize(fmtLong(event.date))} · ${fmtTime(event.date)}` : 'Seleziona la partita'}</p>
        </div>
        {existing && <Badge tone={{ bozza: 'grey', da_revisionare: 'orange', annullata: 'red', chiusa: 'grey' }[existing.status] || 'green'}>{CALLUP_STATUS[existing.status] || existing.status}</Badge>}
      </div>

      {already && !busy && (
        <Alert level="warn">
          Per questa gara c'è già una convocazione ({(CALLUP_STATUS[already.status] || already.status).toLowerCase()}, {(already.players || []).length} giocatori). Se ne salvi una nuova, vale quella.
          <div className="btnrow" style={{ marginTop: 6 }}>
            <Button size="sm" onClick={() => navigate(`/convocazioni/${already.id}`)}>Apri quella esistente</Button>
          </div>
        </Alert>
      )}

      {inCoda && <Alert level="warn">Senza rete: la lista è salvata su questo telefono e non è ancora partita. Tieni aperta l'app finché non torna la linea.</Alert>}

      <div className="chiprow">
        {STEPS.map((s, i) => (
          <button key={s} className={`chip ${step === i ? 'chip--on' : ''}`}
            onClick={() => setStep(i)} disabled={i > 0 && !eventId}>
            {i + 1}. {s}
          </button>
        ))}
      </div>

      {waitingForMe && (
        <Card title="📋 Pronta da inviare">
          <p style={{ marginTop: 0, fontSize: 14 }}>
            {existing.readyByName || 'Il mister'} l'ha preparata{existing.readyAt ? ` alle ${atTime(existing.readyAt)}` : ''}: {(existing.players || []).length} convocati.
            Controlla il messaggio qui sotto e invialo al gruppo.
          </p>
          <div className="btnrow">
            <Button onClick={shareAndPublish} disabled={busy}>{club.groupLink ? 'Invia al gruppo' : 'Copia il messaggio'}</Button>
            <Button variant="ghost" onClick={() => setStep(1)}>Rivedi i convocati</Button>
          </div>
        </Card>
      )}
      {existing?.status === 'da_revisionare' && !waitingForMe && (
        <Alert level="info">Pronta{existing.readyAt ? ` dalle ${atTime(existing.readyAt)}` : ''}: in attesa che {senderName} la invii al gruppo.</Alert>
      )}
      {!inCoda && existing?.status === 'condivisa' && existing.sharedByName && (
        <Alert level="ok">Inviata al gruppo da {existing.sharedByName}{existing.sharedAt ? ` alle ${atTime(existing.sharedAt)}` : ''}.</Alert>
      )}

      {/* ---------- step 1: match + logistics ---------- */}
      {step === 0 && (
        <Card title="Partita e logistica">
          <Field label="Partita">
            <Select value={eventId} onChange={(e) => { setEventId(e.target.value); setLogistics(null); }}>
              <option value="">Seleziona…</option>
              {events.map((e) => (
                <option key={e.id} value={e.id}>
                  {fmtShort(e.date)} {fmtTime(e.date)} — {e.home === false ? `${e.opponent} (trasferta)` : e.opponent}
                </option>
              ))}
            </Select>
          </Field>

          {!events.length && <Alert level="info">Nessuna partita in calendario. Aggiungila dalla sezione Partite.</Alert>}

          {logistics && (
            <>
              <Field label="Impianto"><Input value={logistics.venue} onChange={(e) => setLogistics({ ...logistics, venue: e.target.value })} /></Field>
              <Field label="Indirizzo"><Input value={logistics.venueAddress} onChange={(e) => setLogistics({ ...logistics, venueAddress: e.target.value })} /></Field>
              <Field label="Ritrovo"><Input type="datetime-local" value={logistics.meetingTime} onChange={(e) => setLogistics({ ...logistics, meetingTime: e.target.value })} /></Field>
              <p><small>L'indirizzo genera il link a Google Maps nel messaggio: scrivilo completo di via e città.</small></p>
              <Button block onClick={() => setStep(1)}>Continua ai convocati</Button>
            </>
          )}
        </Card>
      )}

      {/* ---------- step 2: selection ---------- */}
      {step === 1 && (
        <>
          <Card>
            <div className="spread" style={{ marginBottom: 8 }}>
              <strong style={{ fontSize: 20, fontFamily: 'var(--display)' }}>{stats.total} convocati</strong>
              <small>massimo {club.maxCallup || 20}</small>
            </div>
            <div className="chiprow" style={{ marginBottom: 0 }}>
              <span className="badge badge--grey">🧤 {stats.portieri}</span>
              <span className="badge badge--grey">🛡️ {stats.difensori}</span>
              <span className="badge badge--grey">⚙️ {stats.centrocampisti}</span>
              <span className="badge badge--grey">⚡ {stats.attaccanti}</span>
            </div>
            <div className="btnrow" style={{ marginTop: 10 }}>
              <Button size="sm" variant="secondary" onClick={selectAll}>Seleziona tutti</Button>
              <Button size="sm" variant="ghost" onClick={excludeInjured}>Escludi infortunati</Button>
              <Button size="sm" variant="ghost" onClick={copyPrevious}>Copia precedente</Button>
              <Button size="sm" variant="ghost" onClick={() => setSelected([])}>Azzera</Button>
            </div>
          </Card>

          {(alerts.diffidati.length > 0 || alerts.squalificati.length > 0 || alerts.dimenticati.length > 0 || absentees.length > 0
            || staffWatch.squalificati.length > 0 || staffWatch.diffidati.length > 0) && (
            <Card title="Da tenere d'occhio">
              {alerts.squalificati.length > 0 && (
                <Alert level="error">
                  Squalificati{bucket && COMPS[bucket] ? ` in ${COMPS[bucket].label}` : ''}: {alerts.squalificati.map((p) => p.fullName).join(', ')}. Non possono essere convocati.
                </Alert>
              )}
              {alerts.diffidati.length > 0 && (
                <Alert level="warn">
                  In diffida{bucket && COMPS[bucket] ? ` in ${COMPS[bucket].label}` : ''}: alla prossima ammonizione saltano una gara. {alerts.diffidati.map((p) => p.fullName).join(', ')}.
                </Alert>
              )}
              {staffWatch.squalificati.length > 0 && (
                <Alert level="error">
                  Staff squalificato per questa gara: {staffAlertText(staffWatch.squalificati)}. Non può andare in panchina né in distinta.
                </Alert>
              )}
              {staffWatch.diffidati.length > 0 && (
                <Alert level="warn">
                  Staff in diffida{bucket && COMPS[bucket] ? ` in ${COMPS[bucket].label}` : ''}: alla prossima ammonizione salta una gara. {staffWatch.diffidati.map(({ person }) => `${person.name} (${person.roleLabel.toLowerCase()})`).join(', ')}.
                </Alert>
              )}
              {absentees.length > 0 && (
                <Alert level="warn">
                  Assenti senza giustificazione agli allenamenti{week ? ` dal ${fmtShort(week.from)}` : ''}: {absenceText(absentees)}.
                  {absentees.some(({ p }) => selected.includes(p.id)) && ` Già tra i convocati: ${absentees.filter(({ p }) => selected.includes(p.id)).map(({ p }) => p.fullName).join(', ')}.`}
                </Alert>
              )}
              {alerts.dimenticati.length > 0 && (
                <Alert level="info">
                  Si allenano con continuità ma non giocano da tempo: {alerts.dimenticati.map((p) => p.fullName).join(', ')}.
                </Alert>
              )}
            </Card>
          )}

          {warnings.length > 0 && (
            <Card title="Controlli sulla lista">
              {warnings.slice(0, 8).map((w, i) => (
                <Alert key={i} level={w.level === 'error' ? 'error' : w.level === 'warn' ? 'warn' : 'info'}>{w.msg}</Alert>
              ))}
              {warnings.length > 8 && <small>e altri {warnings.length - 8} avvisi.</small>}
            </Card>
          )}

          {GROUPS.map((g) => {
            const list = sortPlayers(players.filter((p) => groupOf(p.position) === g.key));
            if (!list.length) return null;
            return (
              <div key={g.key}>
                <div className="grouphead">
                  {g.emoji} {g.label}
                  <small>{list.filter((p) => selected.includes(p.id)).length}/{list.length}</small>
                  <button className="chip" style={{ marginLeft: 'auto' }}
                    onClick={() => setSelected((s) => [...new Set([...s, ...list.filter((p) => !p.injury?.active).map((p) => p.id)])])}>
                    + tutto il reparto
                  </button>
                </div>
                <div className="plist">
                  {list.map((p) => {
                    const on = selected.includes(p.id);
                    return (
                      <button key={p.id} className={`prow ${on ? 'prow--selected' : ''}`} onClick={() => toggle(p.id)}>
                        <span className="prow__check">{on ? '✓' : ''}</span>
                        <span className="prow__body">
                          <span className="prow__name">{p.fullName}</span>
                          <span className="prow__meta">
                            <span>{p.position}</span>
                            {p.secondaryPosition && <span>/ {p.secondaryPosition}</span>}
                            {insightLine(insights[p.id]) && <span>{insightLine(insights[p.id])}</span>}
                          </span>
                        </span>
                        {isSuspendedFor(p, bucket, insights[p.id]) && <Badge tone="purple">Squalificato</Badge>}
                        {!isSuspendedFor(p, bucket, insights[p.id]) && (bucket ? insights[p.id]?.diffidaIn?.includes(bucket) : insights[p.id]?.diffidato) && <Badge tone="orange">Diffidato</Badge>}
                        {p.injury?.active && <Badge tone="blue">Infortunato</Badge>}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}

          <div className="btnrow" style={{ marginTop: 18 }}>
            <Button onClick={() => setStep(2)} disabled={!selected.length}>Vai al messaggio</Button>
            {live
              ? <Button variant="ghost" onClick={updateLive} disabled={busy || !selected.length}>Aggiorna in app senza reinviare</Button>
              : <Button variant="ghost" onClick={() => persist('bozza')} disabled={busy}>Salva bozza</Button>}
          </div>
          {live && <p><small>I giocatori vedono subito la nuova lista. Il messaggio nel gruppo resta quello vecchio finché non lo rimandi.</small></p>}
        </>
      )}

      {/* ---------- step 3: message ---------- */}
      {step === 2 && event && (
        <>
          {absentees.some(({ p }) => selected.includes(p.id)) && (
            <Alert level="warn">
              Tra i convocati, assenti senza giustificazione agli allenamenti della settimana: {absenceText(absentees.filter(({ p }) => selected.includes(p.id)))}.
            </Alert>
          )}
          <Card title="Messaggio WhatsApp" action={<Badge tone="grey">{message.length} caratteri</Badge>}>
            <div className="msgbox">{message}</div>

            <div className="btnrow" style={{ marginTop: 12 }}>
              {isHandoff && !live && (
                <Button onClick={markReady} disabled={busy}>✅ Pronta per {senderName}</Button>
              )}
              {directPhone && (!isHandoff || live) && (
                <Button onClick={sendAndPublish} disabled={busy}>
                  Invia a {directName}
                </Button>
              )}
              <Button variant={directPhone || isHandoff ? 'secondary' : 'primary'} onClick={shareAndPublish} disabled={busy}>
                {club.groupLink ? 'Copia e apri il gruppo' : 'Copia messaggio'}
              </Button>
              {canSetLineup && (
                <Button variant="ghost" onClick={() => navigate(`/formazioni?event=${eventId}`)}>
                  {classic ? 'Formazione per la distinta' : 'Titolari e numeri ›'}
                </Button>
              )}
            </div>

            <Alert level="info">
              {isHandoff && !live && `«Pronta per ${senderName}» gli manda una notifica: la invia lui al gruppo, senza passare da WhatsApp. `}
              {directPhone && (!isHandoff || live) && `Il primo pulsante apre la chat con ${directName} (${directPhone}) e il messaggio è già scritto. `}
              {club.groupLink
                ? 'Il messaggio viene copiato negli appunti e il gruppo si apre: tieni premuto nel campo di testo e incolla. La convocazione viene salvata come condivisa.'
                : 'Il messaggio viene copiato: incollalo nel gruppo. Imposta il link del gruppo in Impostazioni per aprirlo con un tocco.'}
            </Alert>
          </Card>

          {blocking.length > 0 && (
            <Card title="Avvisi bloccanti">
              {blocking.map((w, i) => <Alert key={i} level={acknowledged.has(w.msg) ? 'warn' : 'error'}>{w.msg}{acknowledged.has(w.msg) ? ' (già motivato dall\'allenatore)' : ''}</Alert>)}
              {stillOpen.length === 0 && override && <p><small>Motivazione dell'allenatore: «{override.reason}». Si può inviare.</small></p>}
              {stillOpen.length > 0 && !canOverride && <p><small>Solo l'allenatore può procedere motivando la scelta.</small></p>}
            </Card>
          )}
        </>
      )}

      {confirmDialog && (
        <ConfirmDialog {...confirmDialog} confirmLabel="Procedi comunque" onClose={() => setConfirmDialog(null)} />
      )}
    </>
  );
}

/** La convocazione per chi non può modificarla: lista per reparto e messaggio da copiare. */
function Lettura() {
  const { id } = useParams();
  const toast = useToast();
  // Lettura singola: una bozza (o una convocazione ritirata) gli è negata, e un
  // ascolto negato manda in errore Firestore anche sulle pagine dopo.
  const [callup, setCallup] = useState(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    getDoc(doc(db, 'callups', id))
      .then((d) => { if (alive) setCallup(d.exists() ? { id: d.id, ...d.data() } : null); })
      .catch(() => { if (alive) setCallup(null); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [id]);
  // Tutta la rosa: in una convocazione vecchia può esserci chi ora è archiviato.
  const { data: players, loading: loadingPlayers } = useCollection('players');
  if (loading || loadingPlayers) return <Loading />;
  if (!callup) return <Card><Empty title="Convocazione non disponibile">Non è ancora stata inviata, oppure è stata eliminata.</Empty></Card>;

  const called = players.filter((p) => (callup.players || []).includes(p.id));
  const message = callup.message || '';
  return (
    <>
      <div className="pagehead">
        <div>
          <h1>{`vs ${callup.opponent}`}</h1>
          <p>{`${capitalize(fmtLong(callup.matchDate))} · ${fmtTime(callup.matchDate)}`}</p>
        </div>
        <Badge tone="green">{(callup.players || []).length} convocati</Badge>
      </div>
      {GROUPS.map((g) => {
        const list = sortPlayers(called.filter((p) => groupOf(p.position) === g.key));
        if (!list.length) return null;
        return (
          <div key={g.key}>
            <div className="grouphead">{g.emoji} {g.label} <small>{list.length}</small></div>
            <div className="plist">
              {list.map((p) => (
                <div key={p.id} className="prow">
                  <span className="prow__num">{p.position}</span>
                  <span className="prow__body"><span className="prow__name">{p.fullName}</span></span>
                </div>
              ))}
            </div>
          </div>
        );
      })}
      {message && (
        <Card title="Messaggio inviato al gruppo">
          <div className="msgbox">{message}</div>
          <div className="btnrow" style={{ marginTop: 12 }}>
            <Button variant="secondary" onClick={async () => { await copyText(message); toast('Messaggio copiato'); }}>Copia il messaggio</Button>
          </div>
        </Card>
      )}
    </>
  );
}
