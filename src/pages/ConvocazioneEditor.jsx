import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { doc, collection, getDoc, updateDoc, writeBatch, deleteField, serverTimestamp } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAuth } from '../lib/auth';
import { useCollection, useDoc, useClub, where, orderBy, limit, audit } from '../lib/db';
import { notifyEvent } from '../lib/notify';
import {
  Card, Button, Field, Input, Select, Sheet, Empty,
  Alert, Loading, useToast, ConfirmDialog
} from '../components/ui';
import Icon from '../components/Icon';
import { Nome, Reparto, Riga } from '../components/Foglio';
import {
  GROUPS, groupOf, sortPlayers, fmtShort, fmtTime, fmtDay, capitalize, toInputValue, toDate, plausibleMeeting, CALLUP_STATUS
} from '../lib/format';
import { nomiCorti, inNome } from '../lib/nomi';
import { useTestata } from '../lib/testata';
import { leggiBozza, tieniBozza, togliBozza, cambiata } from '../lib/bozza';
import { settled } from '../lib/salva';
import { deleteOne } from '../lib/remove';
import { LIVE_STATUSES, callupFor, validateCallup, openBlocking, lastOverride, buildMessage, copyText, whatsappLink, logisticsPatch, trainingWindow, unexcusedAbsences } from '../lib/callup';
import { ensureAttendanceSummaries, readReasons } from '../lib/trainings';
import { buildInsights, squadAlerts } from '../lib/insights';
import { compBucket, isSuspendedFor, COMPS } from '../lib/discipline';
import { useStaffDiscipline, staffAlerts, dayIso } from '../lib/staffDiscipline';
import { staffAlertText } from '../components/Discipline';
import { can, isClassicUx } from '../lib/permissions';
import { errorText } from './Rosa';

/** Da chi si parte per fare la lista. */
const PARTENZE = [['tutti', 'Tutti'], ['ultima', 'Ultima gara'], ['zero', 'Da zero']];
/** Sotto questo numero non si scende in campo. */
const MINIMO = 11;

/**
 * Chi prepara le convocazioni le modifica; il direttore sportivo le legge. Due
 * componenti: le ricerche dell'editor (bozze, assenze) a lui sono negate.
 */
export default function Convocazione() {
  const { user } = useAuth();
  return can(user?.role, 'callup.draft') ? <Editor /> : <Lettura />;
}

/**
 * La lista in una pagina: dentro ci sono già tutti i disponibili, si toglie chi
 * resta fuori e si manda. Infortunati e squalificati partono fuori, con il
 * motivo scritto; convocarli si può, con la motivazione dell'allenatore.
 */
