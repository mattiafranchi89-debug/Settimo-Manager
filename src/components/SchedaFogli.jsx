import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Alert, Button, Field, Input, Select, Sheet } from './ui';
import Icon, { Cartellino } from './Icon';
import { Griglia, Nome } from './Foglio';
import { movimenti, nuovoEvento, nuovoId } from '../lib/schedaGara';
import { GOAL_CAUSES, CAUSE_GROUPS } from '../lib/goalCauses';
import { STAFF_ROLES, staffOptions } from '../lib/staffDiscipline';
import { thresholds } from '../lib/insights';
import { thresholdsText } from '../lib/discipline';

/*
 * I fogli della scheda gara: si toccano i nomi, niente menu a tendina. Ogni
 * tocco scrive subito l'evento (la scheda si salva da sola), «Fatto» chiude.
 * `rosa`: { titolari, panchina, nomi, numeri } della gara.
 */

/** Dopo due cifre si passa da soli al prossimo minuto vuoto dello stesso elenco. */
const avanti = (el) => {
  const all = [...(el.closest('[data-minuti]')?.querySelectorAll('.minuto input') || [])];
  const next = all.slice(all.indexOf(el) + 1).find((x) => !x.value);
  if (next) next.focus(); else el.blur();
};

/** Il minuto di un evento. `onPieno`: due cifre scritte (10, 11 e 12 possono diventare 100 e oltre). */
export function Minuto({ value, onChange, label, onPieno }) {
  return (
    <label className="minuto">
      <input className="input" inputMode="numeric" maxLength={3} placeholder="min" aria-label={label} value={value ?? ''}
        onChange={(e) => {
          const v = e.target.value.replace(/\D/g, '');
          onChange(v === '' ? null : Math.min(120, Number(v)));
          if (v.length === 3 || (v.length === 2 && Number(v) > 12)) { if (onPieno) onPieno(); else avanti(e.target); }
        }} />
    </label>
  );
}

/** In ordine di maglia: è l'ordine del referto e della distinta. */
const perMaglia = (ids, numeri) => [...new Set(ids)].sort((a, b) => (Number(numeri?.[a]) || 99) - (Number(numeri?.[b]) || 99));

function Nomi({ ids, rosa, label, scelto, nota, stato, onPick }) {
  return (
    <Griglia label={label}>
      {perMaglia(ids, rosa.numeri).map((id) => {
        const on = scelto?.(id);
        return (
          <Nome key={id} stato={stato?.(id) || (on ? 'in' : '')} nota={nota?.(id) || ''} segno={on ? 'check' : null} {...(scelto ? { 'aria-pressed': !!on } : {})} onClick={() => onPick(id)}>
            <span className="nome__riga">{rosa.numeri?.[id] && <i className="nome__num">{rosa.numeri[id]}</i>}<span>{rosa.nomi[id] || '—'}</span></span>
          </Nome>
        );
      })}
    </Griglia>
  );
}

/** Chi ha giocato almeno un minuto. Senza formazione non si sa chi era titolare: si sceglie fra tutti. */
const haGiocato = (rosa, events) => (rosa.titolari.length ? [...rosa.titolari, ...movimenti(events).entrati] : rosa.panchina);
/** Chi è in campo adesso, quindi può uscire: né già sostituito né espulso. */
const inCampo = (rosa, events) => {
  const { usciti, entrati, espulsi } = movimenti(events);
  return [...(rosa.titolari.length ? rosa.titolari : rosa.panchina), ...entrati].filter((id) => !usciti.has(id) && !espulsi.has(id));
};
/** Chi è ancora in panchina e può entrare. */
const daEntrare = (rosa, events) => {
  const { usciti, entrati, espulsi } = movimenti(events);
  return rosa.panchina.filter((id) => !entrati.has(id) && !usciti.has(id) && !espulsi.has(id));
};

const Fatto = ({ onClose }) => <Button block onClick={onClose}>Fatto</Button>;

