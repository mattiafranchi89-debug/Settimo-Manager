import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { deleteField } from 'firebase/firestore';
import { noteId, saveNote } from '../lib/matchNote';
import { useCollection, useDoc, useClub, visibleCallups, replaceFields, updateDocument, serverTimestamp, where, audit } from '../lib/db';
import { computeMatchTotals, refreshStats } from '../lib/stats';
import { Card, Button, Field, Input, Badge, Alert, Empty, Loading, useToast, Textarea } from '../components/ui';
import Icon, { Cartellino } from '../components/Icon';
import { Riga } from '../components/Foglio';
import { errorText } from './Rosa';
import { fmtDay, capitalize, sortPlayers, toDate } from '../lib/format';
import { nomiCorti } from '../lib/nomi';
import { can } from '../lib/permissions';
import { readRefertoPhoto, mergeEvents } from '../lib/referto';
import { uploadAttachment } from '../lib/attachments';
import { useAutosave, AutosaveBadge } from '../lib/autosave';
import { useTestata } from '../lib/testata';
import { callupFor } from '../lib/callup';
import { causeLabel } from '../lib/goalCauses';
import { STAFF_ROLES } from '../lib/staffDiscipline';
import { assistDi, correggi, movimenti, pareggiaSubiti, rimetti, togli } from '../lib/schedaGara';
import { AmmonitiSheet, CambiSheet, CauseSelect, EspulsoSheet, EventoSheet, MarcatoriSheet, Minuto, StaffSheet, SubitiSheet } from '../components/SchedaFogli';
import OrologioReview from '../components/SchedaOrologio';
import { leggiCodice, unisciOrologio } from '../lib/orologio';
import RefertoReview, { RefertoButtons } from '../components/SchedaReferto';
import Allegati from '../components/SchedaAllegati';
import MatchReportShare from '../components/MatchReportShare';

/** JSON con le chiavi in ordine: Firestore non garantisce l'ordine dei campi. */
const stableKey = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().filter((key) => x[key] !== undefined).map((key) => [key, x[key]])) : x));

/** Da qui in poi la gara è finita: il risultato toccato si salva da solo (e parte l'avviso «Finale 2-1»). */
const FINITA = 105 * 60000;
const PAUSA = 5000;

/**
 * La scheda di una gara. Chi la compila trova il risultato in cima, la foto del
 * referto e un tasto per ogni cosa da segnare. Si salva tutto da solo;
 * «Chiudi la partita» la fa entrare nelle statistiche. Chi legge vede solo quello che c'è.
 */
