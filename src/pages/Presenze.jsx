import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { writeBatch, doc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAuth } from '../lib/auth';
import { useCollection, useClub, useDoc, serverTimestamp, where, audit } from '../lib/db';
import { notifyEvent } from '../lib/notify';
import { Card, Button, Empty, Loading, useToast, Alert } from '../components/ui';
import { Reparto, Nome } from '../components/Foglio';
import { GROUPS, groupOf, fmtDay, fmtTime, capitalize, sortPlayers, toDate } from '../lib/format';
import { nomiCorti } from '../lib/nomi';
import { useTestata } from '../lib/testata';
import { leggiBozza, tieniBozza, togliBozza } from '../lib/bozza';
import { settled } from '../lib/salva';
import { refreshStats } from '../lib/stats';
import { attendanceSummary, publicSummary, reasonsRef, reasonsDoc } from '../lib/trainings';
import { errorText } from './Rosa';

export const MOTIVI = { assente: 'Assente', giustificato: 'Giustificato', infortunato: 'Infortunato' };
const CLASSE = { assente: 'out', giustificato: 'giu', infortunato: 'inf' };
const GIORNO = 86400000;

/** Presenze di una seduta, in una pagina: tutti presenti, si tocca chi manca. */
export default function Presenze() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data: session, loading } = useDoc('events', id);
  const { data: squad, loading: squadLoading } = useCollection('players', useMemo(() => [where('active', '==', true)], []));
  useTestata('Presenze', session ? `${capitalize(fmtDay(session.date))}, ${fmtTime(session.date)}` : '', { indietro: '/allenamenti', lavoro: true });

  if (loading || squadLoading) return <Loading />;
  if (!session || session.type !== 'training') return <Card><Empty title="Seduta non trovata">Potrebbe essere stata eliminata.</Empty></Card>;
  if (session.cancelled) {
    return (
      <Card>
        <Empty title="Seduta annullata" action={<Button variant="secondary" onClick={() => navigate(`/evento/${id}`, { replace: true })}>Apri la seduta</Button>}>
          Per segnare le presenze va prima ripristinata.
        </Empty>
      </Card>
    );
  }
  return <Foglio key={id} session={session} squad={squad} />;
}

