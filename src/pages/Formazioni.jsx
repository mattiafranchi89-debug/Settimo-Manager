import { useEffect, useMemo, useRef, useState } from 'react';
import { useAutosave, AutosaveBadge } from '../lib/autosave';

const stableKey = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().filter((key) => x[key] !== undefined && x[key] !== '').map((key) => [key, x[key]])) : x));
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useCollection, useDoc, useClub, replaceFields, serverTimestamp, where, limit } from '../lib/db';
import { Card, Button, Field, Input, Select, Badge, Empty, Loading, useToast, Alert, Textarea, Sheet } from '../components/ui';
import { buildLineupMessage, copyText, shareMessage, whatsappLink, callupFor, lineupNumbers, duplicateNumbers } from '../lib/callup';
import { errorText } from './Rosa';
import { can, isClassicUx } from '../lib/permissions';
import { fmtShort, sortPlayers, shortName, toDate } from '../lib/format';
import { MODULES } from '../lib/modules';
import { readFormazioneShot, rowsFromShot, planLineup } from '../lib/formazioneShot';
import { GROUPS, groupOf } from '../lib/format';
/** Chi ha già quel numero, in poco spazio: «BELLINI G.» (i gemelli Bellini restano distinti). */
const numberTag = (fullName = '') => {
  const [surname = '', first = ''] = fullName.split(' ');
  return `${surname.slice(0, 7)}${first ? ` ${first[0]}.` : ''}`;
};
/** Ordinamento in memoria: la query filtra per tipo, senza indici da creare. */
const byDateDesc = (list) => [...list].sort((a, b) => (toDate(b.date)?.getTime() || 0) - (toDate(a.date)?.getTime() || 0));

/** Chi la prepara la modifica; chi compila la distinta (e il resto dello staff) la legge e la copia. */
export default function Formazioni() {
  const { user } = useAuth();
  return can(user?.role, 'lineup.write') ? <Editor /> : <Lettura />;
}

function Lettura() {
  const { club } = useClub();
  const toast = useToast();
  const [params] = useSearchParams();
  const { data: allEvents, loading } = useCollection('events', useMemo(() => [where('type', '==', 'match'), limit(120)], []));
  const matches = useMemo(() => byDateDesc(allEvents), [allEvents]);
  // L'indirizzo decide la gara, anche se cambia a pagina aperta (un'altra notifica).
  const asked = params.get('event') || '';
  const [picked, setPicked] = useState(asked);
  useEffect(() => { if (asked) setPicked(asked); }, [asked]);
  const eventId = picked || ([...matches].reverse().find((m) => (toDate(m.date) || 0) >= new Date()) || matches[0])?.id || '';
  const { data: lineup, loading: reading } = useDoc('lineups', eventId);
  // Tutta la rosa: in una formazione vecchia può esserci chi ora è archiviato.
  const { data: players } = useCollection('players');
  const byId = useMemo(() => Object.fromEntries(players.map((p) => [p.id, p])), [players]);
  const match = matches.find((m) => m.id === eventId);
  const slotList = MODULES[lineup?.module] || [];
  const message = match && lineup?.starters?.length ? buildLineupMessage({
    club, match, module: lineup.module, byId, captain: lineup.captain, vice: lineup.vice, numbers: lineup.numbers || {},
    slots: slotList.map((s) => ({ label: s.label, playerId: lineup.slots?.[s.id] })),
    bench: (lineup.bench || []).map((id) => byId[id]).filter(Boolean)
  }) : '';

  if (loading || reading) return <Loading />;
  if (!matches.length) return <Card><Empty title="Nessuna partita">Le formazioni compaiono dopo aver aggiunto una gara.</Empty></Card>;
  return (
    <>
      <div className="pagehead"><div><h1>Formazione</h1><p>{lineup?.ready ? `Segnata come pronta da ${lineup.ready.byName || 'il mister'}` : 'Preparata da allenatore e vice'}</p></div></div>
      <Field label="Partita">
        <Select value={eventId} onChange={(e) => setPicked(e.target.value)}>
          {matches.map((m) => <option key={m.id} value={m.id}>{fmtShort(m.date)} — {m.opponent}</option>)}
        </Select>
      </Field>
      {!message ? <Card><Empty title="Formazione non ancora preparata">Quando il mister la salva la trovi qui, pronta da copiare nella distinta.</Empty></Card> : (
        <Card title="Per la distinta" action={<Badge tone={lineup.starters.length === 11 ? 'green' : 'orange'}>{lineup.starters.length}/11</Badge>}>
          <div className="msgbox">{message}</div>
          <div className="btnrow" style={{ marginTop: 12 }}>
            <Button onClick={async () => { await copyText(message); toast('Formazione copiata: incollala nella distinta'); }}>Copia per la distinta</Button>
          </div>
        </Card>
      )}
    </>
  );
}