export default function SchedaGara() {
  const { id } = useParams();
  const navigate = useNavigate();
  // Arrivati dal QR dell'orologio (pagina Orologio): il codice viaggia con la navigazione.
  const { state } = useLocation();
  const orologio = useMemo(() => leggiCodice(state?.orologio), [state?.orologio]);
  const { user } = useAuth();
  const { club } = useClub();
  const toast = useToast();
  const canWrite = can(user?.role, 'matchstats.write');

  const { data: match, loading } = useDoc('events', id);
  const { data: lineup, loading: lineupLoading } = useDoc('lineups', id);
  const { data: saved, loading: sheetLoading } = useDoc('matchStats', id);
  // La nota dopo la partita sta a parte: la scheda gara la leggono anche i giocatori.
  const { data: noteDoc, loading: noteLoading } = useDoc('matchFiles', noteId(id));
  const savedLoading = sheetLoading || noteLoading;
  const savedNote = noteDoc?.text ?? saved?.postNote ?? '';
  const closed = !!saved?.closed;
  useTestata('Scheda gara', match ? capitalize(fmtDay(match.date)) : '', { indietro: `/evento/${id}`, lavoro: canWrite && !!match && !savedLoading && !closed });
  // Tutta la rosa, archiviati compresi: chi se n'è andato resta nelle schede delle
  // gare che ha giocato (prima il suo nome diventava «—» e spariva dal minutaggio).
  const { data: everyone, ready: rosaPronta } = useCollection('players');
  const players = useMemo(() => everyone.filter((p) => p.active !== false), [everyone]);
  const { data: callups } = useCollection('callups', useMemo(() => [where('eventId', '==', id), ...visibleCallups(user?.role)], [id, user?.role]));
  const { data: votes } = useCollection('votes', useMemo(() => [where('eventId', '==', id)], [id]), canWrite);

  // Un voto per persona: se ci sono più documenti dello stesso votante (scritti
  // prima che le regole lo impedissero) conta l'ultimo.
  const ballots = useMemo(() => {
    const last = new Map();
    const at = (v) => (v.at?.toMillis ? v.at.toMillis() : 0);
    votes.forEach((v) => { const k = v.voterUid || v.id; if (!last.has(k) || at(v) >= at(last.get(k))) last.set(k, v); });
    return [...last.values()];
  }, [votes]);
  const tally = useMemo(() => {
    const t = {};
    ballots.forEach((v) => { t[v.playerId] = (t[v.playerId] || 0) + 1; });
    return Object.entries(t).sort((a, b) => b[1] - a[1]);
  }, [ballots]);

  const publishMvp = async () => {
    if (!tally.length) return;
    const [playerId, n] = tally[0];
    await updateDocument('matchStats', id, { mvp: { playerId, votes: n, voters: ballots.length, publishedAt: serverTimestamp() } });
    await audit(user, 'mvp.publish', id, { playerId, votes: n });
    toast('Migliore in campo pubblicato');
  };

  const [events, setEvents] = useState([]);
  const [duration, setDuration] = useState(90);
  const [postNote, setPostNote] = useState('');
  const [tab, setTab] = useState('scheda');
  const [sheet, setSheet] = useState('');
  const [busy, setBusy] = useState(false);
  const [referto, setReferto] = useState(null);
  const announceStats = useRef(false);
  const [reading, setReading] = useState(false);

  // Scheda salvata su Firestore e scheda sullo schermo, confrontabili.
  const localKey = stableKey({ events, duration, postNote });
  const remoteKey = stableKey({ events: saved?.events || [], duration: saved?.duration ?? 90, postNote: savedNote });
  // Ultimo stato in cui schermo e Firestore coincidevano. Da salvare sono solo
  // le modifiche fatte qui dopo: la scheda appena arrivata dal database, o
  // salvata da un'altra schermata, si mostra e basta, non si riscrive.
  const [baseKey, setBaseKey] = useState(null);
  const remoteRef = useRef(remoteKey);
  remoteRef.current = remoteKey;
  const hydrated = useRef(false);
  const dirtyRef = useRef(false);
  dirtyRef.current = hydrated.current && localKey !== baseKey;
  useEffect(() => { if (localKey === remoteKey) setBaseKey(localKey); }, [localKey, remoteKey]);

  // I dati in arrivo dal database riempiono la scheda solo se non ci sono
  // modifiche fatte qui ancora da salvare: così non si perde quello che si sta scrivendo.
  // Prima che la scheda arrivi da Firestore, «nessuna scheda» non è ancora vero:
  // partire vuoti farebbe salvare una scheda vuota sopra quella vera.
  useEffect(() => {
    if (savedLoading || dirtyRef.current) return;
    hydrated.current = true;
    setBaseKey(remoteRef.current);
    setEvents(saved?.events || []);
    setDuration(saved?.duration ?? 90);
    setPostNote(savedNote);
  }, [saved, savedLoading, savedNote]);

  const byId = useMemo(() => Object.fromEntries(everyone.map((p) => [p.id, p])), [everyone]);

  // Who was on the sheet: lineup first, then the call-up, then the whole squad.
  const starters = useMemo(() => (lineup?.starters?.length ? lineup.starters : []), [lineup]);
  const bench = useMemo(() => {
    if (lineup?.bench?.length) return lineup.bench;
    // La convocazione valida (l'ultima, mai una annullata), non la prima trovata.
    const c = callupFor(callups, id, { drafts: true });
    if (c?.players?.length) return c.players.filter((pid) => !starters.includes(pid));
    return players.map((p) => p.id).filter((pid) => !starters.includes(pid));
  }, [lineup, callups, players, starters, id]);

  const onSheet = useMemo(() => sortPlayers([...starters, ...bench].map((pid) => byId[pid]).filter(Boolean)), [starters, bench, byId]);
  const totals = useMemo(() => computeMatchTotals({ starters, bench, events, duration }), [starters, bench, events, duration]);
  const nomi = useMemo(() => nomiCorti(everyone), [everyone]);
  const rosa = { titolari: starters, panchina: bench.filter((pid) => byId[pid]), tutti: onSheet.map((p) => p.id), nomi, numeri: lineup?.numbers };

  /* ---------- risultato ---------- */
  const hasScore = match?.scoreHome != null && match?.scoreAway != null;
  // Toccato e non ancora salvato: si salva quando ci si ferma, si passa ad altro o si esce.
  const [draft, setDraft] = useState(null);
  const [fixing, setFixing] = useState(false);
  const score = draft || (hasScore ? { home: match.scoreHome, away: match.scoreAway } : null);
  const ours = (s) => (!s ? null : Number(match?.home === false ? s.away : s.home));
  const theirs = (s) => (!s ? null : Number(match?.home === false ? s.home : s.away));
  const us = ours(score);
  const ended = !!match && (toDate(match.date)?.getTime() || 0) + FINITA < Date.now();
  const draftRef = useRef(null);
  draftRef.current = draft;

  /**
   * Risultato registrato da qui con la scheda ancora aperta: una gara giocata
   * sconta una giornata di squalifica. Da chiusa ci pensa il salvataggio della scheda.
   */
  const onScoreSaved = () => {
    if (saved?.closed) return;
    refreshStats(players, club.season).catch((e) => console.warn('statistiche non aggiornate', e));
  };
  const saveScore = async (next, { ricalcola = true } = {}) => {
    if (!next || (next.home === match.scoreHome && next.away === match.scoreAway)) return;
    await updateDocument('events', id, { scoreHome: Number(next.home), scoreAway: Number(next.away), updatedAt: serverTimestamp() });
    if (ricalcola) onScoreSaved();
  };
  const flushScore = () => { if (draftRef.current) saveScore(draftRef.current).catch((e) => toast(errorText(e), 'error')); setFixing(false); };
  const flushRef = useRef(flushScore);
  flushRef.current = flushScore;
  const setScore = (next) => { setDraft(next); setFixing(true); setEvents((v) => pareggiaSubiti(v, theirs(next))); };
  const bump = (side, d) => {
    const from = score || { home: 0, away: 0 };
    setScore({ ...from, [side]: Math.max(0, Math.min(30, Number(from[side]) + d)) });
  };
  useEffect(() => { if (draft && draft.home === match?.scoreHome && draft.away === match?.scoreAway) setDraft(null); }, [draft, match?.scoreHome, match?.scoreAway]);
  useEffect(() => {
    if (!draft || !ended) return undefined;
    const t = setTimeout(() => { saveScore(draftRef.current).catch((e) => toast(errorText(e), 'error')); }, PAUSA);
    return () => clearTimeout(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, ended]);
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden' && ended) flushRef.current(); };
    document.addEventListener('visibilitychange', onHide);
    return () => { document.removeEventListener('visibilitychange', onHide); if (ended) flushRef.current(); };
  }, [ended]);
  /** Passare ad altro conferma il risultato: chi apre i marcatori ha finito di contare i gol. */
  const openSheet = (name) => { if (ended || hasScore) flushScore(); setSheet(name); };

  const ourGoals = events.filter((e) => e.type === 'gol').length;
  const conceded = events.filter((e) => e.type === 'gol_subito').length;
  const { cambi, gialli, espulsi } = movimenti(events);
  const senzaMinuto = cambi.filter((e) => e.minute == null).length;

  const patchEvent = (eid, patch) => setEvents((v) => correggi(v, eid, patch));
  const removeEvent = (eid, { zitto = false } = {}) => {
    const { resto, tolti } = togli(events, eid);
    setEvents(resto);
    if (!zitto) toast('Tolto', 'ok', { annulla: () => setEvents((v) => rimetti(v, tolti)) });
  };

  /** Scrive la scheda. Lancia l'errore: chi chiama decide come mostrarlo. */
  const persist = async (closedFlag = saved?.closed || false, list = events) => {
    // Solo campi valorizzati: gli eventi letti dal referto possono averne di vuoti.
    const clean = list.map((e) => Object.fromEntries(Object.entries(e).filter(([, v]) => v !== undefined)));
    // Prima la nota: se era ancora sulla scheda, lì si toglie solo quando è al sicuro.
    if (postNote !== (noteDoc?.text ?? '')) await saveNote(id, { text: postNote }, user);
    // Totali, eventi e distinta si riscrivono interi: con la fusione un giocatore
    // tolto dalla scheda resterebbe nei totali e nelle statistiche.
    await replaceFields('matchStats', id, {
      eventId: id, date: match.date, opponent: match.opponent,
      starters, bench, events: clean, duration, totals, closed: closedFlag,
      ...(saved?.postNote != null ? { postNote: deleteField() } : {}),
      conceded: list.filter((e) => e.type === 'gol_subito').length, scored: ourGoals, seasonId: match.seasonId || club.season,
      competition: match.competition || '',
      updatedBy: user.uid, updatedAt: serverTimestamp()
    });
  };

  // Salvataggio automatico: niente più «Salva scheda». Se la gara è già chiusa,
  // le statistiche si riallineano da sole dopo ogni correzione.
  const autosave = useAutosave({
    key: localKey, savedKey: baseKey, enabled: canWrite && !!match && hydrated.current,
    save: async () => {
      await persist();
      if (!saved?.closed) return;
      // Gara chiusa: ogni correzione ricalcola le statistiche. Un errore va detto,
      // altrimenti i profili restano indietro senza che nessuno se ne accorga.
      try {
        const r = await refreshStats(players, club.season);
        if (announceStats.current) toast(`Statistiche ricalcolate (${r.matches} gare chiuse)`);
      } catch (e) {
        toast('Statistiche non aggiornate: premi «Ricalcola statistiche» in Cronologia', 'error');
      }
      announceStats.current = false;
    }
  });

  const closeMatch = async () => {
    setBusy(true);
    // I gol subiti valgono anche quando il risultato è arrivato da un'altra pagina.
    const list = pareggiaSubiti(events, theirs(score));
    if (list !== events) setEvents(list);
    try {
      await saveScore(draft, { ricalcola: false });
      await persist(true, list);
    } catch (e) {
      toast(errorText(e), 'error'); setBusy(false); return;
    }
    setFixing(false);
    await audit(user, 'match.close', id, { opponent: match.opponent, goals: ourGoals });
    try {
      const r = await refreshStats(players, club.season);
      toast(`Partita chiusa e statistiche aggiornate (${r.matches} gare)`);
    } catch (e) {
      toast('Partita chiusa. Le statistiche si aggiorneranno al prossimo ricalcolo.', 'error');
    }
    setBusy(false);
  };

  const recalc = async () => {
    setBusy(true);
    try {
      const r = await refreshStats(players, club.season);
      await audit(user, 'stats.recalculate', 'players', r);
      toast(`Statistiche aggiornate: ${r.players} giocatori, ${r.matches} gare chiuse`);
    } catch (e) {
      toast('Ricalcolo non riuscito: ' + (e.message || ''), 'error');
    }
    setBusy(false);
  };

  /** Foto del referto: si archivia tra gli allegati e si legge in automatico. */
  const onRefertoPhoto = async (file) => {
    if (!file) return;
    setReading(true);
    uploadAttachment({ eventId: id, slot: 'referto', file, user }).catch(() => { /* Storage facoltativo */ });
    try {
      const data = await readRefertoPhoto(file);
      if (!data?.leggibile) toast('Il referto non si legge bene: riprova con una foto più dritta e illuminata', 'error');
      else setReferto(data);
    } catch (e) {
      toast(e.message || 'Lettura non riuscita', 'error');
    }
    setReading(false);
  };

  const applyReferto = async ({ items, score: read }) => {
    const next = mergeEvents(events, items.map(({ type, minute, playerId, playerInId, card, staffName, staffRole }) => (type === 'staff'
      ? { type, minute, card, staffName, staffRole: staffRole || undefined }
      : { type, minute, playerId, playerInId })));
    setEvents(next);
    let result = score;
    if (read && read.home !== '' && read.away !== '') {
      result = { home: Number(read.home), away: Number(read.away) };
      setDraft(null);
      try {
        await updateDocument('events', id, { scoreHome: result.home, scoreAway: result.away, updatedAt: serverTimestamp() });
        onScoreSaved();
      } catch (e) { toast(errorText(e), 'error'); }
    }
    setReferto(null);
    announceStats.current = !!saved?.closed;
    // I marcatori non stanno sul referto: si chiedono subito.
    const missing = result && next.filter((e) => e.type === 'gol').length < ours(result);
    if (missing) setSheet('marcatori');
    toast(saved?.closed ? 'Dati del referto inseriti: ricalcolo le statistiche…' : missing ? 'Referto inserito: mancano i marcatori' : 'Dati del referto inseriti nella scheda');
  };

  const chiudiOrologio = () => navigate('.', { replace: true, state: null });
  /** Eventi e risultato confermati dal QR dell'orologio: entrano nella scheda, che si salva da sola. */
  const applyOrologio = async ({ items, score: read }) => {
    chiudiOrologio();
    setEvents((v) => pareggiaSubiti(unisciOrologio(v, items), theirs(read)));
    announceStats.current = !!saved?.closed;
    setDraft(null);
    try {
      await saveScore(read);
      toast(saved?.closed ? 'Dati dell\'orologio inseriti: ricalcolo le statistiche…' : 'Dati dell\'orologio inseriti nella scheda');
    } catch (e) { toast(errorText(e), 'error'); }
  };

  if (loading || !match || savedLoading) return <Loading />;

  const away = match.home === false;
  const empty = !saved || (!closed && !(saved.events || []).length);
  const gol = events.filter((e) => e.type === 'gol');
  const conta = (n, uno, piu) => `${n} ${n === 1 ? uno : piu}`;
  const nGialli = Object.keys(gialli).length;
  const nStaff = events.filter((e) => e.type === 'staff').length;
  const riassunto = [cambi.length && conta(cambi.length, 'cambio', 'cambi'), nGialli && conta(nGialli, 'ammonito', 'ammoniti'), espulsi.size && conta(espulsi.size, 'espulso', 'espulsi'), nStaff && conta(nStaff, 'cartellino allo staff', 'cartellini allo staff')].filter(Boolean).join(', ');
  const editing = canWrite && (!hasScore || !!draft || fixing);

  const risultato = (
    <Card>
      <div className="risultato">
        {[['home', away ? match.opponent : club.clubName], ['away', away ? club.clubName : match.opponent]].map(([side, name]) => (
          <div key={side}>
            <span className="risultato__squadra">{name}</span>
            <b className={`risultato__gol ${(side === 'away') === away ? 'risultato__gol--noi' : ''}`}>{score ? score[side] : '–'}</b>
            {editing && (
              <span className="risultato__tasti">
                <button type="button" aria-label={`Un gol in meno, ${name}`} disabled={!score || !score[side]} onClick={() => bump(side, -1)}><Icon name="minus" /></button>
                <button type="button" aria-label={`Un gol in più, ${name}`} onClick={() => bump(side, 1)}><Icon name="plus" /></button>
              </span>
            )}
          </div>
        ))}
      </div>
      {editing ? (
        <div className="risultato__sotto">
          {!score ? <Button size="sm" variant="ghost" onClick={() => setScore({ home: 0, away: 0 })}>È finita 0 a 0</Button>
            : draft && !ended ? <Button size="sm" onClick={flushScore}>Salva come risultato finale</Button>
              : fixing && !draft ? <Button size="sm" variant="ghost" onClick={() => setFixing(false)}>Fatto</Button> : null}
        </div>
      ) : canWrite && <div className="risultato__sotto"><Button size="sm" variant="ghost" onClick={() => setFixing(true)}>Correggi il risultato</Button></div>}
    </Card>
  );

  const cronologia = (
    <>
      <h2 className="sez">Cronologia</h2>
      <div className="lista" data-minuti>
        {!events.length && <Riga icon="clock" title="Ancora nessun evento" sub={canWrite ? 'Cambi, cartellini e gol si segnano da «Completa»' : ''} />}
        {[...events].sort((a, b) => (a.minute ?? 999) - (b.minute ?? 999)).map((e) => {
          const [titolo, sotto, segno] = descrivi(e, nomi);
          const mine = e.type === 'gol' && !e.og;
          return (
            <div key={e.id} className="prow" style={{ cursor: 'default', alignItems: 'flex-start' }}>
              {canWrite ? <Minuto value={e.minute} label={`Minuto: ${titolo}`} onChange={(m) => patchEvent(e.id, { minute: m })} />
                : <span className="prow__num">{e.minute == null ? '–' : `${e.minute}′`}</span>}
              <span className="prow__body" style={{ alignSelf: 'center' }}>
                <span className="prow__name">{segno} {titolo}</span>
                {sotto && <span className="prow__meta"><span>{sotto}</span></span>}
                {(mine || e.type === 'gol_subito') && (canWrite
                  ? <CauseSelect compact mine={mine} value={e.cause} onChange={(cause) => patchEvent(e.id, { cause })} />
                  : e.cause && <span className="prow__meta"><span>{causeLabel(e.cause, mine)}</span></span>)}
              </span>
              {canWrite && <button type="button" className="iconbtn" aria-label={`Togli: ${titolo}`} onClick={() => removeEvent(e.id)}><Icon name="x" size={20} /></button>}
            </div>
          );
        })}
      </div>
      {canWrite && <Button icon="plus" size="sm" variant="secondary" style={{ marginTop: 12 }} onClick={() => setSheet('evento')}>Aggiungi un evento</Button>}

      <h2 className="sez">Minuti giocati</h2>
      <Card>
        <div className="tablewrap">
          <table className="data data--stretta">
            <thead><tr><th>Giocatore</th><th>Tit.</th><th>Min.</th><th>Gol</th><th>Ass.</th><th><Cartellino /><span className="solo-lettori">Ammonizioni</span></th><th><Cartellino tone="red" /><span className="solo-lettori">Espulsioni</span></th></tr></thead>
            <tbody>
              {onSheet.map((p) => {
                const s = totals[p.id] || {};
                return (
                  <tr key={p.id} style={!s.played ? { color: 'var(--muted)' } : undefined}>
                    <td>{nomi[p.id]}</td>
                    <td>{s.started ? '●' : ''}</td>
                    <td>{s.minutes || 0}</td>
                    <td>{s.goals || ''}</td><td>{s.assists || ''}</td><td>{s.yellow || ''}</td><td>{s.red || ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {canWrite && (
          <div style={{ marginTop: 16 }}>
            <Field label="Durata della gara, in minuti"><Input type="number" min="40" max="120" value={duration} onChange={(e) => setDuration(Number(e.target.value))} /></Field>
            <Button icon="refresh" size="sm" variant="ghost" onClick={recalc} disabled={busy}>Ricalcola statistiche</Button>
          </div>
        )}
      </Card>
    </>
  );

  const pdf = (
    <div className="lista" style={{ marginTop: 16 }}>
      <Riga icon="print" title="Riepilogo in PDF" sub="Risultato, cronologia e minuti, da mandare o stampare" onClick={() => setSheet('pdf')} />
    </div>
  );

  const fogli = (
    <>
      {sheet === 'cambi' && <CambiSheet events={events} setEvents={setEvents} rosa={rosa} onRemove={removeEvent} onMinute={(eid, minute) => patchEvent(eid, { minute })} onClose={() => setSheet('')} />}
      {sheet === 'ammoniti' && <AmmonitiSheet events={events} setEvents={setEvents} rosa={rosa} onRemove={removeEvent} toast={toast} onClose={() => setSheet('')} />}
      {sheet === 'espulsi' && <EspulsoSheet events={events} setEvents={setEvents} rosa={rosa} onClose={() => setSheet('')} />}
      {sheet === 'staff' && <StaffSheet club={club} setEvents={setEvents} onClose={() => setSheet('')} />}
      {sheet === 'marcatori' && <MarcatoriSheet events={events} setEvents={setEvents} rosa={rosa} us={us} onRemove={removeEvent} onClose={() => setSheet('')} />}
      {sheet === 'subiti' && <SubitiSheet events={events} onPatch={patchEvent} onClose={() => setSheet('')} />}
      {sheet === 'evento' && <EventoSheet events={events} setEvents={setEvents} rosa={rosa} onClose={() => setSheet('')} />}
      {referto && <RefertoReview data={referto} match={match} club={club} lineup={lineup} rosa={rosa} onApply={applyReferto} onClose={() => setReferto(null)} />}
      {orologio && canWrite && !lineupLoading && rosaPronta && (
        <OrologioReview codice={orologio} match={match} club={club} lineup={lineup} rosa={rosa} attuale={score} onApply={applyOrologio} onClose={chiudiOrologio} />
      )}
      {sheet === 'pdf' && (
        <MatchReportShare club={club} onClose={() => setSheet('')}
          data={{
            match, lineup, starters, bench, events, duration, totals, byId, mvp: saved?.mvp || null, note: postNote,
            // La panchina vera (formazione o convocazione): altrimenti «non entrati» sarebbe tutta la rosa.
            benchKnown: !!(lineup?.bench?.length || callupFor(callups, id, { drafts: true })?.players?.length)
          }} />
      )}
    </>
  );

  /* ---------- chi legge ---------- */
  if (!canWrite) {
    return (
      <>
        {risultato}
        {empty ? <Card><Empty title="Scheda non ancora compilata">Cronologia e minuti compaiono qui appena lo staff li inserisce.</Empty></Card> : <>{cronologia}{pdf}</>}
        <Allegati eventId={id} user={user} canWrite={false} />
        {fogli}
      </>
    );
  }

  /* ---------- chi compila ---------- */
  const manca = !score ? 'Manca il risultato' : ourGoals !== us ? `Gol assegnati: ${ourGoals} di ${us}` : senzaMinuto ? `Manca il minuto a ${conta(senzaMinuto, 'cambio', 'cambi')}` : '';
  return (
    <>
      {!lineup && !lineupLoading && (
        <Alert level="warn">
          Senza formazione i minuti dei titolari non si possono calcolare.
          {can(user?.role, 'lineup.write') && <div className="btnrow" style={{ marginTop: 6 }}><Button size="sm" variant="secondary" onClick={() => navigate(`/formazioni?event=${id}`)}>Vai alla formazione</Button></div>}
        </Alert>
      )}
      {closed && <Alert level="ok">Partita chiusa. Se correggi qualcosa si salva da solo e le statistiche si aggiornano.</Alert>}
      {risultato}

      <div className="subtabs" role="group" aria-label="Parti della scheda" style={{ margin: '12px 0 16px' }}>
        {[['scheda', closed ? 'Scheda' : 'Completa'], ['cronologia', 'Cronologia'], ['allegati', 'Allegati e note']].map(([k, label]) => (
          <button key={k} type="button" className={`subtab ${tab === k ? 'subtab--on' : ''}`} aria-pressed={tab === k} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>
      {closed && <div style={{ textAlign: 'right' }}><AutosaveBadge status={autosave} /></div>}

      {tab === 'scheda' && (
        <>
          {!riassunto && (
            <>
              <h2 className="sez">Dal referto</h2>
              <RefertoButtons reading={reading} onPhoto={onRefertoPhoto} />
              {!lineup?.numbers && <p style={{ margin: '8px 6px 0' }}><small>Senza formazione con i numeri, i nomi andranno scelti a mano.</small></p>}
            </>
          )}

          <h2 className="sez">{riassunto ? 'Cosa è successo' : 'Oppure a mano'}</h2>
          <div className="tasti">
            <Tasto icona={<Icon name="ball" size={24} />} nome="Gol" conto={score ? `${ourGoals} di ${us}` : ''} sotto={score ? '' : 'prima il risultato'}
              fatto={score != null && us > 0 && ourGoals === us} disabled={!score || ourGoals >= us} onClick={() => openSheet('marcatori')} />
            <Tasto icona={<Icon name="shield" size={24} />} nome="Gol subiti" conto={score ? String(theirs(score)) : ''} sotto={score ? '' : 'prima il risultato'}
              disabled={!score || (!theirs(score) && !conceded)} onClick={() => { setEvents((v) => pareggiaSubiti(v, theirs(score))); openSheet('subiti'); }} />
            <Tasto icona={<Icon name="swap" size={24} />} nome="Cambi" conto={cambi.length || ''} onClick={() => openSheet('cambi')} />
            <Tasto icona={<Cartellino />} nome="Ammoniti" conto={nGialli || ''} onClick={() => openSheet('ammoniti')} />
            <Tasto icona={<Cartellino tone="red" />} nome="Espulsi" conto={espulsi.size || ''} onClick={() => openSheet('espulsi')} />
            <Tasto icona={<Icon name="user" size={24} />} nome="Staff" conto={nStaff || ''} onClick={() => openSheet('staff')} />
          </div>

          <div className="stack" style={{ gap: 0, marginTop: 12 }}>
            {score && ourGoals > us && <Alert level="error">{conta(ourGoals, 'gol assegnato', 'gol assegnati')}, il risultato ne dice {us}: togli quelli in più.</Alert>}
            {score && conceded > theirs(score) && <Alert level="error">In Cronologia ci sono {conceded} gol subiti, il risultato ne dice {theirs(score)}: togli quelli in più.</Alert>}
            {senzaMinuto > 0 && <Alert level="warn">Manca il minuto a {conta(senzaMinuto, 'cambio', 'cambi')}: serve per i minuti giocati. Si scrive toccando «Cambi».</Alert>}
          </div>

          {gol.length > 0 && (
            <>
              <h2 className="sez">I nostri gol</h2>
              <div className="lista" data-minuti>
                {gol.map((e) => {
                  const assist = assistDi(events, e.id);
                  return (
                    <div key={e.id} className="prow" style={{ cursor: 'default' }}>
                      <span className="prow__body">
                        <span className="prow__name">{e.og ? 'Autogol avversario' : nomi[e.playerId] || '—'}</span>
                        {assist && <span className="prow__meta"><span>assist {nomi[assist.playerId]}</span></span>}
                      </span>
                      <Minuto value={e.minute} label={`Minuto del gol di ${e.og ? 'autogol' : nomi[e.playerId]}`} onChange={(minute) => patchEvent(e.id, { minute })} />
                      <button type="button" className="iconbtn" aria-label={`Togli il gol di ${e.og ? 'autogol' : nomi[e.playerId]}`} onClick={() => removeEvent(e.id)}><Icon name="x" size={20} /></button>
                    </div>
                  );
                })}
              </div>
            </>
          )}
          {riassunto && <details style={{ margin: '4px 6px 0' }}><summary>Rileggi il referto dalla foto</summary><RefertoButtons done reading={reading} onPhoto={onRefertoPhoto} /></details>}
        </>
      )}

      {tab === 'scheda' && club.mvpEnabled !== false && closed && (
        <Card title="Voto del migliore in campo" action={<Badge tone="grey">{ballots.length} voti</Badge>}>
          {tally.length === 0 ? <p>Nessun voto ancora. I giocatori votano dalla loro pagina nei tre giorni dopo la gara.</p> : (
            <>
              <div className="plist">
                {tally.slice(0, 5).map(([pid, n]) => (
                  <div key={pid} className="prow prow--flat">
                    <span className="prow__num">{n}</span>
                    <span className="prow__body"><span className="prow__name">{nomi[pid] || '—'}</span></span>
                    {saved?.mvp?.playerId === pid && <Badge tone="green">pubblicato</Badge>}
                  </div>
                ))}
              </div>
              <div className="btnrow" style={{ marginTop: 12 }}>
                <Button size="sm" onClick={publishMvp}>{saved?.mvp ? 'Aggiorna il risultato' : 'Pubblica il risultato'}</Button>
              </div>
              <p><small>Finché non pubblichi, i giocatori non vedono nulla. In caso di parità vince chi è in cima all'elenco: decidi tu se pubblicare.</small></p>
            </>
          )}
        </Card>
      )}

      {tab === 'cronologia' && cronologia}

      {tab === 'allegati' && (
        <>
          <Card title="Nota dopo la gara">
            <Textarea rows={3} aria-label="Nota dopo la gara" value={postNote} onChange={(e) => setPostNote(e.target.value)}
              placeholder="Tre righe: cosa ha funzionato, cosa no, su cosa lavorare in settimana." />
            <p><small>Si salva da sola e la legge solo lo staff. Le note di tutta la stagione si rileggono in fila in Andamento.</small></p>
          </Card>
          <Allegati eventId={id} user={user} canWrite />
          {pdf}
        </>
      )}

      {!closed && (
        <div className="azioni">
          <div className="azioni__testo"><AutosaveBadge status={autosave} />{manca && <><br /><span className="ko">{manca}</span></>}</div>
          <Button disabled={!score || busy} onClick={closeMatch}>{busy ? 'Chiudo…' : 'Chiudi la partita'}</Button>
        </div>
      )}
      {fogli}
    </>
  );
}

/** Un evento in parole: titolo, seconda riga, segno. */
function descrivi(e, nomi) {
  const chi = nomi[e.playerId] || '—';
  switch (e.type) {
    case 'gol': return [e.og ? 'Autogol avversario' : `Gol di ${chi}`, '', <Icon key="s" name="ball" size={18} inline />];
    case 'assist': return [`Assist di ${chi}`, '', <Icon key="s" name="target" size={18} inline />];
    case 'sostituzione': return [`Esce ${chi}`, `Entra ${nomi[e.playerInId] || '—'}`, <Icon key="s" name="swap" size={18} inline />];
    case 'gialla': return [chi, 'Ammonito', <Cartellino key="s" />];
    case 'rossa': return [chi, 'Espulso', <Cartellino key="s" tone="red" />];
    case 'gol_subito': return ['Gol subito', '', <Icon key="s" name="shield" size={18} inline />];
    case 'staff': return [e.staffName, `${STAFF_ROLES[e.staffRole] || 'Staff'}, ${e.card === 'rossa' ? 'espulso' : 'ammonito'}`, <Cartellino key="s" tone={e.card === 'rossa' ? 'red' : 'yellow'} />];
    default: return [e.type, '', null];
  }
}

/** Una cosa da segnare: si tocca, si scelgono i nomi, e qui resta quanti sono. */
function Tasto({ icona, nome, conto, sotto, fatto, ...rest }) {
  return (
    <button type="button" className={`tasto ${fatto ? 'tasto--fatto' : ''}`} {...rest}>
      <span className="tasto__riga">{icona}{fatto ? <Icon name="check" size={20} /> : null}</span>
      <b>{nome}</b>
      {(conto !== '' || sotto) && <small className={conto !== '' ? 'tasto__conto' : undefined}>{conto !== '' ? conto : sotto}</small>}
    </button>
  );
}
