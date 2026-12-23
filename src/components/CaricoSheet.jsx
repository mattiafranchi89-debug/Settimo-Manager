import { useEffect, useMemo, useRef, useState } from 'react';
import { doc, onSnapshot, setDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useClub, useCollection, useDoc, audit } from '../lib/db';
import { Sheet, Button, Field, Input, Alert, Loading, useToast } from './ui';
import { Griglia, Nome } from './Foglio';
import { fmtShort, fmtDay, capitalize, toDate } from '../lib/format';
import { nomiCorti } from '../lib/nomi';
import { errorText } from '../pages/Rosa';
import { can } from '../lib/permissions';
import { RPE_LABELS, validRpe, validMinutes, parseNum, presentIds, loadable, statusLabel } from '../lib/srpe';
import { commonMinutes } from '../lib/srpeImport';
import CaricoImport from './CaricoImport';

const num = (v, d = 1) => (v == null ? '–' : v.toLocaleString('it-IT', { maximumFractionDigits: d }));
const str = (v) => (v == null ? '' : String(v));

/** Il documento salvato come stato del modulo (tutto testo, come negli input). */
const toForm = (load) => ({
  minutes: str(load?.minutes),
  players: Object.fromEntries(Object.entries(load?.players || {}).map(([pid, e]) => [pid, { rpe: str(e.rpe), minutes: str(e.minutes), note: e.note || '' }]))
});

/**
 * Carico di una seduta (sRPE): per ogni presente secondo le presenze del
 * mister, l'RPE da 0 a 10 e, se diversi dalla durata della seduta, i suoi
 * minuti. Il carico (TL) è RPE × minuti. Si può salvare a metà e completare
 * dopo: chi non ha ancora risposto resta «voto mancante».
 * I voti si danno con un tastierino fisso in basso, che dopo ogni voto passa da
 * solo al giocatore dopo; per correggere si tocca il nome.
 */