function Editor() {
  const { user } = useAuth();
  const { club } = useClub();
  const toast = useToast();

  // Filtrando per tipo, gli allenamenti non tolgono più spazio alle partite.
  const eventsQ = useMemo(() => [where('type', '==', 'match'), limit(120)], []);
  const { data: allEvents, loading } = useCollection('events', eventsQ);
  const matches = useMemo(() => byDateDesc(allEvents), [allEvents]);
  const { data: players, loading: playersLoading } = useCollection('players', useMemo(() => [where('active', '==', true)], []));
  const { data: callups } = useCollection('callups');

  const [params] = useSearchParams();
  const [eventId, setEventId] = useState(params.get('event') || '');
  useEffect(() => {
    if (eventId || !matches.length) return;
    const upcoming = [...matches].reverse().find((m) => (toDate(m.date) || 0) >= new Date());
    setEventId((upcoming || matches[0]).id);
  }, [matches, eventId]);

  const { data: lineups, loading: lineupsLoading } = useCollection('lineups');
  const saved = lineups.find((l) => l.id === eventId);

  const [module, setModule] = useState(club.defaultModule || '4-3-1-2');
  const [slots, setSlots] = useState({});
  const [captain, setCaptain] = useState('');
  // Il portale LND chiede capitano e vice come due campi distinti.
  const [vice, setVice] = useState('');
  const [notes, setNotes] = useState('');
  // I numeri valgono per la singola gara: in Prima Categoria cambiano di domenica in domenica.
  const [numbers, setNumbers] = useState({});

  // Formazione salvata su Firestore e formazione sullo schermo, confrontabili.
  const remoteKey = stableKey({ eventId, module: saved ? (saved.module || club.defaultModule) : module, slots: saved?.slots || {}, captain: saved?.captain || '', vice: saved?.vice || '', notes: saved?.notes || '', numbers: saved?.numbers || {} });
  const localKey = stableKey({ eventId, module, slots, captain, vice, notes, numbers });
  // Ultimo stato in cui schermo e Firestore coincidevano. Da salvare sono solo
  // le modifiche fatte qui dopo: se salva un'altra schermata (il telefono, il
  // PC, un altro dello staff) questa si aggiorna, invece di riscriverci sopra
  // la sua versione vecchia.
  const [baseKey, setBaseKey] = useState(null);
  const remoteRef = useRef(remoteKey);
  remoteRef.current = remoteKey;
  const hydratedFor = useRef(null);
  const dirtyRef = useRef(false);
  dirtyRef.current = hydratedFor.current === eventId && localKey !== baseKey;
  useEffect(() => { if (localKey === remoteKey) setBaseKey(localKey); }, [localKey, remoteKey]);

  // I dati salvati riempiono la formazione al cambio di partita, oppure quando
  // non ci sono modifiche fatte qui in attesa di salvataggio.
  useEffect(() => {
    // Si parte solo con la partita scelta e le formazioni arrivate da Firestore:
    // prima, «nessuna formazione salvata» non è ancora un'informazione vera, e
    // marcarla come caricata farebbe salvare una formazione vuota sopra quella vera.
    if (!eventId || lineupsLoading) return;
    if (dirtyRef.current) return;
    hydratedFor.current = eventId;
    setBaseKey(remoteRef.current);
    // Senza formazione salvata si parte dal modulo di riferimento (Impostazioni), non
    // da quello della partita guardata prima.
    if (!saved) { setModule(MODULES[club.defaultModule] ? club.defaultModule : '4-3-1-2'); setSlots({}); setCaptain(''); setVice(''); setNotes(''); setNumbers({}); return; }
    setModule(saved.module || club.defaultModule);
    setSlots(saved.slots || {});
    setCaptain(saved.captain || '');
    setVice(saved.vice || '');
    setNotes(saved.notes || '');
    setNumbers(saved.numbers || {});
  }, [eventId, saved, lineupsLoading, club.defaultModule]);

  const match = matches.find((m) => m.id === eventId);
  const callup = useMemo(() => callupFor(callups, eventId, { drafts: true }), [callups, eventId]);
  const pool = useMemo(() => {
    const ids = callup?.players;
    return sortPlayers(ids ? players.filter((p) => ids.includes(p.id)) : players);
  }, [players, callup]);

  const slotList = MODULES[module] || MODULES['4-3-1-2'];
  const starters = Object.values(slots).filter(Boolean);
  const bench = pool.filter((p) => !starters.includes(p.id));
  // Chi è in formazione adesso: i numeri degli altri (usciti dalla convocazione)
  // non contano per i doppioni né per i numeri liberi. Rosa in arrivo: nessun filtro.
  const lineupIds = playersLoading ? null : [...starters, ...bench.map((p) => p.id)];
  const byId = useMemo(() => Object.fromEntries(players.map((p) => [p.id, p])), [players]);
  // Una formazione salvata prima di cambiare la convocazione può tenere in campo
  // chi non è più convocato: va segnalato, non tolto in silenzio.
  const notCalled = callup ? starters.filter((id) => !callup.players?.includes(id)).map((id) => byId[id]).filter(Boolean) : [];
  // Nella lista rapida devono comparire anche loro: contano fra gli undici e,
  // senza vederli, non si potevano togliere («hai già 11 titolari» con 10 in lista).
  const quickPool = notCalled.length ? sortPlayers([...pool, ...notCalled]) : pool;

  const [picking, setPicking] = useState(null);
  const [fromChat, setFromChat] = useState(false);

  // Due modi di fare la stessa formazione: «Rapida» (lista, per il mister dal
  // telefono) e «Campo» (modulo e posizioni). Salvano lo stesso documento.
  // Esperienza classica (9 ottobre): solo campo e modulo, pulsante «Salva».
  const classic = isClassicUx(user?.role);
  const [modeState, setModeState] = useState(() => {
    try { return localStorage.getItem('sm-lineup-mode') || (user?.role === 'head_coach' ? 'rapida' : 'campo'); }
    catch { return 'rapida'; }
  });
  const mode = classic ? 'campo' : modeState;
  const setMode = (m) => { setModeState(m); try { localStorage.setItem('sm-lineup-mode', m); } catch { /* ignorabile */ } };

  /** Primo numero libero, così non si devono ricordare quelli già dati. */
  const freeNumber = (preferred) => {
    const taken = new Set(Object.values(lineupNumbers(numbers, lineupIds)).map(Number).filter(Boolean));
    if (preferred && !taken.has(preferred)) return String(preferred);
    for (let i = 1; i <= 99; i++) if (!taken.has(i)) return String(i);
    return '';
  };

  const setNumber = (playerId, value) => {
    const v = String(value).replace(/\D/g, '').slice(0, 2);
    setNumbers((n) => {
      const next = { ...n };
      if (v === '' || v === '0') delete next[playerId]; else next[playerId] = v;
      return next;
    });
  };

  /** Numeri usati da più giocatori in formazione: in distinta verrebbero respinti. */
  const duplicates = duplicateNumbers(lineupNumbers(numbers, lineupIds));

  /**
   * Numerazione classica: 1 al portiere, poi i titolari nell'ordine del modulo
   * e infine la panchina. Si corregge a mano dove serve.
   */
  const autoNumber = () => {
    const result = {};
    let next = 2;
    const gkSlot = slotList.find((sl) => sl.label === 'POR' && slots[sl.id]);
    if (gkSlot) result[slots[gkSlot.id]] = '1';
    slotList.forEach((sl) => {
      const id = slots[sl.id];
      if (id && !result[id]) result[id] = String(next++);
    });
    bench.forEach((p) => { if (!result[p.id]) result[p.id] = String(next++); });
    setNumbers(result);
    toast('Numeri assegnati: correggi quelli che vuoi diversi');
  };

  /**
   * Le due fasce si escludono a vicenda: dare la Ⓒ a chi era vice libera la Ⓥ,
   * così non si arriva al portale con lo stesso nome nei due campi.
   */
  const toggleCaptain = (id) => {
    setCaptain((c) => (c === id ? '' : id));
    setVice((v) => (v === id ? '' : v));
  };
  const toggleVice = (id) => {
    setVice((v) => (v === id ? '' : id));
    setCaptain((c) => (c === id ? '' : c));
  };

  /** Le due fasce, accanto al nome: stessa riga in campo e in panchina. */
  const fasce = (id) => (
    <>
      <button className="iconbtn" aria-label="Capitano" aria-pressed={captain === id}
        onClick={(e) => { e.stopPropagation(); toggleCaptain(id); }}
        style={captain === id ? { borderColor: 'var(--red)', color: 'var(--red-text)' } : undefined}>
        Ⓒ
      </button>
      <button className="iconbtn" aria-label="Vice capitano" aria-pressed={vice === id}
        onClick={(e) => { e.stopPropagation(); toggleVice(id); }}
        style={vice === id ? { borderColor: 'var(--blue)', color: 'var(--blue)' } : undefined}>
        Ⓥ
      </button>
    </>
  );

  /** Assegna il giocatore e propone subito un numero, se non ne ha già uno. */
  const assign = (playerId) => {
    const slotLabel = slotList.find((x) => x.id === picking)?.label;
    setSlots((v) => {
      const next = { ...v };
      // Se giocava altrove, libera quella posizione invece di duplicarlo.
      Object.keys(next).forEach((k) => { if (next[k] === playerId) next[k] = ''; });
      next[picking] = playerId;
      return next;
    });
    if (!numbers[playerId]) {
      setNumbers((n) => ({ ...n, [playerId]: freeNumber(slotLabel === 'POR' ? 1 : null) }));
    }
  };

  /** Riempie le posizioni libere con chi ha il ruolo corrispondente. */
  const autoFill = () => {
    const wanted = { POR: ['POR'], TD: ['TD'], TS: ['TS'], DC: ['DC'], MZ: ['CC', 'ES'], CC: ['CC'], TRQ: ['TRQ', 'CC'], ATT: ['ATT'], ED: ['ES', 'TD'], ES: ['ES', 'TS'], AD: ['ATT', 'ES'], AS: ['ATT', 'ES'], PC: ['ATT'] };
    setSlots((v) => {
      const next = { ...v };
      const taken = new Set(Object.values(next).filter(Boolean));
      slotList.forEach((s) => {
        if (next[s.id]) return;
        const roles = wanted[s.label] || [];
        const pick = sortPlayers(pool).find((p) => !taken.has(p.id) && !p.injury?.active && roles.includes(p.position));
        if (pick) { next[s.id] = pick.id; taken.add(pick.id); }
      });
      return next;
    });
    setPicking(null);
  };

  const lineupMessage = useMemo(() => (match ? buildLineupMessage({
    club, match, module,
    slots: slotList.map((s) => ({ label: s.label, playerId: slots[s.id] })),
    byId, bench, captain, vice, numbers
  }) : ''), [club, match, module, slotList, slots, byId, bench, captain, vice, numbers]);

  const persist = (extra = {}) => {
    const data = {
      eventId, module, slots, captain, vice, notes, numbers,
      starters, bench: bench.map((p) => p.id),
      updatedBy: user.uid, updatedAt: serverTimestamp(), ...extra
    };
    // Titolari e numeri si riscrivono interi: con la fusione resterebbero i
    // giocatori tolti e i numeri vecchi. Gli altri campi (es. «pronta») restano.
    return replaceFields('lineups', eventId, data);
  };

  // Passaggio di mano: il mister segna la formazione come pronta e chi compila
  // la distinta riceve una notifica, senza messaggi WhatsApp intermedi.
  const distintaName = club.distintaNome || club.convocazioneNome || 'il dirigente';
  const isHandoff = ['head_coach', 'assistant_coach'].includes(user?.role) && !classic;
  const markReady = async () => {
    await persist({ ready: { at: serverTimestamp(), byUid: user.uid, byName: user.name } });
    toast(`Pronta: ${distintaName} riceve una notifica`);
  };
  const save = async () => { await persist(); toast('Formazione salvata'); };

  // Salvataggio automatico a ogni scelta: il pulsante «Salva» non serve più.
  const autosave = useAutosave({
    key: localKey,
    savedKey: baseKey,
    enabled: !classic && !!eventId && hydratedFor.current === eventId && can(user?.role, 'lineup.write'),
    save: persist
  });

  if (loading) return <Loading />;
  if (!matches.length) return <Card><Empty title="Nessuna partita">Aggiungi una gara per costruire la formazione.</Empty></Card>;

  return (
    <>
      <div className="pagehead noprint">
        <div><h1>Formazione</h1><p>{starters.length}/11 titolari · {bench.length} in panchina</p></div>
        {classic ? <Button size="sm" onClick={save}>Salva</Button> : <AutosaveBadge status={autosave} />}
      </div>

      <div className="noprint">
        <Field label="Partita">
          <Select value={eventId} onChange={(e) => setEventId(e.target.value)}>
            {matches.map((m) => (
              <option key={m.id} value={m.id}>{fmtShort(m.date)} — {m.opponent}</option>
            ))}
          </Select>
        </Field>
        {mode === 'campo' && (
          <Field label="Modulo">
            <Select value={module} onChange={(e) => { setModule(e.target.value); setSlots({}); }} options={Object.keys(MODULES)} />
          </Field>
        )}
        {!callup && <Alert level="info">Nessuna convocazione collegata: puoi scegliere fra tutti i giocatori in rosa.</Alert>}
        {notCalled.length > 0 && (
          <Alert level="warn">
            Non convocat{notCalled.length === 1 ? 'o' : 'i'} ma in formazione: {notCalled.map((p) => p.fullName).join(', ')}.
            {mode === 'rapida' ? 'Tocca il nome per toglierl' : 'Tocca la posizione sul campo per sostituirl'}{notCalled.length === 1 ? 'o' : 'i'}.
          </Alert>
        )}
        {match && can(user?.role, 'lineup.write') && (
          <Button size="sm" variant="secondary" onClick={() => setFromChat(true)} style={{ marginBottom: 8 }}>
            📷 Da WhatsApp: carica lo screenshot del mister
          </Button>
        )}
      </div>

      {fromChat && (
        <FromChat players={players} pool={pool} callup={callup} byId={byId} slotList={slotList}
          onClose={() => setFromChat(false)}
          onApply={(plan) => {
            setSlots(plan.slots); setNumbers(plan.numbers); setCaptain(plan.captain); setVice(plan.vice);
            setPicking(null); setFromChat(false);
            toast(classic ? 'Formazione compilata: controlla e premi «Salva»' : 'Formazione compilata dallo screenshot');
          }} />
      )}

      {!classic && <div className="subtabs noprint" style={{ marginTop: 4 }}>
        {[['rapida', 'Rapida'], ['campo', 'Campo e modulo']].map(([k, l]) => (
          <button key={k} className={`subtab${mode === k ? ' subtab--on' : ''}`} onClick={() => setMode(k)}
            style={{ border: 0, background: mode === k ? undefined : 'none', cursor: 'pointer' }}>{l}</button>
        ))}
      </div>}

      {saved?.ready && saved.ready.byUid !== user?.uid && (
        <Card title="📝 Pronta per la distinta" className="noprint">
          <p style={{ marginTop: 0, fontSize: 'var(--fs-small)' }}>
            {saved.ready.byName || 'Il mister'} l'ha segnata come pronta{toDate(saved.ready.at) ? ` alle ${toDate(saved.ready.at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}` : ''}.
          </p>
          <div className="msgbox">{lineupMessage}</div>
          <div className="btnrow" style={{ marginTop: 10 }}>
            <Button onClick={async () => { await copyText(lineupMessage); toast('Formazione copiata: incollala nella distinta'); }}>Copia per la distinta</Button>
          </div>
        </Card>
      )}

      {mode === 'rapida' && match && (
        <Rapida onReady={isHandoff ? markReady : null} readyName={distintaName} isReady={!!saved?.ready} pool={quickPool} slots={slots} setSlots={setSlots} slotList={slotList}
          numbers={numbers} setNumbers={setNumbers} captain={captain} vice={vice}
          toggleCaptain={toggleCaptain} toggleVice={toggleVice}
          club={club} match={match} lineupMessage={lineupMessage} save={save} toast={toast} />
      )}

      {mode === 'campo' && <>
      {/* Si tocca una posizione sul campo, poi il giocatore: niente menu a tendina. */}
      <div className="pitch noprint">
        <div className="pitch__line" /><div className="pitch__circle" />
        {slotList.map((s) => {
          const p = byId[slots[s.id]];
          const active = picking === s.id;
          return (
            <button className="slot" key={s.id} style={{ left: `${s.x}%`, top: `${s.y}%` }}
              onClick={() => setPicking(active ? null : s.id)}
              aria-label={p ? `${s.label}: ${p.fullName}` : `${s.label} libero`}>
              <span className={`slot__shirt ${active ? 'slot__shirt--active' : ''} ${p ? '' : 'slot__shirt--empty'}`}>
                {p ? (numbers[p.id] || s.label) : '+'}
              </span>
              <span className="slot__name">{p ? shortName(p.fullName) : s.label}</span>
            </button>
          );
        })}
      </div>

      <Card className="noprint" title="Undici titolare"
        action={<Badge tone={starters.length === 11 ? 'green' : 'orange'}>{starters.length}/11</Badge>}>

        <div className="btnrow" style={{ marginBottom: 12 }}>
          <Button size="sm" variant="secondary" onClick={autoFill}>Compila per ruolo</Button>
          <Button size="sm" variant="secondary" onClick={autoNumber} disabled={!starters.length}>Numera 1-11</Button>
          <Button size="sm" variant="ghost" onClick={() => { setSlots({}); setNumbers({}); setPicking(null); }}>Svuota</Button>
        </div>

        {duplicates.size > 0 && (
          <Alert level="error">
            Numero {[...duplicates].join(', ')} assegnato a più giocatori: correggilo prima di inviare la formazione.
          </Alert>
        )}

        <p><small>Tocca una posizione sul campo o un nome per cambiare giocatore. Il numero si scrive nella casella a sinistra, la fascia da capitano con la Ⓒ, quella da vice con la Ⓥ.</small></p>
            <div className="plist">
              {slotList.map((s) => {
                const p = byId[slots[s.id]];
                return (
                  <div key={s.id} className="prow">
                    {p ? (
                      <Input aria-label={`Numero di ${p.fullName}`} value={numbers[p.id] || ''}
                        onChange={(e) => setNumber(p.id, e.target.value)}
                        inputMode="numeric" placeholder="–"
                        style={{
                          width: 52, minHeight: 40, padding: '6px 4px', textAlign: 'center', fontWeight: 700,
                          borderColor: duplicates.has(numbers[p.id]) ? 'var(--red)' : undefined
                        }} />
                    ) : <span className="prow__num">{s.label}</span>}
                    <span className="prow__body" onClick={() => setPicking(s.id)} style={{ cursor: 'pointer' }}>
                      <span className="prow__name" style={p ? undefined : { color: 'var(--muted)' }}>
                        {p ? p.fullName : 'da assegnare'}
                      </span>
                      {p && <span className="prow__meta"><span>{s.label}</span></span>}
                    </span>
                    {p && fasce(p.id)}
                  </div>
                );
              })}
            </div>
            {bench.length > 0 && (
              <>
                <div className="grouphead" style={{ marginTop: 16 }}>Panchina <small>{bench.length}</small></div>
                <div className="plist">
                  {bench.map((b) => (
                    <div key={b.id} className="prow">
                      <Input aria-label={`Numero di ${b.fullName}`} value={numbers[b.id] || ''}
                        onChange={(e) => setNumber(b.id, e.target.value)}
                        inputMode="numeric" placeholder="–"
                        style={{
                          width: 52, minHeight: 40, padding: '6px 4px', textAlign: 'center', fontWeight: 700,
                          borderColor: duplicates.has(numbers[b.id]) ? 'var(--red)' : undefined
                        }} />
                      <span className="prow__body">
                        <span className="prow__name">{b.fullName}</span>
                        <span className="prow__meta"><span>{b.position}</span></span>
                      </span>
                      {fasce(b.id)}
                    </div>
                  ))}
                </div>
              </>
            )}

            <div style={{ marginTop: 14 }}>
              <Field label="Note gara">
                <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
              </Field>
            </div>
      </Card>

      {picking && (
        <Sheet title={`Posizione ${slotList.find((s) => s.id === picking)?.label}`} onClose={() => setPicking(null)}>
          <Field label="Giocatore" hint="Chi è già schierato altrove viene spostato in questa posizione.">
            <Select value={slots[picking] || ''} onChange={(e) => { if (e.target.value) assign(e.target.value); else { setSlots((v) => ({ ...v, [picking]: '' })); setPicking(null); } }}>
              <option value="">— libera la posizione —</option>
              {GROUPS.map((g) => {
                const list = sortPlayers(pool.filter((p) => groupOf(p.position) === g.key));
                if (!list.length) return null;
                return (
                  <optgroup key={g.key} label={`${g.emoji} ${g.label}`}>
                    {list.map((p) => {
                      const usedIn = slotList.find((x) => slots[x.id] === p.id && x.id !== picking);
                      return (
                        <option key={p.id} value={p.id}>
                          {p.fullName}{usedIn ? ` — ora ${usedIn.label}` : ''}{p.injury?.active ? ' — infortunato' : ''}
                        </option>
                      );
                    })}
                  </optgroup>
                );
              })}
            </Select>
          </Field>
          {slots[picking] && (
            <Field label="Numero di maglia" hint="Proposto il primo libero: cambialo se serve.">
              <Input value={numbers[slots[picking]] || ''} onChange={(e) => setNumber(slots[picking], e.target.value)}
                inputMode="numeric" placeholder="10" maxLength={2} />
            </Field>
          )}
          {slots[picking] && duplicates.has(numbers[slots[picking]]) && (
            <Alert level="error">Il numero {numbers[slots[picking]]} è già assegnato a un altro giocatore.</Alert>
          )}
          <Button block onClick={() => setPicking(null)}>Fatto</Button>
        </Sheet>
      )}

      </>}

      {mode === 'campo' && <Card title="Messaggio per la distinta" className="noprint">
        <p><small>Da mandare a chi compila la distinta con il tool della società, anche a distanza di giorni dalla convocazione. Non contiene i numeri di documento: quelli restano nell'app, nella scheda del giocatore.</small></p>
        <div className="msgbox">{lineupMessage}</div>
        <div className="btnrow" style={{ marginTop: 12 }}>
          <Button disabled={!starters.length}
            onClick={async () => {
              // WhatsApp (o la condivisione) si apre subito, nel tocco: dopo
              // l'attesa del salvataggio il telefono la bloccherebbe.
              const phone = (club.distintaPhone || '').replace(/\D/g, '');
              const shared = phone ? window.open(whatsappLink(phone, lineupMessage), '_blank', 'noopener') : shareMessage(lineupMessage, 'Formazione');
              try { await save(); } catch (e) { toast(errorText(e), 'error'); }
              await shared;
            }}>
            {club.distintaPhone
              ? `Invia a ${club.distintaNome || club.distintaPhone}`
              : 'Invia formazione'}
          </Button>
          <Button variant="secondary" onClick={async () => { await copyText(lineupMessage); toast('Messaggio copiato'); }}>Copia</Button>
        </div>
        {club.distintaPhone ? (
          <Alert level="info">
            Il messaggio apre la chat con il numero {club.distintaPhone}. Nome e numero si cambiano in Impostazioni → Invio dei messaggi.
          </Alert>
        ) : (
          <Alert level="info">Imposta il numero WhatsApp in Impostazioni → Invio dei messaggi per inviarla direttamente invece che dal menu di condivisione.</Alert>
        )}
      </Card>}

    </>
  );
}