function Foglio({ session, squad }) {
  const { user } = useAuth();
  const { club } = useClub();
  const toast = useToast();
  const navigate = useNavigate();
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
  const nomi = useMemo(() => nomiCorti(players), [players]);

  // Tutti presenti tranne chi è qui dentro: si segnano solo le assenze.
  const [bozza] = useState(() => leggiBozza(session.id));
  const [absent, setAbsent] = useState(bozza || null);
  const [touched, setTouched] = useState(!!bozza);
  const [last, setLast] = useState('');
  const [busy, setBusy] = useState(false);

  /**
   * Si parte dalle assenze già registrate, ma solo quando la lettura è finita:
   * leggere una collezione ancora vuota farebbe ripartire ogni seduta da zero
   * e il salvataggio successivo segnerebbe presenti tutti quanti.
   * Finché non si tocca nulla si segue ogni aggiornamento: la prima lettura può
   * venire dalla memoria del telefono, più vecchia di quanto salvato da altri.
   * Una seduta di questi giorni ancora vuota parte con gli infortunati di Rosa
   * già segnati; per una vecchia no, allora potevano stare bene.
   */
  useEffect(() => {
    if (touched || rowsLoading) return;
    const map = {};
    rows.filter((r) => r.status !== 'presente').forEach((r) => { map[r.playerId] = r.status; });
    if (!rows.length && toDate(session.date) > new Date(Date.now() - 2 * GIORNO)) {
      players.filter((p) => p.injury?.active).forEach((p) => { map[p.id] = 'infortunato'; });
    }
    setAbsent(map);
  }, [rows, rowsLoading, touched, players, session.date]);

  if (rowsError) {
    return (
      <Alert level="error">
        Non riesco a leggere le presenze già registrate ({errorText(rowsError)}). Non salvo nulla per non
        sovrascrivere quelle esistenti: riprova fra poco.
      </Alert>
    );
  }
  if (absent === null) return <Loading />;

  const change = (next) => { setTouched(true); setAbsent(next); tieniBozza(session.id, next); };
  // Un tocco segna assente; toccando più tardi un assente si riaprono i motivi
  // (cambiarlo non deve passare da «presente»). Lo stesso nome toccato di nuovo subito si annulla.
  const toggle = (pid) => {
    if (absent[pid] && last !== pid) { setLast(pid); return; }
    const next = { ...absent };
    if (next[pid]) delete next[pid]; else next[pid] = 'assente';
    setLast(next[pid] ? pid : '');
    change(next);
  };

  // Conta solo chi è in elenco: un'assenza di chi non è più in rosa non si vede e non si salva.
  const absentCount = players.filter((p) => absent[p.id]).length;
  const presentCount = players.length - absentCount;
  const leave = () => { togliBozza(session.id); if (window.history.state?.idx > 0) navigate(-1); else navigate('/allenamenti', { replace: true }); };

  const save = async () => {
    setBusy(true);
    try {
      const batch = writeBatch(db);
      const list = players.map((p) => ({ playerId: p.id, status: absent[p.id] || 'presente' }));
      list.forEach((r) => {
        batch.set(doc(db, 'attendance', `${session.id}_${r.playerId}`), {
          eventId: session.id, ...r,
          updatedBy: user.uid, updatedAt: serverTimestamp()
        }, { merge: true });
      });
      // Lo stesso, in breve: con i motivi per lo staff, senza sulla seduta (la leggono tutti).
      const summary = attendanceSummary(list);
      batch.set(reasonsRef(session.id), reasonsDoc(session, summary));
      batch.update(doc(db, 'events', session.id), { attendanceSummary: publicSummary(summary) });
      const saving = batch.commit();
      const late = await settled(saving);
      const esito = `${presentCount} presenti, ${absentCount} ${absentCount === 1 ? 'assente' : 'assenti'}`;
      toast(late || `Presenze salvate: ${esito}`);
      // Avviso, registro e statistiche solo dopo la conferma del server, anche se
      // arriva più tardi: senza rete il ricalcolo leggerebbe dati incompleti. Se
      // falliscono, il salvataggio resta valido e non deve apparire come un errore.
      saving.then(() => {
        notifyEvent('attendance', session.id, { summary: esito });
        audit(user, 'attendance.save', session.id, { presenti: presentCount, assenti: absentCount })
          .catch((e) => console.warn('registro non aggiornato', e));
        refreshStats(players, club?.season).catch((e) => console.warn('statistiche non aggiornate', e));
      }).catch((e) => { if (late) toast(errorText(e), 'error'); });
      leave();
      return;
    } catch (e) {
      toast(errorText(e), 'error');
    }
    setBusy(false);
  };

  return (
    <>
      <p style={{ margin: 0 }}>Sono tutti presenti: <b>tocca chi manca</b>.</p>
      {bozza && <Alert level="info">Riprendo le assenze che non avevi salvato.</Alert>}
      {GROUPS.map((g) => {
        const list = sortPlayers(players.filter((p) => groupOf(p.position) === g.key));
        if (!list.length) return null;
        return (
          <Reparto key={g.key} titolo={g.label} conto={`${list.filter((p) => !absent[p.id]).length} su ${list.length}`}>
              {list.map((p) => {
                const st = absent[p.id];
                return (
                  <Nome key={p.id} data-scelto={!!st && last === p.id ? '' : undefined} stato={CLASSE[st]} nota={MOTIVI[st]} segno={st ? null : 'check'}
                    aria-pressed={!!st} aria-label={`${nomi[p.id]}: ${st ? MOTIVI[st].toLowerCase() : 'presente'}`} onClick={() => toggle(p.id)}>
                    {nomi[p.id]}
                  </Nome>
                );
              })}
          </Reparto>
        );
      })}
      {absentCount > 2 && (
        <Button size="sm" variant="ghost" style={{ marginTop: 12 }} onClick={() => { setLast(''); change({}); }}>Segna tutti presenti</Button>
      )}

      <div className="azioni" style={{ flexWrap: 'wrap' }}>
        {last && absent[last] && (
          <div className="motivi" role="group" aria-label={`Motivo di ${nomi[last]}`}>
            <div className="motivi__chi"><b>{nomi[last]}</b><Button size="sm" variant="ghost" onClick={() => toggle(last)}>È presente</Button></div>
            {Object.entries(MOTIVI).map(([k, label]) => (
              <button key={k} type="button" className={`motivo motivo--${k}`} aria-pressed={absent[last] === k}
                onClick={() => change({ ...absent, [last]: k })}>{label}</button>
            ))}
          </div>
        )}
        <div className="azioni__testo"><b>{presentCount}</b> presenti<br /><b>{absentCount}</b> {absentCount === 1 ? 'assente' : 'assenti'}</div>
        <Button onClick={save} disabled={busy} style={{ flex: '1 1 160px' }}>{busy ? 'Salvo…' : 'Salva'}</Button>
      </div>
    </>
  );
}