export default function CaricoSheet({ session, user, onClose }) {
  const toast = useToast();
  const { club } = useClub();
  const { data: squad } = useCollection('players');
  const names = useMemo(() => Object.fromEntries(squad.map((p) => [p.id, p.fullName])), [squad]);
  const short = useMemo(() => nomiCorti(squad), [squad]);

  // undefined = in lettura; null = ancora nulla di salvato.
  const [load, setLoad] = useState(undefined);
  const [readError, setReadError] = useState(null);
  useEffect(() => onSnapshot(doc(db, 'trainingLoad', session.id),
    (snap) => { setLoad(snap.exists() ? snap.data() : null); setReadError(null); },
    (e) => setReadError(e)), [session.id]);

  // Si segue ciò che arriva (anche da un altro telefono) finché non si tocca nulla.
  const [form, setForm] = useState(null);
  const [touched, setTouched] = useState(false);
  useEffect(() => { if (!touched && load !== undefined) setForm(toForm(load)); }, [load, touched]);
  const [cur, setCur] = useState('');        // a chi va il prossimo voto
  const [half, setHalf] = useState(false);   // mezzo punto in più sul prossimo voto
  const [details, setDetails] = useState(false);
  const curRef = useRef(null);
  // Il nome che aspetta il voto resta in vista, sopra al tastierino.
  useEffect(() => { curRef.current?.scrollIntoView({ block: 'nearest' }); }, [cur]);
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState(false);
  const [imported, setImported] = useState(0);

  const present = useMemo(() => presentIds(session).sort((a, b) => (names[a] || '').localeCompare(names[b] || '', 'it')), [session, names]);
  const away = (session.attendanceSummary?.players || []).filter((pid) => !present.includes(pid));
  const title = `Voti RPE · ${fmtShort(session.date)}`;
  const canAttend = can(user.role, 'attendance.write');
  const { data: reasons } = useDoc('attendance', `motivi_${session.id}`, canAttend);
  const reasonOf = (pid) => (reasons || session.attendanceSummary)?.absent?.[pid];

  if (!loadable(session)) {
    return (
      <Sheet title={title} onClose={onClose}>
        <Alert level="info">
          {session.cancelled ? 'Seduta annullata: non c\'è carico da registrare.'
            : 'Le presenze di questa seduta non sono ancora registrate. Il carico si compila sui presenti segnati dal mister: appena le salva, qui trovi la lista.'}
        </Alert>
        <Button variant="ghost" onClick={onClose}>Chiudi</Button>
      </Sheet>
    );
  }
  if (readError) {
    return (
      <Sheet title={title} onClose={onClose}>
        <Alert level="error">Non riesco a leggere il carico già salvato ({errorText(readError)}). Non salvo nulla per non sovrascriverlo: riprova fra poco.</Alert>
        <Button variant="ghost" onClick={onClose}>Chiudi</Button>
      </Sheet>
    );
  }
  if (!form) return <Sheet title={title} onClose={onClose}><Loading /></Sheet>;

  const edit = (fn) => { setTouched(true); setForm((f) => fn(structuredClone(f))); };
  const setP = (pid, k, v) => edit((f) => { f.players[pid] = { ...(f.players[pid] || {}), [k]: v }; return f; });

  /**
   * Righe importate nel modulo. Senza durata scritta vale quella più frequente
   * nell'elenco; i minuti propri restano solo per chi è diverso dalla durata.
   */
  const applyImport = (rows) => {
    edit((f) => {
      const common = commonMinutes(rows);
      if (!f.minutes.trim() && common != null) f.minutes = String(common);
      const dur = parseNum(f.minutes);
      rows.forEach((e) => {
        const cur = f.players[e.pid] || {};
        f.players[e.pid] = {
          ...cur,
          ...(e.rpe != null ? { rpe: String(e.rpe) } : {}),
          ...(e.minutes != null ? { minutes: e.minutes === dur ? '' : String(e.minutes) } : {}),
          ...(e.note ? { note: e.note.slice(0, 300) } : {})
        };
      });
      return f;
    });
    setImported(rows.length);
    setImporting(false);
  };

  const sessionMin = parseNum(form.minutes);
  const minErr = form.minutes.trim() !== '' && !validMinutes(sessionMin);
  const entries = present.map((pid) => {
    const f = form.players[pid] || {};
    const rpe = parseNum(f.rpe);
    const own = parseNum(f.minutes);
    const ownErr = (f.minutes || '').trim() !== '' && !validMinutes(own);
    const minutes = validMinutes(own) ? own : validMinutes(sessionMin) ? sessionMin : null;
    return { pid, f, rpe: validRpe(rpe) ? rpe : null, own: validMinutes(own) ? own : null, ownErr, minutes, tl: validRpe(rpe) && minutes != null ? rpe * minutes : null };
  });
  const votes = entries.filter((e) => e.rpe != null);
  const tls = entries.map((e) => e.tl).filter((v) => v != null);
  const invalid = minErr || entries.some((e) => e.ownErr);

  // Chi vota adesso: quello toccato, altrimenti il primo che manca.
  const at = entries.find((e) => e.pid === cur) || entries.find((e) => e.rpe == null) || entries[0];
  const nameOf = (pid) => short[pid] || 'Non più in rosa';
  const next = (from) => {
    const i = present.indexOf(from);
    return [...present.slice(i + 1), ...present.slice(0, i)].find((pid) => !validRpe(parseNum(form.players[pid]?.rpe)));
  };
  const vota = (n) => {
    setP(at.pid, 'rpe', String(half ? n + 0.5 : n));
    setHalf(false); setDetails(false);
    setCur(next(at.pid) || at.pid);
  };

  const save = async () => {
    setBusy(true);
    try {
      const players = {};
      entries.forEach((e) => {
        const x = {};
        if (e.rpe != null) x.rpe = e.rpe;
        if (e.own != null && e.own !== sessionMin) x.minutes = e.own;
        const note = (e.f.note || '').trim().slice(0, 300);
        if (note) x.note = note;
        if (Object.keys(x).length) players[e.pid] = x;
      });
      await setDoc(doc(db, 'trainingLoad', session.id), {
        eventId: session.id, date: toDate(session.date), seasonId: club.season || '',
        minutes: validMinutes(sessionMin) ? sessionMin : null, players,
        updatedBy: user.uid, updatedByName: user.name || '', updatedAt: serverTimestamp()
      });
      toast(`Carico salvato: ${votes.length} voti su ${present.length} presenti`);
      audit(user, 'load.save', session.id, { voti: votes.length, presenti: present.length }).catch((e) => console.warn('registro non aggiornato', e));
      setBusy(false);
      onClose();
      return;
    } catch (e) {
      toast(errorText(e), 'error');
    }
    setBusy(false);
  };

  return (
    <Sheet title={title} onClose={onClose}>
      <p style={{ color: 'var(--muted)', marginTop: 0 }}>{capitalize(fmtDay(session.date))} · {present.length} presenti</p>
      <Field label="Durata della seduta, in minuti" error={minErr ? 'Da 1 a 300 minuti, senza decimali' : null}>
        <Input inputMode="numeric" value={form.minutes} placeholder="78"
          onChange={(e) => edit((f) => { f.minutes = e.target.value; return f; })} />
      </Field>

      {importing && (
        <CaricoImport session={session} names={names} present={present} absent={away}
          onApply={applyImport} onClose={() => setImporting(false)} />
      )}
      {imported > 0 && !importing && (
        <Alert level="ok">Inseriti {imported} giocatori dall'elenco: controlla e premi Salva.</Alert>
      )}

      <Griglia label="Voti">
        {entries.map(({ pid, f, rpe, own }) => (
          <div key={pid} ref={pid === at?.pid ? curRef : null} style={{ display: 'grid', scrollMarginBottom: 300 }}>
            <Nome stato={rpe != null ? 'in' : ''} aria-current={pid === at?.pid ? 'true' : undefined}
              nota={[rpe != null ? `RPE ${num(rpe)}` : 'da votare', own != null && `${own}′`, f.note && 'nota'].filter(Boolean).join(' · ')}
              onClick={() => { setCur(pid); setDetails(false); }}>{nameOf(pid)}</Nome>
          </div>
        ))}
      </Griglia>

      {away.length > 0 && (
        <p style={{ fontSize: 'var(--fs-small)', color: 'var(--muted)', marginTop: 10 }}>
          {/* Il motivo dell'assenza (giustificato, infortunato) solo a chi gestisce le presenze. */}
          Non presenti: {away.map((pid) => `${names[pid] || 'giocatore non più in rosa'}${canAttend ? ` (${statusLabel(reasonOf(pid)).toLowerCase()})` : ''}`).join(', ')}.
          Se qualcuno manca o è di troppo, va corretto nelle presenze.
        </p>
      )}

      <p style={{ color: 'var(--muted)', fontSize: 'var(--fs-small)' }}>
        0 riposo · 1 molto, molto facile · 2 facile · 3 moderato · 4 piuttosto duro · 5 e 6 duro · da 7 a 9 molto duro · 10 massimale.
        Si chiede circa 30 minuti dopo la fine della seduta.
      </p>
      {!importing && <Button icon="up" size="sm" variant="ghost" style={{ marginLeft: -8 }} onClick={() => setImporting(true)}>Importa un elenco</Button>}

      <div className="foot">
        {at && (
          <>
            <div className="spread">
              <span><b>{nameOf(at.pid)}</b>{at.rpe != null && <small> · {num(at.rpe)}, {RPE_LABELS[Math.round(at.rpe)].toLowerCase()}{at.tl != null ? `, carico ${num(at.tl, 0)}` : ''}</small>}</span>
              <Button size="sm" variant="ghost" style={{ flex: 'none' }} aria-expanded={details || at.ownErr} onClick={() => setDetails((v) => !v)}>Minuti e nota</Button>
            </div>
            {(details || at.ownErr) && (
              <div className="row2">
                <Field label="Minuti suoi" error={at.ownErr ? 'Da 1 a 300' : null}>
                  <Input inputMode="numeric" value={at.f.minutes || ''} placeholder={form.minutes || 'min'}
                    onChange={(e) => { setCur(at.pid); setP(at.pid, 'minutes', e.target.value); }} />
                </Field>
                <Field label="Nota">
                  <Input value={at.f.note || ''} maxLength={300} onChange={(e) => { setCur(at.pid); setP(at.pid, 'note', e.target.value); }} />
                </Field>
              </div>
            )}
            <div className="tastiera" role="group" aria-label={`Voto di ${nameOf(at.pid)}`}>
              {Array.from({ length: 11 }, (_, n) => (
                <button key={n} type="button" disabled={half && n === 10} aria-pressed={at.rpe === (half ? n + 0.5 : n)} onClick={() => vota(n)}>{half && n < 10 ? `${n},5` : n}</button>
              ))}
              <button type="button" aria-pressed={half} aria-label="Mezzo punto in più" onClick={() => setHalf((h) => !h)}>½</button>
            </div>
          </>
        )}
        <div className="spread" style={{ marginTop: 8 }}>
          <span className="azioni__testo"><b>{votes.length}</b> voti su {present.length}{votes.length > 0 && <><br />media {num(votes.reduce((a, e) => a + e.rpe, 0) / votes.length)}{tls.length ? `, carico ${num(tls.reduce((a, b) => a + b, 0) / tls.length, 0)}` : ', manca la durata'}</>}</span>
          <Button onClick={save} disabled={busy || invalid} style={{ minWidth: 140 }}>{busy ? 'Salvo…' : 'Salva'}</Button>
        </div>
      </div>
    </Sheet>
  );
}