/* =====================================================================
   Modalità rapida: lista dei convocati, un tocco per il titolare,
   numeri automatici che si cambiano scambiandoli. Pensata per il telefono.
   ===================================================================== */

// Posizioni del modulo preferite per ogni ruolo: il titolare scelto dalla
// lista finisce in un posto coerente, così la vista «Campo» resta sensata.
const PREFERRED = {
  POR: ['POR'], DC: ['DC'], TD: ['TD', 'DC'], TS: ['TS', 'DC'],
  CC: ['CC', 'MZ', 'TRQ'], TRQ: ['TRQ', 'CC', 'MZ'], ES: ['ED', 'ES', 'MZ', 'AD', 'AS'],
  ATT: ['ATT', 'PC', 'AD', 'AS', 'TRQ']
};

function Rapida({ onReady, readyName, isReady, pool, slots, setSlots, slotList, numbers, setNumbers, captain, vice, toggleCaptain, toggleVice, club, match, lineupMessage, save, toast }) {
  const [editing, setEditing] = useState(null);
  const [sending, setSending] = useState(false);
  const starterIds = new Set(Object.values(slots).filter(Boolean));
  const starters = sortPlayers(pool.filter((p) => starterIds.has(p.id)));
  const bench = sortPlayers(pool.filter((p) => !starterIds.has(p.id)));
  const hasGk = starters.some((p) => p.position === 'POR');

  // Ogni convocato ha sempre un numero: titolari 1-11 (1 al portiere), panchina dal 12.
  // Contano solo i numeri di chi è in lista: quello di chi è uscito dalla
  // convocazione resta salvato e lasciava un titolare senza numero.
  useEffect(() => {
    const taken = new Set(Object.values(lineupNumbers(numbers, pool.map((p) => p.id))).map(Number).filter(Boolean));
    const next = { ...numbers };
    let changed = false;
    const free = (from, to) => { for (let i = from; i <= to; i++) if (!taken.has(i)) { taken.add(i); return String(i); } return ''; };
    [...starters, ...bench].forEach((p) => {
      if (next[p.id]) return;
      const n = starterIds.has(p.id) ? (p.position === 'POR' ? free(1, 1) || free(2, 11) : free(2, 11) || free(1, 11)) : free(12, 40);
      if (n) { next[p.id] = n; changed = true; }
    });
    if (changed) setNumbers(next);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pool, slots]);

  const toggleStarter = (p) => {
    if (starterIds.has(p.id)) {
      setSlots((v) => Object.fromEntries(Object.entries(v).map(([k, id]) => [k, id === p.id ? '' : id])));
      // Torna in panchina con un numero da panchina.
      const n = Number(numbers[p.id]);
      if (n && n <= 11) setNumbers((x) => { const y = { ...x }; delete y[p.id]; return y; });
      return;
    }
    if (starterIds.size >= 11) { toast('Hai già 11 titolari: togline uno prima', 'error'); return; }
    const empty = slotList.filter((sl) => !slots[sl.id]);
    const prefs = PREFERRED[p.position] || [];
    const slot = prefs.map((l) => empty.find((sl) => sl.label === l)).find(Boolean)
      || empty.find((sl) => (p.position === 'POR') === (sl.label === 'POR'))
      || empty[0];
    if (!slot) return;
    setSlots((v) => ({ ...v, [slot.id]: p.id }));
    const n = Number(numbers[p.id]);
    if (!n || n > 11) setNumbers((x) => { const y = { ...x }; delete y[p.id]; return y; });
  };

  /** Il numero scelto, se è già di un altro, passa a lui il numero vecchio: niente doppioni. */
  const pickNumber = (p, n) => {
    const value = String(n);
    setNumbers((x) => {
      const y = { ...x };
      const other = Object.keys(lineupNumbers(y, pool.map((q) => q.id))).find((id) => y[id] === value && id !== p.id);
      if (other) y[other] = x[p.id] || '';
      y[p.id] = value;
      return y;
    });
  };

  const renumber = () => {
    const result = {};
    let next = 2;
    const gk = starters.find((p) => p.position === 'POR');
    if (gk) result[gk.id] = '1'; else next = 1;
    starters.filter((p) => p !== gk).forEach((p) => { result[p.id] = String(next++); });
    let b = 12;
    bench.forEach((p) => { result[p.id] = String(b++); });
    setNumbers(result);
    toast('Numerati per ruolo: titolari 1-11, panchina dal 12');
  };

  const send = async () => {
    setSending(true);
    // WhatsApp (o la condivisione) si apre subito, nel tocco: dopo l'attesa
    // del salvataggio il telefono la bloccherebbe.
    const phone = (club.distintaPhone || '').replace(/\D/g, '');
    const shared = phone ? window.open(whatsappLink(phone, lineupMessage), '_blank', 'noopener') : shareMessage(lineupMessage, 'Formazione');
    try { await save(); } catch (e) { toast(errorText(e), 'error'); }
    await shared;
    setSending(false);
  };

  const Row = ({ p, starter }) => (
    <div className="prow" style={starter ? { borderColor: 'var(--red)', background: 'var(--red-soft)' } : undefined}>
      <button onClick={() => setEditing(p)} aria-label={`Numero di ${p.fullName}: ${numbers[p.id] || 'nessuno'}`}
        style={{ width: 44, height: 44, borderRadius: 10, border: 0, flex: '0 0 auto', cursor: 'pointer',
          background: starter ? 'var(--red)' : 'var(--ink)', color: '#fff', fontFamily: 'var(--display)', fontSize: 'var(--fs-head)', fontWeight: 700 }}>
        {numbers[p.id] || '–'}
      </button>
      <button onClick={() => toggleStarter(p)} style={{ flex: 1, minWidth: 0, textAlign: 'left', background: 'none', border: 0, padding: '6px 0', font: 'inherit', color: 'inherit', cursor: 'pointer' }}>
        <span className="prow__name" style={{ display: 'block' }}>
          {p.fullName}{captain === p.id ? ' Ⓒ' : vice === p.id ? ' Ⓥ' : ''}
        </span>
        <span className="prow__meta"><span>{p.position}</span>{p.injury?.active && <span>🩹 infortunato</span>}</span>
      </button>
      <button onClick={() => toggleStarter(p)} className="chip" style={{ minHeight: 36, padding: '6px 12px', ...(starter ? { background: 'var(--red)', color: '#fff', borderColor: 'var(--red)' } : {}) }}>
        {starter ? 'Titolare' : '+ Titolare'}
      </button>
    </div>
  );

  return (
    <div className="noprint">
      <Alert level="info">
        Tocca un nome per metterlo <b>titolare</b>. Il numero si assegna da solo: tocca il riquadro col numero per cambiarlo o dare la fascia.
      </Alert>

      <div className="grouphead">Titolari <small>{starters.length}/11</small></div>
      {starters.length === 0
        ? <p style={{ fontSize: 'var(--fs-small)', color: 'var(--muted)' }}>Nessun titolare ancora: scegli dalla lista dei convocati qui sotto.</p>
        : <div className="plist">{[...starters].sort((a, b) => (Number(numbers[a.id]) || 99) - (Number(numbers[b.id]) || 99)).map((p) => <Row key={p.id} p={p} starter />)}</div>}

      <div className="grouphead">{starters.length ? 'Panchina' : 'Convocati'} <small>{bench.length}</small></div>
      <div className="plist">{bench.map((p) => <Row key={p.id} p={p} />)}</div>

      <div className="btnrow" style={{ marginTop: 10 }}>
        <Button size="sm" variant="ghost" onClick={renumber} disabled={!starters.length}>Rinumera per ruolo</Button>
      </div>

      {/* Barra fissa sopra le schede in basso: stato e invio sempre a portata di pollice. */}
      <div style={{ position: 'sticky', bottom: 'calc(var(--tabbar-h) + 10px + env(safe-area-inset-bottom))', marginTop: 16, zIndex: 20 }}>
        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 10, boxShadow: 'var(--shadow-lg)' }}>
          <div style={{ flex: 1, fontSize: 'var(--fs-small)' }}>
            <b style={{ color: starters.length === 11 ? 'var(--green)' : 'var(--red)' }}>{starters.length}/11</b> titolari
            {starters.length > 0 && !hasGk && <div style={{ color: 'var(--red-text)', fontSize: 'var(--fs-small)' }}>Manca il portiere</div>}
            {starters.length === 11 && !captain && <div style={{ color: 'var(--muted)', fontSize: 'var(--fs-small)' }}>Capitano non indicato</div>}
          </div>
          {onReady ? (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 2 }}>
              <Button disabled={starters.length !== 11 || sending} onClick={async () => { setSending(true); try { await onReady(); } catch (e) { toast(errorText(e), 'error'); } setSending(false); }}>
                {isReady ? '✅ Pronta · aggiorna' : `✅ Pronta per ${readyName}`}
              </Button>
              <button onClick={send} disabled={starters.length !== 11 || sending}
                style={{ background: 'none', border: 0, color: 'var(--muted)', fontSize: 'var(--fs-small)', textDecoration: 'underline', cursor: 'pointer' }}>
                oppure mandala su WhatsApp
              </button>
            </div>
          ) : (
            <Button disabled={starters.length !== 11 || sending} onClick={send}>
              {club.distintaPhone ? `Invia a ${club.distintaNome || 'distinta'}` : 'Invia formazione'}
            </Button>
          )}
        </div>
      </div>

      {editing && (
        <Sheet title={editing.fullName} onClose={() => setEditing(null)}>
          <p style={{ fontSize: 'var(--fs-small)', color: 'var(--muted)', marginTop: 0 }}>
            Scegli il numero. Se è già di un altro, i due numeri si scambiano.
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 8 }}>
            {Array.from({ length: Math.max(25, pool.length + 5) }, (_, i) => String(i + 1)).map((n) => {
              const owner = pool.find((p) => numbers[p.id] === n && p.id !== editing.id);
              const mine = numbers[editing.id] === n;
              return (
                <button key={n} onClick={() => { pickNumber(editing, n); setEditing(null); }}
                  style={{ minHeight: 48, borderRadius: 10, cursor: 'pointer', fontWeight: 700, fontSize: 'var(--fs-head)',
                    border: `2px solid ${mine ? 'var(--red)' : 'var(--line)'}`,
                    background: mine ? 'var(--red)' : owner ? 'var(--grey-50, #f3f3f3)' : 'var(--surface)',
                    color: mine ? '#fff' : owner ? 'var(--muted)' : 'var(--ink)' }}>
                  {n}
                  {owner && <span style={{ display: 'block', fontSize: 'var(--fs-tiny)', fontWeight: 600 }}>{numberTag(owner.fullName)}</span>}
                </button>
              );
            })}
          </div>
          <div className="btnrow" style={{ marginTop: 14 }}>
            <Button variant={captain === editing.id ? 'primary' : 'secondary'} onClick={() => toggleCaptain(editing.id)}>Ⓒ Capitano</Button>
            <Button variant={vice === editing.id ? 'primary' : 'secondary'} onClick={() => toggleVice(editing.id)}>Ⓥ Vice</Button>
            <Button variant="ghost" onClick={() => { toggleStarter(editing); setEditing(null); }}>
              {starterIds.has(editing.id) ? 'Metti in panchina' : 'Metti titolare'}
            </Button>
          </div>
        </Sheet>
      )}
    </div>
  );
}

