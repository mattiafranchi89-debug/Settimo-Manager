import { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../lib/auth';
import { useCollection, addDocument, updateDocument, serverTimestamp, audit } from '../../lib/db';
import { Card, Button, Field, Input, Select, Badge, Sheet, Empty, Loading, useToast, Alert, ConfirmDialog } from '../components/ui';
import { readDocumentNumber, saveDocumentNumber, readCertificateExpiry, deletePlayer } from '../../lib/players';
import { readMedical, openInjury, closeInjury, publicInjury } from '../../lib/medical';
import { buildInsights } from '../../lib/insights';
import { useClub } from '../../lib/db';
import { POSITIONS, GROUPS, groupOf, positionLabel, age, fmtDate, sortPlayers, toInputValue, toDate } from '../../lib/format';
import DisciplineRows from '../components/Discipline';
import { suspendedIn, manualSuspensions, COMPS, activeSuspension } from '../../lib/discipline';
import { can } from '../lib/permissions';

const EMPTY = {
  fullName: '', position: 'CC', secondaryPosition: '', birthDate: '', numeroDocumento: '',
  active: true, registered: true
};

export default function Rosa() {
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const { data: players, loading } = useCollection('players');
  const { club } = useClub();
  const insights = useMemo(
    () => buildInsights({ players, club }),
    [players, club]
  );
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('tutti');
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState(null);
  const [detail, setDetail] = useState(null);
  const [removing, setRemoving] = useState(null);
  // undefined = in lettura; null = non letto (non autorizzato o senza rete); '' = non inserito.
  const [detailDoc, setDetailDoc] = useState(undefined);
  // Il certificato medico sta in Documenti, con la sua scadenza: qui si leggeva un
  // campo della scheda che nessuno compila, e la riga restava sempre vuota.
  const [detailCert, setDetailCert] = useState(undefined);
  // Dettagli dell'infortunio dall'archivio riservato: undefined = in lettura, null = non letti.
  const [detailMed, setDetailMed] = useState(undefined);
  const [injuryFor, setInjuryFor] = useState(null);
  // Come in firestore.rules (isMedical): il dirigente vedeva i pulsanti ma ogni
  // salvataggio veniva rifiutato.
  const canInjury = can(user?.role, 'medical.write');

  const writable = can(user?.role, 'players.write');
  const seeMedical = can(user?.role, 'medical.read');

  // La risposta può arrivare quando è già aperto un altro giocatore: vale solo per
  // chi l'ha chiesta, altrimenti gli si attribuiva il documento del precedente.
  const openId = useRef(null);
  const openDetail = async (p) => {
    openId.current = p.id;
    setDetail(p); setDetailDoc(undefined); setDetailCert(undefined); setDetailMed(undefined);
    const [number, cert, med] = await Promise.all([can(user?.role, 'players.contacts') ? readDocumentNumber(p.id) : null, seeMedical ? readCertificateExpiry(p.id) : null, seeMedical ? readMedical(p) : null]);
    if (openId.current !== p.id) return;
    setDetailDoc(number); setDetailCert(cert); setDetailMed(med);
  };

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return sortPlayers(players.filter((p) => {
      if (showArchived ? p.active !== false : p.active === false) return false;
      if (filter !== 'tutti' && groupOf(p.position) !== filter) return false;
      if (term && !(p.fullName || '').toLowerCase().includes(term)) return false;
      return true;
    }));
  }, [players, q, filter, showArchived]);

  const save = async (form) => {
    try {
    const { numeroDocumento } = form;
    // Solo i campi del modulo: il modulo parte dalla scheda com'era all'apertura,
    // e riscriverla tutta cancellerebbe squalifiche, infortuni o statistiche
    // aggiornati nel frattempo da altri.
    const payload = {
      fullName: form.fullName,
      position: form.position,
      secondaryPosition: form.secondaryPosition || '',
      birthDate: form.birthDate ? new Date(form.birthDate) : null,
      ...(form.id ? {} : { active: form.active !== false, registered: form.registered !== false }),
      updatedAt: serverTimestamp()
    };
    if (form.id) {
      await updateDocument('players', form.id, payload);
      await saveDocumentNumber(form.id, numeroDocumento, user.uid);
      await audit(user, 'player.update', form.id, { name: form.fullName });
      toast('Giocatore aggiornato');
    } else {
      const ref = await addDocument('players', { ...payload, createdAt: serverTimestamp(), stats: emptyStats() });
      await saveDocumentNumber(ref.id, numeroDocumento, user.uid);
      await audit(user, 'player.create', form.fullName);
      toast('Giocatore aggiunto');
    }
      setEditing(null);
    } catch (e) {
      toast(errorText(e), 'error');
    }
  };

  const archive = async (p) => {
    try {
      await updateDocument('players', p.id, { active: !(p.active !== false) ? true : false, updatedAt: serverTimestamp() });
    await audit(user, p.active === false ? 'player.reactivate' : 'player.archive', p.id, { name: p.fullName });
      toast(p.active === false ? 'Giocatore riattivato' : 'Giocatore archiviato');
      setDetail(null);
    } catch (e) { toast(errorText(e), 'error'); }
  };

  if (loading) return <Loading />;

  return (
    <>
      <div className="pagehead">
        <div>
          <h1>Rosa</h1>
          <p>{filtered.length} giocatori {showArchived ? 'archiviati' : 'in rosa'}</p>
        </div>
        <div className="btnrow">
          {writable && <Button size="sm" variant="secondary" onClick={() => navigate('/importa?tipo=giocatori')}>⬆ Importa</Button>}
          {can(user?.role, 'players.create') && <Button size="sm" onClick={() => setEditing({ ...EMPTY })}>＋ Giocatore</Button>}
        </div>
      </div>

      <Input placeholder="Cerca per cognome" value={q} onChange={(e) => setQ(e.target.value)} style={{ marginBottom: 10 }} />

      <div className="chiprow">
        <button className={`chip ${filter === 'tutti' ? 'chip--on' : ''}`} onClick={() => setFilter('tutti')}>Tutti</button>
        {GROUPS.map((g) => (
          <button key={g.key} className={`chip ${filter === g.key ? 'chip--on' : ''}`} onClick={() => setFilter(g.key)}>
            {g.emoji} {g.label}
          </button>
        ))}
        <button className={`chip ${showArchived ? 'chip--on' : ''}`} onClick={() => setShowArchived((v) => !v)}>Archiviati</button>
      </div>

      {filtered.length === 0 ? (
        <Card><Empty title="Nessun giocatore trovato">Modifica i filtri o aggiungi un nuovo giocatore.</Empty></Card>
      ) : (
        GROUPS.filter((g) => filter === 'tutti' || filter === g.key).map((g) => {
          const list = filtered.filter((p) => groupOf(p.position) === g.key);
          if (!list.length) return null;
          return (
            <div key={g.key}>
              <div className="grouphead">{g.emoji} {g.label} <small>{list.length}</small></div>
              <div className="plist">
                {list.map((p) => (
                  <button key={p.id} className="prow" onClick={() => openDetail(p)}>
                    <span className="prow__num">{p.position}</span>
                    <span className="prow__body">
                      <span className="prow__name">{p.fullName}</span>
                      <span className="prow__meta">
                        <span>{positionLabel(p.position)}</span>
                        <span>{age(p.birthDate)} anni</span>
                        {p.stats?.appearances ? <span>{p.stats.appearances} pres.</span> : null}
                        {p.stats?.goals ? <span>{p.stats.goals} gol</span> : null}
                      </span>
                    </span>
                    {p.injury?.active && <Badge tone="blue">Infortunato</Badge>}
                  </button>
                ))}
              </div>
            </div>
          );
        })
      )}

      {detail && (
        <Sheet title={detail.fullName} onClose={() => setDetail(null)}>
          <div className="grid grid--kpi" style={{ marginBottom: 14 }}>
            <div className="kpi"><div className="kpi__value">{detail.stats?.appearances || 0}</div><div className="kpi__label">Presenze</div></div>
            <div className="kpi"><div className="kpi__value">{detail.stats?.goals || 0}</div><div className="kpi__label">Gol</div></div>
            <div className="kpi"><div className="kpi__value">{insights[detail.id]?.attended ?? 0}<small style={{ fontSize: 14 }}>/{insights[detail.id]?.totalTrainings ?? 0}</small></div><div className="kpi__label">Allenamenti</div></div>
            <div className="kpi"><div className="kpi__value">{insights[detail.id]?.minutesLast3 ?? 0}</div><div className="kpi__label">Minuti ultime 3</div></div>
          </div>

          <div className="stack" style={{ marginBottom: 12 }}>
            <DisciplineRows player={detail} insight={insights[detail.id]} />
            {(detail.suspensions || []).filter((s) => activeSuspension(s, detail.stats)).map((s) => (
              <div key={s.source} className="spread" style={{ fontSize: 13.5 }}>
                <span>🟥 {s.games} {Number(s.games) === 1 ? 'giornata' : 'giornate'} in {COMPS[s.comp]?.label} · {s.note || 'comunicato'}</span>
                {writable && (
                  <button className="chip" style={{ minHeight: 32, padding: '4px 10px' }} onClick={async () => {
                    const list = (detail.suspensions || []).filter((x) => x.source !== s.source);
                    try {
                      await updateDocument('players', detail.id, { suspensions: list, updatedAt: serverTimestamp() });
                      setDetail({ ...detail, suspensions: list });
                      toast('Squalifica tolta');
                    } catch (e) { toast(errorText(e), 'error'); }
                  }}>Togli</button>
                )}
              </div>
            ))}
            <div className="spread">
              <span>Ultima partita giocata</span>
              <Badge tone={insights[detail.id]?.idleWeeks >= 4 ? 'orange' : 'grey'}>
                {insights[detail.id]?.lastPlayed ? `${fmtDate(insights[detail.id].lastPlayed)} · ${insights[detail.id].lastMinutes}′` : 'mai'}
              </Badge>
            </div>
            <div className="spread">
              <span>Infortunio</span>
              {detail.injury?.active ? (
                // Il tipo è un dato sanitario: arriva dall'archivio riservato, solo a chi è autorizzato.
                <Badge tone="blue">{detailMed?.current?.type || 'in corso'}{detail.injury.expectedReturn ? ` · rientro ${fmtDate(detail.injury.expectedReturn)}` : ''}</Badge>
              ) : <Badge tone="grey">nessuno</Badge>}
            </div>
            {canInjury && detailMed === null && <Alert level="warn">I dettagli dell'infortunio non si leggono (forse manca la rete): riapri la scheda per modificarli.</Alert>}
            {canInjury && (
              <div className="btnrow">
                <Button size="sm" variant={detail.injury?.active ? 'ghost' : 'secondary'} disabled={!detailMed} onClick={() => setInjuryFor(detail)}>
                  {detail.injury?.active ? 'Aggiorna infortunio' : 'Segna infortunio'}
                </Button>
                {detail.injury?.active && (
                  <Button size="sm" disabled={!detailMed} onClick={async () => {
                    let days;
                    try { days = await closeInjury(detail, detailMed.current, user.uid); } catch (e) { toast(errorText(e), 'error'); return; }
                    await audit(user, 'injury.close', detail.id, { name: detail.fullName, days });
                    setDetailMed({ ...detailMed, current: null });
                    setDetail({ ...detail, injury: { active: false }, injuryHistory: undefined });
                    toast('Rientro registrato');
                  }}>Rientrato</Button>
                )}
              </div>
            )}
            <div className="spread">
              <span>
                Squalifica segnata a mano
                <small style={{ display: 'block', color: 'var(--muted)' }}>Resta finché non la togli tu. Quelle confermate dai comunicati sono qui sopra e scadono da sole.</small>
              </span>
              {writable ? (
                <div className="btnrow" style={{ gap: 4, flexWrap: 'nowrap' }}>
                  {Object.entries(COMPS).map(([key, c]) => {
                    // Solo quelle a mano: accendere «Coppa» con una squalifica di campionato
                    // dal comunicato la trasformava in una a mano, che non scadeva più.
                    const on = manualSuspensions(detail).includes(key);
                    return (
                      <button key={key} className={`chip ${on ? 'chip--on' : ''}`} style={{ minHeight: 36, padding: '6px 10px' }}
                        onClick={async () => {
                          const current = manualSuspensions(detail);
                          const list = on ? current.filter((k) => k !== key) : [...current, key];
                          const patch = { suspended: list.length > 0, suspendedIn: list, updatedAt: serverTimestamp() };
                          try { await updateDocument('players', detail.id, patch); } catch (e) { toast(errorText(e), 'error'); return; }
                          await audit(user, list.length > current.length ? 'player.suspend' : 'player.unsuspend', detail.id, { name: detail.fullName, competizione: c.label });
                          setDetail({ ...detail, ...patch });
                          toast(on ? `Squalifica in ${c.label} rimossa` : `Squalificato in ${c.label}`);
                        }}>
                        {on ? '🟥 ' : ''}{c.short === 'camp.' ? 'Campionato' : 'Coppa'}
                      </button>
                    );
                  })}
                </div>
              ) : <Badge tone={suspendedIn(detail).length ? 'purple' : 'grey'}>{suspendedIn(detail).length ? suspendedIn(detail).map((k) => COMPS[k].label).join(' e ') : 'No'}</Badge>}
            </div>
          </div>

          <table className="data" style={{ minWidth: 0 }}>
            <tbody>
              <tr><th>Ruolo</th><td>{positionLabel(detail.position)}{detail.secondaryPosition ? ` · ${positionLabel(detail.secondaryPosition)}` : ''}</td></tr>
              <tr><th>Nato il</th><td>{fmtDate(detail.birthDate)} ({age(detail.birthDate)} anni)</td></tr>
              {can(user?.role, 'players.contacts') && (
                <tr><th>Carta d'identità</th><td>{detailDoc === undefined ? '…' : detailDoc === null ? 'non letto' : detailDoc || 'non inserito'}</td></tr>
              )}
              {seeMedical && (
                <tr><th>Certificato medico</th><td>{detailCert
                  ? <span style={certExpired(detailCert) ? { color: 'var(--red)', fontWeight: 600 } : undefined}>{certExpired(detailCert) ? 'scaduto il' : 'scade il'} {fmtDate(detailCert)}</span>
                  : detailCert === undefined ? '…' : 'non in Documenti'}</td></tr>
              )}
              {seeMedical && detail.injury?.active && (
                <tr><th>Infortunio</th><td>{detailMed === undefined ? '…' : detailMed?.current ? `${detailMed.current.type || 'tipo non indicato'}${detailMed.current.date ? ` · dal ${fmtDate(detailMed.current.date)}` : ''}${detailMed.current.note ? ` · ${detailMed.current.note}` : ''}` : 'non letto'}</td></tr>
              )}
            </tbody>
          </table>

          {!seeMedical && <Alert level="info">I dati sanitari sono visibili solo allo staff autorizzato.</Alert>}

          {writable && (
            <div className="btnrow" style={{ marginTop: 16 }}>
              <Button onClick={() => { setEditing({ ...detail, numeroDocumento: detailDoc ?? null, birthDate: toInputValue(detail.birthDate).slice(0, 10) }); setDetail(null); }}>Modifica</Button>
              {can(user?.role, 'players.archive') && (
                <Button variant="ghost" onClick={() => archive(detail)}>
                  {detail.active === false ? 'Riattiva' : 'Archivia'}
                </Button>
              )}
              {can(user?.role, 'players.delete') && (
                <Button variant="danger" onClick={() => { setRemoving(detail); setDetail(null); }}>Elimina</Button>
              )}
            </div>
          )}
        </Sheet>
      )}

      {editing && <PlayerForm initial={editing} onSave={save} onClose={() => setEditing(null)} />}

      {injuryFor && (
        <InjuryForm player={injuryFor} current={detailMed?.current} onClose={() => setInjuryFor(null)}
          onSave={async (inj) => {
            try { await openInjury(injuryFor, inj, user.uid); } catch (e) { toast(errorText(e), 'error'); return; }
            await audit(user, 'injury.open', injuryFor.id, { name: injuryFor.fullName });
            if (openId.current === injuryFor.id) {
              setDetailMed((m) => ({ ...m, current: inj }));
              setDetail((d) => (d && d.id === injuryFor.id ? { ...d, injury: publicInjury({ ...inj, active: true }), injuryHistory: undefined } : d));
            }
            setInjuryFor(null);
            toast('Infortunio registrato');
          }} />
      )}

      {removing && (
        <ConfirmDialog title="Eliminare il giocatore?" destructive confirmLabel="Elimina definitivamente"
          message={`${removing.fullName} sparisce dalla rosa insieme alle sue statistiche e al numero di documento. Presenze, schede gara, quote e multe già registrate restano, senza più il nome. Se ha giocato anche una sola partita o ha movimenti in cassa, usa "Archivia": resta fuori dalle liste ma conserva i dati.`}
          onConfirm={async () => {
            try { await deletePlayer(removing.id); await audit(user, 'player.delete', removing.id, { name: removing.fullName }); toast('Giocatore eliminato'); }
            catch (e) { toast(errorText(e), 'error'); }
          }}
          onClose={() => setRemoving(null)} />
      )}
    </>
  );
}