/** Chi esce, chi entra, a che minuto: sempre nello stesso punto dello schermo. */
export function CambiSheet({ events, setEvents, rosa, onRemove, onMinute, onClose }) {
  const [esce, setEsce] = useState(null);
  const [ultimo, setUltimo] = useState(null);
  const ora = useRef(null);
  const { cambi } = movimenti(events);
  const fatto = cambi.find((e) => e.id === ultimo);

  const entra = (id) => {
    const e = nuovoEvento('sostituzione', { playerId: esce, playerInId: id });
    // Subito, dentro lo stesso tocco: altrimenti l'iPhone non apre il tastierino.
    flushSync(() => { setEvents((v) => [...v, e]); setEsce(null); setUltimo(e.id); });
    ora.current?.querySelector('input')?.focus();
  };

  return (
    <Sheet title="Cambi" onClose={onClose} footer={<Fatto onClose={onClose} />}>
      <div className="ora" ref={ora} aria-live="polite">
        {fatto ? (
          <><span><b>{rosa.nomi[fatto.playerId]}</b>, entra <b>{rosa.nomi[fatto.playerInId]}</b></span>
            <Minuto value={fatto.minute} label={`Minuto del cambio di ${rosa.nomi[fatto.playerId]}`} onChange={(m) => onMinute(fatto.id, m)} onPieno={() => setUltimo(null)} /></>
        ) : esce ? (
          <><span>Esce <b>{rosa.nomi[esce]}</b>, chi entra?</span><Button size="sm" variant="ghost" onClick={() => setEsce(null)}>Cambia</Button></>
        ) : <b>Chi esce?</b>}
      </div>
      {esce
        ? <Nomi ids={daEntrare(rosa, events).filter((id) => id !== esce)} rosa={rosa} label="Chi entra" onPick={entra} />
        : <Nomi ids={inCampo(rosa, events)} rosa={rosa} label="Chi esce" onPick={(id) => { setUltimo(null); setEsce(id); }} />}
      {cambi.length > 0 && (
        <>
          <h3 className="reparto">Cambi fatti <small>{cambi.length}</small></h3>
          <div className="lista" data-minuti>
            {cambi.map((e) => (
              <div key={e.id} className="prow" style={{ cursor: 'default' }}>
                <span className="prow__body">
                  <span className="prow__name">{rosa.nomi[e.playerId] || '—'}</span>
                  <span className="prow__meta"><span>entra {rosa.nomi[e.playerInId] || '—'}</span></span>
                </span>
                {e.id !== ultimo && <Minuto value={e.minute} label={`Minuto del cambio di ${rosa.nomi[e.playerId]}`} onChange={(m) => onMinute(e.id, m)} />}
                <button type="button" className="iconbtn" aria-label={`Togli il cambio di ${rosa.nomi[e.playerId]}`} onClick={() => onRemove(e.id)}><Icon name="x" size={20} /></button>
              </div>
            ))}
          </div>
        </>
      )}
    </Sheet>
  );
}

/** Gli ammoniti: un tocco ciascuno. Il minuto, se serve, si scrive in Cronologia. */
export function AmmonitiSheet({ events, setEvents, rosa, onRemove, toast, onClose }) {
  const { gialli } = movimenti(events);
  const played = haGiocato(rosa, events);
  const fuori = rosa.panchina.filter((id) => !played.includes(id));
  const tocca = (id) => {
    const suoi = events.filter((e) => e.type === 'gialla' && e.playerId === id);
    if (suoi.length > 1) return toast(`${rosa.nomi[id]} ha due ammonizioni: si correggono in Cronologia`, 'error');
    if (suoi.length) return onRemove(suoi[0].id);
    return setEvents((v) => [...v, nuovoEvento('gialla', { playerId: id })]);
  };
  const props = { rosa, onPick: tocca, scelto: (id) => gialli[id] > 0, nota: (id) => (gialli[id] > 1 ? 'due gialli, espulso' : '') };
  return (
    <Sheet title="Ammoniti" onClose={onClose} footer={<Fatto onClose={onClose} />}>
      <p style={{ marginTop: 0 }}>Tocca gli ammoniti. Il minuto è facoltativo: si scrive in Cronologia.</p>
      <Nomi ids={played} label="Hanno giocato" {...props} />
      {fuori.length > 0 && <><h3 className="reparto">Rimasti in panchina</h3><Nomi ids={fuori} label="In panchina" {...props} /></>}
    </Sheet>
  );
}