/**
 * Screenshot della formazione mandata dal mister su WhatsApp: si legge, si
 * controlla l'abbinamento riga per riga e si compila la formazione (titolari
 * nel modulo, numeri, capitano e vice). Da lì il messaggio per la distinta è pronto.
 */
function FromChat({ players, pool, callup, byId, slotList, onApply, onClose }) {
  const [file, setFile] = useState(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  const [rows, setRows] = useState(null);
  const [doubts, setDoubts] = useState([]);

  const pick = (f) => { if (f?.type?.startsWith('image/')) { setFile(f); setRows(null); setError(''); } };
  useEffect(() => {
    const onPaste = (e) => {
      const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith('image/'));
      if (f) { e.preventDefault(); pick(f); }
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, []);
  const preview = useMemo(() => (file ? URL.createObjectURL(file) : ''), [file]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const read = async () => {
    setReading(true); setError('');
    try {
      const data = await readFormazioneShot(file, players);
      if (!data?.leggibile || !data.righe?.length) setError('Nello screenshot non trovo una formazione: serve la lista con numeri e cognomi.');
      else { setRows(rowsFromShot(data)); setDoubts((data.dubbi || []).filter(Boolean)); }
    } catch (e) { setError(e.message); }
    setReading(false);
  };

  const plan = useMemo(() => (rows ? planLineup(rows, { byId, slotList, callupIds: callup?.players || null }) : null), [rows, byId, slotList, callup]);
  const setRow = (key, patch) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  // Prima i convocati, poi il resto della rosa: il mister a volte cambia all'ultimo.
  const options = useMemo(() => {
    const called = new Set(pool.map((p) => p.id));
    return [...sortPlayers(pool), ...sortPlayers(players.filter((p) => !called.has(p.id)))];
  }, [pool, players]);

  return (
    <Sheet title="Formazione da WhatsApp" onClose={onClose}>
      {!rows && (
        <>
          <p style={{ fontSize: 'var(--fs-small)', marginTop: 0 }}>
            Fai lo screenshot della lista che ti ha mandato il mister (numero e cognome per riga, «cap» e «v cap» per le fasce) e caricalo qui.
          </p>
          <div className="btnrow" style={{ marginBottom: 10 }}>
            <label className="btn btn--secondary btn--sm" style={{ cursor: 'pointer' }}>
              🖼️ Scegli screenshot
              <input type="file" accept="image/*" hidden onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
            {navigator.clipboard?.read && (
              <Button size="sm" variant="secondary" onClick={async () => {
                try {
                  for (const it of await navigator.clipboard.read()) {
                    const type = it.types.find((t) => t.startsWith('image/'));
                    if (type) { pick(new File([await it.getType(type)], 'formazione', { type })); return; }
                  }
                  setError('Negli appunti non c\'è un\'immagine.');
                } catch { /* permesso negato: si sceglie dalla galleria */ }
              }}>📋 Incolla immagine</Button>
            )}
          </div>
          {preview && <img src={preview} alt="Screenshot della formazione" style={{ maxHeight: 220, borderRadius: 8, border: '1px solid var(--line-soft)', display: 'block', marginBottom: 10 }} />}
          {error && <Alert level="error">{error}</Alert>}
          <div className="btnrow">
            <Button disabled={!file || reading} onClick={read}>{reading ? 'Leggo la formazione…' : 'Leggi la formazione'}</Button>
            <Button variant="ghost" onClick={onClose}>Annulla</Button>
          </div>
        </>
      )}

      {rows && plan && (
        <>
          <p style={{ fontSize: 'var(--fs-small)', marginTop: 0 }}>
            Controlla gli abbinamenti: a sinistra cosa ha scritto il mister, a destra il giocatore. Correggi dove serve.
          </p>
          {doubts.length > 0 && <Alert level="info"><b>Da controllare:</b> {doubts.join(' · ')}</Alert>}
          <div className="plist">
            {rows.map((r) => (
              <div key={r.key} className="prow" style={{ flexWrap: 'wrap', gap: 6 }}>
                <span className="prow__num">{r.number ?? '–'}</span>
                <span style={{ flex: '1 1 90px', fontSize: 'var(--fs-small)', color: 'var(--muted)' }}>
                  «{r.text}»{r.captain ? ' · C' : ''}{r.vice ? ' · VC' : ''}
                </span>
                <Select value={r.playerId} onChange={(e) => setRow(r.key, { playerId: e.target.value })}
                  style={{ flex: '2 1 160px', borderColor: r.playerId ? undefined : 'var(--orange, #b45309)' }}>
                  <option value="">— scegli —</option>
                  {options.map((p) => <option key={p.id} value={p.id}>{p.fullName}{p.position ? ` (${p.position})` : ''}</option>)}
                </Select>
                <Badge tone={r.starter ? 'green' : 'grey'}>{r.starter ? 'titolare' : 'panchina'}</Badge>
              </div>
            ))}
          </div>

          <div style={{ fontSize: 'var(--fs-small)', margin: '10px 0' }}>
            {plan.starters} titolari · {plan.bench} in panchina
            {plan.captain && ` · C ${byId[plan.captain]?.fullName}`}{plan.vice && ` · VC ${byId[plan.vice]?.fullName}`}
          </div>
          {plan.tooManyStarters && <Alert level="warn">Più di {slotList.length} titolari: entrano in campo solo i primi {slotList.length}.</Alert>}
          {plan.unmatched.length > 0 && <Alert level="warn">Senza giocatore: {plan.unmatched.map((r) => `«${r.text}»`).join(', ')}. Sceglilo dall'elenco o resterà fuori.</Alert>}
          {plan.repeated.length > 0 && <Alert level="warn">Lo stesso giocatore è su più righe: {plan.repeated.join(', ')}. Correggi l'abbinamento.</Alert>}
          {plan.notCalled.length > 0 && (
            <Alert level="warn">
              Non nella convocazione: {plan.notCalled.map((p) => p.fullName).join(', ')}. I titolari vanno comunque in campo; chi è in panchina compare nella distinta solo dopo averlo aggiunto alla convocazione.
            </Alert>
          )}
          {plan.notListed.length > 0 && (
            <Alert level="info">Convocati ma non nella lista del mister: {plan.notListed.map((p) => p.fullName).join(', ')}. Restano in panchina con un numero libero.</Alert>
          )}

          <div className="btnrow">
            <Button disabled={!plan.starters} onClick={() => onApply(plan)}>Compila formazione</Button>
            <Button variant="ghost" onClick={() => setRows(null)}>Altro screenshot</Button>
          </div>
        </>
      )}
    </Sheet>
  );
}