/** Scaduto da ieri in poi: il giorno della scadenza vale ancora (come in Documenti). */
const certExpired = (d) => d < new Date(new Date().setHours(0, 0, 0, 0));

function PlayerForm({ initial, onSave, onClose }) {
  const [form, setForm] = useState(initial);
  const [error, setError] = useState('');
  const set = (k) => (e) => { setError(''); setForm((f) => ({ ...f, [k]: e.target.value })); };

  const submit = () => {
    if (form.fullName.trim().length < 3) return setError('Inserisci nome e cognome.');
    if (!form.birthDate) return setError('La data di nascita serve per il tesseramento.');
    onSave({ ...form, fullName: form.fullName.trim().toUpperCase() });
  };

  return (
    <Sheet title={form.id ? 'Modifica giocatore' : 'Nuovo giocatore'} onClose={onClose}>
      {error && <Alert level="error">{error}</Alert>}
      <Field label="Nome e cognome"><Input value={form.fullName} onChange={set('fullName')} placeholder="ROSSI MARIO" /></Field>
      <div className="row2">
        <Field label="Ruolo">
          <Select value={form.position} onChange={set('position')}
            options={Object.entries(POSITIONS).map(([k, v]) => ({ value: k, label: `${k} — ${v.label}` }))} />
        </Field>
        <Field label="Ruolo secondario">
          <Select value={form.secondaryPosition || ''} onChange={set('secondaryPosition')}>
            <option value="">Nessuno</option>
            {Object.entries(POSITIONS).map(([k, v]) => <option key={k} value={k}>{k} — {v.label}</option>)}
          </Select>
        </Field>
      </div>
      <Field label="Data di nascita"><Input type="date" value={form.birthDate || ''} onChange={set('birthDate')} /></Field>
      <Field label="Numero carta d'identità" hint="Visibile solo ad amministratore, allenatore e dirigente. Serve per compilare la distinta.">
        {/* null: il numero salvato non è stato letto; se non lo si riscrive resta com'è (vedi saveDocumentNumber). */}
        <Input value={form.numeroDocumento || ''} onChange={set('numeroDocumento')} placeholder={form.numeroDocumento === null ? 'non letto: resta quello salvato' : 'CA12345AB'} />
      </Field>
      <div className="btnrow">
        <Button onClick={submit}>Salva</Button>
        <Button variant="ghost" onClick={onClose}>Annulla</Button>
      </div>
    </Sheet>
  );
}

