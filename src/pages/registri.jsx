import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../components/Icon';
import { useNavigate } from 'react-router-dom';
import { deleteField } from 'firebase/firestore';
import { useAuth } from '../lib/auth';
import { useCollection, useDoc, useClub, createDocument, newId, updateDocument, setDocument, serverTimestamp, where, orderBy, limit } from '../lib/db';
import { Card, Button, Field, Input, Select, Sheet, Badge, Empty, Loading, useToast, Alert, Textarea, Kpi, ConfirmDialog } from '../components/ui';
import { sortPlayers, fmtDate, fmtShort, euro, positionLabel, capitalize, toDate } from '../lib/format';
import { inNome } from '../lib/nomi';
import { settled } from '../lib/salva';
import { can } from '../lib/permissions';
import { refreshStats } from '../lib/stats';
import { deleteOne } from '../lib/remove';
import { parseMoney } from '../lib/bulk';
import { audit } from '../lib/db';
import { errorText } from './Rosa';
import { cardsOf } from '../lib/discipline';
import { useStatsUpgrade } from '../lib/useStatsUpgrade';
import { useStaffDiscipline } from '../lib/staffDiscipline';
import { StaffDiscipline } from '../components/Discipline';
import StaffRefertiScan from '../components/StaffRefertiScan';
import { REFERTO_ROLES } from '../lib/referto';
import StatsShare from '../components/StatsShare';
import { Riga } from '../components/Foglio';
import Cammino from '../components/Cammino';

/* ============================== STATISTICHE ============================== */
/** Le classifiche a un tocco; tutte le colonne insieme stanno in «Tabella». */
const VISTE = [['goals', 'Gol'], ['appearances', 'Presenze'], ['minutes', 'Minuti'], ['att', 'Allen.']];
const PRIMI = 8;

/** Chi è davanti in una voce, con la barra per confrontare. Chi è a zero non compare. */
function Primi({ rows, chiave }) {
  const [tutti, setTutti] = useState(false);
  const list = rows.filter((r) => r[chiave] > 0);
  if (!list.length) return <Card><Empty title="Ancora nessun numero">Arrivano dalle schede gara chiuse e dalle presenze salvate.</Empty></Card>;
  const max = Math.max(...list.map((r) => r[chiave]));
  return (
    <div className="card primi">
      <ol>
        {(tutti ? list : list.slice(0, PRIMI)).map((r) => (
          <li key={r.id}>
            <span>{inNome(r.fullName)}</span>
            <b>{r[chiave]}{chiave === 'att' && <small> ({r.attPct}%)</small>}</b>
            <i><i style={{ width: `${(r[chiave] / max) * 100}%` }} /></i>
          </li>
        ))}
      </ol>
      {list.length > PRIMI && <Button size="sm" variant="ghost" onClick={() => setTutti((v) => !v)}>{tutti ? 'Mostra solo i primi' : `Vedi tutti e ${list.length}`}</Button>}
    </div>
  );
}