function Editor() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { club } = useClub();
  const toast = useToast();

  const canOverride = can(user?.role, 'callup.override');
  const canSetLineup = can(user?.role, 'lineup.write');

  const { data: existing, loading: loadingCallup, ready: callupReady } = useDoc('callups', id, !!id);
  const eventsQ = useMemo(() => [where('type', '==', 'match'), limit(120)], []);
  const { data: allEvents, loading: loadingEvents } = useCollection('events', eventsQ);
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
  const nomi = useMemo(() => nomiCorti(players), [players]);
  const insights = useMemo(
    () => buildInsights({ players, club }),
    [players, club]
  );

  // Le ultime convocazioni: quale gara ne è ancora senza, e chi c'era l'ultima volta.
  const { data: recent, loading: loadingRecent } = useCollection('callups', useMemo(() => [orderBy('matchDate', 'desc'), limit(6)], []));
  const [eventId, setEventId] = useState(params.get('event') || '');
  // null: la lista segue il punto di partenza scelto, finché non si tocca un nome.
  const [list, setList] = useState(null);
  const [start, setStart] = useState(id ? '' : 'tutti');
  const [logistics, setLogistics] = useState(null);
  const [options, setOptions] = useState({ short: false, withPositions: true, withLogistics: true });
  const [confirmDialog, setConfirmDialog] = useState(null);
  const [sheet, setSheet] = useState('');
  const [busy, setBusy] = useState(false);
  const [resumed, setResumed] = useState(false);
  const [inCoda, setInCoda] = useState(false); // salvata sul telefono, il server non l'ha ancora confermata
  const [removing, setRemoving] = useState(false);

  // Aperta senza una partita («Nuova»): la prossima che non ha ancora una convocazione.
  useEffect(() => {
    if (id || eventId || loadingEvents || loadingRecent) return;
    const future = events.filter((e) => !e.cancelled && (toDate(e.date)?.getTime() || 0) >= Date.now());
    const next = future.find((e) => !recent.some((c) => c.eventId === e.id && c.status !== 'annullata')) || future[0];
    if (next) setEventId(next.id);
  }, [id, eventId, loadingEvents, loadingRecent, events, recent]);

  const event = useMemo(() => events.find((e) => e.id === eventId), [events, eventId]);
  useTestata('Convocazione', event ? `${event.opponent}, ${event.home === false ? 'in trasferta' : 'in casa'}` : existing?.opponent || '', { indietro: '/convocazioni', lavoro: true });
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
  const absenceText = (list) => list.map(({ p, dates }) => `${inNome(p.fullName)} (${dates.map((d) => fmtShort(d)).join(', ')})`).join('; ');

  /* ---------- la lista ---------- */
  // Chi non può giocare questa gara, e perché.
  const stopped = useMemo(() => Object.fromEntries(players
    .map((p) => [p.id, p.injury?.active ? 'infortunato' : isSuspendedFor(p, bucket, insights[p.id]) ? 'squalificato' : ''])
    .filter(([, why]) => why)), [players, bucket, insights]);
  const previous = useMemo(() => {
    const before = toDate(event?.date)?.getTime() || Infinity;
    return recent.find((c) => c.id !== id && c.eventId !== eventId && c.status !== 'annullata' && (toDate(c.matchDate)?.getTime() || 0) < before);
  }, [recent, id, eventId, event]);
  // Solo chi è ancora in rosa e può giocare: gli altri restano fuori con il motivo scritto.
  const startList = useCallback((k) => (k === 'zero' ? [] : players
    .filter((p) => !stopped[p.id] && (k !== 'ultima' || (previous?.players || []).includes(p.id))).map((p) => p.id)), [players, stopped, previous]);
  const selected = useMemo(() => list || (id ? [] : startList(start)), [list, id, start, startList]);
  const inList = new Set(selected);

  // Le modifiche non ancora salvate restano sul telefono: si esce a rileggere il messaggio del mister e si ritrovano.
  const memoria = `convocazione:${id || `nuova:${eventId}`}`;
  const keep = (players_, logistics_) => tieniBozza(memoria, { version: existing?.version || 0, players: players_, logistics: logistics_ });
  const change = (next) => { setList(next); keep(next, logistics); };
  const setPlace = (patch) => { const next = { ...logistics, ...patch }; setLogistics(next); keep(list, next); };
  const logisticsOf = useRef(null); // la gara a cui si riferiscono campo e ritrovo
  useEffect(() => {
    if (id || !eventId) return;
    const kept = leggiBozza(memoria);
    setList(kept?.players || null);
    if (kept?.logistics) { logisticsOf.current = eventId; setLogistics(kept.logistics); }
    setResumed(!!kept);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, eventId]);

  const toggle = (p) => {
    const on = inList.has(p.id);
    change(on ? selected.filter((x) => x !== p.id) : [...selected, p.id]);
    if (!on && stopped[p.id]) toast(`${nomi[p.id]} è ${stopped[p.id]}: ${canOverride ? 'per convocarlo ti chiederò il motivo' : "serve la motivazione dell'allenatore"}`, 'error');
  };
  const restart = (k) => {
    if (k === 'ultima' && !previous) { toast('Nessuna convocazione precedente', 'error'); return; }
    const before = list;
    const from = start;
    setStart(k);
    change(startList(k));
    // La lista già toccata non si perde per un tocco sbagliato.
    if (before) toast(k === 'ultima' ? `Lista della gara con ${previous.opponent}` : 'Lista ricominciata', 'ok', { annulla: () => { setStart(from); change(before); } });
  };

  // Una volta per versione: dopo un proprio salvataggio lo stato è già quello;
  // si ricarica solo se la convocazione l'ha cambiata un altro.
  const hydratedVersion = useRef(null);
  useEffect(() => {
    if (!existing) return;
    const v = `${existing.id}:${existing.version || 0}`;
    if (hydratedVersion.current === v) return;
    const ownSave = hydratedVersion.current?.startsWith(`${existing.id}:`) && existing.updatedBy === user?.uid;
    hydratedVersion.current = v;
    if (ownSave) return;
    const kept = leggiBozza(`convocazione:${existing.id}`);
    const resume = !!kept && kept.version === (existing.version || 0);
    setEventId(existing.eventId);
    const place = (resume && kept.logistics) || existing.logistics || null;
    setList((resume && kept.players) || existing.players || []);
    setResumed(resume);
    setStart('');
    logisticsOf.current = place ? existing.eventId : null;
    setLogistics(place);
    if (existing.options) setOptions(existing.options);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existing]);

  // Campo e ritrovo partono da quelli della partita; cambiando partita ripartono.
  useEffect(() => {
    if (!event || logisticsOf.current === event.id) return;
    logisticsOf.current = event.id;
    setLogistics({
      // Il campo di casa solo per le gare in casa: in trasferta si lascia vuoto da compilare.
      venue: event.venue || (event.home !== false ? club.homeStadium : ''),
      venueAddress: event.venueAddress || '',
      meetingTime: toInputValue(plausibleMeeting(event.date, event.meetingTime))
    });
  }, [event, club]);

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

  // Già arrivata ai giocatori: finché non cambia stato la vedono in app.
  const live = !!existing && LIVE_STATUSES.includes(existing.status);

  // Un salvataggio alla volta: il doppio tocco apriva due volte WhatsApp e poteva creare due convocazioni.
  const saving = useRef(false);
  const once = async (action, reason) => {
    if (saving.current) return;
    saving.current = true;
    try { await action(reason); } finally { saving.current = false; }
  };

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
    let late = '';
    let avvisare = null;
    // Un salvataggio rifiutato va detto: altrimenti i pulsanti restano
    // disattivati e non si capisce cosa è successo.
    try {
      // Lista e storico insieme: o partono tutti e due o nessuno. Senza rete restano
      // in coda sul telefono e si va avanti, invece di lasciare «Salvo…» fermo.
      const batch = writeBatch(db);
      batch.set(ref, payload, { merge: true });
      batch.set(doc(collection(db, 'callups', ref.id, 'versions')), {
        version: payload.version, status, players: selected, logistics,
        by: user.name, at: serverTimestamp(), reason: overrideReason || null,
        ...(overrideReason ? { warnings: blocking.map((w) => w.msg) } : {})
      });
      const partita = batch.commit();
      late = await settled(partita);
      // L'avviso agli altri parte solo quando la lista è arrivata davvero.
      const avvisa = () => notifyEvent('callups', ref.id, payload, existing ? 'update' : 'add');
      if (late) {
        setInCoda(true);
        partita.then(() => { avvisa(); toast('La linea è tornata: convocazione partita'); }, (e) => toast(errorText(e), 'error')).finally(() => setInCoda(false));
      } else { setInCoda(false); avvisare = avvisa; }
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
    avvisare?.();
    togliBozza(memoria);
    setResumed(false);
    setBusy(false);
    // Gli invii dicono da sé com'è andata: due avvisi insieme coprivano il pulsante.
    if (late) toast(late);
    else if (!sending) toast('Aggiornata in app: ricordati di avvisare il gruppo');
    else if (status === 'bozza') toast(existing?.status === 'da_revisionare' ? 'Tornata in bozza: non risulta più pronta da inviare' : 'Bozza salvata');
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

  /** Ogni invio passa dagli stessi controlli, qualunque sia la destinazione. */
  const withChecks = (action) => () => {
    if (stillOpen.length && canOverride) {
      setConfirmDialog({
        title: 'Procedere con avvisi aperti?',
        message: `${stillOpen.map((w) => w.msg).join(' ')} Puoi procedere solo motivando la scelta: la motivazione resta nel registro e la responsabilità della lista è dell'allenatore.`,
        requireReason: true,
        onConfirm: (r) => once(action, r)
      });
      return;
    }
    if (stillOpen.length && !canOverride) {
      toast("Ci sono avvisi bloccanti: serve l'allenatore per procedere", 'error');
      return;
    }
    // Avvisi già motivati: la motivazione dell'allenatore resta e si riporta.
    once(action, blocking.length ? override?.reason : undefined);
  };

  const shareAndPublish = withChecks(shareToGroup);

  // Il mister non manda più il testo su WhatsApp al dirigente: segna la
  // convocazione come pronta e il dirigente riceve una notifica.
  const senderName = club.convocazioneNome || 'il dirigente';
  // Nell'esperienza classica il mister invia ancora il messaggio su WhatsApp, come al 9 ottobre.
  const classic = isClassicUx(user?.role);
  const isHandoff = ['head_coach', 'assistant_coach'].includes(user?.role) && !classic;
  const markReady = withChecks(async (reason) => {
    const giaPronta = existing?.status === 'da_revisionare';
    if (await persist('da_revisionare', reason)) toast(giaPronta ? `Mandata di nuovo: ${senderName} riceve una notifica` : `Pronta: ${senderName} riceve una notifica per inviarla al gruppo`);
  });
  const waitingForMe = existing?.status === 'da_revisionare' && existing.readyBy !== user?.uid && can(user?.role, 'callup.share');
  const atTime = (v) => (toDate(v) ? fmtTime(v) : '');
  const sendAndPublish = withChecks(sendDirect);
  // Convocazione già inviata e poi corretta: resta visibile ai giocatori, con la lista nuova.
  // «Salva bozza» la riportava a bozza e a loro spariva («non sono ancora uscite»).
  const updateLive = withChecks((reason) => persist(existing.status, reason, { sending: false }));

  // Una lista già mandata (al dirigente o ai giocatori) e poi cambiata: gli altri
  // hanno ancora quella di prima. Uscendo senza rimandarla lo si dice.
  const pronta = existing?.status === 'da_revisionare';
  const changed = (live || pronta) && !!list && cambiata({ players: list, logistics: pronta ? logistics : null }, existing);
  const aChi = live ? 'i giocatori vedono' : isHandoff ? `${senderName} ha` : 'è pronta';
  const uscendo = useRef('');
  uscendo.current = changed && !busy ? `Modifiche non mandate: ${aChi} ancora la lista di prima` : '';
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (uscendo.current) toast(uscendo.current, 'error'); }, []);


  if (loadingPlayers || loadingEvents || (id && (loadingCallup || !callupReady))) return <Loading />;
  if (id && !existing) {
    return (
      <Card>
        <Empty title="Convocazione non trovata" action={<Button variant="secondary" onClick={() => navigate('/convocazioni', { replace: true })}>Vai alle convocazioni</Button>}>
          Potrebbe essere stata eliminata.
        </Empty>
      </Card>
    );
  }
  if (id && !list) return <Loading />;

  const n = selected.length;
  const max = club.maxCallup || 20;
  const comp = bucket && COMPS[bucket] ? ` in ${COMPS[bucket].label}` : '';
  const out = sortPlayers(players.filter((p) => !inList.has(p.id)));

  // Dove si può mandare: la prima voce è il pulsante in basso, le altre stanno con il messaggio.
  const group = { key: 'gruppo', label: club.groupLink ? 'Copia e apri il gruppo' : 'Copia il messaggio', icon: 'send', run: shareAndPublish,
    why: club.groupLink ? 'Il messaggio è copiato e il gruppo si apre: tieni premuto nel campo di testo e incolla.' : 'Incollalo nel gruppo. Con il link del gruppo in Impostazioni si apre con un tocco.' };
  const direct = directPhone && { key: 'diretto', label: `Invia a ${directName}`, icon: 'chat', run: sendAndPublish, why: `Apre la chat con ${directName}, con il messaggio già scritto.` };
  const ready = isHandoff && !live && { key: 'pronta', label: !pronta ? `Pronta per ${senderName}` : changed ? 'Aggiorna la lista' : 'Avvisa di nuovo', icon: pronta && !changed ? 'send' : 'check', run: markReady, why: `Avvisa ${senderName}, che la manda al gruppo.` };
  const sends = (ready ? [ready, group, direct] : club.groupLink && can(user?.role, 'callup.share') ? [group, direct] : [direct, group]).filter(Boolean);
  const main = sends[0];
  // Già fatto e niente di cambiato: il pulsante resta, ma non chiede più di essere premuto.
  const fatto = !changed && (live || (pronta && isHandoff));

  const since = (v) => (atTime(v) ? ` alle ${atTime(v)}` : '');
  const status = !existing ? null
    : waitingForMe ? ['info', `Preparata da ${existing.readyByName || 'un responsabile'}${since(existing.readyAt)}: controllala e mandala al gruppo.`]
      : existing.status === 'da_revisionare' ? ['info', `Pronta${since(existing.readyAt)}: in attesa che ${senderName} la mandi al gruppo.`]
        : existing.status === 'bozza' ? ['info', 'Bozza: i giocatori non la vedono ancora.']
          : live ? ['ok', existing.status === 'condivisa' && existing.sharedByName ? `Inviata al gruppo da ${existing.sharedByName}${since(existing.sharedAt)}.` : `${CALLUP_STATUS[existing.status]}: i giocatori la vedono.`]
            : ['warn', `${CALLUP_STATUS[existing.status] || existing.status}: i giocatori non la vedono.`];

  // «Troppi» e «troppo pochi» li dice già il numero in basso; i reparti scoperti si guardano a lista fatta.
  const checks = warnings.filter((w) => !['max', 'min'].includes(w.code) && (n >= MINIMO || ['injured', 'suspended'].includes(w.code)));
  const watch = [
    staffWatch.squalificati.length > 0 && ['error', `Staff squalificato per questa gara: ${staffAlertText(staffWatch.squalificati)}. Non può andare in panchina né in distinta.`],
    staffWatch.diffidati.length > 0 && ['warn', `Staff in diffida${comp}: alla prossima ammonizione salta una gara. ${staffWatch.diffidati.map(({ person }) => `${person.name} (${person.roleLabel.toLowerCase()})`).join(', ')}.`],
    absentees.length > 0 && ['warn', `Assenti senza giustificazione agli allenamenti${week ? ` dal ${fmtShort(week.from)}` : ''}: ${absenceText(absentees)}.`],
    alerts.dimenticati.length > 0 && ['info', `Si allenano con continuità ma non giocano da tempo: ${alerts.dimenticati.map((p) => inNome(p.fullName)).join(', ')}.`]
  ].filter(Boolean);

  const send = (s) => { setSheet(''); s.run(); };
  const absentCalled = absentees.filter(({ p }) => inList.has(p.id));

  return (
    <>
      {already && !busy && (
        <Alert level="warn">
          Per questa gara c'è già una convocazione ({(CALLUP_STATUS[already.status] || already.status).toLowerCase()}, {(already.players || []).length} giocatori). Se ne salvi una nuova, vale quella.
          <div className="btnrow" style={{ marginTop: 6 }}>
            <Button size="sm" onClick={() => navigate(`/convocazioni/${already.id}`)}>Apri quella esistente</Button>
          </div>
        </Alert>
      )}
      {inCoda ? <Alert level="warn">Senza rete: la lista è salvata su questo telefono e non è ancora partita. Tieni aperta l'app finché non torna la linea.</Alert>
        : changed && pronta ? <Alert level="warn">{isHandoff ? `Modifiche non ancora mandate: ${senderName} ha la lista di prima. Tocca «Aggiorna la lista».` : 'Hai cambiato la lista pronta: le modifiche non sono ancora salvate.'}</Alert>
          : status && <Alert level={status[0]}>{status[1]}</Alert>}
      {resumed && <Alert level="info">Riprendo la lista che non avevi salvato.</Alert>}
      {!events.length && <Alert level="info">Nessuna partita in calendario. Aggiungila da Partite.</Alert>}

      <div className="lista">
        <div className="prow" style={{ cursor: 'default' }}>
          <Icon name="clock" />
          <span className="prow__body">
            <span className="prow__name">{event ? `${capitalize(fmtShort(event.date))}, ore ${fmtTime(event.date)}` : 'Scegli la partita'}</span>
            {event && logistics && (
              <span className="prow__meta">
                <span>Ritrovo {logistics.meetingTime ? logistics.meetingTime.slice(11, 16) : 'da decidere'}{logistics.venue ? ` · ${logistics.venue}` : ''}</span>
                {!logistics.venue && <span className="tardi">Campo da scrivere</span>}
              </span>
            )}
          </span>
          <Button size="sm" variant="ghost" onClick={() => setSheet('partita')}>{event ? 'Cambia' : 'Scegli'}</Button>
        </div>
      </div>

      <div className="subtabs" role="group" aria-label="Da chi si parte" style={{ margin: '12px 0 0' }}>
        {PARTENZE.map(([k, label]) => (
          <button key={k} type="button" className={`subtab ${start === k ? 'subtab--on' : ''}`} aria-pressed={start === k} onClick={() => restart(k)}>{label}</button>
        ))}
      </div>

      {GROUPS.map((g) => {
        const all = sortPlayers(players.filter((p) => groupOf(p.position) === g.key));
        if (!all.length) return null;
        return (
          <Reparto key={g.key} titolo={g.label} conto={`${all.filter((p) => inList.has(p.id)).length} su ${all.length}`}>
              {all.map((p) => {
                const on = inList.has(p.id);
                const why = stopped[p.id];
                const missed = unexcused[p.id]?.length || 0;
                const booked = bucket ? insights[p.id]?.diffidaIn?.includes(bucket) : insights[p.id]?.diffidato;
                const note = why || [booked && 'diffidato', missed > 0 && `${missed} ${missed === 1 ? 'assenza' : 'assenze'}`].filter(Boolean).join(', ');
                return (
                  <Nome key={p.id} stato={on ? (why ? 'out' : 'in') : why ? 'fermo' : 'off'} nota={note} notaTono={why ? '' : 'warn'} levetta={on}
                    aria-pressed={on} onClick={() => toggle(p)}>{nomi[p.id]}</Nome>
                );
              })}
          </Reparto>
        );
      })}

      <p style={{ marginTop: 16 }}>{out.length ? <><b>Restano fuori {out.length}:</b> {out.map((p) => nomi[p.id]).join(', ')}</> : 'Non resta fuori nessuno.'}</p>

      {changed && live && <Alert level="warn">Hai cambiato la lista. «Aggiorna in app» la mostra subito ai giocatori; il messaggio nel gruppo resta quello vecchio finché non lo rimandi.</Alert>}
      {checks.map((w) => (
        <Alert key={w.msg} level={w.level === 'error' ? (acknowledged.has(w.msg) ? 'warn' : 'error') : w.level}>
          {w.msg}{acknowledged.has(w.msg) ? " (già motivato dall'allenatore)" : ''}
        </Alert>
      ))}
      {blocking.length > 0 && !stillOpen.length && override && <Alert level="info">Motivazione dell'allenatore: «{override.reason}». Si può mandare.</Alert>}
      {stillOpen.length > 0 && n >= MINIMO && !canOverride && <Alert level="info">Solo l'allenatore può procedere, motivando la scelta.</Alert>}

      {watch.length > 0 && (
        <>
          <h2 className="sez">Da tenere d'occhio</h2>
          {watch.map(([level, text]) => <Alert key={text} level={level}>{text}</Alert>)}
        </>
      )}

      {existing && (
        <>
          {canSetLineup && (
            <div className="lista" style={{ marginTop: 16 }}>
              <Riga icon="users" title="Formazione" sub="Titolari, numeri e distinta" onClick={() => navigate(`/formazioni?event=${eventId}`)} />
            </div>
          )}
          {can(user?.role, 'callup.delete') && <Button variant="ghost" icon="trash" style={{ marginTop: 12 }} onClick={() => setRemoving(true)}>Elimina la convocazione</Button>}
        </>
      )}

      <div className="azioni azioni--conta" style={{ flexWrap: 'wrap', rowGap: 4 }}>
        <div className="azioni__testo" role="status" style={{ flex: 'none' }}>
          <b className={n > max || n < MINIMO ? 'ko' : undefined}>{n}<span className="solo-lettori"> convocati</span></b>
          <span className={n > max || n < MINIMO ? 'ko' : undefined}>{n > max ? `togline ${n - max}` : n < MINIMO ? 'troppo pochi' : live && !changed ? 'già inviata' : `massimo ${max}`}</span>
        </div>
        <Button icon={main.icon} variant={fatto ? 'secondary' : 'primary'} disabled={busy || !event || !n || (inCoda && !changed)} style={{ flex: '1 1 0', paddingInline: 12 }} onClick={() => send(main)}>{busy ? 'Salvo…' : main.label}</Button>
        <div className="azioni__altre">
          <Button size="sm" variant="ghost" disabled={!event} onClick={() => setSheet('messaggio')}>Vedi il messaggio</Button>
          {live
            ? <Button size="sm" variant="ghost" onClick={updateLive} disabled={busy || !n}>Aggiorna in app</Button>
            : <Button size="sm" variant="ghost" onClick={() => once(() => persist('bozza'))} disabled={busy || !event}>{pronta ? 'Riportala in bozza' : 'Salva bozza'}</Button>}
        </div>
      </div>

      {sheet === 'partita' && (
        <Sheet title="Partita e ritrovo" onClose={() => setSheet('')} footer={<Button block onClick={() => setSheet('')}>Fatto</Button>}>
          <Field label="Partita">
            <Select value={eventId} onChange={(e) => setEventId(e.target.value)}>
              <option value="">Seleziona…</option>
              {events.map((e) => (
                <option key={e.id} value={e.id}>
                  {fmtShort(e.date)} {fmtTime(e.date)}, {e.home === false ? `${e.opponent} (trasferta)` : e.opponent}
                </option>
              ))}
            </Select>
          </Field>
          {event && logistics && (
            <>
              <Field label="Ritrovo"><Input type="datetime-local" value={logistics.meetingTime} onChange={(e) => setPlace({ meetingTime: e.target.value })} /></Field>
              <Field label="Campo"><Input value={logistics.venue} onChange={(e) => setPlace({ venue: e.target.value })} /></Field>
              <Field label="Indirizzo" hint="Con via e città: nel messaggio diventa il link alla mappa."><Input value={logistics.venueAddress} onChange={(e) => setPlace({ venueAddress: e.target.value })} /></Field>
            </>
          )}
        </Sheet>
      )}

      {sheet === 'messaggio' && event && (
        <Sheet title="Messaggio per il gruppo" onClose={() => setSheet('')} footer={<Button block icon={main.icon} disabled={busy || !n} onClick={() => send(main)}>{main.label}</Button>}>
          {absentCalled.length > 0 && <Alert level="warn">Fra i convocati, assenti senza giustificazione agli allenamenti della settimana: {absenceText(absentCalled)}.</Alert>}
          <div className="msgbox">{message}</div>
          <p><small>{main.why}</small></p>
          {sends.slice(1).map((s) => (
            <div key={s.key} style={{ marginTop: 12 }}>
              <Button variant="secondary" block icon={s.icon} disabled={busy || !n} onClick={() => send(s)}>{s.label}</Button>
              <p style={{ marginTop: 4 }}><small>{s.why}</small></p>
            </div>
          ))}
        </Sheet>
      )}

      {removing && (
        <ConfirmDialog title="Eliminare la convocazione?" destructive confirmLabel="Elimina"
          message={`Convocazione contro ${existing.opponent} con ${(existing.players || []).length} giocatori. Sparisce anche lo storico delle versioni. La partita resta in calendario.`}
          onConfirm={async () => {
            try {
              await deleteOne('callups', existing.id);
              await audit(user, 'callup.delete', existing.id, { opponent: existing.opponent });
              togliBozza(memoria);
              toast('Convocazione eliminata');
              navigate('/convocazioni', { replace: true });
            } catch (e) { toast(errorText(e), 'error'); }
          }}
          onClose={() => setRemoving(false)} />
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
  const nomi = useMemo(() => nomiCorti(players), [players]);
  useTestata('Convocazione', callup?.opponent || '', { indietro: '/convocazioni' });
  if (loading || loadingPlayers) return <Loading />;
  if (!callup) return <Card><Empty title="Convocazione non disponibile">Non è ancora stata inviata, oppure è stata eliminata.</Empty></Card>;

  const called = players.filter((p) => (callup.players || []).includes(p.id));
  const message = callup.message || '';
  const place = callup.logistics || {};
  return (
    <>
      <div className="lista">
        <Riga icon="clock" title={`${capitalize(fmtDay(callup.matchDate))}, ore ${fmtTime(callup.matchDate)}`}
          sub={[place.meetingTime && `Ritrovo ${place.meetingTime.slice(11, 16)}`, place.venue].filter(Boolean).join(' · ')} tag={`${(callup.players || []).length} convocati`} tone="green" />
      </div>
      {GROUPS.map((g) => {
        const list = sortPlayers(called.filter((p) => groupOf(p.position) === g.key));
        if (!list.length) return null;
        return (
          <section key={g.key} className="card quadro">
            <h2 className="quadro__testa">{g.label}<span>{list.length}</span></h2>
            <ul className="griglia">{list.map((p) => <li key={p.id} className="nome" style={{ cursor: 'default' }}>{nomi[p.id]}</li>)}</ul>
          </section>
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