/** Un'espulsione: chi, come, a che minuto (da lì in poi non gioca più). */
export function EspulsoSheet({ events, setEvents, rosa, onClose }) {
  const [chi, setChi] = useState(null);
  const [doppia, setDoppia] = useState(false);
  const [minute, setMinute] = useState(null);
  const { gialli, espulsi } = movimenti(events);
  const played = haGiocato(rosa, events);
  const fuori = rosa.panchina.filter((id) => !played.includes(id));
  const salva = () => {
    // Doppia ammonizione: due gialli e il rosso, come arriva dal referto (il calcolo la conta una volta sola).
    const mancano = doppia ? Math.max(0, 2 - (gialli[chi] || 0)) : 0;
    setEvents((v) => [
      ...v,
      ...Array.from({ length: mancano }, (_, i) => nuovoEvento('gialla', { playerId: chi, minute: i === mancano - 1 ? minute : null })),
      nuovoEvento('rossa', { playerId: chi, minute })
    ]);
    onClose();
  };
  const props = { rosa, onPick: setChi, scelto: (id) => chi === id, nota: (id) => (espulsi.has(id) ? 'già espulso' : gialli[id] ? 'ammonito' : '') };
  return (
    <Sheet title="Espulso" onClose={onClose} footer={<Button block disabled={!chi || espulsi.has(chi)} onClick={salva}>Registra l'espulsione</Button>}>
      <Nomi ids={played} label="Hanno giocato" {...props} />
      {fuori.length > 0 && <><h3 className="reparto">Rimasti in panchina</h3><Nomi ids={fuori} label="In panchina" {...props} /></>}
      <div className="subtabs" role="group" aria-label="Come è stato espulso" style={{ margin: '16px 0' }}>
        {[[false, 'Rosso diretto'], [true, 'Doppia ammonizione']].map(([v, label]) => (
          <button key={label} type="button" className={`subtab ${doppia === v ? 'subtab--on' : ''}`} aria-pressed={doppia === v} onClick={() => setDoppia(v)}>{label}</button>
        ))}
      </div>
      <Field label="Minuto" hint="Serve per i minuti giocati: senza, conta come espulso a fine gara.">
        <Input inputMode="numeric" maxLength={3} value={minute ?? ''} onChange={(e) => { const v = e.target.value.replace(/\D/g, ''); setMinute(v === '' ? null : Math.min(120, Number(v))); }} />
      </Field>
    </Sheet>
  );
}

/** Un gol alla volta: chi ha segnato, con l'assist di chi. */
export function MarcatoriSheet({ events, setEvents, rosa, us, onRemove, onClose }) {
  const [gol, setGol] = useState(null); // il gol appena segnato, in attesa dell'assist
  const segnati = events.filter((e) => e.type === 'gol').length;
  const played = haGiocato(rosa, events);
  const fatto = events.find((e) => e.id === gol);
  const dopo = (n) => { setGol(null); if (us != null && n >= us) onClose(); };

  const segna = (playerId) => { const id = nuovoId(); setEvents((v) => [...v, { id, type: 'gol', minute: null, playerId }]); setGol(id); };
  const autogol = () => { setEvents((v) => [...v, { id: nuovoId(), type: 'gol', minute: null, og: true }]); dopo(segnati + 1); };
  const assist = (id) => {
    if (id) setEvents((v) => v.flatMap((e) => (e.id === gol ? [e, { id: nuovoId(), type: 'assist', minute: e.minute ?? null, playerId: id }] : [e])));
    dopo(segnati);
  };

  return (
    <Sheet title="Marcatori" onClose={onClose} footer={fatto ? <Button block variant="secondary" onClick={() => assist(null)}>Nessun assist</Button> : <Button block variant="secondary" onClick={autogol}>Autogol avversario</Button>}>
      <div className="ora" aria-live="polite">
        {fatto ? (
          <><span>Ha segnato <b>{rosa.nomi[fatto.playerId]}</b>, con l'assist di?</span><Button size="sm" variant="ghost" onClick={() => { onRemove(gol, { zitto: true }); setGol(null); }}>Cambia</Button></>
        ) : <span><b>Gol {segnati + 1}{us ? ` di ${us}` : ''}.</b> Chi ha segnato?</span>}
      </div>
      {fatto
        ? <Nomi ids={played.filter((id) => id !== fatto.playerId)} rosa={rosa} label="Assist" onPick={assist} />
        : <Nomi ids={played} rosa={rosa} label="Marcatore" onPick={segna} />}
    </Sheet>
  );
}

/** Menu delle cause di un gol, raggruppate (transizioni, palle inattive…). */
export function CauseSelect({ value, onChange, compact = false, mine = false }) {
  return (
    <Select value={value || ''} onChange={(e) => onChange(e.target.value || null)} aria-label={mine ? 'Come è nato il gol' : 'Causa del gol subito'} style={compact ? { marginTop: 6 } : undefined}>
      <option value="">{compact ? 'Come è nato…' : 'Non indicata'}</option>
      {CAUSE_GROUPS.map((g) => (
        <optgroup key={g.key} label={g.label}>
          {GOAL_CAUSES.filter((c) => c.group === g.key).map((c) => <option key={c.key} value={c.key}>{mine ? c.mine || c.label : c.label}</option>)}
        </optgroup>
      ))}
    </Select>
  );
}

/** I gol subiti: già contati dal risultato, qui si aggiunge come sono nati. */
export function SubitiSheet({ events, onPatch, onClose }) {
  const gol = events.filter((e) => e.type === 'gol_subito');
  return (
    <Sheet title="Gol subiti" onClose={onClose} footer={<Fatto onClose={onClose} />}>
      <p style={{ marginTop: 0 }}>Tutto facoltativo: serve all'analisi della stagione.</p>
      <div data-minuti>
        {gol.map((e, i) => (
          <div key={e.id} style={{ marginBottom: 16 }}>
            <div className="spread" style={{ marginBottom: 6 }}><b>Gol {i + 1}</b><Minuto value={e.minute} label={`Minuto del gol subito ${i + 1}`} onChange={(m) => onPatch(e.id, { minute: m })} /></div>
            <CauseSelect compact value={e.cause} onChange={(cause) => onPatch(e.id, { cause })} />
          </div>
        ))}
      </div>
    </Sheet>
  );
}

/**
 * Cartellino a un componente dello staff: conta per le sue diffide e
 * squalifiche, non per i giocatori. In campionato il comunicato pubblica le
 * ammonizioni dello staff solo dalla diffida: senza la scheda non si sanno.
 */
export function StaffSheet({ club, setEvents, onClose }) {
  const options = staffOptions(club);
  const rules = thresholds(club);
  const [who, setWho] = useState(options[0]?.k || 'altro');
  const [name, setName] = useState('');
  const [role, setRole] = useState('dirigente');
  const [card, setCard] = useState('gialla');
  const [minute, setMinute] = useState('');
  const known = options.find((o) => o.k === who);
  const person = known ? { name: known.name, role: known.role } : { name: name.trim(), role };
  const salva = () => {
    setEvents((v) => [...v, { type: 'staff', card, staffName: person.name, staffRole: person.role, minute: minute === '' ? null : Number(minute), id: nuovoId() }]);
    onClose();
  };

  return (
    <Sheet title="Cartellino allo staff" onClose={onClose} footer={<Button block disabled={!person.name} onClick={salva}>Registra il cartellino</Button>}>
      <Field label="Chi">
        <Select value={who} onChange={(e) => setWho(e.target.value)}>
          {options.map((o) => <option key={o.k} value={o.k}>{o.name} · {o.label}</option>)}
          <option value="altro">Un'altra persona…</option>
        </Select>
      </Field>
      {!known && (
        <div className="row2">
          <Field label="Nome e cognome"><Input value={name} onChange={(e) => setName(e.target.value)} autoFocus /></Field>
          <Field label="Ruolo">
            <Select value={role} onChange={(e) => setRole(e.target.value)}>
              {Object.entries(STAFF_ROLES).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </Select>
          </Field>
        </div>
      )}
      <div className="subtabs" role="group" aria-label="Cartellino" style={{ marginBottom: 16 }}>
        {[['gialla', 'Ammonizione'], ['rossa', 'Espulsione']].map(([k, label]) => (
          <button key={k} type="button" className={`subtab ${card === k ? 'subtab--on' : ''}`} aria-pressed={card === k} onClick={() => setCard(k)}><Cartellino tone={k === 'rossa' ? 'red' : 'yellow'} /> {label}</button>
        ))}
      </div>
      <Field label="Minuto" hint="Facoltativo.">
        <Input type="number" min="0" max="120" value={minute} onChange={(e) => setMinute(e.target.value)} />
      </Field>
      <p><small>Conta per diffide e squalifiche dello staff, con le soglie dei giocatori: squalifica in campionato {thresholdsText(rules.league)}, in coppa {thresholdsText(rules.cup)}; la diffida è all'ammonizione prima. Giornate e scadenze arrivano poi dal comunicato.</small></p>
    </Sheet>
  );
}

const TIPI = [['gol', 'Gol'], ['assist', 'Assist'], ['sostituzione', 'Cambio'], ['gialla', 'Ammonizione'], ['rossa', 'Espulsione'], ['gol_subito', 'Gol subito']];

/** Un evento qualsiasi, con il suo minuto: per i casi che i passaggi guidati non coprono. */
export function EventoSheet({ events, setEvents, rosa, onClose }) {
  const [type, setType] = useState('gol');
  const [playerId, setPlayerId] = useState('');
  const [playerInId, setPlayerInId] = useState('');
  const [minute, setMinute] = useState('');
  const [cause, setCause] = useState('');
  const played = haGiocato(rosa, events);
  const rossi = events.filter((e) => e.type === 'rossa').map((e) => e.playerId);
  const chi = type === 'sostituzione' ? inCampo(rosa, events)
    : type === 'gialla' ? [...played, ...rosa.panchina]
      : type === 'rossa' ? [...played, ...rosa.panchina].filter((id) => !rossi.includes(id)) : played;
  const label = (id) => `${rosa.numeri?.[id] ? `${rosa.numeri[id]} · ` : ''}${rosa.nomi[id] || '—'}`;
  const options = (ids) => perMaglia(ids, rosa.numeri).map((id) => <option key={id} value={id}>{label(id)}</option>);
  const solo = type === 'gol_subito';
  const ok = (solo || playerId) && (type !== 'sostituzione' || playerInId);
  const salva = () => {
    setEvents((v) => [...v, nuovoEvento(type, { minute: minute === '' ? null : Math.min(120, Number(minute)), playerId: solo ? null : playerId, playerInId: type === 'sostituzione' ? playerInId : null, ...(cause && (solo || type === 'gol') ? { cause } : {}) })]);
    onClose();
  };
  return (
    <Sheet title="Aggiungi un evento" onClose={onClose} footer={<Button block disabled={!ok} onClick={salva}>Aggiungi</Button>}>
      <Field label="Cosa"><Select value={type} onChange={(e) => { setType(e.target.value); setPlayerId(''); setPlayerInId(''); }} options={TIPI.map(([value, l]) => ({ value, label: l }))} /></Field>
      {!solo && (
        <Field label={type === 'sostituzione' ? 'Esce' : 'Chi'}>
          <Select value={playerId} onChange={(e) => { setPlayerId(e.target.value); if (e.target.value === playerInId) setPlayerInId(''); }}><option value="">Scegli…</option>{options(chi)}</Select>
        </Field>
      )}
      {type === 'sostituzione' && (
        <Field label="Entra">
          <Select value={playerInId} onChange={(e) => setPlayerInId(e.target.value)}><option value="">Scegli…</option>{options(daEntrare(rosa, events).filter((id) => id !== playerId))}</Select>
        </Field>
      )}
      <Field label="Minuto" hint={['sostituzione', 'rossa'].includes(type) ? 'Serve per i minuti giocati: senza, conta come fine gara.' : 'Facoltativo.'}><Input type="number" min="0" max="120" value={minute} onChange={(e) => setMinute(e.target.value)} /></Field>
      {(solo || type === 'gol') && <Field label="Come è nato"><Select value={cause} onChange={(e) => setCause(e.target.value)}><option value="">Non indicato</option>{CAUSE_GROUPS.map((g) => <optgroup key={g.key} label={g.label}>{GOAL_CAUSES.filter((c) => c.group === g.key).map((c) => <option key={c.key} value={c.key}>{solo ? c.label : c.mine || c.label}</option>)}</optgroup>)}</Select></Field>}
      {type === 'rossa' && <Alert level="info">Per una doppia ammonizione usa «Espulsi» in Completa: segna anche i due gialli.</Alert>}
    </Sheet>
  );
}