export function Statistiche() {
  const { user } = useAuth();
  const { club } = useClub();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const canRecalc = can(user?.role, 'matchstats.write');
  const { data: players, loading } = useCollection('players', useMemo(() => [where('active', '==', true)], []));
  useStatsUpgrade(players, user?.role, club.season);
  // Staff: cartellini dalle schede gara, squalifiche dai comunicati (solo per chi vede la rosa).
  const seesStaff = can(user?.role, 'players.read');
  const staffPeople = useStaffDiscipline({ club, enabled: seesStaff });
  const [scanOpen, setScanOpen] = useState(false);
  // La tabella da mandare al gruppo: chi comunica con la squadra.
  const canShare = can(user?.role, 'callup.share');
  const [sharing, setSharing] = useState(false);

  const recalc = async () => {
    setBusy(true);
    try {
      const r = await refreshStats(players, club.season);
      toast(`Aggiornate: ${r.players} giocatori su ${r.matches} gare chiuse`);
    } catch (e) { toast('Ricalcolo non riuscito', 'error'); }
    setBusy(false);
  };

  // Colonne ordinabili: si tocca l'intestazione, si ritocca per invertire.
  const COLS = [
    { key: 'fullName', label: 'Giocatore', text: true },
    { key: 'appearances', label: 'Pres.' },
    { key: 'minutes', label: 'Min.' },
    { key: 'goals', label: 'Gol' },
    { key: 'ammTot', label: 'Amm. camp.·coppa' },
    { key: 'espTot', label: 'Esp. camp.·coppa' },
    { key: 'att', label: 'Allen.' }
  ];
  const [sortBy, setSortBy] = useState('goals');
  const [desc, setDesc] = useState(true);
  const [tabella, setTabella] = useState(false);

  const sortOn = (key) => {
    if (key === sortBy) { setDesc((d) => !d); return; }
    setSortBy(key);
    setDesc(key !== 'fullName'); // i nomi partono dalla A, i numeri dal più alto
  };

  // Everything here comes from the aggregated figures on each player: the page
  // costs one read per player even when the whole squad opens it.
  const rows = useMemo(() => players.map((p) => {
    const s = p.stats || {};
    const cd = cardsOf(s);
    return {
      ...p, ...s, cd,
      // Campionato e coppa non fanno cumulo: due numeri, ordinati sulla somma.
      ammTot: cd.campionato.y + cd.coppa.y,
      espTot: cd.campionato.r + cd.coppa.r,
      att: s.trainingsAttended || 0,
      attPct: s.totalTrainings ? Math.round(((s.trainingsAttended || 0) / s.totalTrainings) * 100) : 0
    };
  }).sort((a, b) => {
    const col = COLS.find((c) => c.key === sortBy);
    const av = a[sortBy], bv = b[sortBy];
    const cmp = col?.text
      ? String(av || '').localeCompare(String(bv || ''), 'it')
      : (av || 0) - (bv || 0);
    return desc ? -cmp : cmp;
  }), [players, sortBy, desc]);

  if (loading) return <Loading />;

  const totals = rows.reduce((s, r) => ({
    goals: s.goals + (r.goals || 0), minutes: s.minutes + (r.minutes || 0),
    yellow: s.yellow + r.cd.campionato.y, red: s.red + r.cd.campionato.r,
    yellowCup: s.yellowCup + r.cd.coppa.y, redCup: s.redCup + r.cd.coppa.r
  }), { goals: 0, minutes: 0, yellow: 0, red: 0, yellowCup: 0, redCup: 0 });
  // Il più alto: la prima riga può essere un giocatore appena aggiunto, ancora senza numeri.
  const matches = Math.max(0, ...rows.map((r) => r.officialMatches ?? r.matchesPlayedTotal ?? 0));

  return (
    <>
      <div className="mese__testa">
        <h1>Statistiche</h1>
        {canShare && rows.length > 0 && <button type="button" className="tondo" aria-label="Manda alla squadra" onClick={() => setSharing(true)}><Icon name="send" size={22} /></button>}
      </div>

      <Cammino club={club} />

      <h2 className="sez">I giocatori</h2>
      <div className="subtabs" role="group" aria-label="Cosa confrontare">
        {VISTE.map(([k, l]) => (
          <button key={k} type="button" aria-pressed={!tabella && sortBy === k} className={`subtab ${!tabella && sortBy === k ? 'subtab--on' : ''}`} onClick={() => { setTabella(false); setSortBy(k); setDesc(true); }}>{l}</button>
        ))}
        <button type="button" aria-pressed={tabella} className={`subtab ${tabella ? 'subtab--on' : ''}`} onClick={() => setTabella(true)}>Tabella</button>
      </div>

      {!tabella && <Primi rows={rows} chiave={sortBy} />}
      {tabella && (
        <>
          <div className="grid grid--kpi" style={{ marginBottom: 12 }}>
            <Kpi value={totals.goals} label="Gol dei giocatori in rosa" accent />
            <Kpi value={totals.minutes} label="Minuti giocati" />
            <Kpi value={`${totals.yellow} · ${totals.yellowCup}`} label="Ammonizioni camp. · coppa" />
            <Kpi value={`${totals.red} · ${totals.redCup}`} label="Espulsioni camp. · coppa" />
          </div>
      <Card>
        <div className="tablewrap">
          <table className="data">
            <thead>
              <tr>
                {COLS.map((c) => (
                  <th key={c.key} onClick={() => sortOn(c.key)}
                    style={{ cursor: 'pointer', color: sortBy === c.key ? 'var(--red-text)' : undefined, userSelect: 'none' }}>
                    {c.label}{sortBy === c.key ? (desc ? ' ↓' : ' ↑') : ''}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{inNome(r.fullName)}</td>
                  <td>{r.appearances || 0}{r.friendly?.appearances ? <small style={{ color: 'var(--muted)' }}> +{r.friendly.appearances}</small> : null}</td>
                  <td>{r.minutes || 0}</td>
                  <td>{r.goals || 0}{r.friendly?.goals ? <small style={{ color: 'var(--muted)' }}> +{r.friendly.goals}</small> : null}</td>
                  <td>{r.cd.campionato.y} · {r.cd.coppa.y}</td>
                  <td>{r.cd.campionato.r} · {r.cd.coppa.r}</td>
                  <td>{r.att} <small>({r.attPct}%)</small></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
        </>
      )}
      <details style={{ margin: '4px 6px 0' }}>
        <summary>{matches} gare ufficiali chiuse, {Math.max(0, ...rows.map((r) => r.totalTrainings || 0))} sedute. Come si contano</summary>
      <p><small>Nella tabella tocca un'intestazione per ordinare, toccala di nuovo per invertire. Presenze, minuti, gol e cartellini vengono dalla scheda gara di ogni partita ufficiale chiusa (campionato e coppa); le amichevoli sono a parte, in grigio («+1»). Chi entra dalla panchina ha sempre la presenza, anche nel recupero. Gli allenamenti contano solo le sedute già svolte, e ogni assenza pesa allo stesso modo (anche giustificata o per infortunio). Il ricalcolo riparte sempre da zero: puoi lanciarlo quante volte vuoi.</small></p>

        {canRecalc && <Button icon="refresh" size="sm" variant="secondary" onClick={recalc} disabled={busy}>Ricalcola</Button>}
      </details>

      {seesStaff && (
        <Card title="Staff · ammonizioni e squalifiche"
          action={REFERTO_ROLES.includes(user?.role) && <Button icon="doc" size="sm" variant="secondary" onClick={() => setScanOpen(true)}>Dai referti</Button>}>
          <StaffDiscipline people={staffPeople} />
          <p style={{ marginTop: 12 }}><small>Le ammonizioni dello staff si segnano nella scheda gara («Staff») o arrivano dal referto: in campionato il comunicato le pubblica solo dalla diffida in poi. Squalifiche e inibizioni arrivano dai comunicati CRL, controllati più volte al giorno. Soglie come per i giocatori, campionato e coppa separati; una squalifica a gare si sconta giocando le gare di quella competizione, una «fino al» vale per ogni gara.</small></p>
        </Card>
      )}
      {scanOpen && <StaffRefertiScan club={club} user={user} toast={toast} onClose={() => setScanOpen(false)} />}
      {sharing && <StatsShare rows={rows} totals={totals} matches={matches} sortKey={sortBy} club={club} onClose={() => setSharing(false)} />}
    </>
  );
}

/* ============================== DOCUMENTI ============================== */
export function Documenti() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const { data: docs, loading } = useCollection('documents');
  const { data: players } = useCollection('players');
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState(null);
  const canDelete = can(user?.role, 'documents.delete');

  // Scaduto da ieri in poi: il giorno della scadenza il documento vale ancora.
  const today0 = new Date(); today0.setHours(0, 0, 0, 0);
  const stateOf = (d) => {
    const exp = d.expiresAt?.toDate?.();
    return !exp ? 'valido' : exp < today0 ? 'scaduto' : exp < new Date(Date.now() + 30 * 86400000) ? 'in_scadenza' : 'valido';
  };
  const expired = docs.filter((d) => stateOf(d) === 'scaduto');
  const expiringSoon = docs.filter((d) => stateOf(d) === 'in_scadenza');
  const STATE = { scaduto: ['Scaduto', 'red'], in_scadenza: ['In scadenza', 'orange'], valido: ['Valido', 'green'] };

  const add = async (form, id) => {
    const saving = createDocument('documents', id, {
      ...form,
      expiresAt: form.expiresAt ? new Date(form.expiresAt) : null,
      createdBy: user.uid, createdAt: serverTimestamp()
    });
    toast(await settled(saving) || 'Documento registrato');
    setAdding(false);
  };

  if (loading) return <Loading />;

  return (
    <>
      <div className="pagehead">
        <div><h1>Documenti</h1><p>{docs.length} registrati · {expired.length} scaduti · {expiringSoon.length} in scadenza</p></div>
        <div className="btnrow">
          <Button icon="up" size="sm" variant="secondary" onClick={() => navigate('/importa?tipo=documenti')}>Importa</Button>
          <Button icon="plus" size="sm" onClick={() => setAdding(true)}>Documento</Button>
        </div>
      </div>

      {expired.length > 0 && (
        <Alert level="error">{expired.length === 1 ? '1 documento è scaduto' : `${expired.length} documenti sono scaduti`}: senza certificato medico valido il giocatore non può scendere in campo.</Alert>
      )}
      {expiringSoon.length > 0 && (
        <Alert level="warn">{expiringSoon.length === 1 ? '1 documento scade' : `${expiringSoon.length} documenti scadono`} entro 30 giorni.</Alert>
      )}

      {docs.length === 0 ? (
        <Card><Empty title="Nessun documento">Registra certificati medici, tesseramenti e nulla osta.</Empty></Card>
      ) : (
        <div className="plist">
          {docs.map((d) => {
            const p = players.find((x) => x.id === d.playerId);
            const [stateLabel, stateTone] = STATE[stateOf(d)];
            return (
              <div key={d.id} className="prow">
                <span className="prow__body">
                  <span className="prow__name">{d.title}</span>
                  <span className="prow__meta"><span>{p?.fullName || 'Società'}</span>{d.expiresAt && <span>{stateLabel === 'Scaduto' ? 'Scaduto il' : 'Scade'} {fmtDate(d.expiresAt)}</span>}</span>
                </span>
                <Badge tone={stateTone}>{stateLabel}</Badge>
                {canDelete && <button className="iconbtn" aria-label="Elimina documento" onClick={() => setRemoving(d)}><Icon name="trash" size={20} /></button>}
              </div>
            );
          })}
        </div>
      )}

      {adding && <DocForm players={players} onSave={add} onClose={() => setAdding(false)} />}

      {removing && (
        <ConfirmDialog title="Eliminare il documento?" destructive confirmLabel="Elimina"
          message={`${removing.title} — verrà rimosso dall'elenco delle scadenze.`}
          onConfirm={async () => {
            try { await deleteOne('documents', removing.id); await audit(user, 'document.delete', removing.id, {}); toast('Documento eliminato'); }
            catch (e) { toast(errorText(e), 'error'); }
          }}
          onClose={() => setRemoving(null)} />
      )}
    </>
  );
}

/** Un salvataggio alla volta, con lo stesso codice finché la finestra è aperta: il doppio tocco non raddoppia. */
function useSaveOnce(path, onSave) {
  const [id] = useState(() => newId(path));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const run = async (form) => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try { await onSave(form, id); } catch (e) { setError(errorText(e)); }
    lock.current = false; setBusy(false);
  };
  return { run, busy, error };
}

function DocForm({ players, onSave, onClose }) {
  const { run, busy, error } = useSaveOnce('documents', onSave);
  const [form, setForm] = useState({ title: 'Certificato medico', playerId: '', expiresAt: '', notes: '' });
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  return (
    <Sheet title="Nuovo documento" onClose={onClose}>
      {error && <Alert level="error">{error}</Alert>}
      <Field label="Tipo"><Select value={form.title} onChange={set('title')}
        options={['Certificato medico', 'Tesseramento', 'Nulla osta', 'Documento identità', 'Altro']} /></Field>
      <Field label="Giocatore">
        <Select value={form.playerId} onChange={set('playerId')}>
          <option value="">Società</option>
          {sortPlayers(players).map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}
        </Select>
      </Field>
      <Field label="Scadenza"><Input type="date" value={form.expiresAt} onChange={set('expiresAt')} /></Field>
      <Field label="Note"><Textarea rows={2} value={form.notes} onChange={set('notes')} /></Field>
      <div className="btnrow"><Button disabled={busy} onClick={() => run(form)}>{busy ? 'Salvo…' : 'Salva'}</Button><Button variant="ghost" onClick={onClose}>Annulla</Button></div>
    </Sheet>
  );
}

/* ============================== QUOTE E MULTE ============================== */
export function QuoteMulte() {
  const { user } = useAuth();
  const { club, loading: loadingClub } = useClub();
  const navigate = useNavigate();
  const toast = useToast();
  const canManage = can(user?.role, 'finance.write');
  const { data: payments, loading } = useCollection('payments');
  const { data: fines, loading: loadingFines } = useCollection('fines');
  const { data: players, loading: loadingPlayers } = useCollection('players');
  const { data: cassa, loading: loadingCassa } = useDoc('config', 'cassa', canManage);
  const [adding, setAdding] = useState(null);
  const [removing, setRemoving] = useState(null);

  // Chi arriva qui ha «finance.read»: il direttore sportivo vede tutti i movimenti
  // senza poterli modificare. Prima gli si mostravano solo i «suoi», cioè nessuno,
  // mentre la Home gli diceva quante quote e multe erano da incassare.
  const visiblePayments = payments;
  const visibleFines = fines;

  // Aggregato per la pagina Cassa, visibile alla squadra: importi per persona, niente causali.
  useEffect(() => {
    // Tutto caricato, multe comprese: con l'elenco ancora vuoto la Cassa della
    // squadra mostrava per un attimo zero euro raccolti.
    if (!canManage || loading || loadingFines || loadingPlayers || loadingCassa || loadingClub || !players.length) return;
    const byPlayer = {};
    fines.forEach((f) => {
      const p = players.find((x) => x.id === f.playerId);
      if (!p) return;
      byPlayer[p.id] ||= { name: p.fullName, amount: 0 };
      if (f.status === 'saldato') byPlayer[p.id].amount += f.amount || 0;
    });
    const summary = {
      collected: fines.filter((f) => f.status === 'saldato').reduce((s, f) => s + (f.amount || 0), 0),
      open: fines.filter((f) => f.status !== 'saldato').reduce((s, f) => s + (f.amount || 0), 0),
      count: fines.length,
      // Classifica disattivata in Impostazioni: i nomi non si pubblicano, non basta nasconderli.
      contributors: club.cassaClassifica === false ? [] : Object.values(byPlayer).filter((c) => c.amount > 0)
    };
    // Si riscrive solo se cambia: ogni scrittura arriva a tutti i telefoni aperti sulla Cassa.
    // (Firestore restituisce i campi in un altro ordine: si confrontano i valori.)
    const people = (list = []) => list.map((c) => `${c.name}:${c.amount}`).join('|');
    const same = cassa && ['collected', 'open', 'count'].every((k) => cassa[k] === summary[k])
      && people(cassa.contributors) === people(summary.contributors);
    if (!same) setDocument('config', 'cassa', { ...summary, updatedAt: serverTimestamp() }).catch(() => {});
  }, [canManage, loading, loadingFines, loadingPlayers, loadingCassa, loadingClub, club.cassaClassifica, cassa, fines, players]);

  const add = async (kind, form, id) => {
    const saving = createDocument(kind, id, {
      ...form, amount: parseMoney(form.amount), status: 'aperto',
      dueDate: form.dueDate ? new Date(form.dueDate) : null,
      createdBy: user.uid, createdAt: serverTimestamp()
    });
    toast(await settled(saving) || (kind === 'payments' ? 'Quota registrata' : 'Multa registrata'));
    setAdding(null);
  };

  const nameOf = (row) => inNome(players.find((x) => x.id === row.playerId)?.fullName || 'Giocatore non più in rosa');
  const [settling, setSettling] = useState('');
  const settle = async (kind, row) => {
    setSettling(row.id);
    try {
      const msg = await settled(updateDocument(kind, row.id, { status: 'saldato', settledAt: serverTimestamp(), settledBy: user.uid }));
      toast(msg || `Saldata: ${nameOf(row)}, ${euro(row.amount)}`, 'ok', { annulla: () => reopen(kind, row) });
    } catch (e) { toast(errorText(e), 'error'); }
    setSettling('');
  };
  // Un tocco sbagliato si annulla: la voce torna esattamente com'era.
  const reopen = async (kind, row) => {
    try {
      toast(await settled(updateDocument(kind, row.id, { status: row.status || 'aperto', settledAt: deleteField(), settledBy: deleteField() })) || 'Tornata fra quelle da incassare');
    } catch (e) { toast(errorText(e), 'error'); }
  };

  const [detail, setDetail] = useState(null);
  const [openPaid, setOpenPaid] = useState(false);

  if (loading || loadingPlayers) return <Loading />;

  const today0 = new Date(); today0.setHours(0, 0, 0, 0);
  const byName = (a, b) => nameOf(a.row).localeCompare(nameOf(b.row), 'it');
  const split = (kind, list) => list.map((row) => ({ kind, row })).sort(byName);
  const isPaid = (x) => x.row.status === 'saldato';
  const quote = split('payments', visiblePayments);
  const multe = split('fines', visibleFines);
  const todo = [['Quote da incassare', quote, 'Nessuna quota da incassare'], ['Multe da incassare', multe, 'Nessuna multa da incassare']];
  const paid = [...quote, ...multe].filter(isPaid).sort(byName);
  const total = (list) => euro(list.filter((x) => !isPaid(x)).reduce((s, x) => s + x.row.amount, 0));

  const voce = ({ row, kind }) => {
    const done = row.status === 'saldato';
    const due = toDate(row.dueDate);
    const late = due && due < today0;
    const Body = canManage ? 'button' : 'span';
    return (
      <div key={row.id} className="prow" style={{ cursor: 'default' }}>
        <Body className="prow__body prow__apri" {...(canManage ? { type: 'button', onClick: () => setDetail({ row, kind }) } : {})}>
          <span className="prow__name">{nameOf(row)}</span>
          <span className="prow__meta">
            <b>{euro(row.amount)}</b><span>{row.reason || row.category}</span>
            {done ? row.settledAt && <span>Saldata il {fmtDate(row.settledAt)}</span>
              : due && <span className={late ? 'tardi' : undefined}>{late ? 'Scaduta il' : 'Entro'} {fmtDate(due)}</span>}
          </span>
        </Body>
        {canManage && !done && <Button size="sm" variant="secondary" disabled={settling === row.id} aria-label={`Saldato: ${nameOf(row)}, ${euro(row.amount)}`} onClick={() => settle(kind, row)}>Saldato</Button>}
      </div>
    );
  };

  return (
    <>
      <div className="pagehead">
        <div><h1>Quote e multe</h1></div>
        {canManage && (
          <div className="btnrow">
            <Button icon="plus" size="sm" onClick={() => setAdding('payments')}>Quota</Button>
            <Button icon="plus" size="sm" variant="secondary" onClick={() => setAdding('fines')}>Multa</Button>
          </div>
        )}
      </div>

      <div className="grid grid--kpi">
        <Kpi value={total(quote)} label="Quote da incassare" accent />
        <Kpi value={total(multe)} label="Multe da incassare" />
      </div>

      {todo.map(([title, list, none]) => {
        const open = list.filter((x) => !isPaid(x));
        return (
          <Fragment key={title}>
            <h2 className="sez">{title}{open.length ? ` · ${open.length}` : ''}</h2>
            <div className="lista">{open.length ? open.map(voce) : <Riga icon="check" title={none} />}</div>
          </Fragment>
        );
      })}

      {paid.length > 0 && (
        <>
          <button className="grouphead grouphead--toggle" style={{ marginTop: 24 }} aria-expanded={openPaid} onClick={() => setOpenPaid((v) => !v)}>
            <Icon name={openPaid ? 'giu' : 'dx'} size={20} /><span>Già saldate</span> <small>{paid.length}</small>
          </button>
          {openPaid && <div className="lista">{paid.map(voce)}</div>}
        </>
      )}

      {canManage && (
        <div className="btnrow" style={{ marginTop: 24 }}>
          <Button icon="up" size="sm" variant="ghost" onClick={() => navigate('/importa?tipo=quote')}>Importa quote</Button>
          <Button icon="up" size="sm" variant="ghost" onClick={() => navigate('/importa?tipo=multe')}>Importa multe</Button>
        </div>
      )}

      {/* L'eliminazione sta dentro la voce: nell'elenco si toccava per sbaglio. */}
      {detail && (
        <Sheet title={detail.kind === 'fines' ? 'Multa' : 'Quota'} onClose={() => setDetail(null)}>
          <div className="lista" style={{ marginBottom: 16 }}>
            <Riga icon="user" title={nameOf(detail.row)} />
            <Riga icon="wallet" title={euro(detail.row.amount)} sub={detail.row.reason || detail.row.category} />
            {detail.row.dueDate && <Riga icon="cal" title={`Scadenza ${fmtDate(detail.row.dueDate)}`} />}
            <Riga icon={detail.row.status === 'saldato' ? 'check' : 'clock'} title={detail.row.status === 'saldato' ? `Saldata${detail.row.settledAt ? ` il ${fmtDate(detail.row.settledAt)}` : ''}` : 'Da incassare'} />
          </div>
          <Button variant="danger" icon="trash" onClick={() => { setRemoving({ ...detail, name: nameOf(detail.row) }); setDetail(null); }}>Elimina</Button>
        </Sheet>
      )}

      {adding && <MoneyForm kind={adding} players={players} onSave={(f, id) => add(adding, f, id)} onClose={() => setAdding(null)} />}

      {removing && (
        <ConfirmDialog title={removing.kind === 'fines' ? 'Eliminare la multa?' : 'Eliminare la quota?'} destructive confirmLabel="Elimina"
          message={`${removing.name || 'Giocatore'} — ${removing.row.reason} (${euro(removing.row.amount)}). Se invece è stata pagata, usa "Saldato" per conservarne traccia.`}
          onConfirm={async () => {
            try { await deleteOne(removing.kind, removing.row.id); await audit(user, `${removing.kind}.delete`, removing.row.id, {}); toast('Voce eliminata'); }
            catch (e) { toast(errorText(e), 'error'); }
          }}
          onClose={() => setRemoving(null)} />
      )}
    </>
  );
}

function MoneyForm({ kind, players, onSave, onClose }) {
  const isFine = kind === 'fines';
  const { run, busy, error } = useSaveOnce(kind, onSave);
  const [form, setForm] = useState({
    playerId: '', amount: isFine ? '10' : '150',
    reason: isFine ? 'Ritardo al ritrovo' : 'Quota associativa stagionale', dueDate: ''
  });
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const validAmount = parseMoney(form.amount) > 0 && form.amount !== '';
  return (
    <Sheet title={isFine ? 'Nuova multa' : 'Nuova quota'} onClose={onClose}>
      {error && <Alert level="error">{error}</Alert>}
      <Field label="Giocatore">
        <Select value={form.playerId} onChange={set('playerId')}>
          <option value="">Seleziona…</option>
          {sortPlayers(players).map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}
        </Select>
      </Field>
      <Field label="Motivo">
        <Select value={form.reason} onChange={set('reason')}
          options={isFine
            ? ['Ritardo al ritrovo', 'Assenza ingiustificata', 'Espulsione per proteste', 'Materiale dimenticato', 'Altro']
            : ['Quota associativa stagionale', 'Kit gara', 'Trasferta', 'Altro']} />
      </Field>
      <div className="row2">
        <Field label="Importo (€)" error={validAmount ? undefined : 'Serve un importo maggiore di zero.'}><Input inputMode="decimal" value={form.amount} onChange={set('amount')} /></Field>
        <Field label="Scadenza"><Input type="date" value={form.dueDate} onChange={set('dueDate')} /></Field>
      </div>
      <div className="btnrow">
        <Button disabled={!form.playerId || !validAmount || busy} onClick={() => run(form)}>{busy ? 'Salvo…' : 'Registra'}</Button>
        <Button variant="ghost" onClick={onClose}>Annulla</Button>
      </div>
    </Sheet>
  );
}