/** Turns a Firebase error into something a coach can act on. */
export function errorText(e) {
  const code = e?.code || '';
  if (code.includes('permission-denied')) {
    return 'Modifica non riuscita: il tuo ruolo non lo permette. Se pensi sia un errore, avvisa l\'amministratore (Impostazioni → Diagnostica).';
  }
  if (code.includes('unavailable') || code.includes('network')) return 'Connessione assente: riprova quando torni online.';
  return `Salvataggio non riuscito (${code || e?.message || 'errore sconosciuto'}).`;
}

export const emptyStats = () => ({
  appearances: 0, starts: 0, subs: 0, minutes: 0, goals: 0, assists: 0,
  yellowCards: 0, redCards: 0, avgRating: null, callups: 0, trainingsAttended: 0
});


function InjuryForm({ player, current, onSave, onClose }) {
  const inj = current || {};
  const [type, setType] = useState(inj.type || 'Muscolare');
  const [date, setDate] = useState(inj.date ? toInputValue(inj.date).slice(0, 10) : toInputValue(new Date()).slice(0, 10));
  const [ret, setRet] = useState(inj.expectedReturn ? toInputValue(inj.expectedReturn).slice(0, 10) : '');
  const [note, setNote] = useState(inj.note || '');
  return (
    <Sheet title={`Infortunio · ${player.fullName}`} onClose={onClose}>
      <Field label="Tipo">
        <Select value={type} onChange={(e) => setType(e.target.value)}
          options={['Muscolare', 'Articolare', 'Trauma', 'Frattura', 'Malattia', 'Altro']} />
      </Field>
      <div className="row2">
        <Field label="Dal"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Rientro previsto"><Input type="date" value={ret} onChange={(e) => setRet(e.target.value)} /></Field>
      </div>
      <Field label="Nota" hint="La leggono solo amministratore e allenatore."><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      <Alert level="info">Finché l'infortunio è aperto, il giocatore compare con il badge blu e fa scattare un avviso in convocazione. La squadra vede solo «infortunato» e il rientro previsto.</Alert>
      <div className="btnrow">
        <Button onClick={() => onSave({ type, date: date ? new Date(date) : null, expectedReturn: ret ? new Date(ret) : null, note })}>Salva</Button>
        <Button variant="ghost" onClick={onClose}>Annulla</Button>
      </div>
    </Sheet>
  );
}
